import * as T from 'three/webgpu'
import { smooth, type Playing } from '../performance.ts'
import {
  attribute,
  exp,
  sin,
  smoothstep,
  abs,
  vec2,
  vec3,
  float,
  output,
  vec4,
  texture,
  uniform,
  dot,
  normalWorld,
  cameraPosition,
  positionWorld,
  normalView,
  positionLocal,
  positionView,
  normalize,
  clamp as limit,
} from 'three/tsl'
import { vv, unit, across } from './math.ts'
import { bind, frettingData } from './bind.ts'
import { anatomy } from './picking-bind.ts'
import { computeFor } from './compute.ts'

export function skin(right = false) {
  const { n, p, id, index } = right ? anatomy() : frettingData()
  const color = right ? undefined : frettingData().color
  const g = new T.BufferGeometry()
  const c = new Float32Array(3 * n),
    uv = new Float32Array(2 * n)
  const swatch = new T.Color()
  for (let i = 0; i < n; i++) {
    if (color)
      swatch
        .setRGB(
          color[i * 4] / 255,
          color[i * 4 + 1] / 255,
          color[i * 4 + 2] / 255,
          T.SRGBColorSpace,
        )
        .toArray(c, 3 * i)
    uv[2 * i] = (p[3 * i] + p[3 * i + 2] * 0.54) / 18
    uv[2 * i + 1] = (p[3 * i + 1] - 0.73 * p[3 * i + 2]) / 18
  }
  g.setAttribute(
    'position',
    new T.BufferAttribute(p.slice(), 3).setUsage(T.DynamicDrawUsage),
  )
  g.setAttribute('color', new T.BufferAttribute(c, 3))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setIndex(new T.BufferAttribute(index, 1))
  const noise = new Uint8Array(256 * 256)
  let seed = 17
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    noise[i] = 128 + ((seed >>> 24) - 128) * 0.76
  }
  const pores = new T.DataTexture(noise, 256, 256, T.RedFormat)
  pores.wrapS = pores.wrapT = T.RepeatWrapping
  pores.magFilter = T.LinearFilter
  pores.minFilter = T.LinearMipmapLinearFilter
  pores.generateMipmaps = true
  pores.needsUpdate = true
  // Distances in the undeformed mesh keep fine folds locked to each joint.
  const detail = new Float32Array(n * 4)
  const { rest } = bind(right)

  // Expose anatomical ownership for surface picking and diagnostics.
  // Zero denotes the palm or arm. One through five run thumb to pinky.
  const digitId = new Uint8Array(n)
  for (let i = 0; i < n; i++)
    digitId[i] = Math.max(0, 1 + Math.floor((id[i * 4] - 2) / 3))
  g.setAttribute('digitId', new T.BufferAttribute(digitId, 1))
  const tipSpace = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const bone = id[i * 4]
    const digit = Math.floor((bone - 2) / 3)
    const point = new T.Vector3().fromArray(p, 3 * i)
    detail[4 * i] = detail[4 * i + 2] = right ? -30 : 30
    tipSpace[3 * i] = -2
    if (digit >= 0) {
      const r = rest[digit]
      const tangent = unit(r[3].clone().sub(r[0]))
      const lateralAxis = right && !digit ? vv(0, -1, 0.26) : across.clone()
      const gaps = [1, 2].map((j) => point.clone().sub(r[j]).dot(tangent))
      detail[4 * i] = gaps[0]
      detail[4 * i + 2] = gaps[1]
      detail[4 * i + 3] = 1
      // Limit the fold to dorsal and volar skin. A circumferential
      // crease around an extended thumb reads as a separate segment.
      if (right && !digit) {
        const back = unit(
          tangent.clone().cross(lateralAxis.clone().cross(tangent)),
        )
        const radial = point.clone().sub(r[2]).dot(back)
        detail[4 * i + 3] = 0.24 + 0.52 * smooth((Math.abs(radial) - 2) / 6)
      }
      if (bone === digit * 3 + 4) {
        const r = rest[digit]
        const axis = r[3].clone().sub(r[2]),
          length = axis.length()
        axis.normalize()
        const side = unit(lateralAxis.clone().cross(axis)),
          dorsal = axis.clone().cross(side)
        const local = point.clone().sub(r[2])
        tipSpace[3 * i] = local.dot(axis) / length
        tipSpace[3 * i + 1] =
          (local.dot(side) + [0, 0.12, 1.2, 0.35, 0.18][digit]) /
          [5.6, 5.12, 5.25, 4.93, 4.1][digit]
        tipSpace[3 * i + 2] = local.dot(dorsal)
      }
      detail[4 * i + 1] = point
        .clone()
        .sub(r[1])
        .dot(unit(lateralAxis.clone().cross(tangent)))
    }
  }
  const details = new Float32Array(n * 4)
  const nailPlate = right ? anatomy().nail : undefined
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) details[i * 4 + j] = tipSpace[3 * i + j]
    details[4 * i + 3] = nailPlate?.[i] ?? 0
  }
  g.setAttribute('tipSpace', new T.BufferAttribute(details, 4))
  g.setAttribute('anatomy', new T.BufferAttribute(detail, 4))
  const mat = new T.MeshStandardNodeMaterial({
    vertexColors: true,

    roughness: 0.52,
  })
  const info = attribute('anatomy', 'vec4')
  // Signed distance on the distal phalanx. The plate, cuticle and
  // free edge have different color, relief and roughness under a moving light.
  const tip = attribute('tipSpace', 'vec4')
  const thumb = attribute('digitId', 'float')
    .greaterThan(0.5)
    .and(attribute('digitId', 'float').lessThan(1.5))
  const plateCoord = tip.w
  const ny = right
    ? tip.y.mul(thumb.select(0.76, 0.93))
    : thumb.select(
        tip.y.sub(float(0.25).sub(tip.x.sub(0.5).mul(0.68))).mul(1.14),
        tip.y,
      )
  // Short, rounded plates leave a small lip of fingertip above the string.
  const nx = right
    ? tip.x.sub(0.635).mul(2.65)
    : tip.x
        .sub(thumb.select(0.772, 0.73))
        .add(ny.pow2().mul(0.024))
        .add(ny.mul(0.004))
        .div(thumb.select(0.23, 0.223))
  const sdf = nx
    .pow2()
    .pow2()
    .add(ny.pow2().mul(0.92).add(ny.pow2().pow2().mul(0.18)))
    .add(nx.pow2().sub(nx.pow2().pow2()).mul(0.42))
  const dorsal = smoothstep(0.56, 1.75, tip.z)
  const nail = right
    ? smoothstep(0.01, 0.05, plateCoord)
    : float(1)
        .sub(smoothstep(0.86, 1.085, sdf))
        .mul(dorsal)
  const cuticle = exp(sdf.sub(1.19).mul(3.7).pow2().negate())
    .mul(dorsal)
    .mul(float(1).sub(smoothstep(0.72, 0.98, nx)))
  const edgeWhite = right
    ? smoothstep(
        0.89,
        0.944,
        plateCoord.add(ny.pow2().mul(0.107)).add(sin(ny.mul(8)).mul(0.006)),
      )
    : smoothstep(
        thumb.select(0.918, 0.882),
        thumb.select(0.953, 0.915),
        tip.x
          .add(ny.pow2().mul(0.046).add(ny.mul(0.009)))
          .add(sin(ny.mul(7.2)).mul(0.003)),
      ).mul(nail)
  const crescent = right
    ? float(1)
        .sub(smoothstep(0.29, 0.38, plateCoord.add(ny.pow2().mul(0.25))))
        .mul(nail)
    : float(1)
        .sub(smoothstep(0.566, 0.606, tip.x.add(ny.pow2().mul(0.104))))
        .mul(nail)
  // The bind-space projections cover one another around the sides
  // of the fingers, where a single planar texture stretches into lines.
  g.setAttribute('skinCoord', new T.BufferAttribute(p, 3))
  // A tangent projection of the noise becomes a visible grid on a
  // flat patch of skin. Weight each projection by the bind normal and
  // rotate the octaves independently. No camera-dependent texture swim.
  g.computeVertexNormals()
  const restNormal = g.getAttribute('normal')
  const weights = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const x = restNormal.getX(i) ** 2,
      y = restNormal.getY(i) ** 2,
      z = restNormal.getZ(i) ** 2
    const norm = Math.hypot(x, y, z) || 1
    weights.set([z / norm, x / norm, y / norm], 3 * i)
  }
  g.setAttribute('coverage', new T.BufferAttribute(weights, 3))
  const coverage = attribute('coverage', 'vec3')
  const surface = attribute('skinCoord', 'vec3').div(18)
  const skinSample = (frequency: number) => {
    const q = surface.mul(frequency)
    const theta = frequency * 37.5 + 0.46
    const uv = (a: typeof q.xy, k: number) => {
      const c = Math.cos(theta + k),
        s = Math.sin(theta + k)
      return texture(pores, a.mul(c).add(a.yx.mul(vec2(-s, s)))).r
    }
    return dot(
      vec3(uv(q.xy, 0), uv(q.yz, 0.8), uv(q.zx, 1.6)).sub(0.5),
      coverage,
    ).mul(0.92)
  }
  const speck = skinSample(1)
  const grain = skinSample(0.185)
  const flesh = skinSample(0.032)
  // The capillaries and folds move with the bind-space surface. Break
  // up the nail margin and separate the highlights from the dry skin.
  const joint = info.x
    .lessThan(info.z.abs())
    .and(info.x.greaterThan(info.z.abs().negate()))
    .select(info.x, info.z)
  const along = joint
    .add(sin(info.y.mul(0.46)).mul(0.24))
    .add(info.y.pow2().mul(0.013))
    .add(grain.mul(0.21))
    .add(flesh.mul(0.67))
  const thumbFold = uniform(right ? 0.72 : 0.2)
  const fold = exp(joint.mul(0.183).pow2().negate()).mul(
    smoothstep(0.91, 1, info.w).add(
      smoothstep(0.24, 0.76, info.w)
        .mul(float(1).sub(smoothstep(0.8, 0.91, info.w)))
        .mul(thumbFold),
    ),
  )
  const fine = skinSample(0.47)
  const mottling = skinSample(0.076)
  const wrinkle = along.add(mottling.mul(0.5)).add(fine.mul(0.12))
  const branch = wrinkle
    .sub(2.56)
    .add(sin(info.y.mul(0.91)).mul(0.49))
    .sub(info.y.mul(0.23))
    .add(mottling.mul(0.87))
  // Short branching folds around the hinge with different spacing
  // on each digit. Cross-lines fade around the collateral surfaces.
  const phase = attribute('digitId', 'float').mul(4.1)
  const lateral = info.y
  const fanLines = wrinkle
    .add(lateral.mul(0.18))
    .add(sin(lateral.mul(0.6).add(phase)).mul(0.31))
  const skinLine = (v: T.Node<'float'>, width: number) =>
    exp(v.mul(width).pow2().negate())
  const ripple = skinLine(fanLines.add(2.4), 3.1)
    .add(skinLine(fanLines.add(3.8).add(lateral.mul(0.16)), 3.9).mul(0.52))
    .add(skinLine(fanLines.sub(3.5).sub(lateral.mul(0.29)), 3.6).mul(0.68))
    .mul(
      smoothstep(-0.18, 0.34, sin(lateral.mul(0.51).add(phase)).add(mottling)),
    )
  const crease = exp(wrinkle.mul(2.85).pow2().negate())
    .add(ripple.mul(right ? 0.83 : 0.55))
    .add(exp(branch.mul(3.9).pow2().negate()).mul(0.31))
    .add(
      exp(
        wrinkle
          .sub(1.55)
          .add(sin(info.y.mul(0.71)).mul(0.33))
          .mul(3.4)
          .pow2()
          .negate(),
      ).mul(0.55),
    )
    .add(
      exp(wrinkle.add(1.1).sub(info.y.mul(0.08)).mul(3.7).pow2().negate()).mul(
        0.45,
      ),
    )
    .mul(fold)
    .mul(float(1).sub(smoothstep(4.8, 8.2, abs(lateral)).mul(0.74)))
    .mul(float(1).sub(nail))
  const dry = float(1).sub(nail)
  const epidermis = float(1)
    .add(speck.mul(0.055))
    .add(fine.mul(0.097))
    .add(grain.mul(0.091))
    .add(mottling.mul(0.145))
    .add(flesh.mul(0.13))
  // Pick up cool venous variation beneath the warm epidermis. Both layers
  // are registered in bind space, so they stay put as the hand turns.
  const undertone = skinSample(0.009)
  // The distal pad is warmer than the nail fold. Fade the fine
  // ridges when the projected spacing falls below a pixel.
  const pad = smoothstep(0.33, 0.89, tip.x).mul(
    smoothstep(-2.6, 1.3, tip.z.negate()),
  )
  const loop = tip.x.sub(0.83).mul(24)
  const ridgePhase = loop
    .pow2()
    .add(tip.y.mul(4).add(0.7).pow2())
    .add(0.23)
    .sqrt()
    .mul(14.8)
    .add(fine.mul(0.41))
  const ridges = sin(ridgePhase)
    .mul(pad)
    .mul(float(1).sub(smoothstep(0.64, 2.9, ridgePhase.fwidth())))
  const skinTone = vec3(1.29, 1.34, 1.44)
    .add(vec3(-0.13, 0.054, 0.095).mul(undertone))
    .sub(vec3(0.032, 0.17, 0.154).mul(fold))
    .sub(
      vec3(0.22, 0.34, 0.32)
        .mul(crease)
        .mul(right ? 0.76 : 1),
    )
    .sub(vec3(0.078, 0.146, 0.127).mul(cuticle))
    .add(vec3(0.204, -0.09, -0.074).mul(flesh))
    .add(vec3(0.127, 0.028, 0.036).mul(pad))
    .add(ridges.mul(0.013))
  const striae = sin(ny.mul(94).add(nx.mul(0.47)).add(grain.mul(1.32)))
  const nailBed = exp(nx.add(0.21).mul(2).pow2().negate())
  // Break up the keratin edge. Nails remain anchored to their distal
  // bone, with a curved highlight and a soft, translucent root.
  const halfMoon = exp(
    nx.add(0.85).add(ny.pow2().mul(0.46)).mul(4).pow2().negate(),
  )
  const plate = (right ? vec3(1.15, 1.31, 1.3) : vec3(1.28, 1.47, 1.4))
    .add(vec3(0.054, 0.095, 0.073).mul(halfMoon))
    .add(vec3(0.105, 0.085, 0.072).mul(mottling))
    .add(vec3(0.056, -0.045, -0.026).mul(nailBed))
    .add(vec3(0.066, 0.163, 0.135).mul(crescent))
    .add(vec3(0.47, 0.71, 0.66).mul(edgeWhite))
    .sub(vec3(0.03, 0.09, 0.086).mul(ny.pow2()))
    .add(striae.mul(right ? 0.012 : 0.005))
  const shade = skinTone
    .mul(dry)
    .add(plate.mul(nail))
    .mul(epidermis.sub(epidermis.sub(1).mul(nail).mul(0.89)))
  // Skin relief in local millimetres, filtered by the footprint of a pixel.
  // Use the slope of the height field on the deformed mesh so creases
  // scatter light across a joint, and the nail plate catches a softer strip.
  const height = speck
    .mul(0.009)
    .add(fine.mul(0.019))
    .add(grain.mul(0.033))
    .mul(dry)
    .add(ridges.mul(0.006))
    .sub(crease.mul(right ? 0.113 : 0.137))
    .sub(cuticle.mul(right ? 0.074 : 0.042))
    .add(
      nail.mul(
        float(0.098)
          .sub(ny.pow2().mul(0.143))
          .sub(nx.pow2().mul(0.038))
          .add(striae.mul(0.00025)),
      ),
    )
  const dx = positionView.dFdx(),
    dy = positionView.dFdy()
  const rx = dy.cross(normalView),
    ry = normalView.cross(dx)
  const det = dx.dot(rx)
  const grad = rx.mul(height.dFdx()).add(ry.mul(height.dFdy()))
  mat.normalNode = normalize(
    normalView.sub(grad.mul(det.sign().div(det.abs().max(0.0005)))),
  )
  const eye = normalize(cameraPosition.sub(positionWorld))
  const edge = float(1)
    .sub(limit(dot(eye, normalWorld), 0, 1))
    .pow(3)
  const rim = vec3(0.015, 0.008, 0.005).mul(edge).mul(dry)
  const glint = exp(dot(eye, normalWorld).sub(0.82).mul(9).pow2().negate())
    .mul(exp(ny.add(0.34).add(nx.mul(0.12)).mul(6).pow2().negate()))
    .mul(nail)
  // The wire cuts light across a small region of flesh. Its axial
  // position comes from the same vibrating string as the contact solve.
  const wires = right
    ? Array.from({ length: 6 }, () => uniform(new T.Vector3()))
    : []
  let shadeAtContact: T.Node<'float'> = float(1)
  for (const wire of wires) {
    const q = positionLocal.mul(vec3(1, 1, -1)).sub(wire)
    const gap = q.xy.dot(q.xy).add(q.z.pow2().mul(0.001))
    shadeAtContact = shadeAtContact.mul(
      float(1).sub(exp(gap.div(-2.35)).mul(0.42)),
    )
  }
  const body = output.rgb
    .mul(shade)
    .add(rim)
    .add(
      vec3(0.008, 0.003, 0.002)
        .mul(dry)
        .mul(float(1).sub(limit(output.r, 0, 1))),
    )
    .add(
      vec3(0.136, 0.102, 0.08)
        .mul(glint)
        .mul(right ? 0.88 : 1),
    )
  mat.roughnessNode = float(0.54)
    .sub(nail.mul(right ? 0.143 : 0.174))
    .add(grain.mul(0.21).mul(dry))
    .add(crease.mul(0.1))
    .add(undertone.mul(0.087).mul(dry))
  mat.outputNode = vec4(body.mul(shadeAtContact), output.a)
  const mesh = new T.Mesh(g, mat)
  mesh.userData.pores = pores
  mesh.userData.thumbFold = thumbFold
  mesh.userData.wires = wires
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
export function skinNormals(mesh: ReturnType<typeof skin>) {
  // Area-weighted normals on the same topology used by contact probes.
  // Direct accumulation avoids hundreds of thousands of attribute calls.
  const index = mesh.geometry.index!.array
  const dst = mesh.geometry.attributes.position.array
  let normalAttr = mesh.geometry.getAttribute('normal')
  if (!normalAttr) {
    normalAttr = new T.BufferAttribute(
      new Float32Array(dst.length),
      3,
    ).setUsage(T.DynamicDrawUsage)
    mesh.geometry.setAttribute('normal', normalAttr)
  }
  const ns = normalAttr.array
  ns.fill(0)
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i],
      b = 3 * index[i + 1],
      c = 3 * index[i + 2]
    const ux = dst[b] - dst[a],
      uy = dst[b + 1] - dst[a + 1],
      uz = dst[b + 2] - dst[a + 2]
    const vx = dst[c] - dst[a],
      vy = dst[c + 1] - dst[a + 1],
      vz = dst[c + 2] - dst[a + 2]
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    ns[a] += x
    ns[a + 1] += y
    ns[a + 2] += z
    ns[b] += x
    ns[b + 1] += y
    ns[b + 2] += z
    ns[c] += x
    ns[c + 1] += y
    ns[c + 2] += z
  }
  for (let k = 0; k < ns.length; k += 3) {
    const inv = 1 / Math.sqrt(ns[k] ** 2 + ns[k + 1] ** 2 + ns[k + 2] ** 2 || 1)
    ns[k] *= inv
    ns[k + 1] *= inv
    ns[k + 2] *= inv
  }
  normalAttr.needsUpdate = true
  return normalAttr
}
export function finishSkin(mesh: ReturnType<typeof skin>, o: Playing) {
  if (mesh.scale.z < 0 && !computeFor(mesh)) skinNormals(mesh)
  const mat = mesh.material
  mat.color.set(o.rig?.skin ?? '#ffffff')
  mat.opacity = o.rig?.opacity ?? 1
  if (mat.transparent !== mat.opacity < 1) {
    mat.transparent = !mat.transparent
    mat.depthWrite = !mat.transparent
    mat.needsUpdate = true
  }
  mesh.castShadow = mat.opacity > 0.65
}
