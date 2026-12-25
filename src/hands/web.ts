import { smooth } from '../performance.ts'
import { webShape } from './web-shape.ts'

// Between the thumb and the index a sheet of skin spans the angle. The stored
// shapes leave its edge as a narrow notch at the root of the thumb, behind a fold.
// A real one is drawn into a wide arc when the thumb stands off, and smooth. The
// shape here is the skin with the least bending over 28 mm around that notch, its
// rim held and its edge drawn out a little, solved for a bare hand and for a hand
// with a pick at once.
let made: { at: Uint16Array; by: Float32Array } | undefined
/** The skin that moves with the edge of the web. */
export function webSkin() {
  if (made) return made
  const bytes = Uint8Array.from(atob(webShape), (c) => c.charCodeAt(0))
  const n = bytes.length / 8
  const by = Float32Array.from(
    new Int16Array(bytes.buffer, 2 * n),
    (v) => v / 1000,
  )
  return (made = { at: new Uint16Array(bytes.buffer, 0, n), by })
}
/** Spans the web in a wide arc, the further the thumb stands off. */
export function fill(phi: ArrayLike<number>, offsets: Float32Array) {
  // Where the first bone of the thumb points, as flesh.ts measures it.
  const y = 0.4 * phi[40] - 0.5,
    z = 0.4 * phi[41] - 0.25
  const off =
    (180 / Math.PI) *
    Math.atan2(Math.hypot(y, z), Math.sqrt(Math.max(0, 1 - y * y - z * z)))
  const share = smooth((off - 22) / 11)
  if (!share) return offsets
  const { at, by } = webSkin()
  for (let i = 0; i < at.length; i++)
    for (let c = 0; c < 3; c++) offsets[3 * at[i] + c] += share * by[3 * i + c]
  return offsets
}
