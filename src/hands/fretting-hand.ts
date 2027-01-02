import * as T from 'three/webgpu'
import { closeToBody, handAt, lane, reachesOver } from '../over-body.ts'
import { bodyEdge } from './body-outline.ts'
import {
  digits,
  mix,
  smooth,
  type Digit,
  type DigitPose,
  type HandReport,
  stringsAt,
  type Hold,
  type Motion,
  type Playing,
  type StringPose,
} from '../performance.ts'
import type { Point, Spec } from '../music.ts'
import type { Finger } from '../program.ts'
import { bends, homes, onward, staying, type Rested } from '../palm-plan.ts'
import { armPose } from '../posture.ts'
import { padLoad } from '../touch.ts'
import { anatomy } from './bind.ts'
import { grips, staying as stayingOn, type Grip } from './fretting-grip.ts'
import {
  clearance,
  frame,
  levelTurn,
  keepLevel,
  limitKnuckle,
  lieFlat,
  makeRoom,
  spreadAt,
  pose,
  reachFinger,
  reachThumb,
  thumbFold,
  rollLinks,
  saddleUse,
  tucks,
  tipOver,
  touch,
  underside,
  yieldMax,
  yieldMin,
  type Joints,
  type Knuckle,
  type Saddle,
  wristUse,
} from './joints.ts'
import {
  V,
  axes,
  degree,
  pt,
  rotation,
  transform,
  unit,
  up,
  vv,
  type Pose,
  type Vec,
  lengths,
} from './math.ts'

// Where the skin of a contact goes, and how a finger arrives there.
export type Press = {
  at: Vec
  amount: number
  // 0 stands on the fingertip, 1 lies along the board.
  flat: number
  // How far the flat part reaches back from the tip, in millimetres.
  cover: number
  // Strings on the way to it that have to ring, where the finger passes them.
  ringing?: { x: number; y: number }[]
  arch?: number
  narrow?: boolean
  reserve?: number
  upright?: boolean
  // One index alternating between strings with the rest of the hand free.
  singleIndex?: boolean
}
// The back of the neck is half an ellipse under the board. Its radius grows
// toward the body, as in the Blender loft.
export function neckAt(o: Playing, z: number) {
  const { spec } = o
  const join = spec.joint ?? (spec.id === 'electric' ? 17 : 14)
  const end = spec.scale * (1 - 2 ** (-join / 12)) + 10
  const half =
    0.5 * spec.width[0] + ((spec.width[1] - spec.width[0]) * z) / spec.scale
  return { half, depth: 15 + (3 * z) / end, end }
}
const skirt = -5.9

// The chord from knuckle to fingertip for every fold of the outer joints, and
// how far the fold turns the first and last links away from that chord.
const coupling = 2 / 3
const steps = 128
type Fold = { length: number; first: number; table: Float64Array }
function fold(i: number): Fold {
  const [a, b, c] = frame(i).link.map((l) => l.length())
  const length = a + b + c
  const at = (k: number) => {
    const x = a + b * Math.cos(k) + c * Math.cos(k * (1 + coupling))
    const y = b * Math.sin(k) + c * Math.sin(k * (1 + coupling))
    return [Math.hypot(x, y) / length, Math.atan2(y, x)]
  }
  // The fold is close to linear in the square root of the missing reach.
  const table = new Float64Array(2 * (steps + 1))
  for (let n = 0; n <= steps; n++) {
    const want = 1 - ((0.75 * n) / steps) * ((0.75 * n) / steps)
    let low = 0,
      high = 2.1
    for (let pass = 0; pass < 40; pass++) {
      const k = (low + high) / 2
      if (at(k)[0] > want) low = k
      else high = k
    }
    table[2 * n] = low
    table[2 * n + 1] = at(low)[1]
  }
  return { length, first: a, table }
}
const folds: Fold[] = []
const foldOf = (i: number) => (folds[i] ??= fold(i))
// From the skin of a contact up to the bone inside it.
const cushion = 7.4
// A hand at rest: how much higher each finger is, how far aside, and the bend of its
// middle joint.
const loosely = {
  up: [2, 2.5, 5, 7.5],
  side: [0.04, 0, 0, -0.07],
  bend: [0.75, 0.95, 1.12, 1.2],
}

// A smooth version of max(0, x), about `w` wide at the corner.
const over = (x: number, w: number) => 0.5 * (x + Math.sqrt(x * x + w * w))

// The larger of two distances, rounded where they meet.
const either = (a: number, b: number, w = 3) =>
  0.5 * (a + b + Math.sqrt((a - b) * (a - b) + w * w))
// How far a point is outside the guitar, with a little to spare at the headstock,
// where flesh does not flatten. The neck is a rounded bar under the
// board. The body is a slab that starts beside the heel and curves away. Its
// top is lower than the strings, so a hand can pass over it.
const bouts = {
  acoustic: {
    head: 43.5,
    wide: { half: 60, from: -22, top: -6 },
    posts: 2,
    top: -7,
    heel: 335,
  },
  electric: {
    head: 38.5,
    wide: { half: 56, from: -38, top: -3 },
    posts: -3,
    top: -7,
    heel: 388,
  },
}
// The space over the strings can count as part of the neck too.
export function outside(o: Playing, ceiling = 0.5) {
  const { head: width, wide, posts, top, heel } = bouts[o.spec.id]
  const edge = bodyEdge(o.spec.id)
  const a = neckAt(o, 0),
    b = neckAt(o, a.end)
  return (x: number, y: number, z: number) => {
    const along = T.MathUtils.clamp(z / a.end, -0.1, 1.3)
    const half = a.half + (b.half - a.half) * along
    const under = Math.min(1, Math.max(0, (skirt - y) / 17))
    const side = Math.abs(x) - half * Math.sqrt(1 - 0.92 * under * under)
    let near = either(either(either(side, y - ceiling), -23 - y), -z)
    // A part is at least as far away as the furthest of its sides. Most are out of
    // the question before their edges are worked out.
    const out = Math.abs(x)
    if (y - top < near) near = Math.min(near, either(y - top, edge(x, z)))
    if (Math.max(out - 27, y + 3, heel - z) < near)
      near = Math.min(near, either(either(out - 27, y + 3), heel - z))
    // The headstock is wider than the neck from the nut on. Further along, its
    // tuners or its own outline reach out again.
    if (Math.max(out - width, y + 5.5, z, -22 - y) < near)
      near = Math.min(
        near,
        either(either(out - width, y + 5.5), either(z, -22 - y)),
      )
    if (Math.max(out - wide.half, y - wide.top, z - wide.from, -34 - y) < near)
      near = Math.min(
        near,
        either(
          either(out - wide.half, y - wide.top),
          either(z - wide.from, -34 - y),
        ),
      )
    // The first tuner posts stand up beside the strings.
    if (Math.max(out - 38, y - posts, z + 30) < near)
      near = Math.min(near, either(either(out - 38, y - posts), z + 30))
    return near
  }
}
// Points of the palm that could meet the guitar, spread evenly over the skin.
let skins: Vec[] | undefined
function palmSkin() {
  if (skins) return skins
  const { p, id } = anatomy()
  const pool: Vec[] = []
  // Up the neck the little finger's edge of the hand comes to stand beside the body,
  // round to its back.
  const edge: Vec[] = []
  for (let k = 0; k < p.length / 3; k += 5) {
    const v = new T.Vector3().fromArray(p, 3 * k)
    if (
      id[4 * k] < 2 &&
      v.x > -92 &&
      v.x < -30 &&
      v.y > 28 &&
      Math.abs(v.z - 2) < 7
    )
      edge.push(v)
    // The pad under the index knuckle meets the edge of the neck first.
    const root = id[4 * k] === 5 && v.x < 12 && v.y < -22 && v.z < 0
    if (!root && (id[4 * k] > 1 || v.x < -92 || v.x > 2)) continue
    if (root || v.z < -4 || v.y < -30) pool.push(v)
  }
  return (skins = [...spread(pool, 72), ...spread(edge, 16)])
}
// Start anywhere. Each next point is the one furthest from all the others.
function spread(pool: Vec[], count: number) {
  const out = [pool[0]]
  const near = pool.map((v) => v.distanceToSquared(pool[0]))
  while (out.length < count) {
    const k = near.indexOf(Math.max(...near))
    out.push(pool[k])
    pool.forEach(
      (v, n) => (near[n] = Math.min(near[n], v.distanceToSquared(pool[k]))),
    )
  }
  return out
}
// The flesh at the base of the thumb, which swings with it.
let ball: Vec[] | undefined
function thumbBall() {
  if (ball) return ball
  const { p, id } = anatomy()
  const pool: Vec[] = []
  for (let k = 0; k < p.length / 3; k += 3)
    if (id[4 * k] === 2 && p[3 * k + 2] < -20)
      pool.push(new T.Vector3().fromArray(p, 3 * k))
  return (ball = spread(pool, 24))
}
// The parts of the palm that must stay out of the guitar, and how far.
let fleshes: { at: Vec; wide: number }[] | undefined
const palmFlesh = () =>
  (fleshes ??= [
    ...anatomy()
      .rest.slice(1)
      .map((r) => ({ at: r[0], wide: 11 })),
    ...palmSkin().map((at) => ({ at, wide: 1.5 })),
  ])
// Places along the forearm, in millimetres from the wrist, and its half width.
const sleeve = [
  [6, 27],
  [35, 30],
  [75, 33],
  [120, 37],
] as const
type Fit = { center: Vec; basis: T.Matrix4 }
// What one grip asks of the hand: the strings it presses, where the fingers
// with nothing to press would like to wait, and how much space the body leaves
// them for that, from 0 to 1.
// What one grip asks of the hand that holds it.
type Asked = { broken: number; ease: number; crowd: number }
type Need = {
  press: Map<number, Press>
  hover: Map<number, Vec>
  space: number
}
// How much a waiting finger counts beside the ones that press. The more of them
// hold a chord, the less it has to say about where the hand goes.
const wishFor = (busy: number) => 0.6 / Math.max(1, busy)

// One palm for the whole grip, or for several that a hand holds in turn without
// moving. Each finger asks for a reach it can hold, a
// straight aim and a tip that stands on the string. The thumb asks to sit
// behind the neck. The palm settles where they agree. A fixed number of steps
// from a fixed start keeps every frame independent of the one before it.
export function frettingPalm(
  o: Playing,
  needs: Need[],
  thumb: {
    at: Vec
    facing: Vec
    round: number
    hooks: number
    raised?: boolean
  },
  start: Fit,
  // Toward the elbow, and from there square to the forearm toward the shoulder.
  forearm: (wrist: Vec) => { direction: Vec; upper: Vec },
  // Where the search begins, as a shift and a turn from `start`.
  first: number[] = [],
  // How far it goes from `start` at the same price, in millimetres and radians.
  loose = [40, 0.3],
  // Where its knuckles stay along the neck, as far as the fingers reach from there.
  stays?: number,
): Fit & { cost: number; strain: number; asked: Asked[] } {
  const { rest, wrist } = anatomy()
  // A deep grip has to leave room for the palm to roll when the
  // string moves. A raised index grip only supports a straight note.
  const pulling = thumb.hooks > low && !thumb.raised
  const elbow = new T.Vector3(),
    upper = new T.Vector3()
  const e0 = start.basis.elements
  const base = [0, 1, 2].map((c) => vv(e0[4 * c], e0[4 * c + 1], e0[4 * c + 2]))
  const fingers = [1, 2, 3, 4].map((i) => {
    const { along, hinge, pad, link } = frame(i)
    const links = link.map((l) => l.length())
    return {
      i,
      along,
      hinge: hinge[0],
      pad,
      links,
      // The outer links lean a little toward the middle finger.
      lean: link.map((l) => l.dot(hinge[0]) / l.length()),
      skew: link.reduce((sum, l) => sum + l.dot(hinge[0]), 0),
      root: rest[i][0],
      curl: foldOf(i),
      idle: idle(i, thumb.round),
      aside: idle(i, thumb.round, i === 4 ? -0.3 : 0.3),
      path: [V(), V(), V(), V()],
    }
  })
  const asks = needs.map(({ press, hover, space }) => {
    const wish = space * wishFor([...press.keys()].filter(Boolean).length)
    return {
      press,
      space,
      wish,
      // The ones that wait come last, once it is known how far the others spread.
      order: [...fingers].sort((a, b) => +press.has(b.i) - +press.has(a.i)),
      goals: new Map<number, Press>(
        [...hover].map(([i, at]) => [
          i,
          { at, amount: wish ** 2, flat: 0, cover: 0 },
        ]),
      ),
      broken: 0,
      ease: 0,
      crowd: 0,
    }
  })
  // Between several grips comfort is shared. What a hand cannot do counts in full.
  const share = 1 / Math.sqrt(asks.length)
  const sides = [0, 0, 0, 0, 0]
  const knuckles = knuckle()
  const saddle = rest[0][0]
  const home = unit(rest[0][3].clone().sub(saddle))
  const mound = [0.35, 0.7].map((t) => saddle.clone().lerp(rest[0][1], t))
  const clear = outside(o),
    above = outside(o, 60)
  const { open, ball } = openThumb()
  const skin = palmSkin()
  const out: number[] = []
  // A body can be uncomfortable. It cannot pass through wood, through itself or
  // past the end of a joint, so those count again when hands are compared.
  let broken = 0
  const must = (v: number) => {
    out.push(v)
    broken += v * v
  }
  let eased = 0,
    stacked = 0,
    crowd = 0
  const prefer = (...all: number[]) => {
    for (const v of all) {
      out.push(share * v)
      eased += v * v
    }
  }
  const x = new T.Vector3(),
    y = new T.Vector3(),
    z = new T.Vector3(),
    chord = new T.Vector3(),
    k = new T.Vector3(),
    root = new T.Vector3(),
    front = new T.Vector3(),
    beside = new T.Vector3(),
    under = new T.Vector3(),
    middle = new T.Vector3(),
    tip = new T.Vector3()
  const turn = new T.Quaternion()
  const measure = (p: number[]) => {
    out.length = broken = crowd = 0
    const angle = Math.hypot(p[3], p[4], p[5])
    turn.setFromAxisAngle(
      k.set(p[3], p[4], p[5]).divideScalar(angle || 1),
      angle,
    )
    x.copy(base[0]).applyQuaternion(turn)
    y.copy(base[1]).applyQuaternion(turn)
    z.copy(base[2]).applyQuaternion(turn)
    const place = (v: { x: number; y: number; z: number }) =>
      k
        .set(p[0], p[1], p[2])
        .addScaledVector(x, v.x)
        .addScaledVector(y, v.y)
        .addScaledVector(z, v.z)
    const spot = new T.Vector3()
    for (const ask of asks) {
      const { press, space, wish, order, goals } = ask
      const before = broken
      eased = stacked = 0
      sides.fill(0)
      for (const f of order) {
        const held = press.get(f.i)
        const g = held ?? goals.get(f.i)
        root.copy(place(f.root))
        must(over(11.5 - clear(root.x, root.y, root.z), 1.5))
        // Near the body there is no room to hover. A waiting finger stays above its
        // top with the rest, and the palm leaves it room to bend back.
        const tight = held ? 0 : g ? 1 - space : 1
        if (tight) {
          place(f.root).addScaledVector(x, 50)
          prefer((thumb.round * over(6 - k.y, 3)) / 3)
          // The index and the little finger wait beside a neighbour that is spread.
          const { idle, aside } = f
          const outer = f.i === 1 ? sides[2] : f.i === 4 ? -sides[3] : 0
          const share = over(1.5 * outer - 0.03, 0.03) / 0.3
          const stand = (a: Vec, b: Vec) => place(spot.lerpVectors(a, b, share))
          idle.room.forEach(({ at, wide }, n) => {
            stand(at, aside.room[n].at)
            must((tight * over(wide - clear(k.x, k.y, k.z), 2)) / 1.4)
          })
          for (const t of [0.2, 0.35, 0.5]) {
            k.lerpVectors(root, stand(idle.knee, aside.knee), t)
            must((tight * over(12.5 - t - clear(k.x, k.y, k.z), 1)) / 0.8)
          }
          const high = lifted(f.i, 1 - space)
          prefer((tight * over(high - stand(idle.tip, aside.tip).y, 3)) / 4)
        }
        if (!g) continue
        // A finger that waits only has a wish. One that presses has to get there.
        const need = held ? must : prefer
        const w = Math.sqrt(g.amount)
        chord.copy(g.at).sub(root)
        chord.y += cushion
        // Lying down, a finger rests on its pad, a little back from the bone's
        // end. A full barre needs all of its length and gives that up.
        const pad = 6.5 * (1 - smooth((g.cover - 24) / 16))
        chord.x -= g.flat * pad
        const lx = chord.dot(x),
          ly = chord.dot(y),
          lz = chord.dot(z)
        const u = lx * f.along.x + ly * f.along.y + lz * f.along.z
        const v = lx * f.hinge.x + ly * f.hinge.y + lz * f.hinge.z
        const s = lx * f.pad.x + ly * f.pad.y + lz * f.pad.z
        const r = Math.sqrt(u * u + v * v + s * s)
        const reach = r / f.curl.length
        const n = Math.min(
          steps - 1.001,
          (Math.sqrt(over(1 - reach, 0.002)) / 0.75) * steps,
        )
        const j = Math.floor(n),
          t = n - j
        const { table } = f.curl
        const read = (k: number) => table[k] + t * (table[k + 2] - table[k])
        const mix = (a: number, b: number) => a + (b - a) * g.flat
        let bend = read(2 * j)
        const first = read(2 * j + 1)
        // The knuckle spreads the finger, then bends it about an axis fixed in the
        // palm. Only the part of the reach along the first link spreads.
        const side = T.MathUtils.clamp(
          (f.skew - v) / mix(r * Math.cos(first), r),
          -0.9,
          0.9,
        )
        sides[f.i] = side * w * w
        const ahead = Math.sqrt(1 - side * side)
        let flex =
          Math.atan2(s, u) -
          Math.atan2(Math.sin(first), Math.cos(first) * ahead)
        let last = bend * (1 + coupling)
        let far = over(reach - 0.93, 0.02) / 0.02
        const tilt = tiltOf(g)
        const world = (out: Vec, a: Vec, k: number, b: Vec, m: number) =>
          out
            .set(0, 0, 0)
            .addScaledVector(x, a.x * k + b.x * m)
            .addScaledVector(y, a.y * k + b.y * m)
            .addScaledVector(z, a.z * k + b.z * m)
        let end = 0,
          middleBend = 0
        if (g.flat > 0) {
          world(front, f.along, ahead, f.hinge, -side)
          world(under, f.pad, 1, f.pad, 0)
          const lie = lieFlat(
            f.links,
            Math.sqrt(u * u + v * v),
            s,
            levelTurn(front.y, -under.y) + tilt,
          )
          last = mix(last, lie.middle + lie.end)
          bend = mix(bend, lie.middle)
          flex = mix(flex, lie.flex)
          far = mix(far, over(lie.taut - 0.985, 0.01) / 0.01)
          end = lie.end
          middleBend = lie.middle
        }
        // The first link, and the direction the others bend toward, in the world.
        const c = Math.cos(flex),
          d = Math.sin(flex)
        world(front, f.along, c * ahead, f.pad, d * ahead)
        world(beside, f.hinge, 1, f.hinge, 0)
        front.addScaledVector(beside, -side)
        world(under, f.along, -d, f.pad, c)
        const toward = (out: Vec, angle: number) =>
          out
            .copy(front)
            .multiplyScalar(Math.cos(angle))
            .addScaledVector(under, Math.sin(angle))
        toward(tip, last)
        const [long, mid, end3] = f.links
        f.path[0].copy(root)
        f.path[1].copy(root).addScaledVector(front, long)
        f.path[2].copy(f.path[1]).addScaledVector(toward(middle, bend), mid)
        f.path[3].copy(f.path[2]).addScaledVector(tip, end3)
        // From too high up a level finger would only hover over the strings.
        if (g.flat > 0)
          must(
            (w *
              g.flat *
              over(k.copy(root).add(chord).distanceTo(f.path[3]) - 3, 1)) /
              2,
          )
        // A fingertip can point down while still pressing with its side.
        // Project the hinge perpendicular to the first phalanx. Its
        // vertical component measures roll independently of tip pitch.
        const roll = Math.abs((beside.y + side * front.y) / ahead)
        // Ask for a steeper approach only where both pads can arch.
        // Keep some curl in the little finger so it can lift cleanly.
        if (g.arch) {
          const load = w * g.arch
          if (f.i === 1) {
            must((load * over(tip.y + (g.narrow ? 0.6 : 0.42), 0.04)) / 0.025)
            if (g.narrow) {
              out.push((load * over(roll - 0.54, 0.08)) / 0.08)
            }
          }
          if (f.i === 4) {
            must((load * over(18 - root.y, 1)) / 0.8)
            must((load * over(reach - (g.narrow ? 0.85 : 0.88), 0.02)) / 0.012)
            if (g.narrow) must((load * over(tip.y + 0.68, 0.04)) / 0.028)
            must((load * over(g.at.z - root.z - 23, 2)) / 1.6)
          }
        }
        // Favor the same pad through the release, but let the wrist
        // yield if the next grip cannot be reached at that angle.
        if (g.singleIndex) out.push((w * over(tip.z - 0.55, 0.05)) / 0.045)
        if (g.upright) {
          out.push(
            (w * over(tip.y + 0.65, 0.05)) / 0.03,
            (w * over(roll - 0.5, 0.05)) / 0.085,
          )
        }
        if (g.reserve) must((w * g.reserve * over(reach - 0.86, 0.02)) / 0.0125)
        const lean = -tip.x
        const drop = -tip.y
        // Two strings fit under the last segment, so the finger can still arch
        // behind it. The more strings it covers, the straighter it lies.
        const firm = firmness(g)
        const stretch = 0.7 + 0.275 * firm
        const level = mix(0.42, Math.cos(0.2 + tilt))
        prefer(
          (w * (reach - stretch)) / 0.13,
          (w * side) / 0.12,
          (w * (lean - level)) / 0.4,
          (w * (drop - Math.sqrt(1 - level ** 2))) / 0.4,
          // Too flat, and the pad covers the next string as well.
          (w * (1 - g.flat) * over(lean - 0.72, 0.05)) / 0.07,
          (w * (flex - 0.55)) / mix(0.45, 0.7),
        )
        need(w * far)
        need((w * over(Math.abs(side) - spreadAt(flex) + 0.06, 0.03)) / 0.02)
        // Bent far, a spread finger also rolls at its knuckle. In a wide bend, with the palm
        // free of the neck, only this keeps it from going too far, and in a hand that is
        // carried level across the strings.
        if (thumb.hooks || stays !== undefined)
          need(
            (w *
              over(
                Math.abs(side) * Math.tan(Math.max(0, flex) / 2) - 0.14,
                0.03,
              )) /
              0.02,
          )
        need((w * over(flex - 1.25, 0.1)) / 0.08)
        need((w * over(-0.45 - flex, 0.1)) / 0.08)
        // In a line of single notes it also waits over that place between its notes, and has
        // to bend back that far with ease.
        if (stays !== undefined)
          need((w * over(back.easy + lifted(f.i, 0) / r - flex, 0.05)) / 0.1)
        // Folded, it works from a knuckle that bends forward. Bent back there, it
        // would be a claw with nothing behind the fingertip.
        need((w * smooth((bend - 0.8) / 0.4) * over(-0.04 - flex, 0.06)) / 0.05)
        // Nor does it lean into a neighbour that waits beside it. A waiting index
        // or little finger has nothing beyond it, so it moves over.
        for (const way of held ? [-1, 1] : []) {
          const beside = f.i - way
          const free =
            beside && beside < 5 ? 1 - (press.get(beside)?.amount ?? 0) : 0
          must(
            (w *
              free *
              over(
                way * side - (beside === 1 || beside === 4 ? 0.25 : 0.02),
                0.03,
              )) /
              0.05,
          )
        }
        chord.copy(front)
        // A barre rests on every string under it. The end joint gives until the
        // last segment is level. On a wide barre the others help, and lie a little
        // lower, because a finger is hollow beside its middle joint.
        if (g.flat > 0) {
          toward(middle, bend).addScaledVector(beside, f.lean[1])
          tip.addScaledVector(beside, f.lean[2])
          const [, second, third] = f.links
          const long = g.cover + pad + 2
          const back = Math.max(0, long - third)
          const mid = Math.min(back, second)
          const off = (c: 'y' | 'z') =>
            -(Math.min(long, third) * tip[c]) -
            mid * middle[c] -
            (back - mid) * chord[c]
          const near = w * g.flat
          // High up a fret is no wider than the finger, so it has to lie along it.
          const room = (o.spec.scale - g.at.z) * (2 ** (1 / 12) - 1)
          const askew = 0.35 + 0.45 * smooth((room - 16) / 4)
          must(
            (near *
              (off('y') +
                0.09 * back -
                Math.sin(tilt) * Math.min(long, third))) /
              0.35,
          )
          prefer(
            (near * off('z')) / askew,
            (near * over(yieldMin + 0.03 - end, 0.05)) / 0.06,
            (near * over(end - yieldMax + 0.1, 0.05)) / 0.06,
            // The middle joint straightens as far as the second segment is needed.
            (w * firm * smooth(back / 10) * middleBend) / 0.15,
          )
          // Its two outer joints do not bend sideways, so where all of it is needed
          // the index lies in line. Over two strings it can still arch and slant.
          // The others come over it from their knuckles and roll as they lie down.
          const bearing = (v: Vec) => Math.atan2(v.z, -v.x)
          const kink = Math.max(
            Math.abs(bearing(chord) - bearing(middle)),
            Math.abs(bearing(middle) - bearing(tip)),
          )
          if (f.i === 1) prefer((near * firm * over(kink - 0.06, 0.02)) / 0.025)
        }
        // The first link comes up past the edge of the board, not through it.
        const free = held ? w : 0.75 * space
        for (const t of [0.35, 0.7, 1]) {
          k.copy(root).addScaledVector(chord, t * f.curl.first)
          must((free * over(12.5 - t - clear(k.x, k.y, k.z), 1.5)) / 0.6)
        }
        // So does the second, unless the finger is lying down.
        for (const t of [0.3, 0.65, 1]) {
          k.lerpVectors(f.path[1], f.path[2], t)
          must(
            (free * (1 - g.flat) * over(9.5 - clear(k.x, k.y, k.z), 1)) / 0.6,
          )
        }
        // And it arches over the strings it has to leave ringing. It tapers from each
        // joint to the next, and is as thick at a joint as the link before.
        for (const { x, y } of g.ringing ?? [])
          for (const [j, thin] of [11, 9.2, 8].entries()) {
            const { x: ax, y: ay } = f.path[j + 1],
              ux = f.path[j].x - ax,
              uy = f.path[j].y - ay
            const t = T.MathUtils.clamp(
              ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy + 1e-6),
              0,
              1,
            )
            const dx = x - ax - t * ux,
              dy = y - ay - t * uy
            const room = Math.hypot(dx, dy) * (dx * uy - dy * ux < 0 ? -1 : 1)
            const wide = thin + t * ([11, 11, 9.2][j] - thin)
            must((w * (1 - g.flat) * over(wide - room, 0.5)) / 0.35)
          }
      }
      // Fingers on their strings stay out of each other.
      for (const [n, a] of fingers.entries())
        for (const b of fingers.slice(n + 1)) {
          const w = [a, b].reduce(
            (sum, { i }) =>
              sum * (press.get(i)?.amount ?? (goals.has(i) ? wish : 0)),
            1,
          )
          if (!w) continue
          const known = broken
          const { gap } = clearance(a.i, a.path, b.i, b.path, false)
          must((w * over(-0.4 - gap, 0.5)) / 0.7)
          // Nor do they swap places, however they are stacked at the tips.
          for (const n of [1, 2]) {
            const across = k.copy(b.path[n]).sub(a.path[n]).dot(y)
            must((w * over(11 * (b.i - a.i) - across, 1.5)) / 2)
          }
          // Two tips side by side in one fret touch wherever the hand is.
          const [c, d] = [press.get(a.i)?.at, press.get(b.i)?.at]
          if (c && d && Math.hypot(c.x - d.x, c.z - d.z) < 16)
            stacked += broken - known
        }
      ask.broken = broken - before - stacked
      ask.crowd = stacked
      crowd += stacked
      ask.ease = eased
    }
    for (const v of skin) {
      const { x, y, z } = place(v)
      must(over(1.5 - clear(x, y, z), 1.5))
    }
    // The forearm clears the body, and the wrist bends no further than it must.
    root.copy(place(wrist))
    // A free grip can sit deeper in the web between thumb and index.
    // Let the wrist rise with the thumb, subject to the arm limits below.
    if (thumb.raised) out.push(over(root.x - 32, 5) / 12)
    for (const [t, wide] of sleeve) {
      k.copy(root).addScaledVector(elbow, t)
      const room = wide + (pulling ? 7 : 0)
      must(over(room - clear(k.x, k.y, k.z), 3) / 1.6)
    }
    const used = wristUse(elbow.dot(x), elbow.dot(y), elbow.dot(z))
    out.push(over(used - 0.5, 0.1) / 0.45)
    // In a line it also holds the fingers that wait, and those never bend it further.
    const spare = pulling ? 0.75 : 0.88
    const give = pulling ? 0.022 : stays === undefined ? 0.05 : 0.02
    must(over(used - spare, 0.04) / give)
    // Turning the palm up toward the shoulder ends after about a quarter turn
    // from thumb up. Near that end the little finger's side stays further away.
    const turned = Math.atan2(-z.dot(upper), -y.dot(upper))
    out.push(over(turned - 1.4, 0.1) / 0.07)
    must(over(turned - 1.5, 0.03) / 0.03)
    // Behind the neck the thumb carries the grip. Beside it, it slides along
    // the edge, so only the distance to the edge matters.
    beside.copy(place(saddle))
    // From there it needs an open way to the back of the neck.
    front.copy(thumb.at).addScaledVector(thumb.facing, cushion)
    for (const t of [0.45, 0.6, 0.75, 0.9]) {
      k.lerpVectors(beside, front, t)
      const lack = over(11 - clear(k.x, k.y, k.z), 1)
      if (!thumb.hooks) must(((1 - thumb.round) * lack) / 1.2)
    }
    chord.copy(thumb.at).sub(beside)
    // Reaching too far across the palm folds the heel of the hand. Lying too
    // close beside the index, the thumb pinches the web between them.
    const swing = Math.acos(
      T.MathUtils.clamp(
        (chord.dot(x) * home.x +
          chord.dot(y) * home.y +
          chord.dot(z) * home.z) /
          chord.length(),
        -1,
        1,
      ),
    )
    // Beside the board it hangs swung open, and the palm leaves it room there.
    for (const [t, wide] of thumbWidth) {
      if (t < 0.7) continue
      const n = Math.min(2, Math.floor(t))
      place(front.lerpVectors(open[n], open[n + 1], t - n))
      const lack = over(wide - above(k.x, k.y, k.z), 2)
      must((thumb.round * lack) / 2)
    }
    for (const v of mound) {
      const { x, y, z } = place(v)
      must((thumb.round * over(17 - clear(x, y, z), 2)) / 1.4)
    }
    for (const v of thumb.round ? ball : []) {
      const { x, y, z } = place(v)
      must(thumb.round * over(1.5 - clear(x, y, z), 1.5))
    }
    if (thumb.hooks) {
      const palm = transform(
        V(),
        vv(p[0], p[1], p[2]),
        new T.Matrix4().makeBasis(x, y, z),
      )
      const { wood, reach } = hooking(palm, thumb, clear)
      wood.forEach(must)
      out.push(...reach)
    } else
      out.push(
        ((1 - thumb.round) * (chord.length() - easy)) / 7,
        ((1 - thumb.round) * over(swing - 0.45, 0.1)) / 0.12,
        ((1 - thumb.round) * over(chord.dot(z) / chord.length() + 0.3, 0.05)) /
          0.1,
        (thumb.round * over(Math.hypot(chord.x, chord.y) - easy + 6, 3)) / 20,
      )
    // The palm faces the strings or the neck. It never turns its front away.
    out.push(over(0.1 - z.x * 0.5 - z.y, 0.1) / 0.1)
    // Nor does it turn its back on the headstock.
    out.push(over(-z.z - 0.62, 0.05) / 0.04)
    out.push(p[3] / loose[1], p[4] / loose[1], p[5] / loose[1])
    out.push(
      (p[0] - start.center.x) / loose[0],
      (p[1] - start.center.y) / loose[0],
      (p[2] - start.center.z) / loose[0],
    )
    // So does one that plays a line, along the neck only. This many millimetres cost as
    // much as a joint at its comfort limit.
    if (stays !== undefined) out.push((place(knuckles).z - stays) / 1.1)
    // A hand that some fingers hold turns about its wrist to reach.
    if (loose[2])
      for (const c of ['x', 'y', 'z'] as const)
        out.push((root[c] - fixed[c]) / loose[2])
    return out
  }
  const fixed = wrist.clone().applyMatrix4(start.basis).add(start.center)
  const { x: x0, y: y0, z: z0 } = start.center
  const p = [x0, y0, z0, 0, 0, 0].map((v, c) => v + (first[c] ?? 0))
  const scale = [1, 1, 1, 0.02, 0.02, 0.02]
  for (let pass = 0; pass < 14; pass++) {
    // The elbow follows the wrist, one step behind it.
    if (!pass) measure(p)
    const arm = forearm(root)
    elbow.copy(arm.direction)
    upper.copy(arm.upper)
    const r0 = measure(p).slice()
    const J = p.map((_, c) => {
      const q = p.slice()
      q[c] += 0.01 * scale[c]
      return measure(q).map((r, n) => (r - r0[n]) / 0.01)
    })
    const A = J.map((a) => J.map((b) => a.reduce((s, v, n) => s + v * b[n], 0)))
    const g = J.map((a) => -a.reduce((s, v, n) => s + v * r0[n], 0))
    A.forEach((row, c) => (row[c] += 0.002 + 0.02 * row[c]))
    const step = descend(A, g)
    // Never leap across the neck on the first step.
    const size = Math.hypot(...step)
    const hold = 14 / Math.hypot(14, size)
    // A straightening finger changes fast at the end of its reach, where a full
    // step goes too far. Favour the best of a few lengths, without switching
    // abruptly from one to another as the grip moves.
    const lengths = [1, 0.5, 0.2, 0.06]
    const costs = lengths.map((t) =>
      measure(p.map((v, c) => v + t * step[c] * hold * scale[c])).reduce(
        (sum, v) => sum + v * v,
        0,
      ),
    )
    const best = Math.min(...costs)
    const votes = costs.map((c) => Math.exp((best - c) / (0.2 + 0.03 * best)))
    const length =
      votes.reduce((sum, v, n) => sum + v * lengths[n], 0) /
      votes.reduce((sum, v) => sum + v, 0)
    step.forEach((v, c) => (p[c] += length * v * hold * scale[c]))
  }
  const angle = Math.hypot(p[3], p[4], p[5])
  turn.setFromAxisAngle(vv(p[3], p[4], p[5]).divideScalar(angle || 1), angle)
  const basis = new T.Matrix4()
    .makeRotationFromQuaternion(turn)
    .multiply(start.basis)
  // The turn above is scratch space, so the cost comes last.
  const cost = measure(p).reduce((sum, v) => sum + v * v, 5 * broken)
  return {
    center: vv(p[0], p[1], p[2]),
    basis,
    cost,
    strain: asks.reduce((sum, ask) => sum - ask.broken, broken - crowd),
    asked: asks.map(({ broken, ease, crowd }) => ({ broken, ease, crowd })),
  }
}
// The middle of the four big knuckles, in the palm.
const knuckle = () =>
  [1, 2, 3, 4].reduce(
    (sum, i) => sum.addScaledVector(anatomy().rest[i][0], 0.25),
    V(),
  )
