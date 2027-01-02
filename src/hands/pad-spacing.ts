import { clamp, smooth, type HandReport } from '../performance.ts'
import type { Point, Spec } from '../music.ts'
import { bodyEdge } from './body-outline.ts'
import { anatomy } from './bind.ts'
import {
  ask,
  asCarried,
  askFor,
  digitOf,
  laidSoFar,
  look,
  patches,
  search,
  strayed,
  type Patches,
  type Pieces,
} from './flesh.ts'

// The three phalanges of a finger, as seven numbers each: where one starts, how
// it runs, and its squared length. In instrument millimetres.
type Bones = Float64Array
function bones(chain: Point[]): Bones {
  const out = new Float64Array(21)
  for (let j = 0; j < 3; j++) {
    const a = chain[j],
      b = chain[j + 1]
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    out.set([...a, dx, dy, dz, dx * dx + dy * dy + dz * dz || 1], 7 * j)
  }
  return out
}
// The nearest point on them, left in `out`, and how far away it is, squared.
// The same continuous boundary applies to the two sides of a contact.
function closest(
  c: Bones,
  x: number,
  y: number,
  z: number,
  out: Float64Array,
  from = 0,
  to = 21,
) {
  let best = Infinity
  for (let j = from; j < to; j += 7) {
    const dx = c[j + 3],
      dy = c[j + 4],
      dz = c[j + 5]
    let t =
      ((x - c[j]) * dx + (y - c[j + 1]) * dy + (z - c[j + 2]) * dz) / c[j + 6]
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const px = c[j] + t * dx,
      py = c[j + 1] + t * dy,
      pz = c[j + 2] + t * dz
    const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2
    if (d < best) {
      best = d
      out[0] = px
      out[1] = py
      out[2] = pz
    }
  }
  return best
}
// Which of the three can be nearest to a point of a patch that is this wide: where in
// the numbers they begin and end. `closest` has been asked about each by itself.
const away = [0, 0, 0],
  span = { from: 0, to: 21 }
function nearby(wide: number) {
  const far = Math.sqrt(Math.min(away[0], away[1], away[2])) + wide,
    far2 = far * far
  span.from = 0
  span.to = 21
  while (away[span.from / 7] > far2) span.from += 7
  while (away[span.to / 7 - 1] > far2) span.to -= 7
}
const spot = new Float64Array(3)
// The nearest point of all three, and how far each of them is, squared.
function closestOf(
  c: Bones,
  x: number,
  y: number,
  z: number,
  out: Float64Array,
) {
  let best = Infinity
  for (let j = 0; j < 3; j++) {
    const far = (away[j] = closest(c, x, y, z, spot, 7 * j, 7 * j + 7))
    if (far >= best) continue
    best = far
    out[0] = spot[0]
    out[1] = spot[1]
    out[2] = spot[2]
  }
  return best
}

