import { nodeSource } from './node-source.ts'
import { woodMaterial } from './timber'
import * as T from 'three/webgpu'
import {
  float,
  vec3,
  vec4,
  uniform,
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
  cameraViewMatrix,
  faceDirection,
  materialColor,
  materialEmissive,
  materialRoughness,
} from 'three/tsl'
import { sample } from './sample.ts'
import type { Spec } from './music'
import type { PerformanceFrame } from './performance.ts'
import { gripShade, handShade } from './hand-shade.ts'
import { underHand } from './soft-shadow.ts'
import { along, drawWire, facing, pixelSize, round } from './wire.ts'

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

// From the end of the bone to the skin beside it, in millimetres.
const tipRadius = 6.8

// Studio strip lights are analytically integrated on the small curved metal surfaces.
// Keep soft contact loss in world units. Vary it with the actual endpoints and contact.
export function neckLight(spec: Spec, root: T.Group) {
  const satin = brushing()
  const strings = spec.paths.map((p) => ({
    start: vec3(...p.nut),
    pad: uniform(new T.Vector3(...p.nut)),
    contact: uniform(new T.Vector3(...p.nut)),
    saddle: uniform(new T.Vector3(...p.saddle)),
    radius: uniform(p.radius),
  }))
  // The last bone of each finger over the board, from its tip.
  const tips = Array.from({ length: 5 }, () => ({
    at: uniform(new T.Vector3(0, 1000, 0)),
    bone: uniform(new T.Vector3(0, 1, 0)),
    // How high its skin stands over the board, how far its shade reaches from
    // right below it, and how dark that is.
    shade: uniform(new T.Vector3(1000, 1, 0)),
  }))
  const pickingTips = Array.from({ length: 5 }, () =>
    uniform(new T.Vector3(0, 1000, 0)),
  )
  const inverseRoot = uniform(new T.Matrix4()).onRenderUpdate(() =>
    root.matrixWorld.clone().invert(),
  )
  const P = inverseRoot.mul(vec4(positionWorld, 1)).xyz
  // A fingertip hides the light from what lies close to its skin. Pressed down it
  // leaves a narrow dark rim, and one that waits a soft shade of its own below it.
  let padLight: T.Node<'float'> = float(1)
  for (const { at, bone, shade } of tips) {
    const from = P.sub(at)
    const along = clamp(dot(from, bone).div(dot(bone, bone)), 0, 1)
    const gap = max(0, from.sub(bone.mul(along)).length().sub(tipRadius))
    const below = max(0, gap.sub(shade.x)).div(shade.y)
    padLight = padLight.mul(
      float(1)
        .sub(exp(below.pow2().negate()).mul(shade.z))
        .sub(exp(gap.div(-4)).mul(0.15)),
    )
  }
  // Occlude the reflected strip light only near a real picking pad.
  // Evaluate in instrument millimetres even when the host moves the root.
  let pickLight: T.Node<'float'> = float(1)
  for (const tip of pickingTips) {
    const delta = P.sub(tip)
    const near = exp(delta.dot(delta).div(-77))
    pickLight = pickLight.mul(float(1).sub(near.mul(0.74)))
  }
  // Both hands also hide the room from the neck and the strings beside them.
  const fretting = handShade(4, -2),
    picking = handShade(3, -16, 240),
    grip = gripShade()
  const face = inverseRoot.mul(vec4(normalWorld, 0)).xyz
  const pickingSky = picking.open(P, face),
    pickingLit = picking.lamp(P)
  // High on the neck the board lies under both hands. The fingertips over it have
  // a shade of their own.
  const sky = fretting.open(P, face, float(0.65)).mul(pickingSky),
    lit = fretting.lamp(P).min(pickingLit)
  const eye = normalize(cameraPosition.sub(positionWorld))
  const normal = normalWorld
  const incident = normal.mul(dot(normal, eye).mul(2)).sub(eye)
  const mirror = fretting.mirror(P, inverseRoot.mul(vec4(incident, 0)).xyz)
  const grain = sample(satin, P.xz.div(27.8)).r.sub(0.5)
  const lamp = uniform(new T.Vector3(-0.56, 1, -0.334).normalize())
  const panel = dot(incident, lamp)
  const cut = spec.id === 'acoustic'
  const direction = uniform(0.56)
  // The lamp over a player is smaller than the studio's, so strings throw
  // thinner and darker lines. They are too thin for the shadow map.
  const player = uniform(0)
  const shadowStrength = smoothstep(0.03, 0.3, lamp.y).mul(
    mix(0.5, 0.66, player),
  )
  function cableShadows(fret: boolean) {
    let occlusion: T.Node<'float'> = float(1)
    for (const { start, pad, contact, saddle, radius } of strings) {
      // From the nut down to the finger, up to the fret and on to the bridge.
      const a = mix(start, pad, clamp(P.z.div(max(0.001, pad.z)), 0, 1))
      const b = mix(
        a,
        contact,
        clamp(P.z.sub(pad.z).div(max(0.001, contact.z.sub(pad.z))), 0, 1),
      )
      const line = mix(
        b,
        saddle,
        clamp(P.z.sub(contact.z).div(saddle.z.sub(contact.z)), 0, 1),
      )
      const height = max(0.03, line.y.sub(P.y))
      const dx = line.x.sub(P.x)
      const blur = height.mul(mix(fret ? 0.16 : 0.23, 0.1, player)).add(0.08)
      const penumbra = exp(
        dx.add(height.mul(direction)).div(blur.add(radius)).pow2().negate(),
      )
      const ao = exp(
        dx
          .div(height.mul(mix(0.44, 0.2, player)).add(radius))
          .pow2()
          .negate(),
      )
      const amount = radius.div(radius.add(blur))
      occlusion = occlusion.mul(
        float(1).sub(
          amount.mul(penumbra.mul(shadowStrength).add(ao.mul(0.36))),
        ),
      )
    }
    return occlusion
  }
  // Under the player's lamp the flame in the maple lights up in streaks.
  const calm = uniform(1)
  // Pale walls, clothes and skin stand around a player, where the studio is dark.
  const room = uniform(new T.Vector3(1, 1, 1))
  const boardShadows = cableShadows(false),
    fretShadows = cableShadows(true)
  const num = log2(float(spec.scale).div(float(spec.scale).sub(P.z))).mul(12)
  const dist = abs(fract(num.add(0.5)).sub(0.5))
    .mul(float(spec.scale).sub(P.z))
    .mul(0.057762)
  const slot = exp(max(0, dist.sub(1.08)).mul(-2.5))
  const fretted = uniform(1)
  const occlusion = float(1).sub(slot.mul(fretted).mul(0.56))
  // Parts of a kind share one program: twenty frets, not twenty programs.
  const shared = new Map<string, T.Node<'vec4'>>()
  // How closely a string is wound, in radians to the millimetre.
  const winding = uniform(1).onObjectUpdate(
    ({ material }) => material!.userData.winding,
  )
  // The windings blur into one another before they get finer than a pixel.
  const pitch = fwidth(P.z.mul(winding))
  const coarse = float(1).sub(smoothstep(0.9, 2.3, pitch)),
    fine = float(1).sub(smoothstep(0.5, 1.2, pitch))
  const wire = round(eye as unknown as T.Node<'vec3'>, 7, coarse)
  const wireRoughness = mix(
    materialRoughness,
    max(materialRoughness, 0.7),
    wire.half,
  )
  const fretNormal = normalize(
    cameraViewMatrix.mul(vec4(facing.mul(faceDirection), 0)).xyz,
  )
  // Read from just above it, so a wire does not shade itself.
  const aboveWire = positionWorld.add(lamp.mul(1.6))
  return {
    picking,
    calm,
    room,
    frets(shown: boolean) {
      fretted.value = +shown
    },
    hands(pose: Partial<PerformanceFrame> = {}, opacity = 1) {
      const seen = opacity > 0.1
      const fingers = (hand: 'fret' | 'pick') =>
        seen ? Object.values(pose[hand]?.fingers ?? {}) : []
      const away = [0, 1000, 0]
      const pressing = fingers('fret')
      tips.forEach(({ at, bone, shade }, i) => {
        const d = pressing[i]
        at.value.fromArray(d?.[3] ?? away)
        if (d) bone.value.fromArray(d[2]).sub(at.value)
        const high = Math.max(0, at.value.y - tipRadius)
        shade.value.set(high, 2.2 + 0.1 * high, 0.8 / (1 + 0.075 * high))
      })
      const plucking = fingers('pick').map((d) => d[3])
      pickingTips.forEach((p, i) => p.value.fromArray(plucking[i] ?? away))
      fretting.set(pose.fret, opacity)
      picking.set(pose.pick, opacity)
      grip.set(pose.fret, opacity)
    },
    dispose() {
      satin.dispose()
      fretting.dispose()
      picking.dispose()
    },
    direction(offset: T.Vector3, performing = false, mapped = true) {
      calm.value = performing ? 0.3 : 1
      player.value = performing ? 1 : 0
      if (performing) room.value.set(2.1, 1.88, 1.6)
      else room.value.setScalar(1)
      direction.value = -offset.x / Math.max(1, offset.y)
      lamp.value.copy(offset).normalize()
      fretting.direction(offset, mapped, performing)
      picking.direction(offset, mapped, performing)
    },
    pose(
      i: number,
      pad: T.Vector3,
      contact: T.Vector3,
      bridge: T.Vector3,
      show: boolean,
    ) {
      strings[i].pad.value.copy(pad)
      strings[i].contact.value.copy(contact)
      strings[i].saddle.value.copy(bridge)
      strings[i].radius.value = show ? spec.paths[i].radius : 0
    },
    finish(id: string, base: T.MeshStandardMaterial) {
      if (base.userData.stock) {
        const mat = woodMaterial(base, mirror, calm, room)
        underHand(mat, 9, lit)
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
            output.rgb.mul(boardShadows).mul(bed).mul(padLight).mul(sky),
            output.a,
          )
        } else
          mat.outputNode = vec4(output.rgb.mul(grip.open(P, face)), output.a)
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
      underHand(mat, 9, string ? pickingLit : lit)
      const inlay = id.startsWith('inlay.') && !id.includes('side')
      const i = 6 - Number(id.split('.')[1])
      const wound = string && i < (cut ? 4 : 3)
      if (string) {
        // A hand shades the wires.
        mat.receivedShadowPositionNode = aboveWire
        drawWire(mat, wire.normal)
        mat.roughnessNode = wireRoughness
        mat.userData.winding =
          (2 * Math.PI) / (spec.paths[i].radius * 0.31 + 0.097)
      }
      if (fret) mat.normalNode = fretNormal
      const kind = fret
        ? 'fret'
        : wound
          ? 'wound'
          : string
            ? 'plain'
            : inlay
              ? 'inlay'
              : 'other'
      if (shared.has(kind)) {
        mat.outputNode = shared.get(kind)!
        return mat as unknown as T.MeshStandardMaterial
      }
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
        // The crown turns this far within a pixel, and a reflection twice that.
        const turned = pixelSize.mul(1.8)
        // A line of light at least as wide as a pixel, and as much dimmer.
        const line = (at: number, sharp: number) => {
          const wide = turned.mul(sharp).pow2().div(3).add(1).sqrt()
          return exp(z.sub(at).mul(sharp).div(wide).pow2().negate()).div(wide)
        }
        const narrow = line(-0.3, 36).mul(0.72)
        const ceiling = smoothstep(0.47, 0.81, incident.y)
        const kicker = line(0.68, 18)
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
        const studio = light
          .mul(vec3(0.6, 0.57, 0.535))
          .mul(face.mul(0.47).add(0.51))
          .add(specular.mul(scratch).mul(0.7))
        // Around a player a crown shows the lamp as a line along its whole
        // length, the pale room beside it, and low down the wood next to it.
        const half = eye.add(lamp)
        const off = normal.z
          .mul(half.y)
          .sub(normal.y.mul(half.z))
          .div(half.yz.length())
        const glow = (sharp: number) => {
          const wide = turned.mul(sharp).pow2().div(3).add(1).sqrt()
          return exp(off.mul(sharp).div(wide).pow2().negate()).div(wide)
        }
        // The filed ends face the player, away from the lamp.
        const crown = normal.yz.length().pow2()
        const wood = cut ? vec3(0.035, 0.022, 0.014) : vec3(0.13, 0.075, 0.024)
        const metal = vec3(1, 0.965, 0.9)
          .mul(glow(7).mul(1.2).add(glow(1.9).mul(0.5)).mul(crown).add(0.18))
          .add(vec3(0.3, 0.285, 0.255).mul(crown.oneMinus()))
          .mul(grain.mul(0.2).add(1))
        const played = mix(
          wood,
          metal,
          smoothstep(0.38, 0.72, normal.y).max(crown.oneMinus()),
        )
          // A color or a glow that somebody gave this fret.
          .mul(base.map ? 1 : materialColor.div(vec3(...base.color.toArray())))
          .add(materialEmissive.mul(0.8))
        light = mix(studio, played, player)
          .mul(float(1).sub(wear.mul(0.18)))
          .mul(fretShadows)
          .add(rim.mul(cut ? 0.28 : 0.24).mul(smoothstep(0.0, 0.6, normal.y)))
      } else if (string) {
        const tone =
          cut && wound ? vec3(1, 0.699, 0.389) : vec3(0.99, 0.955, 0.885)
        const longitudinal = P.z.mul(winding)
        // A wire shows the lamp brightest where it runs square to the middle
        // between lamp and eye. So the glint breaks where a finger bends it.
        const square = exp(
          dot(normalize(eye.add(lamp)), along)
            .div(0.07)
            .pow2()
            .negate(),
        )
        const spark = mix(float(1), square.mul(1.5).add(0.5), player)
        const shine = wire.around(normal).map((n) => {
          const mirrored = n.mul(dot(n, eye).mul(2)).sub(eye)
          // Seen at a slant a wire still finds the long lamp, and its windings
          // face every way along it.
          const back = mirrored.div(
            mix(1, mirrored.xy.length().max(0.3), wound ? 0.9 : 0.6),
          )
          const side = back.x.sub(lamp.x.add(0.48).mul(0.33))
          // A round wire shows the bright panel as a narrow line and rolls off
          // to the dark room on both sides of it.
          const glint = exp(
            side
              .mul(wound ? 3.1 : 3.6)
              .pow2()
              .negate(),
          ).mul(smoothstep(0.15, 0.75, back.y))
          const reflect = glint
            .mul(spark)
            .mul(wound ? 0.72 : 1.15)
            .add(smoothstep(-0.2, 0.95, back.y).mul(wound ? 0.1 : 0.17))
            .add(smoothstep(0.75, 0.98, dot(back, lamp)).mul(wound ? 0.2 : 0.4))
          let value = light
            .mul(smoothstep(-0.3, 0.6, back.y).mul(0.55).add(0.13))
            .add(tone.mul(reflect))
            .mul(smoothstep(0.5, 1, eye.y).mul(0.58).add(0.61))
          if (wound) {
            const phase = longitudinal.add(n.x.mul(1.4))
            value = value.mul(
              float(1)
                .add(coarse.mul(cos(phase)).mul(0.62))
                .sub(fine.mul(cos(phase.mul(2))).mul(0.16)),
            )
          }
          const wrapRim = exp(side.add(0.72).mul(5.4).pow2().negate()).mul(
            smoothstep(0.0, 0.49, back.y),
          )
          // Roll the wire highlights off before downsampling very thin strings.
          value = value.add(wrapRim.mul(0.21)).mul(grain.mul(0.24).add(1))
          return value.div(value.mul(wound ? 0.14 : 0.37).add(1))
        })
        light = shine
          .reduce((sum, value) => sum.add(value))
          .div(shine.length)
          .mul(pickLight)
          .mul(pickingSky)
          .mul(pickingLit.mul(0.5).add(0.5))
      } else if (inlay) {
        const radius = positionLocal.xz.length().mul(1000)
        if (cut) {
          // A marbled pearl insert catches different colors from adjacent facets.
          const feather = sample(satin, P.xz.div(255)).r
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
      const shade = vec4(light.mul(padLight).mul(sky), output.a)
      shared.set(kind, (mat.outputNode = shade))
      return mat as unknown as T.MeshStandardMaterial
    },
  }
}
