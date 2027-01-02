import { kernels } from './kernels.ts'
import * as T from 'three/webgpu'
import { rig } from './assets/rig.ts'
import { anatomy, type forearm } from './bind.ts'
import { master, type blend } from './master.ts'
import { wristSkin } from './wrist.ts'
import { knuckleSkin } from './knuckles.ts'
import { webSkin } from './web.ts'

// How flesh moves over the bones. Offline, a soft tissue solve wrapped the
// sculpt around its skeleton and bent it through 142 poses. What each joint
// does to the skin is stored as a few shapes, weighted here by its own angle.
// Knuckles rise, pads fold and the webs stretch without any smoothing.
const deg = 180 / Math.PI
const hold = (x: number, low: number, high: number) =>
  x < low ? low : x > high ? high : x
const about = (q: T.Quaternion, axis: T.Vector3) => {
  const angle = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w)
  return (
    deg *
    (angle > Math.PI
      ? angle - 2 * Math.PI
      : angle < -Math.PI
        ? angle + 2 * Math.PI
        : angle)
  )
}
function frame() {
  return master().rest.map((r, i) => {
    const axes = rig.hinge[i].map((h) => new T.Vector3(...h))
    const along = r[1].clone().sub(r[0]).normalize()
    return { axes, along, pad: axes[0].clone().cross(along) }
  })
}
let digit: ReturnType<typeof frame>
const turn = [0, 1, 2].map(() => new T.Quaternion())
const inverse = new T.Matrix4(),
  local = new T.Matrix4(),
  thumb = new T.Matrix4(),
  aim = new T.Vector3(),
  size = new T.Vector3(),
  place3 = new T.Vector3(),
  swing = new T.Quaternion(),
  between = new T.Quaternion()

// Read the angles back from the bones. An authored pose or a blend between two
// grips then shapes the flesh exactly as a solved one does.
export function flexes(bones: T.Matrix4[]) {
  digit ??= frame()
  const out = new Float64Array(50)
  inverse.copy(bones[0]).invert()
  for (let i = 0; i < 5; i++) {
    const { axes, along, pad } = digit[i]
    for (let j = 0; j < 3; j++)
      local
        .multiplyMatrices(inverse, bones[2 + 3 * i + j])
        .decompose(place3, turn[j], size)
    aim.copy(along).applyQuaternion(turn[0])
    const middle = about(
      between.copy(turn[0]).invert().multiply(turn[1]),
      axes[1],
    )
    const end = about(between.copy(turn[1]).invert().multiply(turn[2]), axes[2])
    if (i) {
      const side =
        hold(-deg * Math.asin(hold(aim.dot(axes[0]), -1, 1)), -17, 17) / 15
      const a =
        hold(deg * Math.atan2(aim.dot(pad), aim.dot(along)), -20, 92) / 60
      const c = hold(middle, -5, 112) / 70,
        d = hold(end, -12, 76) / 50
      out.set(
        [a, a * a, a ** 3, side, a * side, c, c * c, c ** 3, d, d * d],
        10 * i - 10,
      )
    } else {
      swing.setFromUnitVectors(along, aim)
      const twist = about(between.copy(turn[0]).multiply(swing.invert()), aim)
      const y = (hold(aim.y, -0.85, 0.12) + 0.5) / 0.4,
        z = (hold(aim.z, -0.85, 0.2) + 0.25) / 0.4
      const t = hold(twist, -45, 45) / 25,
        c = hold(middle, -14, 52) / 40,
        d = hold(end, -28, 68) / 45
      out.set([y, z, y * y, y * z, z * z, t, c, c * c, d, d * d], 40)
    }
  }
  return out
}
// The offset of every cage vertex from the straight hand.
let sum: Float32Array
/**
 * How strongly each shape shows on one hand, and what they add up to. Only the shapes
 * that have changed since its last picture are added again.
 */
