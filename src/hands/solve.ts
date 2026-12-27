import * as T from 'three/webgpu'
import { armPose, playedAt } from '../posture.ts'
import { type Point } from '../music.ts'
import {
  digits,
  single,
  smooth,
  loadTime,
  type Playing,
  type HandReport,
  type Digit,
} from '../performance.ts'
import {
  V,
  vv,
  pt,
  degree,
  unit,
  up,
  across,
  rotation,
  type Vec,
  axes,
  transform,
  lengths,
  solve,
  curlDirection,
  chainPose,
  type Pose,
} from './math.ts'
import { anatomy, padHeight } from './bind.ts'
import {
  type AttackPose,
  armSwing,
  recoil,
  restingDigit,
  wristTurn,
  useArch,
  bladeRotation,
  inHand,
} from './picking-stroke.ts'
import { fingerEnvelope, freeStroke } from './fingerstyle.ts'
import { holdPick } from './pick-arch.ts'
import { heldHand } from './held-hand.ts'
import { freeCenter, freeFrame, freeHand, pulled } from './free-hand.ts'

export function posePicking(
  o: Playing,
  pick: AttackPose,
  loadSource = o,
): Pose {
  const { rest, wrist } = anatomy()
  pick = inHand(pick)
  const hand = o.rig?.pick ?? {}
  const sg = -1
  const isPick = pick.player === 'pick'
  const rot = rotation(hand.rotation)
  if (isPick) rot.premultiply(wristTurn(pick))
  const F = unit(
    isPick
      ? vv(0.725, -0.03, -0.735)
      : hand.origin
        ? vv(0.96, -0.23, 0.03)
        : vv(0.85, -0.105, -0.55),
  ).applyQuaternion(rot)
  const stopLoad =
    !isPick && !hand.origin && !hand.wrist
      ? (o.damping?.find((h) => h.player === 'pinky')?.velocity ?? 0)
      : 0
  const raw = across.clone().applyQuaternion(rot)
  const D = unit(F.clone().cross(raw)).multiplyScalar(sg),
    B = D.clone().cross(F).multiplyScalar(sg)
  const seated = !isPick && !hand.origin && !hand.wrist
  let twist = 0
  if (!isPick && !hand.origin) {
    if (!hand.rotation && !hand.wrist && !stopLoad) twist = pulled(o)
    if (seated) {
      const frame = freeFrame(rot, twist)
      F.copy(frame.F)
      B.copy(frame.B)
      D.copy(frame.D)
    } else {
      const roll = -0.31 + 0.33 * stopLoad + twist
      B.applyAxisAngle(F, roll)
      D.applyAxisAngle(F, roll)
    }
  }
  if (isPick) {
    const roll = pick.hybrid ? -0.31 + 0.33 * pick.opening : -0.48
    B.applyAxisAngle(F, roll)
    D.applyAxisAngle(F, roll)
  }
  const grip = useArch(o, pick)
    ? holdPick(
        pick.point,
        bladeRotation(o, pick),
        o.rig?.plectrum?.openness,
        !!o.rig?.plectrum?.rotation,
      )
    : undefined
  if (grip) {
    const q = rotation(hand.rotation)
    F.copy(grip.forward).applyQuaternion(q)
    B.copy(grip.across).applyQuaternion(q)
    D.copy(grip.back).applyQuaternion(q)
  }
  const basis = new T.Matrix4().makeBasis(F, B, D)
  const ref = isPick
    ? pick.point
    : vv(
        0,
        4,
        o.spec.scale -
          (o.rig?.plectrum?.distance ?? (o.spec.id === 'electric' ? 89 : 133)),
      )
  const center = ref
    .clone()
    .add(
      isPick
        ? vv(-19, 59, 18).applyQuaternion(wristTurn(pick))
        : vv(1.5, 42, 13),
    )
  const fan = !isPick ? fingerEnvelope(o) : undefined
  // Rest is a shared posture. As a treble finger prepares to sound,
  // lower the bridge of the palm so it can reach without stretching.
  // Lift the arc for a wide thumb/index pinch. Holding the palm down
  // here forces the index into a hook even at its furthest reach.
  const extensionLoad = fan ? smooth(0.5 * fan.opening) * (1 - stopLoad) : 0
  let resting = fan && !hand.origin && !hand.wrist ? 1 - stopLoad : 0
  for (const h of o.strokes ?? []) {
    if (
      !h.player ||
      h.player === 'thumb' ||
      h.player === 'pick' ||
      h.type === 'hammer' ||
      h.type === 'pull'
    )
      continue
    // Keep a single forearm height through ordinary arpeggios. A wide
    // pinch or a ring crossing needs the lower, extended posture.
    // The shorter ring finger can run out of reach on the outermost
    // string too. Share that reach with the wrist before the pad loads.
    const spread =
      h.player === 'index' && h.string === 1
        ? 0.84
        : h.string >= 4 || (h.player === 'ring' && h.string > 1)
          ? 1
          : h.player === 'ring'
            ? smooth((fan?.carry ?? 0) / 1.7)
            : 0
    resting = Math.min(
      resting,
      1 - spread * (1 - smooth((Math.abs(h.age) - 48) / 141)),
    )
  }
  const arch = 25.5 * resting
  // Decide where the skin goes first. The palm then follows the contacts.
  const strokes = seated
    ? digits.map((name, i) =>
        // A finger swings in its own plane, a thumb across the strings.
        freeStroke(o, pick.strings, name, i, ref, fan, i ? F.z / F.x : 0),
      )
    : []
  if (seated) {
    center.copy(freeCenter(o, pick.strings, ref, basis, strokes, twist))
    // An authored offset carries the whole hand, contacts included.
    for (const s of strokes) s.surface.add(V(hand.offset))
  }
  if (!hand.origin && !hand.wrist && !seated) {
    if (pick.hybrid) {
      center.x += 2
      center.y -= 2
    }
    if (fan) {
      // On a solo index stroke across the treble strings, move the palm
      // with the finger. Stretching the last joint alone leaves the pad
      // short of the loaded wire. Keep authored placement and pinches intact.
      const freeIndex =
        !hand.offset && !hand.rotation && !hand.wrist && !hand.fingers?.index
          ? Math.min(1.6, fan.opening) *
            (1 - fan.thumbReach * smooth(fan.opening - 1)) *
            (1 - stopLoad)
          : 0
      center.x += 8 * freeIndex
      center.y -= 3.6 * freeIndex
      center.x += fan.x - 2 * stopLoad - 14.5 * resting - 5.8 * extensionLoad
      center.y +=
        fan.y + 6 * stopLoad + arch + 7.7 * (1 - resting) + 9.7 * extensionLoad
    }
  }
  if (grip) center.copy(grip.position)
  if (hand.origin) center.copy(V(hand.origin))
  center.add(V(hand.offset))
  // A wrist target tilts the metacarpals as a unit and keeps the wrist seam closed.
  if (hand.wrist) {
    const reach = center.clone().sub(V(hand.wrist))
    if (reach.lengthSq() > 0.01) {
      const q = new T.Quaternion().setFromUnitVectors(
        F,
        reach.clone().normalize(),
      )
      F.applyQuaternion(q)
      B.applyQuaternion(q)
      D.applyQuaternion(q)
      basis.makeBasis(F, B, D).scale(vv(reach.length() / wrist.length(), 1, 1))
    }
  }
  const palm = transform(V(), center, basis.clone())
  const wristAt = wrist.clone().applyMatrix4(palm)
  const { direction: armDir, report: armReport } = armPose(
    true,
    wristAt,
    o.rig?.body,
    hand.arm,
    hand.origin || hand.wrist ? 0 : armSwing(pick),
    loadSource,
    isPick ? 0 : 1,
    playedAt(o, pick.strings),
  )
  const arm = transform(wrist, wristAt, axes(armDir.clone().negate(), B, sg))
  const bones = [palm, arm]
  const report: HandReport = {
    ...armReport,
    origin: pt(center),
    wrist: pt(wristAt),
    arm: pt(wristAt.clone().addScaledVector(armDir, 120)),
    fingers: {} as HandReport['fingers'],
  }
  function stringFit(weight: number, name: Digit) {
    const fit = smooth((weight - 0.6) / 0.4)
    if (fit <= 0 || stopLoad) return fit
    // Fade the vertical surface correction before the ray grazes an
    // edge. Keep full weight throughout the loaded part of a stroke.
    const i = digits.indexOf(name)
    let support = 0
    for (const h of o.strokes ?? []) {
      if ((h.player ?? o.rig?.plectrum?.player) !== name) continue
      if (h.type === 'strum') return fit
      const since = Math.max(
        0,
        h.age,
        -h.age - (!pick.hybrid && i > 0 ? 35 : loadTime(h)),
      )
      const coast = i ? 29 : 31
      support = Math.max(support, smooth(1 - since / coast))
    }
    return fit * support
  }
  const rise =
    pick.strings.reduce(
      (sum, { saddle, pickRest }) =>
        sum + (saddle[1] - pickRest[1]) / (saddle[2] - pickRest[2]),
      0,
    ) / pick.strings.length
  const along = smooth(3 * (pick.brush ?? 0)) * (pick.round ?? 0)
  const held =
    grip &&
    heldHand(
      digits.flatMap((name, i) => {
        const cfg = hand.fingers?.[name] ?? {}
        // Authored joints and targets keep the general solver below.
        if (
          cfg.joints ||
          cfg.target ||
          cfg.approach ||
          (i < 2 && cfg.curl) ||
          (!i && cfg.spread)
        )
          return []
        const distal = V().setFromMatrixColumn(palm, 0)
        const slope = T.MathUtils.clamp(
          distal.z / Math.max(0.3, distal.x),
          -1.4,
          1.4,
        )
        const motion =
          pick.hybrid && i > 1
            ? freeStroke(o, pick.strings, name, i, ref, undefined, slope)
            : undefined
        const passive =
          i > 1 && !cfg.curl ? restingDigit(o, i, pick) : undefined
        const fit = motion && stringFit(motion.weight, name)
        const moved = !!(hand.rotation || hand.offset)
        const { strings } = pick
        return [
          {
            i,
            o,
            strings,
            grip,
            palm,
            moved,
            cfg,
            passive,
            motion,
            fit,
            rise,
            along,
          },
        ]
      }),
    )
  const free =
    seated &&
    fan &&
    freeHand(
      digits.flatMap((name, i) => {
        const cfg = hand.fingers?.[name] ?? {},
          motion = strokes[i]
        if (cfg.joints || cfg.curl || (i && cfg.approach)) return []
        const passive =
          i && !cfg.target && !cfg.offset && !cfg.lift && !cfg.spread
            ? restingDigit(o, i, pick)
            : undefined
        const fit = stringFit(motion.weight, name)
        const { strings } = pick
        return [{ i, o, strings, fan, palm, cfg, passive, motion, fit }]
      }),
    )
  for (const [i, name] of digits.entries()) {
    const chain = rest[i],
      cfg = hand.fingers?.[name] ?? {}
    const settled = (free || held)?.get(i)
    if (settled) {
      report.fingers[name] = settled.path.map(pt) as [
        Point,
        Point,
        Point,
        Point,
      ]
      bones.push(...settled.bones)
      continue
    }
    const m = chain[0].clone().applyMatrix4(palm)
    const passive =
      i > (isPick ? 1 : 0) &&
      !cfg.joints &&
      !cfg.target &&
      !cfg.approach &&
      !cfg.curl
        ? restingDigit(o, i, pick)
        : undefined
    let idle: Vec[] | undefined,
      followRest = 0
    let tip: Vec, dir: Vec | undefined
    // Which way the finger's hinge faces.
    let elbow = V()
    let surface: Vec | undefined,
      weight = 1
    if (isPick && (!pick.hybrid || i < 2)) {
      const thumb = !i
      // Locate the middle of each pad in blade space, then extend to
      // the tip. The thumb crosses the blade and the index folds behind it.
      if (thumb && !grip && !hand.wrist && !hand.origin)
        m.add(vv(10, -7, -7).applyQuaternion(wristTurn(pick)))
      const blade = bladeRotation(o, pick)
      dir = unit(
        thumb ? vv(0.46, -0.75, 0.45) : vv(-0.84, -0.52, -0.12),
      ).applyQuaternion(blade)
      tip = vv(thumb ? 1.7 : 1.3, thumb ? 15.3 : 17, thumb ? -10.28 : 6.84)
        .applyQuaternion(blade)
        .add(ref)
        .addScaledVector(dir, thumb ? 9 : 7)
      elbow = (
        thumb ? vv(-0.66, 0.89, -0.59) : vv(1, 0.86, -0.13)
      ).applyQuaternion(wristTurn(pick))
    } else {
      if (i)
        elbow = F.clone()
          .addScaledVector(D, 0.24)
          .addScaledVector(
            B,
            hand.origin
              ? (i - 2) * 0.065
              : 0.055 + (i - 2) * 0.22 - 0.26 * extensionLoad * Number(i === 1),
          )
      const motion = freeStroke(o, pick.strings, name, i, ref, fan)
      tip = motion.tip
      if (fan && i && !hand.wrist && !hand.origin) {
        if (i === 2) elbow.z -= 0.1 * fan.span
        if (i === 1)
          elbow.z += 0.23 * fan.thumbReach * (1 - smooth(fan.opening))
        // Idle fingers travel with their own knuckles. Reach towards
        // a loose arch, giving the shorter little finger less travel.
        const air = (1 - motion.weight) * (0.69 + 0.31 * resting)
        // Unused fingers follow adjoining tendons with a small delay. The
        // equilibrium pose is built forward from each knuckle. Ease it out
        // as the fingertip acquires a string, including a silent stop.
        const [base, mid, last, fanAngle] = [
          [0, 0, 0, 0],
          [49, 36, 19, -4],
          [35, 51, 25, -2],
          [29, 53, 27, 1.2],
          [22, 59, 30, 5.5],
        ][i]
        const arc = chainPose(
          {
            // Release the resting fan from the knuckle first. The
            // shorter fingers stay more folded than the index.
            curl: [
              base + (passive?.mcp ?? 0) - [0, 14, 10, 7, 4][i] * resting,
              mid + (passive?.pip ?? 0) - 5 * resting,
              last + (passive?.dip ?? 0) - [0, 6, 5, 4, 2][i] * resting,
            ],
            spread:
              fanAngle +
              (passive?.spread ?? 0) -
              (i === 1 ? 7 * (1 - resting) : 0),
          },
          m,
          tip,
          () => [],
          lengths(chain),
          F,
          D,
          sg,
        )
        const aim = arc[3].clone()
        aim.y += Math.max(0, [0, 13, 14, 17, 21][i] - aim.y)
        if (passive && !cfg.offset && !cfg.lift && cfg.spread === undefined) {
          idle = arc
          followRest = (0.74 + 0.17 * resting) * air
        }
        // Gather the free fingers during a thumb brush so the hand
        // passes inside the pickup selector instead of catching it.
        aim.x -= 13 * fan.follow
        tip.lerp(aim, 0.53 * air)
        elbow.addScaledVector(B, (-0.18 + 0.085 * (i - 1)) * air)
        elbow.addScaledVector(D, 0.18 * air)
      }
      surface = motion.surface
      weight = motion.weight
    }
    // A developer-supplied wrist bypasses the blade frame. Preserve the
    // same independent joint response in that local coordinate system.
    let poseCfg = cfg
    // An authored curl counts from a hand held level. Without a pick the palm
    // tips up from there, so the knuckles bend by as much more.
    if (seated && i && cfg.curl)
      poseCfg = { ...cfg, curl: [cfg.curl[0] + 20, cfg.curl[1], cfg.curl[2]] }
    if (!grip && isPick && !pick.hybrid && passive) {
      const [base, hinge, end, spread] = [
        [25, 55, 32, 0],
        [25, 64, 36, -1],
        [27, 66, 32, 2],
      ][i - 2]
      poseCfg = {
        ...cfg,
        spread: cfg.spread ?? spread + passive.spread,
        curl: [base + passive.mcp, hinge + passive.pip, end + passive.dip],
      }
    }
    const lens = lengths(chain)
    // Keep the unloaded thumb just short of the straight-chain
    // singularity. Ease into the cap once, before solving, so another
    // contact iteration cannot move an already-capped joint.
    if (!i && fan && !cfg.target && !cfg.joints && !cfg.curl && !cfg.offset) {
      if (!hand.wrist && !hand.origin) {
        // Give a far reach the needed opposition at the base instead
        // of stretching the last two bones or slipping along the string.
        const spare = lens[0] + lens[1] + lens[2] - tip.distanceTo(m)
        const advance = smooth((4 - spare) / 5.5) * weight
        m.z -= 4.8 * advance
        m.x += 1.5 * advance
      }
      const delta = tip.clone().sub(m)
      const d = delta.length()
      const max = lens[0] + lens[1] + lens[2] - 0.68
      const width = 2.3
      if (d > max - width) {
        const stay = Math.max(0, max + width - d)
        const soft = max - (stay * stay) / (4 * width)
        const plant = smooth((weight - 0.6) / 0.4)
        tip.lerp(m.clone().add(delta.setLength(soft)), 1 - plant)
      }
    }
    // A wide bass/treble interval extends the index and turns the
    // thumb onto the side of the pad. Keep the relaxed recovery when
    // travelling across the hand or clearing a ringing string.
    const naturalThumb =
      !i &&
      fan &&
      !cfg.target &&
      !cfg.joints &&
      !cfg.curl &&
      !cfg.offset &&
      !cfg.approach &&
      !cfg.lift &&
      cfg.twist === undefined &&
      cfg.spread === undefined &&
      !hand.origin &&
      !hand.wrist
    const bassPlant = naturalThumb ? fan.bassStroke : 0
    // Keep the pad presented between notes. Relax at the base,
    // avoiding a second bend under the unloaded end joint.
    const recovery = naturalThumb ? smooth(1 - weight) * (1 - bassPlant) : 0
    const lateral = bassPlant * (0.37 + 0.63 * extensionLoad) + 0.23 * recovery
    if (bassPlant && fan) {
      // A pinch on the inner basses needs room to fold at the saddle.
      // At full extension the end link falls through the next string.
      // Lead with the base and fit from the outer face of the pad.
      const glide =
        fan.bassCrossing *
        (0.25 + 0.75 * Math.max(extensionLoad, stopLoad, fan.bassStop))
      m.z -= 10.2 * glide
      m.x += 3.4 * glide
      m.y -= 1.7 * glide
      tip.y += 5.4 * bassPlant * weight
    }
    // Only the plectrum and fingerstyle strokes prescribe the approach
    // direction. A free thumb gets its own plane of opposition.
    if (!i && fan) {
      // During a bass stroke oppose the thumb across the index.
      // Unwind toward its side as the other fingertips come into play.
      elbow = vv(
        0.65,
        -0.26 + 0.1 * resting - 0.012 * lateral,
        0.23 + 0.06 * resting,
      )
    }
    elbow.addScaledVector(B, 0.02)
    // Guide the last link into a bare stroke without pinning the pad in
    // space. The solver can relax an unreachable approach to keep its
    // length. Explicit joint chains and authored curls take precedence.
    const approach = fan && cfg.approach ? V(cfg.approach) : undefined
    // Standing a finger up to stop a string needs a flatter distal
    // joint than a free stroke. Let the distal curl return in flight.
    const coupling =
      (i === 1 && fan ? 0.53 - 0.13 * extensionLoad : 0.52) -
      (i === 1 ? 0.035 * stopLoad : 0) +
      0.027 * resting * (1 - weight) +
      0.009 * i
    // Keep a shallow continuous arc through the IP joint on the way
    // back to the bass. Let the saddle carry the change in reach.
    // Blend back to full opposition for a wide pinch or a planted stop.
    const opposition = -0.29 + 0.08 * weight + 0.83 * lateral
    const thumbBend = naturalThumb
      ? T.MathUtils.lerp(
          0.035 - 0.075 * bassPlant + 0.04 * weight,
          opposition,
          smooth(Math.max(extensionLoad, stopLoad)),
        )
      : opposition
    const articulate = () => {
      if (approach && approach.lengthSq() > 1e-8) {
        const automatic = curlDirection(
          m,
          tip,
          elbow,
          lens,
          i ? coupling : 0.35,
        )
        const want = unit(approach.clone())
        const turn = new T.Quaternion().setFromUnitVectors(automatic, want)
        const dir = automatic.applyQuaternion(
          new T.Quaternion().slerp(turn, smooth(weight)),
        )
        return solve(m, tip, dir, elbow, lens)
      }
      // Recompute the approach after applying the authored tap target.
      // A fixed direction from the resting hand twists the index in flight.
      // During a pinch, support the string with the long edge of
      // the pad. Distribute the bend across both thumb joints.
      const aim = dir
        ? dir
        : curlDirection(m, tip, elbow, lens, i || !fan ? coupling : thumbBend)
      const support = lateral
        ? elbow.clone().applyAxisAngle(unit(tip.clone().sub(m)), 0.19 * lateral)
        : elbow
      return solve(m, tip, aim, support, lens)
    }
    // The outer knuckles form an arch. When the index folds underneath
    // a pick, cup each neighbouring ray around it in its own plane.
    const cup =
      isPick && i > 1 && !pick.hybrid ? [0, 0, 0.238, 0.249, 0.235][i] : 0
    const forward = cup ? F.clone().applyAxisAngle(D, -cup) : F
    const dorsal = cup
      ? D.clone().applyAxisAngle(forward, 0.18 + 0.026 * (i - 2))
      : D
    let path = chainPose(poseCfg, m, tip, articulate, lens, forward, dorsal, sg)
    // Clear the raised electric volume knob with the free little
    // finger. Pivot at the knuckle rather than shortening the links.
    if (
      isPick &&
      i === 4 &&
      o.spec.id === 'electric' &&
      !cfg.joints &&
      !cfg.target
    ) {
      const tip = path[3]
      const lift =
        smooth((34 - tip.y) / 15) *
        smooth((tip.x - 34) / 20) *
        smooth((tip.z - 578) / 24)
      if (lift) {
        const axis = unit(path[3].clone().sub(path[0]).cross(up))
        for (let j = 1; j < 4; j++)
          path[j]
            .sub(path[0])
            .applyAxisAngle(axis, 0.27 * lift)
            .add(path[0])
      }
    }
    if (idle && followRest) {
      // Follow the knuckle around the arc instead of shortening the
      // finger along a chord. Let its last link trail in either direction.
      const curled = [path[0]]
      const lag = (passive?.phase ?? 0) * followRest * (1 - followRest)
      for (let j = 1; j < 4; j++) {
        const segment = path[j]
          .clone()
          .sub(path[j - 1])
          .normalize()
        const free = idle[j]
          .clone()
          .sub(idle[j - 1])
          .normalize()
        const turn = new T.Quaternion().setFromUnitVectors(segment, free)
        const u = followRest + 0.48 * (j - 2) * lag
        segment.applyQuaternion(new T.Quaternion().slerp(turn, u))
        curled.push(curled[j - 1].clone().addScaledVector(segment, lens[j - 1]))
      }
      path = curled
    }
    if (
      i &&
      (!isPick || (pick.hybrid && i >= 2)) &&
      !cfg.joints &&
      !cfg.target &&
      !cfg.curl &&
      !cfg.lift &&
      !cfg.offset &&
      !cfg.spread
    ) {
      // A resting tip must clear the other wires as the thumb plays.
      // Swing the whole finger from its knuckle. Retain bone lengths,
      // ease off during preparation and yield to an intentional stop.
      const release = fan
        ? (o.strokes ?? []).reduce(
            (r, h) =>
              h.player === name
                ? Math.max(r, smooth(h.age / 45) * smooth((170 - h.age) / 70))
                : r,
            0,
          )
        : 0
      const air = Math.max(
        fan ? smooth((0.995 - weight) / 0.28) : smooth((0.96 - weight) / 0.55),
        release * smooth((0.999 - weight) / 0.15),
      )
      if (air > 0) {
        const floor = Math.max(
          ...pick.strings.map((row) => single(row)[1] + row.radius),
        )
        const fingertip = path[3]
        // Recover a slight curl before lifting the entire finger.
        const bend = smooth((floor + 12 - fingertip.y) / 10)
        if (bend > 0) {
          const axis = unit(
            path[2].clone().sub(path[1]).cross(path[3].clone().sub(path[2])),
          )
          for (let l = 2; l <= 3; l++)
            path[l]
              .sub(path[1])
              .applyAxisAngle(axis, air * bend * 0.12)
              .add(path[1])
        }
        for (let j = 3; j >= 1; j--) {
          const reach = path[j].clone().sub(m)
          const radius = reach.length()
          const restHeight =
            floor + [0, 9.7, 10.7, 10.6, 8.6][i] + (j === 1 ? 1.4 : 0)
          if (path[j].y >= restHeight || radius < 1) continue
          const flat = reach.clone().setY(0)
          if (flat.lengthSq() < 1e-6) flat.copy(F).setY(0)
          const axis = flat.cross(up).normalize()
          const target = Math.asin(
            T.MathUtils.clamp((restHeight - m.y) / radius, -1, 1),
          )
          const delta =
            air *
            (target - Math.asin(T.MathUtils.clamp(reach.y / radius, -1, 1)))
          for (let l = 1; l <= 3; l++)
            path[l].sub(m).applyAxisAngle(axis, delta).add(m)
        }
        // Fan the free fingers only as far as needed to recover a
        // finger's width at the middle and distal joints.
        if (fan && i >= 2 && !cfg.target) {
          const neighbor = report.fingers[digits[i - 1]]
          let arc = i === 3 ? 0.16 * fan.follow : 0
          for (let j = 2; j <= 3; j++) {
            const p = path[j],
              prev = neighbor[j]
            const side = Math.hypot(p.x - prev[0], p.y - prev[1])
            const radius = j === 2 ? 19 : 18
            const need =
              radius - Math.hypot(side, p.z - prev[2]) + (i === 3 ? 2 : 0)
            arc = Math.max(arc, need / Math.max(32, p.distanceTo(m)))
          }
          if (arc > 0) {
            const axis = unit(
              path[2]
                .clone()
                .sub(m)
                .cross(vv(0, 0, 1)),
            )
            for (let j = 1; j < 4; j++)
              path[j]
                .sub(m)
                .applyAxisAngle(
                  axis,
                  Math.min(0.19, arc) *
                    (i === 3 ? smooth((0.999 - weight) / 0.11) : air),
                )
                .add(m)
          }
        }
      }
    }
    // On the outer edge of a broad sweep lift the middle finger over
    // the selector. Rotate all links together and preserve the grip.
    if (
      (!isPick || !pick.hybrid || weight < 0.4) &&
      i === 2 &&
      o.spec.id === 'electric' &&
      passive &&
      !cfg.offset &&
      !cfg.lift &&
      cfg.spread === undefined
    ) {
      const end = path[3]
      const clearance =
        smooth((end.x - 43) / 15) *
        smooth((38 - end.y) / 10) *
        smooth((33 - Math.abs(end.z - 559)) / 13)
      if (clearance > 0) {
        const axis = unit(end.clone().sub(path[0]).cross(up))
        for (let j = 1; j < 4; j++)
          path[j]
            .sub(path[0])
            .applyAxisAngle(axis, (isPick ? 0.21 : 0.46) * clearance)
            .add(path[0])
      }
    }
    if (poseCfg !== cfg) {
      const move = V(cfg.offset).addScaledVector(up, cfg.lift ?? 0)
      path.forEach((p, j) => p.addScaledVector(move, j / 3))
    }
    function bone(j: number) {
      const local = axes(
        chain[j + 1].clone().sub(chain[j]),
        i === 0
          ? vv(0, -1, 0.26).cross(chain[j + 1].clone().sub(chain[j]))
          : up,
        1,
      ).invert()
      const bend = path[j + 1].clone().sub(path[j])
      // Transport the frame through flexion. Projecting onto a fixed
      // axis independently at each joint can roll the fingertip over.
      const axis = (k: number) => unit(path[k + 1].clone().sub(path[k]))
      const t = axis(i ? 0 : 2)
      const back = isPick
        ? vv(-0.92, 0.16, -0.66)
        : vv(
            -0.27 - 0.14 * (fan?.opposition ?? 0),
            1,
            0.45 + 0.12 * (fan?.drive ?? 0),
          )
      const transverse = cup
        ? dorsal.clone().cross(forward).multiplyScalar(sg)
        : B
      const side = i
        ? transverse.clone().addScaledVector(t, -transverse.dot(t))
        : t.clone().cross(back)
      for (let k = i ? 0 : 2; k !== j;) {
        k += i ? 1 : -1
        const next = axis(k)
        side.applyQuaternion(new T.Quaternion().setFromUnitVectors(t, next))
        t.copy(next)
      }
      if (!i && j < 2) {
        // Anchor the thumb web to its metacarpal. Carry the remaining
        // roll into the proximal phalanx without twisting the palm.
        const from = unit(chain[j + 1].clone().sub(chain[j]))
        const acrossThumb = vv(0, -1, 0.26)
          .cross(from)
          .normalize()
          .transformDirection(basis)
        from.transformDirection(basis)
        acrossThumb.applyQuaternion(
          new T.Quaternion().setFromUnitVectors(from, t),
        )
        const target = side.normalize()
        const delta = Math.atan2(
          t.dot(acrossThumb.clone().cross(target)),
          acrossThumb.dot(target),
        )
        side
          .copy(acrossThumb)
          .applyAxisAngle(t, delta * (j === 0 ? 0.28 : 0.92))
      }
      // Apply opposition progressively from the saddle into the pad.
      // Keep the thumb's lateral edge against the string.
      const opposition =
        !i && !isPick
          ? (-1.06 -
              0.02 * resting -
              (cfg.twist === undefined
                ? 0.413 * bassPlant + 0.16 * recovery
                : 0)) *
            [0.05, 0.83, 1][j]
          : 0
      const world = axes(bend, side, sg, (cfg.twist ?? 0) * degree + opposition)
      const stretch = Math.max(
        0.001,
        bend.length() / chain[j + 1].distanceTo(chain[j]),
      )
      world.scale(vv(stretch, 1, 1))
      return transform(chain[j], path[j], world.multiply(local))
    }
    // Stop fitting the pad to the wire before it leaves the contact
    // patch. Otherwise the ray can miss on the next millisecond and
    // drop several millimetres of correction in one frame.
    const fit = stringFit(weight, name)
    if (
      surface &&
      fit > 0 &&
      !cfg.target &&
      !cfg.curl &&
      !cfg.joints &&
      !cfg.offset &&
      !cfg.spread
    ) {
      const beforeFit = path
      surface.y += cfg.lift ?? 0
      for (let pass = 0; pass < (fan && !i ? 4 : 2); pass++) {
        const distal = bone(2)
        let y = padHeight(i, distal, surface)
        if (fan && !i && surface.x < -8) {
          // Check the shoulder as well as the centre. Across the wound
          // strings the first point of contact is nearer the free edge.
          const shoulder = surface.clone()
          shoulder.z -= 1.42 * smooth((-surface.x - 8) / 13)
          y = Math.min(y, padHeight(i, distal, shoulder))
        }
        if (!Number.isFinite(y) || Math.abs(surface.y - y - 0.025) < 0.006)
          break
        const correction = Math.min(2.5, Math.max(-2.5, surface.y - y - 0.025))
        tip.y += correction * fit
        path = articulate()
      }
      // Preserve the already animated rest pose as surface fitting
      // engages. Interpolate directions and retain every bone length.
      if (path !== beforeFit && fit < 1) {
        const next = [beforeFit[0]]
        for (let j = 1; j < 4; j++) {
          const segment = beforeFit[j]
            .clone()
            .sub(beforeFit[j - 1])
            .lerp(path[j].clone().sub(path[j - 1]), fit)
          next.push(next[j - 1].clone().add(segment.setLength(lens[j - 1])))
        }
        path = next
      }
    }
    report.fingers[name] = path.map(pt) as [Point, Point, Point, Point]
    bones.push(bone(0), bone(1), bone(2))
  }
  return { report, bones }
}
