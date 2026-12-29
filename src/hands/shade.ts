import { kernels } from './kernels.ts'
import * as T from 'three/webgpu'
import {
  digits,
  smooth,
  type HandReport,
  type Playing,
} from '../performance.ts'
import { master } from './master.ts'
import { anatomy } from './bind.ts'
import { askFor, laid, shaded } from './flesh.ts'
import {
  bars,
  bounces,
  computeFor,
  facing,
  palmBar,
  rootBends,
  thumbRoot,
  warmth,
} from './compute.ts'
import { finishSkin, skinNormals, type skin } from './skin.ts'

type Mesh = ReturnType<typeof skin>
export type Segment = {
  pivot: T.Vector3
  line: T.Vector3
  inv: number
  radius: number
}
// Segments of the skeleton shade the skin next to them.
export function segments(fingers: HandReport['fingers']): Segment[] {
  return digits.flatMap((d) => {
    const nodes = fingers[d].map((v) => new T.Vector3(...v))
    return nodes.slice(0, 3).map((pivot, j) => {
      const line = nodes[j + 1].clone().sub(pivot)
      const radius =
        (d === 'thumb' ? [14, 10, 9] : [9.9, 8.35, 7.4])[j] *
        (d === 'pinky' ? 0.78 : d === 'ring' ? 0.96 : 1)
      return { pivot, line, inv: 1 / (line.lengthSq() || 1), radius }
    })
  })
}
// Eight numbers for each vertex: its place, how much light the contact takes,
// its place in the bind pose, and its digit. The fraction of the digit is how
// much blood the contact has pressed out.
export function surface(mesh: Mesh, transient = false): Float32Array {
  return (
    computeFor(mesh)?.source ??
    (transient ? kernels()?.scratch : undefined) ??
    (mesh.userData.surface ??= new Float32Array(8 * anatomy().n))
  )
}
const cubic = bounces.flat()
const bounce = (c: number, v: number) => {
  const bright =
    ((v * cubic[3 * c] + cubic[3 * c + 1]) * v + cubic[3 * c + 2]) * v
  return bright > v ? bright : v
}
// The bars that shade the skin as plain numbers, eight each: three for every digit,
// then the palm. Around each group a ball, which most skin faces away from.
const spine = new Float64Array(16 * 8)
const balls = new Float64Array(6 * 4)
// How much each group counts for the skin of the palm and then of each digit.
const shares = [-1, 0, 1, 2, 3, 4].flatMap((digit) =>
  [0, 1, 2, 3, 4, 5].map((g) => {
    if (g === 5) return digit < 0 ? 0 : bars.palm.share
    if (digit < 0) return g ? bars.fingerOnPalm : bars.thumbOnPalm
    if (g !== digit) return bars.other
    return g ? bars.own : bars.thumbOwn
  }),
)
function lay(near: Segment[]) {
  near.forEach(({ pivot, line, inv, radius }, j) => {
    const short = Math.sqrt(inv)
    const thick = (j < 3 ? bars.thumb : bars.finger)[j % 3]
    pivot.toArray(spine, 8 * j)
    for (let c = 0; c < 3; c++)
      spine[8 * j + 3 + c] = line.getComponent(c) * short
    spine[8 * j + 6] = 1 / short
    spine[8 * j + 7] = radius * thick
  })
  const { from, way } = palmBar(near)
  spine.set([...from, ...way, bars.palm.long, bars.palm.radius], 8 * 15)
  for (let g = 0; g < 6; g++) {
    const ends: T.Vector3[] = []
    let wide = 0
    for (let j = 24 * g; j < Math.min(24 * g + 24, 128); j += 8) {
      const end = new T.Vector3().fromArray(spine, j)
      const way = new T.Vector3().fromArray(spine, j + 3)
      ends.push(end, end.clone().addScaledVector(way, spine[j + 6]))
      wide = Math.max(wide, bars.sunk * spine[j + 7])
    }
    const middle = new T.Vector3()
    for (const end of ends) middle.addScaledVector(end, 1 / ends.length)
    middle.toArray(balls, 4 * g)
    balls[4 * g + 3] =
      wide + Math.max(...ends.map((end) => end.distanceTo(middle)))
  }
}
/**
 * What share of the room the round bars of one group hide from skin that faces along
 * n: exact for long bars, and only for the part above the skin's own horizon.
 */
