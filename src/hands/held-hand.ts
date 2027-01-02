import * as T from 'three/webgpu'
import {
  clamp,
  digits,
  single,
  smooth,
  type DigitPose,
  type Playing,
  type StringPose,
} from '../performance.ts'
import { V, degree, type Vec } from './math.ts'
import { anatomy, padHeight } from './bind.ts'
import { type holdPick } from './pick-arch.ts'
import { closing, released } from './free-hand.ts'
import { meeting, plantPoint } from './fingerstyle.ts'
import { type restingDigit, palmRest } from './picking-stroke.ts'
import {
  clearance,
  limitSoft,
  pose,
  reachFinger,
  reachThumb,
  rollLinks,
  touch,
  plucking,
  underside,
  type Joints,
  type Knuckle,
  type Saddle,
} from './joints.ts'

export type HeldDigit = {
  i: number
  o: Playing
  grip: ReturnType<typeof holdPick>
  palm: T.Matrix4
  // The palm was moved by hand, away from where the pick would have it.
  moved?: boolean
  cfg: DigitPose
  passive?: ReturnType<typeof restingDigit>
  // Only the free fingers of a hybrid grip pluck for themselves.
  motion?: { surface: Vec; weight: number }
  fit?: number
  // 1 while the hand still has to bring the finger to its string.
  far?: number
  // The string its neighbour plays while it waits, and how much it minds.
  mate?: { x: number; z: number; weight: number }
  strings: StringPose[]
  // Strings rise toward the bridge by this much for every millimetre.
  rise: number
  // How far a strum has the hand along the strings, toward the bridge.
  along?: number
}
const place = (i: number, palm: T.Matrix4, joints: Joints) => {
  const { bones, points } = pose(i, joints)
  return {
    bones: bones.map((m) => m.premultiply(palm)),
    path: points.map((p) => p.applyMatrix4(palm)),
  }
}
// The end joint of the digit that the string pushes against gives by up to so many
// degrees: that of the thumb on the way down, that of the index on the way up. The
// other one closes a little. The other joints follow, so the pads stay on the pick.
const gives = [6, 9]
// How hard the strings push the pick, from -1 on the way up to 1 on the way down. The
// grip firms up just before a note and takes longer to relax.
function pushed(o: Playing) {
  let sum = 0
  for (const h of o.strokes ?? []) {
    if ((h.player ?? 'pick') !== 'pick') continue
    const near = smooth(1 - Math.abs(h.age) / (h.age < 0 ? 25 : 60))
    sum += h.direction === 'up' ? -near : near
  }
  return Math.tanh(sum)
}
function give({ i, o, grip }: HeldDigit, joints: Joints) {
  const load = pushed(o) * (i ? -1 : 1)
  const by = gives[i] * degree * (load > 0 ? load : 0.4 * load)
  if (!by) return joints
  // Where the middle of the pad lies on the pick, as the last bone sees it.
  const still = new T.Matrix4()
  const { bones, path } = place(i, still, joints)
  const inward = grip.normal
    .clone()
    .transformDirection(
      new T.Matrix4()
        .makeBasis(grip.forward, grip.across, grip.back)
        .transpose(),
    )
    .multiplyScalar(i ? -7 : 7)
  const pad = path[3].clone().add(inward)
  const own = pad.clone().applyMatrix4(bones[2].clone().invert())
  const [middle, end] = joints.bend
  const tip = path[3].clone()
  // It rocks there, so it backs off for the end of the pad that would dig in.
  pad.addScaledVector(inward, (-5 / 7) * Math.abs(Math.sin(by)))
  let next = joints
  for (let pass = 0; pass < 5; pass++) {
    next = i
      ? reachFinger(i, tip, (end - by) / middle)
      : reachThumb(tip, { ip: end - by, twist: (joints.base as Saddle).twist })
    tip.add(pad).sub(own.clone().applyMatrix4(place(i, still, next).bones[2]))
  }
  return next
}
// Put a pad back on its face of the blade from a palm that has moved. Look at
// the hand with that face as the floor, so the pad comes down on it squarely.
function pinch({ i, grip, palm }: HeldDigit, joints: Joints) {
  const { forward, across, back, position, normal } = grip
  const own = new T.Matrix4()
    .makeBasis(forward, across, back)
    .setPosition(position)
  const floor = new T.Matrix4().makeRotationFromQuaternion(
    new T.Quaternion().setFromUnitVectors(
      normal.clone().multiplyScalar(i ? 1 : -1),
      new T.Vector3(0, 1, 0),
    ),
  )
  const held = place(i, own, joints)
  const at = held.path[3]
    .applyMatrix4(floor)
    .add(underside(i, floor.clone().multiply(held.bones[2])))
  const [middle, last] = joints.bend
  return touch(
    i,
    floor.clone().multiply(palm),
    at,
    i
      ? { ratio: last / middle }
      : { ip: last, twist: (joints.base as Saddle).twist },
    6,
  )
}
// A loose middle joint closes no further than this by itself.
const most = 100.8 * degree
const extension = (flex: number) => limitSoft(flex, -0.4, 1.62, 0.26)
// Where the fingers of a hybrid grip wait: just above the string they play next, a
// little outside it, or beside the pick once that has moved on to the treble. From
// here a pluck is a small movement of the same finger. Two fingertips are wider than
// the gap between two strings, so the ring finger waits further along. In
// millimetres from middle to little finger.
const wait = {
  string: [2, 1, 1],
  outside: [2, 6, 12],
  above: [11, 10, 26],
  along: [0, 12, 18],
  // No nearer to the tip of the pick than this, and no further off.
  near: [9, 20, 40],
  far: [36, 53, 64],
  // How near to that place, from the fan of a hand with nothing to pluck.
  share: [1, 1, 0.45],
}
// The larger of two numbers, rounded where they meet.
const larger = (a: number, b: number) => 0.5 * (a + b + Math.hypot(a - b, 6))
function hover(digit: HeldDigit): Joints<Knuckle> {
  const { i, o, palm, grip, passive, strings, mate, rise, along = 0 } = digit
  const own = i - 2
  const { tip } = grip
  const over = (n: number) => plantPoint(o, strings[6 - n], digits[i], true)
  let sum = 0.5
  const at = over(wait.string[own]).multiplyScalar(sum)
  for (const h of o.strokes ?? []) {
    if (h.player !== digits[i] || h.type !== 'pluck') continue
    const near = smooth(1 - Math.abs(h.age) / 380)
    sum += near
    at.addScaledVector(over(h.string), near)
  }
  at.divideScalar(sum).add(
    V([wait.outside[own], wait.above[own], wait.along[own]]),
  )
  const reach = -larger(tip.x - at.x, -wait.far[own])
  at.x = tip.x + larger(reach, wait.near[own])
  // Fingers keep their order across the strings. The ring finger also stays on
  // the bridge side of a middle finger that curls in, and the middle finger waits
  // low beside a ring finger that plays, where it does not cover it.
  if (mate) {
    const side = own ? 1 : -1
    const past = side * (mate.x - at.x) + 9
    at.x += 0.5 * mate.weight * side * (past + Math.hypot(past, 4))
    if (own) at.z += mate.weight * larger(mate.z - at.z + 9, 0)
    else at.sub(V([6, 7, 0]).multiplyScalar(mate.weight))
  }
  // It goes along with a hand that strums. Left behind, the ring finger ended up in
  // the middle one.
  at.add(V([0, rise * along, along]))
  const joints = reachFinger(i, at.applyMatrix4(palm.clone().invert()), 0.6)
  joints.base.flex += (passive?.mcp ?? 0) * degree
  joints.bend[0] += (passive?.pip ?? 0) * degree
  joints.bend[1] += (passive?.dip ?? 0) * degree
  return joints
}
// Side to side travel of a knuckle, from the middle of its range. The digits
// that hold the pick leave less room for a finger that leans their way.
const spread = 18.5 * degree
const lean = [0, 0, 8, 10]
const padWidth = 14.5
// A finger with nothing to play floats over the strings and the body. The pickup
// switch of the electric stands in its way beside the treble strings.
const lever = { x: 76, z: 558, half: 4, top: 27.7 }
// The volume knobs of the two electrics stand where the little finger comes down.
const knobs = [
  { x: 51, z: 612, half: 13, top: 11 },
  { x: 68, z: 625, half: 12, top: 11 },
]
// The nearer the hand is to it, the deeper the loose fingers tuck, unless they are
// folded further already. They lean away from it together.
const deep = [85, 79, 60]
const away = [7, 4, 4]
// Half a fingertip, and the air left around the switch.
const flesh = 8
const air = 7
// How high the bone has to be to pass over something that stands on the body: half a
// fingertip and some air where it is right above, less where only its side is.
const over = (p: Vec, { x, z, half, top }: typeof lever, air: number) => {
  const aside = Math.hypot(p.x - x, p.z - z) - half - 9
  return top + flesh + air - 0.55 * (aside + Math.hypot(aside, 8))
}
// 0 while the hand is over the bass strings, 1 once this finger is beside the switch.
const bySwitch = ({ i, o, palm }: HeldDigit) => {
  if (o.spec.id !== 'electric') return 0
  const { x } = anatomy().rest[i][0].clone().applyMatrix4(palm)
  return smooth((x - [2, 8, 16][i - 2]) / 34)
}
function float(
  digit: HeldDigit,
  joints: Joints<Knuckle>,
  // How much of the lift it takes, and its usual height above the strings plus
  // `extra`.
  share = 1,
  extra = 0,
  // How far it tucks in beside the switch.
  tuck = 1,
  switchClearance = 0,
) {
  const { i, o, palm, strings } = digit
  const { base, bend } = joints
  const from = [base.flex, ...bend]
  // A curl that is written down stays as it is. Only the big knuckle makes way then.
  const free = digit.cfg.curl ? 0 : 1
  const low = single(strings[0])[1] + [10, 10.5, 11][i - 2] + extra
  // How a finger rises. An open one swings up from the big knuckle. A curled one
  // hangs under its knuckle, where that would throw the tip outward, so its middle
  // joint closes as the knuckle opens and draws the tip up, by a part of that.
  const rise = (part: number) => {
    const [root, joint, knuckle, end] = place(i, palm, joints).path
    const ahead = joint.clone().sub(root).setY(0).normalize()
    const under = joint.clone().sub(end).dot(ahead)
    const curled =
      free *
      smooth((under + 14) / 36) *
      smooth((most - bend[0]) / (14 * degree))
    const close =
      (part * curled * (root.y - end.y)) / Math.max(18, joint.y - end.y)
    return {
      close,
      // From the middle of the second link to the tip, each with the height it
      // gains as the big knuckle opens.
      points: [
        joint.clone().lerp(knuckle, 0.4),
        joint.clone().lerp(knuckle, 0.7),
        knuckle,
        knuckle.clone().lerp(end, 0.5),
        end,
      ].map((p) => ({
        p,
        gain: Math.max(
          25,
          p.clone().sub(root).dot(ahead) +
            close * joint.clone().sub(p).dot(ahead),
        ),
      })),
    }
  }
  // How high is settled from where the finger hangs, so that a lift that brings it
  // nearer to something does not ask for more.
  const lift = (height: (p: Vec) => number, part = 1) => {
    const goal = rise(part).points.map(({ p }) => {
      const lack = height(p) - p.y
      return p.y + 0.5 * (lack + Math.hypot(lack, 4))
    })
    for (let pass = 0; pass < 3; pass++) {
      const { close, points } = rise(part)
      const turn = Math.max(
        ...points.map(({ p, gain }, k) => (goal[k] - p.y) / gain),
      )
      base.flex -= turn
      bend[0] += close * turn
    }
  }
  const electric = o.spec.id === 'electric'
  const near = tuck * bySwitch(digit)
  if (near) {
    const loose = smooth((bend[0] - 25 * degree) / (25 * degree))
    bend[0] = T.MathUtils.lerp(
      bend[0],
      Math.max(bend[0], deep[i - 2] * degree),
      near * loose * free,
    )
    base.side -= away[i - 2] * degree * near * loose
  }
  // Over the strings it closes less, or it would snap shut whenever the hand dips.
  lift(() => low, 0.45 + 0.55 * bySwitch(digit))
  if (electric) {
    // Whatever still reaches it goes over the top. Beside it there is room.
    lift((p) => over(p, lever, air + switchClearance))
    // Curled, the little finger meets the volume knobs with its last joint first. A
    // strum brings the others there too, on its way down.
    const down = i < 4 ? smooth((digit.along ?? 0) / 10) : 0
    const beside = i === 4 && !digit.motion ? 1 : down
    if (beside) {
      const [flex, curl] = [base.flex, bend[0]]
      for (const knob of knobs) lift((p) => over(p, knob, 3))
      base.flex = T.MathUtils.lerp(flex, base.flex, beside)
      bend[0] = T.MathUtils.lerp(curl, bend[0], beside)
    }
  }
  // Where the big knuckle stops, the middle joint opens for the rest.
  const short = extension(base.flex) - base.flex
  if (free)
    bend[0] = limitSoft(bend[0] - 0.47 * smooth(short / 0.5), -1, most, 0.12)
  base.flex = T.MathUtils.lerp(from[0], base.flex, share)
  bend[0] = T.MathUtils.lerp(from[1], bend[0], share)
}
// A finger in the air still makes way until this long before it lands, in ms.
const landing = 30
type Contact = { at: Vec; near: number }
// MCP, PIP, DIP and spread in degrees when resting on the bridge.
const restingAngles = [
  [-10, 48, 23, 0],
  [-14, 36, 18, 0],
  [-18, 24, 10, 3],
]

