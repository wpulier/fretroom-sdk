import { kernels } from './kernels.ts'
import * as T from 'three/webgpu'
import { smooth, type Playing } from '../performance.ts'
import {
  Fn,
  If,
  atan,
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
  uniform,
  uniformArray,
  varying,
  dot,
  normalWorld,
  cameraPosition,
  positionWorld,
  normalView,
  normalViewGeometry,
  positionViewDirection,
  positionLocal,
  positionView,
  normalize,
  mix,
  clamp as limit,
} from 'three/tsl'
import { sample } from '../sample.ts'
import { vv, unit } from './math.ts'
import { anatomy } from './bind.ts'
import { guitarSide, lightAsSkin, openness } from './skin-light.ts'
import { rig } from './assets/rig.ts'

// Where each nail sits on its last bone: which way it faces, and its extent
// across the finger and along the bone. The plate is the traced groove.
function plates({ p, id, nail, index, rest }: ReturnType<typeof anatomy>) {
  const point = (i: number) => new T.Vector3().fromArray(p, 3 * i)
  const span = (values: number[]) => {
    const low = Math.min(...values),
      high = Math.max(...values)
    return { middle: (low + high) / 2, half: (high - low) / 2 }
  }
  return rest.map((r, digit) => {
    const own = (i: number) => nail[i] > 127 && id[4 * i] === 3 * digit + 4
    const axis = unit(r[3].clone().sub(r[2]))
    const normal = new T.Vector3()
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t],
        b = index[t + 1],
        c = index[t + 2]
      if (!own(a) || !own(b) || !own(c)) continue
      normal.add(
        point(b)
          .sub(point(a))
          .cross(point(c).sub(point(a))),
      )
    }
    const dorsal = unit(normal.addScaledVector(axis, -normal.dot(axis)))
    const side = dorsal.clone().cross(axis)
    const inside: T.Vector3[] = []
    for (let i = 0; i < nail.length; i++)
      if (own(i)) inside.push(point(i).sub(r[2]))
    const across = span(inside.map((q) => q.dot(side))),
      along = span(inside.map((q) => q.dot(axis)))
    // How far the plate reaches at each place across it, from -1 to 1.
    const ends = new Float32Array(9).fill(-1)
    for (const q of inside) {
      const k = Math.round(
        4 + (4 * (q.dot(side) - across.middle)) / across.half,
      )
      ends[k] = Math.max(ends[k], (q.dot(axis) - along.middle) / along.half)
    }
    return { dorsal, across, along, end: edgeCurve(ends) }
  })
}
// The free edge as a smooth curve across the plate. Least squares, leaving out
// the corners, where the edge turns into the sides.
function edgeCurve(ends: Float32Array) {
  const at = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]
  const mean = (f: (x: number, y: number) => number) =>
    at.reduce((sum, x, k) => sum + f(x, ends[k + 1]), 0) / at.length
  const square = mean((x) => x * x),
    fourth = mean((x) => x ** 4),
    middle = mean((_, y) => y)
  const tilt = mean((x, y) => x * y) / square
  const bow =
    (mean((x, y) => x * x * y) - square * middle) / (fourth - square ** 2)
  return (x: number) => middle - bow * square + tilt * x + bow * x * x
}

// One tile of skin. Red is plain noise. Green is the net of fine lines that
// divides skin into cells, which meet where two cell centres are equally near.
// Blue is how loose skin lies over what is under it, in swells of an eighth of the
// tile and less.
function skinTile() {
  const size = 256,
    cells = 18
  const tile = new Uint8Array(4 * size * size)
  let seed = 17
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    return (seed >>> 24) / 255
  }
  const centres = Float32Array.from({ length: 2 * cells * cells }, random)
  // Even noise with so many swells along each side, as long as the tile is wide.
  const swell = (count: number) => {
    const high = Float32Array.from(
      { length: count * count },
      () => 2 * random() - 1,
    )
    const step = size / count
    const to = new Float32Array(size * size)
    const share = Float32Array.from({ length: step }, (_, i) =>
      smooth(i / step),
    )
    for (let y = 0; y < size; y++) {
      const j = Math.floor(y / step),
        v = share[y % step]
      const row = j * count,
        next = ((j + 1) % count) * count
      for (let x = 0; x < size; x++) {
        const i = Math.floor(x / step),
          u = share[x % step],
          k = (i + 1) % count
        const near = high[row + i] + (high[row + k] - high[row + i]) * u
        const far = high[next + i] + (high[next + k] - high[next + i]) * u
        to[y * size + x] = near + (far - near) * v
      }
    }
    return to
  }
  const [wide, broad, small, least] = [8, 16, 32, 64].map(swell)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x * cells) / size,
        v = (y * cells) / size
      let first = 81,
        second = 81
      for (let j = Math.floor(v) - 1; j < v + 1; j++)
        for (let i = Math.floor(u) - 1; i < u + 1; i++) {
          const k = 2 * (((j + cells) % cells) * cells + ((i + cells) % cells))
          const dx = i + centres[k] - u,
            dy = j + centres[k + 1] - v
          const d = dx * dx + dy * dy
          if (d < first) {
            second = first
            first = d
          } else if (d < second) second = d
        }
      const k = y * size + x,
        at = 4 * k
      tile[at] = 255 * (0.5 + (random() - 0.5) * 0.76)
      tile[at + 1] =
        255 * (1 - smooth((Math.sqrt(second) - Math.sqrt(first)) / 0.3))
      tile[at + 2] =
        127.5 +
        68 * (wide[k] + 0.55 * broad[k] + 0.3 * small[k] + 0.12 * least[k])
    }
  return tile
}

