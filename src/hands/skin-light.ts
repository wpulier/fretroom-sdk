import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  clamp,
  exp,
  float,
  max,
  mix,
  normalGeometry,
  positionGeometry,
  uniform,
  varying,
  vec2,
  vec4,
  normalView,
  normalViewGeometry,
  positionViewDirection,
  smoothstep,
  specularColor,
  specularColorBlended,
  vec3,
} from 'three/tsl'
import type { Playing } from '../performance.ts'
import { bare as uncovered } from '../garment.ts'
import { forearm } from './bind.ts'

// The guitar a hand plays, as it looks from the skin: the fingerboard and the
// body as flat strips along the strings, the back of the neck as a round bar.
// Each hides the room from the skin that faces it and gives back its own colour:
// close to the strings that of the pickguard, further out that of the whole body.
const guitars = {
  acoustic: {
    wide: 200,
    from: 372,
    board: [0.2, 0.14, 0.11],
    body: [0.48, 0.24, 0.14],
    whole: [0.52, 0.3, 0.2],
  },
  electric: {
    wide: 165,
    from: 412,
    board: [0.68, 0.46, 0.24],
    body: [0.24, 0.225, 0.23],
    whole: [0.6, 0.58, 0.56],
  },
}
// The way across the strings to the lamp over a player, where studio.ts puts it.
const lamp = new T.Vector2(-447, 410).normalize()
export function guitarSide(flip: 1 | -1) {
  const half = uniform(new T.Vector2()),
    wide = uniform(0),
    from = uniform(0)
  // Where the sleeve ends on the skin of the arm, and how far the pose stretches it.
  const hem = uniform(new T.Vector2(-1e4, 1))
  const tint = {
    board: uniform(new T.Vector3()),
    body: uniform(new T.Vector3()),
    whole: uniform(new T.Vector3()),
  }
  // Along the strings nothing changes, so the sums are those of a flat picture
  // across them.
  const n = normalGeometry.xy as unknown as T.Node<'vec2'>
  const { x, y } = positionGeometry
  const z = positionGeometry.z.mul(flip)
  const strip = (side: T.Node<'float'>, top: number) => {
    const high = max(y.sub(top), 0.4)
    const left = vec2(side.negate().sub(x), high.negate()).normalize(),
      right = vec2(side.sub(x), high.negate()).normalize()
    const seen = right.sub(left).dot(vec2(n.y.negate(), n.x)).mul(0.5)
    return { seen: clamp(seen, 0, 1), high }
  }
  const front = strip(half.x.add(z.mul(half.y)), 0)
  const back = vec2(x, y.add(6)).negate()
  const behind = clamp(n.dot(back.normalize()), 0, 1).mul(
    clamp(float(16).div(back.length()), 0, 1),
  )
  const above = smoothstep(-3, 2, y)
  // What goes in behind the neck sinks into its shade from every side.
  const beside = max(x.abs().sub(half.x.add(z.mul(half.y))), 0),
    below = max(y.negate().sub(19), 0)
  const deep = vec2(beside, below).length()
  // Further down the neck and the hand above still keep part of the light away.
  const tucked = exp(deep.div(-9))
    .mul(0.6)
    .add(exp(deep.div(-45)).mul(0.4))
    .mul(float(1).sub(above))
  // The lamp over a player is no sun. The wrist hangs a hand's length further from it
  // than the strings, and gets a third less.
  const far = max(vec2(x, y).dot(vec2(lamp.x, lamp.y)).negate(), 0)
  const fall = float(850).div(far.add(850)).pow(2)
  const along = smoothstep(-70, -10, z).mul(smoothstep(20, -20, z.sub(490)))
  const neck = mix(behind, front.seen, above).mul(along)
  const top = strip(wide, -7)
  // The body ends below the bridge, where the arm comes in over it.
  const ends = smoothstep(870, 750, z)
  const body = top.seen
    .mul(smoothstep(-50, 20, z.sub(from)))
    .mul(ends)
    .mul(above.max(smoothstep(-12, -4, y)))
  // Close to it the guitar lies in the shadow of the hand itself.
  const glow = (color: T.Node<'vec3'>, high: T.Node<'float'>) =>
    color.mul(float(1).sub(exp(high.div(-8))))
  // The pickguard lies around the strings, not under the arm.
  const bare = smoothstep(-55, -95, x).max(smoothstep(670, 730, z))
  // Behind the guitar sits the player, in dark clothes. The arm over the body
  // sees the body there instead.
  const player = float(1).sub(
    smoothstep(0, 1, n.y.negate())
      .mul(0.4)
      .mul(float(1).sub(body.mul(bare))),
  )
  /** How much of the room's light reaches the skin, for each colour. */
  const seen = mix(vec3(1), glow(tint.board, front.high), neck)
    .mul(
      mix(
        vec3(1),
        glow(
          mix(
            tint.body,
            tint.whole,
            smoothstep(25, 70, top.high).max(bare),
          ) as unknown as T.Node<'vec3'>,
          top.high,
        ),
        body,
      ),
    )
    .mul(player)
  // The skin that faces the guitar sees fingers in front of it as well. They stand
  // in the light and send some of it back, warm.
  const room = mix(seen, vec3(1), vec3(0.18, 0.14, 0.118))
  // A cuff stands off the arm all around and hides from the skin beside it what a wall
  // of its height would: half the light right at the hem, nearly all further in, where
  // the arm grows thinner.
  const out = attribute('skinCoord', 'vec4').x.sub(hem.x).mul(hem.y)
  const wall = clamp(out.negate(), 0, 26).mul(0.58).add(9)
  const dressed = out.div(vec2(out, wall).length()).add(1).mul(0.5)
  // A graphics card hands on only sixteen values per pixel, so these share two.
  const [shared, hidden] = [
    varying(vec4(room, float(1).sub(neck).mul(float(1).sub(body)))),
    varying(vec3(tucked.mul(along), dressed, fall)),
  ]
  return {
    room: shared.xyz,
    /** How much of any light is left under the neck, inside the sleeve and that far
     * from the lamp. */
    under: mix(vec3(1), vec3(0.34, 0.26, 0.235), hidden.x)
      .mul(mix(vec3(0.16, 0.1, 0.08), vec3(1), hidden.y))
      .mul(hidden.z),
    open: shared.w,
    set({ spec: { id, width, scale }, rig }: Playing) {
      const guitar = guitars[id]
      const [start, stretch, end] = forearm(
        rig?.body?.forearm ?? 254,
        flip < 0 ? uncovered.pick : uncovered.fret,
      ).numbers
      hem.value.set(
        rig?.body?.visible ? start + (end - start) / stretch : -1e4,
        stretch,
      )
      half.value.set(width[0] / 2, (width[1] - width[0]) / 2 / scale)
      wide.value = guitar.wide
      from.value = guitar.from
      tint.board.value.fromArray(guitar.board)
      tint.body.value.fromArray(guitar.body)
      tint.whole.value.fromArray(guitar.whole)
    },
  }
}