export type Bent = { weights: Float64Array; sum: Float64Array }
const straight = (): Bent => ({
  weights: new Float64Array(master().shapes.length),
  sum: new Float64Array(3 * master().cage.n),
})
let common: Bent
// A shape grows in steps that move no skin further than this. Each step is a power of
// two and the shapes are whole numbers, so the sums are exact: the skin of a pose is
// the same to the last bit whatever the hand did before.
const still = 0.002
let steps: number[] | undefined
// The shapes of one digit lie on much the same skin. Five at a time stand side by side,
// so that each vertex is looked up once for all of them. Three numbers for each shape.
const beside = 5
type Layer = { vertex: Uint16Array; offset: Int16Array }
let layers: Layer[] | undefined
function layered(): Layer[] {
  const { shapes, cage } = master()
  const slot = new Int32Array(cage.n)
  return Array.from({ length: shapes.length / beside }, (_, l) => {
    const some = shapes.slice(beside * l, beside * (l + 1))
    slot.fill(-1)
    for (const { vertex } of some) for (const v of vertex) slot[v] = 0
    const at: number[] = []
    slot.forEach((found, v) => found < 0 || (slot[v] = at.push(v) - 1))
    const offset = new Int16Array(3 * beside * at.length)
    some.forEach((shape, k) =>
      shape.vertex.forEach((v, i) => {
        const j = 3 * (beside * slot[v] + k)
        for (let c = 0; c < 3; c++) offset[j + c] = shape.offset[3 * i + c]
      }),
    )
    return { vertex: Uint16Array.from(at), offset }
  })
}
const grown = new Float64Array(beside)
export function cage(
  phi: ArrayLike<number>,
  bent: Bent = (common ??= straight()),
) {
  const { shapes, cage } = master()
  steps ??= shapes.map(({ offset }) => {
    let most = 1
    for (const by of offset) most = Math.max(most, Math.abs(by))
    return 2 ** Math.floor(Math.log2(still / most))
  })
  const { weights, sum: into } = bent
  layers ??= layered()
  for (let l = 0; l < layers.length; l++) {
    let any = false
    for (let i = 0; i < beside; i++) {
      const k = beside * l + i
      let weight = steps[k] * Math.round((shapes[k].scale * phi[k]) / steps[k])
      // The sums below last. One pose that is no number must not stay in them.
      if (!Number.isFinite(weight)) weight = 0
      grown[i] = weight - weights[k]
      weights[k] = weight
      any ||= grown[i] !== 0
    }
    if (any) grow(into, layers[l], grown)
  }
  const out = (sum ??= new Float32Array(3 * cage.n))
  out.set(into)
  return out
}
function grow(into: Float64Array, { vertex, offset }: Layer, by: Float64Array) {
  const [a, b, c, d, e] = by
  for (let i = 0, j = 0; i < vertex.length; i++, j += 3 * beside) {
    const v = 3 * vertex[i]
    into[v] +=
      a * offset[j] +
      b * offset[j + 3] +
      c * offset[j + 6] +
      d * offset[j + 9] +
      e * offset[j + 12]
    into[v + 1] +=
      a * offset[j + 1] +
      b * offset[j + 4] +
      c * offset[j + 7] +
      d * offset[j + 10] +
      e * offset[j + 13]
    into[v + 2] +=
      a * offset[j + 2] +
      b * offset[j + 5] +
      c * offset[j + 8] +
      d * offset[j + 11] +
      e * offset[j + 14]
  }
}
export const shapesOf = (mesh: T.Mesh): Bent =>
  (mesh.userData.bent ??= straight())
