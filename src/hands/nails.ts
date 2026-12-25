import * as T from 'three/webgpu'
import { rig } from './assets/rig.ts'
import { smooth } from '../performance.ts'

// Nails are curved along the finger as well as across it, the thumb's most of all.
// The plate rises from its root and dips toward the free edge, and the skin around
// it goes along. How far each rises and dips, in millimetres.
const curves = [
  [0.75, 0.55],
  [0.3, 0.2],
  [0.38, 0.1],
  [0.24, 0.3],
  [0.32, 0.12],
]
// The plate of the little finger is modelled at half the width of its finger. The
// others have six tenths, as real ones do. How much wider and longer each becomes.
const sizes = [
  [0, 0],
  [0, 0],
  [0, 0],
  [0, 0],
  [0.2, 0.17],
]
type Hand = {
  rest: T.Vector3[][]
  /** The coarse skin, its first bones and how much of each place is nail. */
  p: Float32Array
  id: Uint8Array
  plate: Uint8Array
  quad: Uint16Array
}
/**
 * Gives the nails of a resting hand their curve and their size. This is part of the
 * hand that everything else starts from: where a fingertip meets a string is worked
 * out on the same skin that is drawn. What comes back is what moved, how far, and how
 * much of the finest detail has to go there.
 */
export function shapeNails({ rest, p, id, plate: nail, quad }: Hand) {
  const n = p.length / 3
  const at: number[] = [],
    by: number[] = []
  // Where the skin rises to its nail, the finest detail there describes the ledge.
  const plain = new Float32Array(n)
  // The points of each fingertip, and every two of them that are neighbours.
  const skin = rest.map((): number[] => []),
    edges = rest.map((): number[] => [])
  const tip = Int8Array.from({ length: n }, (_, v) =>
    id[4 * v] > 3 && id[4 * v] % 3 === 1 ? (id[4 * v] - 4) / 3 : -1,
  )
  const mine = Int16Array.from(tip, (i, v) =>
    i < 0 ? -1 : skin[i].push(v) - 1,
  )
  for (let i = 0; i < quad.length; i++) {
    const a = quad[i],
      b = quad[i % 4 < 3 ? i + 1 : i - 3]
    if (tip[a] >= 0 && tip[a] === tip[b]) edges[tip[a]].push(mine[a], mine[b])
  }
  const q = new T.Vector3()
  rest.forEach((r, i) => {
    const own = skin[i]
    const axis = r[3].clone().sub(r[2]).normalize()
    const hinge = new T.Vector3(...rig.hinge[i][2])
    const up = axis.clone().cross(hinge).normalize(),
      side = axis.clone().cross(up)
    const plate = own.filter((v) => nail[v] > 200)
    const where = (v: number) => {
      q.fromArray(p, 3 * v).sub(r[2])
      return [q.dot(axis), q.dot(side), q.dot(up)]
    }
    // The plate faces its own way, not quite square to the hinge.
    const lean =
      plate.reduce((sum, v) => sum + Math.atan2(where(v)[1], where(v)[2]), 0) /
      plate.length
    const back = up
      .clone()
      .multiplyScalar(Math.cos(lean))
      .addScaledVector(side, Math.sin(lean))
    const across = back.clone().cross(axis)
    const span = (of: number[]) => [Math.min(...of), Math.max(...of)]
    const place = (v: number) => {
      q.fromArray(p, 3 * v).sub(r[2])
      return [q.dot(axis), q.dot(across), q.dot(back)]
    }
    const [from, to] = span(plate.map((v) => place(v)[0])),
      [left, right] = span(plate.map((v) => place(v)[1])),
      low = Math.min(...plate.map((v) => place(v)[2]))
    const [rise, dip] = curves[i],
      [wider, longer] = sizes[i]
    const now = own.map(place)
    own.forEach((v, k) => {
      const [x, y, h] = now[k]
      const u = (2 * (x - from)) / (to - from) - 1,
        w = Math.abs((2 * (y - left)) / (right - left) - 1)
      const near = smooth((1.45 - w) / 0.5) * smooth((h - low + 3) / 3)
      const far =
        (rise * Math.max(0, 1 - u * u) -
          dip * smooth((u + 0.1) / 1.2) * smooth((1.7 - u) / 0.6)) *
        near
      // It widens to both sides and grows back from its free edge. The skin beside
      // and behind it gives way within a few millimetres.
      const top = smooth((h - low + 3) / 3),
        half = (right - left) / 2,
        off = y - (left + right) / 2
      const beside = top * smooth((x - from + 7) / 7) * smooth((to + 3 - x) / 3)
      const out =
        wider *
        Math.sign(off) *
        Math.min(Math.abs(off), half) *
        smooth(1 - (Math.abs(off) - half) / 3.2) *
        beside
      const root =
        -longer *
        Math.min(Math.max(0, to - x), to - from) *
        smooth(1 - (from - x) / 8) *
        smooth(1 - (Math.abs(off) - half) / 3.2) *
        top
      now[k] = [x + root, y + out, h + far]
    })
    // Skin that rises gets a new place among its neighbours, and rises there again.
    const fold = foldBeside(
      now,
      own.map((v) => nail[v] > 200),
      // A string that the thumb lets go slides off along this side of its nail.
      i ? 1 : 0.8,
    )
    const rose = now.map(fold)
    const loose = Float32Array.from(rose, (by) =>
      by > 0.02 ? smooth(by / 0.3) : 0,
    )
    const share = spread(now, loose, edges[i])
    for (let round = 0; round < 4; round++) {
      now.forEach(
        (to, k) =>
          (to[2] += round && loose[k] ? fold(to) : round ? 0 : rose[k]),
      )
      share()
    }
    own.forEach((v, k) => {
      const was = place(v),
        [x, y, h] = now[k].map((to, c) => to - was[c])
      plain[v] = loose[k]
      if (Math.abs(x) + Math.abs(y) + Math.abs(h) < 0.01) return
      at.push(v)
      q.copy(back)
        .multiplyScalar(h)
        .addScaledVector(across, y)
        .addScaledVector(axis, x)
      by.push(q.x, q.y, q.z)
    })
  })
  at.forEach((v, i) => {
    for (let c = 0; c < 3; c++) p[3 * v + c] += by[3 * i + c]
  })
  return { at, by, plain }
}
/**
 * A nail does not lie on its finger. The skin beside it rises to its edge and a
 * little above it, and the plate goes in underneath. The modelled skin stops a
 * millimetre lower, so that the plate stood on a ledge like something glued on. This
 * tells how far a place rises, from where it lies along, across and above. The first
 * side can rise by only a `share` of that.
 */
