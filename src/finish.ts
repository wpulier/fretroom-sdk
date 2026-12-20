import { nodeSource, woodMaterial } from './timber'
import * as T from 'three/webgpu'
import {
  vec3,
  vec2,
  texture,
  mix,
  vec4,
  positionWorld as p,
  normalWorld as n,
  cameraPosition,
  normalize,
  output,
  smoothstep,
  exp,
  abs,
  float,
  max,
  dot,
  clamp,
} from 'three/tsl'
import type { Kind } from './music'

// Two large diffusion panels and a narrow rim, seen in the lacquer and hardware.
// The additional broad contact shadows approximate the part of the ambient
// illumination blocked by the bridge, pickups, knobs and soundhole lining.
export function studioFinish(kind: Kind, visibility: T.Texture) {
  const view = normalize(cameraPosition.sub(p))
  const r = n.mul(dot(view, n).mul(2)).sub(view)
  const contact = texture(
    visibility,
    p.xz.add(vec2(208, 224)).div(vec2(416, 1104)),
  ).r
  const acoustic = kind === 'acoustic'
  const cache = new Map<string, T.Material>()
  const front = smoothstep(0.1, 0.82, n.y)
  const strip = exp(r.x.add(r.z.mul(0.23)).sub(0.49).mul(12).pow2().negate())
  const soft = exp(r.x.add(r.z.mul(0.15)).add(0.31).mul(4).pow2().negate())
  const lobe = strip.add(soft.mul(0.38)).mul(smoothstep(0.0, 0.6, r.y))
  const radial = (x: number, y: number) =>
    p.x.sub(x).pow2().add(p.z.sub(y).pow2()).sqrt()
  const box = (x: number, d: number, h: number, k: number, blur: number) => {
    const dx = max(0, abs(p.x.sub(x)).sub(h))
    const dz = max(0, abs(p.z.sub(d)).sub(k))
    return exp(
      dx
        .pow2()
        .add(dz.pow2())
        .div(-blur * blur),
    )
  }
  function coat(base: T.MeshStandardMaterial) {
    const mat = (base as T.MeshPhysicalMaterial).isMeshPhysicalMaterial
      ? new T.MeshPhysicalNodeMaterial()
      : new T.MeshStandardNodeMaterial()
    mat.copy(nodeSource(base))
    return mat
  }
  return (id: string, m: T.MeshStandardMaterial) => {
    const name = m.name
    const key =
      id === 'body' ||
      id === 'ribs' ||
      id === 'interior' ||
      id === 'back' ||
      id === 'pickguard.2'
        ? id
        : name
    if (cache.has(key)) return cache.get(key)!
    if (
      !m.userData.stock &&
      ![
        'body',
        'ribs',
        'interior',
        'back',
        'pickguard.2',
        'Bright chrome',
        'Nickel',
        'Onyx',
        'Parchment',
        'Carbon',
        'Bridge wood',
        'Bone',
        'Tortoiseshell',
        'Champagne',
      ].includes(key)
    )
      return m
    const mat = m.userData.stock ? woodMaterial(m) : coat(m)
    const falloff = clamp(
      p.x.mul(-0.0013).add(p.z.sub(584).mul(-0.00045)).add(0.97),
      0.59,
      1.27,
    )
    let light = output.rgb
    if (key === 'body' || key === 'back' || key === 'ribs') {
      const board = box(3, 417, 29, acoustic ? 38 : 61, 7)
      const bridge = box(
        3,
        acoustic ? 656 : 654,
        acoustic ? 75 : 40,
        acoustic ? 15 : 20,
        5.5,
      )
      const shade = float(1).sub(
        bridge.mul(0.18).add(board.mul(0.19)).mul(front),
      )
      const edge = exp(abs(r.x).sub(0.75).mul(6.1).pow2().negate())
      const reflect = lobe
        .mul(acoustic ? 0.044 : 0.12)
        .add(edge.mul(acoustic ? 0.055 : 0.42))
      light = light.mul(shade)
      if (!acoustic)
        light = light
          .mul(falloff)
          .mul(0.94)
          .add(vec3(1, 0.99, 0.95).mul(reflect))
      if (acoustic && key === 'body') {
        const rim = smoothstep(48, 53, radial(0, 519.7)).mul(0.37).add(0.63)
        light = light.mul(rim)
      }
    } else if (key === 'interior') {
      const bounce = exp(radial(-12, 513).div(56).pow2().negate())
      light = light.mul(bounce.mul(0.6).add(0.11))
    } else if (key === 'pickguard.2' || key === 'Onyx') {
      let ao: T.Node<'float'> = float(1)
      for (const d of [485, 546, 604])
        ao = ao.sub(box(2, d, 33, 8, 5).mul(0.58))
      for (const [x, d] of [
        [51, 612],
        [94, 636],
        [119, 664],
      ])
        ao = ao.sub(
          float(1)
            .sub(smoothstep(10, 19, radial(x, d)))
            .mul(0.56),
        )
      // A long softbox grazes the black three-ply guard.
      const gradient = exp(
        r.x.add(r.z.mul(0.6)).sub(0.27).mul(4).pow2().negate(),
      )
      light = light
        .add(vec3(0.085, 0.092, 0.107).mul(lobe.add(gradient.mul(0.49))))
        .mul(ao)
    } else if (key === 'Bright chrome' || key === 'Nickel') {
      const bevel = exp(r.z.sub(0.28).mul(4.2).pow2().negate())
      light = light
        .mul(0.79)
        .add(
          vec3(1, 0.99, 0.94).mul(
            lobe.mul(0.99).add(bevel.mul(0.33)).add(0.008),
          ),
        )
    } else if (key === 'Parchment') {
      light = light
        .mul(falloff)
        .mul(0.99)
        .add(vec3(1, 0.92, 0.8).mul(lobe.mul(0.18)))
    }
    if (key === 'Tortoiseshell') {
      light = light.add(vec3(0.092, 0.081, 0.073).mul(lobe))
    }
    const facing = smoothstep(-0.1, 0.87, n.y).mul(smoothstep(-12, -5, p.y))
    light = light.mul(mix(float(1), contact.pow(1.58), facing))
    mat.outputNode = vec4(light, output.a)
    cache.set(key, mat)
    return mat
  }
}