// The stored shapes leave the skin over a bent end joint as thick as on a straight
// one, so that it stands over the root of the nail, and its sides bulge. Bending
// draws real skin tight: from the joint it runs down to the nail in a line, and
// the fold lies flat. How far each cage vertex goes when an end joint is bent by
// `full`, found once from the skin at that angle.
const full = 60
let taut: { v: number; by: T.Vector3 }[][] | undefined
function drawn() {
  const { cage: skin, fine, rest } = master()
  const { n, id, weight, p, index } = skin
  const spread = new Float32Array(3 * n),
    sum = new Float32Array(3 * n),
    count = new Uint8Array(n)
  // The skin around the last two bones of each digit, and its triangles.
  const digit = new Int8Array(n).fill(-1)
  const members: number[][] = rest.map(() => [])
  const corners: number[][] = rest.map(() => [])
  for (let v = 0; v < n; v++) {
    const j = 4 * v
    const i = digitOf[id[j]]
    if (i < 0) continue
    let own = 0
    for (let k = j; k < j + 4; k++) if (digitOf[id[k]] === i) own += weight[k]
    const { x, y, z } = rest[i][2]
    if (
      own < 0.9 * 65535 ||
      Math.hypot(p[3 * v] - x, p[3 * v + 1] - y, p[3 * v + 2] - z) > 24
    )
      continue
    digit[v] = i
    members[i].push(v)
  }
  for (let k = 0; k < index.length; k += 3) {
    const i = digit[index[k]]
    if (i >= 0 && digit[index[k + 1]] === i && digit[index[k + 2]] === i)
      corners[i].push(k)
  }
  return rest.map((r, i) => {
    const hinge = new T.Vector3(...rig.hinge[i][2])
    const axis = r[3].clone().sub(r[2]).normalize()
    const up = axis.clone().cross(hinge).normalize(),
      side = axis.clone().cross(up).negate()
    const phi = new Float64Array(50),
      d = i ? 10 * i - 2 : 48
    phi[d] = full / (i ? 50 : 45)
    phi[d + 1] = phi[d] ** 2
    const offsets = cage(phi).slice()
    const back = new T.Quaternion().setFromAxisAngle(hinge, -full / deg)
    const at = new T.Vector3(),
      bent = new T.Vector3()
    // Seen from the last bone: how far along it, how far around it from the back
    // of the finger, and how far out.
    const list: {
      v: number
      x: number
      turn: number
      out: number
      wide: number
      was: number
    }[] = []
    for (const v of members[i]) {
      let end = 0
      for (let j = 4 * v; j < 4 * v + 4; j++)
        if (id[j] === 3 * i + 4) end += weight[j] / 65535
      at.fromArray(p, 3 * v).sub(r[2])
      const was = at.dot(side)
      at.set(
        at.x + offsets[3 * v],
        at.y + offsets[3 * v + 1],
        at.z + offsets[3 * v + 2],
      )
      bent.copy(at).applyQuaternion(back)
      at.lerp(bent, 1 - end)
      const wide = at.dot(side),
        high = at.dot(up)
      list.push({
        v,
        x: at.dot(axis),
        turn: Math.atan2(wide, high),
        out: Math.hypot(wide, high),
        wide,
        was,
      })
    }
    const plate = (v: number) => fine.plate[v]
    const root = Math.min(
      ...list.filter(({ v }) => plate(v) > 200).map(({ x }) => x),
    )
    // How far out the skin near a place lies, as an average, for any angle.
    const near = (some: typeof list, x: number, wide: number) => {
      const steps = 64
      const table = Array.from({ length: steps + 1 }, (_, k) => {
        let sum = 0,
          all = 1e-30
        for (const q of some) {
          const w = Math.exp(
            -(((q.x - x) / wide) ** 2) -
              ((q.turn - (4 * k) / steps + 2) / 0.16) ** 2,
          )
          sum += w * q.out
          all += w
        }
        return sum / all
      })
      return (turn: number) => {
        const at = hold(((turn + 2) / 4) * steps, 0, steps - 0.001)
        const k = Math.floor(at)
        return table[k] + (table[k + 1] - table[k]) * (at - k)
      }
    }
    const nail = list.filter(({ v, x }) => plate(v) > 200 && x < root + 3)
    const flank = list.filter(
      ({ v, x }) =>
        (!plate(v) || plate(v) > 200) && Math.abs(x - root - 1.5) < 2.5,
    )
    const start = list.filter(({ x }) => Math.abs(x - 2.5) < 3.5)
    const sides = nail.map(({ turn }) => turn)
    const [left, right] = [Math.min(...sides), Math.max(...sides)]
    const joint = near(start, 2.5, 1.2),
      skinThere = near(flank, root + 1.5, 0.8),
      plateThere = near(nail, root + 0.3, 0.5)
    const moves: { v: number; by: T.Vector3; free: number }[] = []
    for (const { v, x, turn, out, wide, was } of list) {
      const by = new T.Vector3()
      if (plate(v) < 200 && x > 2 && x < root + 1.5 && Math.abs(turn) < 1.7) {
        const from = joint(turn)
        // Over the nail it aims just under the root. What its neighbours give back
        // below leaves it a tenth or two of a millimetre above, which is all the
        // thickness the fold has left. Beside it, it ends on the skin there.
        const above =
          smooth((turn - left) / 0.25) * smooth((right - turn) / 0.25)
        const beside = skinThere(turn)
        const to =
          beside + Math.min(0, plateThere(turn) + -0.05 - beside) * above
        const line = from + (to - from) * hold((x - 2.5) / (root - 2.5), 0, 1)
        const low =
          // The groove behind the root fills up at the same time.
          Math.min(0.35 * above * smooth(x - root + 1.5), line - out) *
          smooth((1.7 - Math.abs(turn)) / 0.5) *
          (1 - plate(v) / 255)
        by.addScaledVector(up, low * Math.cos(turn)).addScaledVector(
          side,
          low * Math.sin(turn),
        )
      }
      const bulge = Math.max(0, Math.sign(wide) * (wide - was))
      const here = smooth((x + 13) / 4) * smooth((7 - x) / 4)
      by.addScaledVector(side, -0.75 * Math.sign(wide) * bulge * here)
      // Nothing beyond the root moves, nor the pad, where strings touch.
      const free =
        smooth(root + 1.5 - x) *
        (x > 5.5 ? smooth((1.8 - Math.abs(turn)) / 0.3) : 1)
      moves.push({ v, by, free })
    }
    // What one place gives its neighbours give too, so that no dent is left.
    for (let round = 0; round < 2; round++) {
      for (const { v, by } of moves) {
        by.toArray(spread, 3 * v)
        sum.fill(0, 3 * v, 3 * v + 3)
        count[v] = 0
      }
      for (const k of corners[i])
        for (let c = 0; c < 3; c++) {
          const v = index[k + c],
            w = index[k + ((c + 1) % 3)]
          for (let a = 0; a < 3; a++) sum[3 * v + a] += spread[3 * w + a]
          count[v]++
        }
      for (const { v, by } of moves) {
        const loose = count[v] ? 1 - plate(v) / 255 : 0
        if (loose)
          by.addScaledVector(
            at.fromArray(sum, 3 * v),
            loose / count[v],
          ).divideScalar(1 + loose)
      }
    }
    for (const { by, free } of moves) by.multiplyScalar(free)
    return moves.filter(({ by }) => by.lengthSq() > 1e-4)
  })
}
export function tighten(phi: ArrayLike<number>, offsets: Float32Array) {
  if (!taut) {
    // Finding it out uses the same numbers.
    const kept = offsets.slice()
    taut = drawn()
    offsets.set(kept)
  }
  taut.forEach((moves, i) => {
    const bend = i ? 50 * phi[10 * i - 2] : 45 * phi[48]
    const share = smooth((bend - 8) / (full - 13))
    if (!share) return
    for (const { v, by } of moves) {
      offsets[3 * v] += share * by.x
      offsets[3 * v + 1] += share * by.y
      offsets[3 * v + 2] += share * by.z
    }
  })
  return offsets
}
// Bending the wrist crowds the skin at the heel of the hand into a crease a few
// millimetres wide. Real skin slides, and shares the bend out from the middle of
// the palm to the forearm. The thumb no longer drags it across the crease.
let heel: { v: number; share: number; along: number }[]
const slack = [56, 48]
function crease() {
  const { cage, wrist } = master()
  const out: typeof heel = []
  for (let v = 0; v < cage.n; v++) {
    const [x, y, z] = cage.p.subarray(3 * v)
    const u = (x - wrist.x - 4) / 52
    // The skin around the thumb's base follows the thumb, not the crease.
    const share =
      smooth(2.4 * (1 - Math.abs(u))) *
      smooth((-4 - z) / 14) *
      smooth((y + 30) / 24)
    if (share) out.push({ v, share, along: (1 - u) / 2 })
  }
  return out
}
const smooth = (x: number) => {
  const t = hold(x, 0, 1)
  return t * t * (3 - 2 * t)
}
export function wring(bones: T.Matrix4[], offsets: Float32Array) {
  inverse.copy(bones[0]).invert()
  const { elements: e } = local.multiplyMatrices(inverse, bones[1])
  // How far the forearm points toward the palm.
  const t = smooth((deg * Math.atan2(e[2], e[0]) - 8) / 32)
  if (!t) return offsets
  const { elements: m } = thumb.multiplyMatrices(inverse, bones[2])
  const { cage, wrist } = master()
  const { p, id, weight } = cage
  for (const { v, share, along } of (heel ??= crease())) {
    const k = 3 * v
    const x = p[k] + offsets[k],
      y = p[k + 1] + offsets[k + 1],
      z = p[k + 2] + offsets[k + 2]
    let now = 0
    for (let j = 4 * v; j < 4 * v + 4; j++) {
      const w = weight[j] / 65535
      const b = id[j] === 1 ? e : id[j] === 2 ? m : undefined
      now += w * (b ? b[0] * x + b[4] * y + b[8] * z + b[12] : x)
    }
    const from = wrist.x + slack[0],
      to = wrist.x - slack[1]
    const end = e[0] * to + e[4] * y + e[8] * z + e[12]
    offsets[k] += t * share * (from + (end - from) * along - now)
  }
  return offsets
}
// The skin in pieces, each on one bone. Where the middle of one lies tells whether
// any of it can touch.
export type Pieces = {
  // Where each begins, and one past the last.
  from: Uint32Array
  // The vertex nearest its middle, and how far from that the others can lie. Skin
  // stretches as a joint bends, so that is further than on the straight hand.
  middle: Uint16Array
  reach: Float32Array
  // The same before anything presses on it: the last two links hardly stretch.
  close: Float32Array
  bone: Uint8Array
  // Whether part of it is the front of a nail, or the soft end of a finger.
  front: Uint8Array
  pulp: Uint8Array
  // Whether it is all nail, for a patch.
  nail?: Uint8Array
  // Which block each patch is part of, for the blocks.
  of?: Uint16Array
}
// Patches a few millimetres wide, nail apart from skin.
export type Patches = Pieces & {
  // Every vertex, patch after patch.
  skin: Uint16Array
  nail: Uint8Array
  // The patches in blocks, to pass over many at a time.
  blocks: Pieces
}
const sorted = new WeakMap<object, Patches>()
const whole = {}
/** All the skin, or only these vertices, for a test that looks at a few. */
export function patches(only?: Uint16Array): Patches {
  const old = sorted.get(only ?? whole)
  if (old) return old
  const { n, p, id, nail, front, pulp } = anatomy()
  const cells = new Map<number, number[]>()
  // Four patches in a row make the side of a block.
  const row = 4
  for (let l = 0; l < (only ? only.length : n); l++) {
    const i = only ? only[l] : l
    const bone = id[4 * i],
      wide = bone === 1 ? 14 : 3.5
    const at = [0, 1, 2].map((c) => Math.floor(p[3 * i + c] / wide) + 128)
    let key = bone
    for (const x of at) key = 64 * key + Math.floor(x / row)
    for (const x of at) key = row * key + (x % row)
    key = 2 * key + (nail[i] ? 1 : 0)
    const cell = cells.get(key)
    if (cell) cell.push(i)
    else cells.set(key, [i])
  }
  const count = cells.size,
    skin: number[] = []
  const made: Patches = {
    skin: new Uint16Array(),
    from: new Uint32Array(count + 1),
    middle: new Uint16Array(count),
    reach: new Float32Array(count),
    close: new Float32Array(count),
    bone: new Uint8Array(count),
    nail: new Uint8Array(count),
    front: new Uint8Array(count),
    pulp: new Uint8Array(count),
    blocks: undefined as unknown as Pieces,
  }
  let g = 0
  // Bone after bone, and block after block.
  const inOrder = [...cells].sort(([a], [b]) => a - b)
  for (const [, cell] of inOrder) {
    let x = 0,
      y = 0,
      z = 0
    for (const i of cell) {
      x += p[3 * i] / cell.length
      y += p[3 * i + 1] / cell.length
      z += p[3 * i + 2] / cell.length
    }
    const far = (i: number) =>
      (p[3 * i] - x) ** 2 + (p[3 * i + 1] - y) ** 2 + (p[3 * i + 2] - z) ** 2
    let middle = cell[0]
    for (const i of cell) if (far(i) < far(middle)) middle = i
    ;[x, y, z] = p.subarray(3 * middle, 3 * middle + 3)
    let reach = 0
    for (const i of cell) {
      reach = Math.max(reach, far(i))
      if (front[i]) made.front[g] = 1
      if (pulp[i]) made.pulp[g] = 1
      skin.push(i)
    }
    made.middle[g] = middle
    const wide = Math.sqrt(reach),
      bone = id[4 * middle]
    made.reach[g] = 2 * wide + 1
    // Bone 4 is the end of the thumb, and each finger has three as well.
    const spare = bone < 3 || bone % 3 === 2 ? Infinity : bone % 3 ? 1 : 2
    made.close[g] = Math.min(made.reach[g], wide + spare)
    made.bone[g] = bone
    made.nail[g] = nail[middle] ? 1 : 0
    made.from[++g] = skin.length
  }
  made.skin = new Uint16Array(skin)
  const blockOf = inOrder.map(([key]) => Math.floor(key / (2 * row ** 3)))
  const starts = [...blockOf.keys()].filter(
    (g) => blockOf[g] !== blockOf[g - 1],
  )
  const { middle, reach, close } = made
  const any = (of: Uint8Array) =>
    Uint8Array.from(starts, (from, b) =>
      of.subarray(from, starts[b + 1]).includes(1) ? 1 : 0,
    )
  const of = new Uint16Array(count)
  starts.forEach((from, b) => of.fill(b, from))
  const wide = starts.map((from, b) => {
    const to = starts[b + 1] ?? count
    let amid = from,
      least = Infinity
    for (let g = from; g < to; g++) {
      let most = 0
      for (let h = from; h < to; h++) {
        const far = [0, 1, 2].map(
          (c) => p[3 * middle[g] + c] - p[3 * middle[h] + c],
        )
        most = Math.max(most, 2 * Math.hypot(...far) + reach[h])
      }
      if (most < least) [amid, least] = [g, most]
    }
    // What the patches themselves reach less, all of it does.
    let less = Infinity
    for (let h = from; h < to; h++) less = Math.min(less, reach[h] - close[h])
    return [amid, least, least - less]
  })
  made.blocks = {
    from: Uint32Array.from([...starts, count]),
    middle: Uint16Array.from(wide, ([g]) => middle[g]),
    reach: Float32Array.from(wide, ([, by]) => by),
    close: Float32Array.from(wide, ([, , by]) => by),
    bone: Uint8Array.from(starts, (g) => made.bone[g]),
    of,
    front: any(made.front),
    pulp: any(made.pulp),
  }
  sorted.set(only ?? whole, made)
  return made
}

