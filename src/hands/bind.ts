import * as T from 'three/webgpu'
import { clamp, smooth } from '../performance.ts'
import { V, up, type Vec } from './math.ts'
import { blend, master } from './master.ts'

// Veins on the back of the hand, from the valleys between the knuckles to the
// wrist, as places across the palm at each distance from the knuckles.
const veins = [
  [
    [-12, -11],
    [-34, -10],
    [-58, -5],
    [-88, 1],
  ],
  [
    [-14, 9],
    [-36, 13],
    [-56, 12],
    [-88, 17],
  ],
  [
    [-16, 27],
    [-32, 26],
    [-48, 19],
    [-56, 12],
  ],
  [
    [-46, -31],
    [-62, -27],
    [-80, -21],
    [-100, -17],
  ],
]
function vein(x: number, y: number) {
  const wave = 0.9 * Math.sin(0.23 * x)
  let near = Infinity
  for (const path of veins)
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1],
        ux = path[i][0] - ax,
        uy = path[i][1] - ay
      const t = clamp(((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy))
      const dx = x - ax - t * ux,
        dy = y - ay - t * uy + wave
      near = Math.min(near, dx * dx + dy * dy)
    }
  return Math.exp(-near / 2.3 ** 2)
}
/** The normals of a sheet of triangles, the larger ones counting for more. */
function normalsOf(p: Float32Array, index: ArrayLike<number>) {
  const to = new Float32Array(p.length)
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i],
      b = 3 * index[i + 1],
      c = 3 * index[i + 2]
    const ux = p[c] - p[b],
      uy = p[c + 1] - p[b + 1],
      uz = p[c + 2] - p[b + 2],
      vx = p[a] - p[b],
      vy = p[a + 1] - p[b + 1],
      vz = p[a + 2] - p[b + 2]
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    for (let k = i; k < i + 3; k++) {
      const v = 3 * index[k]
      to[v] += x
      to[v + 1] += y
      to[v + 2] += z
    }
  }
  for (let v = 0; v < to.length; v += 3) {
    const [x, y, z] = [to[v], to[v + 1], to[v + 2]]
    const long = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
    to[v] = x * long
    to[v + 1] = y * long
    to[v + 2] = z * long
  }
  return to
}
// Slow, soft noise over the skin, from -1 to 1.
function blotch(x: number, y: number, z: number) {
  const wave = (k: number, a: number, b: number, c: number) =>
    Math.sin(k * (0.81 * x + 0.36 * y - 0.47 * z) + a) *
    Math.sin(k * (-0.29 * x + 0.92 * y + 0.27 * z) + b) *
    Math.sin(k * (0.42 * x - 0.31 * y + 0.85 * z) + c)
  const sum = 1.5 * wave(0.21, 1.7, 0.4, 2.2) + wave(0.47, 0.3, 2.9, 1.1)
  return Math.max(-1, Math.min(1, sum))
}

/** The places of these vertices. */
export const spots = (p: Float32Array, which: Iterable<number>) =>
  Float64Array.from(
    [...which].flatMap((k) => [p[3 * k], p[3 * k + 1], p[3 * k + 2]]),
  )
/** The square of the distance from a place to the nearest of these spots. */
export function nearest(spots: Float64Array, x: number, y: number, z: number) {
  let near = Infinity
  for (let k = 0; k < spots.length; k += 3) {
    const dx = x - spots[k],
      dy = y - spots[k + 1],
      dz = z - spots[k + 2]
    const far = dx * dx + dy * dy + dz * dz
    if (far < near) near = far
  }
  return near
}

