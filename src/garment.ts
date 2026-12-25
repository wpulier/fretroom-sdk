import * as T from 'three/webgpu'
import {
  Fn,
  clamp,
  cross,
  float,
  max,
  mix,
  normalLocal,
  normalize,
  positionLocal,
  uniform,
} from 'three/tsl'

/** How much of each forearm its sleeve leaves bare, from the wrist. The fretting
 * one is pushed up further, clear of the neck. */
export const bare = { fret: 0.7, pick: 0.511 }

// Clothes are tubes: rings along a limb or the trunk, and folds on top. All
// lengths are millimetres. A ring gives its place along the tube, its half
// width and depth, and how far its middle lies off the line of the tube.
export type Ring = [
  along: number,
  width: number,
  depth?: number,
  x?: number,
  z?: number,
]
type Point = { x: number; y: number; z: number }
/** How far the cloth stands off its ring, at an angle round the tube. */
export type Fold = (along: number, round: number, point: Point) => number

const { smoothstep, lerp, clamp: within } = T.MathUtils
function scramble(x: number, y: number, z: number) {
  let h =
    Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
/** Even noise from 0 to 1, one hill to every unit. */
function noise(x: number, y: number, z: number) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const ease = (t: number) => t * t * (3 - 2 * t)
  const [a, b, c] = [ease(x - i), ease(y - j), ease(z - k)]
  const row = (q: number, r: number) =>
    lerp(scramble(i, q, r), scramble(i + 1, q, r), a)
  return lerp(
    lerp(row(j, k), row(j + 1, k), b),
    lerp(row(j, k + 1), row(j + 1, k + 1), b),
    c,
  )
}
/** One fold from valley to valley. Cloth has a thickness, so the valley is round. */
const ruck = (f: number, soft = 0.35, high = 0.71) =>
  (Math.hypot(4 * f * (1 - f), soft) - soft) / high
/** A fold that leans over: a long rise, a rounded ridge and a short steep fall into
 * a narrow crease. */
const lean = (f: number, ridge: number) =>
  ridge === 0.5
    ? ruck(f)
    : ruck(
        f < ridge ? f / (2 * ridge) : 1 - (1 - f) / (2 * (1 - ridge)),
        0.26,
        0.7733,
      )
/**
 * Cloth with too much length between two places. It rises in round folds with
 * narrow valleys. `pitch` is the distance between them and `size` their height.
 * Each runs round the tube at a slant and dies out again. `turns` winds them
 * along the tube, as a twisted sleeve does.
 */
export function folds(o: {
  from: number
  to: number
  pitch: number
  size: number
  seed: number
  slant?: number
  turns?: number
  /** The side with the most cloth, and how little is left on the other. */
  side?: number
  rest?: number
  /** Where between two valleys the ridge lies, a half if it does not lean. */
  ridge?: number
}): Fold {
  const {
    from,
    to,
    pitch,
    size,
    seed,
    slant = 0,
    turns = 0,
    side = 0,
    rest = 1,
    ridge = 0.5,
  } = o
  const soft = Math.min(pitch * 1.2, (to - from) / 2)
  const wide = 40 + pitch
  return (along, round, { x, y, z }) => {
    const inside =
      smoothstep(along, from, from + soft) *
      (1 - smoothstep(along, to - soft, to))
    if (!inside) return 0
    const wander =
      noise(x / wide + seed, y / wide, z / wide) +
      0.22 * noise((3 * x) / wide, (3 * y) / wide + seed, (3 * z) / wide)
    const at =
      (along + slant * Math.cos(round - side - 1.2)) / pitch +
      (turns * round) / (2 * Math.PI) +
      1.9 * wander
    const f = at - Math.floor(at)
    // Every fold has its own height, so a line of them never looks combed.
    const own = 0.6 + 0.6 * scramble(Math.floor(at), seed, 3)
    const alive = smoothstep(
      noise(x / wide, y / wide + 5, z / wide + seed),
      0.2,
      0.7,
    )
    const near = lerp(rest, 1, 0.5 + 0.5 * Math.cos(round - side))
    return size * own * inside * near * (0.1 + 0.9 * alive) * lean(f, ridge)
  }
}

