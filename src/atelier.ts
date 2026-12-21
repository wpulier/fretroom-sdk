import * as T from 'three/webgpu'
import { separatePads } from './pad-spacing.ts'
import hand from './picking-hand.bin?url&inline'
import {
  digits,
  smooth,
  loadTime,
  type HandReport,
  type Playing,
  type StringPose,
} from './performance.ts'

// authoring/tools/atelier.py writes millimetres in the palm's coordinate frame.
function unpack() {
  const bytes = Uint8Array.from(atob(hand.split(',')[1]), (c) =>
    c.charCodeAt(0),
  )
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
    if (fade) {
      web.push(3 * i, adj[i].length, ...adj[i])
      webFade.push(0.88 * fade)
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

type Frame = {
  report: HandReport
  bones: T.Matrix4[]
  squeeze?: { point: T.Vector3; normal: T.Vector3; amount: number }
}
export function deformAtelier(
  mesh: T.Mesh,
  pose: Frame,
  o: Playing,
  rows: StringPose[],
  pick?: T.Mesh,
  probe = false,
  hybrid = false,
) {
  mesh.scale.z = -1
  const { n, p, id, weight, nail, wrist, flush } = anatomy()
  const colors = mesh.geometry.attributes.color
  const color = colors.array
  const matrices = pose.bones.map((m) => m.elements)
  // At the saddle, twisting the thumb into opposition can flatten the
  // web. Blend rotations about the shared pivot for the first two links.
  const saddle = anatomy().rest[0][1]
  const spin = pose.bones.slice(2, 4).map((m) => {
    const rotation = m.clone().scale(new T.Vector3(1, 1, -1))
    return new T.Quaternion()
      .setFromRotationMatrix(rotation.extractRotation(rotation))
      .normalize()
  })
  const around = new T.Quaternion()
  const local = new T.Vector3()
  const attr = mesh.geometry.attributes.position
  const dst = attr.array
  const forearm = new T.Vector3(...pose.report.wrist).distanceTo(
    new T.Vector3(...pose.report.elbow),
  )
  const span = o.rig?.body?.visible ? forearm * 0.655 : forearm
  const normal = pick
    ? new T.Vector3(0, 0, 1).applyQuaternion(pick.quaternion)
    : pose.squeeze?.normal
  const center = pick?.position ?? pose.squeeze?.point
  const grip = pick
    ? new T.Vector3(0, 14, 0)
        .applyQuaternion(pick.quaternion)
        .add(pick.position)
    : center
  const pressure = pose.squeeze?.amount ?? 1
  const tapping = !pick && o.rig?.pick?.fingers?.index?.target
  const boardEnd = o.spec.scale * (1 - 2 ** (-o.spec.frets / 12))
  // The outside of a bent knuckle wraps around a curved condyle. Linear
  // blending alone cuts a chord through it. Recover only the outward
  // component, leaving the inside of the bend free to fold.
  const hinges = digits.flatMap((d) => {
    const nodes = pose.report.fingers[d].map((v) => new T.Vector3(...v))
    return nodes.slice(0, 3).map((pivot, j) => {
      const outgoing = nodes[j + 1].clone().sub(pivot).normalize()
      const incoming = j
        ? pivot
            .clone()
            .sub(nodes[j - 1])
            .normalize()
        : new T.Vector3().setFromMatrixColumn(pose.bones[0], 0)
      const axis = incoming.sub(outgoing)
      const angle = Math.min(2.8, axis.lengthSq())
      const line = nodes[j + 1].clone().sub(pivot)
      const radius =
        (d === 'thumb' ? [14, 10, 9] : [9.9, 8.35, 7.4])[j] *
        (d === 'pinky' ? 0.78 : d === 'ring' ? 0.96 : 1)
      return {
        pivot,
        axis: axis.normalize(),
        angle,
        line,
        inv: 1 / (line.lengthSq() || 1),
        radius,
      }
    })
  })
  const contacts =
    !pick || hybrid
      ? (o.strokes ?? []).flatMap((h) => {
          const finger = h.player ?? o.rig?.plectrum?.player
          if (
            !finger ||
            finger === 'pick' ||
            h.type === 'hammer' ||
            h.type === 'pull' ||
            h.age < -loadTime(h) ||
            h.age > 7 ||
            o.rig?.pick?.fingers?.[finger]?.target
          )
            return []
          const row = rows[6 - h.string]
          const amount =
            smooth(1 - Math.abs(h.age) / (h.age > 0 ? 7 : loadTime(h))) *
            (h.velocity ?? 0.85)
          return [{ bone: 4 + digits.indexOf(finger) * 3, row, amount }]
        })
      : []
  for (let k = 0; k < n; k++) {
    const r = k * 3,
      q = k * 4,
      bone = id[q]
    let x = p[r],
      y = p[r + 1],
      z = p[r + 2]
    if (x < wrist.x - 25) {
      const t = (-x + wrist.x - 25) / (320 + wrist.x - 25)
      x = wrist.x - 25 - t * (span - 25)
      const taper = o.rig?.body?.visible
        ? 1 - 0.31 * smooth((t - 0.42) / 0.58)
        : 1
      y *= taper
      z *= taper
    }
    let X = 0,
      Y = 0,
      Z = 0
    for (let l = q; l < q + 4 && weight[l]; l++) {
      const m = matrices[id[l]],
        w = weight[l] / 255
      X += w * (x * m[0] + y * m[4] + z * m[8] + m[12])
      Y += w * (x * m[1] + y * m[5] + z * m[9] + m[13])
      Z += w * (x * m[2] + y * m[6] + z * m[10] + m[14])
    }
    const other = id[q + 1]
    if (
      weight[q + 1] &&
      ((bone === 3 && other === 2) || (bone === 2 && other === 3))
    ) {
      const t =
        (bone === 3 ? weight[q] : weight[q + 1]) / (weight[q] + weight[q + 1])
      around.slerpQuaternions(spin[0], spin[1], t)
      local
        .set(x - saddle.x, y - saddle.y, saddle.z - z)
        .applyQuaternion(around)
        .add(hinges[1].pivot)
      const alpha = 0.36 * smooth((weight[q] + weight[q + 1] - 150) / 105)
      X += (local.x - X) * alpha
      Y += (local.y - Y) * alpha
      Z += (local.z - Z) * alpha
    } else if (
      weight[q + 1] &&
      Math.abs(bone - other) === 1 &&
      (Math.max(bone, other) - 2) % 3 &&
      Math.min(bone, other) >= 2
    ) {
      const { pivot, axis, angle } = hinges[Math.max(bone, other) - 2]
      const dist =
        (X - pivot.x) * axis.x + (Y - pivot.y) * axis.y + (Z - pivot.z) * axis.z
      if (dist > 0) {
        const mix = weight[q + 1] / 255
        const gain = 1 / Math.sqrt(1 - angle * mix * (1 - mix)) - 1
        // Spread the extensor profile over the bend. At full flexion
        // a sharp spike at the joint makes a rectangular silhouette.
        const crown = 4 * mix * (1 - mix)
        const roll = Math.max(bone, other) > 4 ? 1.42 - 0.42 * crown : 0.97
        const add = Math.min(3.6, gain * dist * roll)
        X += add * axis.x
        Y += add * axis.y
        Z += add * axis.z
      }
    }
    // Keep a continuous outline from the base of the thumb onto its
    // proximal segment. At full opposition the web moves with the palm,
    // while the outer side follows the moving thumb. Taper only the
    // radial surface of the mound, leaving the inner web free.
    if (y < -20 && x < -12 && x > -78 && !nail[k]) {
      const h = hinges[0]
      let dx = X - h.pivot.x,
        dy = Y - h.pivot.y,
        dz = Z - h.pivot.z
      const u = (dx * h.line.x + dy * h.line.y + dz * h.line.z) * h.inv
      if (u > 0 && u < 1.49) {
        const next = hinges[1].line
        // Ease the support axis through the thumb knuckle. A sharp
        // change of direction here puckers the web in opposition.
        const reach = (u - 1 + Math.hypot(u - 1, 0.24)) * 0.5
        const a = u - reach,
          b = reach * 1.46
        dx -= a * h.line.x + b * next.x
        dy -= a * h.line.y + b * next.y
        dz -= a * h.line.z + b * next.z
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz)
        const radius = 11.1 + 7.4 * (1 - smooth((u + 0.02) / 1.06))
        const radial =
          smooth((-y - 20) / 17) *
          smooth(u / 0.46) *
          smooth((1.49 - u) / 0.51) *
          smooth((-12 - x) / 23) *
          smooth((x + 78) / 17)
        const bulge = r - radius
        const shrink =
          (radial * 0.77 * 0.5 * (bulge + Math.hypot(bulge, 2.1))) /
          Math.max(1, r)
        X -= dx * shrink
        Y -= dy * shrink
        Z -= dz * shrink
      }
    }
    let contact = 0
    const explicit = o.rig?.pick?.fingers?.[bone === 4 ? 'thumb' : 'index']
    if (
      !nail[k] &&
      normal &&
      center &&
      grip &&
      (bone === 4 || bone === 7 || bone === 6) &&
      !explicit?.target &&
      !explicit?.joints &&
      !explicit?.offset
    ) {
      const s = bone === 4 ? -1 : 1
      const h =
        s *
        ((X - center.x) * normal.x +
          (Y - center.y) * normal.y +
          (Z - center.z) * normal.z)
      if (h < 5 && h > -10) {
        const dist = Math.hypot(X - grip.x, Y - grip.y, Z - grip.z)
        contact = pressure * smooth((18 - dist) / 6) * smooth((5 - h) / 4.5)
        const d = s * contact * (0.48 - h + Math.hypot(0.48 - h, 0.43)) * 0.5
        X += d * normal.x
        Y += d * normal.y
        Z += d * normal.z
      }
    }
    if (!nail[k] && contacts.length)
      for (const { bone: b, row, amount } of contacts) {
        if (b !== bone) continue
        const dx = X - row.pick[0],
          dz = Z - row.pick[2],
          dy = Y - row.pick[1] - row.radius
        if (Math.abs(dx) > 4 || Math.abs(dz) > 6 || dy > 3) continue
        const load =
          amount *
          smooth(1 - Math.abs(dz) / 6) *
          smooth(1 - Math.abs(dx) / 4) *
          smooth(1 - dy / 3)
        X += 0.045 * dx * load
        Y += load * Math.max(0, Math.min(0.65, -dy - 0.075))
      }
    if (
      tapping &&
      bone === 7 &&
      Z > 0 &&
      Z < boardEnd &&
      Math.abs(X) < o.spec.width[1] / 2 &&
      !nail[k]
    )
      Y = Math.max(Y, 0.08)
    if (!probe) {
      // Approximate ambient occlusion by the solid angle of adjacent
      // phalanges. Use the closest segment of each finger only once.
      const digit = Math.floor((bone - 2) / 3)
      let visibility = 1 - contact * 0.43
      if (x > -100) {
        for (let d = 0; d < 5; d++) {
          if (digit === d || (digit < 0 && d === 0 && y < -20 && x < -9))
            continue
          let shade = 0
          for (let j = 3 * d; j < 3 * d + 3; j++) {
            const { pivot, line, inv, radius } = hinges[j]
            let dx = X - pivot.x,
              dy = Y - pivot.y,
              dz = Z - pivot.z
            const f = Math.max(
              0,
              Math.min(1, (dx * line.x + dy * line.y + dz * line.z) * inv),
            )
            dx -= f * line.x
            dy -= f * line.y
            dz -= f * line.z
            const len2 = dx * dx + dy * dy + dz * dz
            if (len2 > 1050) continue
            const gap = Math.max(0, Math.sqrt(len2) - radius)
            const falloff =
              (j % 3 === 0 ? smooth((f - 0.21) / 0.67) : 1) *
              smooth((1050 - len2) / 450)
            shade = Math.max(
              shade,
              (falloff * 0.62) / (1 + gap * 0.17 + gap * gap * 0.022),
            )
          }
          visibility *= 1 - shade * smooth((x + 100) / 23)
        }
      }
      const warm = flush[k]
      const blood = 1 - visibility
      const value = visibility * (1 + 0.12 * blood)
      if (nail[k]) {
        color[r] = 0.643 * value
        color[r + 1] = 0.317 * visibility
        color[r + 2] = 0.246 * visibility
      } else {
        const palm = 1 - smooth((z + 11) / 17)
        color[r] = (0.555 + 0.023 * warm + 0.048 * palm) * value
        color[r + 1] = (0.277 - 0.046 * warm + 0.023 * palm) * visibility
        color[r + 2] = (0.184 - 0.021 * warm + 0.031 * palm) * visibility
      }
    }
    dst[r] = X
    dst[r + 1] = Y
    dst[r + 2] = -Z
  }
  separatePads(
    dst as Float32Array,
    mesh.geometry.attributes.digitId.array as Uint8Array,
    p,
    pose.report.fingers,
    -1,
    nail,
  )
  const { stencil, influence, web, webFade } = anatomy()
  const tmp: Float32Array = (mesh.userData.smooth ??= new Float32Array(
    dst.length,
  ))
  // Work only across the thumb web after relaxing the main mesh.
  // Skin folds as the thumb opposes, without a hard ridge at the
  // boundary between saddle and palm weights.
  const wholeHandPasses = 3
  const webPasses = 28
  for (let pass = 0; pass < wholeHandPasses + webPasses; pass++) {
    const region = pass < wholeHandPasses ? stencil : web
    if (pass <= wholeHandPasses) tmp.set(dst)
    else
      for (let a = 0; a < region.length;) {
        const k = region[a++]
        tmp[k] = dst[k]
        tmp[k + 1] = dst[k + 1]
        tmp[k + 2] = dst[k + 2]
        const count = region[a++]
        a += count
      }
    for (let a = 0, j = 0; a < region.length; j++) {
      const k = region[a++],
        count = region[a++]
      let x = 0,
        y = 0,
        z = 0
      for (let e = 0; e < count; e++) {
        const at = region[a++]
        x += tmp[at]
        y += tmp[at + 1]
        z += tmp[at + 2]
      }
      const w = pass < wholeHandPasses ? influence[j] : webFade[j]
      dst[k] += w * (x / count - tmp[k])
      dst[k + 1] += w * (y / count - tmp[k + 1])
      dst[k + 2] += w * (z / count - tmp[k + 2])
    }
  }
  if (probe) return
  attr.needsUpdate = true
  colors.needsUpdate = true
}
