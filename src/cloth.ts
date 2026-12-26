import * as T from 'three/webgpu'
import {
  Discard,
  Fn,
  attribute,
  cameraPosition,
  cameraViewMatrix,
  dot,
  float,
  mix,
  normalWorld,
  normalize,
  output,
  positionLocal,
  positionView,
  positionWorld,
  smoothstep,
  uniform,
  vec2,
  vec4,
} from 'three/tsl'
import { sample } from './sample.ts'

// One tile of the sleeves, a picture of how far each thread stands up: a plain knit,
// ribbing, and the uneven colour of yarn. All repeat.
const size = 256
function weaveTile() {
  const tile = new Uint8Array(size * size * 4)
  let seed = 5
  const random = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) | 0) / 4294967296 + 0.5
  const even = Array.from({ length: 64 * 64 }, random)
  const ease = (t: number) => t * t * (3 - 2 * t)
  const grain = (x: number, y: number, across: number, along: number) => {
    const [u, v] = [(x / size) * across, (y / size) * along]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const at = (a: number, b: number) =>
      even[((b + along) % along) * 64 + (a % across)]
    const [s, t] = [ease(u - i), ease(v - j)]
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * s
    return (
      top + (at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s - top) * t
    )
  }
  // A stitch is a loop of yarn, and its two legs lie side by side as a V.
  const stitch = (u: number, v: number) => {
    const aside = Math.abs(u - Math.floor(u) - 0.5) * 2
    let high = 0
    for (const k of [-1, 0, 1]) {
      const t = v - Math.floor(v) - k
      const off = (aside - (0.2 + 0.6 * t)) / 0.4,
        end = Math.max(0, Math.abs(t - 0.5) - 0.42) / 0.4
      const left = 1 - off * off - end * end
      if (left > 0) high = Math.max(high, Math.sqrt(left) * (0.8 + 0.2 * t))
    }
    return high
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [u, v] = [x / size, y / size]
      const knit = stitch(u * 16, v * 16)
      // Two columns stand up, two lie behind them.
      const rib = Math.sin(u * 4 * 2 * Math.PI)
      const ridge = 0.5 + 0.5 * Math.max(-1, Math.min(1, rib * 1.8))
      const at = 4 * (y * size + x)
      tile[at] = 255 * (0.2 + 0.75 * knit)
      tile[at + 2] = 255 * (0.08 + ridge * (0.3 + 0.55 * knit))
      tile[at + 3] =
        255 *
        (0.45 * grain(x, y, 8, 8) +
          0.33 * grain(x, y, 21, 21) +
          0.22 * grain(x, y, 64, 64))
    }
  const map = new T.DataTexture(tile, size, size, T.RGBAFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

/**
 * The player's clothes. `thread` holds millimetres around and along the cloth,
 * and how much of it is ribbed. What lies far behind the guitar fades out, as it
 * would in a close photograph.
 */
export function wardrobe() {
  const tile = weaveTile()
  const guitar = uniform(new T.Vector3())
  const behind = positionView.z
    .negate()
    .add(cameraViewMatrix.mul(vec4(guitar, 1)).z)
  const near = float(1).sub(smoothstep(330, 1050, behind).mul(0.86))
  const eye = normalize(cameraPosition.sub(positionWorld))
  const edge = float(1).sub(dot(eye, normalWorld).clamp(0, 1))
  // Far below the guitar, light comes in under it from all sides.
  const underneath = Fn(([shadow]: [T.Node<'float'>]) =>
    float(shadow).mul(0.55).add(0.45),
  ) as unknown as T.MeshStandardNodeMaterial['receivedShadowNode']
  // How bright each stitch is.
  const knit = () => {
    const thread = attribute<'vec3'>('thread', 'vec3')
    const uneven = sample(tile, thread.xy.div(vec2(97, 131))).a.sub(0.5)
    const stitches = sample(tile, thread.xy.div(vec2(27, 21)))
    return mix(stitches.r, stitches.b, thread.z)
      .sub(0.52)
      .mul(0.85)
      .add(uneven.mul(0.28))
      .add(1)
  }
  return {
    cloth(color: number, roughness: number) {
      const mat = new T.MeshStandardNodeMaterial({
        color,
        roughness,
        vertexColors: true,
        // The page behind shows through at once, not the other clothes first.
        blending: T.NoBlending,
      })
      mat.userData.cloth = true
      mat.receivedShadowNode = underneath
      // Loose fibres stand off the cloth and catch the light at its edges.
      const fuzz = edge.pow(3).mul(0.4).add(1)
      mat.outputNode = vec4(output.rgb.mul(knit()).mul(fuzz).mul(near), near)
      return mat
    },
    /**
     * Everything of the player but the arms: a plain shape, whole between the shoulders
     * and the knees and lost beyond them. Across the shoulders it is one garment with
     * the sleeves. Further down it is dark.
     */
    shade(color: number, sleeves: number) {
      const mat = new T.MeshStandardNodeMaterial({
        color,
        roughness: 0.92,
        transparent: true,
        premultipliedAlpha: true,
      })
      mat.userData.cloth = true
      mat.receivedShadowNode = underneath
      // In millimetres down the spine from between the shoulders.
      const lit = float(1).sub(smoothstep(0, 220, positionLocal.y))
      mat.colorNode = mix(
        uniform(new T.Color(color)),
        uniform(new T.Color(sleeves)),
        lit,
      ).mul(mix(float(1), knit(), lit))
      const seen = attribute<'float'>('there', 'float')
      mat.outputNode = Fn(() => {
        Discard(seen.lessThan(0.004))
        return vec4(output.rgb.mul(seen), seen)
      })()
      // Drawn first, it keeps the parts from showing through one another.
      const near = new T.MeshBasicNodeMaterial({
        transparent: true,
        colorWrite: false,
        // A hair behind, as the two programs round differently.
        polygonOffset: true,
        polygonOffsetUnits: 6,
      })
      // What nobody sees hides nothing and throws no shadow.
      near.maskNode = seen.greaterThan(0.004)
      mat.maskShadowNode = seen.greaterThan(0.5)
      return [near, mat]
    },
    place(point: T.Vector3) {
      guitar.value.copy(point)
    },
    dispose() {
      tile.dispose()
    },
  }
}
