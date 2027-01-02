import * as T from 'three/webgpu'
import {
  Fn,
  If,
  clamp,
  cos,
  float,
  log2,
  max,
  min,
  mix,
  normalWorldGeometry,
  rand,
  reference,
  screenCoordinate,
  screenUV,
  sin,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { sample } from './sample.ts'

const turn = Math.PI * (3 - Math.sqrt(5))
const disk = (taps: number) =>
  Array.from({ length: taps }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / taps)
    return vec2(r * Math.cos(i * turn), r * Math.sin(i * turn))
  })
const around = disk(3),
  few = disk(5),
  many = disk(9),
  cone = disk(16)
type Inputs = {
  depthTexture: T.DepthTexture
  shadowCoord: T.Node<'vec3'>
  shadow: T.LightShadow
}
// Three.js turns five samples by a different angle at every pixel, which leaves
// a hatched pattern on smooth skin. Fixed samples, each filtered over a texel by
// the hardware, overlap into an even edge.
function light(
  { depthTexture, shadowCoord }: Inputs,
  taps: typeof few,
  spread: T.Node<'vec2'>,
  z: T.Node<'float'>,
  slope?: T.Node<'vec2'>,
  /** How much higher something has to stand to count, at the rim of the disk. */
  rise?: T.Node<'float'>,
) {
  let sum: T.Node<'float'> = float(0)
  // Over an edge this wide even many samples show as stripes. Turned by another
  // angle at each pixel they make a grain finer than the pores.
  const angle = rand(screenCoordinate.xy).mul(2 * Math.PI)
  const [c, s] = rise ? [cos(angle).toVar(), sin(angle).toVar()] : []
  taps.forEach((tap, i) => {
    const step = (
      c && s ? vec2(tap.dot(vec2(c, s.negate())), tap.dot(vec2(s, c))) : tap
    ).mul(spread)
    let near = slope ? z.add(step.dot(slope)) : z
    if (rise) near = near.sub(rise.mul(Math.sqrt((i + 0.5) / taps.length)))
    sum = sum.add(
      sample(depthTexture, shadowCoord.xy.add(step)).compare(
        near,
      ) as unknown as T.Node<'float'>,
    )
  })
  return sum.div(taps.length)
}
const edge = (shadow: T.LightShadow) =>
  vec2(reference('radius', 'float', shadow)).div(
    reference('mapSize', 'vec2', shadow) as unknown as T.Node<'vec2'>,
  )
/** An even shadow edge, `shadow.radius` texels wide. */
export const softShadow = Fn((o: Inputs) =>
  light(o, many, edge(o.shadow), o.shadowCoord.z),
)

type Num = T.Node<'float'>
type Flat = T.Node<'vec2'>
// Hands and sleeves are all that stands higher over the guitar than this, in
// millimetres. What stands `tall` above that counts as if it stood no higher.
const above = 8,
  // Beside the strings on the bass side the body is bare, and the arm that lies
  // over its rim hangs lower. From the first of these places to the second the
  // level sinks by so much.
  rim = [-40, -90],
  sink = 12,
  tall = 128,
  cells = 512,
  // The coarsest of so many sizes still shows how the hand hides the room.
  levels = 6
// A lamp this wide blurs a shadow by this share of the height it falls from.
const spread = 0.17

/**
 * How high the hands stand over each place of the shadow map. They throw a
 * shadow that is as soft as they are high, so it needs their height and not just
 * the shape of the nearest one. Comparing is all that a shadow map allows, so
 * the height is found by halving. Averaged into mipmaps it also tells how much
 * of the lamp they cover.
 */