// Six symmetric equations, by elimination. Damping keeps the pivots positive.
function descend(A: number[][], b: number[]) {
  const n = b.length
  for (let c = 0; c < n; c++)
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c]
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]
      b[r] -= f * b[c]
    }
  for (let c = n - 1; c >= 0; c--) {
    for (let k = c + 1; k < n; k++) b[c] -= A[c][k] * b[k]
    b[c] /= A[c][c]
  }
  return b
}
// Contacts, as skin rather than bone.
export function presses(o: Playing, contact: Map<Digit, Grip>) {
  const out = new Map<number, Press>()
  for (const [d, g] of contact) {
    const i = digits.indexOf(d)
    if (!i) continue
    const load = padLoad(d, o.rig)
    const lift = o.rig?.fret?.fingers?.[d]?.lift ?? 0
    const at = g.point.clone()
    at.y +=
      (lift > 0 ? load.gap : 0) -
      load.compression *
        Math.min(1, g.pressure / Math.max(1e-5, load.pressure)) -
      // Flesh takes up a barre unevenly, so the bone goes down further.
      0.6 * g.bar * g.pressure
    // A barre lies a little back from the wire, so its width clears the fret.
    at.z -= 3 * g.bar
    // Three strings just fit under its last segment. It draws back for the third,
    // which would lie in the hollow of the end joint.
    at.x +=
      3 * g.bar * smooth((g.span - 10) / 4) * (1 - smooth((g.span - 17) / 4))
    out.set(i, { at, amount: g.amount, flat: g.bar, cover: g.span })
  }
  return out
}
// A barre over two or three strings needs only the end of the finger, which can
// still point down a little while its pad flattens under them.
const firmness = (g: Press) => g.flat * smooth((g.cover - 10) / 4)
const tiltOf = (g: Press) => 0.12 * (1 - smooth((g.cover - 8) / 5))
// Places along a finger, as a link and a fraction of it, and the room each needs.
const beads = [
  [0, 0.6, 12],
  [1, 0, 11.5],
  [1, 0.5, 10.5],
  [2, 0, 10],
] as const
// How far back a waiting finger bends at its knuckle: easily, and at most.
const back = { easy: -0.15, most: -0.35 }
// However high it is lifted, it keeps this much of its curve.
const relaxed = 0.42
const { lerp } = T.MathUtils
// How high its pad waits over the strings. An easy hand does not hold its fingers
// level. Close to the body or over it, all of them stay a little higher.
const lifted = (i: number, tight: number) => [0, 6.5, 8, 7, 8.5][i] + 3 * tight
// A finger that plays next stays down just over its string.
const poised = 4.5
type Waiting = Joints<Knuckle> & { up: number }
// Where each finger falls in an open hand, along the neck from the middle one.
const fan = [0, -24, 0, 20, 38]
const palmAt = fan.reduce((sum, z) => sum + z / 4, 0)
// A hand works in one position. Every finger waits over its own fret beside the
// ones that press, as if about to play there, so the hand need not follow each
// note. Wide frets are too far apart for that and short ones too close, so
// the fan of the hand sets a limit both ways. Around a chord it opens from the fingers
// that hold it. In a line of single notes it opens from the hand itself, at `middle`: the
// finger that plays reaches out on its own, the others stay where they are, and it
// comes back to its own place too. The index lies further back there, 54 mm behind the
// middle of the knuckles, clear of the middle finger.
function ready(o: Playing, press: Map<number, Press>, middle?: number) {
  const out = new Map<number, Vec>()
  if (![...press.keys()].some(Boolean)) return out
  const { scale } = o.spec
  for (const i of [1, 2, 3, 4]) {
    if (press.has(i) && middle === undefined) continue
    const at = V()
    let sum = 0,
      front = 0
    for (const [j, g] of press) {
      if (!j) continue
      const w = g.amount * 0.4 ** Math.abs(i - j)
      const fret = scale - (scale - g.at.z) * 2 ** ((j - i) / 12)
      const [from, own] =
        middle === undefined
          ? [g.at.z, fan[i] - fan[j]]
          : [middle + palmAt, fan[i] - palmAt]
      const most = middle !== undefined && i === 1 ? 1.5 : 1.2
      const [near, far] = [0.75 * own, most * own].sort((a, b) => a - b)
      const z = T.MathUtils.clamp(fret, from + near, from + far)
      at.x += w * (g.at.x + g.flat * 0.5 * g.cover)
      at.z += w * (middle === undefined ? z : g.at.z + pulled(i, j, z - g.at.z))
      sum += w
      front = Math.min(front, from + 0.75 * own)
    }
    at.divideScalar(sum)
    // They gather over the middle of the board, well inside its edge and short of
    // the far strings. The little finger is the shortest and keeps nearer.
    at.x +=
      0.3 * over(6 - at.x, 4) -
      0.4 * over(at.x - 4, 4) +
      (middle === undefined ? [0, 2, -3, 1, 6] : [0, 2, 0, -4, 8])[i]
    // There are no frets past the nut, so they stay closer together there.
    at.z = Math.max(at.z, front)
    at.y = lifted(i, 0)
    out.set(i, at)
  }
  // While neither of them plays the ring finger stays beside the middle one too.
  if (middle !== undefined && !press.has(2) && !press.has(3)) {
    const [a, b] = [out.get(2)!, out.get(3)!]
    b.z -= over(b.z - a.z - 20, 1)
  }
  return out
}
// How far a finger waits from the one next to it that plays. The middle and the ring finger
// go as a pair: a guitarist who plays scales keeps their tips 20 mm apart, and 23 where one
// of them plays at a wide fret. The little finger gives by a few millimetres when the ring
// finger reaches away from it. The others stay: that player's index and middle finger are
// 43 mm apart at frets 1 to 5, and the ring and the little finger 38.
function pulled(i: number, j: number, apart: number) {
  const past = (room: number) => over(Math.abs(apart) - room, 1)
  const by =
    (i === 2 && j === 3) || (i === 3 && j === 2)
      ? past(23)
      : i === 4 && j === 3
        ? 7 * (1 - Math.exp(-past(27) / 7))
        : 0
  return apart - Math.sign(apart) * by
}
// A waiting finger bent back as far as is easy, in the space of the palm. The
// index has the edge of the neck in front of it, so the palm leaves it more room.
const idles = new Map<
  string,
  { room: { at: Vec; wide: number }[]; knee: Vec; tip: Vec }
