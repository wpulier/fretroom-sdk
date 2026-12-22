import * as T from 'three/webgpu'
import {
  digits,
  clamp,
  smooth,
  type Playing,
  type StringPose,
} from '../performance.ts'
import { V, vv, unit, across, type Vec, type Pose } from './math.ts'
import { bind, frettingData } from './bind.ts'
import { skin, skinNormals, finishSkin } from './skin.ts'
import { computeFor } from './compute.ts'
import { fitFingerboard, separatePads } from './pad-spacing.ts'

// Bind-space masks keep corrective shapes off the nail plates, finger pads
// and webs. Preserve the bony cap on the outside of a bent joint while
// allowing soft tissue on the inside to compress.
function sculpt() {
  const { rest } = bind(false)
  const { n, p: original, id } = frettingData()
  const p = original.slice()
  const [, , hinge, tip] = rest[0]
  const axis = tip.clone().sub(hinge)
  const length = axis.length()
  axis.normalize()
  const side = unit(across.clone().cross(axis))
  const dorsal = axis.clone().cross(side)
  const polish: { at: number; normal: Vec; mask: number }[] = []
  // Form a smooth convex thumbnail in bind space. Keep the pad, folds
  // and underside untouched so the same contact surface feeds the solver.
  for (let i = 0; i < n; i++) {
    if (id[i * 4] !== 4) continue
    const q = V().fromArray(p, 3 * i)
    const local = q.clone().sub(hinge)
    const u = local.dot(axis) / length
    const v = local.dot(side) / 5.6 - (0.25 - (u - 0.5) * 0.68)
    const back = local.dot(dorsal)
    const width = (u - 0.74) / 0.26
    const m =
      smooth((back - 2.9) / 2.4) *
      smooth((1.22 - width ** 4 - 1.14 * v * v) / 0.55)
    const mask =
      smooth((back - 1.8) / 2.8) *
      smooth((1.5 - width ** 4 - 1.14 * v * v) / 0.58)
    if (mask)
      polish.push({
        at: 3 * i,
        mask,
        normal: dorsal
          .clone()
          .addScaledVector(
            axis,
            (2 * 9.7 * (u - 0.524) + 0.68 * 6.7 * v) / length,
          )
          .addScaledVector(side, (6.7 * v) / 5.6)
          .normalize(),
      })
    if (!m) continue
    const plate = 8.29 - 9.7 * (u - 0.524) ** 2 - 3.35 * v * v
    const edge = smooth((u - 0.83) / 0.08)
    q.addScaledVector(
      dorsal,
      m * T.MathUtils.clamp(plate + 0.23 * edge - back, -0.68, 0.88),
    )
    q.addScaledVector(axis, 0.51 * m * edge)
    q.toArray(p, i * 3)
  }
  const joints = new Uint8Array(n)
  const radius = new Float32Array(n)
  const cover = new Float32Array(n)
  const relief = new Float32Array(n)
  const tone = new Float32Array(n)
  const soften = new Float32Array(n)
  const vascular = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2]
    const b = id[i * 4],
      d = Math.floor((b - 2) / 3)
    if (b <= 3 || b === 5) {
      // Only relax the web and base of the thumb. Never blur the contact pads.
      soften[i] =
        0.77 *
        smooth((-y - 8) / 14) *
        smooth((-x + 4) / 23) *
        smooth((x + 129) / 39)
    }
    if (b === 5 || b < 2) {
      soften[i] = Math.max(
        soften[i],
        0.98 *
          smooth((-y - 3) / 9) *
          smooth((32 - Math.abs(x - 3)) / 12) *
          smooth((-z + 7) / 4),
      )
    }
    if (d >= 2 && (b - 2) % 3 === 0) {
      soften[i] = Math.max(
        soften[i],
        0.65 * smooth((18 - Math.abs(x - rest[d][0].x - 6)) / 10),
      )
    }
    if (x < -79) {
      const inside = smooth((-z - 8) / 9)
      const along = x + 95 + 0.006 * y * y + Math.sin(0.36 * y) * 0.45
      const crease =
        inside *
        (Math.exp(-0.9 * along * along) +
          0.56 * Math.exp(-1.4 * (along + 4.7 + 0.12 * y) ** 2))
      relief[i] += 0.28 * crease
      tone[i] += 0.48 * crease
    }
    if (d > 0) {
      const j =
        b === 3 * d + 2
          ? 1
          : b === 3 * d + 4
            ? 2
            : rest[d][1].distanceToSquared(vv(x, y, z)) <
                rest[d][2].distanceToSquared(vv(x, y, z))
              ? 1
              : 2
      const q = vv(x, y, z).sub(rest[d][j])
      const dir = unit(rest[d][j + 1].clone().sub(rest[d][j - 1]))
      const dorsal = unit(dir.clone().cross(across.clone().cross(dir)))
      const r = d === 4 ? 0.83 : 1
      const s = q.dot(dir) / r
      const mask =
        smooth((q.dot(dorsal) / r - 1) / 4) * smooth((11 - Math.abs(s)) / 6)
      // Relax the high-curvature dorsal skin at the two hinges. Keep
      // pad and nail vertices out of the relaxation neighbourhood.
      if (mask > 0) {
        soften[i] = Math.max(soften[i], mask * (j === 1 ? 0.18 : 0.105))
        cover[i] = mask
        joints[i] = d * 3 + j
        radius[i] = q.length()
      }
    }
    if (z > 2 && x < -6) {
      // Taper the superficial vessels away before the finger joints.
      const mask =
        smooth((z - 2) / 10) * smooth((-x - 6) / 24) * smooth((x + 200) / 78)
      const curve = 2.6 * Math.sin(x * 0.072) + 1.32 * Math.sin(x * 0.161)
      const vein = (v: number) => Math.exp(-0.155 * v * v)
      const trunk = vein(y - 6 - 0.087 * x - curve) * smooth((-x - 18) / 25)
      const branch =
        vein(y - 13 - 0.297 * x - curve * 0.58) * smooth((x + 52) / 24)
      const outer = vein(y + 14 - 0.038 * x + curve) * smooth((x + 138) / 52)
      const v = mask * (Math.max(trunk, branch) + outer * 0.8)
      relief[i] += 0.41 * v
      vascular[i] = v
    }
    if (z < 2 || x > 13 || x < -114) continue
    // Dorsal ridges follow each extensor toward its knuckle, converging
    // at the retinaculum. Leave the pads and the wrist crease untouched.
    let amount = 0
    for (let k = 1; k <= 4; k++) {
      const m = rest[k][0],
        dx = x - m.x
      const offset = y - (m.y * (1 + 0.0058 * Math.min(0, dx)) + 0.04 * dx)
      const tendon =
        Math.exp(-(offset * offset) / 7.4) *
        smooth(-dx / 14) *
        smooth((dx + 102) / 40)
      const cap = Math.exp(-((dx + 3) ** 2) / 74 - (offset * offset) / 42)
      amount += 0.83 * tendon + 1.63 * cap
    }
    const back = smooth((z - 2) / 9)
    const styloid = Math.exp(-((x + 91) ** 2) / 85 - (y - 17) ** 2 / 54)
    relief[i] += (amount + 1.1 * styloid) * back
    tone[i] += Math.min(1, amount * 0.49) * back
  }
  const graph = new Map<number, Set<number>>()
  const idx = frettingData().index
  for (let i = 0; i < idx.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const k = idx[i + j]
      if (soften[k] > 0) {
        let adjacent = graph.get(k)
        if (!adjacent) graph.set(k, (adjacent = new Set()))
        adjacent.add(idx[i + ((j + 1) % 3)])
        adjacent.add(idx[i + ((j + 2) % 3)])
      }
    }
  // Number the mobile vertices first and the fixed rim last. A single
  // compact patch is enough for all iterations of the skin relaxation.
  const slots = new Map<number, number>()
  const offsets: number[] = []
  const slot = (i: number) => {
    let j = slots.get(i)
    if (j === undefined) {
      j = offsets.length * 3
      slots.set(i, j)
      offsets.push(i * 3)
    }
    return j
  }
  for (const i of graph.keys()) slot(i)
  const neighbors: number[] = []
  const weights = new Float32Array(graph.size)
  const ends = new Uint32Array(graph.size)
  let t = 0
  for (const [i, adjacent] of graph) {
    for (const j of adjacent) neighbors.push(slot(j))
    weights[t] = soften[i]
    ends[t++] = neighbors.length
  }
  const blend = {
    offsets: new Uint32Array(offsets),
    weights,
    ends,
    coeff: relaxation(31, 14),
    out: new Float32Array(3 * offsets.length),
    src: new Float32Array(3 * offsets.length),
    dst: new Float32Array(3 * offsets.length),
  }
  return {
    polish,
    p,
    joints,
    radius,
    cover,
    relief,
    tone,
    vascular,
    blend,
    neighbors: new Uint32Array(neighbors),
  }
}
let fretMask: ReturnType<typeof sculpt>
// A weighted neighbor average on the closed triangle mesh has spectrum
// in [-1/2,1]. Expand the authored diffusion in the Chebyshev basis on
// that interval. Recurrence uses x T_j = (T_(j-1)+T_(j+1))/2. Fold
// omitted mass into the final two terms to retain both f(1) and f'(1).
function relaxation(passes: number, order: number) {
  let c = new Float64Array(passes + 1)
  c[0] = 1
  for (let k = 0; k < passes; k++) {
    const next = new Float64Array(passes + 1)
    for (let i = 0; i <= k; i++) {
      next[i] += 0.25 * c[i]
      next[Math.abs(i - 1)] += 0.375 * c[i]
      next[i + 1] += 0.375 * c[i]
    }
    c = next
  }
  for (let j = order + 1; j < c.length; j++) {
    const v = (j * j - order * order) / (2 * order - 1)
    c[order] += c[j] * (1 + v)
    c[order - 1] -= c[j] * v
  }
  return c.slice(0, order + 1)
}
// The two work buffers alternate. Both contain the same fixed rim so that
// no pass needs to scatter the patch back onto the full hand.
function relax(
  dst: Float32Array,
  blend: ReturnType<typeof sculpt>['blend'],
  neighbors: Uint32Array,
) {
  const { offsets, weights, ends, out, coeff } = blend
  let a = blend.src
  for (let i = 0, k = 0; i < offsets.length; i++, k += 3) {
    const q = offsets[i]
    a[k] = dst[q]
    a[k + 1] = dst[q + 1]
    a[k + 2] = dst[q + 2]
  }
  let b = blend.dst
  b.set(a)
  for (let i = 0; i < 3 * weights.length; i++) out[i] = a[i] * coeff[0]
  for (let pass = 1; pass < coeff.length; pass++) {
    const factor = pass === 1 ? 4 / 3 : 8 / 3
    const c = coeff[pass]
    for (let i = 0, k = 0, j = 0; i < weights.length; i++, k += 3) {
      const end = ends[i],
        count = end - j,
        w = weights[i] * factor
      let x = 0,
        y = 0,
        z = 0
      for (; j < end; j++) {
        const q = neighbors[j]
        x += a[q]
        y += a[q + 1]
        z += a[q + 2]
      }
      b[k] = 2 * a[k] - b[k] + w * (x / count - a[k])
      out[k] += b[k] * c
      b[k + 1] = 2 * a[k + 1] - b[k + 1] + w * (y / count - a[k + 1])
      out[k + 1] += b[k + 1] * c
      b[k + 2] = 2 * a[k + 2] - b[k + 2] + w * (z / count - a[k + 2])
      out[k + 2] += b[k + 2] * c
    }
    const swap = a
    a = b
    b = swap
  }
  for (let i = 0, k = 0; i < weights.length; i++, k += 3) {
    const q = offsets[i]
    dst[q] = out[k]
    dst[q + 1] = out[k + 1]
    dst[q + 2] = out[k + 2]
  }
}

