// The tube of a string: rings of vertices along its path, in metres.
import * as T from 'three/webgpu'
import { type StringPose } from './performance.ts'
import { solid } from './string-blur.ts'
import { widths } from './wire.ts'

const rings = 81,
  around = 21
const ring = Array.from({ length: around }, (_, k) => [
  Math.cos((k * Math.PI) / 10),
  Math.sin((k * Math.PI) / 10),
])
export function stringMesh() {
  const g = new T.PlaneGeometry(1, 1, around - 1, rings - 1)
  const uv = g.getAttribute('uv')
  const normals = g.getAttribute('normal')
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, uv.getY(i) * 160)
    const [dx, dy] = ring[i % around]
    normals.setXYZ(i, dx, dy, 0)
  }
  g.setAttribute('wide', widths(uv.count))
  g.setAttribute(
    'lean',
    new T.BufferAttribute(new Float32Array(2 * uv.count), 2),
  )
  g.boundingSphere = new T.Sphere()
  // Where each ring lies now, and how thick the string is there.
  g.userData.path = new Float64Array(4 * rings)
  return g
}
/** Lays a string along its path. One that has not moved is left as it is. */
export function layString(
  g: T.BufferGeometry,
  { points, swing }: StringPose,
  radius: number,
) {
  const path = g.userData.path as Float64Array
  let same = true
  const set = (k: number, value: number) => {
    if (path[k] === value) return
    path[k] = value
    same = false
  }
  for (let j = 0; j < rings; j++) {
    const [x, y, z] = points[j]
    set(4 * j, x)
    set(4 * j + 1, y)
    set(4 * j + 2, z)
    const travel = swing?.[j]
    set(
      4 * j + 3,
      radius * (travel ? solid((travel[1] - travel[0]) / 2, radius) : 1),
    )
  }
  if (same) return
  const { position, wide, lean } = g.attributes
  const places = position.array,
    widths = wide.array,
    leans = lean.array
  for (let j = 0, i = 0; j < rings; j++) {
    const k = 4 * j,
      before = j ? k - 4 : k,
      after = j < rings - 1 ? k + 4 : k
    const thick = path[k + 3],
      long = path[after + 2] - path[before + 2] || 1
    const dx = (path[after] - path[before]) / long,
      dy = (path[after + 1] - path[before + 1]) / long
    for (let n = 0; n < around; n++, i++) {
      places[3 * i] = (path[k] + thick * ring[n][0]) / 1000
      places[3 * i + 1] = (path[k + 1] + thick * ring[n][1]) / 1000
      places[3 * i + 2] = path[k + 2] / 1000
      widths[i] = thick / 1000
      leans[2 * i] = dx
      leans[2 * i + 1] = dy
    }
  }
  position.needsUpdate = wide.needsUpdate = lean.needsUpdate = true
  // Bent as far as it goes, a string stays this near to its middle.
  const end = 4 * (rings - 1)
  const { center } = g.boundingSphere!
  center.set(
    path[0] + path[end],
    path[1] + path[end + 1],
    path[2] + path[end + 2],
  )
  center.multiplyScalar(0.0005)
  g.boundingSphere!.radius = Math.abs(path[end + 2] - path[2]) / 2000 + 0.03
}
