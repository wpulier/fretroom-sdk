import * as T from 'three/webgpu'
import {
  digits,
  loadTime,
  smooth,
  type Digit,
  type DigitPose,
  type Playing,
  type StringPose,
  type Stroke,
} from '../performance.ts'
import { V, vv, unit, up, degree, lengths, type Vec } from './math.ts'
import { anatomy, padHeight } from './bind.ts'
import {
  plantPoint,
  drawnPoint,
  meeting,
  hook,
  behindWire,
  outward,
  upright,
  give,
  type fingerEnvelope,
} from './fingerstyle.ts'
import { type restingDigit } from './picking-stroke.ts'
import {
  pose,
  limitSoft,
  clearance,
  reachFinger,
  sideways,
  reachThumb,
  rollLinks,
  limitKnuckle,
  makeRoom,
  touch,
  tipOver,
  plucking,
  tipHinge,
  type Joints,
  type Shape,
  type Knuckle,
  type Saddle,
} from './joints.ts'

type Fan = ReturnType<typeof fingerEnvelope>
type Passive = ReturnType<typeof restingDigit>

// Heading across the strings, tilt out of the top and roll toward the thumb,
// in degrees. The big knuckles are a little higher than the wrist, so the fingers
// reach forward and down to their strings instead of hooking back under the hand. It is
// turned so far that the wrist is nearly straight and the thumb carries on the line of the
// forearm, less than 40 degrees off the strings while it waits by them.
const stance = { heading: 34.6, tilt: 6.8, roll: -11.7 }
// The knuckles wait behind the strings, on the bass side, from where the thumb
// reaches strings 6 to 4 and the fingers hang over 3 to 1 without the palm having to
// follow.
const offset = vv(-10.9, 79.6, 7.4)
export function freeFrame(turn: T.Quaternion, roll: number) {
  // Drawn toward a string the knuckles go down and across, about the wrist.
  const h = stance.heading * degree - 0.4 * roll
  const t = stance.tilt * degree - 0.3 * roll
  const F = vv(
    Math.cos(t) * Math.cos(h),
    Math.sin(t),
    -Math.cos(t) * Math.sin(h),
  )
  const D = up
    .clone()
    .addScaledVector(F, -F.y)
    .normalize()
    .applyAxisAngle(F, stance.roll * degree + roll)
  F.applyQuaternion(turn)
  D.applyQuaternion(turn)
  return { F, D, B: D.clone().cross(F).negate() }
}

