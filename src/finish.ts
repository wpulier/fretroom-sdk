import { nodeSource } from './node-source.ts'
import { GlossLighting, woodMaterial } from './timber'
import * as T from 'three/webgpu'
import {
  vec3,
  vec2,
  texture,
  mix,
  vec4,
  positionWorld,
  uniform,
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
import type { handShade } from './hand-shade.ts'
import { underHand } from './soft-shadow.ts'
import { pixelSize } from './wire.ts'

const pale = /^edge\.1$/
// Two large diffusion panels and a narrow rim, seen in the lacquer and hardware.
// The additional broad contact shadows approximate the part of the ambient
// illumination blocked by the bridge, pickups, knobs and soundhole lining.
export function studioFinish(
  kind: Kind,
  visibility: T.Texture,
  root: T.Group,
  hand: ReturnType<typeof handShade>,
  calm: T.Node<'float'>,
  room: T.Node<'vec3'>,
) {
  const inverseRoot = uniform(new T.Matrix4()).onRenderUpdate(() =>
    root.matrixWorld.clone().invert(),
  )
  const p = inverseRoot.mul(vec4(positionWorld, 1)).xyz
  const view = normalize(cameraPosition.sub(positionWorld))
  const r = n.mul(dot(view, n).mul(2)).sub(view)
  const baked = texture(
    visibility,
    p.xz.add(vec2(208, 224)).div(vec2(416, 1104)),
  ).r
  // Behind the nut the map holds each string as a comb of thin bands. Under the
  // player's lamp the strings throw their own shadows there.
  const contact = mix(
    baked,
    float(1),
    smoothstep(2, -4, p.z).mul(float(1).sub(calm)),
  )
  const openSky = hand.open(
    p,
    inverseRoot.mul(vec4(n, 0)).xyz,
    smoothstep(-38, -14, p.y),
  )
  const lamp = hand.lamp(p)
  const mirror = hand.mirror(p, inverseRoot.mul(vec4(r, 0)).xyz)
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
    const film = 'clearcoat' in base && Number(base.clearcoat) > 0
    mat.setupLightingModel = () => new GlossLighting(mirror, film, room)
    return mat
  }
  const material = (id: string, m: T.MeshStandardMaterial) => {
    const name = m.name
    const key =
      id === 'body' ||
      id === 'ribs' ||
      id === 'interior' ||
      id === 'back' ||
      id === 'pickguard.2' ||
      pale.test(id)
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
        'edge.1',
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
    const mat = m.userData.stock ? woodMaterial(m, mirror, calm, room) : coat(m)
    underHand(mat, 22, lamp)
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
    // The pale line in the edge of the body is half a millimetre wide. As thin as
    // a pixel it breaks into steps against the black beside it, so it dims.
    if (pale.test(key))
      light = light.mul(
        mix(
          float(0.4),
          float(1),
          smoothstep(1, 3.6, float(0.57).div(pixelSize)),
        ),
      )
    if (key === 'Tortoiseshell') {
      light = light.add(vec3(0.092, 0.081, 0.073).mul(lobe))
    }
    const facing = smoothstep(-0.1, 0.87, n.y).mul(smoothstep(-12, -5, p.y))
    light = light.mul(mix(float(1), contact.pow(1.58), facing))
    light = light.mul(openSky)
    mat.outputNode = vec4(light, output.a)
    cache.set(key, mat)
    return mat
  }
  return { material }
}
