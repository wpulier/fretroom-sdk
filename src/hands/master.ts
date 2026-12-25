import * as T from 'three/webgpu'
import file from './assets/hand.bin?url&inline'
import { digits } from '../performance.ts'
import { decodeHand } from './decode.ts'
import { shapeNails } from './nails.ts'

// One sculpted hand plays both parts. The file holds a coarse cage of quads.
// The cage carries the skin weights and the shapes the flesh takes as each
// joint bends. Every quad splits in four, and a stored offset puts the sculpted
// detail back. Millimetres, in the palm's frame, with the fingers straight.
function unpack() {
  const bytes = decodeHand(file)
  const b = bytes.buffer
  const [n, quads, count, entries] = new Uint32Array(b, 0, 4)
  let at = 16
  const take = <A>(
    Type: {
      new (b: ArrayBuffer, o: number, n: number): A
      BYTES_PER_ELEMENT: number
    },
    length: number,
  ) => {
    const array = new Type(b, at, length)
    at += length * Type.BYTES_PER_ELEMENT
    return array
  }
  const joints = take(Float32Array, 60)
  const rest = digits.map((_, i) =>
    [0, 1, 2, 3].map((j) => new T.Vector3().fromArray(joints, 12 * i + 3 * j)),
  )
  const wrist = new T.Vector3().fromArray(take(Float32Array, 3))
  const scale = take(Float32Array, count)
  const sizes = take(Uint32Array, count)
  const p = take(Float32Array, 3 * n)
  const quad = take(Uint16Array, 4 * quads)
  const weight = take(Uint16Array, 4 * n)
  // Corners first, then edges in the order they are met, then faces.
  const edges = new Map<number, number>()
  const parents: number[] = []
  for (let i = 0; i < n; i++) parents.push(i, i, i, i)
  const edge = (q: number, k: number) => {
    const a = quad[4 * q + k],
      c = quad[4 * q + ((k + 1) % 4)]
    const key = Math.min(a, c) * 65536 + Math.max(a, c)
    let id = edges.get(key)
    if (id === undefined) {
      edges.set(key, (id = parents.length / 4))
      parents.push(
        Math.min(a, c),
        Math.min(a, c),
        Math.max(a, c),
        Math.max(a, c),
      )
    }
    return id
  }
  const sides = Uint16Array.from({ length: 4 * quads }, (_, i) =>
    edge(i >> 2, i & 3),
  )
  const face = parents.length / 4
  for (let i = 0; i < 4 * quads; i++) parents.push(quad[i])
  const fine = parents.length / 4
  const coarseIndex = new Uint16Array(6 * quads),
    index = new Uint16Array(24 * quads)
  for (let q = 0; q < quads; q++) {
    for (let k = 0; k < 6; k++)
      coarseIndex[6 * q + k] = quad[4 * q + [0, 1, 2, 0, 2, 3][k]]
    for (let k = 0, at = 24 * q; k < 4; k++) {
      const u = quad[4 * q + k]
      index[at++] = u
      index[at++] = sides[4 * q + k]
      index[at++] = face + q
      index[at++] = u
      index[at++] = face + q
      index[at++] = sides[4 * q + ((k + 3) % 4)]
    }
  }
  const detail = take(Int16Array, 3 * (fine - n))
  const vertex = sizes.length ? take(Uint16Array, entries) : new Uint16Array()
  const offset = take(Int16Array, 3 * entries)
  const id = take(Uint8Array, 4 * n)
  const plate = take(Uint8Array, fine)
  const nails = shapeNails({ rest, p, id, plate, quad })
  const full = new Float32Array(3 * fine)
  for (let i = 0; i < fine; i++)
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let k = 0; k < 4; k++) sum += p[3 * parents[4 * i + k] + c]
      full[3 * i + c] = sum / 4 + (i < n ? 0 : detail[3 * (i - n) + c] / 4096)
    }
  const near = new Uint16Array(parents)
  const lost = smoothen(full, near, detail, nails.plain)
  let start = 0
  const shapes = Array.from(sizes, (size, k) => {
    const shape = {
      vertex: vertex.subarray(start, start + size),
      offset: offset.subarray(3 * start, 3 * (start + size)),
      scale: scale[k],
    }
    start += size
    return shape
  })
  const cage = { n, id, weight, p, index: coarseIndex }
  return {
    rest,
    wrist,
    cage,
    shapes,
    /** How far the places of the cage moved that the nails were shaped with, and
     *  what the finer ones lost of their detail. */
    nails: { at: nails.at, by: nails.by, lost },
    fine: { n: fine, p: full, index, plate, parents: near },
  }
}
// Where the skin rose to a nail, the finest detail of the ledge it left goes. Says
// which places lost how much.
function smoothen(
  p: Float32Array,
  parents: Uint16Array,
  detail: Int16Array,
  plain: Float32Array,
) {
  const at: number[] = [],
    by: number[] = [],
    n = plain.length
  for (let i = n; 3 * i < p.length; i++) {
    let share = 0
    for (let k = 4 * i; k < 4 * i + 4; k++)
      if (plain[parents[k]] > share) share = plain[parents[k]]
    if (!share) continue
    at.push(i)
    for (let c = 0; c < 3; c++) {
      const less = (-share * detail[3 * (i - n) + c]) / 4096
      p[3 * i + c] += less
      by.push(less)
    }
  }
  return { at, by }
}
let data: ReturnType<typeof unpack>
export const master = () => (data ??= unpack())

// Blend the parents' influences, so a split quad bends as smoothly as the cage.
// Rows are packed end to end, strongest bone first.
export function blend(parents: Uint16Array | undefined, n: number) {
  const { id, weight } = master().cage
  const start = new Uint32Array(n + 1)
  const bone = new Uint8Array(16 * n),
    share = new Float32Array(16 * n),
    owner = new Uint8Array(n)
  const sum = new Float64Array(17)
  let end = 0
  for (let i = 0; i < n; i++) {
    sum.fill(0)
    for (let k = 0; k < 4; k++) {
      const v = 4 * (parents ? parents[4 * i + k] : i)
      for (let j = v; j < v + 4; j++) sum[id[j]] += weight[j] / 262140
    }
    const first = end
    for (let j = 0; j < 17; j++) {
      if (!(sum[j] > 0)) continue
      let at = end++
      for (; at > first && sum[bone[at - 1]] < sum[j]; at--)
        bone[at] = bone[at - 1]
      bone[at] = j
    }
    for (let l = first; l < end; l++) share[l] = sum[bone[l]]
    owner[i] = bone[first]
    start[i + 1] = end
  }
  return { start, bone: bone.slice(0, end), share: share.slice(0, end), owner }
}