function foldBeside(places: number[][], plate: boolean[], share: number) {
  let from = Infinity,
    to = -Infinity,
    middle = 0,
    count = 0
  places.forEach(([x, y], k) => {
    if (!plate[k]) return
    from = Math.min(from, x)
    to = Math.max(to, x)
    middle += y
    count++
  })
  middle /= count
  // The outermost places of the nail and of the finger on either side, every half
  // millimetre along: how far out and how high.
  const start = from - 3,
    steps = Math.ceil(2 * (to - from + 3.5)) + 1
  const sum = new Float64Array(4 * steps),
    far = new Float64Array(4 * steps),
    high = new Float64Array(4 * steps)
  places.forEach(([x, y, h], k) => {
    const side = y < middle ? 0 : 1,
      off = Math.abs(y - middle),
      at = 2 * (x - start)
    // Deep inside the finger nothing is outermost.
    if ((off < 2 && !plate[k]) || at < -6 || at > steps + 6) return
    const out = Math.exp(3 * off)
    for (
      let s = Math.max(0, Math.ceil(at - 6));
      s < steps && s <= at + 6;
      s++
    ) {
      const share = out * Math.exp(-(((s - at) / 2.4) ** 2))
      for (let l = side + (plate[k] ? 0 : 2); l < 4; l += 2) {
        sum[4 * s + l] += share
        far[4 * s + l] += share * off
        high[4 * s + l] += share * h
      }
    }
  })
  for (let l = 0; l < 4 * steps; l++) {
    far[l] = sum[l] ? far[l] / sum[l] : 99
    high[l] = sum[l] ? high[l] / sum[l] : 0
  }
  return (at: number[]) => {
    const x = at[0],
      h = at[2]
    // Toward the free edge the folds run out, and behind the root they meet.
    const along = smooth((x - from + 3) / 3) * smooth((to + 0.5 - x) / 4)
    if (!along) return 0
    const step = 2 * (x - start),
      s = Math.min(steps - 2, Math.floor(step)),
      l = 4 * s + (at[1] < middle ? 0 : 1),
      t = step - s
    const rim = far[l] + (far[l + 4] - far[l]) * t,
      wide = far[l + 2] + (far[l + 6] - far[l + 2]) * t,
      low = high[l + 2] + (high[l + 6] - high[l + 2]) * t
    const off = Math.abs(at[1] - middle) - rim
    if (off < -1 || h < low || wide <= rim) return 0
    const level = high[l] + (high[l + 4] - high[l]) * t,
      crest = 0.22 * smooth((off + 0.2) / 1.2)
    const round =
      1 - Math.sqrt(1 - Math.min(1, Math.max(0, off / (wide - rim))) ** 2)
    const goal = level + crest - (level + 0.22 - low) * round
    const full = Math.min(1.8, Math.max(0, goal - h)) * along * smooth(h - low)
    return at[1] < middle ? share * full : full
  }
}
/**
 * The skin that rose was a steep little wall, whose points now lie on top of each
 * other. Lets them share the room between the nail and the skin that stayed.
 */
function spread(places: number[][], loose: Float32Array, edges: number[]) {
  const beside = places.map((): number[] => [])
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i],
      b = edges[i + 1]
    if (loose[a] && !beside[a].includes(b)) beside[a].push(b)
    if (loose[b] && !beside[b].includes(a)) beside[b].push(a)
  }
  const next = new Float32Array(3 * places.length)
  return () => {
    for (let k = 0; k < places.length; k++)
      for (let c = 0; c < 3 && loose[k]; c++) {
        let sum = 0
        for (const other of beside[k]) sum += places[other][c]
        next[3 * k + c] = sum / beside[k].length
      }
    for (let k = 0; k < places.length; k++)
      for (let c = 0; c < 3 && loose[k]; c++)
        places[k][c] += (next[3 * k + c] - places[k][c]) * 0.6 * loose[k]
  }
}
