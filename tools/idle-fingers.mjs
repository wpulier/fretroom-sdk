// A finger with nothing to play waits beside its neighbours: low over the strings,
// bent about as much as the next finger, and not far from it. MODEL and SHARD=n/m
// as elsewhere, ONLY=text picks songs by name, SHOW=1 prints the worst moments.
// The limits are read off photographs and lesson films of trained players, scaled
// by the width of a fingertip: a lead player at fret 14, open chords seen along the
// neck and from the front, and one finger for each fret at 5 to 8.
import assert from 'node:assert/strict'
import * as T from 'three'
import { phrase, models, shard } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const { perform } = await import('../src/hands.ts')

const limits = {
  // The pad over the strings. The films show 3 to 10 mm.
  high: 12,
  // The middle joint against that of the finger beside it, in degrees. They show 5 to 20.
  bend: 25,
  // Fingertip to fingertip. 10 to 30 with a chord held, 36 with one finger for each fret.
  apart: 32,
  // Middle joint to middle joint, where fingers touch at 18. They show 18 to 28,
  // and 31 with one finger for each fret.
  joints: 32,
}
const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
const v = (p) => new T.Vector3(...p)
const bend = ([a, b, c]) =>
  T.MathUtils.radToDeg(
    v(b)
      .sub(v(a))
      .angleTo(v(c).sub(v(b))),
  )
// How close to a limit a moment is tried with the widest drift.
const margin = { high: 2, bend: 6, apart: 5, joints: 4 }
// The furthest its curves go, in every way that takes one finger from the next.
const drifts = [1, -1].flatMap((aside) =>
  [1, -1].flatMap((up) =>
    [0, 1].map((beside) => ({ sways, finds }) => {
      const way = (k) => ((k + beside) & 1 ? 1 : -1)
      return {
        sways: sways?.map((v, k) =>
          k > 7
            ? v
            : k & 1
              ? 1.5 * aside * way(k >> 1)
              : 2.1 * up * way(k >> 1),
        ),
        finds: finds?.map((v, k) => (k && v ? aside * way(k - 1) : v)),
      }
    }),
  ),
)
// Everything the check has to say about the fingers that wait at one moment.
function waits(o, busy, free, fingers) {
  const out = []
  const flat = Object.values(o.fingers ?? {})
  const shown = (j, back = 5) =>
    fingers[digits[j]] &&
    (busy.has(digits[j]) || free[j] >= back) &&
    flat.filter((f) => Number(f) === j).length < 2
  for (const i of [1, 2, 3, 4]) {
    if (free[i] < 5) continue
    const own = fingers[digits[i]]
    // The index has the edge of the neck in front of it, so it stays higher.
    out.push(['high', i, own[3][1] - 6 - (i > 1 ? 0 : 6)])
    // The closer of the fingers on either side of it.
    const next = [i - 1, i + 1].filter((j) => j && j < 5)
    if (!next.some((j) => shown(j)) || i === 1) continue
    // In a line of single notes one of them may be on its way up or down, and is beside it
    // all the same. A guitarist's index and middle finger are 43 mm apart there at frets 1
    // to 5, and the middle and the ring finger 21.
    const beside = next
      .filter((j) => shown(j, busy.size === 1 ? 0 : 5))
      .map((j) => fingers[digits[j]])
    out.push([
      'bend',
      i,
      Math.min(...beside.map((next) => Math.abs(bend(own) - bend(next)))),
    ])
    // Between two fingers that are far apart it waits in the middle.
    for (const [kind, k] of [
      ['apart', 3],
      ['joints', 1],
    ]) {
      const [one, two] = beside.map((next) => v(next[k]))
      const spread = two ? one.distanceTo(two) / 2 + 4 : 0
      const gap = Math.min(
        ...beside.map((next) => v(own[k]).distanceTo(v(next[k]))),
      )
      out.push([kind, i, gap - Math.max(0, spread - limits[kind])])
    }
  }
  return out
}
let bad = 0
for (const spec of models)
  for (const { id, cues } of shard(songs).filter((s) =>
    s.id.includes(process.env.ONLY ?? ''),
  )) {
    const sample = phrase(spec, cues)
    const end = Math.max(...cues.map((c) => c.at))
    const worst = Object.fromEntries(Object.keys(limits).map((k) => [k, []]))
    const free = [0, 0, 0, 0, 0]
    let seen = 0
    for (let t = 0; t < end; t += 40) {
      const { o, rows } = sample(t)
      const busy = new Set(rows.map((r) => r.finger).filter(Boolean))
      const { fingers } = perform(o, rows, 'fret').fret.report
      for (const i of [1, 2, 3, 4]) {
        // Fingers on their way up or down are moving, not waiting.
        const coming = Object.values(o.transition?.fingers ?? {}).includes(i)
        free[i] =
          busy.has(digits[i]) || coming || o.legato?.length ? 0 : free[i] + 1
      }
      // Up by the body there is no room to wait over the board.
      if (!busy.size || fingers.index[0][2] > 330) continue
      seen += [1, 2, 3, 4].filter((i) => free[i] >= 5).length
      let near = false
      const look = (fingers, how = '') => {
        for (const [kind, i, value] of waits(o, busy, free, fingers)) {
          near ||= value > limits[kind] - margin[kind]
          worst[kind].push({
            t,
            value,
            what: `${digits[i]}, holding ${[...busy].join(' ')}${how}`,
          })
        }
      }
      look(fingers)
      // A waiting finger drifts. However the slow curves of the drift fall together, it
      // stays within the same limits.
      if (near && o.palm)
        for (const [n, pattern] of drifts.entries()) {
          const palm = o.palm.map((p) => ({ ...p, ...pattern(p) }))
          look(
            perform({ ...o, palm }, rows, 'fret').fret.report.fingers,
            `, drift ${n + 1}`,
          )
        }
    }
    const lines = []
    for (const [kind, list] of Object.entries(worst)) {
      const top = []
      for (const m of list.sort((a, b) => b.value - a.value))
        if (top.length < 4 && top.every((p) => Math.abs(p.t - m.t) > 600))
          top.push(m)
      const over = list.filter((m) => m.value > limits[kind])
      if (over.length) bad++
      if (over.length || process.env.SHOW)
        lines.push(
          `  ${kind} ×${over.length} of ${seen}, median ${(list[list.length >> 1]?.value ?? 0).toFixed(1)}: ` +
            top
              .map((m) => `@${m.t} ${m.value.toFixed(1)} (${m.what})`)
              .join(' | '),
        )
    }
    console.log(spec.id, id, lines.length ? '\n' + lines.join('\n') : 'easy')
  }
assert.equal(
  bad,
  0,
  bad + ' kinds of finger that no player would hold like that',
)