// Skin shears only so much. While a push never changes faster than the distance
// between two points, the skin cannot fold through itself. A nail stays put, and
// the skin rooted beside it gives less.
const shear = [0, 0.5, 0.65, 0.8]
type Seams = {
  // The edges of the skin on each digit, thumb to little finger, end to end, and
  // for each vertex the edges that end there, in order.
  pairs: Uint16Array
  give: Float32Array
  from: number[]
  start: Uint32Array
  meet: Uint32Array
  // What lies at the other end of each of those.
  other: Uint16Array
  // Whether it has edges on each digit, one bit each.
  on: Uint8Array
  // The patches of each digit's nail, and of its other skin past the web.
  plate: number[][]
  skin: Block[][]
  // What tells where they are: the middles of the first, and of each block.
  seen: Uint16Array[]
}
// Patches that lie together, the vertex amid them, and how far they reach from it.
type Block = {
  patches: number[]
  middles: Uint16Array
  middle: number
  reach: number
}
// A contact test poses only some of the vertices, so keep to those.
const whole = {}
// Where on the straight hand the webs between the fingers end.
const past = 7
const seams = new WeakMap<object, Seams>()
function skinSeams(
  ids: Uint8Array,
  rest: Float32Array,
  vertices?: Uint16Array,
) {
  let made = seams.get(vertices ?? whole)
  if (made) return made
  const { index, n, nail } = anatomy()
  // Steps from the nearest nail.
  const steps = Uint8Array.from(nail, (x) => (x ? 0 : 3))
  for (const step of [1, 2])
    for (let i = 0; i < index.length; i++) {
      const a = index[i],
        b = index[i % 3 === 2 ? i - 2 : i + 1]
      if (steps[a] === step - 1) steps[b] = Math.min(steps[b], step)
      if (steps[b] === step - 1) steps[a] = Math.min(steps[a], step)
    }
  const used = new Uint8Array(n).fill(vertices ? 0 : 1)
  for (const v of vertices ?? []) used[v] = 1
  // The sides met so far, as a list at the lower corner of each.
  const last = new Int32Array(n).fill(-1),
    before = new Int32Array(index.length),
    corner = new Uint16Array(index.length)
  let met = 0
  const found: number[][] = [[], [], [], [], []]
  for (let i = 0; i < index.length; i++) {
    const a = index[i],
      b = index[i % 3 === 2 ? i - 2 : i + 1]
    const [from, to] = a < b ? [a, b] : [b, a]
    const d = Math.max(ids[from], ids[to]) - 1
    if (d < 0 || !used[from] || !used[to] || !(steps[from] || steps[to]))
      continue
    let e = last[from]
    while (e >= 0 && corner[e] !== to) e = before[e]
    if (e >= 0) continue
    before[met] = last[from]
    corner[met] = to
    last[from] = met++
    found[d].push(from, to)
  }
  const from = [0]
  for (const x of found) from.push(from.at(-1)! + x.length / 2)
  const pairs = new Uint16Array(found.flat())
  const start = new Uint32Array(n + 1)
  for (const v of pairs) start[v + 1]++
  for (let v = 0; v < n; v++) start[v + 1] += start[v]
  const on = new Uint8Array(n)
  found.forEach((x, d) => {
    for (const v of x) on[v] |= 1 << d
  })
  const at = start.slice(),
    meet = new Uint32Array(pairs.length),
    other = new Uint16Array(pairs.length)
  pairs.forEach((v, k) => {
    other[at[v]] = pairs[k ^ 1]
    meet[at[v]++] = k >> 1
  })
  const {
    bone,
    nail: hard,
    skin: list,
    from: begin,
    middle,
    reach,
  } = patches(vertices)
  const plate: number[][] = [[], [], [], [], []],
    cells = new Map<string, number[]>()
  bone.forEach((bone, g) => {
    const d = digitOf[bone]
    if (d < 0) return
    if (hard[g]) plate[d].push(g)
    else if (
      !d ||
      list.subarray(begin[g], begin[g + 1]).some((i) => rest[3 * i] >= past)
    ) {
      const cell = [d, bone, ...rest.subarray(3 * middle[g], 3 * middle[g] + 3)]
      const key = cell.map((x, i) => (i < 2 ? x : Math.floor(x / 9))).join()
      const block = cells.get(key)
      if (block) block.push(g)
      else cells.set(key, [g])
    }
  })
  const skin: Block[][] = [[], [], [], [], []]
  for (const [key, patches] of cells) {
    const far = (g: number, h: number) =>
      Math.hypot(
        ...[0, 1, 2].map(
          (c) => rest[3 * middle[g] + c] - rest[3 * middle[h] + c],
        ),
      )
    const wide = patches.map((g) =>
      Math.max(...patches.map((h) => 2 * far(g, h) + reach[h])),
    )
    const amid = wide.indexOf(Math.min(...wide))
    skin[Number(key[0])].push({
      patches,
      middles: Uint16Array.from(patches, (g) => middle[g]),
      middle: middle[patches[amid]],
      reach: wide[amid],
    })
  }
  made = {
    pairs,
    give: Float32Array.from(
      { length: pairs.length / 2 },
      (_, e) =>
        shear[
          Math.max(1, Math.min(steps[pairs[2 * e]], steps[pairs[2 * e + 1]]))
        ],
    ),
    from,
    start,
    meet,
    other,
    on,
    plate,
    skin,
    seen: skin.map((blocks, d) =>
      Uint16Array.from([
        ...plate[d].map((g) => middle[g]),
        ...blocks.map((block) => block.middle),
      ]),
    ),
  }
  seams.set(vertices ?? whole, made)
  return made
}
// How gradually skin flattens around a contact.
const roll = 2.2
// Another finger that this one meets: its bones, where the web ends, how far off centre
// the two part, whether a pick stands between them, and which bones to look at.
type Meeting = {
  j: number
  chain: Bones
  web: number[]
  wider: number
  split: boolean | undefined
  from: number
  to: number
}
const push = new Float32Array(3 * 65536)
// The skin that is pushed. Nothing else has to be looked at or cleared.
const pushed = new Uint16Array(65536),
  isPushed = new Uint8Array(65536)
