import { smooth } from '../performance.ts'
import * as T from 'three/webgpu'
import { rig } from './assets/rig.ts'
import { anatomy } from './bind.ts'
import { unit, up, type Vec } from './math.ts'

// A digit is a mechanism, not a curve. The base turns in its socket and never
// leaves it. The two outer joints are hinges about the axes authored in
// Blender. Everything here is in the bind space of the palm, in millimetres
// and radians away from the rest pose. Carry the result by the palm matrix.
export type Saddle = { along: Vec; twist: number }
export type Knuckle = { flex: number; side: number }
// `lift` is for the thumb alone, whose middle joint also gives a few degrees sideways.
export type Joints<B = Saddle | Knuckle> = {
  base: B
  bend: [number, number]
  lift?: number
}

function measure(i: number) {
  const rest = anatomy().rest[i]
  const hinge = rig.hinge[i].map((h) => new T.Vector3(...h))
  const link = [0, 1, 2].map((j) => rest[j + 1].clone().sub(rest[j]))
  const along = link[0].clone().normalize()
  const lift = hinge[1].clone().cross(link[1]).normalize()
  return { rest, hinge, link, along, lift, pad: hinge[0].clone().cross(along) }
}
const frames: ReturnType<typeof measure>[] = []
export const frame = (i: number) => (frames[i] ??= measure(i))
export const tipHinge = (i: number) => frame(i).hinge[2].clone()
const about = (axis: Vec, angle: number, out = new T.Quaternion()) =>
  out.setFromAxisAngle(axis, angle)
const second = new T.Quaternion()
function baseTurn(i: number, base: Saddle | Knuckle, out?: T.Quaternion) {
  const { hinge, along, pad } = frame(i)
  if ('along' in base)
    return about(base.along, base.twist, out).multiply(
      second.setFromUnitVectors(along, base.along),
    )
  // The flexion axis belongs to the palm. Spread happens inside it.
  return about(hinge[0], base.flex, out).multiply(about(pad, base.side, second))
}
export function pose(i: number, { base, bend, lift = 0 }: Joints) {
  const { rest, hinge, link, lift: beside } = frame(i)
  const turn = baseTurn(i, base)
  const points = [rest[0].clone()]
  const bones: T.Matrix4[] = []
  for (let j = 0; j < 3; j++) {
    if (j) turn.multiply(about(hinge[j], bend[j - 1]))
    if (j === 1 && lift) turn.multiply(about(beside, lift))
    const m = new T.Matrix4().makeRotationFromQuaternion(turn)
    m.setPosition(points[j].clone().sub(rest[j].clone().applyQuaternion(turn)))
    bones.push(m)
    points.push(points[j].clone().add(link[j].clone().applyQuaternion(turn)))
  }
  return { bones, points }
}
// Ease into a stop. A hard clamp is a visible click at speed. Inside the last
// `width` before either end the response fades out and never passes the end.
export function limitSoft(x: number, min: number, max: number, width: number) {
  if (x > max - width)
    return max - width + width * Math.tanh((x - max + width) / width)
  if (x < min + width)
    return min + width - width * Math.tanh((min + width - x) / width)
  return x
}
const curlMax = 1.95
// Distance alone decides the curl. The end joint follows the middle one, as
// it does when the tendons are not loaded. The knuckle then aims the finger.
// `give` turns the end joint by a further fixed amount. Pressed `flat` across the
// strings, the middle joint may straighten all the way.
export function reachFinger(
  i: number,
  target: Vec,
  ratio: number,
  give = 0,
  flat = 0,
): Joints<Knuckle> {
  const { rest, hinge, link, along, pad } = frame(i)
  const [a, b, c] = link.map((l) => l.length())
  const sum = a + b + c
  const span = (k: number) =>
    Math.sqrt(
      a * a +
        b * b +
        c * c +
        2 *
          (a * b * Math.cos(k) +
            b * c * Math.cos(k * ratio + give) +
            a * c * Math.cos(k * (1 + ratio) + give)),
    )
  // With the end joint bent back, a finger is longest when the middle joint
  // bends a little too. Below that bend it only gets shorter again.
  const k1 = 1 + ratio
  const straight =
    (1 - flat) *
    Math.max(
      0,
      (-give * c * (b * ratio + a * k1)) /
        (a * b + b * c * ratio * ratio + a * c * k1 * k1),
    )
  const longest = T.MathUtils.lerp(give < 0 ? span(straight) : sum, sum, flat)
  const goal = target.clone().sub(rest[0])
  const r = limitSoft(
    goal.length(),
    span(curlMax),
    longest * 0.9992,
    sum * 0.0075,
  )
  let low = straight,
    high = curlMax
  for (let n = 0; n < 34; n++) {
    const k = (low + high) / 2
    if (span(k) > r) low = k
    else high = k
  }
  const bend: [number, number] = [low, low * ratio + give]
  const turn = about(hinge[1], bend[0])
  const tip = link[0].clone().add(link[1].clone().applyQuaternion(turn))
  tip.add(
    link[2].clone().applyQuaternion(turn.multiply(about(hinge[2], bend[1]))),
  )
  goal.setLength(tip.length())
  const [x, y, z] = [along, hinge[0], pad].map((n) => tip.dot(n))
  const [u, v, w] = [along, hinge[0], pad].map((n) => goal.dot(n))
  // Spread moves the tip against the flexion axis, flexion moves it about it.
  const level = Math.hypot(x, y)
  const side =
    Math.asin(T.MathUtils.clamp(-v / level, -1, 1)) + Math.atan2(y, x)
  const ahead = x * Math.cos(side) + y * Math.sin(side)
  return { base: { flex: Math.atan2(w, u) - Math.atan2(z, ahead), side }, bend }
}
// A finger that lies across the strings. Its last segment is level, so the
// other two only have to bring the end joint to the right place. `u` runs out
// from the knuckle and `s` toward the palm, both to the tip, and `level` is the
// direction of the strings in that plane.
// The end joint gives backwards under load.
export const yieldMin = -0.208,
  yieldMax = 0.75
