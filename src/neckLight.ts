import { nodeSource, woodMaterial } from './timber'
import * as T from 'three/webgpu'
import {
  float,
  vec3,
  vec4,
  uniform,
  texture,
  positionLocal,
  positionWorld,
  normalWorld,
  cameraPosition,
  output,
  smoothstep,
  mix,
  abs,
  exp,
  log2,
  fract,
  cos,
  sin,
  max,
  clamp,
  normalize,
  dot,
  fwidth,
} from 'three/tsl'
import type { Spec } from './music'

// Fine brushing on metal and flecks in inlays. One filtered, mipmapped
// tile replaces pixel-scale hash noise that used to crawl during motion.
function brushing() {
  const data = new Uint8Array(256 * 256)
  let seed = 413
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    data[i] = seed >>> 24
  }
  const tile = new T.DataTexture(data, 256, 256, T.RedFormat)
  tile.wrapS = tile.wrapT = T.RepeatWrapping
  tile.generateMipmaps = true
  tile.minFilter = T.LinearMipmapLinearFilter
  tile.magFilter = T.LinearFilter
  tile.needsUpdate = true
  return tile
}

// Studio strip lights are analytically integrated on the small curved metal surfaces.
// Keep soft contact loss in world units. Vary it with the actual endpoints and contact.
export function neckLight(spec: Spec, root: T.Group) {
  const satin = brushing()
  const strings = spec.paths.map((p) => ({
    start: vec3(...p.nut),
    contact: uniform(new T.Vector3(...p.nut)),
    saddle: uniform(new T.Vector3(...p.saddle)),
    radius: uniform(p.radius),
  }))
  const pads = Array.from({ length: 10 }, () =>
    uniform(new T.Vector3(0, 1000, 0)),
  )
  const pickingTips = Array.from({ length: 5 }, () =>
    uniform(new T.Vector3(0, 1000, 0)),
  )
  const inverseRoot = uniform(new T.Matrix4()).onRenderUpdate(() =>
    root.matrixWorld.clone().invert(),
  )
  const P = inverseRoot.mul(vec4(positionWorld, 1)).xyz
  let padLight: T.Node<'float'> = float(1)
  for (const tip of pads) {
    const delta = P.sub(tip)
    const soft = exp(
      delta.xz.dot(delta.xz).div(-169).sub(abs(delta.y).mul(0.08)),
    )
    const core = exp(delta.xz.dot(delta.xz).div(-31).sub(abs(delta.y).mul(0.3)))
    padLight = padLight.mul(float(1).sub(soft.mul(0.56)).sub(core.mul(0.37)))
  }
  // Occlude the reflected strip light only near a real picking pad.
  // Evaluate in instrument millimetres even when the host moves the root.
  let pickLight: T.Node<'float'> = float(1)
  for (const tip of pickingTips) {
    const delta = P.sub(tip)
    const near = exp(delta.dot(delta).div(-77))
    pickLight = pickLight.mul(float(1).sub(near.mul(0.74)))
  }
  const eye = normalize(cameraPosition.sub(positionWorld))
  const normal = normalWorld
  const incident = normal.mul(dot(normal, eye).mul(2)).sub(eye)
  const grain = texture(satin, P.xz.div(27.8)).r.sub(0.5)
  const lamp = uniform(new T.Vector3(-0.56, 1, -0.334).normalize())
  const panel = dot(incident, lamp)
  const cut = spec.id === 'acoustic'
  const direction = uniform(0.56)
  const shadowStrength = smoothstep(0.03, 0.3, lamp.y).mul(0.5)
  function cableShadows(fret: boolean) {
    let occlusion: T.Node<'float'> = float(1)
    for (const { start, contact, saddle, radius } of strings) {
      const a = mix(start, contact, clamp(P.z.div(max(0.001, contact.z)), 0, 1))
      const line = mix(
        a,
        saddle,
        clamp(P.z.sub(contact.z).div(saddle.z.sub(contact.z)), 0, 1),
      )
      const height = max(0.03, line.y.sub(P.y))
      const dx = line.x.sub(P.x)
      const blur = height.mul(fret ? 0.16 : 0.23).add(0.08)
      const penumbra = exp(
        dx.add(height.mul(direction)).div(blur.add(radius)).pow2().negate(),
      )
      const ao = exp(dx.div(height.mul(0.44).add(radius)).pow2().negate())
      const amount = radius.div(radius.add(blur))
      occlusion = occlusion.mul(
        float(1).sub(
          amount.mul(penumbra.mul(shadowStrength).add(ao.mul(0.36))),
        ),
      )
    }
    return occlusion
  }
  const boardShadows = cableShadows(false),
    fretShadows = cableShadows(true)
  const num = log2(float(spec.scale).div(float(spec.scale).sub(P.z))).mul(12)
  const dist = abs(fract(num.add(0.5)).sub(0.5))
    .mul(float(spec.scale).sub(P.z))
    .mul(0.057762)
  const slot = exp(max(0, dist.sub(1.08)).mul(-2.5))
  const occlusion = float(1).sub(slot.mul(0.56))
  return {
    pads(points: number[][], picking: number[][] = []) {
      pickingTips.forEach((p, i) =>
        p.value.fromArray(picking[i] ?? [0, 1000, 0]),
      )
      pads.forEach((p, i) => p.value.fromArray(points[i] ?? [0, 1000, 0]))
    },
    dispose() {
      satin.dispose()
    },
    direction(offset: T.Vector3) {
      direction.value = -offset.x / Math.max(1, offset.y)
      lamp.value.copy(offset).normalize()
    },
    pose(i: number, contact: T.Vector3, bridge: T.Vector3, show: boolean) {
      strings[i].contact.value.copy(contact)
      strings[i].saddle.value.copy(bridge)
      strings[i].radius.value = show ? spec.paths[i].radius : 0
    },
    finish(id: string, base: T.MeshStandardMaterial) {
      if (base.userData.stock) {
        const mat = woodMaterial(base)
        if (id === 'board') {
          // Only the ambient occlusion and slot contact remain here. The
          // lacquer follows the geometric normal and the fibers sit below it.
          const side = smoothstep(0.25, 0.74, abs(normal.x))
          const tang = exp(max(0, dist.sub(0.16)).mul(-10)).mul(
            smoothstep(-4.3, -2.1, P.y),
          )
          const binding = cut ? float(0.25) : float(1).sub(tang.mul(0.43))
          const bed = mix(occlusion, binding, side)
          mat.outputNode = vec4(
            output.rgb.mul(boardShadows).mul(bed).mul(padLight),
            output.a,
          )
        }
        return mat as unknown as T.MeshStandardMaterial
      }
      const fret = id.startsWith('fret.'),
        string = id.startsWith('string.')
      if (!fret && !string && !id.startsWith('inlay.') && id !== 'nut')
        return base.clone()
      const mat = (base as T.MeshPhysicalMaterial).isMeshPhysicalMaterial
        ? new T.MeshPhysicalNodeMaterial()
        : new T.MeshStandardNodeMaterial()
      mat.copy(nodeSource(base))
      let light = output.rgb
      if (fret) {
        const skew = sin(P.x.mul(0.7).add(P.z.mul(1.1)))
          .mul(0.045)
          .add(grain.mul(0.092))
        const z = incident.z.add(skew).sub(lamp.z.add(0.33).mul(0.3))
        const face = smoothstep(0.73, 0.97, eye.y)
        const strip = smoothstep(-0.66, -0.44, z)
          .mul(float(1).sub(smoothstep(0.44, 0.6, z)))
          .mul(smoothstep(0.83, 0.98, eye.y))
        const narrow = exp(z.add(0.3).mul(36).pow2().negate()).mul(0.72)
        const ceiling = smoothstep(0.47, 0.81, incident.y)
        const kicker = exp(z.sub(0.68).mul(18).pow2().negate())
        const scratch = grain.mul(0.282).add(0.96)
        const specular = vec3(1, 0.91, 0.74).mul(
          strip.mul(ceiling).mul(0.94).add(kicker.mul(0.17)).add(narrow),
        )
        // Wear follows the paths of the six strings over each polished crown.
        let wear: T.Node<'float'> = float(0)
        for (const { start, saddle } of strings) {
          const x = mix(start.x, saddle.x, P.z.div(saddle.z))
          wear = wear.add(exp(P.x.sub(x).mul(1.38).pow2().negate()))
        }
        const rim = exp(
          abs(P.x)
            .sub(
              float(spec.width[0] / 2 - 0.85).add(
                P.z.mul((spec.width[1] - spec.width[0]) / spec.scale),
              ),
            )
            .mul(2)
            .pow2()
            .negate(),
        )
        light = light
          .mul(vec3(0.6, 0.57, 0.535))
          .mul(face.mul(0.47).add(0.51))
          .add(specular.mul(scratch).mul(0.7))
          .mul(float(1).sub(wear.mul(0.18)))
          .mul(fretShadows)
          .add(rim.mul(cut ? 0.28 : 0.24).mul(smoothstep(0.0, 0.6, normal.y)))
      } else if (string) {
        const i = 6 - Number(id.split('.')[1])
        const r = spec.paths[i].radius
        const wound = i < (cut ? 4 : 3)
        const side = incident.x.sub(lamp.x.add(0.48).mul(0.33))
        const glint = exp(
          side
            .mul(wound ? 2.65 : 1.64)
            .pow2()
            .negate(),
        ).mul(smoothstep(0.15, 0.75, incident.y))
        const tone =
          cut && wound ? vec3(1, 0.699, 0.389) : vec3(0.99, 0.955, 0.885)
        const reflect = glint
          .mul(wound ? 1.08 : 0.79)
          .add(wound ? 0.008 : 0.045)
          .add(smoothstep(0.75, 0.98, panel).mul(0.67))
        let value = light
          .mul(smoothstep(-0.3, 0.6, incident.y).mul(0.55).add(0.13))
          .add(tone.mul(reflect))
          .mul(smoothstep(0.5, 1, eye.y).mul(0.58).add(0.61))
        if (wound) {
          const longitudinal = P.z.mul((2 * Math.PI) / (r * 0.31 + 0.097))
          const phase = longitudinal.add(normal.x.mul(1.4))
          const lod = float(1).sub(smoothstep(1.8, 6.0, fwidth(longitudinal)))
          value = value.mul(
            float(1).add(
              lod.mul(
                cos(phase)
                  .mul(0.49)
                  .sub(cos(phase.mul(2)).mul(0.19)),
              ),
            ),
          )
        }
        const wrapRim = exp(side.add(0.72).mul(5.4).pow2().negate()).mul(
          smoothstep(0.0, 0.49, incident.y),
        )
        // Roll the wire highlights off before downsampling very thin strings.
        value = value.add(wrapRim.mul(0.21)).mul(grain.mul(0.24).add(1))
        light = value.div(value.mul(wound ? 0.14 : 0.37).add(1)).mul(pickLight)
      } else if (id.startsWith('inlay.') && !id.includes('side')) {
        const radius = positionLocal.xz.length().mul(1000)
        if (cut) {
          // A marbled pearl insert catches different colors from adjacent facets.
          const feather = texture(satin, P.xz.div(255)).r
          const sheen = sin(feather.mul(6.0).add(panel.mul(4)).add(P.z.mul(2)))
          light = light.mul(
            vec3(1, 0.979, 0.946)
              .add(vec3(0.049, 0.129, 0.167).mul(sheen))
              .add(feather.sub(0.5).mul(0.47)),
          )
        } else {
          light = light.mul(0.78)
        }
        const edge = smoothstep(cut ? 1.65 : 2.9, cut ? 2.04 : 3.18, radius)
        light = light
          .mul(boardShadows)
          .mul(grain.mul(0.26).add(1.08))
          .mul(float(1).sub(edge.mul(0.76)))
      } else {
        light = light.mul(boardShadows).mul(grain.mul(0.38).add(1.04))
      }
      mat.outputNode = vec4(light.mul(padLight), output.a)
      return mat as unknown as T.MeshStandardMaterial
    },
  }
}