// Veins on the back of the hand, as in bind.ts, where they colour it: places
// across the palm at each distance from the knuckles, in the bind pose.
const veins = [
  [
    [-12, -11],
    [-34, -10],
    [-58, -5],
    [-88, 1],
  ],
  [
    [-14, 9],
    [-36, 13],
    [-56, 12],
    [-88, 17],
  ],
  [
    [-16, 27],
    [-32, 26],
    [-48, 19],
    [-56, 12],
  ],
  [
    [-88, 1],
    [-118, 7],
    [-152, 3],
    [-196, 10],
    [-250, 6],
  ],
  [
    [-100, -17],
    [-132, -23],
    [-170, -17],
    [-215, -21],
    [-260, -15],
  ],
  [
    [-118, 7],
    [-138, -6],
    [-170, -17],
  ],
]
// Where the skin turns down at the side of the wrist, `up` is small and a way
// across it looks short from above.
function veinAt(x: number, y: number, up: number) {
  const wave = 0.9 * Math.sin(0.23 * x)
  let near = Infinity
  for (const path of veins)
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1],
        ux = path[i][0] - ax,
        uy = path[i][1] - ay
      const t = Math.min(
        1,
        Math.max(0, ((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy)),
      )
      const dx = x - ax - t * ux,
        dy = y - ay - t * uy + wave
      near = Math.min(near, dx * dx + dy * dy)
    }
  return Math.exp(-near / (2.3 * up ** 1.5) ** 2)
}

// Everything about the skin that does not move. Both hands wear the same.
const once = <T>(make: () => T) => {
  let made: T | undefined
  return () => (made ??= make())
}
const tile = once(skinTile),
  nailPlates = once(() => plates(anatomy())),
  atRest = once(measure)