function hides(
  group: number,
  X: number,
  Y: number,
  Z: number,
  nx: number,
  ny: number,
  nz: number,
) {
  let hid = 0
  const end = Math.min(24 * group + 24, 128)
  // How high each bone starts over the skin. The next one starts where it ends.
  let first =
    (spine[24 * group] - X) * nx +
    (spine[24 * group + 1] - Y) * ny +
    (spine[24 * group + 2] - Z) * nz
  for (let j = 24 * group; j < end; j += 8) {
    const wx = spine[j + 3],
      wy = spine[j + 4],
      wz = spine[j + 5],
      long = spine[j + 6],
      radius = spine[j + 7]
    const level = wx * nx + wy * ny + wz * nz,
      floor = -bars.sunk * radius
    const from = first,
      last = first + long * level
    first = last
    if (from <= floor && last <= floor) continue
    const tx = spine[j] - X,
      ty = spine[j + 1] - Y,
      tz = spine[j + 2] - Z
    // From the nearest place on its line it runs from lo to hi.
    const start = tx * wx + ty * wy + tz * wz
    const high = from - start * level
    const lo = from < floor ? (floor - high) / level : start,
      hi = last < floor ? (floor - high) / level : start + long
    const gap2 = tx * tx + ty * ty + tz * tz - start * start
    const least = 0.81 * radius * radius
    const away2 = gap2 > least ? gap2 : least
    const a = lo / Math.sqrt(lo * lo + away2),
      b = hi / Math.sqrt(hi * hi + away2),
      near = 1 / Math.sqrt(away2)
    const span = 0.6366 * (b - a) - 0.1366 * (b * b * b - a * a * a)
    const faces = span * high * near + (b * b - a * a) * 0.3183 * level
    const wide = radius * near < 1 ? radius * near : 1,
      edge = bars.sunk * wide * span
    if (faces >= edge) hid += faces * wide
    else if (faces > -edge)
      hid += ((faces + edge) * (faces + edge) * wide) / (4 * edge)
  }
  return hid
}
/**
 * How much of the room each vertex of the coarse hand sees, with the bones turned as
 * `turns` says. They are the first of the fine ones, and all others lie between them.
 */
const lights = new WeakMap<Mesh, Float32Array>()
function light(
  mesh: Mesh,
  to: Float32Array,
  turns: Float64Array,
  from: number,
  end: number,
) {
  const source = surface(mesh)
  const { links } = anatomy()
  const flat = facing()
  for (let k = from; k < end; k++) {
    const s = 8 * k,
      x = source[s + 4]
    to[k] = 1
    if (x <= -100) continue
    const X = source[s],
      Y = source[s + 1],
      Z = source[s + 2],
      digit = Math.floor(source[s + 7])
    // The bones turn the skin along with them.
    const a = flat[4 * k],
      b = flat[4 * k + 1],
      c = flat[4 * k + 2]
    let nx = 0,
      ny = 0,
      nz = 0
    for (let l = links.start[k]; l < links.start[k + 1]; l++) {
      const m = 12 * links.bone[l],
        w = links.share[l]
      nx += w * (turns[m] * a + turns[m + 1] * b + turns[m + 2] * c)
      ny += w * (turns[m + 4] * a + turns[m + 5] * b + turns[m + 6] * c)
      nz += w * (turns[m + 8] * a + turns[m + 9] * b + turns[m + 10] * c)
    }
    const long = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz)
    nx *= long
    ny *= long
    nz *= long
    let shade = 0
    for (let g = 0; g < 6; g++) {
      const ball = 4 * g,
        share = shares[6 * (digit + 1) + g]
      const toward =
        (balls[ball] - X) * nx +
        (balls[ball + 1] - Y) * ny +
        (balls[ball + 2] - Z) * nz
      if (share && toward > -balls[ball + 3])
        shade += share * hides(g, X, Y, Z, nx, ny, nz)
    }
    shade *= smooth((x + 100) / 23) * (1 - flat[4 * k + 3] / 127)
    to[k] =
      bars.least + (1 - bars.least) * Math.exp(-shade * (1 + bars.over * shade))
  }
}
/**
 * Colour on the CPU. compute.ts holds the same sums for the GPU. A hand painted in
 * pieces has to start with the first vertices, as all others need their light.
 */