// All the skin patch after patch, as it is asked for: what is worked out together lies
// together, one row for each vertex.
type Rows = {
  vertex: Uint16Array
  // The row of each vertex, and the patch of each row.
  row: Uint16Array
  patch: Uint16Array
  rest: Float32Array
  // Where the offsets of its parents in the cage begin, and how many there are: one,
  // two or four. A third of the skin, on the forearm and the back of the hand, never
  // changes shape, and has none.
  parents: Uint16Array
  many: Uint8Array
  // Which bones it follows, and from where on how much it follows each.
  bones: Uint16Array
  start: Uint32Array
  share: Float32Array
  digit: Int8Array
}
let rows: Rows | undefined
const sets: number[][] = []
function inRows(): Rows {
  const { n, p, id, parents, links } = anatomy()
  const { cage, shapes } = master()
  const moves = new Uint8Array(cage.n)
  for (const { vertex } of shapes) for (const v of vertex) moves[v] = 1
  for (const { v } of (heel ??= crease())) moves[v] = 1
  for (const { v } of taut?.flat() ?? []) moves[v] = 1
  for (const { at } of [wristSkin(), ...webSkin()])
    for (const v of at) moves[v] = 1
  for (const groups of knuckleSkin())
    for (const { at } of Object.values(groups)) for (const v of at) moves[v] = 1
  // Skin on the same bones lies together in each patch.
  const { skin, from } = patches()
  const vertex = skin.slice(),
    follows = new Uint16Array(n),
    known = new Map<number, number>()
  for (let k = 0; k < n; k++) {
    const first = links.start[k],
      last = links.start[k + 1]
    let key = 1
    for (let l = first; l < last; l++) key = 17 * key + links.bone[l]
    let found = known.get(key)
    if (found === undefined) {
      known.set(key, (found = sets.length))
      // Where in `turns` each begins.
      sets.push(Array.from(links.bone.subarray(first, last), (b) => 12 * b))
    }
    follows[k] = found
  }
  // There are only a few in each patch.
  for (let g = 0; g < from.length - 1; g++)
    for (let r = from[g] + 1; r < from[g + 1]; r++) {
      const k = vertex[r]
      let q = r
      for (; q > from[g] && follows[vertex[q - 1]] > follows[k]; q--)
        vertex[q] = vertex[q - 1]
      vertex[q] = k
    }
  const made: Rows = {
    vertex,
    row: new Uint16Array(n),
    patch: new Uint16Array(n),
    rest: new Float32Array(3 * n),
    parents: new Uint16Array(4 * n),
    many: new Uint8Array(n),
    bones: new Uint16Array(n),
    start: new Uint32Array(n),
    share: new Float32Array(links.share.length),
    digit: new Int8Array(n),
  }
  for (let g = 0; g < from.length - 1; g++)
    made.patch.fill(g, from[g], from[g + 1])
  let end = 0
  vertex.forEach((k, r) => {
    made.row[k] = r
    for (let c = 0; c < 3; c++) made.rest[3 * r + c] = p[3 * k + c]
    // A vertex on an edge of the cage has each end of it twice.
    let a = parents[4 * k],
      b = parents[4 * k + 1],
      c = parents[4 * k + 2],
      d = parents[4 * k + 3]
    if (a !== b && a === c) [b, c] = [c, b]
    else if (a !== b && a === d) [b, d] = [d, b]
    const twice = a === b && c === d
    made.parents[4 * r] = 3 * a
    made.parents[4 * r + 1] = 3 * (twice ? c : b)
    made.parents[4 * r + 2] = 3 * c
    made.parents[4 * r + 3] = 3 * d
    if (moves[a] || moves[b] || moves[c] || moves[d])
      made.many[r] = twice ? (a === c ? 1 : 2) : 4
    made.digit[r] = digitOf[id[4 * k]]
    made.bones[r] = follows[k]
    made.start[r] = end
    for (let l = links.start[k]; l < links.start[k + 1]; l++, end++)
      made.share[end] = links.share[l]
  })
  return made
}
type Laying = {
  offsets: Float32Array
  arm: ReturnType<typeof forearm>
  to: Float32Array
  mirror: 1 | -1
  shading?: Float32Array
}
// The graphics chip can carry all of the skin by itself. Then only the skin that
// touches something is worked out here, as it is asked for. These are the rows asked
// for so far, and the patches they lie in: whether some of the patch may have been
// moved since, or all of it is carried to be moved.
const now = {
  // How each bone moves, twelve numbers, row by row.
  turns: new Float64Array(12 * 17),
  laying: undefined as unknown as Laying,
  partly: false,
  asked: new Uint16Array(65536),
  // The place of each vertex among them, counted from one.
  isAsked: new Uint16Array(65536),
  count: 0,
  // Where the bones alone put each of them, and whether its shading is written down.
  plain: new Float32Array(3 * 65536),
  isShaded: new Uint8Array(65536),
  opened: new Uint8Array(0),
  // Whether `strayed` has looked at all of it.
  strayed: false,
}
const some = 1,
  all = 2