// How far a finger has to turn in its own plane to lie level. `rise` is how
// much it points up now and `face` how squarely its pad looks down. A finger
// rolled on its side has no such turn, so the answer fades out there.
export const levelTurn = (rise: number, face: number) =>
  Math.atan2(rise, 0.5 * (face + 0.45 + Math.hypot(face - 0.45, 0.2)))
export function lieFlat(links: number[], u: number, s: number, level: number) {
  const [a, b, c] = links
  const x = u - c * Math.cos(level),
    y = s - c * Math.sin(level)
  const d = Math.hypot(x, y)
  const full = a + b
  const near = limitSoft(d, full * 0.3, full * 0.9995, full * 0.004)
  const middle = Math.acos((near * near - a * a - b * b) / (2 * a * b))
  const flex =
    Math.atan2(y, x) -
    Math.atan2(b * Math.sin(middle), a + b * Math.cos(middle))
  return { flex, middle, end: level - flex - middle, taut: d / full }
}
function lying(i: number, target: Vec, over: Vec, tilt: number) {
  const { rest, hinge, link, along, pad } = frame(i)
  const goal = target.clone().sub(rest[0])
  const u = goal.dot(along),
    v = goal.dot(hinge[0])
  const flat = Math.hypot(u, v)
  const rise = (over.dot(along) * u + over.dot(hinge[0]) * v) / flat
  const { end } = lieFlat(
    link.map((l) => l.length()),
    flat,
    goal.dot(pad),
    levelTurn(rise, -over.dot(pad)) + tilt,
  )
  return limitSoft(end, yieldMin, yieldMax, 0.04)
}
// The axis a fingertip travels along when the knuckle spreads, and the part of
// the reach that lies along the finger for a given fold.
export const sideways = (i: number, fold: number) => ({
  axis: frame(i).hinge[0],
  flat: fold + 0.06,
})
// The two outer links of a thumb whose last joint is bent by `ip`.
const outer = new T.Vector3()
const [turned, aimed] = [new T.Quaternion(), new T.Quaternion()]
const outerLinks = (ip: number, lift = 0) => {
  const { hinge, link, lift: beside } = frame(0)
  outer
    .copy(link[2])
    .applyQuaternion(about(hinge[2], ip, turned))
    .add(link[1])
  return lift ? outer.applyQuaternion(about(beside, lift, turned)) : outer
}
const square = new T.Vector3()
/** How far its middle joint folds, so that it ends this `far` from the saddle. */
export function thumbFold(far: number, ip: number, lift = 0) {
  const { hinge, link } = frame(0)
  const [h, first] = [hinge[1], link[0]]
  outerLinks(ip, lift)
  const still = first.dot(h) * outer.dot(h)
  const even = first.dot(outer) - still
  const odd = first.dot(square.copy(h).cross(outer))
  const swing = Math.hypot(even, odd)
  const squares = first.lengthSq() + outer.lengthSq()
  const longest = Math.sqrt(squares + 2 * (still + swing))
  const r = limitSoft(far, longest * 0.55, longest * 0.9995, longest * 0.006)
  const cosine = ((r * r - squares) / 2 - still) / swing
  return Math.atan2(odd, even) + Math.acos(T.MathUtils.clamp(cosine, -1, 1))
}
// The thumb has a spare freedom at each end. The caller shapes the end joint
// and the roll of the saddle. The middle joint takes up the distance and the
// saddle aims, so nothing has to slide in the palm.
type Thumb = { ip: number; twist: number; lift?: number }
const [goal, from, at] = [0, 1, 2].map(() => new T.Vector3())
export function reachThumb(
  target: Vec,
  { ip, twist, lift }: Thumb,
  mcp = thumbFold(target.distanceTo(frame(0).rest[0]), ip, lift),
): Joints<Saddle> {
  const { rest, hinge, link, along } = frame(0)
  from
    .copy(outerLinks(ip, lift))
    .applyQuaternion(about(hinge[1], mcp, turned))
    .add(link[0])
    .normalize()
  const aim = unit(goal.subVectors(target, rest[0]))
  // Roll is measured about the metacarpal, which is not on the line of
  // reach. Correct the aim until both agree. Each pass gains about a digit.
  const base = {
    along: along.clone().applyQuaternion(aimed.setFromUnitVectors(from, aim)),
    twist,
  }
  for (let n = 0; n < 8; n++) {
    at.copy(from).applyQuaternion(baseTurn(0, base, turned))
    base.along.applyQuaternion(aimed.setFromUnitVectors(at, aim)).normalize()
  }
  return { base, bend: [mcp, ip], ...(lift && { lift }) }
}
// A bare thumb swings, and the flesh at its root by the wrist hardly moves. On film the
// middle joint goes about a sixth as far as the tip, across the strings and up from them.
// So the thumb turns in that joint, and where the tip is decides how: a little back on the
// way out to the bass, a little forward toward the treble. The reach follows, and the
// contact slides along the string for it. The other way round it folds up near the wrist:
// almost straight, a millimetre less is ten degrees more.
//
// Where the tip is on string 5, in the palm, and the roll of the saddle there.
const middle = { tip: new T.Vector3(10.7, -46, -64), twist: 0.3 }
let swinging: { axis: Vec; from: Vec; high: number } | undefined
function swingPlane() {
  if (swinging) return swinging
  const { rest, hinge } = frame(0)
  const { base } = reachThumb(middle.tip, { ip: 0, twist: middle.twist })
  const axis = hinge[1].clone().applyQuaternion(baseTurn(0, base))
  const reach = middle.tip.clone().sub(rest[0])
  const high = Math.asin(reach.dot(axis) / reach.length())
  return (swinging = { axis, from: reach.projectOnPlane(axis), high })
}
const [ray, side] = [new T.Vector3(), new T.Vector3()]
// The bend of the middle joint with the tip there. It never goes back past what film of
// players shows and the hand allows.
function swingBend(tip: Vec) {
  const { axis, from } = swingPlane()
  ray.subVectors(tip, frame(0).rest[0]).projectOnPlane(axis)
  const swung = Math.atan2(
    axis.dot(side.crossVectors(from, ray)),
    from.dot(ray),
  )
  return limitSoft(1.8 * swung + 0.02, -0.169, 0.14, 0.087)
}
// The same joint gives a few degrees sideways, and that is where the tip gets its height:
// down onto the string and up off it again, while the root keeps its place. Half way
// between a plant and the end of a stroke the joint is square.
const halfway = 0.075
function swingLift(tip: Vec) {
  const { axis, high } = swingPlane()
  const rise = ray.subVectors(tip, frame(0).rest[0]).normalize().dot(axis)
  return limitSoft(halfway + high - Math.asin(rise), -0.14, 0.14, 0.08)
}
// Slide the tip along the string, a direction in the palm, until its reach is that of a
// thumb which bends as much as it should there.
function swingThumb(tip: Vec, along: Vec, { ip, twist }: Thumb) {
  const { rest, hinge, link } = frame(0)
  let mcp = 0,
    lift = 0,
    gone = 0
  for (let n = 0; n < 4; n++) {
    mcp = swingBend(tip)
    lift = swingLift(tip)
    const reach = outerLinks(ip, lift)
      .applyQuaternion(about(hinge[1], mcp, turned))
      .add(link[0])
      .length()
    ray.subVectors(tip, rest[0])
    const far = ray.length()
    const slope = ray.dot(along) / far
    const more =
      (reach - far) / (Math.sign(slope || 1) * Math.max(0.35, Math.abs(slope)))
    tip.addScaledVector(along, more)
    gone += more
  }
  return { joints: reachThumb(tip, { ip, twist, lift }, mcp), gone }
}
// Skin that can meet a string: the outer half of the end segment, less the
// nail. Offsets are from the end of the bone, so only rotation matters.
const pads = new Map<number, Float32Array>()
// The skin under the end link that can touch something, as far back from the
// tip as a share of the link.
function pad(i: number, back: number) {
  const key = i + back
  let list = pads.get(key)
  if (list) return list
  const { rest, link } = frame(i)
  const { p, id, weight, nail } = anatomy()
  const out: number[] = []
  const v = new T.Vector3()
  // The sculpt is far denser than a contact needs. One vertex per cell keeps
  // the lowest point within two hundredths of a millimetre on this curvature.
  const cells = new Set<string>()
  for (let k = 0; k < p.length / 3; k++) {
    if (id[4 * k] !== 4 + 3 * i || weight[4 * k] < 250 || nail[k]) continue
    v.fromArray(p, 3 * k).sub(rest[3])
    if (v.dot(link[2]) / link[2].lengthSq() <= -back) continue
    const cell = [v.x, v.y, v.z].map((n) => Math.round(n / 0.6)).join()
    if (cells.has(cell)) continue
    cells.add(cell)
    out.push(v.x, v.y, v.z)
  }
  pads.set(key, (list = new Float32Array(out)))
  return list
}
// Where a level string would first meet the pad for this orientation. The
// height is the lowest skin. Its place on the pad is an average over the skin
// just above, so the contact rolls across the pad instead of hopping between
// vertices.
const faint = Math.exp(-8)
// How much a point counts that lies this far above the lowest, looked up instead
// of worked out: a hundred thousand times a second is a lot for Math.exp.
const steps = 16384
const weight = Float64Array.from(
  { length: steps + 2 },
  (_, k) => Math.exp((-8 * k) / steps) - faint,
)
let heights = new Float64Array(0)
// Whichever way a finger is turned, only the skin on the lower side counts. Sort
// it out once for each of a few hundred ways, with some to spare for the ways
// in between.
const ways = 12
const lower = new Map<number, Float32Array>()
function facingDown(i: number, back: number, x: number, y: number, z: number) {
  const [a, b, c] = [Math.abs(x), Math.abs(y), Math.abs(z)]
  const most = Math.max(a, b, c)
  const face =
    most === a ? (x > 0 ? 0 : 1) : most === b ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5
  const [u, v] = face < 2 ? [y, z] : face < 4 ? [x, z] : [x, y]
  const cell = (n: number) =>
    Math.min(ways - 1, Math.floor((n / most + 1) * 0.5 * ways))
  const key =
    (((i * 1000 + Math.round(back * 999)) * 6 + face) * ways + cell(u)) * ways +
    cell(v)
  let part = lower.get(key)
  if (part) return part
  const all = pad(i, back),
    sign = face % 2 ? -1 : 1
  // Every way in this cell lies between those to its four corners. What is further
  // above some one point than counts, seen from all four, is so for all of them.
  const corners = [0, 1].flatMap((n) =>
    [0, 1].map((m) => {
      const p = (2 * (cell(u) + n)) / ways - 1,
        q = (2 * (cell(v) + m)) / ways - 1
      return face < 2 ? [sign, p, q] : face < 4 ? [p, sign, q] : [p, q, sign]
    }),
  )
  const long = Math.max(...corners.map((c) => Math.hypot(...c)))
  const up = corners.map(([p, q, r]) => {
    const heights = new Float64Array(all.length / 3)
    for (let k = 0; k < heights.length; k++)
      heights[k] = p * all[3 * k] + q * all[3 * k + 1] + r * all[3 * k + 2]
    return heights
  })
  const lowest = [
    ...up,
    up[0].map((h, k) => h + up[1][k] + up[2][k] + up[3][k]),
  ].map((heights) =>
    heights.reduce((best, h, k) => (h < heights[best] ? k : best), 0),
  )
  const out: number[] = []
  for (let k = 0; k < all.length / 3; k++)
    if (!lowest.some((q) => up.every((h) => h[k] - h[q] > 2.41 * long)))
      out.push(all[3 * k], all[3 * k + 1], all[3 * k + 2])
  lower.set(key, (part = new Float32Array(out)))
  return part
}
export function underside(i: number, turn: T.Matrix4, back = 0.55) {
  const [xx, xy, xz, , yx, yy, yz, , zx, zy, zz] = turn.elements
  const list = facingDown(i, back, xy, yy, zy)
  const n = list.length / 3
  if (heights.length < n) heights = new Float64Array(n)
  let floor = Infinity
  for (let k = 0, j = 0; k < n; k++, j += 3) {
    const y = xy * list[j] + yy * list[j + 1] + zy * list[j + 2]
    heights[k] = y
    if (y < floor) floor = y
  }
  let sum = 0,
    x = 0,
    z = 0
  for (let k = 0, j = -3; k < n; k++) {
    j += 3
    const above = heights[k] - floor
    if (above > 2.4) continue
    const place = (above * steps) / 2.4,
      step = place | 0
    const w = weight[step] + (weight[step + 1] - weight[step]) * (place - step)
    const a = list[j],
      b = list[j + 1],
      c = list[j + 2]
    x += w * (xx * a + yx * b + zx * c)
    z += w * (xz * a + yz * b + zz * c)
    sum += w
  }
  return new T.Vector3(x / sum, floor, z / sum)
}
// Place the pad, rather than the end of the bone, on a point of the guitar.
// Turning the end segment moves the lowest skin, so solve and look again. The
// number of passes is fixed: the same target always gives the same pose.
// `chord` holds the reach near a given length while the digit is in the air.
export type Shape =
  // `flat` runs from 0, on the fingertip, to 1, lying along the strings. Then
  // `tilt` is how far the last segment still points down.
  (
    | { ratio: number; flat?: number; tilt?: number }
    | { ip: number; twist: number }
  ) & {
    chord?: { length: number; hold: number }
    // The way of the string under a thumb, and how far along it the swing has taken
    // the tip. That is found here.
    swing?: { along: Vec; gone: number }
    // Turns the face of the guitar at the contact upward. The strings already
    // are. The back of the neck is not.
    facing?: T.Quaternion
    // How far back from the tip the skin may touch, as a share of the end link. A
    // finger that plucks curls on afterwards, and must not roll onto its joint.
    pulp?: number
  }