let count = 0
function shift(v: number) {
  if (isPushed[v]) return
  isPushed[v] = 1
  pushed[count++] = v
}
// The edges still to look at, one bit each: this time round, and the next.
let lists = [new Int32Array(), new Int32Array()]
// Edges with skin at one end that has not been carried yet.
let unseen = new Uint32Array()
const one = new Uint16Array(1)
function easePush(
  pos: Float32Array,
  seam: Seams,
  d: number,
  nail: ArrayLike<number>,
) {
  const { pairs, give, start, meet, other, on } = seam
  const beside: number[] = []
  const known = laidSoFar()
  const from = seam.from[d],
    to = seam.from[d + 1]
  const words = ((to - from) >> 5) + 1
  if (lists[0].length < words)
    lists = [new Int32Array(words), new Int32Array(words)]
  let [due, later] = lists
  due.fill(0, 0, words)
  later.fill(0, 0, words)
  // Only an edge with a push at one end can be stretched, and one that is not stays
  // so until an end of it moves.
  let any = false
  unseen = unseen.length < meet.length ? new Uint32Array(meet.length) : unseen
  let hidden = 0
  const stretched = (e: number, i: number, j: number) => {
    const x = push[i] - push[j],
      y = push[i + 1] - push[j + 1],
      z = push[i + 2] - push[j + 2]
    const dx = pos[i] - pos[j],
      dy = pos[i + 1] - pos[j + 1],
      dz = pos[i + 2] - pos[j + 2]
    const most = give[e]
    return x * x + y * y + z * z > most * most * (dx * dx + dy * dy + dz * dz)
  }
  for (let k = 0; k < count; k++) {
    const v = pushed[k],
      j = 3 * v
    if (!(on[v] & (1 << d))) continue
    const px = push[j],
      py = push[j + 1],
      pz = push[j + 2]
    for (let l = start[v], end = start[v + 1]; l < end; l++) {
      const e = meet[l]
      if (e < from || e >= to) continue
      const u = other[l]
      // An edge between two of them is looked at once.
      if (u < v && isPushed[u]) continue
      const i = 3 * u
      const x = push[i] - px,
        y = push[i + 1] - py,
        z = push[i + 2] - pz
      if (x * x + y * y + z * z < 1e-6) continue
      if (known && !(known[u] && known[v])) {
        unseen[hidden++] = l
        beside.push(u, v)
      } else if (stretched(e, i, j)) {
        due[(e - from) >> 5] |= 1 << ((e - from) & 31)
        any = true
      }
    }
  }
  if (hidden) {
    look(beside)
    for (let h = 0; h < hidden; h++) {
      const e = meet[unseen[h]]
      if (!stretched(e, 3 * pairs[2 * e], 3 * pairs[2 * e + 1])) continue
      due[(e - from) >> 5] |= 1 << ((e - from) & 31)
      any = true
    }
  }
  if (!any) return
  for (let pass = 0; pass < 8; pass++) {
    let clear = true
    for (let w = 0; w < words; w++)
      while (due[w]) {
        const low = due[w] & -due[w]
        due[w] ^= low
        const now = 32 * w + 31 - Math.clz32(low),
          e = from + now
        const u = pairs[2 * e],
          v = pairs[2 * e + 1]
        const i = 3 * u,
          j = 3 * v
        const x = push[i] - push[j],
          y = push[i + 1] - push[j + 1],
          z = push[i + 2] - push[j + 2]
        const apart = x * x + y * y + z * z
        if (apart < 1e-6) continue
        if (known)
          for (let side = 0; side < 2; side++) {
            one[0] = side ? v : u
            if (!known[one[0]]) look(one)
          }
        const dx = pos[i] - pos[j],
          dy = pos[i + 1] - pos[j + 1],
          dz = pos[i + 2] - pos[j + 2]
        const length = dx * dx + dy * dy + dz * dz,
          most = give[e]
        if (apart <= most * most * length) continue
        const a = nail[u] ? 0 : 1,
          b = nail[v] ? 0 : 1
        const by = (1 - most * Math.sqrt(length / apart)) / (a + b)
        if (a) {
          push[i] -= by * x
          push[i + 1] -= by * y
          push[i + 2] -= by * z
        }
        if (b) {
          push[j] += by * x
          push[j + 1] += by * y
          push[j + 2] += by * z
        }
        // An edge that was not stretched stays so until one of its ends moves.
        for (let side = a ? 0 : 1; side <= b; side++) {
          const moved = side ? v : u
          shift(moved)
          for (let l = start[moved], end = start[moved + 1]; l < end; l++) {
            const next = meet[l] - from
            if (next < 0 || meet[l] >= to) continue
            if (next > now) due[next >> 5] |= 1 << (next & 31)
            else later[next >> 5] |= 1 << (next & 31)
          }
        }
        clear = false
      }
    if (clear) return
    const next = later
    later = due
    due = next
  }
}
/**
 * What a pick between thumb and index does to the skin: how far it has pressed
 * each point, and how much of a wall it is there, so that it parts the two by
 * itself. Only these points were pressed.
 */
