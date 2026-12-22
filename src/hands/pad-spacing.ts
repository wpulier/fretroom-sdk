import type { HandReport } from '../performance.ts'
import type { Point, Spec } from '../music.ts'

// Nearest point on the three phalanges, in instrument millimetres.
// The same continuous boundary applies to the two sides of a contact.
function closest(chain: Point[], x: number, y: number, z: number, out: Point) {
  let best = Infinity
  for (let j = 0; j < 3; j++) {
    const a = chain[j],
      b = chain[j + 1]
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2]
    const t = Math.min(
      1,
      Math.max(
        0,
        ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) /
          (dx * dx + dy * dy + dz * dz || 1),
      ),
    )
    const px = a[0] + t * dx,
      py = a[1] + t * dy,
      pz = a[2] + t * dz
    const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2
    if (d < best) {
      best = d
      out[0] = px
      out[1] = py
      out[2] = pz
    }
  }
  return best
}

// Neighbouring pads flatten where the fingers meet. Keep the bones fixed.
// Do this before the normals are computed, so a grazing contact has no seam.
export function separatePads(
  pos: Float32Array,
  ids: Uint8Array,
  rest: Float32Array,
  fingers: HandReport['fingers'],
  sign = 1,
  plate?: Float32Array,
  vertices?: Uint16Array,
) {
  const offsets = [0, 0, 6, 15]
  const chains = [fingers.index, fingers.middle, fingers.ring, fingers.pinky]
  const a: Point = [0, 0, 0],
    b: Point = [0, 0, 0]
  const count = vertices?.length ?? ids.length
  for (let k0 = 0; k0 < count; k0++) {
    const i = vertices ? vertices[k0] : k0
    const d = ids[i] - 2
    if (d < 0 || plate?.[i]) continue
    const k = i * 3
    const free = Math.min(
      1,
      Math.max(0, (rest[k] + offsets[d] - (sign === -1 ? 10 : 5)) / 13),
    )
    if (!free) continue
    let x = pos[k],
      y = pos[k + 1],
      z = sign * pos[k + 2]
    for (let j = d - 1; j <= d + 1; j += 2) {
      if (j < 0 || j >= 4) continue
      const db = closest(chains[j], x, y, z, b)
      if (db > 225) continue
      const da = closest(chains[d], x, y, z, a)
      if (db - da > 52) continue
      const nx = a[0] - b[0],
        ny = a[1] - b[1],
        nz = a[2] - b[2]
      const r = Math.sqrt(nx * nx + ny * ny + nz * nz)
      if (r < 1) continue
      const delta = Math.min(
        6,
        (sign === -1 ? 1.16 : 0.8) + (da - db) / (2 * r),
      )
      if (delta <= 0) continue
      // Retain some of the slope on either side of the contact.
      // Projecting every picking-hand vertex onto the bisector can
      // invert adjacent triangles when two tightly curled fingers meet.
      const t = (delta * free * (sign === -1 ? 0.88 : 1)) / r
      x += nx * t
      y += ny * t
      z += nz * t
    }
    pos[k] = x
    pos[k + 1] = y
    pos[k + 2] = sign * z
  }
}

// Roll the soft underside over the neck radius and the fret crowns.
// The bound between adjacent sample vertices accounts for skin triangles
// spanning a wire. The string contact fit is above this surface.
export function fitFingerboard(pos: Float32Array, ids: Uint8Array, spec: Spec) {
  const radius = spec.radius ?? (spec.id === 'electric' ? 241 : 400)
  const crown = spec.crown ?? 1.1
  const width = (spec.width[1] - spec.width[0]) / spec.scale
  const end = spec.frames['1:' + spec.frets].contact[2] + 6
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === 0) {
      const k = i * 3,
        x = pos[k],
        y = pos[k + 1],
        z = pos[k + 2]
      if (spec.id === 'acoustic' && z > 353 && x > 0 && y < 3 && y > -118) {
        const t = Math.min(1, Math.max(0, (-y + 3) / 10))
        pos[k + 2] -= Math.min(5, Math.max(0, z - 357)) * t
      }
      if (z >= 0 && z <= end && x > 0 && y > -18 && y < 12) {
        // The heel of the palm wraps around the bound treble edge.
        const edge = spec.width[0] / 2 + width * z + 1.05
        const h = Math.max(0, (y - 1) / 9, (-y - 7) / 10)
        const depth = Math.min(6, Math.max(0, edge - x))
        if (depth > 0) pos[k] += depth * Math.max(0, 1 - h * h)
      }
      continue
    }
    if (ids[i] < 2) continue
    const k = i * 3
    const y = pos[k + 1]
    if (y > 1.35 || y < -7) continue
    const x = pos[k],
      z = pos[k + 2]
    if (z < 0 || z > end || Math.abs(x) > spec.width[0] / 2 + width * z + 2.3)
      continue
    const fret = Math.min(
      spec.frets,
      Math.max(1, Math.round(-12 * Math.log2(1 - z / spec.scale))),
    )
    const wire = spec.frames['1:' + fret].contact
    const top =
      wire[1] -
      spec.paths[5].radius +
      (wire[0] * wire[0] - x * x) / (2 * radius)
    const distance = Math.abs(z - wire[2])
    const floor =
      top + 0.12 - crown * Math.min(0.97, Math.max(0, (distance - 1.28) / 1.25))
    if (y < floor) pos[k + 1] = floor
  }
}