function handHeights() {
  const target = new T.RenderTarget(cells, cells, {
    format: T.RGFormat,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    magFilter: T.LinearFilter,
  })
  // Three.js counts these and makes no smaller ones.
  target.texture.mipmaps = Array.from({ length: levels }, (_, i) => ({
    data: null as never,
    width: cells >> i,
    height: cells >> i,
  }))
  // The depth of the level `above` at a place of the map: at its corner, and
  // how it changes along both sides. And with each millimetre further up.
  const level = uniform(new T.Vector3()),
    rise = uniform(-0.001),
    // Where in the map a place lies that is a millimetre further up.
    straight = uniform(new T.Vector2())
  const over = uniform(new T.Vector3())
  const plane = (p: typeof level, at: Flat) =>
    at.dot(p.yz as unknown as Flat).add(p.x) as unknown as Num
  const depth = (at: Flat) =>
    plane(level, at).sub(
      clamp(plane(over, at), 0, 1).mul(rise).mul(sink),
    ) as unknown as Num
  let quad: T.QuadMesh | undefined, source: T.DepthTexture | undefined
  const material = new T.NodeMaterial()
  const matrix = new T.Matrix4(),
    normal = new T.Vector3(),
    point = new T.Vector3()
  return {
    map: target.texture,
    depth,
    rise,
    straight,
    draw(renderer: T.WebGPURenderer, from: T.DepthTexture) {
      if (source !== from) {
        source = from
        let height: Num = float(0)
        const floor = depth(screenUV).toVar()
        for (let step = 0.5; step > 1 / 80; step /= 2) {
          const free = sample(from, screenUV).compare(
            floor.add(rise.mul(tall).mul(height.add(step))),
          ) as unknown as Num
          height = height
            .add(free.lessThan(0.5).select(step, 0))
            .toVar() as unknown as Num
        }
        const found = height.greaterThan(0).select(1, 0) as unknown as Num
        material.fragmentNode = vec4(found, height, 0, 1)
        material.needsUpdate = true
        quad ??= new T.QuadMesh(material)
      }
      const state = T.RendererUtils.resetRendererState(renderer, {} as never)
      renderer.setRenderTarget(target)
      quad!.render(renderer)
      T.RendererUtils.restoreRendererState(renderer, state)
    },
    /** Follows the shadow map and the guitar. */
    follow(shadow: T.LightShadow, guitar: T.Matrix4) {
      const e = matrix.copy(shadow.matrix).invert().elements
      normal.set(0, 1, 0).transformDirection(guitar)
      point.set(0, above, 0).applyMatrix4(guitar)
      const along = (c: number) =>
        normal.x * e[c] + normal.y * e[c + 1] + normal.z * e[c + 2]
      const [u, v, w] = [along(0), along(4), along(8)]
      level.value.set(normal.dot(point) - along(12) - v, -u, v).divideScalar(w)
      rise.value = 1 / w
      // How far a place at that level lies past the strings, toward the rim.
      normal.set(1, 0, 0).transformDirection(guitar)
      point.set(rim[0], 0, 0).applyMatrix4(guitar)
      const { x, y, z } = level.value
      over.value
        .set(
          along(12) - normal.dot(point) + along(4) + along(8) * x,
          along(0) + along(8) * y,
          along(8) * z - along(4),
        )
        .divideScalar(rim[1] - rim[0])
      normal.set(0, 1, 0).transformDirection(guitar)
      const to = shadow.matrix.elements
      const step = (r: number) =>
        to[r] * normal.x + to[r + 4] * normal.y + to[r + 8] * normal.z
      straight.value.set(step(0), -step(1))
    },
    dispose() {
      target.dispose()
      material.dispose()
    },
  }
}

class LampShadow extends T.ShadowNode {
  constructor(
    light: T.DirectionalLight,
    private after: (renderer: T.WebGPURenderer, depth: T.DepthTexture) => void,
  ) {
    super(light, light.shadow)
  }
  /** Three.js lights all that lies outside the map. Here the filter decides, as
   * it alone is made for every material. */
  setupShadowFilter(
    _: unknown,
    inputs: Inputs & { filterFn: (inputs: Inputs) => T.Node },
  ) {
    return inputs.filterFn(inputs)
  }
  updateShadow(frame: { renderer: T.WebGPURenderer }) {
    const node = this as unknown as { shadowMap: T.RenderTarget }
    const plain = T.ShadowNode.prototype as unknown as {
      updateShadow(this: unknown, frame: unknown): void
    }
    plain.updateShadow.call(this, frame)
    this.after(frame.renderer, node.shadowMap.depthTexture!)
  }
}