type DirectArgs = Parameters<T.PhysicalLightingModel['direct']>
// How far each colour travels under the skin before it comes out again, as a
// share of a finger's radius: 2.9, 1.4 and 0.8 of its 8 mm. Red goes furthest, so the
// edge of a shadow and the turn of a finger glow warm instead of ending in a hard grey
// line.
const spread = [0.36, 0.17, 0.095]
// What is left of the lamp in its own shadow, after a way through the skin. In a
// hollow the colour of the skin is dark already, and the lit skin around sends
// more light in.
const under = mix(
  vec3(0.36, 0.3, 0.265),
  vec3(0.21, 0.165, 0.135),
  attribute('color', 'vec3').b.mul(9.5).sub(0.65).clamp(),
)
// Skin bends light less than the plastics and varnish around it.
const reflectance = 0.028

// How open the skin is to the room, from the shading in its colour. Blue hardly
// bounces from skin to skin, so it shows that best.
export const openness = attribute('color', 'vec3').b.div(0.165).clamp()

// Skin in the shade stands in a pale room beside other skin, and both send warm
// light into it. Deep in a closed hand all of it comes from lit skin close by.
const fill = mix(vec3(2.05, 1.76, 1.55), vec3(0.97, 0.87, 0.785), openness)

// Fine down and dry skin catch light that only grazes them, so the turn of a real
// finger ends in a pale rim and never in a dark line.
const grazed = normalViewGeometry
  .dot(positionViewDirection)
  .clamp()
  .oneMinus()
  .pow(3)