export type Held = {
  pressed: Float32Array
  wall: Float32Array
  at: Uint16Array
  count: number
}
/** How far each finger gave way to the next, and which skin did. */
export class Parting {
  private at = new Uint16Array(0)
  private by = new Float32Array(0)
  take(at: Uint16Array, by: Float32Array) {
    this.at = at.slice()
    this.by = new Float32Array(3 * at.length)
    at.forEach((v, l) => {
      for (let n = 0; n < 3; n++) this.by[3 * l + n] = by[3 * v + n]
    })
  }
  /** Does the same again to a hand that has hardly moved since. */
  repeat(pos: Float32Array) {
    const { at, by } = this
    askFor(at)
    for (let l = 0; l < at.length; l++) {
      const k = 3 * at[l]
      pos[k] += by[3 * l]
      pos[k + 1] += by[3 * l + 1]
      pos[k + 2] += by[3 * l + 2]
    }
  }
}
const a = new Float64Array(3),
  b = new Float64Array(3)
/** Pushes one vertex of a finger off those it meets. */
function part(
  pos: Float32Array,
  i: number,
  along: number,
  sign: number,
  own: Bones,
  from: number,
  to: number,
  met: Meeting[],
  wall: number,
) {
  const k = 3 * i
  let x = pos[k] + push[k],
    y = pos[k + 1] + push[k + 1],
    z = sign * (pos[k + 2] + push[k + 2])
  // How far its own bones are, until it moves.
  let da = -1,
    moved = false
  for (let m = 0; m < met.length; m++) {
    const { chain, web, wider, split, from: first, to: last } = met[m]
    let free = Math.min(1, Math.max(0, (along - web[0]) / web[1]))
    if (split) free *= 1 - wall
    if (!free) continue
    const db = closest(chain, x, y, z, b, first, last)
    if (db > 225) continue
    if (da < 0) da = closest(own, x, y, z, a, from, to)
    if (db - da > 150) continue
    const nx = a[0] - b[0],
      ny = a[1] - b[1],
      nz = a[2] - b[2]
    const r = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (r < 1) continue
    // Flesh rolls into a contact, so the push starts gently ahead of it. A
    // hard start would leave a rim, like a facet cut with a knife.
    const deep = 1.16 + (da - db - wider) / (2 * r)
    if (!(deep > -roll)) continue
    const delta =
      deep > roll ? Math.min(8, deep) : (deep + roll) ** 2 / (4 * roll)
    // Retain some of the slope on either side of the contact.
    // Projecting every vertex onto the bisector can
    // invert adjacent triangles when two tightly curled fingers meet.
    const t = (delta * free * 0.88) / r
    x += nx * t
    y += ny * t
    z += nz * t
    da = -1
    moved = true
  }
  if (!moved) return
  push[k] = x - pos[k]
  push[k + 1] = y - pos[k + 1]
  push[k + 2] = sign * z - pos[k + 2]
  shift(i)
}
// Neighbouring pads flatten where the fingers meet. Keep the bones fixed.
// Do this before the normals are computed, so a grazing contact has no seam.
export function separatePads(
  pos: Float32Array,
  ids: Uint8Array,
  rest: Float32Array,
  fingers: HandReport['fingers'],
  sign = 1,
  vertices?: Uint16Array,
  held?: Held,
  parting?: Parting,
) {
  // Begin past the webs. Skin that joins two fingers cannot be parted. Both
  // sides of a web part together: where it begins, and over what length.
  const webs = [
    [-24, 13],
    [15.5, 10],
    [15, 13],
    [7, 13],
  ]
  const lines = [
    fingers.thumb,
    fingers.index,
    fingers.middle,
    fingers.ring,
    fingers.pinky,
  ]
  const chains = lines.map(bones)
  // Most pairs of fingers are nowhere near each other. A finger can also cross
  // over its neighbour and meet the one beyond.
  const near: number[][] = chains.map(() => [])
  for (let d = 0; d < 5; d++)
    for (let j = d + 1; j <= Math.min(4, d ? d + 2 : 1); j++) {
      let gap = Infinity
      for (let n = 0; n <= 12; n++) {
        const k = Math.min(2, Math.floor(n / 4)),
          t = n / 4 - k
        const [p, q] = [lines[d][k], lines[d][k + 1]]
        gap = Math.min(
          gap,
          closest(
            chains[j],
            p[0] + t * (q[0] - p[0]),
            p[1] + t * (q[1] - p[1]),
            p[2] + t * (q[2] - p[2]),
            a,
          ),
        )
      }
      if (gap > 676) continue
      near[d].push(j)
      near[j].push(d)
    }
  if (!held && !near.some((x) => x.length)) {
    parting?.take(pushed.subarray(0, 0), push)
    return
  }
  for (let l = 0; l < (held?.count ?? 0); l++) {
    const i = held!.at[l]
    for (let k = 3 * i; k < 3 * i + 3; k++) push[k] = held!.pressed[k]
    shift(i)
  }
  const { nail } = anatomy()
  const seam = skinSeams(ids, rest, vertices)
  const {
    skin: list,
    from,
    middle,
    reach,
    close,
    bone,
  }: Patches = patches(vertices)
  near.forEach((others, d) => others.length && look(seam.seen[d]))
  // A nail cannot flatten. Where one would cut into the next finger, the whole
  // tip gives way, and the nail moves with it.
  const aside = chains.map(() => [0, 0, 0])
  for (let d = 0; d < 5; d++)
    for (const j of near[d]) {
      if (!d || !j) continue
      let most = 0
      const way = [0, 0, 0]
      const plates = seam.plate[d].filter((g) => {
        const c = 3 * middle[g]
        const far = closest(chains[j], pos[c], pos[c + 1], sign * pos[c + 2], b)
        return far <= (10 + reach[g]) ** 2
      })
      ask(plates)
      for (const g of plates) {
        for (let l = from[g]; l < from[g + 1]; l++) {
          const k = 3 * list[l]
          const x = pos[k],
            y = pos[k + 1],
            z = sign * pos[k + 2]
          const db = closest(chains[j], x, y, z, b)
          if (db > 100) continue
          const da = closest(chains[d], x, y, z, a)
          const nx = a[0] - b[0],
            ny = a[1] - b[1],
            nz = a[2] - b[2]
          const r = Math.sqrt(nx * nx + ny * ny + nz * nz)
          const past = 0.3 + (da - db) / (2 * r)
          if (past <= most || r < 1) continue
          most = past
          way[0] = nx / r
          way[1] = ny / r
          way[2] = nz / r
        }
      }
      const by = Math.min(2, most)
      way.forEach((w, n) => (aside[d][n] += by * w))
    }
  near.forEach((others, d) => {
    if (!others.length) return
    const [ox, oy, oz] = aside[d]
    if (ox || oy || oz)
      for (const g of seam.plate[d])
        for (let l = from[g]; l < from[g + 1]; l++) {
          const i = list[l]
          push[3 * i] += ox
          push[3 * i + 1] += oy
          push[3 * i + 2] += sign * oz
          shift(i)
        }
    const own = chains[d]
    const meetings: Meeting[] = others.map((j) => ({
      j,
      chain: chains[j],
      web: webs[Math.min(d, j)],
      // The thumb is broader than the finger it meets, so their shared boundary
      // lies off centre. The fingers are alike.
      wider: d ? (j ? 0 : -36) : 36,
      split: held && d + j < 3,
      from: 0,
      to: 21,
    }))
    // Which of them skin within `reach` of this vertex can meet, one bit each. For each
    // of those `spans` tells which bones to look at, and then which of its own.
    const meets = (
      v: number,
      reach: number,
      link: number,
      spans?: number[],
      // How far the rest of it is at most, where that is known better.
      close = reach,
    ) => {
      const c = 3 * v
      const x = pos[c] + push[c],
        y = pos[c + 1] + push[c + 1],
        z = sign * (pos[c + 2] + push[c + 2])
      // Its own bone is near enough to its nearest one.
      const home = closest(own, x, y, z, a, link, link + 7)
      let met = 0
      for (let m = 0; m < meetings.length; m++) {
        const far = closestOf(meetings[m].chain, x, y, z, b)
        if (far >= (15 + close) ** 2) continue
        const nx = a[0] - b[0],
          ny = a[1] - b[1],
          nz = a[2] - b[2]
        const apart = Math.sqrt(nx * nx + ny * ny + nz * nz)
        // How far this skin is on its own side of where the two fingers meet.
        // Bones that are not parallel stretch that distance a little.
        if (
          far - home + meetings[m].wider >=
          2 * apart * (1.16 + roll + 0.6 * reach) + 0.6 * reach
        )
          continue
        met |= 1 << m
        if (!spans) continue
        nearby(reach)
        spans.push(span.from, span.to)
      }
      if (met && spans) {
        closestOf(own, x, y, z, b)
        nearby(reach)
        spans.push(span.from, span.to)
      }
      return met
    }
    const linkOf = (g: number) => 7 * ((bone[g] - 2) % 3)
    const blocks = seam.skin[d].filter((block) =>
      meets(block.middle, block.reach, linkOf(block.patches[0])),
    )
    // A complete CPU skin already has every centre. On a partial skin,
    // read the existing typed arrays directly, in the same vertex order.
    if (laidSoFar()) for (const block of blocks) look(block.middles)
    // The patches that meet some finger, and which.
    const some: number[] = [],
      which: number[] = [],
      spans: number[] = []
    for (const block of blocks)
      for (const g of block.patches) {
        const known = !vertices && asCarried(g)
        const met = meets(
          middle[g],
          reach[g],
          linkOf(g),
          spans,
          known ? close[g] : reach[g],
        )
        if (!met) continue
        some.push(g)
        which.push(met)
      }
    ask(some)
    const met: Meeting[] = []
    let next = 0
    for (let n = 0; n < some.length; n++) {
      const g = some[n]
      met.length = 0
      for (let m = 0; m < meetings.length; m++) {
        if (!(which[n] & (1 << m))) continue
        meetings[m].from = spans[next++]
        meetings[m].to = spans[next++]
        met.push(meetings[m])
      }
      const first = spans[next++],
        last = spans[next++]
      for (let l = from[g]; l < from[g + 1]; l++) {
        const i = list[l]
        // Past the web.
        if (d && rest[3 * i] < past) continue
        part(
          pos,
          i,
          rest[3 * i],
          sign,
          own,
          first,
          last,
          met,
          held?.wall[i] ?? 0,
        )
      }
    }
  })
  near.forEach((others, d) => {
    if (held || others.length) easePush(pos, seam, d, nail)
  })
  parting?.take(pushed.subarray(0, count), push)
  askFor(pushed, count)
  while (count) {
    const v = pushed[--count],
      k = 3 * v
    isPushed[v] = 0
    pos[k] += push[k]
    pos[k + 1] += push[k + 1]
    pos[k + 2] += push[k + 2]
    push[k] = push[k + 1] = push[k + 2] = 0
  }
}