// The sculpt at full detail, in the bind pose. Both hands draw it.
function unpack() {
  const { rest, wrist, fine } = master()
  const { n, p, parents, index, plate } = fine
  const links = blend(parents, n)
  // Four slots per vertex, strongest first, for contact and joint lookups.
  const id = new Uint8Array(4 * n),
    weight = new Uint8Array(4 * n)
  for (let i = 0; i < n; i++)
    for (
      let l = links.start[i], k = 4 * i;
      l < links.start[i + 1] && k < 4 * i + 4;
      l++, k++
    ) {
      id[k] = links.bone[l]
      weight[k] = Math.round(255 * links.share[l])
    }
  const normal = normalsOf(p, index)
  // Blood shows over the knuckles and in the pads.
  const flush = new Float32Array(n)
  const v = new T.Vector3()
  for (let i = 0; i < n; i++) {
    const digit = Math.floor((id[4 * i] - 2) / 3)
    v.fromArray(p, 3 * i)
    const z = normal[3 * i + 2]
    const back = smooth((z - 0.35) / 0.4)
    const tone =
      0.3 * blotch(v.x, v.y, v.z) - (back && 0.25 * back * vein(v.x, v.y))
    if (digit < 0 && v.x < -60) {
      flush[i] = tone
      continue
    }
    rest.forEach((r, d) => {
      if (digit !== d && !(digit < 0 && d)) return
      const near = (j: number, wide: number) => {
        const far = v.distanceToSquared(r[j]) / wide ** 2
        return far > 40 ? 0 : Math.exp(-far)
      }
      flush[i] = Math.max(
        flush[i],
        (d ? 0.85 : 0.5) * near(3, 11),
        (d ? 0.6 : 0.3) * near(1, 11),
        0.35 * near(2, 10),
        d ? 0.45 * near(0, 15) : 0,
      )
    })
    flush[i] += tone
  }
  // Pressing on a fingertip drives the blood out of the front half of its nail.
  const front = new Float32Array(n)
  // How far the skin of a fingertip is free to spread. The nail anchors the skin
  // around it.
  const pulp = new Float32Array(n)
  const rim = new Uint8Array(n)
  for (let i = 0; i < index.length; i += 3) {
    if (plate[index[i]] && plate[index[i + 1]] && plate[index[i + 2]]) continue
    for (let k = i; k < i + 3; k++) rim[index[k]] = plate[index[k]] ? 1 : 0
  }
  rest.forEach((r, d) => {
    const axis = r[3].clone().sub(r[2]).normalize()
    const reach = (i: number) =>
      v
        .fromArray(p, 3 * i)
        .sub(r[2])
        .dot(axis)
    const own: number[] = []
    for (let i = 0; i < n; i++)
      if (plate[i] && Math.floor((id[4 * i] - 2) / 3) === d) own.push(i)
    const [from, to] = own.reduce(
      ([low, high], i) => [Math.min(low, reach(i)), Math.max(high, reach(i))],
      [Infinity, -Infinity],
    )
    for (const i of own)
      front[i] =
        (plate[i] / 255) *
        smooth(((reach(i) - from) / (to - from) - 0.36) / 0.3)
    const border = spots(
      p,
      own.filter((i) => rim[i]),
    )
    for (let i = 0; i < n; i++) {
      if (plate[i] || id[4 * i] !== 3 * d + 4) continue
      const gap = nearest(border, p[3 * i], p[3 * i + 1], p[3 * i + 2])
      pulp[i] = smooth((Math.sqrt(gap) - 1) / 3.5)
    }
  })
  // The nail's border runs in small steps from point to point. The skin does not.
  const sum = new Float32Array(n),
    count = new Uint8Array(n)
  const soft = Uint16Array.from({ length: n }, (_, i) => i).filter(
    (i) => pulp[i],
  )
  const sides: number[] = []
  for (let i = 0; i < index.length; i++) if (pulp[index[i]]) sides.push(i)
  for (const i of sides) count[index[i]]++
  for (let round = 0; round < 6; round++) {
    sum.fill(0)
    for (const i of sides)
      sum[index[i]] += pulp[index[i % 3 < 2 ? i + 1 : i - 2]]
    for (const i of soft) pulp[i] = (pulp[i] + sum[i] / count[i]) / 2
  }
  return {
    n,
    front,
    pulp,
    rest,
    wrist,
    p,
    normal,
    parents,
    links,
    id,
    joints: id,
    weight,
    nail: plate,
    flush,
    index,
  }
}
let hand: ReturnType<typeof unpack>
export function anatomy() {
  return (hand ??= unpack())
}
// The forearm keeps its sculpted taper at the length the pose gives it. Under a
// sleeve the skin goes in past the cuff, narrows and stops.
const armEnd = 312
/** `bare` is the share of it that a sleeve leaves free, from the wrist. */
export function forearm(length: number, bare?: number) {
  const from = anatomy().wrist.x - 25
  const stretch = (length - 25) / (armEnd + from)
  const hem = from + 25 - length * (bare ?? 1)
  const end = hem - 30
  return {
    from,
    // The same as numbers: how far it stretches, where the sleeve covers it and
    // where the hidden rest ends, and whether there is a sleeve.
    numbers: [from, stretch, hem, end, bare ? 1 : 0],
    along: (x: number) => {
      const at = from + (x - from) * stretch
      // The hidden rest is drawn together but never flat, so it keeps a direction.
      return bare && at < end ? end + 0.02 * (at - end) : at
    },
    girth: (x: number) => (bare ? 1 - 0.4 * smooth((hem - x) / 26) : 1),
  }
}
// Project the contact onto the distal skin in bind space. The bone endpoint
// sits inside the pad and is not a reliable contact on its own.
const triangles = new Map<number, Uint16Array>()
// A ball around each of them, as its middle and its radius squared.
const balls = new Map<number, Float64Array>()
function distalBalls(digit: number) {
  let list = balls.get(digit)
  if (list) return list
  const { p } = anatomy()
  const surface = distalTriangles(digit)
  list = new Float64Array((4 * surface.length) / 3)
  for (let j = 0, l = 0; j < surface.length; j += 3, l += 4) {
    const corners = [0, 1, 2].map((n) => V().fromArray(p, 3 * surface[j + n]))
    const middle = V()
    for (const corner of corners) middle.addScaledVector(corner, 1 / 3)
    middle.toArray(list, l)
    const reach = Math.max(...corners.map((c) => c.distanceTo(middle)))
    list[l + 3] = (reach + 0.01) ** 2
  }
  balls.set(digit, list)
  return list
}
export function distalTriangles(digit: number) {
  const { id, index } = anatomy()
  let surface = triangles.get(digit)
  if (!surface) {
    const ids: number[] = []
    for (let i = 0; i < index.length; i += 3)
      if (id[index[i] * 4] === 4 + digit * 3)
        ids.push(index[i], index[i + 1], index[i + 2])
    triangles.set(digit, (surface = new Uint16Array(ids)))
  }
  return surface
}
export function padHeight(
  digit: number,
  matrix: T.Matrix4,
  contact: Vec,
  out = up,
) {
  const { p } = anatomy()
  const surface = distalTriangles(digit)
  const ray = new T.Ray(
    contact.clone().addScaledVector(out, -16),
    out.clone(),
  ).applyMatrix4(matrix.clone().invert())
  const v = V(),
    a = V(),
    b = V(),
    c = V()
  let h = Infinity
  const list = distalBalls(digit)
  const { origin: o, direction: d } = ray
  const long = d.lengthSq()
  for (let j = 0, l = 0; j < surface.length; j += 3, l += 4) {
    // Most triangles are nowhere near the ray.
    const x = list[l] - o.x,
      y = list[l + 1] - o.y,
      z = list[l + 2] - o.z
    const along = (x * d.x + y * d.y + z * d.z) / long
    const off =
      (x - along * d.x) ** 2 + (y - along * d.y) ** 2 + (z - along * d.z) ** 2
    if (off > list[l + 3]) continue
    a.fromArray(p, 3 * surface[j])
    b.fromArray(p, 3 * surface[j + 1])
    c.fromArray(p, 3 * surface[j + 2])
    if (ray.intersectTriangle(a, b, c, false, v))
      h = Math.min(h, v.applyMatrix4(matrix).dot(out))
  }
  return h
}
