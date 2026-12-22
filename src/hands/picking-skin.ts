import * as T from 'three/webgpu'
import {
  digits,
  smooth,
  loadTime,
  type Playing,
  type HandReport,
  type StringPose,
} from '../performance.ts'
import { anatomy } from './picking-bind.ts'
import { computeFor } from './compute.ts'
import { separatePads } from './pad-spacing.ts'

const wholeHandPasses = 3
const webPasses = 28
// Contact probes only sample distal triangles. Trace their fixed dependencies
// backwards through the smoothing passes once for each set of fingers.
function contactPlan(mask: number) {
  const { id, index, n, web, webFade, stencil, influence } = anatomy()
  const needed = new Uint8Array(n)
  for (let i = 0; i < index.length; i += 3) {
    const bone = id[4 * index[i]]
    if (bone < 4 || (bone - 4) % 3 || !(mask & (1 << ((bone - 4) / 3))))
      continue
    needed[index[i]] = needed[index[i + 1]] = needed[index[i + 2]] = 1
  }
  function regionFor(
    region: Uint32Array,
    weights: Float32Array,
    count: number,
  ) {
    // Store a superset of the rows for all passes. The boundary values in
    // the last ring can only affect a target after one more pass than we run.
    const active = new Uint8Array(n)
    for (let i = 0; i < count; i++) {
      active.set(needed)
      let changed = false
      for (let a = 0; a < region.length; ) {
        const k = region[a++] / 3,
          degree = region[a++],
          end = a + degree
        if (active[k])
          while (a < end) {
            const neighbor = region[a++] / 3
            if (!needed[neighbor]) {
              needed[neighbor] = 1
              changed = true
            }
          }
        a = end
      }
      // The distal pads often have no path into the thumb web.
      if (!changed) break
    }
    const rows = [],
      factors = []
    for (let a = 0, i = 0; a < region.length; i++) {
      const k = region[a] / 3,
        end = a + 2 + region[a + 1]
      if (active[k]) {
        for (; a < end; a++) rows.push(region[a])
        factors.push(weights[i])
      }
      a = end
    }
    return [new Uint32Array(rows), new Float32Array(factors)] as const
  }
  const [thumb, fade] = regionFor(web, webFade, webPasses)
  const [all, mix] = regionFor(stencil, influence, wholeHandPasses)
  const vertices = []
  for (let i = 0; i < n; i++) if (needed[i]) vertices.push(i)
  return {
    stencil: all,
    influence: mix,
    web: thumb,
    webFade: fade,
    vertices: new Uint16Array(vertices),
  }
}
const plans = new Map<number, ReturnType<typeof contactPlan>>()
function contactMesh(mask: number) {
  let data = plans.get(mask)
  if (!data) plans.set(mask, (data = contactPlan(mask)))
  return data
}

