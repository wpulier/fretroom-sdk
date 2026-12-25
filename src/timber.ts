import * as T from 'three/webgpu'
import {
  bitangentView,
  tangentView,
  normalViewGeometry,
  positionViewDirection,
  normalize,
  dot,
  exp,
  refract,
  texture,
  vec3,
  float,
  mix,
} from 'three/tsl'
import { nodeSource } from './node-source.ts'

// Gaussian width and the fraction of the diffuse response scattered by the
// grain. These are artistic fits for each cut. All angles are local to the UV
// frame, including on the bent sides and the cross-grain bridge.
const species: Record<string, [number, number]> = {
  acoustic: [0.206, 0.285],
  electric: [0.163, 0.39],
  sapele: [0.195, 0.38],
  sides: [0.215, 0.25],
  'neck-acoustic': [0.24, 0.19],
  'neck-electric': [0.21, 0.172],
  veneer: [0.18, 0.23],
  jacaranda: [0.27, 0.13],
}
type DirectArgs = Parameters<T.PhysicalLightingModel['direct']>

type Indirect = Parameters<T.PhysicalLightingModel['indirectSpecular']>[0]

// Three adds all the light of the surroundings in one step, mirrored or not.
function dim(
  model: T.PhysicalLightingModel,
  builder: Indirect,
  mirror: T.Node<'vec3'>,
  room?: T.Node<'vec3'>,
) {
  const { reflectedLight } = builder.context as {
    reflectedLight: {
      indirectSpecular: T.Node<'vec3'>
      indirectDiffuse: T.Node<'vec3'>
    }
  }
  reflectedLight.indirectSpecular.mulAssign(mirror)
  if (room) reflectedLight.indirectDiffuse.mulAssign(room)
  const { clearcoatSpecularIndirect: film } = model as unknown as {
    clearcoatSpecularIndirect: T.Node<'vec3'> | null
  }
  film?.mulAssign(mirror)
}
/** Lacquer, plastic and metal that reflect the hand above them. */
export class GlossLighting extends T.PhysicalLightingModel {
  constructor(
    private mirror: T.Node<'vec3'>,
    film: boolean,
    private room: T.Node<'vec3'>,
  ) {
    super(film)
  }
  override indirectSpecular(builder: Indirect) {
    super.indirectSpecular(builder)
    dim(this, builder, this.mirror, this.room)
  }
}

// A real-time approximation to fiber scattering in finished wood. A bundle
// reflects on a cone: the refracted incoming and outgoing rays should have
// equal longitudinal components. Weight only this light's diffuse share.
// Shadow visibility, color, Fresnel, the interface lobe and the outer clear
// film remain Three.js lighting terms. No radiance is added in the dark.
class TimberLighting extends T.PhysicalLightingModel {
  constructor(
    private map: T.Texture,
    private width: number,
    private amount: number,
    private mirror?: T.Node<'vec3'>,
    private calm: T.Node<'float'> = float(1),
    private room?: T.Node<'vec3'>,
  ) {
    super(true)
  }
  // What stands close to the lacquer takes its place in the reflection.
  override indirectSpecular(builder: Indirect) {
    super.indirectSpecular(builder)
    if (this.mirror) dim(this, builder, this.mirror, this.room)
  }
  override direct(data: DirectArgs[0], builder: DirectArgs[1]) {
    const contribution = vec3(0).toVar()
    super.direct(
      {
        ...data,
        reflectedLight: { ...data.reflectedLight, directDiffuse: contribution },
      },
      builder,
    )
    const sample = texture(this.map)
    const slope = sample.b.sub(128 / 255).mul(255 / 593)
    const tilt = sample.r.sub(128 / 255).mul(255 / 393)
    const N = normalViewGeometry
    const u = normalize(tangentView)
    const v = normalize(bitangentView as unknown as T.Node<'vec3'>)
    const fiber = normalize(v.add(u.mul(slope)).add(N.mul(tilt)))
    const incoming = refract(
      (data.lightDirection as T.Node<'vec3'>).negate(),
      N,
      float(1 / 1.47),
    )
    const outgoing = refract(positionViewDirection.negate(), N, float(1 / 1.47))
    const axial = dot(incoming.add(outgoing), fiber)
    const spread = sample.g.sub(0.42).mul(0.21).add(this.width)
    const peak = exp(axial.div(spread).pow2().negate())
    const strength = float(this.amount)
      .mul(this.calm)
      .mul(float(1).sub(sample.g.mul(0.39)))
    const response = mix(float(1), peak.div(spread.mul(1.56)), strength)
    const result = data.reflectedLight.directDiffuse as T.Node<'vec3'>
    result.addAssign(contribution.mul(response))
  }
}

export function woodMaterial(
  base: T.MeshStandardMaterial,
  mirror?: T.Node<'vec3'>,
  /** How much of the figure in maple shows, from none to all of it. */
  calm?: T.Node<'float'>,
  /** The light that the room gives back from all sides, against the studio's. */
  room?: T.Node<'vec3'>,
) {
  const stock = base.userData.stock as string
  const preset = species[stock]
  if (
    !preset ||
    !base.map ||
    !base.normalMap ||
    !base.roughnessMap ||
    !(base as T.MeshPhysicalMaterial).isMeshPhysicalMaterial
  )
    throw Error('Incomplete wood surface ' + base.name)
  for (const t of [base.map, base.normalMap, base.roughnessMap]) {
    if (t && t.anisotropy !== 4) {
      t.anisotropy = 4
      t.needsUpdate = true
    }
  }
  const mat = new T.MeshPhysicalNodeMaterial()
  mat.copy(nodeSource(base))
  const [width, amount] = preset
  mat.setupLightingModel = () =>
    new TimberLighting(
      base.roughnessMap!,
      width,
      amount,
      mirror,
      stock.endsWith('electric') ? calm : undefined,
      room,
    )
  return mat
}