>()
function idle(i: number, round: number, side = 0) {
  const arched = i === 1 && !round
  const key = `${i}${round}${side}`
  const known = idles.get(key)
  if (known) return known
  // A hand over the body reaches for its strings, and they stretch along with the one
  // that does.
  const bend = round ? stretched : loosest
  const { points } = pose(i, {
    base: { flex: arched ? 0 : back.easy, side },
    bend: [bend, bend * coupling],
  })
  const room = beads.map(([a, t, wide]) => ({
    at: points[a].clone().lerp(points[a + 1], t),
    wide,
  }))
  const made = { room, knee: points[1], tip: points[3] }
  idles.set(key, made)
  return made
}
// Fingers with nothing to press wait over their own frets, just above the strings.
function waiting(
  i: number,
  palm: T.Matrix4,
  at: Vec | undefined,
  space: number,
  press: Map<number, Press>,
  busy: Map<number, Joints<Knuckle>>,
  clear: ReturnType<typeof outside>,
  up: number,
  others: Map<number, Joints<Knuckle>>,
  line: boolean,
): Waiting {
  // Where there is no room they stay folded beside the ones that press.
  let flex = 0.55 * 0.15,
    bend = 0.95 * 0.15,
    sum = 0.15
  for (const [j, joints] of busy) {
    // Its own reach for a string says nothing about where it rests.
    if (j === i) continue
    // Nor does the reach of a finger that is still on its way.
    const { amount, flat } = press.get(j)!
    const w = smooth((amount - 0.3) / 0.7) * (1 - flat) * 0.4 ** Math.abs(i - j)
    flex += w * joints.base.flex
    bend += w * joints.bend[0]
    sum += w
  }
  flex /= sum
  bend = Math.max(0.35, bend / sum - 0.12)
  const joints: Joints<Knuckle> = {
    base: { flex, side: 0 },
    bend: [bend, bend * coupling],
  }
  if (at) {
    const { base, bend } = touch(i, palm, at, {
      ratio: coupling,
    }) as Joints<Knuckle>
    limitKnuckle(base, 1, 0.5)
    joints.base.flex += space * (base.flex - joints.base.flex)
    joints.base.side = space * base.side
    // A finger with nothing to do is never straight, however far off its own fret is.
    const own =
      loosest +
      over(joints.bend[0] + space * (bend[0] - joints.bend[0]) - loosest, 0.1)
    joints.bend = [own, own * coupling]
  }
  tether(i, joints, press, busy, others, line)
  const height = up + 3 * (1 - space)
  // A free outer finger can follow a neighbour reaching across the board.
  // Judge their separation at playing height, after clearing the wood.
  if (!line && !busy.has(i) && busy.size > 1 && (i === 1 || i === 4)) {
    const j = i === 1 ? 2 : 3
    const neighbour = busy.get(j)
    if (neighbour && !press.get(j)?.flat) {
      const raised = aloft(i, palm, clear, joints, height)
      const gap = pose(i, raised).points[1].distanceTo(
        pose(j, neighbour).points[1],
      )
      joints.base.side += (i - j) * 0.1 * smooth((gap - 27) / 6)
      limitKnuckle(joints.base, 1, 0.5, i)
    }
  }
  return {
    ...aloft(i, palm, clear, joints, height, 1, undefined, Number(line)),
    up,
  }
}
// Neighbours share their tendons, so a finger that waits bends about as much as the
// ones beside it, first the ones that press. Its knuckle does the rest. Around a chord it
// spreads about as much as they do too. In a line of single notes it does not: it stays
// over its fret, whichever way the finger that plays reaches. It is freer to bend there: a
// ring finger is longer than the little finger beside it, and reaches 11 mm past it. The
// middle finger is the longest, and past an index on the lowest strings it reaches furthest.
const tendon = { bend: 0.2, line: [0, 0.34, 0.48, 0.34, 0.34], side: 0.06 }
// Nor does a finger beside one that is stretched out stretch as far itself, in radians.
const loosest = 0.72
const stretched = 0.385
function tether(
  i: number,
  joints: Joints<Knuckle>,
  press: Map<number, Press>,
  busy: Map<number, Joints<Knuckle>>,
  others: Map<number, Joints<Knuckle>>,
  line: boolean,
) {
  const near = [...busy, ...others].filter(([j]) => {
    const { amount, flat } = press.get(j) ?? { amount: 1, flat: 0 }
    return j && Math.abs(i - j) === 1 && amount > 0.9 && flat < 0.5
  })
  if (!near.length) return
  const within = (
    value: number,
    all: number[],
    room: number,
    least = -Infinity,
  ) => {
    // Between two that differ it keeps to the middle.
    const inner = (Math.max(...all) - Math.min(...all)) / 3
    const low = Math.min(...all) + inner - room,
      high =
        Math.max(...all) +
        Math.max(room - inner, Math.min(stretched, least - Math.max(...all)))
    return value - over(value - high, 0.03) + over(low - value, 0.03)
  }
  const bend = within(
    joints.bend[0],
    near.map(([, n]) => n.bend[0]),
    line ? tendon.line[i] : tendon.bend,
    loosest,
  )
  joints.bend = [bend, bend * coupling]
  if (line) return
  joints.base.side = within(
    joints.base.side,
    near.map(([, n]) => n.base.side),
    tendon.side,
  )
}
// Lift a finger until its pad waits above the strings and its joints clear the
// edge of the board, or lower it to them. The knuckle does it. Once that is as
// far back as it goes, the middle joint opens.
function aloft(
  i: number,
  palm: T.Matrix4,
  clear: ReturnType<typeof outside>,
  joints: Joints<Knuckle>,
  wait: number,
  weight = 1,
  brim?: (z: number) => number,
  line = 0,
) {
  let beside = 1
  for (let pass = 0; pass < 4; pass++) {
    const { bones, points } = pose(i, joints)
    const end = palm.clone().multiply(bones[2])
    const tip = points[3].clone().applyMatrix4(palm).add(underside(i, end))
    // Beside the first string there is nothing to keep clear of, so it hangs lower.
    const wide = 8 + 4 * line
    const now = brim ? smooth((tip.x - brim(tip.z) + wide) / wide) : 1
    // Folding it moves the tip out, which must not feed on itself.
    beside = pass ? (beside + now) / 2 : now
    const hang = brim ? 3 * beside : 0
    const lift = over(wait - hang - 1 - tip.y, 6) / 75
    // Opening the middle joint does nothing for the link before it.
    let past = 0
    // Folding over the edge of the board, the joints stay outside it.
    points.forEach((p) => p.applyMatrix4(palm))
    const bone = points[3]
    // With its knuckle far below the board a finger that bends back there goes out past the
    // edge more than up. In a line of single notes on the thin strings it opens its middle
    // joint instead, which lifts the tip straight off them.
    const steep =
      line *
      smooth(bone.x / 12) *
      smooth(
        (2 * (bone.y - points[0].y)) / Math.max(20, points[0].x - bone.x) - 0.2,
      )
    const rise = (points[3].y - points[2].y) / points[2].distanceTo(points[3])
    let turn = (1 - steep) * lift
    // It stops when the tip is there, since nothing brings it down again, and once the
    // last bone lies level.
    const up =
      (steep *
        (1 - smooth((rise + 0.1) / 0.2)) *
        over(wait - hang - 1 - tip.y, 2)) /
      Math.max(25, points[1].x - bone.x)
    const down =
      over(tip.y - wait + hang - 1, 2) / Math.max(30, tip.distanceTo(points[0]))
    let tight = 0
    // How much room a finger beside the body or the headstock gains by leaning away from
    // it. The tightest parts decide together, so it never changes sides at once.
    let lean = 0,
      sum = 1e-12
    for (const [a, t, wide] of beads) {
      const p = points[a].clone().lerp(points[a + 1], t)
      const lack = wide - clear(p.x, p.y, p.z)
      const need = over(lack - 1, 4) / p.distanceTo(points[0])
      turn = Math.max(turn, need)
      lean +=
        (need ** 4 * (clear(p.x, p.y, p.z - 4) - clear(p.x, p.y, p.z + 4))) / 8
      sum += need ** 4
      tight = Math.max(tight, need)
      if (a && t) past = Math.max(past, need)
    }
    const { flex, side } = joints.base
    const want = flex - weight * (turn - down * (1 - smooth(tight / 0.04)))
    const stop = Math.min(flex, back.most)
    const held = stop + over(want - stop, 0.04 * weight)
    // Spread to the side it hangs lower and points up past the edge of the board. So a
    // finger that is far back or points up comes in beside the others before it opens.
    // Over its own fret, in a line of single notes, it does so only if it points up.
    // Once they have made room for each other it stays where it is.
    // Where the knuckle is at its stop, or the edge of the board holds it up, the finger
    // can do no more to get higher.
    const stuck = Math.max(smooth((held - want) / 0.1), smooth(tight / 0.04))
    // In a line of single notes it comes back against its neighbour there, just as far as
    // it takes to wait over the board instead of sinking beside it.
    const sinks = over(7 - bone.y, 1) / 50
    const inward = brim
      ? line *
        weight *
        stuck *
        beside *
        Math.min(1, sinks / Math.max(0.05, Math.abs(joints.base.side)))
      : 0.5 *
        weight *
        Math.max(
          (1 - line) * smooth((back.easy - held) / 0.15),
          smooth(rise / 0.2),
        )
    // If its last joint is too low there to bring the tip in over the strings, it hangs
    // beside the edge of the board, clear of the wood, and does not open towards them.
    const hangs = brim ? stuck * beside * smooth((7 - points[2].y) / 5) : 0
    const sunk = (hangs * over(5.6 - clear(bone.x, bone.y, bone.z), 1)) / 25
    // Pushed out past the treble edge, it opens until its tip is over the board, in a line
    // of single notes a little sooner.
    const out = brim
      ? over(bone.x - brim(bone.z) + 5 * line - hangs, 1) / 35
      : 0
    // Opening it helps only while the last bone still points down.
    const level = (1 - hangs) * (1 - beside * smooth((rise + 0.1) / 0.2))
    const knee = joints.bend[0]
    const opens = Math.min(held - want, weight * Math.max(level * lift, past))
    const bent = knee - 1.5 * opens - weight * (out + up)
    // For that, in a line, it gives up some of the curve it keeps.
    const curve =
      relaxed - (brim ? line * over(bone.x - brim(bone.z) + 1, 1) : 0) / 18
    const least = Math.max(0.2, curve)
    const open = Math.min(knee, least + over(bent - least, 0.06 * weight))
    // Held up like that it curls down again, so its tip still waits close to the strings. In
    // a line of single notes it stays a little more open.
    // Nor does its last bone point up, away from the strings.
    // Nor does it reach out past the lowest string. In a line it waits over the board there.
    const far = brim ? over(-bone.x - brim(bone.z) - 1, 2) : 0
    const high =
      ((1 - 0.3 * line) * stuck * over(tip.y - wait - 4, 6)) / 52 +
      0.5 * beside * over(rise + 0.05, 0.08) +
      sunk +
      (line * far) / 40
    const curl = Math.max(
      open,
      open + weight * high - over(open + weight * high - 1.6, 0.1),
    )
    // The last joint opens in step with it, and closes as far as a tendon pulls it.
    const last = joints.bend[1]
    joints = {
      // With the wood beside it and its knuckle at the stop, it tucks in.
      base: {
        flex: held,
        side:
          side * (1 - inward) -
          0.5 * lerp(1, weight, line) * hangs * over(side - 0.15, 0.04) +
          (weight * lean * Math.min(0.06, held - want)) / sum,
      },
      bend: [
        curl,
        curl > knee
          ? last + coupling * (curl - knee)
          : last * (curl / knee || 0),
      ],
    }
  }
  return joints
}
// Folded tight, a finger bulges at its middle joint. The ones that wait beside it
// move over by as much, all together.
function besideFolded(hand: { i: number; joints: Joints; loose: number }[]) {
  for (const { i, joints, loose } of hand) {
    if (!i || loose === 1) continue
    const wide = 0.07 * (1 - loose) * smooth((joints.bend[0] - 1.6) / 0.3)
    if (!wide) continue
    for (const way of [-1, 1]) {
      let share = wide
      for (let n = i + way; n > 0 && n < 5; n += way) {
        const next = hand.find((d) => d.i === n)
        if (!next) break
        share *= next.loose
        const base = next.joints.base as Knuckle
        base.side -= way * share
        limitKnuckle(base, next.loose, 0.5)
      }
    }
  }
}
// Waiting fingers share their tendons. One that is spread or bent far from the
// next one that waits is drawn back toward it, the little finger most of all.
const kin = { side: 0.16, flex: 0.38 }
function together(
  hand: { i: number; joints: Joints; loose: number }[],
  chord: number,
  line: number,
) {
  // Around a chord the edge of the neck holds the index up while the middle finger hangs
  // lower, so it stays closer beside that one, which comes along a third of the way. In a
  // line of single notes it waits by itself over its own fret.
  const [index, middle] = [1, 2].map((i) => hand.find((d) => d.i === i))
  if (index && middle) {
    const [a, b] = [index, middle].map((d) => d.joints.base as Knuckle)
    const apart = a.side - b.side
    const comes =
      chord *
      index.loose *
      middle.loose *
      Math.sign(apart) *
      over(Math.abs(apart) - 0.07, 0.05)
    a.side -= comes
    b.side -= comes / 3
  }
  for (const i of [3, 4]) {
    const near = hand.find((d) => d.i === i - 1),
      far = hand.find((d) => d.i === i)
    if (!near || !far) continue
    const share = near.loose * far.loose
    const a = near.joints.base as Knuckle,
      b = far.joints.base as Knuckle
    // In a stretch it goes along with the one that presses beyond it.
    const beyond = hand.find((d) => d.i === i + 1)
    const wide = beyond
      ? Math.abs((beyond.joints.base as Knuckle).side - a.side) / 2
      : 0
    const room = {
      ...kin,
      side:
        kin.side +
        over(
          (1 - (beyond?.loose ?? 1)) * (wide + 0.05) - kin.side,
          0.08 * line,
        ),
    }
    for (const key of ['side', 'flex'] as const) {
      const apart = b[key] - a[key]
      b[key] -=
        share * Math.sign(apart) * over(Math.abs(apart) - room[key], 0.05)
    }
  }
}
type Placed = { bones: T.Matrix4[]; path: Vec[] }
const place = (i: number, palm: T.Matrix4, joints: Joints): Placed => {
  const { bones, points } = pose(i, joints)
  return {
    bones: bones.map((m) => m.premultiply(palm)),
    path: points.map((p) => p.applyMatrix4(palm)),
  }
}
// Joints an author has placed by hand. Each link turns the shortest way from
// the one before it, and takes the length it was given.
function follow(i: number, palm: T.Matrix4, path: Vec[]): Placed {
  const { rest, link } = frame(i)
  const turn = new T.Quaternion().setFromRotationMatrix(
    new T.Matrix4().extractRotation(palm),
  )
  const bones = link.map((l, j) => {
    const want = path[j + 1].clone().sub(path[j])
    const stretch = Math.max(0.001, want.length() / l.length())
    const now = unit(l.clone().applyQuaternion(turn))
    turn.premultiply(new T.Quaternion().setFromUnitVectors(now, unit(want)))
    const along = axes(l, Math.abs(l.y) > Math.abs(l.z) ? vv(0, 0, 1) : up, 1)
    return transform(
      rest[j],
      path[j],
      new T.Matrix4()
        .makeRotationFromQuaternion(turn)
        .multiply(along)
        .scale(vv(stretch, 1, 1))
        .multiply(along.clone().transpose()),
    )
  })
  return { bones, path }
}
// From saddle to tip, a thumb that is neither folded nor straight.
const easy = 103
// The thumb opposes the first two fingers from behind the neck. Near the body
// there is no room for it there, so it comes round the treble side and rests
// against the edge of the board.
function thumbRest(
  o: Playing,
  needs: Need[],
  z: number,
  round: number,
  near?: Hand,
  hooks = 0,
) {
  let at = 0,
    sum = 0
  // It stays opposite the same two fingers whichever of them press.
  const places = needs.flatMap(({ press, hover, space }) => [
    ...[...press].map(([i, g]) => [i, g.amount, g.at.z]),
    ...[...hover].map(([i, p]) => [i, 0.8 * space, p.z]),
  ])
  for (const [i, amount, along] of places) {
    const w = amount * [0, 1, 1, 0.35, 0.1][i]
    at += w * along
    sum += w
  }
  const own = 0.15 * needs.length
  at = Math.max(12, (at + own * z) / (sum + own) - 4)
  const last = bouts[o.spec.id].heel - 12
  const behind = last - over(last - at, 6)
  const beside = Math.min(at - 26, last + 40)
  at = behind + (Math.max(behind, beside) - behind) * round
  // For a bend the thumb comes over the edge opposite the middle finger.
  // A free index takes lighter support on the curve of the neck, half
  // a finger spacing closer to it. Keep that support through each lift.
  const raised =
    hooks > 0 &&
    needs.length > 0 &&
    needs.every((n) => n.press.get(1)?.singleIndex)
  if (hooks && !raised) at += 20
  if (near && !round) {
    at = near.anchor.z
    if (raised && !near.at.raised) at = Math.max(12, at - 12)
  }
  // A hooked thumb needs another pad width before the heel. Inherit
  // a neighbour's anchor only as far as the neck will support it.
  if (hooks && !raised && !round) at = Math.min(at, last - 12)
  const { turn, rise } = raised
    ? { turn: -1.1, rise: 0 }
    : hooks
      ? hook(hooks, at)
      : { turn: middle, rise: 0 }
  // Toward the nut the elbow swings out around the shoulder-to-wrist
  // axis. Use the same pole for the grip fit and the moving arm.
  const swing = raised && !o.rig?.fret?.arm ? 0.28 * smooth(1 - at / 180) : 0
  return {
    round,
    hooks,
    raised,
    turn,
    rise,
    swing,
    last: last + 60 * round,
    ...behindNeck(o, at, round, turn, rise),
  }
}
// For a wide bend the neck lies deep in the hand, in the web behind the index, and the
// thumb comes round over the edge beside the lowest string. Its last bone stands up there
// with the pad against the board and the tip above it.
// The middle of its pad meets the edge there, so the end of the bone stands further out.
const standsOut = (far: number) => 8.2 * (1 - (1 - far) ** 1.25)
// At rest it lies beside the edge, a third of the way.
const low = 1 / 3

// With the arm extended the wrist can follow the thumb over the edge.
// As the elbow comes in, ease the bend toward the curve of the neck
// before the thumb's middle joint locks. Use the anchor of the grip,
// so lifting a finger cannot rock the thumb back and forth.
const hook = (far: number, along: number) => {
  const close = far === low ? 0 : smooth((along - 200) / 65)
  return {
    turn: -Math.PI / 2 + 0.08 * far * close,
    rise: (11.2 - 6 * close) * far - 4,
    ip: 0.3 + (0.5 - 0.25 * close) * far,
  }
}
// How far each part of a thumb that reaches there goes into the neck, and what it asks
// of the joints.
function hooking(
  palm: T.Matrix4,
  { at, facing, hooks }: { at: Vec; facing: Vec; hooks: number },
  clear: ReturnType<typeof outside>,
) {
  const goal = at.clone().addScaledVector(facing, cushion + standsOut(hooks))
  const { base, bend } = reachThumb(
    goal.clone().applyMatrix4(palm.clone().invert()),
    {
      ip: hook(hooks, at.z).ip,
      twist: 0,
    },
  )
  const { points } = pose(0, { base, bend })
  points.forEach((v) => v.applyMatrix4(palm))
  const on = new T.Vector3()
  // Its last bone goes round the edge too, with the pad pressed a little flatter there.
  const wood = thumbWidth.map(([t, wide]) => {
    const k = Math.min(2, Math.floor(t))
    on.copy(points[k]).lerp(points[k + 1], t - k)
    return over(wide - (t > 2.5 ? 3 : 0.5) - clear(on.x, on.y, on.z), 1.5) / 1.5
  })
  const reach = [
    goal.distanceTo(points[3]) / 1.5,
    over(saddleUse(base.along) - 0.85, 0.05) / 0.05,
    over(bend[0] - 0.8, 0.1) / 0.1,
    over(-0.08 - bend[0], 0.05) / 0.03,
  ]
  return { wood, reach }
}
const middle = -0.19
function behindNeck(
  o: Playing,
  at: number,
  round = 0,
  place = middle,
  rise = 0,
) {
  const { half, depth } = neckAt(o, at)
  const turn = place + (1.42 - place) * round
  const side = Math.sin(turn),
    down = Math.cos(turn)
  return {
    at: vv(half * side, skirt * (1 - 1.05 * round) - depth * down + rise, at),
    facing: vv(side, -down + 0.85 * round, 0).normalize(),
  }
}
// The wrist comes from below and behind the neck, so the hand points at the
// headstock and away from the player before the grip has its say. Past the
// neck joint the body is in the way, and the hand comes in over the top.
function stance(above: number, z: number, hooks = 0): Fit {
  const forward = vv(-0.3, 0.85, -0.42)
    .lerp(vv(-0.96, 0.12, 0.12), above)
    .normalize()
  const back = forward
    .clone()
    .cross(vv(0.15, 0, 1).lerp(vv(-0.35, 0.1, 1), above))
    .normalize()
  const beside = back.clone().cross(forward)
  const basis = new T.Matrix4().makeBasis(forward, beside, back)
  // With the thumb over the edge the palm lies flatter under the neck.
  if (hooks) basis.premultiply(new T.Matrix4().makeRotationZ(-0.4))
  return { center: vv(44, -24, z).lerp(vv(62, 26, z), above), basis }
}
// A thumb pressed from too close folds back on itself, and from too far it has to
// swing out of its range. It slides along the neck and around the back of it to
// the most comfortable place near where the grip wants it, pad to the wood.
// What a spot behind the neck, `to` along it and `turn` around it, asks of the thumb when
// it stands up there and when it lies there.
function thumbAt(o: Playing, palm: T.Matrix4, ip: number, line = false) {
  const inverse = palm.clone().invert()
  const { along: home, hinge, link, rest } = frame(0)
  const full = link.reduce((sum, l) => sum + l.length(), 0)
  const pad = link[2].clone().cross(hinge[2])
  if (pad.y < 0) pad.negate()
  const soft = V()
  const clear = outside(o),
    on = new T.Vector3()
  return (to: number, turn: number, lies: boolean) => {
    const { at, facing } = behindNeck(o, to, 0, turn)
    const inward = facing.clone().transformDirection(inverse)
    // Standing it presses with a straight last joint. Lying it may fold.
    const look = (goal: Vec, joints: Joints<Saddle>) => {
      const far = goal.distanceTo(rest[0])
      const { base, bend } = joints
      soft.copy(pad).transformDirection(pose(0, joints).bones[2]).negate()
      const flat = soft.dot(inward)
      // Only its pad touches the neck. The rest of the thumb stays outside.
      const { points } = pose(0, joints)
      points.forEach((p) => p.applyMatrix4(palm))
      let through = 0
      for (const [t, wide] of thumbWidth) {
        if (t > 2.5) continue
        const k = Math.floor(t)
        on.copy(points[k]).lerp(points[k + 1], t - k)
        through += (over(wide - 1.5 - clear(on.x, on.y, on.z), 0.7) / 1.5) ** 2
      }
      // It stands straight up the neck or leans to the headstock.
      const lean = (points[3].z - points[1].z) / points[3].distanceTo(points[1])
      // On its side it still holds, so that alone never sends it far away.
      const side = (over(0.9 - flat, 0.05) / 0.15) ** 2
      // The tip goes on past the pad. It shows little beside the lowest string,
      // and stays off the headstock, where the neck gets thicker.
      const tip = points[3].clone().sub(points[2]).setLength(12).add(points[3])
      const past = -tip.x - neckAt(o, to).half
      const shared =
        through +
        (over(14 - tip.z, 1) / 2.5) ** 2 +
        (over(home.angleTo(base.along) - 0.5, 0.1) / 0.12) ** 2 +
        (over(saddleUse(base.along) - 0.92, 0.03) / 0.015) ** 2 +
        (over(bend[0] - 0.45, 0.1) / 0.15) ** 2 +
        (8 * side) / (8 + side) +
        // It keeps some bend in hand.
        (over(far - full + 10, 1) / 1.5) ** 2
      // How far it falls short of the wood within its easy range.
      const eased = atEase(
        { base: { ...base, along: base.along.clone() }, bend: [...bend] },
        reachable,
      )
      const lost = pose(0, eased).points[3].distanceTo(goal)
      return { shared, past, lean, lost, use: saddleUse(base.along) }
    }
    const ahead = at
      .clone()
      .addScaledVector(facing, cushion)
      .applyMatrix4(inverse)
    let joints = reachThumb(ahead, { ip, twist: 0 })
    if (!lies) {
      const { shared, past, lean } = look(ahead, joints)
      return (
        shared +
        (over(past, 1) / 2.5) ** 2 +
        (over(Math.abs(lean + 0.2) - 0.25, 0.05) / 0.08) ** 2
      )
    }
    // A thumb that crosses the neck squarely is too short to come over the edge, and
    // its end would stick out below the board. So it lies along the back of the
    // neck, half up and half to the headstock, and stops 10 mm before the edge. The
    // palm does not follow it there.
    // Lying down it touches further back from its tip than it does standing up. So
    // see where the skin meets the wood, and whether the thumb reaches that far.
    const level = new T.Quaternion().setFromUnitVectors(facing, up)
    let goal = ahead
    for (let pass = 0; pass < 4; pass++) {
      goal = onWood(palm, at, joints, level).applyMatrix4(inverse)
      joints = foldThumb(goal, ip)
    }
    const { shared, past, lean, lost, use } = look(goal, joints)
    return (
      shared +
      (over(lost - 0.1, 0.05) / 0.05) ** 2 +
      (over(use - 0.94, 0.02) / 0.005) ** 2 +
      // In a line of single notes the hand is lower, and the thumb must not fold under it.
      (line ? (over(tucks(joints.base.along) - 0.4, 0.04) / 0.015) ** 2 : 0) +
      // Some of its reach is kept for a bend and for the next grip.
      15 * (over(use - 0.8, 0.05) / 0.1) ** 2 +
      (over(past + 10, 1) / 1.5) ** 2 +
      (over(Math.abs(lean + 0.45) - 0.45, 0.05) / 0.08) ** 2 +
      // It hardly ever points to the bridge.
      (over(lean - 0.2, 0.05) / 0.04) ** 2
    )
  }
}
function restingPlace(
  o: Playing,
  z: number,
  palm: T.Matrix4,
  last: number,
  ip: number,
  // The hand its position starts from, whose thumb it keeps.
  planted?: Pick<Hand, 'anchor' | 'at'>,
  held = false,
  // Standing up it is the anchor of the palm. Then it lies down.
  lies = false,
  line = false,
) {
  const from = planted?.anchor.turn ?? middle,
    firm = planted ? (held ? 60 : 6) : 1,
    stay = planted ? 180 : 3
  const asks = thumbAt(o, palm, ip, line)
  const places: { cost: number; along: number; around: number }[] = []
  for (let k = -8; k <= 3; k++)
    for (let n = planted ? -4 : -2; n <= 5; n++) {
      // Behind the first fret at least, where the neck begins.
      const along = Math.min(z + 11 * k, last)
      if (k < 0 && along < 13) continue
      const around = from + 0.2 * n
      let cost = asks(along, around, lies)
      if (lies) {
        const kept = planted?.at ?? { z, turn: from }
        // Once it has to go far around the neck, how far no longer matters.
        const about = ((around - kept.turn) / 0.3) ** 2
        cost +=
          stay * ((along - kept.z) / 22) ** 2 + (stay * about) / (1 + about / 4)
      } else cost += firm * (k / 2) ** 2 + firm * (n / 1.5) ** 2
      places.push({ cost, along, around })
    }
  // Where nothing is quite comfortable, the least awkward place still wins. The
  // places around it say how far to either side of it is better still.
  const best = places.reduce((a, b) => (b.cost < a.cost ? b : a))
  let sum = 0,
    at = 0,
    turn = 0
  for (const { cost, along, around } of places) {
    if (
      Math.abs(along - best.along) > 12 ||
      Math.abs(around - best.around) > 0.21
    )
      continue
    const w = Math.exp(best.cost - cost)
    sum += w
    at += w * along
    turn += w * around
  }
  return { z: at / sum, turn: turn / sum }
}
// The thumb leaves the neck sooner than it folds up or swings out of its range.
const reachable = 0.95
// Over the body it then rests beside the board, where an open hand carries it.
function atEase(joints: Joints<Saddle>, range: number): Joints<Saddle> {
  const { along } = joints.base
  const home = frame(0).along
  const swing = home.angleTo(along)
  const axis = home.clone().cross(along)
  if (axis.lengthSq() > 1e-8)
    along
      .copy(home)
      .applyAxisAngle(axis.normalize(), swing - over(swing - range, 0.08))
  joints.bend[0] -= over(joints.bend[0] - range + 0.07, 0.08)
  return joints
}
const thumbWidth = [
  [0.4, 17],
  [0.7, 15],
  [1, 12],
  [1.4, 11.5],
  [1.8, 11.5],
  [2.2, 11],
  [2.6, 11],
  [3, 10.5],
]
// The thumb swung away from the index, as far as it goes with ease.
let swung: { open: Vec[]; ball: Vec[] } | undefined
function openThumb() {
  if (swung) return swung
  const { along: home } = frame(0)
  const along = home
    .clone()
    .add(vv(-0.32, -0.12, 0.06))
    .normalize()
  const { points, bones } = pose(0, {
    base: { along, twist: 0 },
    bend: [0, 0.12],
  })
  return (swung = {
    open: points,
    ball: thumbBall().map((v) => v.clone().applyMatrix4(bones[0])),
  })
}
// Beside the board there is nothing to press on. The thumb hangs beside the
// index, as near its rest as the neck and the body allow. It stays below the
// back of the hand and never goes over the strings.
function hangClear(
  palm: T.Matrix4,
  joints: Joints<Saddle>,
  clear: (x: number, y: number, z: number) => number,
) {
  const { along } = joints.base
  const { along: home } = frame(0)
  const u = unit(home.clone().cross(vv(0, 0, 1))),
    v = home.clone().cross(u)
  const first = joints.bend[0]
  const at = new T.Vector3()
  const measure = ([a, b, c]: number[]) => {
    along.copy(home).addScaledVector(u, a).addScaledVector(v, b).normalize()
    joints.bend[0] = first + c
    const { path, bones } = place(0, palm, joints)
    const out = [
      a / 0.6,
      b / 0.6,
      c / 0.5,
      over(home.angleTo(along) - 0.6, 0.06) / 0.07,
      over(along.z - home.z - 0.12, 0.05) / 0.07,
      over(saddleUse(along) - 0.9, 0.03) / 0.03,
      // Swung further over the palm, the mound at its base would fold onto it.
      over(along.y + 0.31, 0.02) / 0.02,
      over(first + c - 0.9, 0.06) / 0.08,
      over(-0.1 - first - c, 0.03) / 0.04,
    ]
    // The mound at its base is thicker than the thumb.
    for (const [t, wide] of thumbWidth) {
      const k = Math.min(2, Math.floor(t))
      at.copy(path[k]).lerp(path[k + 1], t - k)
      // The free end sweeps a wider arc than its base as the wrist
      // turns above the body. Keep it clear of the heel throughout.
      const room = wide + 6 * smooth((t - 1) / 1.6)
      out.push(over(room - clear(at.x, at.y, at.z), 1) / 1.2)
    }
    for (const v of thumbBall()) {
      at.copy(v).applyMatrix4(bones[0])
      out.push(over(1.5 - clear(at.x, at.y, at.z), 1) / 1.2)
    }
    return out
  }
  const cost = (p: number[]) => measure(p).reduce((sum, r) => sum + r * r, 0)
  let best = [0, 0, 0]
  for (const a of [-0.5, -0.25, 0, 0.25, 0.5])
    for (const b of [-0.5, -0.25, 0, 0.25, 0.5])
      if (cost([a, b, 0]) < cost(best)) best = [a, b, 0]
  for (let pass = 0; pass < 8; pass++) {
    const r0 = measure(best)
    const J = best.map((_, n) => {
      const q = best.slice()
      q[n] += 1e-3
      return measure(q).map((r, k) => (r - r0[k]) / 1e-3)
    })
    const A = J.map((x) => J.map((y) => x.reduce((s, v, k) => s + v * y[k], 0)))
    A.forEach((row, n) => (row[n] += 0.05 + 0.02 * row[n]))
    const step = descend(
      A,
      J.map((x) => -x.reduce((s, v, k) => s + v * r0[k], 0)),
    )
    const next = [1, 0.4, 0.1]
      .map((t) => best.map((x, n) => x + t * step[n]))
      .reduce((a, b) => (cost(b) < cost(a) ? b : a))
    if (cost(next) < cost(best)) best = next
  }
  measure(best)
  return joints
}
const reachFor = (i: number, palm: T.Matrix4, g: Press) =>
  touch(i, palm, g.at, {
    ratio: coupling,
    flat: g.flat,
    tilt: tiltOf(g),
  }) as Joints<Knuckle>
