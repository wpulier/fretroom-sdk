// A nail holds the skin around it. When a fingertip presses, the pad spreads on
// the string, but the skin beside the nail stays beside the nail.
import assert from 'node:assert/strict'
import { Vector3 } from 'three/webgpu'
import { Hands, phrase, models } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const { anatomy } = await import('../src/hands/bind.ts')
const { deform } = await import('../src/hands/deform.ts')
const { perform } = await import('../src/hands.ts')
const { p, id, nail, index } = anatomy()
const at = (list, i) => new Vector3().fromArray(list, 3 * i)
const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
// Every bit of skin within 2 mm of a nail, the nearest point of that nail, and
// how far apart they are on the resting hand.
const beside = digits.map((_, d) => {
  const own = [...nail.keys()].filter((i) => id[4 * i] === 3 * d + 4)
  const plate = own.filter((i) => nail[i] > 127)
  return own.flatMap((i) => {
    if (nail[i]) return []
    const [j, gap] = plate.reduce(
      (best, k) => {
        const gap = at(p, i).distanceTo(at(p, k))
        return gap < best[1] ? [k, gap] : best
      },
      [0, 2],
    )
    return gap < 2 ? [[i, j, gap]] : []
  })
})
const edges = digits.map((_, d) => {
  const out = []
  for (let i = 0; i < index.length; i += 3)
    for (const k of [0, 1, 2]) {
      const [a, b] = [index[i + k], index[i + ((k + 1) % 3)]]
      if (
        a < b &&
        [a, b].every((v) => id[4 * v] === 3 * d + 4 && !nail[v]) &&
        at(p, a).distanceTo(at(p, b)) > 0.25
      )
        out.push([a, b])
    }
  return out
})
const worst = { moved: 0 },
  drawn = { most: 0 },
  pulled = [],
  patches = [],
  spread = []
let presses = 0
for (const spec of models) {
  const hands = new Hands()
  for (const { id: song, cues } of songs) {
    const end = Math.max(...cues.map((cue) => cue.at)),
      when = phrase(spec, cues)
    for (let i = 0; i < 6; i++) {
      const t = 300 + ((end - 600) * (i + 0.37)) / 6
      const { o, rows } = when(t)
      hands.update({ ...o, hands: 'both' }, rows)
      const skin = hands.left.geometry.attributes.position.array.slice()
      // The same hand with nothing under its fingertips.
      deform(
        hands.left,
        perform({ ...o, hands: 'both' }, rows, 'both').fret,
        false,
        o,
        [],
        undefined,
        true,
      )
      const loose = hands.left.geometry.attributes.position.array
      for (const finger of new Set(
        rows.filter((r) => r.pressure > 0.9).map((r) => r.finger),
      )) {
        const d = digits.indexOf(finger)
        if (d < 1) continue
        presses++
        for (const [i, j, gap] of beside[d]) {
          const moved = at(skin, i).distanceTo(at(skin, j)) - gap
          if (moved > worst.moved)
            Object.assign(worst, {
              moved,
              where: `${spec.id}, ${song} at ${Math.round(t)} ms, ${finger}`,
            })
        }
        const held = rows.filter((r) => r.pressure > 0.9 && r.finger === finger)
        if (held.length > 1) continue
        const [{ pad }] = held
        let low = Infinity,
          high = -Infinity
        const wide = [skin, loose].map((list) => ({
          list,
          from: Infinity,
          to: -Infinity,
        }))
        for (let i = 0; i < id.length / 4; i++) {
          if (id[4 * i] !== 3 * d + 4 || nail[i]) continue
          const down = loose[3 * i + 1] - skin[3 * i + 1]
          if (down > drawn.most)
            Object.assign(drawn, {
              most: down,
              where: `${spec.id}, ${song} at ${Math.round(t)} ms, ${finger}`,
            })
          if (
            Math.abs(skin[3 * i + 2] - pad[2]) < 3 &&
            skin[3 * i + 1] - pad[1] < 4
          )
            for (const side of wide) {
              side.from = Math.min(side.from, side.list[3 * i])
              side.to = Math.max(side.to, side.list[3 * i])
            }
          if (
            Math.abs(skin[3 * i] - pad[0]) < 3 &&
            skin[3 * i + 1] - pad[1] < 0.35
          ) {
            low = Math.min(low, skin[3 * i + 2])
            high = Math.max(high, skin[3 * i + 2])
          }
        }
        patches.push(high - low)
        spread.push(wide[0].to - wide[0].from - wide[1].to + wide[1].from)
        // How unevenly the visible skin stretches: the difference between the moves
        // of two neighbours, for every millimetre between them.
        let most = 0
        for (const [a, b] of edges[d]) {
          if (Math.min(skin[3 * a + 1], skin[3 * b + 1]) < pad[1] + 0.8)
            continue
          const apart = at(loose, a).sub(at(loose, b))
          const strain =
            at(skin, a).sub(at(skin, b)).sub(apart).length() / apart.length()
          most = Math.max(most, strain)
        }
        pulled.push(most)
      }
    }
  }
}
assert.ok(presses > 100, 'fingers press')
console.log(
  `beside a pressed nail the skin moved at most ${worst.moved.toFixed(2)} mm (${worst.where}, ${presses} presses)`,
)
assert.ok(worst.moved < 0.6, 'a press drags the skin away from the nail')
console.log('PASS the nail holds the skin around it')
// The board flattens a fingertip, it does not pull the skin down to itself. The tip
// sinks a little, stays round above the board and lies on it over a real width.
patches.sort((a, b) => a - b)
const patch = patches[patches.length >> 1]
console.log(
  `a press draws the skin down ${drawn.most.toFixed(2)} mm at most (${drawn.where}), the pad lies on ${patch.toFixed(1)} mm`,
)
// Where fingers touch, they also push each other's skin, so this looks at most presses.
pulled.sort((a, b) => a - b)
const [half, most] = [0.5, 0.9].map(
  (k) => pulled[Math.floor(k * pulled.length)],
)
console.log(
  `its visible skin stretches by ${half.toFixed(2)}, by ${most.toFixed(2)} in the worst tenth`,
)
assert.ok(
  half < 0.5 && most < 0.75,
  'a press pulls a point out of the fingertip',
)
assert.ok(drawn.most < 2, 'a press pulls the fingertip out of its shape')
assert.ok(
  patch > 6.5 && patch < 11,
  'the pad lies on the string over its real width',
)
console.log('PASS a pressed fingertip stays round')
// What the string takes in depth the pad gives in width, along the string.
spread.sort((a, b) => a - b)
const grown = spread[spread.length >> 1]
assert.ok(
  grown > 0.3 && grown < 1.2,
  `a press makes the pad ${grown.toFixed(2)} mm wider`,
)
console.log(`PASS a press makes the pad ${grown.toFixed(2)} mm wider`)