type Frame = {
  report: HandReport
  bones: T.Matrix4[]
  squeeze?: { point: T.Vector3; normal: T.Vector3; amount: number }
}
export function deformPicking(
  mesh: T.Mesh,
  pose: Frame,
  o: Playing,
  rows: StringPose[],
  pick?: T.Mesh,
  probe = false,
  hybrid = false,
  mask = 0,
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
  // Each active pad owns one wire. Constrain the underside of the skin
  // against adjacent vibrating strings in the same frame. Do not force a
  // contact on the target or alter a manually posed finger.
  const targetWire = new Int8Array(17)
  for (const h of [...(o.strokes ?? []), ...(o.damping ?? [])]) {
    const finger = h.player ?? o.rig?.plectrum?.player
    if (
      !finger ||
      finger === 'pick' ||
      h.type === 'hammer' ||
      h.type === 'pull' ||
      Math.abs(h.age) > 55
    )
      continue
    const b = 4 + 3 * digits.indexOf(finger)
    const cfg = o.rig?.pick?.fingers?.[finger]
    if (cfg?.target || cfg?.joints || cfg?.offset) continue
    if (!targetWire[b] || Math.abs(h.age) < 8)
      targetWire[b - 1] = targetWire[b] = h.string
  }
  const compute = probe ? undefined : computeFor(mesh)
  const plan = probe && mask ? contactMesh(mask) : undefined
  const ids = plan?.vertices
  const count = ids?.length ?? n
  for (let i = 0; i < count; i++) {
    const k = ids ? ids[i] : i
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
        contact = pressure * smooth((24 - dist) / 6) * smooth((5 - h) / 4)
        const d = s * contact * (0.537 - h + Math.hypot(0.537 - h, 0.06)) * 0.5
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
    // The study pickups stand proud of the pickguard. Let the soft
    // underside meet the cover without disappearing into it.
    if (
      o.spec.id === 'electric' &&
      Z > 468 &&
      Z < 620 &&
      Y < 0.65 &&
      Math.abs(X) < 49
    ) {
      const d = Math.min(
        Math.abs(Z - 491.7),
        Math.abs(Z - 543.7),
        Math.abs(Z - 595.7),
      )
      Y += (0.65 - Y) * smooth((17 - d) / 6) * smooth((49 - Math.abs(X)) / 5)
    }
    if (targetWire[bone] && Y < 12 && Z > boardEnd) {
      for (let s = 0; s < rows.length; s++) {
        const row = rows[s]
        if (Math.abs(row.pickRest[0] - X) > 10) continue
        const pts = row.points
        if (Z >= row.saddle[2]) continue
        let a = 0,
          b = pts.length - 1
        while (a + 1 < b) {
          const mid = (a + b) >> 1
          if (pts[mid][2] < Z) a = mid
          else b = mid
        }
        const u = (Z - pts[a][2]) / (pts[b][2] - pts[a][2] || 1)
        const dx = X - (pts[a][0] + (pts[b][0] - pts[a][0]) * u)
        if (Math.abs(dx) > 5) continue
        const y = pts[a][1] + (pts[b][1] - pts[a][1]) * u
        const contact = row.string === targetWire[bone]
        const intrusion = y + row.radius + (contact ? -0.115 : 0.56) - Y
        if (intrusion > 0) Y += smooth((5 - Math.abs(dx)) / 3.3) * intrusion
      }
    }
    if (
      tapping &&
      bone === 7 &&
      Z > 0 &&
      Z < boardEnd &&
      Math.abs(X) < o.spec.width[1] / 2 &&
      Y < 3
    ) {
      const spec = o.spec
      const radius = spec.radius ?? (spec.id === 'electric' ? 241 : 400)
      const fret = Math.max(
        1,
        Math.min(spec.frets, Math.round(-12 * Math.log2(1 - Z / spec.scale))),
      )
      const crown = spec.frames['1:' + fret].contact
      const top =
        crown[1] -
        spec.paths[5].radius +
        (crown[0] ** 2 - X ** 2) / (2 * radius)
      const board =
        top -
        (spec.crown ?? 1.1) * smooth((Math.abs(Z - crown[2]) - 1.28) / 1.42)
      // Settle onto the stopped wire just behind the crown. The pad
      // compresses against the fingerboard and cannot sink through it.
      let floor = board + 0.13
      for (const row of rows) {
        if (!row.fret || Math.abs(row.pad[2] - Z) > 7) continue
        const d = Math.abs(X - row.pad[0])
        if (d < 3)
          floor = Math.max(
            floor,
            row.pad[1] + row.radius - 0.095 - 0.28 * Math.max(0, d - 1.1) ** 2,
          )
      }
      Y = Math.max(Y, floor)
    }
    if (compute?.run) {
      const a = compute.source,
        i = 8 * k
      a[i] = X
      a[i + 1] = Y
      a[i + 2] = Z
      a[i + 3] = contact
      a[i + 4] = x
      a[i + 5] = y
      a[i + 6] = z
      a[i + 7] = Math.floor((bone - 2) / 3)
    } else if (!probe) {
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
    ids,
  )
  if (compute?.run) {
    compute.run(dst as Float32Array, hinges)
    return
  }
  const { stencil, influence, web, webFade } = plan ?? anatomy()
  const tmp: Float32Array = (mesh.userData.smooth ??= new Float32Array(
    dst.length,
  ))
  // Both buffers keep the same boundary between passes.
  smoothRegion(dst as Float32Array, tmp, stencil, influence, wholeHandPasses)
  smoothRegion(dst as Float32Array, tmp, web, webFade, webPasses)
  if (probe) return
  attr.needsUpdate = true
  colors.needsUpdate = true
}

function smoothRegion(
  data: Float32Array,
  scratch: Float32Array,
  region: Uint32Array,
  weights: Float32Array,
  iterations: number,
) {
  if (!region.length) return
  scratch.set(data)
  let src = iterations % 2 ? scratch : data
  let out = iterations % 2 ? data : scratch
  for (let pass = 0; pass < iterations; pass++) {
    for (let a = 0, j = 0; a < region.length; j++) {
      const k = region[a++],
        count = region[a++]
      let x = 0,
        y = 0,
        z = 0
      if (count === 6) {
        const b = region[a++],
          c = region[a++],
          d = region[a++],
          e = region[a++],
          f = region[a++],
          g = region[a++]
        x = src[b] + src[c] + src[d] + src[e] + src[f] + src[g]
        y =
          src[b + 1] +
          src[c + 1] +
          src[d + 1] +
          src[e + 1] +
          src[f + 1] +
          src[g + 1]
        z =
          src[b + 2] +
          src[c + 2] +
          src[d + 2] +
          src[e + 2] +
          src[f + 2] +
          src[g + 2]
      } else {
        const end = count + a
        for (; a < end; ) {
          const at = region[a++]
          x += src[at]
          y += src[at + 1]
          z += src[at + 2]
        }
      }
      const w = weights[j]
      out[k] = src[k] + w * (x / count - src[k])
      out[k + 1] = src[k + 1] + w * (y / count - src[k + 1])
      out[k + 2] = src[k + 2] + w * (z / count - src[k + 2])
    }
    const swap = src
    src = out
    out = swap
  }
}