// From the lowest skin back to the end of the bone in a typical attack.
const pads = [
  vv(2.9, 8.1, -3.3),
  vv(0.3, 3.7, -1),
  vv(0.5, 3.8, -0.9),
  vv(0.8, 3.6, -1.1),
  vv(0.8, 3.6, -1.1),
]
// Zero inside the range, then a gradual pull with no corner at either end.
function excess(x: number, low: number, high: number, ease: number) {
  const d = x > high ? x - high : x < low ? low - x : 0
  return (x < low ? -1 : 1) * ((d * d) / (d + ease))
}
// How a thumb has to turn to come back from the far end of its saddle: an axis as
// long as the angle. `saddleUse` measures the same range.
function comeBack({ x, y, z }: Vec) {
  const flat = Math.hypot(x, y)
  const beside = (Math.atan2(-y, x) - 0.384) / 0.785,
    above = (Math.asin(T.MathUtils.clamp(-z, -1, 1)) - 0.524) / 0.628
  const [a, b] = [beside / 0.785, above / 0.628]
  const use = Math.hypot(beside, above)
  const back = (excess(use, 0, 0.87, 0.05) * use) / (a * a + b * b || 1)
  return vv((b * back * y) / flat, (-b * back * x) / flat, a * back)
}
// A string that a digit draws aside draws the hand along the other way. Let go, it
// springs back a little past its place and settles, so that it never changes
// speed at once. Fingers and thumb pull against each other, and together in a pinch
// they partly cancel. How far the hand rolls for that, about the forearm.
const strain = 0.1
export function pulled(o: Playing) {
  let pull = 0
  for (const h of o.strokes ?? []) {
    const player = (h.player ?? o.rig?.plectrum?.player) as Digit | 'pick'
    const i = digits.indexOf(player as Digit)
    if (i < 0 || h.type !== 'pluck') continue
    const t = h.age / 1000
    const back = 1 - smooth((h.age - 200) / 170)
    const now =
      t < 0
        ? smooth(1 + h.age / (loadTime(h) + 80))
        : Math.exp(-9 * t) *
          (Math.cos(21 * t) + (9 / 21) * Math.sin(21 * t)) *
          back
    pull += (i ? 0.36 + 0.12 * i : -0.25) * (h.velocity ?? 0.85) * now
  }
  return strain * Math.tanh(pull)
}
// The string each digit plays when the hand is at rest.
const usual = [5, 3, 2, 1, 1]
// The hand sways with the music. Notes on the treble strings bring it down across
// them and notes on the bass strings take it back, about the elbow, so it also
// moves along them. Every note counts from some time before it to some time after.
// It also gives a little with each stroke, the way it rolls.
const swing = vv(1, 0, -0.36)
function sway(o: Playing, roll: number) {
  let sum = 0.5,
    lean = 0
  for (const h of o.strokes ?? []) {
    const i = digits.indexOf((h.player ?? o.rig?.plectrum?.player) as Digit)
    if (i < 0 || h.type === 'hammer' || h.type === 'pull') continue
    const weight = smooth(1 - Math.abs(h.age) / 380)
    sum += weight
    lean += weight * (usual[i] - h.string)
  }
  return swing.clone().multiplyScalar((2.3 * lean) / sum + 6 * roll)
}
// A thumb that waits is part of the hand and goes along as the hand rolls and sways,
// by this share, instead of standing still in space.
const along = 1
function carried(o: Playing, palm: T.Matrix4, tip: Vec) {
  const roll = pulled(o)
  const F = V().setFromMatrixColumn(palm, 0)
  const about = F.clone()
    .addScaledVector(up, -0.4)
    .addScaledVector(F.cross(up), -0.3)
    .multiplyScalar(roll)
  return about
    .cross(tip.clone().sub(V().setFromMatrixPosition(palm)))
    .add(sway(o, roll))
    .multiplyScalar(along * released(o, 'thumb', 150, 90))
}
// Strings pull the palm, never the base of a digit. Each contact asks for as
// little travel as puts its own digit back in an easy posture. Ordinary
// patterns ask for nothing, so only the sway moves the hand over the strings.
export function freeCenter(
  o: Playing,
  strings: StringPose[],
  ref: Vec,
  basis: T.Matrix4,
  motions: { surface: Vec }[],
  roll = 0,
) {
  const { rest } = anatomy()
  const center = ref.clone().add(offset).add(sway(o, roll))
  const contacts: {
    i: number
    at: Vec
    weight: number
    sum: number
    sweep: boolean
  }[] = []
  const cfg = o.rig?.plectrum
  let lift = 0
  const add = (player: Digit, string: number, weight: number, h?: Stroke) => {
    const i = digits.indexOf(player)
    if (i < 0 || weight <= 0) return
    const row = strings[6 - string]
    const sweep = h?.type === 'strum'
    // A brush of the thumb travels with the forearm. A pluck has a fixed
    // address, and has to stay in reach until the wire has been drawn all the
    // way. Fingers brush from the middle of the strings they cross. A palm does
    // not notice when the other hand lets go of a string.
    const at =
      sweep && !i
        ? motions[i].surface.clone()
        : h && !sweep
          ? drawnPoint(o, row, player, h, 1, true, true)
          : plantPoint(o, row, player, false, false, true)
    at.add(pads[i])
    if (h?.type === 'pluck') at.add(behindWire(i, hook(h)))
    // All strings of one sweep share a single contact. It drifts toward the
    // one that sounds, so the hand follows a brush part of the way.
    const share =
      sweep && i ? weight * (0.2 + smooth(1 - Math.abs(h.age) / 60)) : weight
    const same = sweep && contacts.find((c) => c.i === i && c.sweep)
    if (same) {
      same.at.lerp(at, share / (same.sum += share))
      same.weight = Math.max(same.weight, weight)
    } else contacts.push({ i, at, weight, sum: share, sweep })
    // The thumb needs height to cross the wires it is not playing.
    if (!i)
      lift = Math.max(
        lift,
        weight * (sweep ? 1 : smooth((4.4 - string) / 3)) * 24,
      )
  }
  const notes = (o.strokes ?? [])
    .filter((h) => h.type !== 'hammer' && h.type !== 'pull')
    .map((h) => ({ h, player: h.player ?? cfg?.player }))
  for (const { h, player } of notes) {
    if (!player || player === 'pick') continue
    let weight = smooth(1 - (Math.abs(h.age) - 22) / 190)
    // A digit is in one place at a time. While it plucks one string, the others
    // it has just played or plays next have no say.
    if (h.type === 'pluck')
      for (const { h: q, player: same } of notes)
        if (q !== h && same === player && q.string !== h.string)
          weight *= 1 - smooth(1 - (Math.abs(q.age) - 22) / 60)
    add(player, h.string, weight, h)
  }
  for (const h of o.damping ?? [])
    if (h.player && h.player !== 'pick')
      add(h.player, h.string, h.velocity ?? 1)
  center.y += lift
  const inverse = basis.clone().transpose()
  const load = contacts.reduce((sum, c) => sum + c.weight, 0)
  const step = 0.6 / Math.max(1, load / 2)
  // One finger brings the hand with it. Two or more have to share it.
  const spread = 0.26
  // A thumb on its wire keeps the hand where it is.
  const free = 1 - Math.max(0, ...contacts.map((c) => (c.i ? 0 : c.weight)))
  for (let n = 0; n < 14; n++) {
    const move = V()
    for (const { i, at, weight } of contacts) {
      const g = at.clone().sub(center).applyMatrix4(inverse).sub(rest[i][0])
      const [a, b, c] = lengths(rest[i])
      const r = g.length()
      const dir = g.clone().divideScalar(r)
      // Along the reach: how far each digit likes to be folded.
      if (!i) {
        // One that has to swing wide of the index brings the hand along.
        const target = g.clone().add(rest[0][0])
        const { along } = reachThumb(target, { ip: 0, twist: 0 }).base
        dir
          .multiplyScalar(excess(r, 104.6, 110.4, 0.3))
          .add(g.cross(comeBack(along)))
      } else {
        // The knuckle spreads about a tilted axis, so ask the joint itself. A
        // straighter finger spans more strings for the same spread.
        const fold = r / (a + b + c)
        const { side, flex } = reachFinger(i, g.add(rest[i][0]), curl).base
        const { axis, flat } = sideways(i, fold)
        const stretch = smooth((Math.abs(side) - 0.26) / 0.16)
        const low = 0.83 + 0.12 * stretch
        // A knuckle folded right down leaves its neighbours behind, so the hand
        // backs away toward the bass instead.
        const back = axis.clone().cross(dir)
        dir
          .multiplyScalar(excess(fold, low, 0.89, 0.015) * (a + b + c))
          .addScaledVector(
            axis,
            -r * flat * excess(side, -spread, spread, 0.04),
          )
          .addScaledVector(
            back,
            r * free * (1 - stretch) * excess(flex, 0, 1.1, 0.1),
          )
      }
      move.addScaledVector(dir.applyMatrix4(basis), weight)
    }
    center.addScaledVector(move, step)
  }
  return center
}