/** Small tucks along the tube, where wide cloth is sewn to a narrow band. */
export function tucks(
  from: number,
  to: number,
  count: number,
  size: number,
  seed: number,
): Fold {
  return (along, round, { x, z }) => {
    const inside =
      smoothstep(along, from, to) * (1 - smoothstep(along, to, to + 4))
    if (!inside) return 0
    const at =
      (count * round) / (2 * Math.PI) +
      2.4 * noise(x / 26 + seed, along / 40, z / 26)
    const f = at - Math.floor(at)
    return (
      size *
      inside *
      (0.4 + scramble(((Math.floor(at) % count) + count) % count, seed, 1)) *
      ruck(f)
    )
  }
}

// More rings between the given ones, smooth and never past either of them.
function fill(rings: Ring[], step: Cut['step']) {
  const at = (j: number) => {
    const [h, width, depth = width, x = 0, z = 0] =
      rings[within(j, 0, rings.length - 1)]
    return [h, width, depth, x, z]
  }
  const turn = (p: number, q: number) => (p * q > 0 ? (2 * p * q) / (p + q) : 0)
  const out = [at(0)]
  for (let j = 1; j < rings.length; j++) {
    const [before, from, to, after] = [j - 2, j - 1, j, j + 1].map(at)
    const long = Math.hypot(to[0] - from[0], (to[1] - from[1]) / 2)
    const apart = typeof step === 'number' ? step : step((from[0] + to[0]) / 2)
    const n = Math.max(1, Math.ceil(long / apart))
    for (let i = 1; i <= n; i++) {
      const t = i / n
      out.push(
        from.map((a, k) => {
          const rise = to[k] - a
          if (!k) return a + rise * t
          const start = turn(a - before[k], rise),
            end = turn(rise, after[k] - to[k])
          return (
            a +
            rise * t * t * (3 - 2 * t) +
            start * t * (1 - t) * (1 - t) -
            end * t * t * (1 - t)
          )
        }),
      )
    }
  }
  return out
}