/** The pieces of it, each a short step after the last. */
export const skinSteps = [tile, nailPlates, atRest]
function measure() {
  const { n, p, normal, id, weight, rest, nail: nailPlate } = anatomy()
  const uv = new Float32Array(2 * n)
  for (let i = 0; i < n; i++) {
    uv[2 * i] = (p[3 * i] + p[3 * i + 2] * 0.54) / 18
    uv[2 * i + 1] = (p[3 * i + 1] - 0.73 * p[3 * i + 2]) / 18
  }
  // Distances in the undeformed mesh keep fine folds locked to each joint.
  const detail = new Float32Array(n * 4)
  // How far a point is out on its own digit, clear of the skin that joins it to
  // the palm and to the next one. Nothing painted per digit may begin with a step.
  const clear = new Float32Array(n)

  // Expose anatomical ownership for surface picking and diagnostics.
  // Zero denotes the palm or arm. One through five run thumb to pinky.
  const digitId = new Float32Array(n)
  for (let i = 0; i < n; i++)
    digitId[i] = Math.max(0, 1 + Math.floor((id[i * 4] - 2) / 3))
  const tipSpace = new Float32Array(n * 3)
  const nails = nailPlates()
  // The axes of each digit, and those of the plate at its end.
  const axes = rest.map((r, digit) => {
    const tangent = unit(r[3].clone().sub(r[0]))
    // The back of the finger, square to its hinge.
    const lateral = tangent.clone().cross(vv(...rig.hinge[digit][1]))
    const axis = unit(r[3].clone().sub(r[2]))
    const side = unit(nails[digit].dorsal.clone().cross(axis))
    return {
      tangent,
      back: unit(tangent.clone().cross(lateral.clone().cross(tangent))),
      up: unit(lateral.clone().cross(tangent)),
      axis,
      side,
      dorsal: axis.clone().cross(side),
    }
  })
  const point = new T.Vector3(),
    from = new T.Vector3()
  for (let i = 0; i < n; i++) {
    const bone = id[i * 4]
    const digit = Math.floor((bone - 2) / 3)
    detail[4 * i] = detail[4 * i + 2] = -30
    tipSpace[3 * i] = -9
    if (digit < 0) continue
    point.fromArray(p, 3 * i)
    const r = rest[digit],
      { tangent, back, up, axis, side, dorsal } = axes[digit]
    detail[4 * i] = from.copy(point).sub(r[1]).dot(tangent)
    detail[4 * i + 1] = from.dot(up)
    detail[4 * i + 2] = from.copy(point).sub(r[2]).dot(tangent)
    // Limit the fold to dorsal and volar skin. A circumferential
    // crease around an extended thumb reads as a separate segment.
    let own = 0,
      all = 0
    for (let k = 4 * i; k < 4 * i + 4; k++) {
      all += weight[k]
      if (Math.floor((id[k] - 2) / 3) === digit) own += weight[k]
    }
    const held = smooth((own / all - 0.6) / 0.4)
    clear[i] = held * smooth((detail[4 * i] + (digit ? 24 : 0)) / 14)
    detail[4 * i + 3] = digit
      ? 1
      : held * (0.24 + 0.52 * smooth((Math.abs(from.dot(back)) - 2) / 6))
    if (bone !== digit * 3 + 4) continue
    const nail = nails[digit]
    tipSpace[3 * i] = (from.dot(axis) - nail.along.middle) / nail.along.half
    tipSpace[3 * i + 1] =
      (from.dot(side) - nail.across.middle) / nail.across.half
    tipSpace[3 * i + 2] = from.dot(dorsal)
    // The white tip follows the end of the plate, which is cut a little askew.
    const y = Math.min(1, Math.max(-1, tipSpace[3 * i + 1]))
    tipSpace[3 * i] +=
      (0.96 - 0.12 * y * y - nail.end(y)) *
      smooth((tipSpace[3 * i] + 0.2) / 0.9)
  }
  const details = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) details[i * 4 + j] = tipSpace[3 * i + j]
    details[4 * i + 3] = nailPlate[i] / 255
  }
  const place = new Float32Array(4 * n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) place[4 * i + j] = p[3 * i + j]
    const back = smooth((normal[3 * i + 2] - 0.35) / 0.4)
    if (back)
      place[4 * i + 3] =
        back * veinAt(p[3 * i], p[3 * i + 1], normal[3 * i + 2])
  }
  const weights = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const x = normal[3 * i] ** 2,
      y = normal[3 * i + 1] ** 2,
      z = normal[3 * i + 2] ** 2
    const norm = Math.hypot(x, y, z) || 1
    weights[4 * i] = z / norm
    weights[4 * i + 1] = x / norm
    weights[4 * i + 2] = clear[i]
    weights[4 * i + 3] = normal[3 * i + 2]
  }
  return { uv, digitId, details, detail, normal, place, weights }
}