// The thumb swings, and `swingThumb` settles how much its middle joint bends. Between
// two plants the length here only keeps the tip near its place along the strings: it
// drifts from one to the next, however the tip rises and falls in between. While a
// wire is loaded there is nothing to choose, the pad stays on it. The thumb eases in
// and out of that over a few milliseconds.
//
// With nothing to do it keeps the length of its last note for a while.
const relaxed = { length: 109, share: 2, within: 380 }
// The end joint hangs a little bent. As the string loads it pushes the tip back past
// straight, and the tip springs back when it lets go. The pad stays on the string, so
// what gives here also turns the middle joint. More than this, and that one looks busy.
const [loose, pushed] = [3 * degree, -3 * degree]
function thumbShape(
  o: Playing,
  strings: StringPose[],
  palm: T.Matrix4,
  lane: Vec,
  twist: number,
) {
  const base = anatomy().rest[0][0]
  let sum = relaxed.share,
    length = sum * relaxed.length,
    contact = 0,
    loaded = 0
  const along = vv(0, 0, sum)
  const lies = (row: StringPose, share: number) =>
    along.addScaledVector(
      unit(V(row.saddle).sub(V(row.stop ?? row.wire))),
      share,
    )
  const saddle = base.clone().applyMatrix4(palm)
  const visit = (row: StringPose, wire: Vec, far: number, angle = 0) => {
    const at = wire.clone()
    const near = smooth(1 - far) / Math.max(far, 1e-5)
    if (!near) return
    const shape = { ip: loose, twist, facing: upright(angle) }
    let joints = touch(0, palm, at, shape)
    // Almost straight, a tenth of a millimetre is a few degrees. Close to the
    // wire, count with the skin that will be on it.
    if (far < 0.25) {
      const out = outward(angle)
      for (let pass = 0; pass < 2; pass++) {
        const y = padHeight(0, place(0, palm, joints).bones[2], wire, out)
        const gap = wire.dot(out) - y - 0.025 - give(0, angle)
        if (!(Math.abs(gap) < 3)) break
        at.addScaledVector(out, gap * (1 - smooth(far / 0.25)))
        joints = touch(0, palm, at, shape)
      }
    }
    // The palm will have moved by the time a distant plant arrives. Do not
    // fold for where that wire is now. The soft stop comes later, and only once.
    const reach = tipOver(0, palm, at, joints, shape).distanceTo(saddle)
    const later = limitSoft(reach, 101.5, 111.5, 2)
    lies(row, near)
    sum += near
    length += near * T.MathUtils.lerp(reach, later, smooth(far / 0.25))
  }
  for (const h of o.damping ?? [])
    if (h.player === 'thumb') {
      const amount = h.velocity ?? 1
      visit(
        strings[6 - h.string],
        plantPoint(o, strings[6 - h.string], 'thumb'),
        1 - amount,
      )
      contact = Math.max(contact, smooth((amount - 0.5) / 0.5))
      loaded = Math.max(loaded, 0.5 * contact)
    }
  for (const h of o.strokes ?? []) {
    if ((h.player ?? o.rig?.plectrum?.player) !== 'thumb') continue
    if (h.type === 'hammer' || h.type === 'pull') continue
    const row = strings[6 - h.string]
    const turn = hook(h)
    // Almost straight, a tenth of a millimetre is a few degrees. So count from
    // the side of the wire that the pad is on.
    const side = outward(turn).sub(up).multiplyScalar(row.radius)
    const seat = plantPoint(
      o,
      row,
      'thumb',
      false,
      false,
      h.type === 'strum',
    ).add(side)
    if (h.type === 'strum') {
      contact = Math.max(contact, smooth(1 - (Math.abs(h.age) - 20) / 60))
      loaded = Math.max(loaded, contact)
      visit(
        row,
        plantPoint(o, row, 'thumb', false, false, true),
        (20 + Math.abs(h.age)) / 230,
      )
    } else if (h.age > 0) {
      // It leaves from the saddle, as long as it was on the wire, and takes a
      // moment to hold itself again.
      contact = Math.max(contact, 1 - smooth(h.age / 24))
      loaded = Math.max(loaded, 1 - smooth(h.age / 60))
      // What the other hand does to the string by then is nothing to the thumb.
      const [at, was] = [false, true].map((gone) =>
        drawnPoint(o, row, 'thumb', h, 1, gone),
      )
      visit(
        row,
        at.lerp(was, smooth(h.age / 18)).add(side),
        h.age / relaxed.within,
        turn,
      )
    } else {
      const ahead = Math.max(0, -h.age - loadTime(h))
      contact = Math.max(contact, 1 - smooth(ahead / 12))
      loaded = Math.max(loaded, smooth(1 + h.age / loadTime(h)))
      visit(row, ahead ? seat : lane, ahead / relaxed.within, turn)
    }
  }
  return {
    ip: T.MathUtils.lerp(loose, pushed, loaded),
    twist,
    chord: { length: length / sum, hold: 1 - contact },
    swing: { along: along.normalize(), gone: 0 },
  }
}

