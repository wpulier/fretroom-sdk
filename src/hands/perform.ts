import * as T from 'three/webgpu'
import { armPose, playedAt, shoulderOrigin } from '../posture.ts'
import { type Point } from '../music.ts'
import {
  digits,
  smooth,
  type Playing,
  type HandReport,
  type StringPose,
  type Stroke,
  type PerformanceFrame,
} from '../performance.ts'
import { V, vv, pt, type Vec, axes, transform, type Pose } from './math.ts'
import { anatomy } from './bind.ts'
import { prepared } from './fretting-grip.ts'
import {
  type AttackPose,
  armSwing,
  pickStroke,
  bladeRotation,
} from './picking-stroke.ts'
import { poseFretting } from './fretting-hand.ts'
import { posePicking } from './solve.ts'

// A change of grip belongs to the gap between releases. Keep preparation
// and recovery on their own side of the change. A middle stroke in one
// passage must not pull a finger out of the pick grip in another.
export function gripChange(o: Playing, strings: StringPose[]) {
  const notes = (o.strokes ?? []).filter(
    (h) => h.type !== 'hammer' && h.type !== 'pull',
  )
  const cfg = o.rig?.plectrum
  const kind = (h: Stroke) =>
    (cfg?.hybrid ?? h.hybrid)
      ? 'hybrid'
      : (h.player ?? cfg?.player ?? 'pick') === 'pick'
        ? 'pick'
        : 'free'
  const pose = o.rig?.pick
  if (
    notes.length < 2 ||
    notes.every((h) => kind(h) === kind(notes[0])) ||
    pose?.wrist ||
    pose?.origin ||
    cfg?.target ||
    Object.values(pose?.fingers ?? {}).some((f) => f?.joints || f?.target)
  )
    return
  const index = notes.findLastIndex((h) => h.age >= 0)
  const part = (i: number) => {
    const mode = kind(notes[i])
    let start = i,
      end = i + 1
    while (start && kind(notes[start - 1]) === mode) start--
    while (end < notes.length && kind(notes[end]) === mode) end++
    const strokes = notes.slice(start, end)
    return { strokes, attack: pickStroke({ ...o, strokes }, strings) }
  }
  const a = part(Math.max(0, index))
  const prev = notes[index],
    next = notes[index + 1]
  if (!prev || !next || kind(prev) === kind(next)) return a
  const span = prev.age - next.age,
    window = Math.min(310, span * 0.78)
  const t = smooth(0.5 + (prev.age - 0.5 * span) / window)
  if (t === 0) return a
  const b = part(index + 1)
  if (t === 1) return b
  return { ...a, change: { b, t } }
}