export const plucking = 0.3
// Where the end of the bone has to be for the skin to meet `at`. That can be
// out of reach.
export function tipOver(
  i: number,
  palm: T.Matrix4,
  at: Vec,
  joints: Joints,
  { facing, pulp }: Pick<Shape, 'facing' | 'pulp'>,
) {
  const end = palm.clone().multiply(pose(i, joints).bones[2])
  if (!facing) return at.clone().sub(underside(i, end, pulp))
  const back = facing.clone().invert()
  end.premultiply(new T.Matrix4().makeRotationFromQuaternion(facing))
  return at.clone().sub(underside(i, end, pulp).applyQuaternion(back))
}
export function touch(
  i: number,
  palm: T.Matrix4,
  at: Vec,
  shape: Shape,
  passes = 4,
) {
  const inverse = palm.clone().invert()
  const { chord, facing } = shape
  const above = up.clone().transformDirection(inverse)
  const swing = 'ip' in shape ? shape.swing : undefined
  const way = swing?.along.clone().transformDirection(inverse)
  const reach = (tip: Vec): Joints => {
    const local = tip.clone().applyMatrix4(inverse)
    if (chord) {
      const base = frame(i).rest[0]
      local.sub(base)
      const long = local.length()
      local.setLength(long + (chord.length - long) * chord.hold).add(base)
    }
    if (swing && 'ip' in shape) {
      const swung = swingThumb(
        local.addScaledVector(way!, swing.gone),
        way!,
        shape,
      )
      swing.gone += swung.gone
      return swung.joints
    }
    if (!('ratio' in shape)) return reachThumb(local, shape)
    const flat = shape.flat ?? 0
    return reachFinger(
      i,
      local,
      shape.ratio * (1 - flat),
      flat && flat * lying(i, local, above, shape.tilt ?? 0),
      flat,
    )
  }
  const tip = up.clone().multiplyScalar(7)
  if (facing) tip.applyQuaternion(facing.clone().invert())
  let joints = reach(tip.add(at))
  for (let n = 0; n < passes; n++)
    joints = reach(tipOver(i, palm, at, joints, shape))
  return joints
}
// Roll every link about its own length. Only an authored twist asks for this.
export function rollLinks(bones: T.Matrix4[], points: Vec[], angle: number) {
  bones.forEach((m, j) => {
    const spin = new T.Matrix4().makeRotationAxis(
      unit(points[j + 1].clone().sub(points[j])),
      angle,
    )
    spin.setPosition(
      points[j].clone().sub(points[j].clone().applyMatrix4(spin)),
    )
    m.premultiply(spin)
  })
}
// Half the width of each digit at its middle joint, end joint and tip.
const girth = [
  [14, 10.6, 10],
  [10, 8.6, 8.5],
  [9.7, 8.4, 8.5],
  [9.1, 8.1, 8],
  [8.4, 7.3, 7.1],
]
const [ours, theirs] = [new T.Line3(), new T.Line3()]
const [here, there] = [new T.Vector3(), new T.Vector3()]
// Half the width of a digit at a share of the way along one of its links.
const near = girth.map((g) => [g[0] + 0.6, g[0], g[1]])
const width = (i: number, link: number, share: number) =>
  near[i][link] + (girth[i][link] - near[i][link]) * share
