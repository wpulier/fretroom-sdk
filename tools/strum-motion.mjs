// A strumming arm swings, and does not jerk. In 3.11.0 the wrist ran toward the neck while
// the pick went down through the strings. That pulled the elbow 23 mm along the body and
// back with every stroke, at up to 8 g, and the faster the music, the more it shook.
// In film of a player, seen from the front, the wrist swings 0.5 to 0.66 times as far as the
// knuckles and the elbow 0.1 to 0.2 times as far as the wrist, and the hand comes down some
// 15 to 35 degrees off the straight way across the strings, toward the bridge.
// The film has two to three strokes a second, and we have none of faster ones. So the limits
// on how hard the arm is thrown are no film limits. They stand just above ours (20 m/s² at
// the elbow in one song, 42 at the wrist at 220) and far below 3.11.0 (50 to 70 and 53 to 65).
// The pick has to be on each string at the very moment the string lets go, where the string
// is bent, or the note is a miss and stays silent. The first calm arm was up to 16 mm off.
// `pick-motion` asks how far the hand turns over the strings, and `contact-check` how far
// the forearm does. A wrist that takes too little fails the first, too much the second, and
// too sudden a flick runs back here.
// MODEL and SHARD=n/m as elsewhere. SHOW=1 prints every piece.
import assert from 'node:assert/strict'
import * as T from 'three'
import { Hands, phrase, models, shard } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
import { chords } from '../examples/songs/practice.js'
import { pickGap, pickIssue } from '../examples/performance-lab/measure.js'
const { pickStroke } = await import('../src/hands/picking-stroke.ts')
const { planPicking } = await import('../src/touch.ts')
const { planFingerings } = await import('../src/fingering.ts')
const sdk = { planPicking, planFingerings }
const G = { frets: [3, 2, 0, 0, 0, 3], fingers: { 6: 2, 5: 1, 1: 3 } }
const down = { type: 'strum', direction: 'down', spread: 20 }
const up = { type: 'strum', direction: 'up', strings: [1, 2, 3], spread: 20 }
const high = { ...down, strings: [3, 2, 1] }
const bass = { type: 'pluck', string: 6, direction: 'down' }
// The same few strokes over one chord, so many milliseconds apart.
const over = (strokes, gap, count = 12) =>
  Array.from({ length: count }, (_, i) => ({
    at: i * gap,
    ...(i ? {} : { set: G }),
    actions: [strokes[i % strokes.length]],
  }))