/**
 * Where the bones carry the skin. The picking hand is drawn mirrored. For its shading
 * each vertex also gets the eight numbers `surface` describes, with nothing touching
 * it yet. The graphics chip knows them, and `part` leaves them out.
 */
export function carry(
  bones: T.Matrix4[],
  offsets: Float32Array,
  arm: ReturnType<typeof forearm>,
  to: Float32Array,
  mirror: 1 | -1,
  shading?: Float32Array,
  only?: Uint16Array,
  part = false,
) {
  const { vertex, row } = (rows ??= inRows())
  const { turns, asked, isAsked, isShaded } = now
  bones.forEach(({ elements: e }, i) => {
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 4; c++) turns[12 * i + 4 * r + c] = e[4 * c + r]
  })
  now.laying = { offsets, arm, to, mirror, shading }
  while (now.count) {
    const k = vertex[asked[--now.count]]
    isAsked[k] = isShaded[k] = 0
  }
  now.partly = part
  now.strayed = false
  if (part) {
    if (!now.opened.length) now.opened = new Uint8Array(patches().middle.length)
    now.opened.fill(0)
  } else if (only) {
    for (let l = 0; l < only.length; l++) asked[l] = row[only[l]]
    lay(asked, 0, only.length)
  } else layAll()
}
/** Has the skin of these patches carried, unless it is already, to move it. */
export function ask(some: ArrayLike<number>) {
  if (!now.partly) return
  const { from } = patches()
  const { vertex } = rows!
  const { asked, isAsked, opened, count: first } = now
  let count = first
  for (let i = 0; i < some.length; i++) {
    const g = some[i]
    if (opened[g] === all) continue
    opened[g] = all
    for (let r = from[g]; r < from[g + 1]; r++) {
      const k = vertex[r]
      if (isAsked[k]) continue
      asked[count++] = r
      isAsked[k] = count
    }
  }
  now.count = count
  if (count > first) lay(asked, first, count)
}
/** Whether only the bones have moved this patch so far. Otherwise nobody can tell. */
export const asCarried = (g: number) => now.partly && !now.opened[g]
/** The same for single vertices. */
export function askFor(list: ArrayLike<number>, count = list.length) {
  if (!now.partly) return
  const { row, patch } = rows!
  const { opened } = now
  look(list, 0, count)
  for (let l = 0; l < count; l++) {
    const g = patch[row[list[l]]]
    if (!opened[g]) opened[g] = some
  }
}
/** Has these vertices carried, only to see where they are. */
export function look(list: ArrayLike<number>, from = 0, to = list.length) {
  if (!now.partly) return
  const { row } = rows!
  const { asked, isAsked, count: first } = now
  let count = first
  for (let l = from; l < to; l++) {
    const k = list[l]
    if (isAsked[k]) continue
    asked[count++] = row[k]
    isAsked[k] = count
  }
  now.count = count
  if (count > first) lay(asked, first, count)
}
/**
 * The patches that may touch something, by where their middles lie. Whole blocks
 * are asked about first.
 */