// Both picking poses use mirrored bone frames. Interpolate rotations, then walk
// the bind chain forward from each knuckle so joints stay connected and
// the phalanges keep their length. Refit the elbow to the moving wrist.
function regrip(
  o: Playing,
  a: Pose,
  b: Pose,
  t: number,
  lift: number,
  sweep: number,
  bare: number,
  played: number | undefined,
): Pose {
  const { rest } = anatomy()
  const { wrist } = anatomy()
  const q0 = new T.Quaternion(),
    q1 = new T.Quaternion(),
    s0 = V(),
    s1 = V(),
    temp = V()
  // Each bone turns in the frame of the one before it. A joint that only folds in
  // both grips then only folds in between.
  const held = new T.Quaternion()
  const local = (
    bones: T.Matrix4[],
    i: number,
    on: number,
    turn: T.Quaternion,
    size: Vec,
  ) => {
    if (on < 0) return bones[i].decompose(temp, turn, size)
    bones[on].decompose(temp, held, size)
    held.invert()
    bones[i].decompose(temp, turn, size)
    turn.premultiply(held)
  }
  const pivot = (i: number, from: Vec, to: Vec, parent = -1) => {
    local(a.bones, i, parent, q0, s0)
    local(b.bones, i, parent, q1, s1)
    q0.slerp(q1, t)
    s0.lerp(s1, t)
    if (parent >= 0) {
      bones[parent].decompose(temp, held, s1)
      q0.premultiply(held)
    }
    return transform(from, to, new T.Matrix4().compose(V(), q0, s0))
  }
  const bones: T.Matrix4[] = []
  const origin = V(a.report.origin).lerp(V(b.report.origin), t)
  origin.y += lift
  const palm = pivot(0, V(), origin),
    wristAt = wrist.clone().applyMatrix4(palm)
  const { direction, report: arm } = armPose(
    true,
    wristAt,
    o.rig?.body,
    o.rig?.pick?.arm,
    sweep,
    o,
    bare,
    played,
  )
  const side = V().setFromMatrixColumn(palm, 1)
  bones.push(
    palm,
    transform(wrist, wristAt, axes(direction.clone().negate(), side, -1)),
  )
  const fingers = {} as HandReport['fingers']
  for (const [i, d] of digits.entries()) {
    const bind = rest[i]
    // Carry the thumb saddle and the four metacarpal heads in palm space.
    // Reverting to the bind root here would pop at both ends.
    const root = V(a.report.fingers[d][0])
      .applyMatrix4(a.bones[0].clone().invert())
      .lerp(
        V(b.report.fingers[d][0]).applyMatrix4(b.bones[0].clone().invert()),
        t,
      )
    const path = [root.applyMatrix4(palm)]
    for (let j = 0; j < 3; j++) {
      const matrix = pivot(
        bones.length,
        bind[j],
        path[j],
        j ? bones.length - 1 : 0,
      )
      bones.push(matrix)
      path.push(bind[j + 1].clone().applyMatrix4(matrix))
    }
    fingers[d] = path.map(pt) as [Point, Point, Point, Point]
  }
  return {
    bones,
    report: {
      ...arm,
      origin: pt(origin),
      wrist: pt(wristAt),
      arm: pt(wristAt.clone().addScaledVector(direction, 120)),
      fingers,
    },
  }
}
// Hangs the fretting arm from the shoulders of `o`. The hand stays where it is.
function hang({ bones, report, goal, shoulderLift }: Pose, o: Playing) {
  const { wrist } = anatomy()
  const at = V(report.wrist)
  const { direction, report: arm } = armPose(
    false,
    at,
    o.rig?.body,
    o.rig?.fret?.arm,
    0,
    o,
    0,
    undefined,
    goal,
    shoulderLift,
  )
  const beside = V().setFromMatrixColumn(bones[0], 1)
  bones[1] = transform(wrist, at, axes(direction.clone().negate(), beside, 1))
  Object.assign(report, arm, {
    arm: pt(at.addScaledVector(direction, 120)),
  })
}

// The shoulder starts to turn before a brush and settles after it. Spread
// the load over the whole sweep, with each string contributing an equal
// share. Both tails die inside the score's 400 ms window, including on loops.
function shoulderTurn(o: Playing, pick: AttackPose) {
  const direct = Math.tanh((pick.hold ?? pick.point).x / 40)
  const hand = o.rig?.pick
  if (hand?.arm || hand?.origin || hand?.wrist || o.rig?.plectrum?.target)
    return direct
  let turn = 0,
    free = 1
  for (const h of o.strokes ?? []) {
    if (!h.sweep || (h.player ?? o.rig?.plectrum?.player ?? 'pick') !== 'pick')
      continue
    const age = Math.abs(h.age)
    if (age >= 380) continue
    const by = h.direction === 'up' ? -1 : 1
    const load = (h.velocity ?? 0.85) / h.sweep.count
    turn += by * load * (h.age / 100) * (1 - (age / 380) ** 2) ** 3
    free *= smooth((age - 80) / 290)
  }
  return T.MathUtils.lerp(Math.tanh(turn), direct, free)
}