// The least air between the outer links of two digits, negative where the
// flesh would overlap, and the way out for the first. `turn` is the angle at the
// knuckle of the first that would leave it just clear of the second, for those who ask.
export function clearance(
  i: number,
  a: Vec[],
  j: number,
  b: Vec[],
  turns = true,
) {
  let gap = Infinity,
    turn = 0
  const out = new T.Vector3()
  for (let m = 0; m < 3; m++)
    for (let n = 0; n < 3; n++) {
      // The first link is joined to its neighbour by the web for half its length.
      ours.set(a[m], a[m + 1])
      theirs.set(b[n], b[n + 1])
      if (!m) ours.start.lerp(ours.end, 0.5)
      if (!n) theirs.start.lerp(theirs.end, 0.5)
      const [long, wide] = [ours.distance(), theirs.distance()]
      const apart = Math.sqrt(ours.distanceSqToLine3(theirs, here, there))
      const air =
        apart -
        width(i, m, here.distanceTo(ours.start) / long) -
        width(j, n, there.distanceTo(theirs.start) / wide)
      if (air < gap) {
        gap = air
        out.subVectors(here, there).divideScalar(apart || 1)
      }
      if (!turns) continue
      // The same lack of air near the knuckle takes a wider turn. Ask every
      // pair of links at fixed places along the first. Where two fingers lie
      // side by side, the nearest place would jump from one end to the other.
      // Links too far apart to ask for more than the turn so far are left out.
      const least =
        1 -
        apart +
        Math.max(width(i, m, 0), width(i, m, 1)) +
        Math.max(width(j, n, 0), width(j, n, 1))
      if ((0.5 * (least + Math.sqrt(least * least + 0.36))) / 30 <= turn)
        continue
      for (let t = 0; t <= 1; t += 0.25) {
        ours.at(t, here)
        const along = theirs.closestPointToPointParameter(here, true)
        theirs.at(along, there)
        const lack =
          1 - here.distanceTo(there) + width(i, m, t) + width(j, n, along)
        turn = Math.max(
          turn,
          (0.5 * (lack + Math.sqrt(lack * lack + 0.36))) /
            Math.max(30, here.distanceTo(a[0])),
        )
      }
    }
  return { gap, turn, out }
}
// A straight knuckle spreads freely. As it bends, the ligaments at its sides
// tighten and hold the finger in line. Those of the little finger stay loosest.
export function spreadAt(flex: number, i = 0) {
  return 0.42 * (1 - (i === 4 ? 0.2 : 0.45) * smooth(flex / 1.5))
}
// A knuckle that is bent and spread at once rolls, which nobody can do at will. This keeps
// a finger from spreading so far that it rolls more than 11 degrees.
export function keepLevel(base: Knuckle, share: number, width = 0.03) {
  const bent = Math.tan(Math.max(base.flex, 0.3) / 2)
  const wide = 2 * Math.atan(0.0954 / bent)
  base.side += share * (limitSoft(base.side, -wide, wide, width) - base.side)
}
export function limitKnuckle(base: Knuckle, loose: number, fold = 1.5, i = 0) {
  const most = T.MathUtils.lerp(0.42, spreadAt(base.flex, i), loose)
  const side = limitSoft(base.side, -most, most, 0.03 + 0.05 * loose)
  // Out of room to the side, a waiting finger folds along with its neighbour.
  base.flex += fold * loose * Math.abs(base.side - side)
  base.side = side
  // A knuckle bends further back when a string pushes on the finger.
  base.flex = limitSoft(base.flex, -0.4 - 0.4 * (1 - loose), 1.62, 0.15)
}
// Neighbours in one hand. A finger that has let go makes room for one that is
// playing, and two that are both free share the move. `loose` is 0 for a
// finger that must stay where it is.
export function makeRoom(
  hand: { i: number; joints: Joints; loose: number }[],
  lift = 3,
) {
  type Member = (typeof hand)[number]
  const limit = ({ i, joints, loose }: Member) => {
    if (!i) return
    // A finger that is playing was fitted to its string within these limits.
    const base = joints.base as Knuckle
    const free = { ...base }
    limitKnuckle(free, loose, lift ? 1.5 : 0.5, lift ? i : 0)
    const share = lift ? smooth(loose / 0.3) : 1
    base.flex += share * (free.flex - base.flex)
    base.side += share * (free.side - base.side)
  }
  const path = (d: Member) => pose(d.i, d.joints).points
  const pairs = [1, 2, 3].map((i) =>
    [i, i + 1].map((n) => hand.find((d) => d.i === n)),
  )
  const beside = (i: number) => {
    const [near, far] = pairs[i - 1]
    return near && far && near.loose + far.loose > 0 ? { near, far } : undefined
  }
  hand.forEach(limit)
  for (const i of [1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 3, 2, 1, 3, 2, 1]) {
    const pair = beside(i)
    if (!pair) continue
    const { near, far } = pair
    const { turn: wide } = clearance(i + 1, path(far), i, path(near))
    const turn = Math.min(0.2, wide)
    const total = Math.max(1, near.loose + far.loose)
    ;(near.joints.base as Knuckle).side += (turn * near.loose) / total
    ;(far.joints.base as Knuckle).side -= (turn * far.loose) / total
  }
  hand.forEach(limit)
  // Hemmed in to the side, a waiting finger lifts off the one that is playing.
  // The little finger shares a tendon with the ring finger and stays with it.
  if (!lift) return
  for (const i of [1, 2, 1, 2, 1, 2]) {
    const pair = beside(i)
    if (!pair) continue
    const { near, far } = pair
    const { turn } = clearance(far.i, path(far), near.i, path(near))
    const lack = Math.max(0, turn - 0.01)
    const by = lift * (lack < 0.04 ? lack ** 2 / 0.08 : lack - 0.02)
    ;(near.joints.base as Knuckle).flex -= by * near.loose * (1 - far.loose)
    ;(far.joints.base as Knuckle).flex -= by * far.loose * (1 - near.loose)
  }
}