// How far each part of the palm is inside the room it needs.
const lacking = (clear: ReturnType<typeof outside>, palm: T.Matrix4) =>
  palmFlesh().map(({ at, wide }) => {
    const { x, y, z } = at.clone().applyMatrix4(palm)
    return wide - clear(x, y, z)
  })
// Where a hand settles, for one grip or for several in the same position.
type Hand = {
  pivot?: boolean
  // How far the thumb is over the edge of the neck, from 0 behind it to 1.
  hooks: number
  center: Vec
  turn: T.Quaternion
  thumb: Joints<Saddle>
  // Where the thumb presses behind the neck, along it and around it, and how
  // its last joint bends.
  at: {
    z: number
    turn: number
    ip: number
    rise: number
    raised: boolean
    swing: number
  }
  // The place the palm and its neighbours in the same position go by.
  anchor: { z: number; turn: number }
  // Where its middle finger falls along the neck when it is open.
  middle: number
  // How close each part of the palm comes to the guitar.
  lacks: number[]
  // How far short it falls of what each grip needs, how easy each one is, and
  // what the palm, wrist and forearm themselves put up with.
  asked: Asked[]
  strain: number
  // It plays a line of single notes.
  line: boolean
}
// That hand on one chord, at rest.
type Grasp = {
  hand: Hand
  cradle: number
  // How each finger waits when it has nothing to press.
  waits: Waiting[]
  // How much room there is to wait low over the strings.
  space: number
}
type Shape = Pick<Hold, 'motions' | 'fingers' | 'open' | 'along' | 'kept'>
// The same grip and where it comes in its position.
type Turn = Shape & Pick<Hold, 'among' | 'turn'>
const hands = new WeakMap<Spec, Map<string, Hand>>()
const grasps = new WeakMap<Hand, Map<string, Grasp>>()
// A turn along the neck, then a shift and a turn, under the neck and over the
// body. Of a hundred tried on every kind of grip, these reach the best hands.
const starts = [
  [
    [0.3, 20, 10, 0, 0, 0, 0.35],
    [-0.3, 20, 10, 0, 0, 0, 0.35],
    [-0.8, 20, 10, -20, 0, 0, 0.35],
    [0.8, 20, 10, -20, 0, 0, 0],
    [-0.3, 20, 10, -20, 0, 0, -0.35],
    [0, 20, 10, 20, 0, 0, 0.35],
  ],
  [
    [0.3, -10, 12, 0, 0, 0, -0.35],
    [0.8, -10, 12, 0, 0, 0, -0.35],
    [0.8, -10, 12, 0, 0, 0, 0],
    [0, 20, 10, 20, 0, 0, -0.35],
  ],
]
// Working out a hand takes longer than a frame. For the grips still to come it is
// done one hand at a time, a frame each, well before they are needed.
const later = Symbol()
let turns = Infinity
function ahead(work: () => void) {
  turns = 1
  try {
    work()
    return turns > 0
  } catch (e) {
    if (e !== later) throw e
    return false
  } finally {
    turns = Infinity
  }
}
// Work out a grip once and remember it. Strings at rest and a still body give
// the same answer whenever the grip comes back, in either direction.
function remembered<A>(
  all: WeakMap<Spec, Map<string, A>>,
  spec: Spec,
  key: string,
  make: () => A,
) {
  let known = all.get(spec)
  if (!known) all.set(spec, (known = new Map()))
  const old = known.get(key)
  if (old) return old
  if (!turns--) throw later
  const made = make()
  if (known.size > 4000) known.delete(known.keys().next().value!)
  known.set(key, made)
  return made
}
const fretted = (o: Playing, { motions }: Shape) =>
  motions
    .filter((m) => m.fret > (o.capo ?? 0))
    .map(({ s, fret }) => ({ s, fret, bend: 0 }))
// What the fingers hold, with the notes before that some of them have not left yet.
const notesOf = ({ motions, fingers, kept = [] }: Shape) => [
  ...motions.map(({ s, fret }) => ({ s, fret, finger: Number(fingers[s]) })),
  ...kept.map(({ string, fret, finger }) => ({
    s: string,
    fret,
    finger: Number(finger),
  })),
]
// The strings it leaves ringing count too, since the fingers arch over those.
const heard = (o: Playing, grip: Shape) =>
  [...fretted(o, grip).map((m) => m.s), ...(grip.open ?? [])].sort()
const nameOf = (o: Playing, grip: Shape) =>
  JSON.stringify([
    heard(o, grip),
    fretted(o, grip).map((m) => [m.s, m.fret, grip.fingers[m.s]]),
    grip.kept?.map((n) => [n.string, n.fret, n.finger]),
  ])
// A hand settles for the body, the arm and the gravity its grip begins with. While it
// holds on they may change, and then the arm follows them.
const begun = (o: Playing, { by }: Rested): Playing =>
  by
    ? {
        ...o,
        rig: { ...o.rig, body: by.body, fret: { ...o.rig?.fret, arm: by.arm } },
        physics: { ...o.physics, gravity: by.gravity },
      }
    : o
const placeOf = ({ capo, rig, physics }: Playing, round: number) =>
  JSON.stringify([
    round,
    capo ?? 0,
    rig?.body,
    rig?.fret?.arm,
    physics?.gravity,
  ])
const atRest = (o: Playing, grip: Shape): Playing => ({
  spec: o.spec,
  capo: o.capo,
  motions: fretted(o, grip),
  fingers: grip.fingers,
  rig: { body: o.rig?.body },
  physics: o.physics,
})
// The planner says where the hand lies in a line of single notes, and only there.
const inLine = ({ along }: Shape) => along !== undefined
// `middle` is where the hand is along the neck. Without it the grip alone decides.
function needOf(o: Playing, grip: Shape, round: number, middle?: number): Need {
  const { spec, capo } = o
  const still = atRest(o, grip)
  const contact = grips(still, stringsAt(still))
  for (const note of grip.kept ?? [])
    contact.set(digits[Number(note.finger)], stayingOn(o, note))
  const press = presses(still, contact)
  // Reaching up the neck on the bass side rolls the lower fret's pad
  // toward the thinner strings. In the other direction it rolls away.
  // Only independent pads can arch like this. A barre must stay flat.
  const pair = [...press.values()].sort((a, b) => a.at.x - b.at.x)
  const arch =
    pair.length === 2 && !pair.some((p) => p.flat) && grip.open?.length
      ? smooth((pair[0].at.z - pair[1].at.z - 70) / 25)
      : 0
  for (const g of press.values()) {
    g.ringing = heard(o, grip).flatMap((s) => {
      const { nut, saddle } = spec.paths[6 - s]
      const [x, y] = mix(nut, saddle, g.at.z / saddle[2])
      return x > g.at.x + 4 ? [{ x, y }] : []
    })
    if (arch && g.ringing.length) {
      g.arch = arch
      // The outer fingers can stand together over two nearby strings.
      // Across a wider gap the wrist must roll to let the pinky reach.
      g.narrow =
        press.has(1) && press.has(4) && pair[1].at.x - pair[0].at.x < 18
    }
  }
  const space = round
    ? 0
    : 1 - closeToBody(spec, still.motions!, grip.fingers, capo ?? 0)
  return {
    press,
    space,
    hover: space
      ? ready(o, press, inLine(grip) ? middle : undefined)
      : new Map<number, Vec>(),
  }
}
// How a hand is found: anywhere, close to the one its position starts from, or
// from one that some fingers still hold, or between two others. Its wrist then goes
// only a little way from there: this many millimetres cost as much as a joint at its
// comfort limit.
const leash = { braced: 1.4, held: 3, between: 10 }
type Way = 'free' | 'near' | keyof typeof leash | number
// In a line of single notes the hand is carried from string to string and hardly turns. A
// trained player's went 8 mm across and 4 mm down for each thinner string. Its knuckles
// rose toward the little finger by some 6 degrees, and 3 more or less whichever finger
// played. They lay along the strings to within 5 degrees, and that is why the fingers stood
// square to them. How far ours gives way from there, in millimetres and radians, one after
// another.
const level = [
  [8, 0.05],
  [10, 0.08],
  [12, 0.12],
  [16, 0.2],
  [24, 0.3],
]
function carried(hand: Hand, string: number): Hand {
  const [index, little] = [1, 4].map((i) =>
    anatomy().rest[i][0].clone().applyQuaternion(hand.turn),
  )
  const middle = index.clone().add(little).multiplyScalar(0.5)
  const row = little.sub(index).normalize()
  const wish = vv(0, 0.11, 1).normalize()
  const turn = new T.Quaternion().setFromUnitVectors(row, wish)
  const center = hand.center
    .clone()
    .add(middle)
    .sub(middle.clone().applyQuaternion(turn))
    .add(vv(8 * (3.5 - string), -3.8 * (3.5 - string), 0))
  return { ...hand, center, turn: turn.multiply(hand.turn) }
}
// Where the hand stays along the neck in a line of single notes, as the place of its open
// middle finger and of its knuckles.
type Line = { z: number; knuckles: number }
// One palm and one thumb for every grip in the list. Beside another hand in the
// same position it moves no further from that than its own grips need.
function settleHand(
  o: Playing,
  needs: Need[],
  still: Playing,
  round: number,
  planted?: Hand,
  way: Way = planted ? 'near' : 'free',
  hooks = 0,
  line?: Line,
): Hand {
  const { rig } = o
  const near = way === 'free' ? undefined : planted
  const tied =
    way === 'held' || way === 'braced' || way === 'between' ? leash[way] : 0
  const z =
    line?.z ??
    needs.reduce((sum, { press }) => sum + handZ(o, press), 0) / needs.length
  // The thumb is planted. In one position it keeps its place on the neck.
  const thumb = thumbRest(o, needs, z, round, planted, hooks)
  // Some grips turn the knuckles along the neck and others across it, with no
  // easy way between. Start from several sides and keep the best hand.
  const settle = (yaw: number, first: number[] = []) => {
    const start = near
      ? {
          center: near.center.clone(),
          basis: new T.Matrix4().makeRotationFromQuaternion(near.turn),
        }
      : stance(round, z, hooks)
    start.basis.premultiply(new T.Matrix4().makeRotationY(yaw))
    return frettingPalm(
      o,
      needs,
      thumb,
      start,
      (wrist) => {
        const { direction, report } = armPose(
          false,
          wrist,
          rig?.body,
          rig?.fret?.arm,
          0,
          still,
        )
        const upper = V(report.shoulder).sub(V(report.elbow))
        if (thumb.swing) {
          const axis = wrist.clone().sub(V(report.shoulder)).normalize()
          upper.applyAxisAngle(axis, thumb.swing)
          direction.applyAxisAngle(axis, thumb.swing)
        }
        upper.addScaledVector(direction, -upper.dot(direction)).normalize()
        return { direction, upper }
      },
      first,
      near &&
        (tied
          ? [40, 1, tied]
          : typeof way === 'number'
            ? level[way]
            : [12, 0.12]),
      line?.knuckles,
    )
  }
  // A palm, wrist or forearm well past what it puts up with comes before the comfort of
  // the fingers. In a cramped grip they crowd before the palm goes into the wood.
  const whole = ({ cost, strain }: ReturnType<typeof settle>) =>
    cost + 40 * over(strain - 14, 2)
  let found = near && settle(0)
  // One grip that is out of reach from there may take the hand elsewhere.
  if (!found || (!tied && needs.length === 1 && !comfortable(found)))
    found = starts[round > 0.5 ? 1 : 0]
      .map(([yaw, ...first]) => settle(yaw, first))
      .concat(found ?? [])
      .reduce((a, b) => (whole(b) < 0.95 * whole(a) - 1 ? b : a))
  // A barre over the body can also come in flatter, from further out.
  if (!near && round && needs.some(({ press }) => press.get(1)?.flat)) {
    const flat = settle(0, [20, -12, 2, 0.1, 0.1, 0.3])
    if (whole(flat) < 0.93 * whole(found)) found = flat
  }
  const { center, basis, asked, strain } = found
  let palm = transform(V(), center, basis.clone())
  // Pressed to the wood its last joint gives way and bends back, further for a
  // chord or a barre than for one finger. Around the edge it hooks a little.
  const effort = Math.max(
    ...needs.map(({ press }) =>
      [...press.values()].reduce(
        (sum, g) => sum + g.amount + 2 * firmness(g),
        0,
      ),
    ),
  )
  const ip = hooks
    ? hook(hooks, thumb.at.z).ip
    : round
      ? 0.12
      : -0.08 - 0.13 * smooth((effort - 1) / 2)
  const along = thumb.at.z
  const rests = (lies: boolean) =>
    hooks
      ? { z: along, turn: thumb.turn }
      : restingPlace(
          o,
          along,
          palm,
          thumb.last,
          ip,
          planted,
          !!tied,
          lies,
          !!line,
        )
  const anchor = rests(false)
  if (round) thumb.at.z = anchor.z
  else if (!hooks) {
    // Where the thumb falls just short of the wood, the palm goes to meet it.
    const spot = behindNeck(o, anchor.z, 0, anchor.turn)
    const level = new T.Quaternion().setFromUnitVectors(spot.facing, up)
    const facing = new T.Matrix4().makeRotationFromQuaternion(level)
    // A finger lying across the board leaves no slack for that.
    const pressing = needs.flatMap(({ press }) => [...press.values()])
    let room =
      tied || typeof way === 'number'
        ? 2
        : 10.5 - 10.1 * Math.max(...pressing.map(firmness), 0)
    // Nor do the knuckles and the flesh under them, close to the neck, or a finger
    // that is folded so far that its tip meets the root of its neighbour.
    const clear = outside(o)
    const folded = needs.flatMap(({ press }) =>
      [...press].flatMap(([i, g]) => (i && !g.flat ? [{ i, at: g.at }] : [])),
    )
    const tight = (shift: Vec) => {
      const there = transform(V(), center.clone().add(shift), basis.clone())
      const close = folded.map(
        ({ i, at }) =>
          curled(i) -
          at.distanceTo(anatomy().rest[i][0].clone().applyMatrix4(there)),
      )
      return -Math.max(0, ...lacking(clear, there), ...close)
    }
    const least = tight(V()) - 0.5
    for (let pass = 0; pass < 3; pass++) {
      const { bones, path } = place(0, palm, holdThumb(palm, spot, ip))
      const skin = underside(0, facing.clone().multiply(bones[2]))
      const gap = spot.at
        .clone()
        .sub(path[3])
        .sub(skin.applyQuaternion(level.clone().invert()))
      const far = gap.length() + 1e-6
      let move = far - over(far - room, 0.5)
      for (let n = 0; n < 12; n++)
        if (tight(gap.clone().multiplyScalar(move / far)) < least) move *= 0.75
      room -= move
      center.addScaledVector(gap, move / far)
      palm = transform(V(), center, basis.clone())
    }
  }
  // It lies where the palm has come to.
  const at = rests(true)
  const rise = thumb.rise
  const held = round
    ? holdThumb(palm, thumb, ip, 0, round)
    : layThumb(
        palm,
        behindNeck(o, at.z, 0, at.turn, rise),
        ip,
        0,
        thumb.raised ? low : Number(hooks > 0),
      )
  return {
    hooks,
    center,
    turn: new T.Quaternion().setFromRotationMatrix(basis),
    thumb: round ? hangClear(palm, held, outside(o, 60)) : held,
    at: { ...at, ip, rise, raised: thumb.raised, swing: thumb.swing },
    anchor,
    // One that settled beside another has only gone as far as its palm did.
    middle: tied && !line ? planted!.middle + center.z - planted!.center.z : z,
    lacks: lacking(outside(o), palm),
    asked,
    strain,
    line: !!line,
  }
}
// From the knuckle to the tip of a finger folded as far as it goes in playing.
const curls = new Map<number, number>()
function curled(i: number) {
  const known = curls.get(i)
  if (known) return known
  const { points } = pose(i, {
    base: { flex: 0, side: 0 },
    bend: [1.75, 1.75 * coupling],
  })
  const made = points[0].distanceTo(points[3])
  curls.set(i, made)
  return made
}
// Every note of the first is in the second, under the same finger.
export const partOf = (a: Shape, b: Shape) => {
  const all = notesOf(b)
  return notesOf(a).every((m) =>
    all.some((n) => n.s === m.s && n.fret === m.fret && n.finger === m.finger),
  )
}
// Which of the grips the hand has to be right for. One that is only part of
// another leaves the hand where that other one has it.
const fullest = (all: Shape[]) =>
  all.filter(
    (a, i) =>
      !all.some((b, j) => i !== j && partOf(a, b) && (j < i || !partOf(b, a))),
  )
// So do a grip that is all of the next one, and a chord of which some fingers lift.
const anchored = (a: Shape, b: Shape) =>
  partOf(a, b) || partOf(b, a) || staying(a, b)
const packed = ({ motions, fingers }: Shape) =>
  motions.some(({ s, fret }) => {
    const there = motions.filter(
      (m) => m.fret === fret && m.s >= s && m.s < s + 3,
    )
    return new Set(there.map((m) => fingers[m.s])).size > 2
  })
// Some grips by name, and the one hand that holds them.
type Settled = { name: string; list: Shape[]; hand: Hand }
// Where a finger plays next, and how soon.
type Soon = Map<number, { at: Vec; near: number }>
type Position = {
  supports: Map<string, Set<string>>
  hands: Map<string, Hand>
  groups: Map<string, Settled>
  soon: Map<string, Soon>
}
const positions = new WeakMap<Shape[], Position>()
const inPosition = (among: Shape[]): Position => {
  const known = positions.get(among) ?? {
    supports: new Map(),
    hands: new Map(),
    groups: new Map(),
    soon: new Map(),
  }
  positions.set(among, known)
  return known
}
// How far a grip beside a change lies toward the other hand.
const step = 1 / 3
const between = (a: Hand, b: Hand, share: number): Hand => ({
  ...a,
  center: a.center.clone().lerp(b.center, share),
  turn: a.turn.clone().slerp(b.turn, share),
  middle: lerp(a.middle, b.middle, share),
})
const wristOf = ({ center, turn }: Hand) =>
  anatomy().wrist.clone().applyQuaternion(turn).add(center)