// All the skin of every patch that may reach into a part of space. `inside` tells
// how deep a point lies in it, below nought outside. By now the strings and the
// other fingers have moved the skin, no further than this where it is not known.
const moved = 20
const some = new Uint16Array(65536)
// What the last of these moved.
let stirred: number[] | undefined
function around(
  pos: Float32Array,
  inside: (x: number, y: number, z: number) => number,
) {
  const all = patches()
  const { skin, from, blocks } = all
  const far = strayed(stirred)
  const may = (pieces: Pieces, g: number) => {
    const c = 3 * pieces.middle[g]
    // The middle may have gone one way and the rest of the piece the other.
    const by = far ? 2 * (pieces === blocks ? far.block : far.patch)[g] : moved
    return inside(pos[c], pos[c + 1], pos[c + 2]) >= -pieces.close[g] - by
  }
  const found = search(all, may)
  ask(found)
  stirred = found
  let n = 0
  for (const g of found)
    for (let l = from[g]; l < from[g + 1]; l++) some[n++] = skin[l]
  return some.subarray(0, n)
}
// Flesh gives where it meets the neck. Skin over the board rolls onto it and
// the fret crowns, and skin beside it flattens against the edge and the back.
// The bound between adjacent sample vertices accounts for skin triangles
// spanning a wire. The string contact fit is above this surface.
const core = 8
// Skin wrapped around the edge of the board keeps this far from its side. The
// corner is square, and a wide triangle would cut it.
const side = 1.9
export function fitFingerboard(pos: Float32Array, spec: Spec, brace = 0) {
  const radius = spec.radius ?? (spec.id === 'electric' ? 241 : 400)
  const crown = spec.crown ?? 1.1
  const width = (spec.width[1] - spec.width[0]) / spec.scale
  const end = spec.frames['1:' + spec.frets].contact[2] + 6
  const joint = spec.joint ?? (spec.id === 'electric' ? 17 : 14)
  const neck = spec.scale * (1 - 2 ** (-joint / 12)) + 10
  const board = (x: number, y: number, z: number) => {
    const far = Math.min(3.75 - y, z + 5.2, end - z),
      half = spec.width[0] / 2 + width * z + side
    if (y >= -5.9 || half < 1) return Math.min(far, half - Math.abs(x))
    // Under the board the neck is round, and no deeper than this.
    const deep = 19.3
    const out = Math.hypot(x / half, (y + 5.9) / deep) - 1
    return Math.min(far, -out * Math.min(half, deep))
  }
  for (const i of around(pos, board)) {
    const k = i * 3
    const x = pos[k],
      y = pos[k + 1],
      z = pos[k + 2]
    // The nut stands higher than the board and ends it.
    const nut = 1 - smooth(z / 2)
    // The lip at the edge reaches 1.2 mm above that.
    if (y > 2.55 + 1.2 * nut || y < -26 || z < -5.2 || z > end) continue
    const across = Math.abs(x)
    const half = spec.width[0] / 2 + width * z
    const beside = half + side - across
    if (beside <= 0) continue
    if (y < -5.9) {
      // The back of the neck, as in the Blender loft.
      if (z < 0 || z > neck) continue
      // A thumb pad touches the wood. Skin rounding the edge stands clear of it.
      const atEdge = clamp(1 + (y + 5.9) / 7)
      // When braced, a stretched skin triangle can cut the curve
      // between two vertices that both clear it. Allow for that on
      // the flanks, leaving the centre of the thumb pad on the wood.
      const palm = brace && brace * smooth((x / half - 0.2) / 0.45)
      const edge = brace && brace * smooth((-x / half - 0.8) / 0.105)
      const air = 0.1 + 1.1 * atEdge + (1.12 * palm + 0.75 * edge) * (1 - atEdge)
      const depth = 15 + air + (3 * z) / neck
      const out = 1 / Math.hypot(across / (half + air), (y + 5.9) / depth)
      if (!(out > 1)) continue
      const give = 7 + 3 * palm + 2 * edge
      const move = Math.min(1, give / (Math.hypot(x, y + 5.9) * (out - 1)))
      const by = 1 + (out - 1) * move
      pos[k] = x * by
      pos[k + 1] = -5.9 + (y + 5.9) * by
      continue
    }
    const fret = Math.min(
      spec.frets,
      Math.max(1, Math.round(-12 * Math.log2(1 - z / spec.scale))),
    )
    const wire = spec.frames['1:' + fret].contact
    const top =
      wire[1] -
      spec.paths[5].radius +
      (wire[0] * wire[0] - x * x) / (2 * radius)
    const distance = Math.abs(z - wire[2])
    const board =
      top + 0.12 - crown * Math.min(0.97, Math.max(0, (distance - 1.28) / 1.25))
    const floor = board + nut * (2.35 - (x * x) / (2 * radius) - board)
    // Flesh bridges from the outer string to the edge, then wraps around it. It
    // moves straight out from a point inside the board, so skin that was
    // together stays together.
    const inside = half - across
    const lip = 1.2 * clamp(1 - (inside - 1) / 2.5)
    const right = core - inside,
      above = y - floor + core
    if (right <= 0) pos[k + 1] = Math.max(y, floor)
    else {
      // Further down the side it comes in to where the back of the neck takes over.
      const clear = 1.2 + (side - 1.2) * smooth((y + 5.9) / 3)
      const out =
        1 /
        ((right / (core + clear)) ** 12 +
          (Math.max(0, above) / (core + lip)) ** 12) **
          (1 / 12)
      if (out <= 1) continue
      pos[k] = Math.sign(x) * (half - core + right * out)
      if (above > 0) pos[k + 1] = floor - core + above * out
    }
  }
}

