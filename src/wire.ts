// A string is often thinner than a pixel. Drawn at its own width it falls
// between the samples and comes apart into dashes. So it never gets thinner than
// a pixel and lets through as much of what is behind it instead. What changes
// across it is averaged over the part that one pixel sees.
import * as T from 'three/webgpu'
import {
  attribute,
  cameraProjectionMatrix,
  cameraViewMatrix,
  clamp,
  cross,
  dot,
  luminance,
  materialColor,
  materialNormal,
  materialOpacity,
  materialRoughness,
  max,
  min,
  mix,
  modelViewMatrix,
  modelWorldMatrix,
  normalGeometry,
  normalViewGeometry,
  normalize,
  positionGeometry,
  screenSize,
  smoothstep,
  sqrt,
  transformNormal,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { nodeSource } from './node-source.ts'

type Num = T.Node<'float'>
type Vec = T.Node<'vec3'>
// The narrowest a string is drawn, in pixels.
const least = 1.3
// Where a part covers only a corner of a pixel, take what it is there and not in
// the middle of the pixel, which it misses.
const within = <N extends T.Node>(node: N) =>
  varying(node as never).setInterpolation(
    T.InterpolationSamplingType.PERSPECTIVE,
    T.InterpolationSamplingMode.CENTROID,
  ) as unknown as N

const grown = modelWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz as unknown as Vec
const view = modelViewMatrix.mul(vec4(positionGeometry, 1))
// The size of a pixel at this depth, in the units of the world.
const pixel = cameraProjectionMatrix
  .mul(view)
  .w.mul(2)
  .div(
    cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y),
  ) as unknown as Num
/** The same for a fragment. */
export const pixelSize = varying(pixel) as unknown as Num
/** Which way a surface faces, in the world. */
export const facing = normalize(
  within(transformNormal(normalGeometry) as unknown as Vec),
) as unknown as Vec

// Half the real width at every vertex, in the units of the mesh.
const real = attribute<'float'>('wide', 'float')
const own = pixel.div(grown.length())
const drawn = max(real, own.mul(least / 2))
/** How much of the drawn width the string really fills. */
export const filled = within(real.div(drawn) as unknown as Num)
const width = varying(real.mul(2).div(own)) as unknown as Num
const position = positionGeometry.add(normalGeometry.mul(drawn.sub(real)))

// How far a wire leans to the side and up for each millimetre along its axis.
const lean = attribute<'vec2'>('lean', 'vec2')
/** Which way a bent wire runs, in the world. */
export const along = normalize(
  modelWorldMatrix.mul(vec4(lean, 1, 0)).xyz,
) as unknown as Vec

/** Room for half the width of a string at each of its vertices. */
export const widths = (count: number, value = 0) =>
  new T.BufferAttribute(new Float32Array(count).fill(value), 1)

const opacity = materialOpacity.mul(filled) as unknown as Num
/** Draws a round wire that runs along its own z axis. */
export function drawWire(mat: T.MeshStandardNodeMaterial, normal: Vec) {
  mat.positionNode = position as unknown as Vec
  // Its shadow keeps the real width.
  mat.castShadowPositionNode = positionGeometry as unknown as Vec
  mat.opacityNode = opacity
  mat.normalNode = normal
  mat.transparent = true
  mat.userData.fine = true
}
const towardView = (n: T.Node<'vec3'>) => cameraViewMatrix.mul(vec4(n, 0)).xyz
const leadNormal = normalize(
  materialNormal.sub(normalViewGeometry).add(towardView(facing)),
) as unknown as Vec
// Its reflections come from all around once it is as thin as a pixel.
const leadRoughness = mix(
  max(materialRoughness, 0.7),
  materialRoughness,
  smoothstep(1, 6, width),
) as unknown as Num
/** The short ends of the strings, straight rods along their own y axis. */
export const leads = /^(leader|slot|tail|afterlength)\./
export function drawLead(mesh: T.Mesh) {
  const { geometry } = mesh
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const { count } = geometry.attributes.position
  geometry.setAttribute('wide', widths(count, (max.x - min.x) / 2))
  const mat = new T.MeshStandardNodeMaterial()
  mat.copy(nodeSource(mesh.material as T.MeshStandardMaterial))
  // As bright as the strings over the neck, which have their own light.
  if (!/^(tail|afterlength)/.test(mesh.name))
    mat.colorNode = mix(
      vec3(luminance(materialColor)),
      materialColor,
      0.68,
    ).mul(0.74)
  mat.normalScale.set(0.35, 0.35)
  drawWire(mat, leadNormal)
  mat.roughnessNode = leadRoughness
  mat.side = T.FrontSide
  mat.shadowSide = T.DoubleSide
  mesh.material = mat
  mesh.renderOrder = 0.5
}

/**
 * The directions a wire faces within one pixel. Close up they are all the same,
 * far away they go from one side of the wire to the other. `relief` is how much
 * of the material's own relief a pixel can still show.
 */
export function round(eye: Vec, count: number, relief: Num) {
  const toward = normalize(eye.sub(along.mul(dot(eye, along))))
  const aside = cross(along, toward)
  const small = smoothstep(4, 8, width).oneMinus()
  const half = min(1, width.max(1e-3).reciprocal()).mul(small)
  const middle = clamp(dot(facing, aside), -1, 1).mul(half.oneMinus())
  const at = (k: number) => {
    const u = middle.add(half.mul(k))
    return toward.mul(sqrt(max(0, u.mul(u).oneMinus()))).add(aside.mul(u))
  }
  // The near half of the tube is its inside, so the material faces inward.
  const inward = (n: T.Node<'vec3'>) => towardView(n).negate()
  // The relief of the material on a surface that is right at the very edge too.
  const close = materialNormal
    .add(normalViewGeometry)
    .mul(relief)
    .add(inward(facing))
  return {
    half: half as unknown as Num,
    normal: normalize(
      mix(normalize(close), inward(at(0)), small),
    ) as unknown as Vec,
    around: (whole: Vec) =>
      Array.from({ length: count }, (_, i) =>
        normalize(mix(whole.negate(), at((2 * i + 1) / count - 1), small)),
      ) as unknown as Vec[],
  }
}