// How much of the wrist's range a forearm direction uses, given in the palm's
// axes. A wrist bends well toward the palm, less toward the back and the little
// finger, and least toward the thumb. One range covers both directions.
export function wristUse(x: number, y: number, z: number) {
  // With the hand bent toward the palm, the elbow is on the palm's side of it.
  const fold = Math.atan2(-z, -x),
    side = -Math.asin(T.MathUtils.clamp(y, -1, 1))
  return Math.hypot(
    fold / (fold > 0 ? 1.38 : 1.03),
    side / (side > 0 ? 0.367 : 0.663),
  )
}

// How much of the saddle's range the thumb uses, from the direction of its
// metacarpal in the palm. It swings out beside the index or up out of the palm,
// but not to the end of both at once.
export function saddleUse({ x, y, z }: Vec) {
  const beside = Math.atan2(-y, x),
    above = Math.asin(T.MathUtils.clamp(-z, -1, 1))
  return Math.hypot((beside - 0.384) / 0.785, (above - 0.524) / 0.628)
}
// How far it folds in under the palm, where its root meets the flesh of the hand. Swung
// aside it has a little more room.
export function tucks({ x, y, z }: Vec) {
  const beside = (Math.atan2(-y, x) - 0.384) / 0.785,
    below = (0.524 - Math.asin(T.MathUtils.clamp(-z, -1, 1))) / 0.628
  return below - 0.6 * beside
}
