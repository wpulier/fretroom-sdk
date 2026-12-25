import * as T from 'three/webgpu'
import { type forearm } from './bind.ts'
import { master } from './master.ts'
import { smooth } from '../performance.ts'

// Two bones that share the skin of the wrist leave a corner in its outline. The
// many small bones there bend one after the other. From so far out in the palm to
// as far down the forearm the skin follows a curve through all of them.
const curve = 48,
  steps = 24,
  mixes = 64
const step = (2 * curve) / steps
type Skin = {
  /** Cage vertices, and which of them the curve can reach. */
  at: Uint16Array
  turning: Uint8Array
  /** Their share of the palm and the forearm, and the forearm's part of that. */
  own: Float32Array
  arm: Float32Array
  /** How far they stand out sideways and to the back of the hand. */
  out: Float32Array
}
let skin: Skin | undefined
/** The skin that changes at the wrist. */
export function wristSkin(): Skin {
  if (skin) return skin
  const { cage, wrist } = master()
  const { p, id, weight, n } = cage
  const at: number[] = [],
    turning: number[] = [],
    owns: number[] = [],
    arms: number[] = [],
    out: number[] = []
  for (let v = 0; v < n; v++) {
    const x = p[3 * v] - wrist.x,
      y = wrist.y - p[3 * v + 1],
      z = p[3 * v + 2] - wrist.z
    if (x < -105 || x > curve + 6) continue
    let own = 0,
      arm = 0
    for (let j = 4 * v; j < 4 * v + 4; j++) {
      if (id[j] < 2) own += weight[j] / 65535
      if (id[j] === 1) arm += weight[j] / 65535
    }
    // The end of the radius is broad on the side of the thumb, and the skin on
    // its palm side does not stand out beside it.
    const turn = Math.atan2(z, y)
    const by =
      3.5 *
        smooth((x + 90) / 45) *
        smooth((16 - x) / 24) *
        smooth(1.6 - Math.abs(turn - 0.25) / 0.65) -
      2.2 *
        smooth((x + 105) / 35) *
        smooth((-8 - x) / 24) *
        smooth(1.6 - Math.abs(turn + 1.15) / 0.5)
    // On the forearm the length of the arm moves the skin along it.
    const near = x > -curve - 20
    if (own < 0.01 || !(near || by)) continue
    at.push(v)
    turning.push(near ? 1 : 0)
    owns.push(own)
    arms.push(arm / own)
    out.push(-by * Math.cos(turn), by * Math.sin(turn))
  }
  return (skin = {
    at: new Uint16Array(at),
    turning: new Uint8Array(turning),
    own: new Float32Array(owns),
    arm: new Float32Array(arms),
    out: new Float32Array(out),
  })
}
const inverse = new T.Matrix4(),
  bend = new T.Matrix4(),
  back = new T.Matrix3(),
  still = new T.Quaternion(),
  turn = new T.Quaternion(),
  part = new T.Quaternion(),
  start = new T.Vector3(),
  size = new T.Vector3(),
  here = new T.Vector3()
// For each step along the curve its middle, and where sideways and up go there.
const line = new Float64Array(9 * (steps + 1))
// For each mix of the two bones the way back into the straight hand.
const undo = new Float64Array(9 * (mixes + 1))
/** Lays the skin of the wrist along that curve. */
export function bow(
  bones: T.Matrix4[],
  offsets: Float32Array,
  { from, along, numbers: [, stretch] }: ReturnType<typeof forearm>,
) {
  const { cage, wrist } = master()
  const { p } = cage
  const { at, turning, own, arm, out } = wristSkin()
  bend.multiplyMatrices(inverse.copy(bones[0]).invert(), bones[1])
  bend.decompose(start, turn, size)
  const { elements: e } = bend
  // Along the middle of the wrist, turned a little more at each step.
  here.set(wrist.x + curve, wrist.y, wrist.z)
  for (let i = 0; i <= steps; i++) {
    if (i) {
      part.copy(still).slerp(turn, smooth((i - 0.5) / steps))
      here.add(start.set(-step, 0, 0).applyQuaternion(part))
    }
    here.toArray(line, 9 * i)
    part.copy(still).slerp(turn, smooth(i / steps))
    start
      .set(0, 1, 0)
      .applyQuaternion(part)
      .toArray(line, 9 * i + 3)
    start
      .set(0, 0, 1)
      .applyQuaternion(part)
      .toArray(line, 9 * i + 6)
  }
  // What it loses by cutting the corner it gets back on the way.
  start
    .set(wrist.x - curve, wrist.y, wrist.z)
    .applyMatrix4(bend)
    .sub(here)
  for (let i = 0; i <= steps; i++)
    for (let c = 0; c < 3; c++)
      line[9 * i + c] += start.getComponent(c) * smooth(i / steps)
  for (let i = 0; i <= mixes; i++) {
    const w = i / mixes
    const m = back.elements
    for (let c = 0; c < 9; c++)
      m[c] = w * e[c + Math.floor(c / 3)] + (c % 4 ? 0 : 1 - w)
    back.invert()
    for (let c = 0; c < 9; c++) undo[9 * i + c] = m[c]
  }
  for (let l = 0; l < at.length; l++) {
    const k = 3 * at[l]
    offsets[k + 1] += out[2 * l]
    offsets[k + 2] += out[2 * l + 1]
    if (!turning[l]) continue
    let x = p[k] + offsets[k]
    const low = x < from
    if (low) x = along(x)
    const s = (wrist.x + curve - x) / step
    if (s <= 0 || s >= steps) continue
    const y = p[k + 1] + offsets[k + 1],
      z = p[k + 2] + offsets[k + 2]
    const Y = y - wrist.y,
      Z = z - wrist.z
    const i = Math.floor(s),
      f = s - i,
      a = 9 * i,
      b = a + 9
    const w = arm[l]
    // From where the two bones carry it to where the curve does.
    let dx = 0,
      dy = 0,
      dz = 0
    for (let c = 0; c < 3; c++) {
      const to =
        (1 - f) * (line[a + c] + line[a + 3 + c] * Y + line[a + 6 + c] * Z) +
        f * (line[b + c] + line[b + 3 + c] * Y + line[b + 6 + c] * Z)
      const q = c ? (c > 1 ? z : y) : x
      const now =
        q + w * (e[c] * x + e[4 + c] * y + e[8 + c] * z + e[12 + c] - q)
      const by = own[l] * (to - now)
      if (c > 1) dz = by
      else if (c) dy = by
      else dx = by
    }
    const m = 9 * Math.round(w * mixes)
    offsets[k] +=
      (undo[m] * dx + undo[m + 3] * dy + undo[m + 6] * dz) / (low ? stretch : 1)
    offsets[k + 1] += undo[m + 1] * dx + undo[m + 4] * dy + undo[m + 7] * dz
    offsets[k + 2] += undo[m + 2] * dx + undo[m + 5] * dy + undo[m + 8] * dz
  }
  return offsets
}