// A quiet hand. Grips that lie in one position share one palm and one thumb, and
// only the fingers move between them. Where no hand can hold them all in comfort
// it moves once, where the grips lie furthest apart.
function palmFor(o: Playing, hold: Turn, round: number): Hand {
  const { among } = hold
  if (!among || among.length < 2 || round) return fitPalm(o, hold, round)
  const { supports } = inPosition(among)
  const key = placeOf(o, round)
  let held = supports.get(key)
  if (!held) {
    held = new Set<string>()
    // A compressed pad still has to reach the wire without locking the
    // little finger. Keep at least 15 degrees of curl in reserve, and
    // more when the palm is folded far toward the forearm.
    for (const [turn, shape] of among.entries()) {
      if (turn === among.length - 1 && homes.has(among)) break
      if (!shape.open?.length || shape.motions.length !== 2) continue
      const { press } = needOf(o, shape, round)
      const last = press.get(4)
      if (!last?.arch || !press.get(1)?.arch) continue
      // Carry the index angle through the following change, even
      // when the little finger can reach without straining the wrist.
      if (last.narrow) {
        held.add(indexNote(shape))
        continue
      }
      const hand = fitPalm(o, { ...shape, among, turn }, round)
      // The wrist has more range toward the palm than across it. Stay
      // with the original placement when that bend is still comfortable.
      if (hand.hooks || bent(o, hand) <= 0.85) continue
      const wrist = wristOf(hand)
      const forearm = wrist.clone().sub(elbowOf(o, hand).elbow)
      const across = knuckle().applyQuaternion(hand.turn).add(hand.center)
      const folded = forearm.angleTo(across.sub(wrist)) > 45 * degree
      const palm = transform(
        V(),
        hand.center,
        new T.Matrix4().makeRotationFromQuaternion(hand.turn),
      )
      if (reachFor(4, palm, last).bend[0] < (folded ? 25 : 15) * degree)
        held.add(indexNote(shape))
    }
    supports.set(key, held)
  }
  return fitPalm(o, hold, round, held.size ? held : undefined)
}
function indexNote(shape: Shape) {
  const note = shape.motions.find((m) => Number(shape.fingers[m.s]) === 1)
  return note ? note.s + '/' + note.fret : ''
}
function fitPalm(
  o: Playing,
  hold: Turn,
  round: number,
  supports?: Set<string>,
): Hand {
  const { among = [hold as Shape], turn = 0 } = hold
  const place =
    placeOf(o, round) + (supports ? ' arch ' + [...supports].join() + ':' : '')
  const known = inPosition(among)
  const old = known.hands.get(place + turn)
  if (old) return old
  // A piece that comes home ends in the hand it began with, and the grips before it know.
  const home = homes.get(among)
  const last = home ? among.length - 1 : among.length
  if (home && turn === last) return palmFor(o, { ...hold, ...home }, round)
  const grips = among.slice(0, last)
  // Only an entire position played by the index alone is free to roll
  // up this way. Preserve prepared chords, glides and kept notes.
  const singleIndex =
    !round &&
    !supports &&
    grips.length > 1 &&
    grips.every(
      ({ motions, fingers, kept, along }) =>
        motions.length === 1 &&
        Number(fingers[motions[0].s]) === 1 &&
        !kept?.length &&
        along === undefined &&
        !motions[0].bend,
    )
  // Where strings are bent the neck lies deep in the hand all along. The thumb lies beside
  // the edge then, and comes over it with the grips that bend.
  const pulls = (s: Shape) => among.some((b) => bends.has(b) && partOf(b, s))
  // Past the heel the thumb cannot wrap the neck. Choose one support
  // for the position so it doesn't disappear halfway through a bend.
  const wraps = () => {
    let pulls = false
    for (const grip of among) {
      if (!bends.has(grip)) continue
      pulls = true
      for (const { fret } of grip.motions) {
        const pad = o.spec.scale * (1 - 2 ** (-fret / 12)) - 5
        if (pad > bouts[o.spec.id].heel) return false
      }
    }
    return pulls
  }
  let hooks = singleIndex || (!round && wraps()),
    where = place + hooks
  const alongs = round ? [] : grips.map((s) => s.along)
  const all = alongs.length > 0 && alongs.every((z) => z !== undefined)
  const line = (): Line | undefined => {
    if (!all) return
    const z = (Math.min(...alongs) + Math.max(...alongs)) / 2
    const start = neutral(o, grips, round, where, hooks ? low : 0)
    const { center, turn } = start.hand
    const knuckles = knuckle().applyQuaternion(turn).add(center).z
    return { z, knuckles: knuckles + z - start.z }
  }
  let stays = line()
  const settled = (
    shapes: Shape[],
    near?: { hand: Hand; name: string },
    way?: Way,
  ): Settled => {
    const named = shapes.map((s) => [nameOf(o, s), s] as const)
    named.sort(([a], [b]) => (a < b ? -1 : 1))
    const list = named.map(([, s]) => s)
    const most = !hooks ? 0 : list.some(pulls) ? 1 : low
    const name = [
      where + most + (singleIndex ? ' single index' : ''),
      stays?.z,
      ...named.map(([n]) => n),
      near?.name,
      way,
    ].join()
    const make = (far = most): Hand => {
      const needs = list.map((s) => needOf(o, s, round))
      if (singleIndex)
        for (const { press } of needs) {
          const first = press.get(1)
          if (first && !first.flat && press.size === 1) first.singleIndex = true
        }
      if (supports && near && !far && list.length === 1) {
        const shape = list[0]
        const index = shape.motions.find(
          (m) => Number(shape.fingers[m.s]) === 1,
        )
        // Only independent fingertips inherit the angle of a held reach.
        // Once a third contact lands the whole chord sets the angle.
        if (
          shape.motions.length <= 2 &&
          index &&
          index.s > 1 &&
          supports.has(indexNote(shape))
        ) {
          // The palm starts rolling before the preceding note ends. Carry
          // clearance through the destination grip too, or the held index
          // can damp an open neighbour during the last part of its sustain.
          const beside = index.s - 1
          if (!heard(o, shape).includes(beside))
            needs[0] = needOf(
              o,
              { ...shape, open: [...(shape.open ?? []), beside] },
              round,
            )
          const { press } = needs[0]
          const first = press.get(1)
          const last = press.get(4)
          if (first?.arch && last?.arch) last.reserve = last.arch
          else if (first && !first.flat && first.ringing?.length)
            first.upright = true
        }
      }
      const hand = settleHand(
        o,
        needs,
        atRest(o, list[0]),
        round,
        near?.hand,
        way,
        far,
        stays,
      )
      // One grip on its own that is hard with the thumb all the way over has it lower.
      const lower = list.length === 1 && far > 0.5 && !comfortable(hand)
      return lower ? make(far - low) : hand
    }
    return { name, list, hand: remembered(hands, o.spec, name, () => make()) }
  }
  if (hooks) {
    const start = neutral(o, grips, round, where, low)
    hooks = fullest(grips).every((s) =>
      comfortable(settled([s], start).hand, 12),
    )
    where = place + hooks
    stays = line()
  }
  if (stays) {
    const start = neutral(o, grips, round, where, hooks ? low : 0)
    const shape = fullest(grips).find((s) => partOf(among[turn], s))!
    const string = shape.motions[0].s
    // That player's knuckles lay a little further toward the body too. By the nut there is
    // no room for that.
    stays.knuckles += 4 * smooth((stays.z - 30) / 170)
    const near = { hand: carried(start.hand, string), name: 'on ' + string }
    const easy = (hand: Hand) => comfortable(hand, 20, 60)
    let best = settled([shape], near, 0).hand
    // To stay level it puts up with more than a chord does. In a stretch that no hand
    // holds with ease it is the one that comes closest.
    const hard = ({ asked: [{ broken }], strain }: Hand) => broken + 4 * strain
    for (let n = 1; n < level.length && !easy(best); n++) {
      const { hand } = settled([shape], near, n)
      if (easy(hand) || hard(hand) < hard(best)) best = hand
    }
    known.hands.set(place + turn, best)
    return best
  }
  let hand: Hand
  if (among.length === 1 && !stays) hand = settled(grips).hand
  else {
    const start = neutral(o, grips, round, where, hooks ? low : 0)
    // Hard grips must not get much harder in a shared hand than in their own, and
    // no finger may push into another that it stays clear of there.
    const own = (shape: Shape) => {
      const near = settled([shape], start)
      const free = settled([shape], start, 'free')
      return easier(near.hand, free.hand) === near.hand ? near : free
    }
    const roomy = ({ hand, list }: Settled, shape: Shape) => {
      const { crowd } = hand.asked[list.indexOf(shape)]
      const { crowd: least } = settled([shape], start).hand.asked[0]
      // It counts squares. This much of its root is a quarter of a millimetre.
      return crowd < 8 || Math.sqrt(crowd) < Math.sqrt(least) + 0.35
    }
    const holds = (one: Settled, shape: Shape) => {
      const { broken, ease } = one.hand.asked[one.list.indexOf(shape)]
      return broken < 8 && ease < 36 && roomy(one, shape)
    }
    const fits = (all: Settled) =>
      all.hand.strain < 6 && all.list.every((shape) => holds(all, shape))
    const whole = settled(fullest(grips), start)
    // It stays for as many grips in turn as it can hold, and as long as fingers
    // that stay down keep it there.
    const group = (
      turn: number,
    ): { from: number; to: number; one: Settled } => {
      if (home && turn === last) {
        const { hand } =
          home.among === among
            ? group(home.turn!).one
            : { hand: palmFor(o, { ...among[last], ...home }, round) }
        const name = [where, ...hand.center, ...hand.turn].join()
        return {
          from: last,
          to: last + 1,
          one: { name, list: [among[last]], hand },
        }
      }
      if (fits(whole)) return { from: 0, to: last, one: whole }
      for (let from = 0, to = 1; ; from = to++) {
        let all = settled([among[from]], start)
        let easy = fits(all)
        for (; to < last; to++) {
          const more = settled(fullest(among.slice(from, to + 1)), start)
          const good = fits(more)
          if (!good && !anchored(among[to - 1], among[to])) break
          easy = good
          all = more
        }
        if (turn >= to) continue
        if (easy) return { from, to, one: all }
        // One that lifts out of a chord stays with the chord it comes from.
        const chord = all.list.find((s) => partOf(among[turn], s))!
        if (all.list.length === 1) return { from, to, one: own(chord) }
        if (holds(all, chord)) return { from, to, one: all }
        // Three fingertips side by side in one fret hardly fit, and only one hand fits them best.
        const held = settled([chord], all, 'held')
        const one = !packed(chord) && roomy(held, chord) ? held : own(chord)
        // A stretch takes the hand it needs, and the chords beside it are put down
        // with that hand already, unless that makes them harder than the stretch.
        const far = all.list.find(
          (s) => settled([s], all, 'held').hand.asked[0].broken > 40,
        )
        if (!far) return { from, to, one }
        const set = own(far)
        if (chord === far) return { from, to, one: set }
        const beside = settled([chord], set, 'held')
        const easier = (candidate: Settled) =>
          candidate.hand.asked[0].broken < set.hand.asked[0].broken &&
          candidate.hand.strain < 6 &&
          roomy(candidate, chord)
        const usual = easier(beside) ? beside : one
        // With two fingers or a barre planted, let the free finger reach
        // from the braced wrist. A wide stretch may need the normal grip.
        const distance = (grip: Settled) =>
          wristOf(set.hand).distanceTo(wristOf(grip.hand))
        if (staying(chord, far) && distance(usual) > 5) {
          const braced = settled([chord], set, 'braced')
          if (easier(braced) && distance(braced) < distance(usual))
            return { from, to, one: braced }
        }
        return { from, to, one: usual }
      }
    }
    // The same grips in a hand that lies nearer to the ones beside it, as far as they allow.
    // One that is hard already gets no harder, and the fingers that wait do not stand off
    // further from the ones that press, nor hang over the edge or point up.
    const nearer = (
      own: Settled,
      share: number,
      beside: Settled[],
      from: number,
      to: number,
    ) => {
      const { hand, list } = own
      const [a, b] = [beside[0].hand, beside.at(-1)!.hand]
      const way = (h: Hand) =>
        wristOf(h).distanceToSquared(wristOf(a)) +
        wristOf(h).distanceToSquared(wristOf(b))
      const good = (tried: Settled, shared = 0) =>
        way(tried.hand) < way(hand) &&
        tried.hand.hooks >= hand.hooks &&
        tried.hand.strain < Math.max(6, hand.strain) &&
        bent(o, tried.hand) < Math.max(0.93, bent(o, hand)) &&
        tried.hand.asked.every(({ broken, ease }, i) => {
          const was = hand.asked[list.indexOf(tried.list[i])]
          return (
            broken < Math.max(8, was.broken, shared) &&
            ease < Math.max(36, was.ease)
          )
        }) &&
        tried.list.every((shape) => roomy(tried, shape)) &&
        among.slice(from, to).every((shape, n) => {
          const hold = { ...shape, among, turn: from + n }
          const was = standOff(o, hand, hold, round)
          return standOff(o, tried.hand, hold, round).every(
            ({ off, past, up }, i) =>
              off < Math.max(31, was[i].off) &&
              past < Math.max(3.5, was[i].past) &&
              up < Math.max(-0.05, was[i].up + 0.03),
          )
        })
      // A barre and a chord spanning the bass and treble strings can
      // pivot on the same thumb. Roll under the neck towards the barre,
      // keeping the new grip within the strain of the one it shares.
      if (!round && !hooks && list.length === 1 && !packed(list[0])) {
        const strings = fretted(o, list[0]).map((m) => m.s)
        const wide =
          strings.length >= 3 &&
          Math.max(...strings) - Math.min(...strings) >= 4
        const parent = beside.reduce((a, b) =>
          wristOf(a.hand).x > wristOf(b.hand).x ? a : b,
        )
        const across = wristOf(parent.hand).x - wristOf(hand).x
        const barre = parent.list.some((s) => {
          const fingers = notesOf(s).map((m) => m.finger)
          return new Set(fingers).size < fingers.length
        })
        if (wide && barre && across > 18) {
          const target = between(hand, parent.hand, 0.715)
          target.center.y -= across * 0.13
          target.center.z -= across * 0.1
          const name = own.name + '|pivot|' + parent.name
          const tried = settled(list, { hand: target, name }, 'held')
          const shared = Math.max(...parent.hand.asked.map((a) => a.broken))
          if (good(tried, Math.min(shared, 18)))
            return { ...tried, hand: { ...tried.hand, pivot: true } }
        }
      }
      for (const [part, tie] of [
        [share, 'held'],
        [share / 2, 'held'],
        [share, 'between'],
      ] as const) {
        const middle = between(hand, between(a, b, 0.5), part)
        const name = [own.name, part, ...beside.map((b) => b.name)].join('|')
        const tried = settled(list, { hand: middle, name }, tie)
        if (good(tried)) return tried
      }
      if (!round && !hooks && beside.length === 1) {
        // Try the posture that accommodates both grips before giving up.
        const both = settled(fullest([...list, ...beside[0].list]), start)
        const tried = settled(list, both, 'held')
        if (good(tried)) return tried
      }
    }
    // Between hands that hold other chords it settles half of the way to both of them.
    // Fingers that stay down still keep it in place.
    const placed = (turn: number) => {
      const { from, to, one } = group(turn)
      if (from === last) return { from, to, one }
      const key = one.name + '|' + from
      const old = known.groups.get(key)
      if (old) return { from, to, one: old }
      const others = [from - 1, to].flatMap((n) =>
        among[n] ? [group(n).one] : [],
      )
      const apart = others.some((b) => b.hand !== one.hand)
      const near =
        apart &&
        (fits(one) || one.list.length === 1) &&
        nearer(one, 0.5, others, from, to)
      known.groups.set(key, near || one)
      return { from, to, one: near || one }
    }
    const { from, to, one } = placed(turn)
    hand = one.hand
    // Along a line it follows the strings step by step. The grips next to a change
    // already lie a part of the way to the hand that comes, or still to the one before.
    const linked = (n: number) => anchored(among[n - 1], among[n])
    let first = turn,
      end = turn + 1
    while (first > from && linked(first)) first--
    while (end < to && linked(end)) end++
    const next =
      end === to && end < among.length && !linked(end) ? end : first - 1
    const edge = next === end || (first === from && first > 0 && !linked(first))
    const list = fullest(among.slice(first, end))
    const whose = list.map((shape: Shape) =>
      one.list.findIndex((s: Shape) => partOf(shape, s)),
    )
    if (edge && end - first < to - from && !whose.includes(-1)) {
      const there = placed(next).one
      const asked = whose.map((n) => hand.asked[n])
      const part = { name: one.name, list, hand: { ...hand, asked } }
      if (there.hand !== hand) {
        // A long reach ahead should not pull a still-held chord with it.
        const distance = wristOf(there.hand).distanceTo(wristOf(hand))
        const hard =
          hand.pivot || there.hand.asked.some(({ broken }) => broken > 40)
        const share = hard ? Math.min(step, 12 / Math.max(1, distance)) : step
        hand = nearer(part, share, [there], first, end)?.hand ?? hand
      }
    }
    // An index shared with a long reach acts as a pivot. Fitting the
    // two grips independently can make the wrist swing under the neck
    // as soon as the little finger comes off. Try the release close to
    // that reach, only while the index stays on the same fret and wire.
    // A third contact gives the new grip its own support. Bracing
    // through that change pulls the wrist and thumb back on release.
    if (supports && !hooks) {
      const index = indexNote(among[turn])
      const arched = (shape: Shape) =>
        needOf(o, shape, round).press.get(4)?.narrow
      if (
        supports.has(index) &&
        among[turn].motions.length <= 2 &&
        !arched(among[turn])
      ) {
        let left = turn,
          right = turn
        while (left && indexNote(grips[left - 1]) === index) left--
        while (right + 1 < last && indexNote(grips[right + 1]) === index)
          right++
        const reach = grips.slice(left, right + 1).find(arched)
        if (reach) {
          const origin = placed(grips.indexOf(reach)).one
          const support = wristOf(origin.hand)
          const distance = support.distanceTo(wristOf(hand))
          if (distance > 28) {
            // Aim about a finger's width from the supporting wrist.
            // Refit the whole grip there so the pads still meet the wires.
            const target = between(hand, origin.hand, 1 - 13 / distance)
            const name = one.name + '|arch|' + origin.name
            const trial = settled(one.list, { hand: target, name }, 'braced')
            const next = trial.hand
            if (
              support.distanceTo(wristOf(next)) < distance &&
              next.strain < Math.max(6, origin.hand.strain) &&
              next.asked.every(
                (a, i) => a.broken < Math.max(8, one.hand.asked[i].broken),
              ) &&
              one.list.every((s) => roomy(trial, s))
            )
              hand = next
          }
        }
      }
    }
  }
  known.hands.set(place + turn, hand)
  return hand
}
// Every spot behind the neck that a settled hand reaches with its thumb, on one lattice
// for all hands, and what it asks of the thumb.
type Spot = { along: number; around: number; cost: number }
const reaches = new WeakMap<Hand, Spot[]>()
function spotsOf(o: Playing, hand: Hand) {
  const known = reaches.get(hand)
  if (known) return known
  if (!turns--) throw later
  const palm = transform(
    V(),
    hand.center,
    new T.Matrix4().makeRotationFromQuaternion(hand.turn),
  )
  const { rest, link } = frame(0)
  const root = rest[0].clone().applyMatrix4(palm)
  const full = link.reduce((sum, l) => sum + l.length(), 0)
  const asks = thumbAt(o, palm, hand.at.ip, hand.line)
  const last = bouts[o.spec.id].heel - 12
  const spots: Spot[] = []
  const near = Math.round((hand.at.z - 13) / 5.5)
  for (let k = Math.max(0, near - 7); k <= near + 7; k++)
    for (let n = -8; n <= 12; n++) {
      const along = 13 + 5.5 * k,
        around = 0.1 * n
      if (
        along > last ||
        behindNeck(o, along, 0, around).at.distanceTo(root) > full + 4
      )
        continue
      spots.push({ along, around, cost: asks(along, around, true) })
    }
  const least = Math.min(...spots.map(({ cost }) => cost))
  const made = spots.filter(({ cost }) => cost < least + 1000)
  reaches.set(hand, made)
  return made
}
// The thumb takes the shortest way through the grips of a position. It stays on its spot
// as long as it reaches that, and moves when the palm takes it out of reach.
function handFor(o: Playing, hold: Turn, round: number): Hand {
  const hand = palmFor(o, hold, round)
  const { among, turn = 0 } = hold
  if (round || !among || among.length < 2 || hand.hooks) return hand
  const known = inPosition(among).hands
  const key = placeOf(o, round) + 'thumb'
  const old = known.get(key + turn)
  if (old) return old
  // A different four-grip horizon at every turn can give the two ends
  // of a pivot incompatible thumb positions. Solve a position once in
  // both directions. Bound the work for exceptionally long repetitions.
  const whole = among.length <= 64
  const at = (n: number) =>
    n === turn ? hand : palmFor(o, { ...among[n], among, turn: n }, round)
  let from = whole ? 0 : turn
  let end = whole ? among.length : turn + 1
  if (!whole) {
    while (from && at(from - 1) === hand) from--
    while (end < among.length && at(end) === hand) end++
    from = Math.max(0, from - 4)
    end = Math.min(among.length, end + 4)
  }
  // Repeated holds of a grip contribute only once. An extra passing
  // note should not change the balance of a stationary hand.
  const path: { hand: Hand; from: number; end: number }[] = []
  for (let n = from; n < end; n++) {
    const h = at(n)
    const last = path.at(-1)
    if (last?.hand === h) last.end++
    else path.push({ hand: h, from: n, end: n + 1 })
  }
  if (path.length < 2) return hand
  const all = path.map(({ hand }) => spotsOf(o, hand))
  if (all.some((spots) => !spots.length)) return hand
  // A radian around the neck is about 25 mm. The pad can roll a few
  // millimetres on its cushion. Sliding further costs progressively more.
  const travel = (a: Spot, b: Spot) => {
    const gap = Math.hypot(a.along - b.along, 25 * (a.around - b.around))
    return 4 * gap + 13 * Math.max(0, gap - 3) ** 2
  }
  const costs = (direction: 1 | -1) => {
    const result: number[][] = []
    const first = direction > 0 ? 0 : all.length - 1
    for (let n = first; all[n]; n += direction) {
      const prev = n - direction
      result[n] = all[n].map((b) => {
        if (n === first) return b.cost
        let best = Infinity
        for (let i = 0; i < all[prev].length; i++) {
          const prior = result[prev][i]
          if (prior < best)
            best = Math.min(best, prior + travel(all[prev][i], b))
        }
        return b.cost + best
      })
    }
    return result
  }
  const ahead = costs(1)
  const back = costs(-1)
  for (const [n, segment] of path.entries()) {
    if (!whole && (turn < segment.from || turn >= segment.end)) continue
    const { hand } = segment
    const total = all[n].map(({ cost }, i) => ahead[n][i] + back[n][i] - cost)
    // Interpolate within a single grid cell around the best reachable
    // spot. A small change in pressure no longer jumps a full lattice step.
    const best = Math.min(...total)
    let { along, around } = all[n][total.indexOf(best)]
    let weight = 0,
      dz = 0,
      da = 0
    for (const [i, spot] of all[n].entries()) {
      const z = spot.along - along,
        a = spot.around - around
      if (Math.abs(z) > 5.5 + 1e-6 || Math.abs(a) > 0.1 + 1e-6) continue
      const mass = Math.exp((best - total[i]) / 60)
      weight += mass
      dz += z * mass
      da += a * mass
    }
    along += dz / weight
    around += da / weight
    const palm = transform(
      V(),
      hand.center,
      new T.Matrix4().makeRotationFromQuaternion(hand.turn),
    )
    const made = {
      ...hand,
      at: { ...hand.at, z: along, turn: around },
      thumb: layThumb(palm, behindNeck(o, along, 0, around), hand.at.ip),
    }
    for (let i = segment.from; i < segment.end; i++) known.set(key + i, made)
  }
  return known.get(key + turn)!
}
// The hand a position starts from: one finger for each fret, on the middle strings.
function neutral(
  o: Playing,
  among: Shape[],
  round: number,
  where: string,
  hooks: number,
) {
  const { spec } = o
  const line = among.every(inLine)
  const spots = among.map((s) =>
    line
      ? s.along!
      : handAt(
          spec,
          fretted(o, s).map((m) => [
            Number(s.fingers[m.s]) || 1,
            { z: spec.scale * (1 - 2 ** (-m.fret / 12)) - 5, amount: 1 },
          ]),
        ),
  )
  const z = 6 * Math.round((Math.min(...spots) + Math.max(...spots)) / 12)
  // Where the index lies across the board all the time, it does so from the start.
  const lying = fullest(among).every((s) => {
    const under = s.motions.filter((m) => s.fingers[m.s] === 1).map((m) => m.s)
    return Math.max(...under) - Math.min(...under) > 2
  })
  const name = 'neutral' + where + z + lying
  const make = () => {
    const press = new Map<number, Press>()
    for (const i of [1, 2, 3, 4]) {
      const at = vv([0, 4, 2, 0, 6][i], 0, Math.max(6, z + lane[i]))
      at.y = stringHeight(o, at.z)
      press.set(i, { at, amount: 1, flat: 0, cover: 0 })
    }
    if (lying) {
      const index = press.get(1)!
      index.at.x = -16
      Object.assign(index, { flat: 1, cover: 34 })
    }
    const need = { press, hover: new Map<number, Vec>(), space: 1 }
    return settleHand(
      o,
      [need],
      atRest(o, { motions: [], fingers: {} }),
      round,
      undefined,
      'free',
      hooks,
    )
  }
  return { name, z, hand: remembered(hands, spec, name, make) }
}
// Where the elbow of a settled hand is. The wrist leaves it a ring of places. It takes one
// where the forearm goes on in line with the hand, so the wrist is spared. It gives that up
// where the forearm would turn too far or touch the guitar, and it is drawn to where it hangs
// by itself, and further along the neck with the hand. `aside` is how far it wanders from
// there while the hand holds on.
const elbows = new WeakMap<Hand, { elbow: Vec; aside: Vec }>()
// How far it wanders while the hand holds on, in radians. In film it goes 4 to 10 mm from
// the shoulder in half a second in which the wrist goes 5.
const wanders = 0.03
// Hanging by itself it goes half as far along the neck as the wrist, and in film two thirds.
// It goes this much further, on both sides of the place `from`, in millimetres.
const follows = { much: 0.35, from: 160 }
const beyond = [...sleeve, [170, 40], [215, 43]] as const
function elbowOf(o: Playing, hand: Hand) {
  const old = elbows.get(hand)
  if (old) return old
  const wrist = wristOf(hand)
  const { report } = armPose(
    false,
    wrist,
    o.rig?.body,
    o.rig?.fret?.arm,
    0,
    atRest(o, { motions: [], fingers: {} }),
  )
  const shoulder = V(report.shoulder),
    hangs = V(report.elbow).sub(shoulder)
  const drawn = V(report.elbow)
  drawn.z += follows.much * (wrist.z - follows.from)
  const about = wrist.clone().sub(shoulder).normalize()
  if (hand.at.swing)
    drawn.sub(shoulder).applyAxisAngle(about, hand.at.swing).add(shoulder)
  const [x, y, z] = [vv(1, 0, 0), vv(0, 1, 0), vv(0, 0, 1)].map((v) =>
    v.applyQuaternion(hand.turn),
  )
  const clear = outside(o)
  const at = (swing: number) =>
    hangs.clone().applyAxisAngle(about, swing).add(shoulder)
  const cost = (swing: number) => {
    const elbow = at(swing)
    const off = elbow.distanceTo(drawn) / 50
    const upper = shoulder.clone().sub(elbow)
    const way = elbow.sub(wrist).normalize()
    upper.addScaledVector(way, -upper.dot(way))
    const turned = Math.atan2(-z.dot(upper), -y.dot(upper))
    // Near the wrist only the hand decides how much room is left.
    const tight = beyond.reduce((sum, [t, wide]) => {
      const { x, y, z } = way.clone().multiplyScalar(t).add(wrist)
      return (
        sum + (over(Math.min(7, t / 12) + wide - clear(x, y, z), 2) / 3) ** 2
      )
    }, 0)
    const used = wristUse(way.dot(x), way.dot(y), way.dot(z))
    return (
      used ** 2 +
      off ** 2 +
      (over(used - 0.8, 0.05) / 0.1) ** 2 +
      (over(turned - 1.55, 0.04) / 0.04) ** 2 +
      tight
    )
  }
  const step = 0.06
  const all = Array.from({ length: 41 }, (_, i) => cost((i - 20) * step))
  const i = T.MathUtils.clamp(all.indexOf(Math.min(...all)), 1, 39)
  const [a, b, c] = all.slice(i - 1, i + 2)
  const curve = Math.max(1e-6, a - 2 * b + c)
  const between = T.MathUtils.clamp((a - c) / (2 * curve), -1, 1)
  const elbow = at((i - 20 + between) * step)
  // Where it is tight it has less room to wander.
  const free = Math.min(wanders, step * Math.sqrt(0.06 / curve))
  const aside = about.cross(elbow.clone().sub(shoulder)).multiplyScalar(free)
  const made = { elbow, aside }
  elbows.set(hand, made)
  return made
}
// How much of its range the wrist of a hand uses.
function bent(o: Playing, hand: Hand) {
  const { rig } = o
  const still = atRest(o, { motions: [], fingers: {} })
  const { direction } = armPose(
    false,
    wristOf(hand),
    rig?.body,
    rig?.fret?.arm,
    0,
    still,
  )
  direction.applyQuaternion(hand.turn.clone().invert())
  return wristUse(direction.x, direction.y, direction.z)
}
// How far the middle joint of each waiting finger is from the nearer of the pressing
// fingers beside it, and its tip past the treble edge, in mm, and how much its last bone
// points up. Between two fingers it may stand halfway.
function standOff(o: Playing, hand: Hand, hold: Turn, round: number) {
  const { palm, busy, waits, press } = restOf(o, hand, hold, round)
  fanned(waits, busy, press)
  const path = (i: number, joints: Joints) => place(i, palm, joints).path
  return [1, 2, 3, 4].map((i) => {
    if (busy.has(i)) return { off: 0, past: 0, up: 0 }
    const beside = [i - 1, i + 1].flatMap((j) =>
      j && busy.has(j) ? [path(j, busy.get(j)!)[1]] : [],
    )
    const [, knee, last, tip] = path(i, waits.get(i)!)
    const half = beside[1] ? beside[0].distanceTo(beside[1]) / 2 + 4 : 0
    const off =
      Math.min(...beside.map((v) => knee.distanceTo(v))) -
      Math.max(0, half - 32)
    return {
      off: beside.length ? off : 0,
      past: tip.x - neckAt(o, tip.z).half,
      up: (tip.y - last.y) / tip.distanceTo(last),
    }
  })
}
const stringHeight = ({ spec }: Playing, z: number) => {
  const { nut, saddle } = spec.paths[2]
  return mix(nut, saddle, z / saddle[2])[1] - 1
}
// Where nothing is comfortable, comfort comes before stillness.
const easier = (a: Hand, b: Hand) => {
  const cost = ({ asked, strain }: Hand) =>
    5 * strain +
    asked.reduce(
      (sum, { broken, ease, crowd }) => sum + 5 * (broken + crowd) + ease,
      0,
    )
  return cost(a) < cost(b) ? a : b
}
// As easy as a hand usually is on one grip. A stretch gets a hand of its own.
const comfortable = (
  { asked, strain }: Pick<Hand, 'asked' | 'strain'>,
  most = 8,
  easy = 36,
) =>
  strain < 6 && asked.every(({ broken, ease }) => broken < most && ease < easy)