export function skin(right = false) {
  const { n, p, index } = anatomy()
  const own = atRest()
  const g = new T.BufferGeometry()
  g.setAttribute(
    'position',
    new T.BufferAttribute(p.slice(), 3).setUsage(T.DynamicDrawUsage),
  )
  g.setAttribute('color', new T.BufferAttribute(new Float32Array(3 * n), 3))
  g.setAttribute('uv', new T.BufferAttribute(own.uv, 2))
  g.setIndex(new T.BufferAttribute(index, 1))
  const pores = new T.DataTexture(tile(), 256, 256)
  pores.wrapS = pores.wrapT = T.RepeatWrapping
  pores.magFilter = T.LinearFilter
  pores.minFilter = T.LinearMipmapLinearFilter
  pores.generateMipmaps = true
  pores.needsUpdate = true
  g.setAttribute('digitId', new T.BufferAttribute(own.digitId, 1))
  g.setAttribute('tipSpace', new T.BufferAttribute(own.details, 4))
  g.setAttribute('anatomy', new T.BufferAttribute(own.detail, 4))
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
  const plateMask = tip.w
  // Distance along the last bone, whichever way the digit is measured.
  const reach = tip.x.mul(0.21).add(0.84)
  const nx = tip.x,
    ny = tip.y
  const nail = smoothstep(0.3, 0.7, plateMask)
  // The fold of skin around the root and sides of the plate.
  const cuticle = plateMask
    .mul(float(1).sub(plateMask))
    .mul(4)
    .mul(float(1).sub(smoothstep(0.72, 0.98, nx)))
  // Short, rounded plates leave a small lip of fingertip above the string.
  const rimAt = nx.add(ny.pow2().mul(0.05)).add(sin(ny.mul(7)).mul(0.012))
  // Each of the ten nails is a little different from the others, always in the
  // same way: how it was cut, its colour, its ridges.
  const digit = attribute('digitId', 'float')
  const each = digit.add(right ? 5.3 : 0)
  const ofEach = (k: number) => sin(each.mul(k))
  const cut = () => thumb.select(0.79, 0.86).sub(ofEach(3.1).mul(0.045))
  const edgeWhite = () => smoothstep(cut(), cut().add(0.04), rimAt)
  // The half-moon is plain on the thumb and is gone by the ring finger.
  const crescent = () =>
    float(1)
      .sub(
        smoothstep(
          -0.7,
          -0.58,
          nx.add(ny.pow2().mul(0.8)).add(ofEach(2.2).mul(0.09)),
        ),
      )
      .mul(float(1.3).sub(digit.mul(0.32)).clamp())
  // The bind-space projections cover one another around the sides
  // of the fingers, where a single planar texture stretches into lines.
  // A tangent projection of the noise becomes a visible grid on a
  // flat patch of skin. Weight each projection by the bind normal and
  // rotate the octaves independently. No camera-dependent texture swim.
  g.setAttribute('normal', new T.BufferAttribute(own.normal.slice(), 3))
  g.setAttribute('skinCoord', new T.BufferAttribute(own.place, 4))
  g.setAttribute('coverage', new T.BufferAttribute(own.weights, 4))
  const coverage = attribute('coverage', 'vec4')
  // The back of the hand, as against the palm side.
  const dorsal = smoothstep(-0.15, 0.4, coverage.w)
  const surface = attribute('skinCoord', 'vec4').xyz.div(18)
  // Veins stand a little proud of the back of the hand.
  const vein = attribute('skinCoord', 'vec4').w
  // Four cords fan out from the wrist to the big knuckles, one for each finger.
  // A lifted finger pulls its own tight, a bent one lets it sink in.
  const palmX = attribute('skinCoord', 'vec4').x,
    palmY = attribute('skinCoord', 'vec4').y
  const lift = uniform(new T.Vector4(0.5, 0.5, 0.5, 0.5))
  const course = vec4(-22.8, -0.6, 18.6, 36)
    .add(palmX.mul(vec4(-0.311, -0.107, 0.13, 0.28)))
    .add(palmX.mul(palmX).mul(vec4(-0.00112, -0.00092, 0.0004, 0)))
  const beside = palmY.sub(course)
  const onBack = smoothstep(0.25, 0.65, coverage.w)
  const reachOfCord = smoothstep(6, -16, palmX).mul(smoothstep(-96, -52, palmX))
  const cord = exp(beside.div(2.7).pow2().negate())
    .dot(lift)
    .mul(reachOfCord)
    .mul(onBack)
  // The big knuckles themselves.
  const heads = exp(
    beside
      .pow2()
      .add(palmX.sub(vec4(-1, 3, -2, -5)).pow2())
      .div(-70),
  )
    .dot(vec4(1))
    .mul(onBack)
  // The squares of the three shares add up to one.
  const third = float(1).sub(coverage.xy.dot(coverage.xy)).max(0).sqrt()
  const project = (frequency: number, from = surface) => {
    const q = from.mul(frequency)
    const theta = frequency * 37.5 + 0.46
    const uv = (a: typeof q.xy, k: number) => {
      const c = Math.cos(theta + k),
        s = Math.sin(theta + k)
      return sample(pores, a.mul(c).add(a.yx.mul(vec2(-s, s))))
    }
    return uv(q.xy, 0)
      .mul(coverage.x)
      .add(uv(q.yz, 0.8).mul(coverage.y))
      .add(uv(q.zx, 1.6).mul(third))
  }
  const skinSample = (frequency: number, from = surface) =>
    project(frequency, from).r.sub(0.5).mul(0.92)
  const weave = project(2.3)
  const speck = weave.r.sub(0.5).mul(0.92)
  // Fine lines all over the back of the hand, fading out on the pads.
  const under = project(0.185)
  // They are plain in one place and hardly there in the next.
  const cells = weave.g
    .mul(dorsal.mul(0.75).add(0.25))
    .mul(smoothstep(0.3, 0.72, under.b).mul(1.1).add(0.3))
  const grain = under.r.sub(0.5).mul(0.92)
  // Over the back of the hand the skin lies loose on cords and veins. They run
  // from the wrist to the fingers, a few millimetres wide, and break up the light.
  const loose = onBack.mul(smoothstep(8, -16, palmX))
  const fan = palmX.mul(0.005).add(1).clamp(0.6, 1.1)
  const middle = info.x
    .lessThan(info.z.abs())
    .and(info.x.greaterThan(info.z.abs().negate()))
  const joint = middle.select(info.x, info.z)
  // Lines and grain gather where skin folds and unfolds all day. Between the joints
  // and on the back of the hand it is smoother.
  const worn = exp(joint.mul(0.11).pow2().negate())
    .mul(smoothstep(0.24, 0.9, info.w))
    .mul(0.45)
    .add(0.55)
  const net = project(0.5)
  const lines = net.g.mul(dorsal.mul(0.8).add(0.2))
  // Small spots of a few millimetres, more or less of the colour of blood.
  const mottle = net.b.sub(0.5)
  const swells = under.b.add(net.b).sub(1).mul(0.7),
    strings = sample(
      pores,
      vec2(palmX.mul(0.0035), palmY.sub(7).div(fan).mul(0.0105)),
    )
      .b.sub(0.5)
      .mul(loose)
  // Bending a joint stretches the skin over it smooth. The last joint of a
  // finger has thinner folds than the middle one.
  const bends = uniformArray(
    Array.from({ length: 6 }, () => new T.Vector3()),
    'vec3',
  )
  // The slowest of these changes less than the mesh does from corner to corner.
  const held = bends.element(
    attribute('digitId', 'float').add(0.5).toInt(),
  ) as unknown as T.Node<'vec3'>
  // Pressing drives the blood out of the front of the tip, which turns pale, and
  // holds it up behind that.
  const drained = smoothstep(-0.25, 0.45, nx)
    .sub(smoothstep(-0.15, -0.55, nx).mul(smoothstep(-2.4, -1.4, nx)))
    .mul(held.z)
  // Blotches of half a centimetre to two.
  const blotches = skinSample(0.032)
    .mul(0.4)
    .add(skinSample(0.012))
    .add(skinSample(0.006).mul(0.6))
  const slow = varying(vec4(held.xy, drained, blotches))
  const bent = slow.xy,
    pale = slow.z.max(0),
    flushed = slow.z.min(0),
    flesh = slow.w
  // The capillaries and folds move with the bind-space surface. Break
  // up the nail margin and separate the highlights from the dry skin.
  // No two joints fold alike.
  const phase = attribute('digitId', 'float')
    .mul(4.1)
    .add(middle.select(0, 2.3))
  const along = joint
    .add(sin(info.y.mul(0.46).add(phase)).mul(0.3))
    .add(sin(info.y.mul(1.13).add(phase.mul(1.7))).mul(0.1))
    .add(info.y.pow2().mul(0.013))
    .add(grain.mul(0.21))
  // A line thinner than a pixel would break up into dots. It grows wider and
  // fainter instead.
  const footprint = along.fwidth().max(0.001)
  const line = (off: T.Node<'float'>, width: T.Node<'float'>) => {
    const drawn = float(0.6).div(footprint).min(width)
    return exp(off.mul(drawn).pow2().negate()).mul(drawn.div(width))
  }
  const thumbFold = uniform(0.72)
  // A bent joint stretches the skin on its back smooth and folds it on the inside.
  const bend = middle.select(bent.x, bent.y)
  // Even so a good part of the lines stays, most of all on the short last joint.
  const slack = float(1).sub(middle.select(bent.x.mul(0.15), bent.y.mul(0.3))),
    closed = bend.mul(0.75).add(0.25)
  const fold = exp(joint.mul(0.183).pow2().negate()).mul(
    smoothstep(0.91, 1, info.w).add(
      smoothstep(0.24, 0.76, info.w)
        .mul(float(1).sub(smoothstep(0.8, 0.91, info.w)))
        .mul(thumbFold),
    ),
  )
  // Hair grows along the arm. There the noise is wrapped around the arm once and
  // drawn out into strands, which lean toward the little finger and never quite
  // lie side by side.
  const down = palmX.add(66).min(0)
  const round = atan(
    palmY.sub(8),
    attribute('skinCoord', 'vec4').z.add(12),
  ).mul(28)
  const sway = sin(palmX.mul(0.07).add(round.mul(0.09))).mul(1.4)
  const strands = vec2(
    palmX.sub(down.mul(0.97)),
    round.add(down.mul(0.2)).add(sway),
  ).mul(0.03)
  const fine = sample(pores, strands).r.sub(0.5).mul(0.92)
  const hair = smoothstep(0.08, 0.3, fine)
    .mul(smoothstep(-8, -40, down))
    .mul(dorsal)
  const lateral = info.y
  // Over a joint the skin lies in many fine folds. They run across the finger
  // and draw together at its sides, and each fades in and out along its length.
  const pinch = float(1).sub(lateral.div(12.5).pow2()).max(0.3).sqrt()
  const folds = (spacing: number, width: number, shift: number) => {
    const v = along.div(pinch).div(spacing).add(shift)
    const off = v.sub(v.round()).mul(spacing)
    const strong = smoothstep(
      -0.75,
      0.5,
      sin(v.round().mul(2.4).add(phase)).add(
        sin(lateral.mul(0.5).add(v.round().mul(1.9))).mul(0.6),
      ),
    )
    return exp(off.mul(width).pow2().negate()).mul(strong)
  }
  // A few of them are deep. Those run unbroken from side to side, each on a way
  // of its own, nearer together and shallower toward their ends.
  const chance = phase.mul(vec4(0.37, 0.71, 0.23, 0.59)).fract()
  const ways = vec4(-3.7, -1.4, 0.7, 3.1)
    .add(chance.mul(0.8))
    .add(
      sin(
        lateral
          .mul(vec4(0.31, 0.43, 0.37, 0.29))
          .add(phase.mul(vec4(1, 1.9, 2.7, 0.6))),
      ).mul(0.5),
    )
    .mul(pinch)
  const deep = () =>
    exp(along.sub(ways).mul(2.9).pow2().negate())
      .mul(chance.yzwx.mul(0.7).add(0.3))
      .dot(vec4(0.6, 1, 0.85, 0.5))
      .mul(thumb.and(middle).select(0, 1))
      .mul(smoothstep(12, 6, lateral.abs()))
  const back = () =>
    deep()
      .add(folds(0.83, 4.4, 0).mul(0.22))
      .mul(exp(joint.mul(0.17).pow2().negate()))
  // On the palm side a joint closes along two deep lines. Toward the sides of the
  // finger they grow thin and run out.
  const runOut = smoothstep(-0.8, -0.3, coverage.w)
  const front = () =>
    line(along.sub(0.9), runOut.mul(2.6).add(2.6)).add(
      line(
        along.add(1.2).add(sin(lateral.mul(0.8))),
        runOut.mul(3.4).add(3.4),
      ).mul(0.6),
    )
  const dry = float(1).sub(nail)
  // Most of the skin lies far from any joint and is spared these sums.
  const creases = Fn(() => {
    const both = vec2(0).toVar()
    If(joint.abs().lessThan(13).and(fold.greaterThan(0.004)), () => {
      both.assign(
        vec2(
          back().mul(dorsal).mul(slack).mul(dry),
          // Closed upon itself the skin is dark in the fold, with no light on its sides.
          front().mul(float(1).sub(runOut).pow(1.5)).mul(closed),
        ).mul(fold),
      )
    })
    return both
  })().toVar()
  const crease = creases.x,
    inside = creases.y
  // Bent, the skin over a joint is drawn thin across the two ends of the bone.
  const bone = middle
    .select(bent.x, bent.y.mul(0.5))
    .mul(dorsal)
    .mul(dry)
    .mul(smoothstep(0.3, 0.9, info.w))
  // It is pale there, for the bone presses the blood aside.
  const knuckle = exp(
    middle
      .select(joint.add(3).mul(0.115), joint.add(0.6).mul(0.17))
      .pow2()
      .negate(),
  )
    .mul(exp(lateral.mul(0.15).pow2().negate()))
    .mul(bone)
  const ends = exp(lateral.abs().sub(4.4).mul(0.42).pow2().negate())
    .mul(exp(joint.add(0.8).mul(0.27).pow2().negate()))
    .mul(bone)
  const epidermis = float(1)
    .add(speck.mul(0.05))
    .sub(cells.mul(worn).mul(0.07))
    .add(fine.mul(0.097))
    .add(grain.mul(0.091))
    // Skin full of blood is darker as well as redder, and pale skin lighter.
    .sub(flesh.mul(0.07))
    // A wide lamp and a pale room leave little of the shade of so low a relief.
    .add(swells.mul(0.16))
    .sub(mottle.mul(0.12))
    .add(strings.mul(0.15))
    .sub(lines.mul(0.035))
  // Blood is what varies under the skin. More of it takes green and blue out of
  // the light and leaves red alone, so patches turn pink or pale, never grey.
  // The distal pad is warmer than the nail fold. Fade the fine
  // ridges when the projected spacing falls below a pixel.
  const pad = smoothstep(0.33, 0.89, reach).mul(
    smoothstep(-2.6, 1.3, tip.z.negate()),
  )
  const loop = reach.sub(0.83).mul(24)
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
  // How ruddy the joints are, which differs from finger to finger and in patches.
  const ruddy = sin(palmY.mul(0.21).add(1.3))
    .mul(0.25)
    .add(0.4)
    .add(grain.mul(0.9))
    .add(flesh.mul(1.7))
    .clamp(0, 1.2)
  const spared = float(1)
    .sub(knuckle.mul(middle.select(0.7, 0.25)))
    .mul(float(1).sub(middle.select(bent.x.mul(0.6), 0)))
  const skinTone = vec3(1.18, 1.415, 1.485)
    .sub(vec3(0.12, 0.055, -0.01).mul(vein))
    .sub(vec3(0.3, 0.32, 0.26).mul(hair))
    .sub(vec3(0, 0.15, 0.125).mul(heads).mul(ruddy))
    .sub(vec3(0.03, 0.2, 0.15).mul(fold).mul(ruddy).mul(spared))
    // Blood gathers over the middle joint of a finger.
    .sub(
      vec3(0.01, 0.035, 0.03)
        .mul(fold)
        .mul(middle.select(1, 0.3))
        .mul(dorsal)
        .mul(ruddy)
        .mul(spared),
    )
    // The bottom of a fold is dark and has the colour of blood.
    .sub(vec3(0.17, 0.3, 0.29).mul(crease))
    // Brown, with the red the skin around it has, not a cut.
    .sub(vec3(0.54, 0.6, 0.56).mul(inside))
    .add(vec3(0.03, 0.2, 0.19).mul(pale))
    .add(vec3(0.02, 0.13, 0.1).mul(flushed))
    // Drawn flat by a bent end joint, the fold over the root has no shadow side.
    .sub(
      vec3(0.16, 0.26, 0.25)
        .mul(cuticle)
        .mul(float(1).sub(bent.y.mul(0.8).mul(smoothstep(0.2, -0.7, nx)))),
    )
    .add(vec3(0.03, 0.1, 0.08).mul(knuckle).mul(middle.select(1, 0.3)))
    .add(vec3(0.03, 0.1, 0.08).mul(ends))
    .add(
      vec3(0.03, -0.3, -0.235)
        .mul(flesh)
        .mul(float(1).sub(onBack.mul(0.3))),
    )
    // Thicker skin looks yellower.
    .add(vec3(0.05, 0.05, -0.1).mul(swells))
    .add(vec3(0.07, -0.13, -0.24).mul(mottle))
    .add(vec3(0.02, -0.14, -0.1).mul(grain))
    .add(vec3(0.06, -0.02, 0.025).mul(pad))
    // The end of a finger is full of blood, most of all around the nail.
    .sub(
      vec3(0.02, 0.2, 0.15)
        .mul(smoothstep(0.42, 0.86, reach))
        .mul(float(1).sub(pale.mul(0.7))),
    )
    .add(ridges.mul(0.013))
  // Fine ridges along the nail, unevenly far apart.
  const striae = () =>
    sin(ny.mul(ofEach(1.9).mul(11).add(58)).add(nx.mul(0.47)).add(each.mul(5)))
      .mul(
        sin(ny.mul(ofEach(2.7).mul(8).add(19)).add(each.mul(2.1)))
          .mul(0.5)
          .add(0.5),
      )
      .mul(ofEach(4.3).mul(0.45).add(0.55))
  // A pale band here and there, and on some a white fleck that grows out with it.
  const bands = () => sin(ny.mul(3.3).add(each.mul(4.1))).mul(ofEach(3.7))
  const fleck = () =>
    exp(
      ny
        .sub(ofEach(5.9).mul(0.5))
        .mul(7)
        .pow2()
        .add(nx.sub(ofEach(7.3).mul(0.4)).mul(5).pow2())
        .negate(),
    ).mul(smoothstep(0.2, 0.7, ofEach(8.9)))
  // Break up the keratin edge. Nails remain anchored to their distal
  // bone, with a curved highlight and a soft, translucent root.
  // No two nails have quite the same colour.
  const keratin = () =>
    vec3(1.18, 1.11, 1.15)
      .add(vec3(0.02, 0.09, 0.07).mul(ofEach(2.4)))
      .add(vec3(0.02, 0.05, 0.045).mul(bands()))
      .add(vec3(0.05, 0.2, 0.19).mul(fleck()))
      .add(vec3(0, -0.16, -0.1).mul(flesh))
      .add(vec3(0.035, 0.19, 0.18).mul(crescent()))
      .add(vec3(0.2, 0.78, 0.74).mul(edgeWhite()))
      .add(vec3(0.02, 0.17, 0.12).mul(flushed))
      .add(vec3(0.07, 0.17, 0.16).mul(pale))
      // Thin at the sides, where it runs in under the skin.
      .sub(vec3(0.08, 0.18, 0.16).mul(smoothstep(0.8, 1.05, ny.abs())))
  // The colour of the plate, and its ridges.
  const plate = Fn(() => {
    const seen = vec4(1, 1, 1, 0).toVar()
    If(nail.greaterThan(0), () => {
      const ridge = striae().toVar()
      seen.assign(vec4(keratin().add(ridge.mul(0.022)), ridge))
    })
    return seen
  })().toVar()
  const shade = skinTone
    .mul(dry)
    .add(plate.xyz.mul(nail))
    .mul(epidermis.sub(epidermis.sub(1).mul(nail).mul(0.89)))
  // Skin relief in local millimetres, filtered by the footprint of a pixel.
  // Use the slope of the height field on the deformed mesh so creases
  // scatter light across a joint, and the nail plate catches a softer strip.
  const height = speck
    .mul(0.01)
    .add(fine.mul(0.036))
    .add(grain.mul(0.036))
    .sub(cells.mul(worn).mul(0.044))
    .add(vein.mul(0.42))
    .add(cord.mul(1.15))
    .add(swells.mul(loose.mul(0.35).add(0.2)))
    .add(strings.mul(2.2))
    .sub(lines.mul(worn).mul(0.02))
    .mul(dry)
    .add(ridges.mul(0.006))
    .sub(crease.mul(0.28))
    .add(ends.mul(0.42))
  const dx = positionView.dFdx(),
    dy = positionView.dFdy()
  const rx = dy.cross(normalView),
    ry = normalView.cross(dx)
  const det = dx.dot(rx)
  const slope = rx
    .mul(height.dFdx())
    .add(ry.mul(height.dFdy()))
    .mul(det.sign().div(det.abs().max(0.0005)))
  // The model itself has the curve of the plate and the lip around it. There a
  // single pixel can span the step between them, and relief on it would flash.
  const plain = float(1).sub(smoothstep(0, 0.05, plateMask))
  mat.normalNode = normalize(
    normalView.sub(slope.mul(plain).div(slope.length().mul(1.4).max(1))),
  )
  const guitar = guitarSide(right ? -1 : 1)
  // Where the skin is stretched over bone or folds around a nail it is smooth
  // and a little greasy, in patches. Nails are smoother still.
  const patches = smoothstep(
    -0.16,
    0.18,
    swells.add(strings).add(flesh.mul(0.3)),
  )
  const wet = float(0.1)
    .add(heads.mul(1.2))
    .add(
      exp(joint.mul(0.2).pow2().add(lateral.mul(0.15).pow2()).negate())
        .mul(info.w)
        .mul(dorsal)
        .mul(0.25),
    )
    .add(cuticle.mul(0.9))
    .add(pad.mul(0.25))
    .clamp()
    .mul(patches.mul(0.75).add(0.25))
    .mul(float(1).sub(cells.mul(0.25)))
    .mul(dry)
    .add(nail.mul(plate.w.mul(0.12).add(ofEach(6.1).mul(0.06)).add(0.42)))
    .mul(openness) as unknown as T.Node<'float'>
  const eye = normalize(cameraPosition.sub(positionWorld))
  const edge = float(1)
    .sub(limit(dot(eye, normalWorld), 0, 1))
    .pow(3)
  const rim = vec3(0.015, 0.008, 0.005).mul(edge).mul(dry).mul(openness.pow(3))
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
        .mul(openness.pow(3))
        .mul(float(1).sub(limit(output.r, 0, 1))),
    )
  // A thin film of grease shines on the skin between the pores, not in them.
  mat.roughnessNode = float(0.55)
    .sub(nail.mul(0.21))
    .add(grain.mul(0.21).add(cells.mul(0.08)).mul(dry))
    .add(crease.mul(0.3))
    .add(inside.mul(0.3))
  // Two fingers that touch are parted by a thin dark line, where both turn away
  // from the eye. The corners of the mesh lie too far apart to hold it. Skin joins
  // the roots of the fingers, so there is none there.
  const aside = float(1)
    .sub(normalViewGeometry.dot(positionViewDirection).clamp())
    .pow(3)
  const close = smoothstep(
    0.8,
    0.4,
    attribute('color', 'vec3').b.div(0.19),
  ).mul(coverage.z)
  const seam = vec3(1).sub(
    vec3(0.72, 0.84, 0.86).mul(aside.mul(close).mul(2.3).min(1)),
  )
  const lit = body.mul(shadeAtContact).mul(guitar.under).mul(seam).toVar()
  // Neutral tone mapping takes the weakest colour out of anything dark, which
  // turns skin orange in the shade and nails violet. Put back most of it.
  const weakest = lit.r.min(lit.g).min(lit.b).max(0)
  // Without a player to belong to, the arm is lost toward the elbow, not cut off.
  const alone = uniform(0)
  let elbow = 0
  for (let i = 0; i < own.place.length; i += 4)
    elbow = Math.min(elbow, own.place[i])
  const seen = mix(float(1), smoothstep(elbow + 8, elbow + 78, palmX), alone)
  mat.outputNode = vec4(
    lit.add(weakest.mul(0.11).sqrt().sub(weakest).max(0)),
    output.a.mul(seen),
  )
  mat.maskShadowNode = seen.greaterThan(0.5)
  lightAsSkin(mat, guitar, wet)
  const mesh = new T.Mesh(g, mat)
  mesh.userData.guitar = guitar
  mesh.userData.alone = alone
  mesh.userData.pores = pores
  mesh.userData.thumbFold = thumbFold
  mesh.userData.bends = bends
  mesh.userData.lift = lift.value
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
  const fast = kernels()
  if (fast && index === anatomy().index && dst instanceof Float32Array && ns instanceof Float32Array) {
    fast.normals(dst, ns)
    normalAttr.needsUpdate = true
    return normalAttr
  }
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
  const mat = mesh.material
  mesh.userData.guitar.set(o)
  mat.color.set(o.rig?.skin ?? '#ffffff')
  mat.opacity = o.rig?.opacity ?? 1
  mesh.userData.alone.value = +!o.rig?.body?.visible
  // The arm of a hand without a player fades out. With one the skin is as solid as
  // cloth, but it stays the same material, which would take a while to make again.
  const faint = mat.opacity < 1
  if (!mat.transparent || mat.depthWrite === faint) {
    mat.transparent = true
    mat.depthWrite = !faint
    mat.needsUpdate = true
  }
  mesh.castShadow = mat.opacity > 0.65
}