export function search(
  skin: Patches,
  may: (pieces: Pieces, g: number) => boolean,
): number[] {
  const { blocks, middle } = skin
  look(blocks.middle)
  // The patches of a block are contiguous. Test them in place so a moving
  // hand never has to copy all candidate indices and centres into lists.
  const found: number[] = []
  for (let b = 0; b < blocks.middle.length; b++) {
    if (!may(blocks, b)) continue
    const from = blocks.from[b],
      to = blocks.from[b + 1]
    if (now.partly) look(middle, from, to)
    for (let g = from; g < to; g++) if (may(skin, g)) found.push(g)
  }
  return found
}
/** Which vertices are carried, unless they all are. */
export const laidSoFar = () => (now.partly ? now.isAsked : undefined)
// How far each patch and each block has strayed.
let far: { patch: Float32Array; block: Float32Array } | undefined
/**
 * How far at most anything has moved the skin of each patch and of each block since
 * the bones carried it. Nobody knows where all of the skin was carried at once. Asked
 * again it looks only at the patches that something moved `since`.
 */
export function strayed(since?: ArrayLike<number>) {
  if (!now.partly) return
  const { to } = now.laying
  const { from, blocks } = patches()
  const { vertex } = rows!
  const { opened, isAsked, plain } = now
  const { patch, block } = (far ??= {
    patch: new Float32Array(from.length - 1),
    block: new Float32Array(blocks.middle.length),
  })
  const look = (g: number) => {
    let most = 0
    if (opened[g])
      for (let r = from[g], end = from[g + 1]; r < end; r++) {
        const l = 3 * isAsked[vertex[r]] - 3,
          k = 3 * vertex[r]
        if (l < 0) continue
        const x = to[k] - plain[l],
          y = to[k + 1] - plain[l + 1],
          z = to[k + 2] - plain[l + 2]
        const by = x * x + y * y + z * z
        if (by > most) most = by
      }
    return (patch[g] = Math.sqrt(most))
  }
  if (since && now.strayed)
    for (let l = 0; l < since.length; l++) {
      const by = look(since[l]),
        b = blocks.of![since[l]]
      if (by > block[b]) block[b] = by
    }
  else {
    block.fill(0)
    for (let g = 0; g < patch.length; g++) {
      const by = look(g),
        b = blocks.of![g]
      if (by > block[b]) block[b] = by
    }
  }
  now.strayed = true
  return far
}
/** Writes down the shading of a vertex where nothing touches it, before something does. */
export function shaded(k: number) {
  if (!now.partly || now.isShaded[k]) return
  const { shading, mirror } = now.laying
  const l = 3 * now.isAsked[k] - 3,
    o = 8 * k
  now.isShaded[k] = 1
  shading![o] = now.plain[l]
  shading![o + 1] = now.plain[l + 1]
  shading![o + 2] = mirror * now.plain[l + 2]
  shading![o + 3] = 0
  shading![o + 7] = rows!.digit[rows!.row[k]]
}
/** What the graphics chip needs to do the same, and the vertices worked out here. */
export const laid = () => {
  const { laying, turns, asked, count, plain, isShaded } = now
  const { vertex, digit } = rows!
  return { ...laying, turns, asked, count, plain, isShaded, vertex, digit }
}
// For whole hands, work in mesh order. The sparse path below keeps vertices
// grouped by contact patch, which scatters writes across the entire mesh.
function layAll() {
  const { n, p, id, parents, links } = anatomy()
  const { start, bone, share } = links
  const { turns } = now
  const { offsets, arm, to, mirror, shading } = now.laying
  const fast = kernels()
  if (fast) return fast.carry(turns, offsets, arm.numbers, mirror, to, shading)
  const { from, along, girth } = arm
  for (let i = 0; i < n; i++) {
    const j = 3 * i,
      k = 4 * i
    const a = 3 * parents[k],
      b = 3 * parents[k + 1],
      c = 3 * parents[k + 2],
      d = 3 * parents[k + 3]
    let x = p[j] + (offsets[a] + offsets[b] + offsets[c] + offsets[d]) / 4
    let y =
      p[j + 1] +
      (offsets[a + 1] + offsets[b + 1] + offsets[c + 1] + offsets[d + 1]) / 4
    let z =
      p[j + 2] +
      (offsets[a + 2] + offsets[b + 2] + offsets[c + 2] + offsets[d + 2]) / 4
    if (x < from) {
      x = along(x)
      const by = girth(x)
      if (by < 1) {
        y *= by
        z *= by
      }
    }
    let X = 0,
      Y = 0,
      Z = 0
    for (let l = start[i], end = start[i + 1]; l < end; l++) {
      const m = bone[l] * 12,
        w = share[l]
      X +=
        w * (x * turns[m] + y * turns[m + 1] + z * turns[m + 2] + turns[m + 3])
      Y +=
        w * (x * turns[m + 4] + y * turns[m + 5] + z * turns[m + 6] + turns[m + 7])
      Z +=
        w * (x * turns[m + 8] + y * turns[m + 9] + z * turns[m + 10] + turns[m + 11])
    }
    to[j] = X
    to[j + 1] = Y
    to[j + 2] = mirror * Z
    if (!shading) continue
    const o = 8 * i
    shading[o] = X
    shading[o + 1] = Y
    shading[o + 2] = Z
    shading[o + 3] = 0
    shading[o + 4] = x
    shading[o + 5] = y
    shading[o + 6] = z
    shading[o + 7] = digitOf[id[k]]
  }
}
function lay(list: Uint16Array, first: number, last: number) {
  const { vertex, rest, parents, many, bones, start, share, digit } = rows!
  const { turns, partly, plain } = now
  const { offsets, arm, to, mirror, shading } = now.laying
  const { from, along, girth } = arm
  // The turns of the first two bones. Most of what follows the same ones is together.
  let on = sets[0],
    same = -1
  let a = 0,
    b = 0,
    c = 0,
    d = 0,
    e = 0,
    f = 0,
    g = 0,
    h = 0,
    p = 0,
    q = 0,
    s = 0,
    t = 0
  let A = 0,
    B = 0,
    C = 0,
    D = 0,
    E = 0,
    F = 0,
    G = 0,
    H = 0,
    P = 0,
    Q = 0,
    S = 0,
    U = 0
  for (let i = first; i < last; i++) {
    const r = list[i]
    if (bones[r] !== same) {
      same = bones[r]
      on = sets[same]
      const m = on[0],
        n = on.length > 1 ? on[1] : m
      a = turns[m]
      b = turns[m + 1]
      c = turns[m + 2]
      d = turns[m + 3]
      e = turns[m + 4]
      f = turns[m + 5]
      g = turns[m + 6]
      h = turns[m + 7]
      p = turns[m + 8]
      q = turns[m + 9]
      s = turns[m + 10]
      t = turns[m + 11]
      A = turns[n]
      B = turns[n + 1]
      C = turns[n + 2]
      D = turns[n + 3]
      E = turns[n + 4]
      F = turns[n + 5]
      G = turns[n + 6]
      H = turns[n + 7]
      P = turns[n + 8]
      Q = turns[n + 9]
      S = turns[n + 10]
      U = turns[n + 11]
    }
    let x = rest[3 * r],
      y = rest[3 * r + 1],
      z = rest[3 * r + 2]
    const all = many[r]
    if (all) {
      const j = parents[4 * r]
      if (all === 1) {
        x += offsets[j]
        y += offsets[j + 1]
        z += offsets[j + 2]
      } else {
        const k = parents[4 * r + 1]
        if (all === 2) {
          x += (offsets[j] + offsets[k]) / 2
          y += (offsets[j + 1] + offsets[k + 1]) / 2
          z += (offsets[j + 2] + offsets[k + 2]) / 2
        } else {
          const l = parents[4 * r + 2],
            o = parents[4 * r + 3]
          x += (offsets[j] + offsets[k] + offsets[l] + offsets[o]) / 4
          y +=
            (offsets[j + 1] +
              offsets[k + 1] +
              offsets[l + 1] +
              offsets[o + 1]) /
            4
          z +=
            (offsets[j + 2] +
              offsets[k + 2] +
              offsets[l + 2] +
              offsets[o + 2]) /
            4
        }
      }
    }
    if (x < from) {
      x = along(x)
      const by = girth(x)
      if (by < 1) {
        y *= by
        z *= by
      }
    }
    let X = x * a + y * b + z * c + d,
      Y = x * e + y * f + z * g + h,
      Z = x * p + y * q + z * s + t
    if (on.length > 1) {
      const l = start[r]
      let w = share[l]
      X *= w
      Y *= w
      Z *= w
      w = share[l + 1]
      X += w * (x * A + y * B + z * C + D)
      Y += w * (x * E + y * F + z * G + H)
      Z += w * (x * P + y * Q + z * S + U)
      for (let j = 2; j < on.length; j++) {
        const k = on[j]
        w = share[l + j]
        X +=
          w *
          (x * turns[k] + y * turns[k + 1] + z * turns[k + 2] + turns[k + 3])
        Y +=
          w *
          (x * turns[k + 4] +
            y * turns[k + 5] +
            z * turns[k + 6] +
            turns[k + 7])
        Z +=
          w *
          (x * turns[k + 8] +
            y * turns[k + 9] +
            z * turns[k + 10] +
            turns[k + 11])
      }
    }
    const k = vertex[r]
    to[3 * k] = X
    to[3 * k + 1] = Y
    to[3 * k + 2] = mirror * Z
    if (partly) {
      plain[3 * i] = X
      plain[3 * i + 1] = Y
      plain[3 * i + 2] = mirror * Z
      continue
    }
    if (!shading) continue
    const o = 8 * k
    shading[o] = X
    shading[o + 1] = Y
    shading[o + 2] = Z
    shading[o + 3] = 0
    shading[o + 4] = x
    shading[o + 5] = y
    shading[o + 6] = z
    shading[o + 7] = digit[r]
  }
}
/** Thumb to little finger for each bone, or below zero for the palm and arm. */
export const digitOf = Int8Array.from({ length: 17 }, (_, i) =>
  Math.floor((i - 2) / 3),
)
// One vertex, for probes and tests, with the same sum.
export function place(
  hand: {
    p: Float32Array
    parents?: Uint16Array
    links: ReturnType<typeof blend>
  },
  bones: T.Matrix4[],
  offsets: Float32Array,
  i: number,
  out: T.Vector3,
) {
  const { p, parents, links } = hand
  const v = [0, 1, 2].map((c) => {
    let sum = 0
    for (let k = 0; k < 4; k++)
      sum += offsets[3 * (parents ? parents[4 * i + k] : i) + c]
    return p[3 * i + c] + sum / 4
  })
  out.set(0, 0, 0)
  for (let l = links.start[i]; l < links.start[i + 1]; l++)
    out.addScaledVector(
      place3.fromArray(v).applyMatrix4(bones[links.bone[l]]),
      links.share[l],
    )
  return out
}