export type Cut = {
  rings: Ring[]
  /** Millimetres from ring to ring, and points round each. */
  step: number | ((along: number) => number)
  sections: number
  /** How many times finer than usual it is cut, so that its valleys stay as wide. */
  fine?: number
  folds?: Fold[]
  /** The angle at which the cloth is sewn together. */
  seam?: number
  /** Where the cloth is ribbed, from 0 to 1. */
  rib?: (along: number) => number
  /** How bright the cloth is, besides its folds. */
  tone?: (along: number, round: number, width: number) => number
}
/** Sews a tube of cloth. */
export function sew(cut: Cut) {
  const {
    sections,
    folds: rucks = [],
    seam = 0,
    rib = () => 0,
    tone = () => 1,
    fine = 1,
  } = cut
  const rings = fill(cut.rings, cut.step)
  const wide = Math.max(...rings.map(([, width]) => width))
  const count = rings.length
  const row = sections + 1
  const angle = (i: number) => seam + (i * 2 * Math.PI) / sections
  const [cos, sin] = [Math.cos, Math.sin].map((f) =>
    Float64Array.from({ length: sections }, (_, i) => f(angle(i))),
  )
  const high = new Float32Array(count * sections)
  for (const [j, [h, width, depth, x, z]] of rings.entries()) {
    // Folds die out where the cloth closes over the end of a limb.
    const open = smoothstep(width, 0.3 * wide, 0.85 * wide)
    if (!open || !rucks.length) continue
    for (let i = 0; i < sections; i++) {
      const round = angle(i)
      const point = { x: x + width * cos[i], y: h, z: z + depth * sin[i] }
      let sum = 0
      for (const f of rucks) sum += f(h, round, point)
      high[j * sections + i] = sum * open
    }
  }
  const spots = new Float64Array(3 * count * sections)
  for (const [j, [h, width, depth, x, z]] of rings.entries())
    for (let i = 0; i < sections; i++) {
      const at = j * sections + i
      spots[3 * at] = x + (width + high[at]) * cos[i]
      spots[3 * at + 1] = h
      spots[3 * at + 2] = z + (depth + high[at]) * sin[i]
    }
  // A valley sees less of the room than the folds beside it.
  const around = (j: number, i: number, far: number) =>
    (high[Math.min(j + far, count - 1) * sections + i] +
      high[Math.max(j - far, 0) * sections + i] +
      high[j * sections + ((i + far) % sections)] +
      high[j * sections + ((i - far + sections) % sections)]) /
    4
  const position = new Float32Array(count * row * 3),
    normal = new Float32Array(count * row * 3),
    color = new Float32Array(count * row * 3),
    thread = new Float32Array(count * row * 3)
  const index = new Uint32Array(6 * (count - 1) * sections)
  const [close, far] = [2 * fine, 5 * fine].map(Math.round)
  let corner = 0
  for (let j = 0; j < count; j++) {
    const ribbed = rib(rings[j][0])
    for (let i = 0; i < row; i++) {
      const k = 3 * (j * row + i),
        here = i % sections,
        at = 3 * (j * sections + here)
      const a = 3 * (Math.max(j - 1, 0) * sections + here),
        b = 3 * (Math.min(j + 1, count - 1) * sections + here),
        c = 3 * (j * sections + ((here + sections - 1) % sections)),
        d = 3 * (j * sections + ((here + 1) % sections))
      const [ax, ay, az] = [
        spots[b] - spots[a],
        spots[b + 1] - spots[a + 1],
        spots[b + 2] - spots[a + 2],
      ]
      const [bx, by, bz] = [
        spots[d] - spots[c],
        spots[d + 1] - spots[c + 1],
        spots[d + 2] - spots[c + 2],
      ]
      let nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx
      if (nx * nx + ny * ny + nz * nz < 1e-9) {
        nx = nz = 0
        ny = j ? 1 : -1
      }
      const long = Math.hypot(nx, ny, nz)
      const deep =
        high[j * sections + here] -
        0.5 * (around(j, here, close) + around(j, here, far))
      const shade =
        (0.95 + within(deep * 0.12, -0.42, 0.12)) *
        tone(rings[j][0], angle(i), rings[j][1])
      position[k] = spots[at]
      position[k + 1] = spots[at + 1]
      position[k + 2] = spots[at + 2]
      normal[k] = nx / long
      normal[k + 1] = ny / long
      normal[k + 2] = nz / long
      color[k] = color[k + 1] = color[k + 2] = shade
      thread[k] = (i / sections) * 2 * Math.PI * wide
      thread[k + 1] = rings[j][0]
      thread[k + 2] = ribbed
      if (j && i) {
        const p = (j - 1) * row + i
        for (const v of [p - 1, p - 1 + row, p, p, p - 1 + row, p + row])
          index[corner++] = v
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(position, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(normal, 3))
  geometry.setAttribute('color', new T.BufferAttribute(color, 3))
  geometry.setAttribute('thread', new T.BufferAttribute(thread, 3))
  geometry.setIndex(
    new T.BufferAttribute(
      count * row > 65535 ? index : Uint16Array.from(index),
      1,
    ),
  )
  return geometry
}

// A sleeve is one tube along the whole arm, measured from the elbow: the upper
// arm is below zero and the forearm above. x points into the crook of the arm.
// `share` of the arm on either side takes part in the bend. A trouser leg is the
// same, only larger.
// So close to the other half, in millimetres, the cloth begins to give way.
const squash = 6
/** Lays a tube along a bent limb, wherever its joint goes. */
export function alongLimb(upper: number, lower: number, share: number) {
  const joint = uniform(new T.Vector3()),
    up = uniform(new T.Vector3(0, -1, 0)),
    out = uniform(new T.Vector3(0, 0, 1)),
    side = uniform(new T.Vector3(1, 0, 0)),
    crease = uniform(new T.Vector3(0, -1, 0)),
    stretch = uniform(new T.Vector2(1, 1))
  // Straight rods would meet at a point. The line of the limb turns between them.
  const position = Fn(() => {
    const p = positionLocal
    const s = p.y.mul(p.y.greaterThan(0).select(stretch.y, stretch.x)).toVar()
    const t = clamp(s.add(share).div(2 * share), 0, 1).toVar()
    const tangent = normalize(mix(up.negate(), out, t)).toVar()
    const x = cross(side, tangent).toVar()
    const z = side.negate()
    const back = t
      .oneMinus()
      .pow2()
      .mul(share)
      .add(max(s.negate().sub(share), 0))
    const forth = t
      .pow2()
      .mul(share)
      .add(max(s.sub(share), 0))
    const n = normalLocal.toVar()
    normalLocal.assign(
      normalize(x.mul(n.x).add(tangent.mul(n.y)).add(z.mul(n.z))),
    )
    const at = up
      .mul(back)
      .add(out.mul(forth))
      .add(x.mul(p.x))
      .add(z.mul(p.z))
      .toVar()
    // In a sharp bend the halves press flat against each other where they meet, and
    // the layers of each keep their order. Without that one would run on through the
    // other.
    const half = s.lessThan(0).select(float(1), -1)
    const off = at.dot(crease).mul(half).toVar()
    const pressed = off.div(squash).sub(1).min(0).exp().mul(squash)
    return joint.add(at).add(crease.mul(half).mul(max(pressed.sub(off), 0)))
  })() as unknown as T.Node<'vec3'>
  /** The same for one point, for a limb that stays where it is. */
  const place = (p: T.Vector3) => {
    const s = p.y * (p.y > 0 ? stretch.value.y : stretch.value.x)
    const t = within((s + share) / (2 * share), 0, 1)
    const tangent = up.value.clone().negate().lerp(out.value, t).normalize()
    const { x, z } = p
    p.set(0, 0, 0)
      .addScaledVector(up.value, (1 - t) ** 2 * share + Math.max(-s - share, 0))
      .addScaledVector(out.value, t * t * share + Math.max(s - share, 0))
      .addScaledVector(tangent.cross(side.value), -x)
      .addScaledVector(side.value, -z)
    const half = s < 0 ? 1 : -1
    const off = half * p.dot(crease.value)
    const pressed = squash * Math.exp(Math.min(off / squash - 1, 0))
    return p
      .addScaledVector(crease.value, half * Math.max(pressed - off, 0))
      .add(joint.value)
  }
  return {
    position,
    place,
    set(top: T.Vector3, bend: T.Vector3, end: T.Vector3) {
      joint.value.copy(bend)
      up.value.copy(top).sub(bend)
      out.value.copy(end).sub(bend)
      stretch.value.set(up.value.length() / upper, out.value.length() / lower)
      up.value.normalize()
      out.value.normalize()
      crease.value.copy(up.value).sub(out.value).normalize()
      side.value.crossVectors(out.value, up.value)
      // A limb held out straight still bends one way.
      if (side.value.lengthSq() < 1e-4)
        side.value.crossVectors(out.value, new T.Vector3(0.3, 1, 0.2))
      side.value.normalize()
    },
    /** The angle round the upper half that faces a direction. */
    facing(d: T.Vector3) {
      const x = up.value.clone().cross(side.value)
      return Math.atan2(-d.dot(side.value), d.dot(x))
    },
    /** Bends the cloth once and for all. */
    bake(geometry: T.BufferGeometry) {
      const { position: at, normal } = geometry.attributes
      const p = new T.Vector3(),
        n = new T.Vector3()
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i)
        n.fromBufferAttribute(normal, i).multiplyScalar(0.05).add(p)
        place(p)
        place(n).sub(p).normalize()
        at.setXYZ(i, p.x, p.y, p.z)
        normal.setXYZ(i, n.x, n.y, n.z)
      }
      return geometry
    },
  }
}
