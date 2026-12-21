import { Vector3 } from 'three/webgpu'

type Hand = {
  n: number
  rest: Vector3[][]
  p: Float32Array
  id: Uint8Array
  weight: Uint8Array
}

// Calibrate in the hand's own coordinate frame. The source skeleton places
// the index PIP only 35% along the finger. Keep the existing knuckle fan,
// finger lengths and nail beds, and move the pivots inside the skin.
// Hamilton & Dunsmuir (2002), PMID 12475513. The last segment includes
// the pad. The thumb's saddle joint uses a separate opposition rig.
export function pickingBind(source: Hand) {
  const rest = source.rest.map((chain, d) => {
    if (!d) return chain
    const [base, first, second, end] = chain
    const axis = end.clone().sub(base)
    const along = (v: Vector3) =>
      v.clone().sub(base).dot(axis) / axis.lengthSq()
    const pip = first
      .clone()
      .lerp(second, (0.5 - along(first)) / (along(second) - along(first)))
    const distal = d === 4 ? 0.25 : 0.5 / 2.3
    const dip = end.clone().lerp(second, distal / (1 - along(second)))
    return [base, pip, dip, end]
  })
  // Preserve the asset's anatomical region ids for material, nail and
  // contact queries. Only the deformation palette moves with the hinges.
  const joints = source.id.slice(),
    weight = new Float32Array(source.weight)
  const point = new Vector3()
  for (let i = 0; i < source.n; i++) {
    const k = i * 4
    const d = Math.floor((source.id[k] - 2) / 3)
    if (d < 1) continue
    const [m, pip, dip, tip] = rest[d]
    const axis = tip.clone().sub(m).normalize()
    point.fromArray(source.p, 3 * i)
    const at = point.clone().sub(pip).dot(axis)
    const end = point.clone().sub(dip).dot(axis)
    const scale = d === 4 ? 0.78 : 1
    const start = d * 3 + 2
    if (at < -18 * scale) {
      // Preserve web weights and the original palm transition.
      for (let j = k; j < k + 4; j++)
        if (Math.floor((joints[j] - 2) / 3) === d) joints[j] = start
      continue
    }
    // A tight hinge crushes the inside of a bend. Let the skin slide
    // over a wider region on this side while the back follows the joint.
    const inner = Math.max(
      0,
      Math.min(1, (2 - (point.z - pip.z - at * axis.z)) / 8),
    )
    const spread = (10 + 8 * inner) * scale
    const t = at / spread
    // Linear central section with quadratic shoulders. A cubic smoothstep
    // peaks too sharply in the middle for a fully flexed finger.
    const ramp = (v: number) =>
      Math.abs(v) < 0.8
        ? 0.5 + v / 1.8
        : v < 0
          ? Math.max(0, 1 + v) ** 2 / 0.72
          : 1 - Math.max(0, 1 - v) ** 2 / 0.72
    const a = 1 - ramp(t)
    const c = ramp(end / (8 * scale))
    const b = 1 - a - c
    const first = a > 0 ? 0 : b > 0 ? 1 : 2
    joints[k] = start + first
    joints[k + 1] = start + Math.min(first + 1, 2)
    joints[k + 2] = start + 2
    weight[k] = 255 * (a || b || c)
    weight[k + 1] = 255 * (first === 0 ? b : first === 1 ? c : 0)
    weight[k + 2] = 255 * (a > 0 ? c : 0)
    weight[k + 3] = 0
  }
  return { rest, joints, weight }
}