const moonrise = songs.find((s) => s.id === 'moonrise')
const pieces = [
  ...[60, 90, 140, 180, 220].map((bpm) => ({
    name: `down and up at ${bpm}`,
    cues: over([down, up], Math.round(30000 / bpm), Math.ceil(bpm / 7) + 2),
    even: true,
    // As in the film.
    slow: bpm < 100,
  })),
  { name: 'strums that stop', cues: over([down, up], 167, 10) },
  { name: 'a strum now and then', cues: over([down, up], 700, 6) },
  ...[100, 160].map((bpm) => ({
    name: `bass notes and strums at ${bpm}`,
    cues: chords(sdk, { names: 'C Am', style: 'pick', bpm }).cues,
  })),
  { name: moonrise.id, cues: moonrise.cues },
]
const step = 4
const less = (a, b) => a.map((v, i) => v - b[i])
const size = (a) => Math.hypot(...a)
const front = ([x, , z]) => [x, z]
const failed = []
const must = (ok, text) => ok || failed.push(text)
for (const spec of models) {
  for (const { name, cues, even, slow } of shard(pieces)) {
    const at = phrase(spec, cues)
    const hands = new Hands()
    const paths = { knuckles: [], wrist: [], elbow: [] }
    for (let t = 700; t < 3300; t += step) {
      const { o, rows } = at(t)
      const { pick } = hands.pose({ ...o, hands: 'both' }, rows).report
      const { index, middle } = pick.fingers
      paths.knuckles.push(index[0].map((v, i) => (v + middle[0][i]) / 2))
      paths.wrist.push(pick.wrist)
      paths.elbow.push(pick.elbow)
    }
    // Every string at the moment the pick lets it go.
    const met = []
    for (const [i, { at: from }] of cues.entries()) {
      const until = cues[i + 1]?.at ?? from + 200
      if (from > 6000) break
      for (const { age } of at(from).o.strokes)
        if (age <= 0 && from - age < until) met.push(from - age)
    }
    let missed = 0
    for (const t of met) {
      const { o, rows } = at(t)
      hands.update({ ...o, hands: 'pick' }, rows)
      for (const h of o.strokes)
        if (Math.abs(h.age) < 1e-6 && (h.player ?? 'pick') === 'pick')
          missed += !!pickIssue(pickGap(T, hands.pick, rows[6 - h.string]))
    }
    must(met.length > 5, `${spec.id} ${name}: nothing is played`)
    must(
      !missed,
      `${spec.id} ${name}: the pick is not on the string in ${missed} of ${met.length} notes`,
    )
    hands.dispose()
    const speeds = Object.fromEntries(
      Object.entries(paths).map(([part, l]) => [
        part,
        l.slice(1).map((p, i) => less(p, l[i]).map((v) => v / step)),
      ]),
    )
    // In m/s².
    const thrown = (part) =>
      Math.max(
        ...speeds[part]
          .slice(1)
          .map((v, i) => (size(less(v, speeds[part][i])) / step) * 1000),
      )
    const [elbow, wrist] = ['elbow', 'wrist'].map(thrown)
    const text = [
      `the elbow is thrown at ${elbow.toFixed(0)} and the wrist at ${wrist.toFixed(0)} m/s²`,
    ]
    const label = `${spec.id} ${name}: `
    must(elbow < 20 && wrist < 45, label + text[0])
    if (even) {
      // The line that lies best along the way of the knuckles.
      const flat = paths.knuckles.map(front)
      const [x, z] = [0, 1].map(
        (i) => flat.reduce((sum, p) => sum + p[i], 0) / flat.length,
      )
      const [xx, zz, xz] = flat.reduce(
        ([a, b, c], p) => [
          a + (p[0] - x) ** 2,
          b + (p[1] - z) ** 2,
          c + (p[0] - x) * (p[1] - z),
        ],
        [0, 0, 0],
      )
      const slant = (Math.atan2(2 * xz, xx - zz) * 90) / Math.PI
      const way = (slant * Math.PI) / 180
      const along = (p) => {
        const [x, z] = front(p)
        return x * Math.cos(way) + z * Math.sin(way)
      }
      const swings = (part) => {
        const l = paths[part].map(along)
        const mean = l.reduce((sum, v) => sum + v, 0) / l.length
        return Math.sqrt(l.reduce((sum, v) => sum + (v - mean) ** 2, 0))
      }
      const [beside, slides] = ['wrist', 'elbow'].map(
        (part) => swings(part) / swings('knuckles'),
      )
      // While the hand is on its way, the wrist never stops or runs back.
      const [k, w] = ['knuckles', 'wrist'].map((l) => speeds[l].map(along))
      const top = Math.max(...k.map(Math.abs))
      const least = Math.min(
        ...k.flatMap((v, i) => (Math.abs(v) > 0.6 * top ? [w[i] / v] : [])),
      )
      text.push(
        `the wrist swings ${beside.toFixed(2)} times as far as the knuckles`,
        `it goes ${least.toFixed(2)} times as fast at least`,
        `the elbow swings ${slides.toFixed(2)} times as far as the knuckles and ${(slides / beside).toFixed(2)} times as far as the wrist`,
        `the hand comes down ${slant.toFixed(0)} degrees toward the bridge`,
      )
      must(beside > (slow ? 0.5 : 0.4) && beside < 0.7, label + text[1])
      must(least > 0.1, label + text[2])
      must(slides < 0.2, label + text[3])
      must(slant > 15 && slant < 35, label + text[4])
    }
    if (process.env.SHOW) console.log(label + text.join(', '))
  }
  // The pick rises over a string that it does not play, on its way out and back.
  let least = [Infinity]
  for (const strokes of [
    [down],
    [up],
    [high],
    [down, up],
    [bass, down],
    [bass, high, up],
  ])
    for (const gap of [190, 250, 400, 700]) {
      const at = phrase(spec, over(strokes, gap, 9))
      for (let t = 3 * gap; t < 7 * gap; t += step) {
        const { o, rows } = at(t)
        const { point } = pickStroke(o, rows)
        for (const { string, wire, saddle, radius } of rows) {
          const k = (point.z - wire[2]) / (saddle[2] - wire[2])
          const [x, y] = [0, 1].map((i) => wire[i] + k * (saddle[i] - wire[i]))
          const plays = o.strokes.some(
            (h) => h.string === string && Math.abs(h.age) < 42,
          )
          const room = point.y - y - radius
          if (!plays && Math.abs(point.x - x) < 3 && room < least[0])
            least = [room, `string ${string} at ${t % gap} of ${gap} ms`]
        }
      }
    }
  must(
    least[0] > 1,
    `${spec.id}: the pick passes ${least[0].toFixed(1)} mm over ${least[1]}`,
  )
  if (process.env.SHOW)
    console.log(`${spec.id}: passes ${least[0].toFixed(1)} mm over ${least[1]}`)
}
assert.ok(!failed.length, '\n' + failed.join('\n'))
console.log('PASS the strumming arm swings')