// At the first fret the root of the index rests against the side of the
// headstock, which is a plain block there.
const block = { acoustic: 40.6, electric: 35.6 }
export function fitHeadstock(pos: Float32Array, spec: Spec) {
  const half = block[spec.id],
    tall = 9.2
  const head = (x: number, y: number, z: number) =>
    Math.min(2.2 - z, z + 40, tall - Math.abs(y + 14), half - Math.abs(x))
  for (const i of around(pos, head)) {
    const k = 3 * i
    const x = pos[k],
      y = pos[k + 1] + 14,
      z = pos[k + 2]
    if (z > 2.2 || z < -40 || Math.abs(y) >= tall) continue
    // It moves straight out from inside, and rounds every edge.
    const right = Math.abs(x) - half + tall,
      front = Math.max(0, z - 2.2 + tall)
    if (right <= 0 || right >= tall) continue
    const near = (right ** 8 + Math.abs(y) ** 8 + front ** 8) ** (1 / 8)
    const by = tall / near - 1
    if (by <= 0) continue
    const move = Math.min(1, 5 / (by * Math.hypot(right, y, front)))
    pos[k] += Math.sign(x) * right * by * move
    pos[k + 1] += y * by * move
    pos[k + 2] += front * by * move
  }
}

// High on the neck the palm and the thumb rest against the side of the body and
// lie over its edge. The flesh spreads there instead of sinking in. A hand can
// only give so much, so `most` limits it.
const most = 8.5
// The body has a back as well. A wrist that comes round from behind passes it there,
// far enough away that no triangle cuts the corner.
const backs = { electric: -51, acoustic: -114 }
export function fitBody(pos: Float32Array, spec: Spec) {
  const edge = bodyEdge(spec.id)
  // The heads of the pickguard's screws stand a little above it.
  const guard = spec.id === 'electric' ? 3 : 0.6
  const back = backs[spec.id] - 1.8
  const body = (x: number, y: number, z: number) => {
    const deep = Math.min(z - 330, -3.6 - y, y - back)
    return deep < -40 ? deep : Math.min(deep, 2.4 - edge(x, z))
  }
  for (const i of around(pos, body)) {
    const k = 3 * i
    const z = pos[k + 2]
    if (z < 330 || pos[k + 1] > -3.6 || pos[k + 1] < back) continue
    const x = pos[k],
      y = pos[k + 1]
    const inside = 2.4 - edge(x, z)
    if (inside <= 0) continue
    // The skin rounds the corner, so no triangle cuts across it.
    const top =
      -6.1 +
      guard * clamp((inside - 1.6) / 1.4) +
      1.2 * clamp(1 - (inside - 1.7) / 3)
    if (y >= top) continue
    // Which way out: to the side, and over the edge of the top or of the back.
    const down = y - back < core
    const right = core - inside,
      above = down ? core - (y - back) : y - top + core
    let out = 0,
      rise = 0
    if (right <= 0) rise = down ? y - back : top - y
    else if (above <= 0) out = inside
    else {
      const by = core / (right ** 12 + above ** 12) ** (1 / 12) - 1
      if (by <= 0) continue
      out = right * by
      rise = above * by
    }
    if (down) rise = -rise
    const far = Math.hypot(out, rise)
    const move = far > most ? most / far : 1
    if (out) {
      const a = edge(x + 1, z) - edge(x - 1, z),
        b = edge(x, z + 1) - edge(x, z - 1)
      const slope = (move * out) / (Math.hypot(a, b) || 1)
      pos[k] = x + a * slope
      pos[k + 2] = z + b * slope
    }
    pos[k + 1] = y + move * rise
  }
}
