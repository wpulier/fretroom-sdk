// A tiny sideways movement through overlapping silhouettes must not make
// the reflected height on the lacquer jump from a finger to the forearm.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { handShade } from '../src/hand-shade.ts'
import { digits } from '../src/performance.ts'

const shade = handShade(0, -5)
const proto = T.DataTexture.prototype
const update = Object.getOwnPropertyDescriptor(
  T.Texture.prototype,
  'needsUpdate',
).set
let grid
Object.defineProperty(proto, 'needsUpdate', {
  configurable: true,
  set(value) {
    if (this.image.width === 44) grid = this.image.data
    update.call(this, value)
  },
})
try {
  const sample = (x) => {
    const fingers = Object.fromEntries(
      digits.map((d, i) => [
        d,
        [0, 1, 2, 3].map((j) => [i === 1 ? 4 : 150, 18, 28 + j * 20]),
      ]),
    )
    shade.set({ origin: [x, 88, 0], arm: [x, 88, 60], fingers })
    return grid.slice()
  }
  const a = sample(28.99),
    b = sample(29.01)
  const jump = Math.max(
    ...a.map((v, i) =>
      i % 4 === 1 && a[i - 1] > 180 ? Math.abs(v - b[i]) : 0,
    ),
  )
  console.log(
    'Largest reflected height change in a 0.02 mm crossing',
    (jump * 128) / 255,
    'mm',
  )
  assert.ok(jump <= 2)
  const sun = new T.Vector3(-447, 410, 117)
  shade.direction(sun, false, true)
  const projected = sample(29.01)
  assert.ok(projected.some((v, i) => i % 4 === 2 && v > 0))
  shade.direction(sun, true, true)
  assert.deepEqual(sample(29.01), b)
} finally {
  delete proto.needsUpdate
  shade.dispose()
}
