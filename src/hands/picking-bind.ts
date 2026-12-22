import * as T from 'three/webgpu'
import hand from './assets/picking-hand.bin?url&inline'
import { digits, smooth } from '../performance.ts'
import { decodeHand } from './decode.ts'

// authoring/tools/export_hands.py writes millimetres in the palm's coordinate frame.
function unpack() {
  const bytes = decodeHand(hand)
  const b = bytes.buffer,
    [n, e] = new Uint32Array(b, 0, 2)
  const rest = digits.map((_, i) =>
    [0, 1, 2, 3].map((j) =>
      new T.Vector3().fromArray(new Float32Array(b, 8 + i * 48 + j * 12, 3)),
    ),
  )
  const p = new Float32Array(n * 3),
    id = new Uint8Array(n * 4),
    weight = new Uint8Array(n * 4),
    flush = new Float32Array(n),
    nail = new Float32Array(n)
  const f = new Float32Array(b, 260, n * 7)
  for (let k = 0; k < n; k++) {
    const q = 260 + 28 * k
    for (let j = 0; j < 3; j++) p[k * 3 + j] = f[7 * k + j]
    for (let j = 0; j < 4; j++) {
      id[k * 4 + j] = bytes[q + 12 + j]
      weight[k * 4 + j] = bytes[q + 16 + j]
    }
    flush[k] = f[7 * k + 5]
    nail[k] = f[7 * k + 6]
  }
  const index = new Uint16Array(b, 260 + n * 28, e)
  // Precompute one-ring stencils for the webs and knuckles. Keep the
  // distal contact patches and independent nail shells out of this pass.
  const adj: Array<number[]> = Array.from({ length: n }, () => [])
  for (let r = 0; r < e; r += 3) {
    for (let k = 0; k < 3; k++)
      adj[index[r + k]].push(index[r + ((k + 1) % 3)] * 3)
  }
  const web: number[] = [],
    webFade: number[] = [],
    stencil: number[] = [],
    influence: number[] = []
  const ip = rest[0][2]
  const shaft = ip.clone().sub(rest[0][1]).normalize()
  for (let i = 0; i < n; i++) {
    const bone = id[i * 4],
      x = p[3 * i]
    if (nail[i] || x < -98 || (bone > 4 && (bone - 4) % 3 === 0)) continue
    // Taper the web relaxation along the proximal phalanx. A cutoff
    // at the dominant bone boundary leaves a visible ridge under the IP.
    const thumb = bone === 3 || bone === 4
    const along = thumb
      ? (x - ip.x) * shaft.x +
        (p[3 * i + 1] - ip.y) * shaft.y +
        (p[3 * i + 2] - ip.z) * shaft.z
      : 0
    if (thumb && along >= 5) continue
    const amount =
      bone === 2 || bone === 0
        ? 0.78
        : thumb
          ? 0.53 * smooth((5 - along) / 9)
          : (bone - 2) % 3 === 0
            ? 0.59
            : 0.28
    if (!adj[i].length) continue
    // Feather in bind space across both sides of the index web.
    // Adjacent vertices can belong to different metacarpals.
    let palmWeight = 0
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const link = id[k]
      if (link <= 3 || link === 5 || link === 8) palmWeight += weight[k] / 255
    }
    const fade =
      smooth((x + 80) / 24) *
      smooth((37 - x) / 26) *
      smooth((6 - p[3 * i + 1]) / 23) *
      (thumb ? smooth((1 - along) / 19) : smooth(palmWeight))
    // The three interdigital folds also need continuity across the
    // metacarpal boundaries as the fingers close around a pick.
    const y = p[3 * i + 1]
    const webWeight = Math.max(
      fade,
      smooth(2 * (1 - ((x + 30) / 22) ** 2 - ((y + 33) / 15) ** 2)),
      smooth(2 * (1 - ((x - 18) / 28) ** 2 - ((y + 14) / 13) ** 2)),
      smooth(2 * (1 - ((x - 17) / 28) ** 2 - ((y - 7) / 13) ** 2)),
      smooth(2 * (1 - ((x - 5) / 28) ** 2 - ((y - 28) / 13) ** 2)),
      smooth(2 * (1 - ((x + 10) / 19) ** 2 - ((y - 42) / 12) ** 2)),
    )
    if (webWeight) {
      web.push(3 * i, adj[i].length, ...adj[i])
      webFade.push(0.88 * webWeight)
    }
    stencil.push(3 * i, adj[i].length, ...adj[i])
    influence.push(amount)
  }
  return {
    n,
    rest,
    p,
    id,
    joints: id,
    weight,
    flush,
    nail,
    index,
    web: new Uint32Array(web),
    webFade: new Float32Array(webFade),
    stencil: new Uint32Array(stencil),
    influence: new Float32Array(influence),
    wrist: new T.Vector3().fromArray(new Float32Array(b, 248, 3)),
  }
}
let master: ReturnType<typeof unpack>
export function anatomy() {
  return (master ??= unpack())
}