// The free fingers fold in as the heel takes weight. They do not pull
// the pick off its string or move the heel along the bridge.
const folded = [
  [-5, 65, 31, 0],
  [-7, 59, 29, 0],
  [-9, 51, 22, 3],
]
// A digit of a hand that holds a pick. The blade decides where the palm is and
// the authored grip decides the joints, so nothing here moves a knuckle.
function heldJoints(digit: HeldDigit & { beside?: Contact }): {
  joints: Joints
  contact?: Contact
  // Where a plucking finger waits, and how far it has turned at its big knuckle from there.
  waits?: Joints<Knuckle>
  turned?: number
} {
  const { i, grip, palm, cfg, passive, motion, fit = 0 } = digit
  const joints = grip.joints(i, cfg, passive, !!motion)
  if (i > 1 && !motion) {
    const j = joints as Joints<Knuckle>
    const { o } = digit
    // Unfold early enough to clear the controls as the wrist descends.
    // Keep the posture through short gaps and relax after the heel lifts.
    let relax = 0
    if (cfg.curl === undefined && cfg.spread === undefined && o.strokes) {
      for (const s of o.strokes)
        if (s.type === 'palmMute')
          relax = Math.max(
            relax,
            smooth(1 - Math.max(0, -s.age - 120, s.age - 220) / 155),
          )
    }
    const f = relax * (1 - (o.rig?.plectrum?.openness ?? 0))
    if (f > 0) {
      const seated = smooth(((palmRest(o)?.amount ?? 0) - 0.25) / 0.75)
      const neutral = restingAngles[i - 2].map((a, k) =>
        T.MathUtils.lerp(a, folded[i - 2][k], seated),
      )
      j.base.flex = T.MathUtils.lerp(
        j.base.flex,
        (neutral[0] + (passive?.mcp ?? 0)) * degree,
        f,
      )
      j.base.side = T.MathUtils.lerp(
        j.base.side,
        -(neutral[3] + (passive?.spread ?? 0)) * degree,
        f,
      )
      j.bend[0] = T.MathUtils.lerp(
        j.bend[0],
        (neutral[1] + (passive?.pip ?? 0)) * degree,
        f,
      )
      j.bend[1] = T.MathUtils.lerp(
        j.bend[1],
        (neutral[2] + (passive?.dip ?? 0)) * degree,
        f,
      )
    }
    // Check clearance after folding. The middle joints pass the selector
    // before the tips, so allow about one finger radius above the lever.
    float(digit, j, 1, 0, 1, f * 9)
  }
  if (digit.moved && i < 2) return { joints: pinch(digit, joints) }
  if (i < 2) return { joints: give(digit, joints) }
  if (!motion || cfg.curl) return { joints }
  // It waits between the loose fan of a hand with nothing to pluck and its string,
  // and closes in from there.
  const rest = grip.joints(i, cfg, passive, false, true) as Joints<Knuckle>
  const near = hover(digit)
  // A place almost under the knuckle asks for any angle to the side. A waiting
  // finger leans no further toward the index than one that plays.
  near.base.side = limitSoft(near.base.side, -1, lean[i] * degree, 0.06)
  // Nor does its knuckle open further than it can.
  near.base.flex = extension(near.base.flex)
  const share = wait.share[i - 2]
  const close = share + (1 - share) * 0.77 * (digit.mate?.weight ?? 0)
  rest.base.flex += close * (near.base.flex - rest.base.flex)
  rest.base.side += close * (near.base.side - rest.base.side)
  for (const k of [0, 1]) rest.bend[k] += close * (near.bend[k] - rest.bend[k])
  // The middle finger waits closed enough. The others tuck in a little, and more
  // once the hand is past the strings and right over the switch.
  float(digit, rest, 1, -2, i > 2 ? 0.25 + 0.3 * bySwitch(digit) ** 2 : 0)
  const { surface, weight } = motion
  const { out, facing, shift, press } = meeting(
    digit.o,
    digit.strings,
    digits[i],
  )
  surface.add(shift)
  const at = surface.clone()
  const wire = surface.clone()
  const along = (slide: number) => {
    for (const p of [at, wire]) {
      p.z += slide
      p.y += slide * digit.rise
    }
  }
  if (digit.beside) {
    // Two pads are wider than the gap between two strings, so the second one
    // lands further along. It stays there while both follow through.
    const { at: other, near } = digit.beside
    const stagger = Math.sqrt(
      Math.max(1, padWidth ** 2 - (wire.x - other.x) ** 2),
    )
    const lack = other.z + stagger - wire.z
    const slide = 0.5 * (lack + Math.hypot(lack, 1.5)) * near * weight
    along(slide)
  }
  const shape = { ratio: 0.5, pulp: plucking, facing }
  // It can curl past the pick on the far side of the index once the wire is gone.
  const room = (lean[i] - 9 * (1 - weight)) * degree
  let side = 0
  const seat = () => {
    const joints = touch(i, palm, at, shape) as Joints<Knuckle>
    side = joints.base.side
    joints.base.side = limitSoft(side, -1, room, 0.06)
    return joints
  }
  let active = seat()
  const aside = palm.elements[6]
  for (let pass = 0; pass < 8 && weight > 0; pass++) {
    const { bones, path } = place(i, palm, active)
    // Meet the wire a little further along when the knuckle is out of spread.
    // This belongs to the pose, so it stays when the pad has left the wire.
    const slide =
      (0.35 *
        (side - limitSoft(side, -spread, lean[i] * degree, 0.06)) *
        path[3].distanceTo(path[0])) /
      Math.max(0.5, -aside)
    const y = fit > 0 ? padHeight(i, bones[2], wire, out) : wire.dot(out) - 0.05
    // The pad no longer covers the wire.
    const gap = Number.isFinite(y) ? wire.dot(out) - y - 0.05 - press : 0
    if (Math.abs(gap) < 0.004 && Math.abs(slide) < 0.02) break
    at.addScaledVector(out, Math.min(1.5, Math.max(-1.5, gap)) * fit)
    along(slide)
    active = seat()
  }
  // Follow the knuckle around its arc. The end joint trails a little.
  const free = 1 - weight
  const lag = (passive?.phase ?? 0) * free * (1 - free)
  const mix = T.MathUtils.lerp
  const joined: Joints<Knuckle> = {
    base: {
      flex: mix(active.base.flex, rest.base.flex, free - 0.3 * lag),
      side: mix(active.base.side, rest.base.side, free),
    },
    bend: [
      mix(active.bend[0], rest.bend[0], free),
      mix(active.bend[1], rest.bend[1], free + 0.3 * lag),
    ],
  }
  // It goes on into the open space under the palm, clear of the pick.
  const more = closing(digit.o, i, true)
  joined.base.flex += more * onward[i][0] * degree
  for (const k of [0, 1]) joined.bend[k] += more * onward[i][k + 1] * degree
  // Off its string it passes over the switch, and over the other strings while
  // its own is still far away.
  const { far = 0 } = digit
  const off = 1 - (1 - far) * (1 - released(digit.o, digits[i], 20, landing))
  if (off > 0) float(digit, joined, off, -2.5 - 30 * (1 - far), 0)
  return {
    contact: { at: wire, near: weight },
    joints: joined,
    waits: rest,
    turned: joined.base.flex - rest.base.flex,
  }
}
// How far a finger beside the pick goes on closing after its note, in degrees at
// the big knuckle, the middle and the end joint. It is folded more than a bare one
// before it starts, so the joints share the way.
const onward = [
  [0, 0, 0],
  [0, 0, 0],
  [6, 12, 8],
  [7, 3, 1],
  [0, 0, 0],
]
// Neighbouring fingers can lean together only so far before they touch. The
// one that is waiting gives way, and the little finger follows the ring.
const closest = 10 * degree
const follows = 0.62
// How far apart two knuckles bend before one pulls on the other.
const kin = 31 * degree
// A pick that has already moved on to the treble takes the hand with it. The
// finger then lets go of its string and trails beside the blade.
function reachable(digit: HeldDigit): HeldDigit {
  const { motion, fit = 0, grip } = digit
  if (!motion) return digit
  const surface = motion.surface.clone()
  const behind = grip.tip.x + 5 - surface.x
  // Not while it is drawing the string.
  const loose = released(digit.o, digits[digit.i])
  surface.x += 0.5 * loose * (behind + Math.hypot(behind, 1.5))
  const hold = 1 - loose * smooth(behind / 16)
  return {
    ...digit,
    motion: { surface, weight: motion.weight * hold },
    fit: fit * hold,
    far: smooth((behind - 2 + 5 * loose) / 9),
  }
}
type Held = HeldDigit & { joints: Joints }
// The middle finger that has let go of its string curls into the palm below the
// index. Meanwhile it keeps this much air to it, from bone to bone in mm, so that
// the two stay apart to the eye as well. On its string it may come nearer.
const aloof = { off: 18.5, on: 13 }
function keepOff(held: Held[]) {
  const [index, middle] = [1, 2].map((n) => held.find((d) => d.i === n))
  if (!index || !middle?.motion || middle.cfg.curl) return
  const strokes = (middle.o.strokes ?? []).filter((h) => h.type === 'pluck')
  const since = strokes.filter((h) => h.player === 'middle' && h.age > 0)
  const age = Math.min(...since.map((h) => h.age))
  let loose =
    released(middle.o, 'middle', 40, 2 * landing) *
    (1 - smooth((age - 140) / 120))
  // A ring finger that plays on its own meanwhile needs the space.
  for (const h of strokes)
    if (h.player === 'ring' && Math.abs(h.age - age) > 30)
      loose *= smooth((Math.abs(h.age) - (h.age > 0 ? 30 : 40)) / 120)
  if (!(loose > 0)) return
  const room = T.MathUtils.lerp(aloof.on, aloof.off, loose)
  const other = place(1, index.palm, index.joints).path
  const { base, bend } = middle.joints as Joints<Knuckle>
  const from = base.side
  // It leans away and folds its middle joint. The big knuckle hardly opens for it.
  const give = (flex: number, side: number, fold: number) => {
    base.flex += 0.3 * flex
    base.side += side
    bend[0] += 0.6 * fold
    bend[1] += 0.36 * fold
  }
  for (let pass = 0; pass < 3; pass++) {
    const own = place(2, middle.palm, middle.joints).path
    const { gap, way } = nearest(own, other)
    const lack = room - gap
    if (lack < -4 || (pass && lack < 0.1)) break
    const step = 1e-3
    const gains = [0, 1, 2].map((k) => {
      const [flex, side, fold] = [0, 1, 2].map((n) => (n === k ? step : 0))
      give(flex, side, fold)
      const tip = place(2, middle.palm, middle.joints).path[3]
      give(-flex, -side, -fold)
      return tip.sub(own[3]).dot(way) / step
    })
    const size = gains.reduce((sum, v) => sum + v * v, 60)
    // It starts to give way a little early, so that it never does so with a jerk.
    const push =
      (pass ? lack : 0.5 * loose * (lack + Math.hypot(lack, 2.5))) / size
    give(gains[0] * push, gains[1] * push, gains[2] * push)
  }
  // The other two lean with it as far as they are free.
  for (const d of held) {
    if (d.i < 3 || d.cfg.curl) continue
    const free = d.motion ? released(d.o, digits[d.i], 50, 4 * landing) : 1
    ;(d.joints.base as Knuckle).side +=
      free * (d.i > 3 ? 0.6 : 1) * (base.side - from)
  }
}
// How near the last two links of one finger come to those of another, and which way
// leads off.
function nearest(own: Vec[], other: Vec[]) {
  let gap = Infinity
  const way = new T.Vector3()
  const line = new T.Line3()
  const [at, from] = [new T.Vector3(), new T.Vector3()]
  for (const n of [1, 2])
    for (const k of [1, 2]) {
      line.set(other[k], other[k + 1])
      for (let part = 0; part <= 1; part += 0.125) {
        at.lerpVectors(own[n], own[n + 1], part)
        line.closestPointToPoint(at, true, from)
        const d = at.distanceTo(from)
        if (d >= gap) continue
        gap = d
        way.subVectors(at, from).divideScalar(d)
      }
    }
  return { gap, way }
}
export function heldHand(list: HeldDigit[]) {
  let beside: Contact | undefined
  const near = list.map(reachable)
  // Of the middle and the ring finger, one that waits comes along with the one
  // that plays. Two that play together go their own ways.
  const own = (i: number) => near.find((d) => d.i === i)?.motion
  for (const d of near) {
    const mate = d.i === 2 || d.i === 3 ? own(5 - d.i) : undefined
    if (!mate) continue
    const more = Math.max(0, mate.weight - (own(d.i)?.weight ?? 0))
    const { x, z } = mate.surface
    d.mate = { x, z, weight: (1.1 * more * more) / (more + 0.1) }
  }
  const held = near.map((d) => {
    const { joints, contact, waits, turned = 0 } = heldJoints({ ...d, beside })
    beside = contact
    return { ...d, joints, waits, turned }
  })
  const [ring, little] = [3, 4].map((n) => held.find((d) => d.i === n))
  // A little finger with no note of its own near does not wait for one. It lies against
  // the ring finger where that waits, a little more open. From well before it takes its
  // string until it has let go, nothing of this is left.
  if (ring?.waits && little && !little.cfg.curl) {
    const near = (little.o.strokes ?? [])
      .filter((h) => h.player === 'pinky')
      .map((h) => smooth((380 - Math.abs(h.age)) / 220))
    const alone = 1 - Math.max(0, ...near)
    const { base, bend } = little.joints as Joints<Knuckle>
    base.flex += alone * (ring.waits.base.flex - base.flex)
    base.side += alone * (ring.waits.base.side - base.side)
    for (const k of [0, 1])
      bend[k] += alone * (0.8 * ring.waits.bend[k] - bend[k])
    float(little, little.joints as Joints<Knuckle>, alone, -2, 0)
  }
  // The little finger shares its tendon with the ring finger. It folds with it from
  // the first moment, about two thirds as far.
  if (ring?.motion && little && !little.cfg.curl) {
    const { base, bend } = little.joints as Joints<Knuckle>
    const loose = little.motion ? released(little.o, 'pinky') : 1
    const turn =
      loose *
      follows *
      0.5 *
      (ring.turned + Math.hypot(ring.turned, 0.06) - 0.06)
    base.flex += turn
    bend[0] += 0.4 * turn
    // It stays clear of the strings under it.
    float(
      little,
      little.joints as Joints<Knuckle>,
      loose * smooth(turn / (12 * degree)),
      -3,
      0,
    )
  }
  // Fingers share their tendons. One that curls to pluck draws the waiting ones
  // beside it part of the way with it.
  for (const [i, j] of [
    [2, 3],
    [3, 2],
    [3, 4],
  ]) {
    const [from, to] = [i, j].map((n) => held.find((d) => d.i === n))
    if (!from?.motion || !to || to.cfg.curl) continue
    const joints = to.joints as Joints<Knuckle>
    const loose = to.motion ? released(to.o, digits[j]) : 1
    const apart = (from.joints.base as Knuckle).flex - joints.base.flex - kin
    const drawn = (loose * (apart + Math.hypot(apart, 0.1))) / 2
    joints.base.flex += drawn
    // It is not drawn down onto the strings in between.
    if (j < 4) float(to, joints, smooth(drawn / (12 * degree)), -3, 0)
  }
  // How much of the way each of two neighbours can give. A finger on its string
  // gives none, and two that wait share it.
  const waiting = (...pair: HeldDigit[]) => {
    const free = pair.map(({ i, o, cfg, motion }) => {
      if (i < 2 || cfg.curl) return 0
      return motion ? released(o, digits[i], 35, landing) : 1
    })
    const total = Math.max(1, free[0] + free[1])
    return free.map((x) => x / total)
  }
  const settle = (i: number) => {
    const [near, far] = [i, i + 1].map((n) => held.find((d) => d.i === n))
    if (!near || !far || far.cfg.curl) return
    const a = near.joints.base as Knuckle,
      b = far.joints.base as Knuckle
    const over = b.side - a.side - closest
    const excess = 0.5 * (over + Math.hypot(over, 0.03))
    const waits = waiting(near, far)
    a.side += excess * waits[0]
    b.side -= excess * waits[1]
  }
  // Curled fingers meet at their ends long before their knuckles do. Turn the
  // waiting one aside until there is air between them.
  const part = (i: number, outward = false) => {
    const [near, far] = [i, i + 1].map((n) => held.find((d) => d.i === n))
    if (!near || !far) return
    let [a, b] = waiting(near, far)
    if (outward) a = 0
    if (!a && !b) return
    const [p, q] = [near, far].map((d) => place(d.i, d.palm, d.joints).path)
    let turn = Math.min(0.12, clearance(i + 1, q, i, p).turn)
    // Not where they only touch.
    if (outward) turn *= turn / (turn + 0.01)
    ;(near.joints.base as Knuckle).side += turn * a
    ;(far.joints.base as Knuckle).side -= turn * b
  }
  // The index cannot move, so settle the finger beside it last.
  for (const i of [2, 1, 2, 1, 3]) settle(i)
  for (let pass = 0; pass < 3; pass++) {
    keepOff(held)
    for (const i of [1, 2, 3]) part(i)
  }
  // Then the finger beside it stays, and what still presses goes on to the next. A folded
  // fingertip is near its own knuckle and takes a few turns to get clear.
  for (let pass = 0; pass < 4; pass++) for (const i of [2, 3]) part(i, true)
  return new Map(held.map((d) => [d.i, finish(d)]))
}
function finish({
  i,
  o,
  palm,
  cfg,
  motion,
  joints,
}: HeldDigit & { joints: Joints }) {
  if (i > 1 && !cfg.curl) {
    const { base } = joints as Joints<Knuckle>
    // The fingers have moved aside for each other by now. Lift the little one over the
    // volume knobs of the electric, and the others over the switch. A finger that is
    // folded far gets there with its last joint before its tip.
    if (o.spec.id === 'electric') {
      const loose = motion ? released(o, digits[i], 20, landing) : 1
      for (const thing of i > 3 ? knobs : [lever]) {
        const { path } = place(i, palm, joints)
        const room = (p: Vec, less = 0) =>
          over(p, thing, (i > 3 ? 3 : air) - less) - p.y
        const lack = Math.max(room(path[2], 4), room(path[3]))
        base.flex -= (loose * (lack + Math.hypot(lack, 3))) / 2 / 62
      }
    }
    base.side = limitSoft(base.side, -0.4, 0.4, 0.15)
    base.flex = extension(base.flex)
  }
  if (cfg.offset || cfg.lift) {
    const local = place(i, palm, joints).path[3].add(V(cfg.offset))
    local.y += cfg.lift ?? 0
    local.applyMatrix4(palm.clone().invert())
    const [middle, end] = joints.bend
    joints = i
      ? reachFinger(i, local, end / Math.max(0.05, middle))
      : reachThumb(local, {
          ip: end,
          twist: (joints.base as Saddle).twist,
        })
  }
  const result = place(i, palm, joints)
  if (cfg.twist) rollLinks(result.bones, result.path, cfg.twist * degree)
  return result
}
