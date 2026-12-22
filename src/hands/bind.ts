import * as T from 'three/webgpu'
import handURL from './assets/fretting-hand.bin?url&inline'
import { digits } from '../performance.ts'
import { V, up, type Vec } from './math.ts'
import { anatomy } from './picking-bind.ts'
import { decodeHand } from './decode.ts'

// HM08 bind pose, skinned topology and vertex attributes. Decode on first use only.
function unpack() {
  const b = decodeHand(handURL).buffer
  const [n, e] = new Uint32Array(b, 0, 2)
  const rest = digits.map((_, i) =>
    [0, 1, 2, 3].map((j) =>
      new T.Vector3().fromArray(new Float32Array(b, 8 + 48 * i + j * 12, 3)),
    ),
  )
  return {
    n,
    rest,
    wrist: new T.Vector3().fromArray(new Float32Array(b, 248, 3)),
    p: new Float32Array(b, 260, n * 3),
    id: new Uint8Array(b, 260 + 12 * n, n * 4),
    weight: new Uint8Array(b, 260 + 16 * n, n * 4),
    color: new Uint8Array(b, 260 + 20 * n, n * 4),
    index: new Uint16Array(b, 260 + 24 * n, e),
  }
}
let cache: ReturnType<typeof unpack>
export function frettingData() {
  return (cache ??= unpack())
}
export function bind(right: boolean) {
  if (right) return anatomy()
  const { rest, id, weight } = frettingData()
  return { rest, joints: id, weight }
}
// Project the contact onto the distal skin in bind space. The bone endpoint
// sits inside the pad and is not a reliable contact on its own.
const triangles = new Map<number, Uint16Array>()
export function distalTriangles(digit: number, right: boolean) {
  const { id, index } = right ? anatomy() : frettingData()
  const key = digit + (right ? 5 : 0)
  let surface = triangles.get(key)
  if (!surface) {
    const ids: number[] = []
    for (let i = 0; i < index.length; i += 3)
      if (id[index[i] * 4] === 4 + digit * 3)
        ids.push(index[i], index[i + 1], index[i + 2])
    triangles.set(key, (surface = new Uint16Array(ids)))
  }
  return surface
}
export function padHeight(
  digit: number,
  matrix: T.Matrix4,
  contact: Vec,
  right: boolean,
) {
  const { p } = right ? anatomy() : frettingData()
  const surface = distalTriangles(digit, right)
  const ray = new T.Ray(
    contact.clone().addScaledVector(up, -16),
    up.clone(),
  ).applyMatrix4(matrix.clone().invert())
  const v = V(),
    a = V(),
    b = V(),
    c = V()
  let h = Infinity
  for (let j = 0; j < surface.length; j += 3) {
    a.fromArray(p, 3 * surface[j])
    b.fromArray(p, 3 * surface[j + 1])
    c.fromArray(p, 3 * surface[j + 2])
    if (ray.intersectTriangle(a, b, c, false, v))
      h = Math.min(h, v.applyMatrix4(matrix).y)
  }
  return h
}