export function deformFretting(
  mesh: ReturnType<typeof skin>,
  pose: Pose,
  o: Playing,
  rows: StringPose[],
  probe: boolean,
) {
  const { n, id } = frettingData()
  const { joints: palette, weight } = bind(false)
  const {
    polish,
    p,
    joints,
    radius,
    cover,
    relief,
    tone,
    vascular,
    blend,
    neighbors,
  } = (fretMask ??= sculpt())
  const [, mc, ip, end] = pose.report.fingers.thumb.map(V)
  const proximal = ip.clone().sub(mc)
  const bend = proximal.angleTo(end.clone().sub(ip))
  const flexion = smooth(bend / 1.05)
  if (!probe) mesh.userData.thumbFold.value = 0.44 + 0.48 * flexion
  const pivots = digits.flatMap((d) => pose.report.fingers[d].slice(0, 3))
  const wristX = frettingData().wrist.x
  const restThumb =
    !rows.some((r) => r.finger === 'thumb') &&
    !o.rig?.fret?.fingers?.thumb &&
    !o.rig?.fret?.origin &&
    !o.rig?.fret?.wrist &&
    !o.rig?.fret?.offset &&
    !o.rig?.fret?.rotation
  const join = o.spec.joint ?? (o.spec.id === 'electric' ? 17 : 14)
  const neckEnd = o.spec.scale * (1 - 2 ** (-join / 12)) + 10
  const forearm = V(pose.report.wrist).distanceTo(V(pose.report.elbow))
  const exertion = Math.min(
    1,
    rows.reduce(
      (x, row) =>
        x +
        (row.finger ? row.pressure * 0.17 + Math.abs(row.offset) * 0.045 : 0),
      0,
    ),
  )
  // The last rings of the skin terminate inside the rolled cuff.
  const sleeve = o.rig?.body?.visible
  const span = sleeve ? forearm * 0.655 : forearm
  const attr = mesh.geometry.getAttribute('position')
  const dst = attr.array
  const transforms = pose.bones.map((b) => b.elements)
  const sign = 1
  const colors = mesh.geometry.getAttribute('color')
  const base = (mesh.userData.base ??= colors.array.slice()) as Float32Array
  const compute = probe ? undefined : computeFor(mesh)
  const occluders = new Float64Array(45)
  for (let j = 0; j < digits.length; j++) {
    const f = pose.report.fingers[digits[j]]
    for (let k = 0; k < 3; k++) occluders.set(f[k + 1], 3 * (3 * j + k))
  }
  mesh.scale.z = sign
  for (let i = 0; i < n; i++) {
    const k = 3 * i,
      x = p[k],
      y = p[k + 1],
      z = p[k + 2] + relief[i]
    let X = 0,
      Y = 0,
      Z = 0,
      sum = 0
    const forearmVertex = x < wristX + 30
    const u = forearmVertex ? smooth((wristX + 30 - x) / 72) : 0
    // The original forearm is pitched relative to the metacarpal plane.
    // Recenter the skin around the solved forearm axis before extending it.
    const fromWrist = Math.max(0, wristX - x)
    const dorsal = z + u * (2.2 + 0.21 * fromWrist)
    const lateral = y + u * (0.041 * fromWrist - 1)
    for (let j = i * 4; j < i * 4 + 4; j++) {
      if (!weight[j]) break
      const w = weight[j]
      // Lengthen only beyond the wrist. Stretching the whole forearm
      // matrix pulls weighted knuckles and the heel of the palm apart.
      const m = transforms[palette[j]]
      // Only forearm vertices use the sleeve profile. The rest can
      // apply the same rigid transform without evaluating its curves.
      if (palette[j] !== 1) {
        X += w * (m[0] * x + m[4] * lateral + m[8] * dorsal + m[12])
        Y += w * (m[1] * x + m[5] * lateral + m[9] * dorsal + m[13])
        Z += w * (m[2] * x + m[6] * lateral + m[10] * dorsal + m[14])
        sum += w
        continue
      }
      const distance = Math.max(0, wristX - 30 - x)
      const along = x - distance * ((span - 121) / 94)
      const taper =
        (1 + 0.08 * smooth(distance / 90)) *
        (sleeve ? 1 - 0.69 * smooth((distance - 56) / 25) : 1)
      // The extensor mass swells toward the elbow. At the wrist the
      // radius and ulna remain relatively flat. Never widen the thumb web.
      const belly = smooth((distance - 4) / 62)
      const y1 = lateral * taper * (1 + belly * (0.125 + 0.035 * exertion)),
        z1 =
          dorsal * taper * (1 + belly * (0.072 + 0.045 * exertion)) +
          belly * 1.5
      X += w * (m[0] * along + m[4] * y1 + m[8] * z1 + m[12])
      Y += w * (m[1] * along + m[5] * y1 + m[9] * z1 + m[13])
      Z += w * (m[2] * along + m[6] * y1 + m[10] * z1 + m[14])
      sum += w
    }
    X /= sum
    Y /= sum
    Z /= sum
    if (cover[i] > 0) {
      const pivot = pivots[joints[i]]
      const dx = X - pivot[0],
        dy = Y - pivot[1],
        dz = Z - pivot[2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const restore =
        0.7 *
        cover[i] *
        T.MathUtils.clamp(radius[i] / Math.max(len, 0.1) - 1, 0, 0.73)
      X += dx * restore
      Y += dy * restore
      Z += dz * restore
    }
    // Flatten the soft pad around each wire while retaining its curved sides.
    // The small ridge under the string is a shallow compression groove.
    const dominant = id[4 * i]
    let contactShade = 1
    let blanch = 0
    // Rest the opposing thumb against the same half-ellipse used by
    // the Blender neck loft. Preserve the pad shoulders past the edge.
    if (
      restThumb &&
      dominant >= 2 &&
      dominant <= 4 &&
      Z >= 0 &&
      Z <= neckEnd &&
      Y < -5.9
    ) {
      const half =
        0.5 * o.spec.width[0] +
        ((o.spec.width[1] - o.spec.width[0]) * Z) / o.spec.scale
      const t = X / half
      const back =
        -5.9 - (15 + (3 * Z) / neckEnd) * Math.sqrt(Math.max(0, 1 - t * t))
      const delta = Math.max(
        0,
        Y - back + 0.1 + 0.3 * smooth((Math.abs(t) - 0.42) / 0.24),
      )
      if (delta > 0) {
        Y -= delta * smooth((1 - Math.abs(t)) / 0.13)
        blanch = clamp(delta * 0.45)
      }
    }
    if (
      dominant >= 4 &&
      ((dominant - 4) % 3 === 0 || dominant === 6 || dominant === 5)
    ) {
      const finger = digits[Math.floor((dominant - 2) / 3)]
      for (const row of rows) {
        if (!row.pressure || row.finger !== finger) continue
        const dx = X - row.pad[0],
          dz = Z - row.pad[2]
        const d2 = dx * dx + dz * dz,
          dy = Y - row.pad[1]
        if (d2 > 49 || dy > 3.5) continue
        const radius2 = 15 + 34 * Math.sqrt(row.pressure)
        const strength = clamp(1 - d2 / radius2) * (row.compression / 0.44)
        const floor =
          row.radius * Math.exp((-dx * dx) / 1.85) - 0.042 + dz * 0.016
        const depth = Math.max(0, floor - dy)
        Y += depth * strength
        // Conserve some pad volume on both shoulders of the compression
        // groove. A narrow relief line follows the actual wire diameter.
        X += 0.085 * dx * depth * strength
        Z += 0.045 * dz * depth * strength
        blanch = strength * clamp(1 - dy / 3.5)
      }
    }
    dst[k] = X
    dst[k + 1] = Y
    dst[k + 2] = sign * Z
    if (probe) continue
    const bone = id[4 * i]
    if (compute?.fret) {
      const a = compute.source,
        j = i * 8
      a[j] = X
      a[j + 1] = Y
      a[j + 2] = Z
      a[j + 3] = blanch
      a[j + 4] = tone[i]
      a[j + 5] = vascular[i]
      a[j + 6] = x
      a[j + 7] = Math.floor((bone - 2) / 3)
      continue
    }
    let ao = contactShade
    if (Y > 0 && Math.abs(X) < 26 && Z >= 0 && Z < 480)
      ao *= 1 - 0.39 * Math.exp(-Y * 0.19)
    if (bone >= 2 || x > -80) {
      const finger = Math.floor((bone - 2) / 3)
      let dist = 600
      for (let q = 0; q < 15; q++) {
        // The palm and the bases of the digits share a continuous
        // surface. A hard change of occluder at a dominant-weight
        // boundary paints a sawtooth shadow on the web.
        if (finger === ((q / 3) | 0) || (finger < 0 && q % 3 === 0)) continue
        const dx = X - occluders[3 * q],
          dy = Y - occluders[3 * q + 1],
          dz = Z - occluders[3 * q + 2]
        let gap = dx * dx + dy * dy + dz * dz
        dist = Math.min(dist, gap)
      }
      const fade = finger < 0 ? smooth((x + 80) / 50) * 0.48 : 1
      ao *= 1 - fade * 0.77 * clamp((680 - dist) / 620) ** 2
    }
    colors.setXYZ(
      i,
      base[k] * (0.18 + 0.82 * ao - 0.025 * tone[i] - 0.113 * vascular[i]),
      base[k + 1] *
        (ao + 0.12 * blanch - 0.123 * tone[i] + 0.022 * vascular[i]),
      base[k + 2] *
        (ao + 0.11 * blanch - 0.117 * tone[i] - 0.036 * vascular[i]),
    )
  }
  relax(dst as Float32Array, blend, neighbors)
  separatePads(
    dst as Float32Array,
    mesh.geometry.attributes.digitId.array as Uint8Array,
    p,
    pose.report.fingers,
    sign,
  )
  if (!o.rig?.fret?.origin && !o.rig?.fret?.wrist)
    fitFingerboard(
      dst as Float32Array,
      mesh.geometry.attributes.digitId.array as Uint8Array,
      o.spec,
    )
  if (probe) return
  if (compute?.fret) {
    const matrix = new T.Matrix3().getNormalMatrix(pose.bones[4]),
      q = V()
    const { crown } = compute.fret
    for (const { at, mask, normal } of polish) {
      const j = (at / 3) * 4
      q.copy(normal).applyNormalMatrix(matrix).toArray(crown, j)
      crown[j + 3] = mask
    }
    compute.fret.run(dst as Float32Array, occluders)
    finishSkin(mesh, o)
    return
  }
  colors.needsUpdate = attr.needsUpdate = true
  const normalAttr = skinNormals(mesh)
  const ns = normalAttr.array
  // Orient the keratin surface with the last phalanx. Use the crown's
  // analytic slope inside the plate to avoid reflecting the crease loops.
  const plateNormal = new T.Matrix3().getNormalMatrix(pose.bones[4])
  const q = V(),
    normalAt = V()
  for (const { at, mask, normal } of polish) {
    q.copy(normal).applyNormalMatrix(plateNormal)
    q.z *= sign
    normalAt.fromArray(ns, at).lerp(q, mask).normalize().toArray(ns, at)
  }
  normalAttr.needsUpdate = true
  finishSkin(mesh, o)
}