// How much the end joint of a bare finger bends for every degree at the middle one.
const curl = 0.2
// Flexion of the knuckle, middle and end joints, then spread, for a finger that has
// nothing to do. In a hand at rest its tip hangs over its own string.
const idle = [
  [0, 0, 0, 0],
  [38, 64.1, 7.1, 0.5],
  [34, 62.4, 7.9, -3.3],
  [35.9, 63.7, 7, -8.5],
  [40.8, 61, 38.4, -13.7],
]
// The same fingers in a thumb brush. They stay in the air above the strings.
const open = [
  [0, 0, 0, 0],
  [24, 52, 16, 5],
  [24, 55, 16, 0],
  [22, 54, 17, -7],
  [20, 48, 22, -12],
]
// Where the tip of a waiting finger hangs from the place where it meets its string:
// outside, above and along it, in millimetres.
const hang: [number, number, number][] = [
  [0, 0, 0],
  [6.2, 8.8, 3.5],
  [7.7, 9.1, -1.4],
  [6.1, 8.7, -6.8],
  [9.4, 16.1, -6],
]
// 0 while a digit is on a wire, 1 once it is clear of every string.
// A finger that has just played curls on into the palm, and clears the strings
// that way. `after` is how long it is left to do so, and `before` how long it
// settles before the next string.
export function released(o: Playing, name: Digit, after = 20, before = 60) {
  let loose = 1
  for (const h of o.damping ?? [])
    if (h.player === name) loose *= 1 - (h.velocity ?? 1)
  for (const h of o.strokes ?? []) {
    if ((h.player ?? o.rig?.plectrum?.player) !== name) continue
    if (h.type === 'hammer' || h.type === 'pull') continue
    loose *= smooth(h.age > 0 ? h.age / after : (-h.age - loadTime(h)) / before)
  }
  return loose
}
// A finger that has let go of its string goes on closing from the big knuckle,
// into the palm, and only then opens to wait. This is how far each goes, in degrees
// at the big knuckle, the middle and the end joint.
// The big knuckle carries the finger on, so the middle joint folds less than the way
// to its waiting place alone would take.
const fold = [
  [0, 0, 0],
  [22, -10, -2],
  [24, -9, -2],
  [30, -10, -3],
  [5, 0, 0],
]
// The spread of the fingers shrinks by this share on the way, as in a closing hand.
const gather = 0.55
// The tendon of one takes the next along for this part of the way.
const takes = [0, 0, 0.6, 0.8, 0]
export function closing(o: Playing, i: number, crowded = false) {
  const strokes = o.strokes ?? []
  const own = (name: Digit) => {
    let most = 0
    for (const h of strokes) {
      if (h.player !== name || h.type !== 'pluck' || h.age <= 0) continue
      // It is back in time for the next note.
      const later = strokes.filter((q) => q.player === name && q.age < h.age)
      const left = Math.min(...later.map((q) => -q.age))
      const force = 0.55 + 0.55 * (h.velocity ?? 0.85)
      // Beside a pick there is less space. It stops short for a neighbour that
      // comes to play right after it.
      let space = 1
      for (const q of crowded ? strokes : []) {
        const j = digits.indexOf(q.player as Digit)
        if (q.type !== 'pluck' || j < 2 || q.player === name) continue
        const later = smooth((h.age - q.age - 20) / 40)
        const near = smooth(1 - (q.age < 0 ? -q.age - 25 : q.age) / 75)
        space *= 1 - 0.8 * later * near
      }
      // The big knuckle swings on as soon as the string is gone.
      const swing = smooth(h.age / 64) * (1 - smooth((h.age - 60) / 190))
      most = Math.max(most, force * space * swing * smooth((left - 25) / 110))
    }
    return most
  }
  const along =
    i > 1 ? takes[i - 1] * own(digits[i - 1]) * released(o, digits[i]) : 0
  return Math.max(own(digits[i]), along)
}
const home = [6, 3, 2, 1, 1]
// How much a waiting finger must make way for a neighbour that has come to
// play its string.
function yielding(o: Playing, i: number) {
  let above = 0,
    below = 0
  for (const h of o.strokes ?? []) {
    const j = digits.indexOf(h.player as Digit)
    if (h.type !== 'pluck') continue
    const now = smooth(1 - (Math.abs(h.age) - 30) / 130)
    if (j > i && h.string >= home[i]) above = Math.max(above, now)
    // The one below it reaches past its own string, and may push it outward.
    if (j && j < i) below = Math.max(below, now * smooth(home[j] - h.string))
  }
  return { above, below }
}
// Real fingers wait side by side close above the strings. This is the way from `tip`
// to its place over the string that the finger plays next or has just played, or else
// over its own.
function toHang(i: number, o: Playing, strings: StringPose[], tip: Vec) {
  const plant = (n: number) => plantPoint(o, strings[6 - n], digits[i])
  let sum = 0.5
  const at = plant(home[i]).multiplyScalar(sum)
  for (const h of o.strokes ?? []) {
    if (h.player !== digits[i] || h.type !== 'pluck') continue
    const near = smooth(1 - Math.abs(h.age) / 380)
    sum += near
    at.addScaledVector(plant(h.string), near)
  }
  const by = at.divideScalar(sum).add(pads[i]).add(V(hang[i])).sub(tip)
  // A hand that rises, as for a thumb that rolls over all strings, takes its fingers up
  // with it. They do not stretch to stay down there.
  if (by.y < 0) by.y = -4 * Math.tanh(-by.y / 4)
  // The hand carries the finger along, and it follows a far string only part way.
  const far = by.length() / 30
  return far < 1e-6 ? by : by.multiplyScalar(Math.tanh(far) / far)
}
export type FreeDigit = {
  i: number
  o: Playing
  strings: StringPose[]
  fan: Fan
  palm: T.Matrix4
  cfg: DigitPose
  passive?: Passive
  motion: { surface: Vec; weight: number; near: number }
  fit: number
}
const place = (i: number, palm: T.Matrix4, joints: Joints) => {
  const { bones, points } = pose(i, joints)
  return {
    bones: bones.map((m) => m.premultiply(palm)),
    path: points.map((p) => p.applyMatrix4(palm)),
  }
}
// Lift a waiting finger from its knuckle until the pad clears the wires.
function overWires(
  i: number,
  strings: StringPose[],
  palm: T.Matrix4,
  joints: Joints<Knuckle>,
  air: number,
  above = 5,
) {
  const { base } = joints
  const floor = Math.max(...strings.map((s) => s.pickRest[1] + s.radius))
  const clear = floor + 4.3 + above * air
  const height = () => place(i, palm, joints).path[3].y
  for (let n = 0; n < 2 && air > 0; n++) {
    const now = height()
    const lack = clear - now
    if (lack <= -2) break
    base.flex -= 0.05
    const rise = (height() - now) / 0.05
    base.flex += 0.05
    const need = ((lack + 2) * (lack + 2)) / (lack + 6)
    base.flex -= (air * need) / Math.max(20, rise)
  }
}
// How much further the middle and end joint of a waiting finger close beside the
// pickup switch of the electric.
const fist = [19 * degree, 27 * degree]
function closeBy(joints: Joints, near: number) {
  fist.forEach((more, j) => (joints.bend[j] += more * near))
}
// The joints of one digit on its own, and for the thumb a way to put its pad
// somewhere else without changing how it is held.
function freeJoints({
  i,
  o,
  strings,
  fan,
  palm,
  cfg,
  passive,
  motion: { surface: lane, weight, near },
  fit,
}: FreeDigit): { joints: Joints; move?: (by: Vec) => Joints; waits?: number } {
  // In flight the stroke describes the end of the bone. At the wire it is skin.
  const { angle, out, facing, shift, press } = meeting(o, strings, digits[i])
  const surface = lane
    .clone()
    .addScaledVector(pads[i].clone().add(behindWire(i, angle)), near - 1)
    .add(shift)
  const placed = (joints: Joints) => place(i, palm, joints)
  // A thumb with nothing to do rolls along with the hand.
  const twist =
    (cfg.twist ?? (i ? 0 : 17.2)) * degree +
    (i ? 0 : 2 * pulled(o) * released(o, 'thumb'))
  const shape: Shape = i
    ? { ratio: curl, pulp: plucking, facing }
    : { ...thumbShape(o, strings, palm, surface, twist), facing }
  // An authored target is the end of the bone. Everything else is skin.
  const authored = cfg.target || cfg.offset || cfg.lift || cfg.spread
  if (!i && !authored) surface.add(carried(o, palm, surface))
  if (authored) {
    const base = anatomy().rest[i][0].clone().applyMatrix4(palm)
    const joints = touch(i, palm, surface, shape)
    const tip = cfg.target ? V(cfg.target) : placed(joints).path[3]
    tip.add(V(cfg.offset))
    tip.y += cfg.lift ?? 0
    if (cfg.spread) {
      const back = V().setFromMatrixColumn(palm, 2).normalize()
      tip
        .sub(base)
        .applyAxisAngle(back, -cfg.spread * degree)
        .add(base)
    }
    const local = tip.applyMatrix4(palm.clone().invert())
    return {
      joints:
        'ratio' in shape
          ? reachFinger(i, local, shape.ratio!)
          : reachThumb(local, shape as { ip: number; twist: number }),
    }
  }
  const at = surface.clone()
  const seat = () => {
    const joints = touch(i, palm, at, shape)
    if (i) limitKnuckle(joints.base as Knuckle, 0)
    return joints
  }
  let joints = seat()
  // An approach asks for a direction of the last link. The end joint turns
  // toward it as far as it can. The base stays in its socket.
  if (cfg.approach && V(cfg.approach).lengthSq() > 1e-8 && 'ip' in shape) {
    const want = unit(V(cfg.approach))
    const free = shape.ip
    for (let pass = 0; pass < 3; pass++) {
      const { bones, path } = placed(joints)
      const link = unit(path[3].clone().sub(path[2]))
      const hinge = tipHinge(i).transformDirection(bones[2])
      const turn = Math.atan2(
        hinge.dot(link.clone().cross(want)) * Math.sign(bones[2].determinant()),
        link.dot(want) - link.dot(hinge) * want.dot(hinge),
      )
      shape.ip += limitSoft(turn, -0.6, 0.6, 0.3)
      shape.ip = limitSoft(shape.ip, -0.32, 0.6, 0.2)
      joints = touch(i, palm, at, shape)
    }
    shape.ip = T.MathUtils.lerp(free, shape.ip, smooth(weight))
    joints = touch(i, palm, at, shape)
  }
  if (fit > 0)
    for (let pass = 0; pass < 8; pass++) {
      const wire = surface.clone()
      if ('swing' in shape && shape.swing)
        wire.addScaledVector(shape.swing.along, shape.swing.gone)
      const y = padHeight(i, placed(joints).bones[2], wire, out)
      const gap = wire.dot(out) - y - 0.025 - press
      if (!Number.isFinite(y) || Math.abs(gap) < 0.004) break
      at.addScaledVector(out, Math.min(1.5, Math.max(-1.5, gap)) * fit)
      joints = seat()
    }
  if (!i) return { joints, move: (by) => touch(i, palm, at.add(by), shape) }
  const finger = joints as Joints<Knuckle>
  let waits: number | undefined
  if (passive) {
    const air = 1 - weight
    const [flex, middle, end, aside] = idle[i].map((v) => v * degree)
    const rest: Joints<Knuckle> = {
      base: { ...finger.base, flex, side: aside },
      bend: [middle, end],
    }
    const tip = placed(rest).path[3]
    tip.addScaledVector(toHang(i, o, strings, tip), 1 - fan.follow)
    // Its last link points down at the string and does not hook back under the hand.
    // The little finger has no string of its own and curls evenly.
    const last = i > 3 ? 0.35 : 0.11
    const hung = reachFinger(i, tip.applyMatrix4(palm.clone().invert()), last)
    limitKnuckle(hung.base, 0)
    waits = hung.base.flex
    const [mcp, pip, dip, side] = [waits, ...hung.bend, hung.base.side].map(
      (v, k) => T.MathUtils.lerp(v / degree, open[i][k], fan.follow),
    )
    const { above, below } = yielding(o, i)
    const follow = 0.9 * air
    const lag = passive.phase * follow * (1 - follow)
    const mix = (a: number, b: number, t: number) =>
      T.MathUtils.lerp(a, b * degree, t)
    const { base, bend } = finger
    base.flex = mix(
      base.flex,
      mcp + passive.mcp - 9 * above + 3 * below,
      follow - 0.3 * lag,
    )
    base.side = mix(
      base.side,
      side - passive.spread + 5 * above - 9 * below,
      follow,
    )
    bend[0] = mix(bend[0], pip + passive.pip, follow)
    bend[1] = mix(bend[1], dip + passive.dip, follow + 0.3 * lag)
    const close = closing(o, i)
    base.flex += close * fold[i][0] * degree
    base.side *= 1 - gather * close
    for (const k of [0, 1]) bend[k] += close * fold[i][k + 1] * degree
    if (i > 2 && o.spec.id === 'electric')
      closeBy(finger, air * smooth((placed(finger).path[3].x - 54) / 16))
    overWires(i, strings, palm, finger, air)
  }
  return { joints: finger, waits }
}
// The tendons of the fingers hang together. One that plucks draws the waiting ones
// beside it part of the way with it, the ring finger most of all. The index is free.
// One that has played itself is as far already, and is not drawn on further.
const drawn = [
  [1, 2, 0.4],
  [2, 3, 0.5],
  [3, 2, 0.2],
]
type Free = FreeDigit & ReturnType<typeof freeJoints>
// Seen along the strings, a finger that has played stops this far short of the thumb,
// in millimetres, instead of ending under its tip as if the two pinched. One that ends
// higher or lower than the thumb may go on further, and so may one that has not gone
// through its own string yet, as when the thumb plays right beside it. The middle
// joint folds less for it.
const short = 12
const through = 7.8
function stopShort({ i, o, strings, palm, joints }: Free, thumb: Vec) {
  // Only on the way back from its string. A finger that waits stays over its place.
  const played = (o.strokes ?? []).filter(
    (h) => h.player === digits[i] && h.type === 'pluck' && h.age > 0,
  )
  if (!played.length) return
  const { age: last, string } = played.reduce((a, b) => (b.age < a.age ? b : a))
  const back =
    smooth(last / 45) *
    (1 - smooth((last - 150) / 200)) *
    released(o, digits[i], 50)
  if (!back) return
  const { bend } = joints as Joints<Knuckle>
  const was = [...bend]
  const unfold = (turn: number) => {
    bend[0] = was[0] - turn
    bend[1] = was[1] - 0.3 * turn
    return place(i, palm, joints).path[3]
  }
  const tip = unfold(0)
  const lack =
    thumb.x + short * (1 - smooth(Math.abs(tip.y - thumb.y) / 24)) - tip.x
  const most = strings[6 - string].pickRest[0] - through - tip.x
  const least = (lack + most - Math.hypot(lack - most, 2)) / 2
  const goal = tip.x + (least + Math.hypot(least, 2)) / 2
  let turn = 0
  for (let pass = 0; pass < 3; pass++) {
    const { x } = unfold(turn)
    const gain = (unfold(turn + 1e-3).x - x) / 1e-3
    turn += (goal - x) / Math.max(25, gain)
  }
  unfold(0.4 * Math.tanh(turn / 0.4) * back)
}
// A finger that has just played swings back low over the strings beside its own. The end
// of its bone stays this far above them, in millimetres: the pad under it is 3.7 deep.
// The middle joint folds a little more for it.
const skim = 4.3
function passOver({ i, o, strings, palm, joints }: Free) {
  const ages = (o.strokes ?? [])
    .filter((h) => h.player === digits[i] && h.type === 'pluck' && h.age > 0)
    .map((h) => h.age)
  const last = Math.min(...ages, 1e3)
  const now =
    smooth(last / 50) *
    (1 - smooth((last - 150) / 200)) *
    released(o, digits[i], 50)
  if (!now) return
  const { bend } = joints as Joints<Knuckle>
  const floor = Math.max(...strings.map((s) => s.pickRest[1] + s.radius))
  const tip = () => place(i, palm, joints).path[3]
  for (let pass = 0; pass < 2; pass++) {
    const at = tip()
    const lack = floor + skim - at.y
    const need = (now * (lack + Math.hypot(lack, 2))) / 2
    bend[0] += 1e-3
    const gain = (tip().y - at.y) / 1e-3
    bend[0] += need / Math.max(12, gain) - 1e-3
  }
}
// A digit that has let go makes room for one that is playing. Two that are
// both free share the move. A digit on its wire, or posed by hand, stays.
export function freeHand(list: FreeDigit[]) {
  const hand = list.map((digit) => {
    const { i, o, cfg } = digit
    const authored = cfg.target || cfg.offset || cfg.lift || cfg.spread
    const solved = freeJoints(digit)
    const free = (after?: number) =>
      authored ? 0 : released(o, digits[i], after)
    return { ...digit, ...solved, loose: free(90), aloft: free(150) }
  })
  type Placed = (typeof hand)[number]
  const path = (d: Placed) => place(d.i, d.palm, d.joints).path
  const pull = hand.map(({ i, fan, joints, waits }) => {
    if (!i) return 0
    const own = (joints.base as Knuckle).flex
    const more =
      own -
      T.MathUtils.lerp(
        waits ?? idle[i][0] * degree,
        open[i][0] * degree,
        fan.follow,
      )
    // From a gentle start, so that no neighbour is pulled with a jerk.
    return 0.3 * Math.tanh((more + Math.hypot(more, 0.15)) / 0.6)
  })
  for (const [from, to, part] of drawn) {
    const [a, b] = [from, to].map((n) => hand.findIndex((d) => d.i === n))
    if (a < 0 || b < 0 || !hand[b].passive) continue
    const { base, bend } = hand[b].joints as Joints<Knuckle>
    const more = part * pull[a] - pull[b] * (1 - hand[b].aloft)
    const turn = 0.5 * (more + Math.hypot(more, 0.006)) * hand[b].loose
    base.flex += turn
    bend[0] += 1.4 * turn
  }
  // The little finger shares a tendon with the ring finger and bends with it.
  const [ring, little] = [3, 4].map((n) => hand.find((d) => d.i === n))
  if (ring && little?.loose) {
    const own = little.joints.base as Knuckle
    const apart = (ring.joints.base as Knuckle).flex - own.flex - 24 * degree
    own.flex += (little.loose * (apart + Math.hypot(apart, 0.12))) / 2
  }
  const thumb = hand.find((d) => !d.i)
  if (thumb)
    for (const d of hand)
      if (d.i && d.i < 4 && d.passive) stopShort(d, path(thumb)[3])
  makeRoom(hand)
  // A finger that stepped aside may have come down over another string.
  const rise = (above: number) => {
    for (const { i, strings, palm, joints, aloft, passive } of hand)
      if (i && passive)
        overWires(i, strings, palm, joints as Joints<Knuckle>, aloft, above)
  }
  const over = () => {
    for (const d of hand) if (d.i && d.i < 4 && d.passive) passOver(d)
  }
  rise(5)
  over()
  // One that waits does not stand beyond the tip of its neighbour, which has curled
  // toward it with its string. It goes along for so far and no further.
  for (const i of [2, 1, 2, 3]) {
    const [near, far] = [i, i + 1].map((n) => hand.find((d) => d.i === n))
    if (!near || !far) continue
    const [a, b] = [near, far].map((d) => path(d)[3])
    // Along the row of knuckles, looking down the strings.
    const row = path(far)[0].sub(path(near)[0]).setZ(0).normalize()
    const lack = a.sub(b).dot(row) + (i < 3 ? 2 : 0)
    const all =
      (lack + Math.hypot(lack, 4)) / 90 / Math.max(1, near.loose + far.loose)
    const turn = 0.35 * Math.tanh(all / 0.35)
    // While that one moves, the middle joint takes part of it.
    const part = 0.45 * (1 - far.aloft)
    const { base, bend } = near.joints as Joints<Knuckle>
    base.flex += (1 - part) * turn * near.loose
    bend[0] += 1.4 * part * turn * near.loose
    ;(far.joints.base as Knuckle).flex -= turn * far.loose
  }
  // The further a knuckle bends, the tighter the ligaments at its sides, and spread
  // that is left turns the finger about its length. So a little finger that the ring
  // finger has drawn along comes in to it.
  if (little?.passive) {
    const own = little.joints.base as Knuckle
    own.side *= 1 - 0.35 * little.loose * smooth((own.flex / degree - 42) / 38)
  }
  makeRoom(hand)
  rise(1)
  over()
  // A middle joint that is drawn along stops before the pads on both sides of it meet.
  for (const { i, joints, passive, loose } of hand) {
    if (!i || !passive) continue
    const { bend } = joints as Joints<Knuckle>
    bend[0] +=
      loose * (limitSoft(bend[0], -1, 99 * degree, 6 * degree) - bend[0])
  }
  // A thumb that plays a high string comes up under the waiting index. The
  // index lifts off it from the knuckle and curls as it goes, so its tip stays
  // on the bridge side of the thumb.
  const index = hand.find((d) => d.i === 1)
  if (thumb && index?.passive && index.loose) {
    const { base, bend } = index.joints as Joints<Knuckle>
    const under = path(thumb)
    // On its way to its own string it keeps off the thumb until it comes down.
    const amount = released(index.o, 'index', 90, 25) * (1 - thumb.aloft)
    for (let pass = 0; pass < 3; pass++) {
      // Leave room for the thumb to come through after its note.
      const lack =
        6 * (1 - thumb.loose) - 0.4 - clearance(1, path(index), 0, under).gap
      const lift = (amount * 0.5 * (lack + Math.hypot(lack, 4))) / 75
      base.flex -= lift
      bend[0] += 0.5 * lift
    }
  }
  // The follow-through of the thumb ends against the side of a finger. From
  // there it can only rise and wait for the finger to pass. It gives way as soon as it
  // is off its own string, which is before the finger has made room.
  if (thumb?.move && thumb.aloft) {
    const fingers = hand
      .filter((d) => d.i && d.i < 4)
      .map((d) => [d.i, path(d)] as const)
    for (let pass = 0; pass < 3; pass++) {
      const by = V()
      for (const [j, chain] of fingers) {
        const { gap, out } = clearance(0, path(thumb), j, chain)
        const lack = 0.6 - gap
        by.addScaledVector(out, 0.5 * (lack + Math.hypot(lack, 0.5)))
      }
      by.y = Math.max(0, by.y)
      thumb.joints = thumb.move(by.multiplyScalar(thumb.loose))
    }
  }
  return new Map(
    hand.map(({ i, palm, joints, cfg }) => {
      const result = place(i, palm, joints)
      if (i && cfg.twist)
        rollLinks(result.bones, result.path, cfg.twist * degree)
      return [i, result]
    }),
  )
}
export type { Saddle }