export function perform(o: Playing, strings: StringPose[], mode?: string) {
  const report: PerformanceFrame = { strings }
  const group = gripChange(o, strings)
  const first = group?.attack ?? pickStroke(o, strings)
  const change = group && 'change' in group ? group.change : undefined
  let pick = first
  let lift = 0
  if (change) {
    const {
      b: { attack: last },
      t,
    } = change
    // Clear the wires during the transfer. The pick is visible only with
    // a closed grip. Switching from flat to hybrid keeps it in hand.
    lift = 7 * Math.sin(Math.PI * t) ** 2
    const point = first.point.clone().lerp(last.point, t)
    point.y += lift
    pick = {
      ...first,
      point,
      hold: undefined,
      player: first.player === 'pick' ? last.player : first.player,
      stroke: T.MathUtils.lerp(first.stroke, last.stroke, t),
      travel: T.MathUtils.lerp(first.travel, last.travel, t),
    }
    // The pick stays between the same two pads as the hand turns.
    if (first.player === 'pick' && last.player === 'pick')
      pick.turning = bladeRotation(o, first).slerp(bladeRotation(o, last), t)
  }
  const fret =
    mode === 'both' || mode === 'fret'
      ? poseFretting(o, prepared(o, strings), strings)
      : undefined
  const follow = o.rig?.body?.follow ?? 0
  if (follow) {
    // Derive the postural adjustment from the score, so that seeking never depends
    // on frame history. The picking shoulder gives a little with a stroke. The fretting
    // one goes after its palm, as the fingers would not do: between two chords none is
    // down. It does not give with the other hand, or that arm shakes to every strum.
    const body = o.rig!.body!
    const lean = fret ? Math.tanh((fret.report.origin[2] - 90) / 150) : 0
    const stroke = shoulderTurn(o, pick)
    const give = vv(0.25, 0.55, -0.4).multiplyScalar(stroke * follow)
    const after = vv(-1.6, -4, 11).multiplyScalar(lean * follow)
    const leaning = (by: Vec) => {
      const origin = pt(by.add(V(body.origin ?? shoulderOrigin)))
      return { ...o, rig: { ...o.rig, body: { ...body, origin } } }
    }
    if (fret) hang(fret, leaning(after))
    o = leaning(give)
  }
  let right: Pose | undefined
  if (mode === 'both' || mode === 'pick') {
    right = posePicking(group ? { ...o, strokes: group.strokes } : o, first, o)
    if (change) {
      const { b, t } = change
      const dest = posePicking({ ...o, strokes: b.strokes }, b.attack, o)
      const source = right
      right = regrip(
        o,
        source,
        dest,
        t,
        lift,
        T.MathUtils.lerp(armSwing(first), armSwing(b.attack), t),
        T.MathUtils.lerp(
          +(first.player !== 'pick'),
          +(b.attack.player !== 'pick'),
          t,
        ),
        playedAt(o, strings),
      )
      if (pick.player !== 'pick') {
        // The pads stay compressed for the first part of the opening.
        // Carry the grip plane with the palm while contact pressure fades.
        const leaving = first.player === 'pick'
        const held = leaving ? first : b.attack
        const amount = 1 - smooth((leaving ? t : 1 - t) / 0.32)
        const follow = right.bones[0]
          .clone()
          .multiply((leaving ? source : dest).bones[0].clone().invert())
        const [normal, along] = [vv(0, 0, 1), vv(0, 1, 0)].map((axis) =>
          axis
            .applyQuaternion(bladeRotation(o, held))
            .transformDirection(follow),
        )
        right.squeeze = {
          amount,
          point: vv(0, 14, 0)
            .applyQuaternion(bladeRotation(o, held))
            .add(held.point)
            .applyMatrix4(follow),
          normal,
          along,
        }
        // Break pad contact before rolling out of opposition. The distal
        // arcs would otherwise pass through one another between grips.
        const travel = leaving ? t : 1 - t
        const open =
          5.8 * smooth(travel / 0.14) * (1 - smooth((travel - 0.13) / 0.5))
        for (const [i, name] of (['thumb', 'index'] as const).entries()) {
          const path = right.report.fingers[name]
          const root = V(path[0])
          const ray = V(path[3]).sub(root)
          const out = ray.clone().addScaledVector(normal, i ? open : -open)
          const q = new T.Quaternion().setFromUnitVectors(
            ray.normalize(),
            out.normalize(),
          )
          const rotation = transform(
            root,
            root,
            new T.Matrix4().makeRotationFromQuaternion(q),
          )
          for (let j = 0; j < 3; j++) {
            right.bones[2 + 3 * i + j].premultiply(rotation)
            path[j + 1] = pt(V(path[j + 1]).applyMatrix4(rotation))
          }
        }
      }
    }
  }
  if (fret) report.fret = fret.report
  if (right) {
    report.pick = right.report
    if (pick.player === 'pick') {
      report.plectrum = pt(pick.point)
      const q = bladeRotation(o, pick),
        direction = vv(0, -1, 0).applyQuaternion(q)
      report.blade = {
        normal: pt(vv(0, 0, 1).applyQuaternion(q)),
        tipDirection: pt(direction),
        grip: pt(pick.point.clone().addScaledVector(direction, -14)),
      }
    }
  }
  return { fret, right, pick, report }
}