type IndirectArgs = Parameters<T.PhysicalLightingModel['indirectSpecular']>
class SkinLighting extends T.PhysicalLightingModel {
  private guitar: ReturnType<typeof guitarSide>
  private wet: T.Node<'float'>
  constructor(guitar: ReturnType<typeof guitarSide>, wet: T.Node<'float'>) {
    super()
    this.guitar = guitar
    this.wet = wet
  }
  override indirectSpecular(builder: IndirectArgs[0]) {
    super.indirectSpecular(builder)
    // A fold hides the room from its own shine too.
    const { reflectedLight } = builder.context as {
      reflectedLight: Record<
        'indirectSpecular' | 'indirectDiffuse',
        T.Node<'vec3'>
      >
    }
    reflectedLight.indirectSpecular.mulAssign(
      openness.pow(3).mul(this.guitar.open),
    )
    reflectedLight.indirectDiffuse.mulAssign(
      this.guitar.room.mul(fill).mul(grazed.mul(0.6).add(1)),
    )
  }
  override direct(data: DirectArgs[0], builder: DirectArgs[1]) {
    const L = data.lightDirection as T.Node<'vec3'>
    // Many scenes have lights without shadows. Deep between two fingers, only
    // light from straight ahead gets in. A hollow that is merely shaded keeps its
    // light: the shadow map knows better what stands in the way there, and shut
    // off twice it would turn black with a hard rim.
    const open = attribute('color', 'vec3').b.div(0.19).clamp()
    const gate = smoothstep(
      0,
      0.5,
      normalViewGeometry.dot(L).add(open.mul(4)).sub(1.1),
    )
    const least = open.mul(0.5)
    // The shadow map cannot part two fingers that touch.
    // The colour holds the shade of the whole room. A lamp shines from one side only,
    // so where the skin is open enough it gets a third of that shade back.
    const near = smoothstep(0.06, 0.6, open).div(open.max(0.2).pow(0.3))
    const light = (data.lightColor as T.Node<'vec3'>)
      .mul(mix(least, float(1), gate))
      .mul(near)
      .mul(1.18)
    const gloss = smoothstep(0.45, 0.95, open)
    const hard = vec3(0).toVar()
    super.direct(
      {
        ...data,
        // Only the shine of this is kept. In a hollow there is none.
        lightColor: light.mul(gloss),
        reflectedLight: { ...data.reflectedLight, directDiffuse: hard },
      },
      builder,
    )
    // Pores and creases still shade in green and blue. Red blurs across them.
    const fine = normalView.dot(L),
      broad = normalViewGeometry.dot(L)
    // An arm is much thicker than a finger, so light gets less far around it.
    const arm = smoothstep(-70, -115, attribute('skinCoord', 'vec4').x)
    const wrap = (cosine: T.Node<'float'>, share: number) => {
      const w = float(share).mul(float(1).sub(arm.mul(0.7)))
      return cosine.add(w).div(w.add(1)).clamp().pow(w.add(1))
    }
    const blue = wrap(fine, spread[2])
    const soft = vec3(
      wrap(broad.mul(0.7).add(fine.mul(0.3)), spread[0]),
      wrap(broad.mul(0.35).add(fine.mul(0.65)), spread[1]),
      blue,
    )
    // Where something covers the skin all around, no light enters beside it.
    const lit = mix(vec3(blue), soft, open.mul(open).mul(0.75).add(0.25))
    // Thin edges let a little of a light behind them through.
    const through = positionViewDirection
      .dot(L.add(normalViewGeometry.mul(0.35)).normalize().negate())
      .clamp()
      .pow(3)
    const down = grazed.mul(broad.add(0.35).div(1.35).clamp()).mul(0.35)
    const result = data.reflectedLight.directDiffuse as T.Node<'vec3'>
    // Skin shines twice: dully all over, and wetly where it is stretched or
    // greasy. The second shine lies on the skin as a film, so it hardly follows
    // the pores: on each of them it would glitter.
    const film = mix(normalViewGeometry, normalView, 0.25).normalize()
    const half = L.add(positionViewDirection).normalize()
    const sharp = mix(0.1, 0.035, this.wet.sub(1).clamp())
    const turn = fine.clamp()
    const peak = film.dot(half).clamp().pow(2).mul(sharp.sub(1)).add(1)
    const shine = data.reflectedLight.directSpecular as T.Node<'vec3'>
    shine.addAssign(
      light
        .mul(sharp.div(peak.mul(peak).mul(Math.PI)))
        .mul(turn)
        .mul(this.wet)
        .mul(gloss)
        .mul(0.062),
    )
    result.addAssign(
      light
        .mul(lit.add(vec3(0.06, 0.014, 0.006).mul(through)).add(down))
        .mul(T.TSL.diffuseContribution)
        .mul(1 / Math.PI),
    )
  }
}
/** Light the material as living skin: soft, warm shadow edges and a low shine. */
export function lightAsSkin(
  mat: T.MeshStandardNodeMaterial,
  guitar: ReturnType<typeof guitarSide>,
  wet: T.Node<'float'>,
) {
  mat.setupLightingModel = () => new SkinLighting(guitar, wet)
  mat.setupSpecular = () => {
    specularColor.assign(vec3(reflectance))
    specularColorBlended.assign(vec3(reflectance))
    // Dry skin is rough all the way down and never turns to a mirror edge-on.
    T.TSL.specularF90.assign(0.45)
  }
  // Light that enters beside a shadow comes out inside it, red first.
  mat.receivedShadowNode = Fn(([shadow]: [T.Node<'float'>]) => {
    const s = float(shadow).clamp()
    return mix(under, vec3(1), vec3(s.pow(0.8), s.pow(0.94), s))
  }) as unknown as typeof mat.receivedShadowNode
}