// In a stretch the fingers between the two that press share the spread evenly, so that
// neither of the outer ones leaves the hand on its own. One that lies flat is out of
// their row already, and they stay closer to the other.
function fanned(
  waits: Map<number, Waiting>,
  busy: Map<number, Joints<Knuckle>>,
  press: Map<number, Press>,
) {
  const down = [...busy.keys()].filter(Boolean).sort((a, b) => a - b)
  for (const [n, to] of down.entries()) {
    const from = down[n - 1]
    if (!from) continue
    const [a, b] = [from, to].map((i) => busy.get(i)!.base)
    const wide = smooth((a.side - b.side - 0.35) / 0.2)
    const flat = 0.25 * (press.get(from)?.flat ?? 0)
    for (let i = from + 1; i < to; i++) {
      const { base } = waits.get(i)!
      base.side +=
        wide *
        (lerp(a.side, b.side, lerp((i - from) / (to - from), 1, flat)) -
          base.side)
    }
  }
}
// Fingers that wait side by side never do it alike: one is more bent than the other and
// one is higher. Each moves as far as it is `free` to.
function unlike(
  waits: Map<number, Waiting>,
  free: (i: number) => number | undefined,
) {
  for (let pass = 0; pass < 3; pass++)
    for (const i of [1, 2, 3]) {
      const [a, b] = [waits.get(i)!, waits.get(i + 1)!]
      const [p, q] = [free(i), free(i + 1)]
      if (!p || !q) continue
      // How far the last bone has turned in the palm.
      const lean = ({ base, bend }: Waiting) => base.flex + bend[0] + bend[1]
      const leans = lean(b) - lean(a)
      const way = leans < 0 ? -1 : 1
      const lack = (apart: number, least: number) =>
        Math.max(0, least - Math.abs(apart))
      // One that is nearly straight already opens no further, and the other folds instead.
      const gives = ({ bend }: Waiting, folds: boolean) =>
        0.02 + smooth(folds ? (1.5 - bend[0]) / 0.3 : (bend[0] - 0.55) / 0.4)
      const [m, n] = [p * gives(a, way < 0), q * gives(b, way > 0)]
      // Their middle joints never differ by more than some twenty degrees.
      const room = (0.34 - way * (b.bend[0] - a.bend[0])) / 1.1
      // The little finger is short. Folded far more than the ring finger it would end far
      // from it.
      const least = i === 3 && way > 0 ? 0.2 : 0.27
      const folds = (way * Math.min(room, lack(leans, least))) / (m + n)
      for (const [wait, by] of [
        [a, -m * folds],
        [b, n * folds],
      ] as const) {
        // The knuckle opens as the finger folds, so the tip stays where it was.
        wait.bend[0] += 1.1 * by
        wait.bend[1] += 1.1 * coupling * by
        wait.base.flex -= 0.9 * by
      }
      // The lower one gives way, since the other is high enough.
      const lowers = lack(b.up - a.up, 2.5) / (p + q)
      if (b.up < a.up) b.up -= q * lowers
      else a.up -= p * lowers
    }
}
function grasp(o: Playing, hold: Turn, round: number): Grasp {
  const hand = handFor(o, hold, round)
  let known = grasps.get(hand)
  if (!known) grasps.set(hand, (known = new Map()))
  const soon = comingUp(o, hold, round)
  const key =
    nameOf(o, hold) +
    (inLine(hold) ? 'line' : '') +
    [...soon].map(([i, { at, near }]) => [i, near, ...pt(at)]).join(';')
  const old = known.get(key)
  if (old) return old
  const { waits, press, busy, space } = restOf(o, hand, hold, round, soon)
  fanned(waits, busy, press)
  unlike(waits, (i) =>
    busy.has(i) ? undefined : 1.05 - (soon.get(i)?.near ?? 0),
  )
  // A long barre over the body can leave the outside fingers short of
  // the strings. Measure that deficit in the settled grip. Measuring at
  // each frame would wait for the fingers to land before the wrist turns.
  let cradle = 0
  const index = press.get(1)
  if (round && index && index.flat && index.cover > 24) {
    const palm = transform(
      V(),
      hand.center,
      new T.Matrix4().makeRotationFromQuaternion(hand.turn),
    )
    let short = 0
    for (const [i, g] of press)
      if (i > 1 && !g.flat && g.amount > 0) {
        const { bones, path } = place(i, palm, busy.get(i)!)
        const gap = g.at.clone().sub(path[3]).sub(underside(i, bones[2]))
        short = Math.max(short, -gap.x * g.amount)
      }
    cradle =
      firmness(index) *
      index.amount *
      smooth((index.cover - 24) / 8) *
      smooth((short - 2) / 4)
  }
  const made: Grasp = {
    hand,
    cradle,
    waits: [1, 2, 3, 4].map((i) => waits.get(i)!),
    space,
  }
  known.set(key, made)
  return made
}
// The fingers of a hand on one grip: the ones that press and the ones that wait.
function restOf(
  o: Playing,
  hand: Hand,
  hold: Turn,
  round: number,
  soon = comingUp(o, hold, round),
) {
  const { press, hover, space } = needOf(o, hold, round, hand.middle)
  const palm = transform(
    V(),
    hand.center,
    new T.Matrix4().makeRotationFromQuaternion(hand.turn),
  )
  const busy = new Map([...press].map(([i, g]) => [i, reachFor(i, palm, g)]))
  // Those next to a finger that presses come first, and the others follow them.
  const waits = new Map<number, Waiting>()
  const others = new Map<number, Waiting>()
  const away = (i: number) =>
    Math.min(...[...press.keys()].map((j) => (j ? Math.abs(i - j) : 9)))
  for (const i of [1, 2, 3, 4].sort((a, b) => away(a) - away(b))) {
    // The little finger shares its muscle with the ring finger. In a chord it
    // curls beside the others and hardly points at a fret of its own.
    const { at: next, near } = soon.get(i) ?? { at: V(), near: 0 }
    const chord = i === 4 ? 0.7 * smooth((busy.size - 1) / 2) * (1 - near) : 0
    const at = hover.get(i)
    if (at) {
      at.x += 0.6 * near * (next.x - at.x)
      at.z += T.MathUtils.clamp(near * (next.z - at.z), -10, 10)
      at.y = lerp(at.y, poised, near)
    }
    const up = lerp(lifted(i, 0), poised, near)
    const open = space * (1 - chord)
    const made = waiting(
      i,
      palm,
      at,
      open,
      press,
      busy,
      outside(o),
      up,
      others,
      inLine(hold),
    )
    waits.set(i, made)
    if (!busy.has(i)) others.set(i, made)
  }
  return { palm, press, busy, waits, space }
}
// Where each free finger plays next in this position, and how soon.
function comingUp(o: Playing, hold: Turn, round: number) {
  const out: Soon = new Map()
  const { among, turn = 0 } = hold
  if (!among) return out
  // A line goes on into its next position.
  const all = [...among, ...(onward.get(among) ?? [])]
  const now = Object.values(hold.fingers)
  // The grips at rest stay the same, so each turn is worked out once.
  const known = inPosition(among).soon
  const name = [o.capo ?? 0, round, turn, ...now].join()
  const old = known.get(name)
  if (old) return old
  for (const [n, near] of [1, 0.8, 0.5].entries()) {
    const next = all[turn + 1 + n]
    if (!next) break
    for (const [i, g] of needOf(o, { ...next, kept: [] }, round).press)
      if (i && !out.has(i) && !now.includes(i as never) && !g.flat)
        out.set(i, { at: g.at, near })
  }
  known.set(name, out)
  return out
}
const handZ = (o: Playing, press: Map<number, Press>) =>
  handAt(
    o.spec,
    [...press].map(([i, g]) => [i, { z: g.at.z, amount: g.amount }]),
  )
const holdThumb = (
  palm: T.Matrix4,
  { at, facing }: { at: Vec; facing: Vec },
  ip: number,
  twist = 0,
  round = 0,
) =>
  atEase(
    touch(0, palm, at, {
      ip,
      twist,
      facing: new T.Quaternion().setFromUnitVectors(facing, up),
    }) as Joints<Saddle>,
    round ? 0.62 : reachable,
  )
// Where the end of the thumb has to be for its skin to meet the back of the neck. A
// thumb that lies along the neck touches it now with its tip and now further back. It
// may do so anywhere along the neck, since only the distance to the wood counts.
function onWood(
  palm: T.Matrix4,
  at: Vec,
  joints: Joints<Saddle>,
  facing: T.Quaternion,
) {
  const tip = tipOver(0, palm, at, joints, { facing })
  tip.z = at.z
  return tip
}
// Close to the neck a thumb folds at both joints. The last one, bent back until then,
// gives twice as much as the middle one once that is well bent. Over the edge the middle
// one stays straight, and the last one does it all.
function foldThumb(goal: Vec, ip: number, twist = 0, hooks = 0) {
  const far = goal.distanceTo(frame(0).rest[0])
  let last = ip
  const gives = 1 + 2 * hooks
  const straight = 0.55 * (1 - hooks) ** 3
  for (let n = 0, more = 0; n < 6; n++) {
    const lacks =
      2 * gives * over(thumbFold(far, last) - straight, 0.15 - 0.14 * hooks) -
      more
    more += (0.6 * lacks) / gives
    if (more < 1e-4) break
    last = ip + more
  }
  return reachThumb(goal, { ip: last, twist })
}
function layThumb(
  palm: T.Matrix4,
  { at, facing }: { at: Vec; facing: Vec },
  ip: number,
  twist = 0,
  hooks = 0,
) {
  const inverse = palm.clone().invert()
  const level = new T.Quaternion().setFromUnitVectors(facing, up)
  const goal = at.clone().addScaledVector(facing, cushion + standsOut(hooks))
  let joints = foldThumb(goal.clone().applyMatrix4(inverse), ip, twist, hooks)
  for (let n = 0; n < 5; n++) {
    const on = onWood(palm, at, joints, level).lerp(goal, hooks)
    joints = foldThumb(on.applyMatrix4(inverse), ip, twist, hooks)
  }
  // The saddle of the thumb goes no further than it can. In a bend or a stretch the
  // thumb slides or comes off a little instead.
  const { base } = atEase(joints, reachable)
  const home = frame(0).along
  let near = 0,
    far = 1
  // It comes up to that gradually.
  const use = saddleUse(base.along)
  const most =
    use > 0.88 ? 0.88 + 0.1 * (1 - Math.exp((0.88 - use) / 0.1)) : use
  if (most < use)
    for (let n = 0; n < 12; n++) {
      const mid = (near + far) / 2
      if (saddleUse(base.along.clone().lerp(home, mid).normalize()) > most)
        near = mid
      else far = mid
    }
  else far = 0
  base.along.lerp(home, far).normalize()
  return joints
}
// The easiest turn about the thumb that takes a fingertip across the strings. The forearm
// rolls, so the wrist hardly moves, and the tip goes nowhere else.
function rolled(tip: Vec, wrist: Vec, across: number) {
  const around = [vv(1, 0, 0), vv(0, 1, 0), vv(0, 0, 1)]
  const tips = around.map((a) => a.clone().cross(tip))
  const wrists = around.map((a) => a.clone().cross(wrist))
  // The hand itself weighs as much as a point 40 mm out.
  const work = (i: number, j: number) =>
    wrists[i].dot(wrists[j]) +
    tips[i].y * tips[j].y +
    tips[i].z * tips[j].z +
    (i === j ? 1600 : 0)
  const all = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => work(i, j)))
  const goes = vv(tips[0].x, tips[1].x, tips[2].x)
  const axis = goes
    .clone()
    .applyMatrix3(new T.Matrix3().fromArray(all).invert())
  const angle = (across / axis.dot(goes)) * axis.length()
  return new T.Quaternion().setFromAxisAngle(axis.normalize(), angle)
}
// Between two frets a slide passes from the grip on one to the grip on the
// next. Strings that slide at different rates each take their own steps.
function latticed(motions: Motion[]) {
  let out = [{ motions: [] as Motion[], weight: 1 }]
  const groups = new Map<number, Motion[]>()
  for (const m of motions) {
    const part = m.fret - Math.floor(m.fret + 1e-6)
    const key = part < 1e-5 ? 0 : Math.round(part * 1e5) / 1e5
    groups.set(key, [...(groups.get(key) ?? []), m])
  }
  for (const [part, group] of groups) {
    const at = (up: number) =>
      group.map((m) => ({ ...m, fret: Math.floor(m.fret + 1e-6) + up }))
    out = out.flatMap((a) =>
      [0, 1].flatMap((up) => {
        const weight = a.weight * (up ? part : 1 - part)
        return weight ? [{ motions: [...a.motions, ...at(up)], weight }] : []
      }),
    )
  }
  return out
}
// The straight way from one grip to the next can cut the corner of the neck.
// The palm swings out around it, furthest in the middle of the move. Each pair
// of grips has one such way, worked out once.
const detours = new WeakMap<Hand, WeakMap<Hand, Vec>>()
function detour(clear: ReturnType<typeof outside>, a: Hand, b: Hand): Vec {
  let known = detours.get(a)
  if (!known) detours.set(a, (known = new WeakMap()))
  const old = known.get(b)
  if (old) return old
  const near = b.turn.clone()
  if (near.dot(a.turn) < 0) near.set(-near.x, -near.y, -near.z, -near.w)
  const stops = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9].map((u) => {
    const turn = new T.Quaternion(
      a.turn.x + u * (near.x - a.turn.x),
      a.turn.y + u * (near.y - a.turn.y),
      a.turn.z + u * (near.z - a.turn.z),
      a.turn.w + u * (near.w - a.turn.w),
    )
    return {
      bow: 4 * u * (1 - u),
      center: a.center.clone().lerp(b.center, u),
      basis: new T.Matrix4().makeRotationFromQuaternion(turn.normalize()),
      // At either end it is already as close as it may be.
      settled: a.lacks.map(
        (v, k) => (1 - u) * Math.max(0, v) + u * Math.max(0, b.lacks[k]),
      ),
    }
  })
  const way = [0, 0, 0]
  const left = ([x, y, z]: number[]) =>
    stops.flatMap(({ bow, center, basis, settled }) => {
      const at = center.clone().add(vv(bow * x, bow * y, bow * z))
      return lacking(clear, transform(V(), at, basis.clone())).map((v, k) => {
        // Halfway it passes with a little to spare.
        const more = Math.max(0, v - settled[k] + 1.5 * bow)
        return more ** 2 / (more + 0.2)
      })
    })
  for (let pass = 0; pass < 6; pass++) {
    const r0 = left(way)
    if (Math.max(...r0) < 0.02) break
    const J = way.map((_, c) => {
      const next = way.slice()
      next[c] += 0.01
      return left(next).map((v, k) => (v - r0[k]) / 0.01)
    })
    const A = J.map((a) =>
      J.map((b) => a.reduce((sum, v, k) => sum + v * b[k], 0)),
    )
    A.forEach((row, c) => (row[c] += 0.1))
    const step = descend(
      A,
      J.map((a) => -a.reduce((sum, v, k) => sum + v * r0[k], 0)),
    )
    step.forEach((v, c) => (way[c] += v))
  }
  const made = vv(way[0], way[1], way[2])
  known.set(b, made)
  return made
}
// Leaning toward a finger, the palm stops where the wood begins.
function keepOut(
  clear: ReturnType<typeof outside>,
  center: Vec,
  basis: T.Matrix4,
  used: { g: Hand; w: number }[],
) {
  const settled = palmFlesh().map((_, k) =>
    used.reduce((sum, { g, w }) => sum + w * Math.max(0, g.lacks[k]), 0),
  )
  const left = (at: Vec) =>
    lacking(clear, transform(V(), at.clone(), basis.clone())).map((v, k) => {
      const more = Math.max(0, v - settled[k])
      return more ** 2 / (more + 1)
    })
  for (let pass = 0; pass < 3; pass++) {
    const r0 = left(center)
    if (!r0.some(Boolean)) return
    const J = [vv(1, 0, 0), vv(0, 1, 0), vv(0, 0, 1)].map((way) =>
      left(center.clone().addScaledVector(way, 0.01)).map(
        (v, k) => (v - r0[k]) / 0.01,
      ),
    )
    const A = J.map((a) =>
      J.map((b) => a.reduce((sum, v, k) => sum + v * b[k], 0)),
    )
    A.forEach((row, c) => (row[c] += 0.3))
    const step = descend(
      A,
      J.map((a) => -a.reduce((sum, v, k) => sum + v * r0[k], 0)),
    )
    center.add(vv(step[0], step[1], step[2]))
  }
}
// The settled grips a hold is made of. A settled hand is under the neck or over the
// body. Halfway between them is no grip.
function gripsIn(
  { spec, capo = 0 }: Playing,
  { motions, fingers, over }: Hold,
) {
  return latticed(motions).flatMap(({ motions, weight }) => {
    const up = over ?? (reachesOver(spec, motions, fingers, capo) ? 1 : 0)
    return [1 - up, up].flatMap((side, round) => {
      const part = weight * side
      return part ? [{ motions, round, part }] : []
    })
  })
}
/** Works out one more of the hands a hold needs, and says whether it had them all. */
export const settle = (o: Playing, hold: Hold) =>
  gripsIn(o, hold).every(({ motions, round }) =>
    ahead(() => grasp(begun(o, hold), { ...hold, motions }, round)),
  )