export function paint(
  mesh: Mesh,
  near: Segment[],
  turns: Float64Array,
  from = 0,
  to = anatomy().n,
  source = surface(mesh),
) {
  const { flush, nail, parents } = anatomy()
  const root = thumbRoot()
  const colors = mesh.geometry.attributes.color
  const color = colors.array
  const coarse = master().cage.n
  let seen = lights.get(mesh)
  if (!seen) lights.set(mesh, (seen = new Float32Array(coarse)))
  if (from < coarse) lay(near)
  const fast = kernels()
  if (fast && color instanceof Float32Array) {
    fast.paint(source, turns, spine, balls, shares, cubic, seen, from, to, color)
    if (to === anatomy().n) colors.needsUpdate = true
    return
  }
  if (from < coarse) {
    light(mesh, seen, turns, from, Math.min(to, coarse))
  }
  for (let k = from; k < to; k++) {
    const s = 8 * k,
      x = source[s + 4],
      z = source[s + 6]
    const press = source[s + 7]
    const digit = Math.floor(press)
    const pale = (press - digit) / 0.9
    const visibility =
      k < coarse
        ? seen[k]
        : (seen[parents[4 * k]] +
            seen[parents[4 * k + 1]] +
            seen[parents[4 * k + 2]] +
            seen[parents[4 * k + 3]]) /
          4
    const warm = warmth(flush[k])
    // Over a vein the skin is a little darker and cooler.
    const cool = Math.min(0, warm)
    // Skin on the palm side has its own colour.
    const palm = 1 - smooth((z + 11) / 17)
    const c = 3 * k
    // What the skin touches takes its light without giving any back. At the root
    // of a digit the skin folds, and a patch of contact there looks torn.
    const touched = source[s + 3]
    const bare = touched
      ? 1 - 0.6 * touched * (digit ? smooth((x - 20) / 25) : 1 - root[k])
      : 1
    const red = bounce(0, visibility),
      green = bounce(1, visibility),
      blue = bounce(2, visibility)
    // Keep the common skin path free of per-vertex closures.
    let r = 0.548 + 0.02 * warm + 0.045 * cool + 0.03 * palm,
      g = 0.282 - 0.062 * warm + 0.03 * cool + 0.008 * palm,
      b = 0.2 - 0.036 * warm + 0.02 * cool + 0.022 * palm
    let pg = 0.12,
      pb = 0.08
    if (nail[k]) {
      const bed = nail[k] / 255
      r += (0.61 - r) * bed
      g += (0.335 - g) * bed
      b += (0.28 - b) * bed
      pg += (0.115 - pg) * bed
      pb += (0.05 - pb) * bed
    }
    color[c] = bare * r * red
    color[c + 1] = bare * g * (green + pg * pale)
    color[c + 2] = bare * b * (blue + pb * pale)
  }
  if (to === anatomy().n) colors.needsUpdate = true
}
// For each digit a vertex of its nail's front, which tells how hard it presses.
let tips: number[] | undefined
export function nailFronts() {
  if (tips) return tips
  const { id, front } = anatomy()
  tips = digits.map(() => 0)
  const most = digits.map(() => 0)
  front.forEach((share, i) => {
    const d = Math.floor((id[4 * i] - 2) / 3)
    if (share <= most[d]) return
    most[d] = share
    tips![d] = i
  })
  return tips
}
/** `neckEnd` is where the neck ends that takes light from a fretting hand. */
export function finish(mesh: Mesh, near: Segment[], o: Playing, neckEnd = 0) {
  askFor(nailFronts())
  nailFronts().forEach(shaded)
  const compute = computeFor(mesh)
  const hand = laid()
  if (compute) compute.touch(hand)
  else paint(mesh, near, hand.turns, 0, anatomy().n, hand.shading)
  show(mesh, hand, near, o, neckEnd)
}
/** Puts the skin on screen where the bones are, with what is known of its contacts. */
export function show(
  mesh: Mesh,
  hand: ReturnType<typeof laid>,
  near: Segment[],
  o: Playing,
  neckEnd = 0,
  turned = true,
) {
  const compute = computeFor(mesh)
  if (compute) {
    const { width, scale } = o.spec
    const neck = [width[0] / 2, (width[1] - width[0]) / scale / 2, neckEnd]
    compute.run(hand, near, neckEnd ? neck : [0, 0, 0])
  } else {
    mesh.geometry.attributes.position.needsUpdate = true
  }
  const bends = mesh.userData.bends.array as T.Vector3[]
  const source = hand.shading ?? surface(mesh)
  digits.forEach((_, d) => {
    const [a, b, c] = near.slice(3 * d, 3 * d + 3).map((s) => s.line)
    const tip = source[8 * nailFronts()[d] + 7]
    const press = (tip - Math.floor(tip)) / 0.9
    bends[d + 1].set(
      smooth(a.angleTo(b) / 1.3),
      smooth(b.angleTo(c) / 1),
      press,
    )
  })
  // The picking surface can now be reused for normal accumulation.
  if (!compute && turned) skinNormals(mesh)
  // The cords on the back of the hand, slack in a bent finger, tight in a lifted.
  const [i, m, r, l] = rootBends(near).map(
    (bend) => 1 - 0.72 * smooth(bend / 0.75),
  )
  mesh.userData.lift.set(i, m, r, l)
  finishSkin(mesh, o)
}
