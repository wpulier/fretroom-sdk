import { smooth } from '../performance.ts'
import { backShape, webShape } from './web-shape.ts'

// Between the thumb and the index a sheet of skin spans the angle. The stored
// shapes leave its edge as a narrow notch at the root of the thumb, behind a fold.
// A real one is drawn into a wide arc when the thumb stands off, and smooth. The
// shape here is the skin with the least bending over 28 mm around that notch, its
// rim held and its edge drawn out a little, solved for a bare hand and for a hand
// with a pick at once.
//
// The back of the thumb has one more, around its middle joint. Behind that joint the
// stored shapes leave a dip, and the bone stands over it as a knob, also when the thumb
// is straight and a real one runs from the wrist in one line. This takes away a little
// more than half of it, so the joint still reads as a knuckle. Bent, the bone may show.
const read = (shape: string) => {
  const bytes = Uint8Array.from(atob(shape), (c) => c.charCodeAt(0))
  const n = bytes.length / 8
  const by = Float32Array.from(
    new Int16Array(bytes.buffer, 2 * n),
    (v) => v / 1000,
  )
  return { at: new Uint16Array(bytes.buffer, 0, n), by }
}
let made: ReturnType<typeof read>[] | undefined
/** The skin that moves with the edge of the web, and that on the back of the thumb. */
export const webSkin = () => (made ??= [webShape, backShape].map(read))
/** Spans the web in a wide arc, the further the thumb stands off, and smooths its back. */
export function fill(phi: ArrayLike<number>, offsets: Float32Array) {
  // Where the first bone of the thumb points, as flesh.ts measures it.
  const y = 0.4 * phi[40] - 0.5,
    z = 0.4 * phi[41] - 0.25
  const off =
    (180 / Math.PI) *
    Math.atan2(Math.hypot(y, z), Math.sqrt(Math.max(0, 1 - y * y - z * z)))
  // How far the middle joint is bent.
  const bend = 40 * phi[46]
  const shares = [smooth((off - 22) / 11), 1 - smooth((bend - 6) / 20)]
  webSkin().forEach(({ at, by }, k) => {
    const share = shares[k]
    if (!share) return
    for (let i = 0; i < at.length; i++)
      for (let c = 0; c < 3; c++)
        offsets[3 * at[i] + c] += share * by[3 * i + c]
  })
  return offsets
}