// A pick flattens the skin that lies on it. Past its edge nothing does: the finger
// closes around the edge, and no skin lies flat in the air beside it.
const { outline } = await import('../src/hands/blade.ts')
const edge = outline(24)
function outside(x, y) {
  let best = Infinity,
    inside = false
  edge.forEach(({ x: bx, y: by }, i) => {
    const { x: ax, y: ay } = edge.at(i - 1)
    const t =
      ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) /
      ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
    const k = Math.max(0, Math.min(1, t))
    best = Math.min(
      best,
      Math.hypot(x - ax - k * (bx - ax), y - ay - k * (by - ay)),
    )
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
      inside = !inside
  })
  return inside ? -best : best
}
let held = 0
for (const spec of models) {
  const hands = new Hands()
  for (const { id: song, cues } of songs) {
    const end = Math.max(...cues.map((cue) => cue.at)),
      when = phrase(spec, cues)
    for (const part of [0.3, 0.7]) {
      const { o, rows } = when(end * part)
      hands.update({ ...o, hands: 'both' }, rows)
      if (!hands.pick.visible) continue
      const skin = hands.right.geometry.attributes.position.array
      const turn = hands.pick.quaternion.clone().invert()
      let flat = 0,
        cut = 0,
        around = 0
      for (let i = 0; i < nail.length; i++) {
        if (nail[i] || ![4, 6, 7].includes(id[4 * i])) continue
        const v = at(skin, i)
        v.z *= -1
        v.sub(hands.pick.position).applyQuaternion(turn)
        const past = outside(v.x, v.y),
          side = id[4 * i] === 4 ? -v.z : v.z
        if (past < -0.3 && side > -3) cut = Math.max(cut, 0.5 - side)
        if (past > 1.5 && past < 7 && Math.abs(side - 0.537) < 0.12) flat++
        // Between here and two millimetres in, which skin that closes around it reaches.
        if (past > 1.5 && past < 7 && Math.abs(side + 0.543) < 0.96) around++
      }
      const where = `${spec.id}, ${song} at ${Math.round(end * part)} ms`
      assert.ok(
        cut < 0.25,
        `the pick cuts ${cut.toFixed(2)} mm into the skin (${where})`,
      )
      // A finger that lies at a slant passes the height of the pick too. Skin that is
      // held flat piles up there and leaves nothing below.
      const share = flat / (flat + around)
      assert.ok(
        share < 0.45,
        `${(100 * share).toFixed(0)}% of the skin beside the pick lies flat (${where})`,
      )
      held++
    }
  }
}
assert.ok(held > 10, 'a hand holds the pick')
console.log(
  `PASS ${held} times skin lies flat on the pick and closes around its edge`,
)
