// A string that rings swings several times during one picture. What the eye sees
// is not a wire that jumps about, but a soft band as wide as the swing, denser at
// both sides where the wire turns round.
import * as T from 'three/webgpu'
import { attribute } from 'three/tsl'
import { smooth, type StringPose } from './performance.ts'
import { filled, widths } from './wire.ts'

const stations = 81
const around = 21
const covered = attribute<'float'>('cover', 'float').mul(filled)
const ring = Array.from({ length: around }, (_, k) => [
  Math.cos((k * Math.PI) / 10),
  Math.sin((k * Math.PI) / 10),
])
// How much of the wire itself is left, once it swings this far to either side.
export const solid = (half: number, radius: number) =>
  1 - smooth((half / radius - 0.15) / 0.35)

// The share of the time that a wire swinging `half` to either side covers a line
// at `u` from the middle of its swing.
function share(u: number, half: number, radius: number) {
  const when = (edge: number) =>
    Math.asin(T.MathUtils.clamp(edge / Math.max(half, 1e-6), -1, 1))
  const time = (when(u + radius) - when(u - radius)) / Math.PI
  // A wire is thin but it glints many times brighter than white paper. The glint
  // stays in the eye and on film long after a share this small of anything dull has
  // gone, most of all right where a finger has just let the string go.
  return time ** 0.55
}

export function stringBlur(wire: T.Mesh) {
  const geometry = wire.geometry.clone()
  const cover = new T.BufferAttribute(new Float32Array(stations * around), 1)
  geometry.setAttribute('cover', cover)
  const width = widths(stations * around)
  geometry.setAttribute('wide', width)
  geometry.setAttribute('lean', wire.geometry.getAttribute('lean'))
  const material = (wire.material as T.MeshStandardNodeMaterial).clone()
  material.transparent = true
  material.depthWrite = false
  material.side = T.FrontSide
  material.opacityNode = covered
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.receiveShadow = wire.receiveShadow
  mesh.renderOrder = 1
  // The wire swings mostly along the soundboard, and a little into it.
  function update({ swing, points }: StringPose, radius: number, tilt = 0.23) {
    const long = Math.hypot(1, tilt)
    const [x, y] = [1 / long, -tilt / long]
    mesh.visible = !!swing && wire.visible
    if (!swing) return
    const { position, normal } = geometry.attributes
    for (let j = 0; j < stations; j++) {
      const [from, to] = swing[j]
      const half = ((to - from) / 2) * long,
        middle = (to + from) / 2
      const [px, py, pz] = points[j]
      const wide = half + radius
      for (let k = 0; k < around; k++) {
        const [c, s] = ring[k],
          i = j * around + k
        const u = wide * c,
          v = radius * s
        position.setXYZ(
          i,
          (px + middle + u * x - v * y) / 1000,
          (py - tilt * middle + u * y + v * x) / 1000,
          pz / 1000,
        )
        const across = c / wide,
          up = s / radius
        const n = Math.hypot(across, up)
        normal.setXYZ(
          i,
          (across * x - up * y) / n,
          (across * y + up * x) / n,
          0,
        )
        cover.setX(i, share(u, half, radius))
        width.setX(i, wide / 1000)
      }
    }
    for (const a of [position, normal, cover, width]) a.needsUpdate = true
  }
  return { mesh, update }
}