/**
 * The shadows of the lamp over the player and the guitar. A material that names a
 * `lift` in its user data takes its hard shadows only from the guitar itself.
 * What stands higher than that is a hand, which throws a soft one.
 */
export function softboxShadow(lamp: T.DirectionalLight, guitar: T.Object3D) {
  const depth = uniform(1)
  const played = uniform(0)
  // The light's own axes, to follow a surface that leans away from it. Samples
  // beside a point would otherwise find the surface itself in the way.
  const across = uniform(new T.Vector3()),
    up = uniform(new T.Vector3()),
    back = uniform(new T.Vector3())
  const size = uniform(new T.Vector2())
  const hands = handHeights()
  const shadowNode = new LampShadow(lamp, (renderer, map) => {
    if (!played.value) return
    hands.follow(lamp.shadow, guitar.matrixWorld)
    hands.draw(renderer, map)
  })
  ;(lamp.shadow as { shadowNode?: unknown }).shadowNode = shadowNode
  const cell = size.x.div(cells)
  /** The share of the lamp that the hands cover at a place of the map, and more
   * than all of it where they hide the room as well. */
  function covered(at: Flat, z: Num) {
    const look = (place: Flat, wide: Num) =>
      sample(hands.map, place).level(
        log2(max(1, wide.div(cell))),
      ) as unknown as T.Node<'vec4'>
    // The hands also stand between the wood and the room.
    const roof = look(at.add(hands.straight.mul(25)), float(45)).toVar()
    const share = roof.x.mul(0.25).toVar()
    // Most of the guitar lies far from the hands and is done here.
    If(roof.x.greaterThan(0), () => {
      // How high they stand right here, or else around here, and this place.
      const near = look(at, float(6)).add(roof.mul(0.08))
      const height = near.y.div(near.x.max(0.002)).mul(tall)
      const own = z.sub(hands.depth(at)).div(hands.rise)
      const over = height.sub(own).toVar()
      // Measured to the upper side of a finger, but its lower side is what counts.
      const blur = max(0, over.sub(9)).mul(spread).add(1.3).toVar()
      let sum: Num = float(0)
      for (const tap of few)
        sum = sum.add(look(at.add(tap.mul(blur).div(size)), blur.mul(0.8)).x)
      share.addAssign(
        sum
          .div(few.length)
          .mul(smoothstep(3, 10, over))
          // What light creeps in from the side finds no way under skin this near.
          .mul(mix(1.35, 1, smoothstep(10, 40, over))),
      )
    })
    return share.min(1.2) as unknown as Num
  }
  const shade = (o: Inputs, { userData }: T.Material): Num => {
    const { z } = o.shadowCoord
    const n = normalWorldGeometry
    const slope = vec2(n.dot(across), n.dot(up).negate())
      .mul(size)
      .div(n.dot(back).max(0.3))
      .div(depth)
    const lift = Number(userData.lift ?? 0)
    const { cloth } = userData
    // The guitar throws a wide soft shadow on the legs far below it, and a sleeve a
    // narrower one on the shirt behind it.
    if (cloth) {
      const lit = float(0).toVar()
      // What faces away from the lamp is dark anyway.
      If(n.dot(back).greaterThan(-0.15), () => {
        lit.assign(
          light(
            o,
            few,
            vec2(28).div(size),
            z,
            slope,
            float(28 / spread).div(depth),
          ),
        )
      })
      // The guitar and the hands also hide the room from the cloth right behind them.
      If(played.greaterThan(0), () => {
        let open: Num = float(0)
        around.forEach((tap, i) => {
          const far = 24 + 40 * i
          const at = o.shadowCoord.xy
            .add(hands.straight.mul(far))
            .add(tap.mul(0.7 * far).div(size))
          open = open.add(
            sample(o.depthTexture, at).compare(
              z.add(hands.rise.mul(far)),
            ) as unknown as Num,
          )
        })
        lit.subAssign(open.div(around.length).oneMinus().mul(0.4))
      })
      return lit as unknown as Num
    }
    // A lamp this wide shines past what stands near the skin and leaves a soft
    // edge behind what stands far from it. So each sample only counts what is high
    // enough above the skin to hide that part of the lamp.
    if (!lift)
      return light(
        o,
        cone,
        edge(o.shadow).mul(5),
        z,
        slope,
        float(18).div(depth),
      )
    // Strings high over the body throw lines thinner than a texel. Spread out,
    // they stay even.
    const body = lift > 12
    const lit = float(1).toVar()
    If(played.greaterThan(0), () => {
      const at = o.shadowCoord.xy as unknown as Flat
      if (body) {
        const hand = sample(hands.map, at).level(float(1)).x
        lit.assign(light(o, few, edge(o.shadow).mul(1.6), z, slope).add(hand))
      }
      // The neck paints the thin shadows of its own strings and frets, and all
      // that stands higher over it is a hand or a capo.
      lit.assign(lit.min(covered(at, z).oneMinus()))
    }).Else(() => {
      lit.assign(light(o, body ? many : few, edge(o.shadow), z, slope))
    })
    return lit as unknown as Num
  }
  const filter = Fn((o: Inputs, { material }: { material: T.Material }) => {
    const { depthTexture, shadow, shadowCoord } = o
    const { x, y, z } = shadowCoord
    const at = clamp(vec2(x, y), 0, 1)
    // The clothes reach far out of the map. The shade at its border goes on there,
    // where a sudden end would draw a hard line over the folds.
    if (material.userData.cloth)
      return shade(
        { depthTexture, shadow, shadowCoord: vec3(at, min(z, 0.99)) },
        material,
      )
    const lit = float(1).toVar()
    const inside = at.x.equal(x).and(at.y.equal(y)).and(z.lessThanEqual(1))
    If(inside, () => {
      lit.assign(shade(o, material))
    })
    return lit
  })
  return {
    filter,
    follow(
      offset: T.Vector3,
      { left, right, top, bottom, near, far }: T.OrthographicCamera,
      performing: boolean,
    ) {
      played.value = performing ? 1 : 0
      depth.value = far - near
      size.value.set(right - left, top - bottom)
      back.value.copy(offset).normalize()
      across.value.set(0, 1, 0).cross(back.value).normalize()
      up.value.crossVectors(back.value, across.value)
    },
    dispose: hands.dispose,
  }
}

// What a pale room and the skin nearby still give where the lamp is hidden.
const bounce = vec3(0.27, 0.24, 0.21)
// Parts under the same hand can only share a program if they share this node.
const shades = new WeakMap<
  T.Node,
  Map<number, T.NodeMaterial['receivedShadowNode']>
>()
/** Give a part of the guitar the soft shadow of the hand over it. */
export function underHand(
  mat: T.NodeMaterial,
  lift: number,
  lamp: T.Node<'float'>,
) {
  mat.userData.lift = lift
  if (!shades.has(lamp)) shades.set(lamp, new Map())
  const known = shades.get(lamp)!
  if (!known.has(lift))
    known.set(
      lift,
      Fn(([shadow]: [T.Node<'float'>]) => {
        // The shadow map and projected hand already have complementary
        // weights. Add their occlusions. Taking the darker of the two
        // loses half the shade midway through a change of quality.
        const lit = float(shadow).sub(lamp.oneMinus()).clamp(0, 1)
        return mix(bounce, vec3(1), lit)
      }) as unknown as typeof mat.receivedShadowNode,
    )
  mat.receivedShadowNode = known.get(lift)!
}