// From one hand of a line to the next, how far over it is when the next finger comes down:
// as far as that one needs to get to its string, and no further than the one that still
// sounds can hold on without going straight.
const crossings = new WeakMap<Hand, WeakMap<Hand, Map<string, number>>>()
function crossed(o: Playing, a: Hold, b: Hold) {
  const [from, to] = [a, b].map((hold) => {
    const { motions, round } = gripsIn(o, hold).reduce((x, y) =>
      y.part > x.part ? y : x,
    )
    const [at, turn] = [begun(o, hold), { ...hold, motions }]
    const { s } = motions[0]
    const i = Number(hold.fingers[s])
    const { hand } = grasp(at, turn, round)
    const press = () => needOf(at, turn, round).press.get(i)
    return { hand, i, press, name: nameOf(at, turn) }
  })
  let known = crossings.get(from.hand)
  if (!known) crossings.set(from.hand, (known = new WeakMap()))
  // The same two hands may play other notes there, with other fingers.
  const ways = known.get(to.hand) ?? new Map<string, number>()
  known.set(to.hand, ways)
  const key = from.name + to.name
  const old = ways.get(key)
  if (old !== undefined) return old
  const reaches = ({ i, press }: typeof from, own?: number) => {
    const g = press()
    const least = { bend: -Infinity, flex: -Infinity }
    const enough = (u: number) => {
      if (!g) return true
      const palm = transform(
        V(),
        from.hand.center.clone().lerp(to.hand.center, u),
        new T.Matrix4().makeRotationFromQuaternion(
          from.hand.turn.clone().slerp(to.hand.turn, u),
        ),
      )
      const joints = reachFor(i, palm, g)
      limitKnuckle(joints.base, 0)
      const { path, bones } = place(i, palm, joints)
      const short = g.at.clone().sub(path[3]).sub(underside(i, bones[2]))
      const [bend, { flex }] = [joints.bend[0], joints.base]
      if (u === own) {
        least.bend = Math.min(0.2, bend - 0.05)
        least.flex = Math.min(-0.42, flex - 0.05)
      }
      return short.length() < 1.5 && bend >= least.bend && flex >= least.flex
    }
    if (own !== undefined) enough(own)
    return enough
  }
  const least = (enough: (u: number) => boolean) => {
    let [low, high] = [0, 1]
    for (let k = 0; k < 7; k++) {
      const mid = (low + high) / 2
      if (enough(mid)) high = mid
      else low = mid
    }
    return high
  }
  const holds = reaches(from, 0)
  const needs = Math.min(0.9, least(reaches(to)))
  const most = Math.max(0.1, 1 - least((u) => holds(1 - u)))
  // The plan alone has it about two fifths of the way over by then.
  const share =
    needs > Math.max(0.4, most)
      ? (needs + Math.max(0.4, most)) / 2
      : Math.max(needs, Math.min(0.4, most))
  ways.set(key, share)
  return share
}
// In a line the hand is over there in time for the finger that plays next, and not
// before the last one is free to go. It leaves and arrives when the plan has it.
function inTime(o: Playing, plan: Rested[]) {
  const early = plan.map((hold, n) => {
    const last = plan[n - 1]
    if (!last || !hold.weight || !inLine(hold) || !inLine(last)) return 0.4
    return crossed(o, last, hold)
  })
  if (early.every((v) => v === 0.4)) return plan
  const over = (all: number, share: number) =>
    share > 0.4
      ? 1 - (1 - all) ** (Math.log(1 - share) / Math.log(0.6))
      : all ** (Math.log(share) / Math.log(0.4))
  const shares = (of: (hold: Rested) => number) => {
    let last = 1
    const there = plan.map((_, n) => {
      const all = plan.slice(n).reduce((sum, hold) => sum + of(hold), 0)
      last = Math.min(last, over(Math.min(1, Math.max(0, all)), early[n]))
      return last
    })
    return plan.map((_, n) => there[n] - (there[n + 1] ?? 0))
  }
  const weights = shares(({ weight }) => weight)
  const soon = shares((hold) => hold.soon ?? hold.weight)
  return plan.map((hold, n) => ({
    ...hold,
    weight: weights[n],
    soon: soon[n],
    idle: hold.idle ?? hold.weight,
  }))
}
// How far the palm and the waiting fingers are up in a line of single notes, and how much
// of one it is.
function risesInLine(plan: Rested[]) {
  let palm = 0,
    much = 0
  for (const hold of plan) {
    const { sways, rests = 0 } = hold
    if (!inLine(hold)) continue
    much += hold.weight * (1 - rests)
    // Once it has settled on a note the hand breathes on its arm, and the fingers that wait
    // with it.
    palm += smooth((hold.weight - 0.85) / 0.15) * 0.35 * (sways?.[10] ?? 0)
  }
  // The index lies against the edge of the board and stays as high as it is.
  const tips = [0, ...(plan[0].gives?.slice(5) ?? [0, 0, 0])]
  return { palm, tips, much }
}
// A fingertip pressing on center can brush a thicker open string with
// the bass side of its pad. Roll a fraction of a millimetre across the
// stopped string where the treble side is free. Blend with the grips so
// the finger stays continuous through changes and slides.
function leaveRoom(o: Playing, press: Map<number, Press>, plan: Rested[]) {
  // A wide reach on the bass side tips the index toward the treble.
  // Keep the same pad offset while the other finger lifts and returns.
  // An isolated grip has no motion plan, but needs identical clearance.
  const first = press.get(1)
  if (first && !first.flat && first.amount) {
    let edge = 0
    for (const hold of plan) {
      const { fingers, open, weight, among } = hold
      if (!weight || !open?.length) continue
      const index = hold.motions.find((n) => fingers[n.s] === 1)
      if (!index || !open.includes(index.s - 1)) continue
      if (
        (among ?? [hold]).some((shape) => {
          const stopped = shape.motions.filter((n) => n.fret > (o.capo ?? 0))
          return (
            stopped.length === 2 &&
            shape.fingers[index.s] === 1 &&
            stopped.some((n) => n.s === index.s && n.fret === index.fret) &&
            stopped.some((n) => n.s === index.s + 1 && n.fret >= index.fret + 3)
          )
        })
      )
        edge += weight
    }
    first.at.x -= 0.88 * edge * first.amount
  }
  if (!o.palm) return
  const near = (mm: number) => smooth((mm - 3) / 3) * smooth((11 - mm) / 3)
  for (const { at, flat, amount } of press.values()) {
    if (flat || !amount) continue
    let roll = 0
    for (const { weight, open, motions } of o.palm) {
      // In a chord the other pads fix the angle of the hand. Moving them
      // together can erase the small differences in their landing times.
      if (motions.length !== 1 || !weight || !open?.length) continue
      let bass = 0,
        treble = 0
      for (const s of open) {
        const { nut, saddle } = o.spec.paths[6 - s]
        const x = nut[0] + ((saddle[0] - nut[0]) * at.z) / saddle[2]
        if (x < at.x) bass = Math.max(bass, near(at.x - x))
        else treble = Math.max(treble, near(x - at.x))
      }
      roll += weight * bass * (1 - treble)
    }
    at.x += 0.65 * amount * roll
  }
}
export function poseFretting(
  o: Playing,
  contact: Map<Digit, Grip>,
  strings: StringPose[],
  still = o,
): Pose {
  const { wrist } = anatomy()
  const hand = o.rig?.fret ?? {}
  const press = presses(o, contact)
  let shoulderLift = 0
  const arm = (wrist: Vec, goal?: Vec) =>
    armPose(
      false,
      wrist,
      o.rig?.body,
      hand.arm,
      0,
      o,
      0,
      undefined,
      goal,
      shoulderLift,
    )
  // Under the neck and over the body are two different grips on the same notes.
  // Whatever the change, the palm moves between grips that are each settled,
  // and the fingertips keep to their strings.
  const { transition: t } = o
  const plan: Rested[] = (o.palm && inTime(still, o.palm)) ?? [
    {
      motions: o.motions ?? [],
      open: (o.motions ?? []).flatMap((m) =>
        m.fret > (o.capo ?? 0) ? [] : [m.s],
      ),
      fingers: o.fingers ?? {},
      weight: t ? 1 - t.amount : 1,
    },
    ...(t ? [{ ...t, weight: t.amount }] : []),
  ]
  leaveRoom(o, press, plan)
  const center = V(),
    turn = new T.Quaternion(0, 0, 0, 0),
    rest = { z: 0, turn: 0, ip: 0, rise: 0, hooks: 0 },
    held: Joints<Saddle> = { base: { along: V(), twist: 0 }, bend: [0, 0] },
    waits = [1, 2, 3, 4].map(
      (): Waiting => ({
        base: { flex: 0, side: 0 },
        bend: [0, 0],
        up: 0,
      }),
    ),
    used: { g: Hand; w: number }[] = []
  let above = 0,
    cradle = 0,
    space = 0,
    ready = true
  const homes = new Map<Hold, Vec>()
  // Where the palm is once a grip has settled, before the plan gets there too.
  const home = (hold: Hold) => {
    const old = homes.get(hold)
    if (old) return old
    const there = V()
    for (const { motions, round, part } of gripsIn(o, hold))
      there.addScaledVector(
        grasp(begun(still, hold), { ...hold, motions }, round).hand.center,
        part,
      )
    homes.set(hold, there)
    return there
  }
  for (const hold of plan) {
    for (const { motions, round, part } of gripsIn(o, hold)) {
      // A hold without weight is only being prepared.
      const w = hold.weight * part
      const idle = (hold.idle ?? hold.weight) * part
      if (!w && !idle) {
        ready &&= ahead(() =>
          grasp(begun(still, hold), { ...hold, motions }, round),
        )
        continue
      }
      const {
        hand: g,
        waits: ways,
        space: free,
        cradle: roll,
      } = grasp(begun(still, hold), { ...hold, motions }, round)
      center.addScaledVector(g.center, w)
      const way = turn.dot(g.turn) < 0 ? -w : w
      turn.set(
        turn.x + way * g.turn.x,
        turn.y + way * g.turn.y,
        turn.z + way * g.turn.z,
        turn.w + way * g.turn.w,
      )
      held.base.along.addScaledVector(g.thumb.base.along, w)
      held.base.twist += w * g.thumb.base.twist
      held.bend[0] += w * g.thumb.bend[0]
      held.bend[1] += w * g.thumb.bend[1]
      for (const [k, wait] of waits.entries()) {
        const own = ways[k],
          { base, bend } = wait
        wait.up += idle * own.up
        base.flex += idle * own.base.flex
        base.side += idle * own.base.side
        bend[0] += idle * own.bend[0]
        bend[1] += idle * own.bend[1]
      }
      if (!w) continue
      const same = used.find((u) => u.g === g)
      if (same) same.w += w
      else used.push({ g, w })
      space += w * free
      cradle += w * roll
      if (round) above += w
      else {
        rest.z += w * g.at.z
        rest.turn += w * g.at.turn
        rest.ip += w * g.at.ip
        rest.rise += w * g.at.rise
        rest.hooks += w * (g.at.raised ? low : Number(g.hooks > 0))
      }
    }
  }
  held.base.along.normalize()
  turn.normalize()
  // A barre clamps the hand to the neck, which leaves it less room.
  const clamped = Math.max(
    0,
    ...[...press.values()].map((g) => g.flat * g.amount),
  )
  const roams = 1 - 0.6 * Math.min(1, clamped)
  // In a held chord the hand sinks a little. It hangs over the treble edge of the
  // board and turns about it. The fingertips stay where they press, and the waiting
  // fingers sag, the outer ones further.
  const holding = Math.max(0, ...[...press.values()].map((g) => g.amount))
  const eased =
    smooth(holding) *
    plan.reduce((sum, { weight, eased = 0 }) => sum + weight * eased, 0)
  // The first of it comes at once, as the effort of the change leaves the hand.
  const lands =
    smooth(holding) *
    plan.reduce((sum, { weight, tense }) => sum + weight * (tense?.[4] ?? 0), 0)
  if (eased || lands) {
    const about = vv(neckAt(o, center.z).half, 0, center.z)
    const sink = new T.Quaternion().setFromAxisAngle(
      vv(0, 0, 1),
      roams * (0.005 * lands - 0.014 * eased),
    )
    center.sub(about).applyQuaternion(sink).add(about)
    turn.premultiply(sink)
    for (const [k, wait] of waits.entries()) wait.up -= (0.8 + 0.3 * k) * eased
  }
  const rises = risesInLine(plan)
  const answers = plan[0].gives ?? [0, 0, 0, 0, 0]
  center.y += rises.palm
  // Nor is a held hand ever quite still. The waiting fingers drift a millimetre or two,
  // each on its own, and the hand less than one. Only what presses stays where it is.
  const sum = (of: (hold: (typeof plan)[number]) => number | undefined) =>
    plan.reduce((sum, hold) => sum + hold.weight * (of(hold) ?? 0), 0)
  // Carry support with the grip weights, including the approach
  // and release. The instantaneous string offset vanishes on return.
  const brace = sum(({ among, turn }) =>
    among && turn !== undefined && bends.has(among[turn]) ? 1 : 0,
  )
  const sway = (k: number) => sum(({ sways }) => sways?.[k])
  // How much of a chord it holds, or of the grips it is between.
  const chord = sum(({ motions, fingers }) =>
    Number(new Set(motions.map(({ s }) => fingers[s])).size > 1),
  )
  // How much of a line of single notes it plays.
  const line = sum((hold) => Number(inLine(hold)))
  // With nothing to hold it falls open. Each finger is more bent than the one before it,
  // the little one hangs a little apart, and the one that plays next stays the lowest.
  const rests = plan.reduce(
    (sum, { weight, rests = 0 }) => sum + weight * rests,
    0,
  )
  const settled = (wait: Waiting, k: number, drifts: number) => {
    const near = plan.reduce(
      (sum, { weight, nears }) =>
        sum + weight * (nears?.[(k + 1) as Finger] ?? 0),
      0,
    )
    // They sag a little, and never as far as the string under them, which may ring.
    const loose = rests * (1 - 0.7 * near)
    // They open from the effort of the change, and find themselves new places.
    const tense = drifts * sum((hold) => hold.tense?.[k])
    // One that is about to play has its place already.
    const found = drifts * (1 - near) * sum((hold) => hold.finds?.[k + 1])
    // One beside a finger that presses is tied to it, and between two of them to both.
    const tied = sum(({ fingers = {} }) => {
      const busy = Object.values(fingers).map(Number)
      return (Number(busy.includes(k)) + Number(busy.includes(k + 2))) / 2
    })
    const lifts =
      (1 - 0.4 * tied) * (drifts * sway(2 * k) + 0.5 * tense) + 0.8 * found
    // One that is held high comes down furthest once the chord is there.
    const down =
      (2 + 3 * rests) * near +
      (0.7 + 0.4 * Math.max(0, wait.up - 5.5)) * sway(11)
    // Nor do they rise further than a finger that waits is held. One that has come down
    // over its string goes on moving there.
    const within = (way: number, room: number) =>
      (way * room) / Math.hypot(way, room, 1e-6)
    const sinks = within(down, Math.max(0.01, wait.up - 3.5 - rests))
    const left = wait.up - sinks
    const lower =
      sinks - within(lifts, Math.max(0.01, lifts < 0 ? left - 3.5 : 8.1 - left))
    wait.up += loose * loosely.up[k] - lower
    wait.base.flex += lower / 75
    const side = drifts * sway(2 * k + 1)
    wait.base.side +=
      0.02 * (1 - 0.7 * near * (1 - rests)) * side +
      0.03 * found +
      loose * loosely.side[k]
    const falls = 0.8 * rests * (loosely.bend[k] - wait.bend[0])
    // One that rises folds a little, so that it does not point up.
    const curl =
      0.01 * (side + 1.5 * sway(11)) -
      0.05 * tense +
      Math.max(0, -lower) / 45 +
      falls
    wait.bend[0] += curl
    wait.bend[1] += coupling * curl
    return wait
  }
  const calm = waits.map(({ base, bend, up }, k) =>
    settled({ base: { ...base }, bend: [...bend], up }, k, 0),
  )
  waits.forEach((wait, k) => settled(wait, k, 1))
  center.z += plan.reduce(
    (sum, { weight, short = 0 }) => sum + weight * short,
    0,
  )
  // The arm behind it is never still either. It rocks the hand about the fingertips.
  const about = V()
  for (const { motions, weight } of plan)
    for (const { s, fret } of motions)
      about.addScaledVector(
        vv(7.3 * (3.5 - s), 4, o.spec.scale * (1 - 2 ** (-fret / 12)) - 5),
        weight / motions.length,
      )
  // In a line of single notes it answers to every one of them as well. The deeper the neck
  // sits in the hand the less it can. The root of the index usually hangs 4 to 20 mm below
  // the board, and at 38 mm the hand is wedged.
  const root = () =>
    anatomy().rest[1][0].clone().applyQuaternion(turn).add(center)
  const side = root().y
  const turns = smooth((side + 38) / 16)
  const rock = new T.Quaternion().setFromEuler(
    new T.Euler(
      0.0075 * roams * sway(8) + turns * answers[0],
      0.0084 * roams * sway(9) + turns * answers[1],
      0.005 * sway(12) + turns * answers[2],
    ),
  )
  center.sub(about).applyQuaternion(rock).add(about)
  turn.premultiply(rock)
  // That root rests on the edge of the board and never sinks below its place.
  center.y += rises.much * over(side - root().y + turns * answers[3], 0.3)
  center.x += rises.much * turns * answers[4]
  const thumb = sum((hold) => hold.finds?.[0]) * (1 - above)
  rest.z += 0.85 * sway(10) * roams + 2 * thumb
  rest.turn += 0.012 * sway(10) * (1 - above) * roams + 0.02 * thumb
  const basis = new T.Matrix4().makeRotationFromQuaternion(turn)
  used.forEach((a, n) => {
    for (const b of used.slice(n + 1))
      center.addScaledVector(detour(outside(o), a.g, b.g), 4 * a.w * b.w)
  })
  // The arm leads a shift. The wrist sets off and gets there first, and the hand turns
  // about its knuckles after it.
  const goes = plan.reduce((sum, hold) => {
    const more = (hold.soon ?? hold.weight) - hold.weight
    return Math.abs(more) > 1e-4 ? sum + more * home(hold).z : sum
  }, 0)
  if (Math.abs(goes) > 1) {
    const about = V()
    const palm = transform(V(), center, basis)
    for (const i of [1, 2, 3, 4])
      about.addScaledVector(
        anatomy().rest[i][0].clone().applyMatrix4(palm),
        0.25,
      )
    // Fingers still on their strings would twist at the knuckle, so they go first.
    const down = Math.max(0, ...[...press.values()].map((g) => g.amount))
    const free = smooth((0.8 - down) / 0.6)
    const lead =
      0.06 *
      free *
      Math.tanh(over(Math.abs(goes) - 4, 2) / 15) *
      Math.sign(goes)
    const swing = new T.Quaternion().setFromAxisAngle(vv(0, 1, 0), -lead)
    center.sub(about).applyQuaternion(swing).add(about)
    turn.premultiply(swing)
    basis.makeRotationFromQuaternion(turn)
  }
  // A finger in the air travels with the hand, over the place it left or the
  // place it is going to, and settles on the string as the hand arrives.
  // `stays` is how much of the plan still has the finger where it is.
  const stays = new Map<number, number>()
  const latest = plan.findLastIndex((hold) => hold.weight > 0)
  for (const [i, g] of press) {
    const near = plan.map((hold) =>
      notesOf(hold).reduce((most, { fret, finger }) => {
        if (finger !== i) return most
        const z = o.spec.scale * (1 - 2 ** (-fret / 12)) - 5
        // More than about a centimetre away it is another place altogether.
        return Math.max(most, 1.01 / (1 + ((z - g.at.z) / 6) ** 8) - 0.01)
      }, 0),
    )
    const share = plan.reduce((sum, { weight }, n) => sum + weight * near[n], 0)
    const kept = contact.get(digits[i])?.kept ?? 0
    if (near.some(Boolean))
      stays.set(i, lerp(smooth((share + 0.5) / 1.1), 1, kept))
    // One that kept its note goes with the hand as well, once it has left the string.
    const on = kept * smooth(g.amount / 0.9)
    if (g.amount >= 1 || !g.amount || on >= 1) continue
    // It sets out for a grip the palm has not turned to yet, and the grip it leaves
    // fades out of the plan before it is home. One hands over to the other.
    const next = near.findIndex((v, n) => n >= latest && v > 0.5)
    const early = 0.02 * over(1 - 10 * share, 0.2)
    const own = V()
    let sum = 0
    plan.forEach((hold, n) => {
      const w = hold.weight * near[n] + (n === next ? early : 0)
      if (!w) return
      own.addScaledVector(home(hold), w)
      sum += w
    })
    if (!sum) continue
    const along = (1 - on) * (1 - g.amount ** 2) * smooth(sum / 0.004)
    g.at.addScaledVector(center.clone().sub(own.divideScalar(sum)), along)
  }
  // The whole hand helps to bend a string, and comes back as the finger lifts. The thumb
  // stays where it is and the hand rolls about it. Halfway through a change the strings
  // are those of the next grip.
  const bending = strings.filter((r) => r.finger && r.offset)
  const change = o.transition?.amount
  const pushes = change === undefined ? 1 : smooth(Math.abs(2 * change - 1))
  // Behind the neck, that is. Out over the body there is nothing to turn about.
  const holds = 1 - smooth(3 * above)
  // With the neck deep in the hand it turns about the root of the index, which rests on
  // the edge of the board there.
  const spot = behindNeck(
    o,
    rest.z / Math.max(1 - above, 0.5),
    0,
    rest.turn,
    rest.rise,
  ).at
  const knuckle = anatomy()
    .rest[1][0].clone()
    .applyMatrix4(transform(V(), center, basis.clone()))
  spot.lerp(knuckle, rest.hooks)
  // A finger that holds another string keeps the hand where it is, and most of the bend is
  // left to the one that pushes.
  const others = strings.filter((r) => r.finger && !r.offset)
  const tied = Math.max(
    0,
    ...others.map((r) => press.get(digits.indexOf(r.finger!))?.amount ?? 0),
  )
  const gives = 0.5 - 0.4 * tied
  for (const r of bending) {
    const g = press.get(digits.indexOf(r.finger!))
    if (!g) continue
    const way = (gives * r.offset * pushes * g.amount) / bending.length
    const from = wrist.clone().applyMatrix4(transform(V(), center, basis))
    const roll = rolled(g.at.clone().sub(spot), from.sub(spot), holds * way)
    center.sub(spot).applyQuaternion(roll).add(spot)
    center.x += (1 - holds) * way
    turn.premultiply(roll)
    basis.makeRotationFromQuaternion(turn)
  }
  // Between grips a finger can come up short. The palm goes with it, and so
  // does the thumb behind the neck.
  // Turn about the planted index knuckle so the shorter fingers
  // approach the board without pulling the index sideways.
  if (cradle > 0) {
    const pivot = anatomy()
      .rest[1][0].clone()
      .applyMatrix4(transform(V(), center, basis.clone()))
    // The reference rotation (radians) and translation (mm) fit the
    // rig's knuckle spacing. The normal thumb and elbow solves follow.
    const rot = new T.Quaternion().setFromEuler(
      new T.Euler(0.163 * cradle, -0.064 * cradle, 0.341 * cradle, 'ZYX'),
    )
    center
      .sub(pivot)
      .applyQuaternion(rot)
      .add(pivot)
      .addScaledVector(vv(-4.347, 2.409, 3.231), cradle)
    basis.premultiply(new T.Matrix4().makeRotationFromQuaternion(rot))
  }
  const planned = center.z
  const touching = [...press.values()].reduce(
    (n, g) => n + smooth(g.amount / 0.1),
    0,
  )
  // A shift is long as far as there is weight on hands far from the main one.
  const main = used.reduce((a, b) => (b.w > a.w ? b : a)).g.center.z
  const away = used.reduce(
    (n, { g, w }) => n + w * smooth((Math.abs(g.center.z - main) - 60) / 60),
    0,
  )
  const following = 0.25 * smooth(away / 0.15) * smooth(2 - touching)
  // Fingers that slide along to the next grip lead the hand. One that changes strings
  // on the way finds its own.
  const slides = (i: number, g: Press) =>
    g.amount >= 1 && o.transition ? (stays.get(i) ?? 1) : 0
  const led = Math.max(0, ...[...press].map(([i, g]) => slides(i, g)))
  const stayed = Math.max(0, ...[...contact.values()].map((g) => g.kept ?? 0))
  for (let pass = 0; pass < (stayed ? 7 : 5); pass++) {
    const palm = transform(V(), center, basis.clone())
    const pull = V()
    let sum = 1e-6
    for (const [i, g] of press) {
      // The hand leans toward a finger as it comes down, not back to one that is
      // about to let go.
      // In a line of single notes it starts sooner and does so gradually.
      const from = 0.4 - 0.3 * line
      // One that stays on its string while others play lets go of it as gradually. The one
      // that sounds has the last word.
      const { kept = 0, hop = 0 } = contact.get(digits[i]) ?? {}
      if (pass > 4 && !strings.some((r) => r.finger === digits[i])) continue
      const lands = lerp(
        smooth((g.amount - from) / (1 - 0.1 * line - from)),
        g.amount,
        kept,
      )
      // Five passes add up, so a finger that lets go pulls less in each of them.
      const eases = 1 - (1 - lands) ** (1 / (1 + (1 + 3 * kept) * line))
      const w =
        eases * (1 - g.flat) * (stays.get(i) ?? 1) * (pass > 4 ? stayed : 1)
      if (w < 1e-3) continue
      // There the hand makes for the place on the string all the way, and not for where the
      // finger is in the air.
      const down = lerp(lerp(g.amount, 1, line), 1, kept)
      const at = g.at.clone()
      at.y -= line * hop
      const goal = approach(i, palm, { ...g, at, amount: down })
      const joints = reachFor(i, palm, goal)
      limitKnuckle(joints.base, 0)
      // The palm goes less than half as far as it takes to keep the knuckle from rolling,
      // and the finger does the rest.
      keepLevel(joints.base, (0.4 + 0.5 * kept) * line, 0.08)
      // Nor does the knuckle bend back to its limit to stay on a string.
      joints.base.flex += line * over(-0.5 - joints.base.flex, 0.02)
      // In a long shift one finger left behind on its own draws the palm along before
      // it is spread to its limit. With others down the whole grip decides.
      const { side } = joints.base
      joints.base.side -=
        following * Math.sign(side) * over(Math.abs(side) - 0.3, 0.08)
      const { path, bones } = place(i, palm, joints)
      const short = goal.at.clone().sub(path[3]).sub(underside(i, bones[2]))
      const far = short.length()
      // On its way through the air it may lag a little. The palm does not chase it.
      // Pressing, it has arrived.
      const air = smooth((goal.at.y - 2) / 8)
      const flies = (1 - kept) * led * smooth((1 - g.amount) / 0.1)
      const lag = over(far - 1 - 2 * air - 6 * flies, 0.5 + 0.5 * line)
      const near = smooth((g.amount - 0.8) / 0.2) * (1 - air) * (1 - flies)
      const close = lerp(lerp(near, 1, line), 1, kept)
      const k = w * (lag + (far - lag) * close)
      pull.addScaledVector(short, (k * k) / Math.max(far, 1e-6))
      sum += k
    }
    // Once the hand turns into reach, let the fingers finish closing.
    // A full translation here would drag the planted index sideways.
    pull.divideScalar(sum)
    if (cradle) pull.multiplyScalar(1 - 0.686 * cradle)
    center.add(pull)
  }
  keepOut(outside(o), center, basis, used)
  // A short barre ends at the middle joint. Bearing a hammer on its
  // edge can roll the knuckle past its limit. Turn the palm around that
  // knuckle by the excess, keeping the pad and its flexion axis in place.
  const bar = press.get(1)
  // Recover the width in mm before the index started lifting.
  const span = bar && bar.flat ? bar.cover / bar.flat : 0
  // An independent stopped voice also locates the palm. Leave that
  // grip to the chord solver. Open bass strings do not pin a finger.
  const freePalm = bar?.flat
    ? sum(({ motions, fingers }) => {
        let digit: Finger | undefined
        for (const { s } of motions) {
          if (!fingers[s]) continue
          if (digit && digit !== fingers[s]) return 0
          digit = fingers[s]
        }
        return 1
      })
    : 0
  const shortBar = bar
    ? freePalm *
      bar.flat *
      bar.amount *
      smooth((span - 10) / 4) *
      smooth((32 - span) / 6)
    : 0
  if (shortBar && bar) {
    const palm = transform(V(), center, basis.clone())
    const { base } = reachFor(1, palm, bar)
    const side = base.side
    keepLevel(base, 1)
    const by = (side - base.side) * smooth(shortBar)
    if (by) {
      const { hinge, pad, rest } = frame(1)
      const axis = pad
        .clone()
        .applyAxisAngle(hinge[0], base.flex)
        .transformDirection(basis)
      const pivot = rest[0].clone().applyMatrix4(palm)
      const turn = new T.Quaternion().setFromAxisAngle(axis, by)
      center.sub(pivot).applyQuaternion(turn).add(pivot)
      basis.premultiply(new T.Matrix4().makeRotationFromQuaternion(turn))
    }
  }
  const pulled = center.z - planned
  const settle = (center: Vec, basis: T.Matrix4) => {
    basis.premultiply(
      new T.Matrix4().makeRotationFromQuaternion(rotation(hand.rotation)),
    )
    if (hand.origin) center.copy(V(hand.origin))
    center.add(V(hand.offset))
    if (hand.wrist) {
      // A wrist target tilts the metacarpals as a unit and keeps the wrist
      // seam closed.
      const reach = center.clone().sub(V(hand.wrist))
      if (reach.lengthSq() > 0.01) {
        const from = unit(wrist.clone().transformDirection(basis).negate())
        basis
          .premultiply(
            new T.Matrix4().makeRotationFromQuaternion(
              new T.Quaternion().setFromUnitVectors(from, unit(reach.clone())),
            ),
          )
          .scale(vv(reach.length() / wrist.length(), 1, 1))
      }
    }
    return transform(V(), center, basis.clone())
  }
  const palm = settle(center, basis)
  const wristAt = wrist.clone().applyMatrix4(palm)
  // The arm goes from grip to grip at its own pace. Weightless, it keeps step with the hand.
  // So it does for a chord that is only shown.
  const heading = () => {
    if (o.arm && !o.arm.length) return
    if (hand.origin || hand.offset || hand.rotation || hand.wrist) return
    const own = Math.min(1, o.arm ? (o.physics?.inertia ?? 1) : 0)
    const goal = V()
    if (own < 1)
      for (const { g, w } of used)
        goal.addScaledVector(elbowOf(o, g).elbow, (1 - own) * w)
    if (own)
      for (const hold of o.arm! as Rested[])
        for (const { motions, round, part } of gripsIn(o, hold)) {
          const at = begun(still, hold)
          const g = handFor(at, { ...hold, motions }, round)
          const { elbow, aside } = elbowOf(at, g),
            w = own * hold.weight * part
          // Carry a sustained reach from the shoulder. Use the arm's
          // weights so a hammer or a lift cannot bounce the shoulder.
          if (g.at.raised && hold.settledIn && !o.rig?.body?.origin)
            shoulderLift += w * hold.settledIn * smooth((215 - g.at.z) / 160)
          goal
            .addScaledVector(elbow, w)
            .addScaledVector(aside, w * (hold.sways?.[9] ?? 0))
        }
    return goal
  }
  const goal = heading()
  const { direction, report: armReport } = arm(wristAt, goal)
  const beside = V().setFromMatrixColumn(basis, 1)
  const bones = [
    palm,
    transform(wrist, wristAt, axes(direction.clone().negate(), beside, 1)),
  ]
  const report: HandReport = {
    ...armReport,
    origin: pt(center),
    wrist: pt(wristAt),
    arm: pt(wristAt.clone().addScaledVector(direction, 120)),
    fingers: {} as HandReport['fingers'],
  }
  const inverse = palm.clone().invert()
  const reach = (i: number, g: Press) => reachFor(i, palm, g)
  const clear = outside(o)
  const busy = new Map<number, Joints<Knuckle>>()
  for (const [i, g] of press) busy.set(i, reach(i, g))
  const solved = digits.map((name, i) => {
    const cfg: DigitPose = hand.fingers?.[name] ?? {}
    const authored =
      cfg.curl || cfg.target || cfg.offset || cfg.lift || cfg.spread
    const loose = authored ? 0 : 1 - (press.get(i)?.amount ?? 0)
    return { i, name, cfg, loose, joints: solveDigit(i, cfg) }
  })
  const free = solved.filter((d) => !d.cfg.joints)
  // Keep the free fingers curved while the index bears the load. Let
  // the base turn back so the tips still clear the ringing strings.
  if (shortBar)
    for (const { i, loose, joints } of free) {
      if (i < 2 || !loose) continue
      const curl =
        shortBar *
        loose *
        over([0, 0, 1.14, 1.2, 1.05][i] - joints.bend[0], 0.07)
      joints.bend[0] += curl
      joints.bend[1] += curl * coupling
      ;(joints.base as Knuckle).flex -= curl * 0.52
    }
  // A finger just over its string or just off it can still give way to the others.
  makeRoom(
    free.map((d) => ({ ...d, loose: 1 - (1 - d.loose) ** 4 })),
    0,
  )
  besideFolded(free)
  // Stepping aside swings a waiting finger down again.
  // Up by the body there is no room for them over the board.
  const brim = (z: number) =>
    neckAt(o, z).half + 3.5 + 30 * smooth((z - 300) / 30)
  for (const d of free) {
    const { i, loose } = d
    if (!i || !loose) continue
    const up = waits[i - 1].up + 3 * (1 - space)
    d.joints = aloft(
      i,
      palm,
      clear,
      d.joints as Joints<Knuckle>,
      up,
      loose,
      brim,
      line,
    )
  }
  together(free, chord, line)
  keepBeside(free)
  if (rises.much) for (const d of free) if (d.i > 1 && d.loose) rise(d)
  // Leaning back in a line of single notes, the index comes to rest against the middle
  // finger. Their flesh gives by 6 to 7 mm there.
  const [index, middle] = [1, 2].map((n) => free.find((d) => d.i === n))
  if (line && index?.loose && middle)
    for (let pass = 0; pass < 2; pass++) {
      const [a, b] = [index, middle].map((d) => pose(d.i, d.joints).points)
      const { gap } = clearance(1, a, 2, b, false)
      ;(index.joints.base as Knuckle).side +=
        (line * index.loose * over(-6.5 - gap, 0.3)) / 70
    }
  const ring = free.find((d) => d.i === 3)
  const little = free.find((d) => d.i === 4)
  if (ring?.loose && middle && !middle.loose) {
    // Let the idle ring finger follow the middle one's bend. Counter
    // rotate at the knuckle so the pad stays close to playing height.
    const base = ring.joints.base as Knuckle
    const { bend } = ring.joints
    const gap = bend[0] - middle.joints.bend[0]
    const by = Math.sign(gap) * over(Math.abs(gap) - 0.37, 0.04) * ring.loose
    bend[0] -= by
    bend[1] -= by * coupling
    base.flex += by * 0.82
    if (little && little.loose < 1) {
      // Pinned between two playing fingers, it can only give way upward.
      const a = pose(3, ring.joints).points
      const b = pose(2, middle.joints).points
      const { turn } = clearance(3, a, 2, b)
      base.flex -=
        0.46 * over(turn - 0.01, 0.04) * ring.loose * (1 - little.loose)
    }
    if (little?.loose) {
      // When both are free, keep the shorter finger curled at the middle
      // joint without also tucking the tip in against the string.
      const curl =
        over(0.56 - little.joints.bend[0], 0.035) * little.loose * ring.loose
      little.joints.bend[0] += curl
      ;(little.joints.base as Knuckle).flex -= curl * 0.55
    }
  }
  // On its way through the air nothing holds a finger rolled.
  for (const { i, joints, loose } of free)
    if (i && loose)
      keepLevel(joints.base as Knuckle, line * smooth(loose / 0.1))
  for (const { i, name, cfg, joints } of solved) {
    const placed = cfg.joints
      ? follow(
          i,
          palm,
          cfg.joints.map((p) => V(p)),
        )
      : place(i, palm, joints)
    if (cfg.twist && i) rollLinks(placed.bones, placed.path, cfg.twist * degree)
    bones.push(...placed.bones)
    report.fingers[name] = placed.path.map(pt) as [Point, Point, Point, Point]
  }
  return { report, bones, goal, shoulderLift, brace }

  // The drift takes no finger further from the next one than a hand holds them. The less
  // room the two have left without it, the less of it they get. In a stretch that is wider
  // than that anyway there is nothing to keep.
  function keepBeside(hand: typeof free) {
    const most = 30
    const row = (hand: typeof free) =>
      [1, 2, 3, 4].map((i) => {
        const d = hand.find((d) => d.i === i)
        return d && pose(i, d.joints).points
      })
    const pairs = [0, 1, 2].flatMap((k) => [1, 3].map((n) => ({ k, n })))
    const now = row(hand)
    const way = (points: typeof now, k: number, n: number) => {
      const [a, b] = [points[k], points[k + 1]]
      return a && b ? a[n].clone().sub(b[n]) : V()
    }
    const wide = pairs.map(({ k, n }) =>
      smooth((way(now, k, n).length() - 25) / 3),
    )
    if (!Math.max(...wide)) return
    // The same hand without its drift, found in the same steps.
    const drifting = waits.splice(0, 4, ...calm)
    const still = hand.map((d) => {
      const { base, bend } = solveDigit(d.i, d.cfg)
      return { ...d, joints: { base: { ...base }, bend: [...bend] } as Joints }
    })
    makeRoom(
      still.map((d) => ({ ...d, loose: 1 - (1 - d.loose) ** 4 })),
      0,
    )
    besideFolded(still)
    for (const d of still) {
      const { i, loose } = d
      if (!i || !loose) continue
      const up = calm[i - 1].up + 3 * (1 - space)
      d.joints = aloft(
        i,
        palm,
        clear,
        d.joints as Joints<Knuckle>,
        up,
        loose,
        brim,
        line,
      )
    }
    together(still, chord, line)
    waits.splice(0, 4, ...drifting)
    const then = row(still)
    const less = [0, 0, 0, 0]
    pairs.forEach(({ k, n }, p) => {
      const was = way(then, k, n).length()
      // Where the grip itself fills the room, the last half millimetre goes softly.
      const room = 0.5 + over(most - was, 0.5)
      // What brings them closer costs no room.
      const goes = Math.max(0, way(now, k, n).length() - was)
      const keeps = wide[p] * (1 - smooth((was - 32) / 4))
      const lost = keeps * (1 - room / Math.hypot(room ** 2, goes ** 2) ** 0.5)
      for (const m of [k, k + 1]) less[m] = Math.max(less[m], lost)
    })
    for (const [n, { i, loose, joints }] of hand.entries()) {
      if (!i || !loose) continue
      const to = still[n].joints as Joints<Knuckle>
      const { base, bend } = joints as Joints<Knuckle>
      base.flex = lerp(base.flex, to.base.flex, less[i - 1])
      base.side = lerp(base.side, to.base.side, less[i - 1])
      joints.bend = [
        lerp(bend[0], to.bend[0], less[i - 1]),
        lerp(bend[1], to.bend[1], less[i - 1]),
      ]
    }
  }
  // Up and down with the notes, as far for every finger wherever the hand is. Where there is
  // no room over it, all of it happens that much lower.
  function rise({ i, joints, loose }: (typeof free)[number]) {
    const base = joints.base as Knuckle
    const tip = (flex: number, side: number) =>
      pose(i, {
        base: { flex: base.flex + flex, side: base.side + side },
        bend: joints.bend,
      }).points[3].applyMatrix4(palm)
    // The knuckle lifts it straight up, whichever way the finger points.
    const from = tip(0, 0)
    const turns = () => {
      const now = tip(0, 0)
      const [bends, spreads] = [tip(0.01, 0), tip(0, 0.01)].map((p) =>
        p.sub(now).multiplyScalar(100),
      )
      const both = bends.y * spreads.z - bends.z * spreads.y
      return { now, bends, spreads, both }
    }
    const { bends, spreads, both } = turns()
    if (Math.abs(both) < 500) return
    // Nor further out past the edge of the board, on its way up.
    const out = (bends.x * spreads.z - spreads.x * bends.z) / both
    const { half } = neckAt(o, from.z)
    const room = Math.min(
      17 - from.y,
      (base.flex - back.most) * Math.abs(both / spreads.z),
      out > 0.05 ? (half + 4 - from.x) / out : Infinity,
    )
    // Never down to the string under it, which may ring. It waits toward the middle between
    // the two, so that it can go both ways, and only slows down near the ends.
    const least = from.y - 8.7
    const span = Math.max(0.01, (room + least) / 2)
    const mid = (room - least) / 2
    const way = (rises.tips[i - 1] - 0.1 * mid) / span
    const up = mid + (span * way) / Math.cbrt(1 + Math.abs(way) ** 3)
    const to = from.clone()
    to.y += loose * (rises.much * up - rises.palm)
    const wide = Math.max(Math.abs(base.side), 0.42)
    for (let n = 0; n < 2; n++) {
      const { now, bends, spreads, both } = turns()
      const y = to.y - now.y,
        z = to.z - now.z
      base.flex += (y * spreads.z - z * spreads.y) / both
      base.side = T.MathUtils.clamp(
        base.side + (z * bends.y - y * bends.z) / both,
        -wide,
        wide,
      )
    }
  }
  function wait(i: number): Joints<Knuckle> {
    const { base, bend } = waits[i - 1]
    return { base: { ...base }, bend: [...bend] }
  }
  // The pad leaves for the string from wherever it was waiting. A barre lets go
  // from the side it lies on up onto the fingertip.
  function approach(i: number, palm: T.Matrix4, g: Press): Press {
    if (!i) return g
    const { bones, path } = place(i, palm, wait(i))
    const at = g.at.clone()
    let { flat } = g
    if (g.amount < 1) {
      at.lerpVectors(path[3].add(underside(i, bones[2])), g.at, g.amount)
      flat *= g.amount
    }
    // Once it lifts, it never stretches out straight after a string that the hand
    // is leaving. It sets off from exactly where it waited.
    const air =
      Math.max(smooth((at.y - 3) / 9), 1 - g.amount ** lerp(8, 3, line)) *
      smooth(g.amount / 0.4)
    if (air) {
      const reach = at.clone().sub(path[0])
      const far = reach.length()
      const long = 0.9 * lengths(anatomy().rest[i]).reduce((a, b) => a + b)
      at.addScaledVector(reach, (-air * over(far - long, 5)) / far)
      // Nor does it go straight to pass high over a string. It keeps some of its curve
      // and passes a little closer.
      const { bend, base } = reachFor(i, palm, {
        ...g,
        at,
        flat,
      }) as Joints<Knuckle>
      const curve = bend[0] + air * over(relaxed - bend[0], 0.2)
      const chord = (by: number) => {
        const { points } = pose(i, { base, bend: [by, by * coupling] })
        return points[3].distanceTo(points[0])
      }
      at.addScaledVector(
        at.clone().sub(path[0]),
        chord(curve) / chord(bend[0]) - 1,
      )
    }
    return { ...g, at, flat }
  }
  function solveDigit(i: number, cfg: DigitPose): Joints {
    const twist = (cfg.twist ?? 0) * degree
    if (cfg.curl) {
      const [flex, middle, end] = cfg.curl.map((a) => a * degree)
      const side = (cfg.spread ?? 0) * degree
      if (i) return { base: { flex, side: -side }, bend: [middle, end] }
      // The neck decides where the thumb starts from.
      return { base: held.base, bend: [middle, end] }
    }
    const g = press.get(i)
    let joints: Joints
    if (!i) {
      joints = held
      if (holds > 0) {
        // Behind the neck the thumb stays on the wood while the palm moves.
        const share = 1 / (1 - above)
        const along = rest.z * share + pulled * (1 - 0.7 * brace)
        const place = behindNeck(
          o,
          along,
          0,
          rest.turn * share,
          rest.rise * share,
        )
        const on = layThumb(
          palm,
          place,
          rest.ip * share,
          twist,
          // Blending several fully hooked grips can sum to 1 + epsilon.
          // Keep the hook fraction in range before shaping the thumb pad.
          T.MathUtils.clamp(rest.hooks * share, 0, 1),
        )
        const free = smooth(3 * above)
        joints = {
          base: {
            along: on.base.along.lerp(held.base.along, free).normalize(),
            twist: on.base.twist + (held.base.twist - on.base.twist) * free,
          },
          bend: [
            on.bend[0] + (held.bend[0] - on.bend[0]) * free,
            on.bend[1] + (held.bend[1] - on.bend[1]) * free,
          ],
        }
      }
    } else if (g && g.amount >= 1 && g.at.y < 3) joints = busy.get(i)!
    else {
      joints = wait(i)
      if (g) joints = reach(i, approach(i, palm, g))
    }
    if (cfg.target || cfg.offset || cfg.lift || cfg.spread) {
      const { path } = place(i, palm, joints)
      const tip = cfg.target ? V(cfg.target) : path[3]
      tip.add(V(cfg.offset))
      if (cfg.target || !g) tip.y += cfg.lift ?? 0
      if (cfg.spread)
        tip
          .sub(path[0])
          .applyAxisAngle(
            V().setFromMatrixColumn(palm, 2).normalize(),
            cfg.spread * degree,
          )
          .add(path[0])
      tip.applyMatrix4(inverse)
      joints = i
        ? reachFinger(i, tip, coupling)
        : reachThumb(tip, { ip: 0.12, twist })
    }
    return joints
  }
}
