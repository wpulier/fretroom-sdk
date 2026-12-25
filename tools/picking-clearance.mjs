import fs from 'node:fs'
import assert from 'node:assert/strict'
import {
  generatedSong,
  Hands,
  specs,
  phrase,
  models,
  shard,
} from './hand-fixture.mjs'
import { library, arrange, vary } from '../examples/performance-lab/scores.js'
import { generate, requests } from '../examples/hand-review/phrases.js'
import { guitarParts, inspectHand } from './pick-intersections.mjs'

const lesson = JSON.parse(fs.readFileSync('public/lessons/movement.json')).find(
  (x) => x.name === 'Fingerstyle',
)
const h = new Hands()
// Positive control for the mirrored world transform and the thin pick.
// Slide the blade through each pad in turn, then restore a clean pose.
const start = phrase(specs.electric)(0)
h.update({ ...start.o, hands: 'pick' }, start.rows)
const inspect = inspectHand(h)
const neutral = h.pick.position.clone()
for (const [offset, digit] of [
  [1, 'index'],
  [-1, 'thumb'],
]) {
  h.pick.position.copy(neutral)
  h.pick.translateZ(offset)
  assert.ok(
    inspect().some((hit) => hit.pair === 'blade/' + digit),
    'Probe missed ' + digit,
  )
}
h.pick.position.copy(neutral)
assert.deepEqual(inspect(), [])

const result = {}
const faults = {}
for (const spec of models) {
  const parts = await guitarParts(spec.id)
  const anchor = (s, f) => spec.frames[s + ':' + f].contact
  assert.ok(
    ['base.', 'studio.'].every((prefix) =>
      parts.some((part) => part.name.startsWith(prefix + 'body')),
    ),
  )
  const totals = (result[spec.id] = {
    parts: parts.length,
    frames: 0,
    contacts: {},
  })
  let order = 0
  function run(name, cues, times) {
    if (!shard(Array.from({ length: 64 }, (_, i) => i)).includes(order++ % 64))
      return
    const sample = phrase(spec, cues)
    for (const ms of new Set(times)) {
      const { o, rows } = sample(ms)
      h.update({ ...o, hands: 'pick' }, rows)
      totals.frames++
      for (const issue of inspect(parts, rows)) {
        const [digit, other] = issue.pair.split('/')
        if (other.startsWith('string.')) {
          const s = Number(other.slice(7))
          const intended =
            !h.pick.visible &&
            (name.startsWith('tap')
              ? digit === 'index' &&
                s === 2 &&
                ms % 500 >= 195 &&
                ms % 500 < 435
              : o.strokes?.some(
                  (hit) =>
                    hit.player === digit &&
                    hit.string === s &&
                    Math.abs(hit.age) <= 50,
                ))
          if (intended) {
            totals.contacts[digit] = (totals.contacts[digit] ?? 0) + 1
            continue
          }
        }
        const key = [spec.id, name, issue.pair].join(' ')
        const record = (faults[key] ??= {
          count: 0,
          first: ms,
          at: issue.at.map((x) => +x.toFixed(2)),
        })
        record.count++
        record.last = ms
      }
    }
  }
  const frames = (n, step = 15) =>
    Array.from({ length: 1 + Math.floor(n / step) }, (_, i) => i * step)
  run('arpeggio', generate(requests[1], anchor).cues, [
    ...frames(3000),
    ...frames(3000, 250),
  ])
  run('lesson', lesson.cues, [...frames(2570), ...lesson.cues.map((c) => c.at)])
  for (let f = 10; f <= 17; f++)
    run('tap' + f, generate('Tap at fret ' + f, anchor).cues, [
      ...frames(990),
      215,
      391,
      715,
      891,
    ])

  run('strum', undefined, frames(3000, 10))
  for (const song of [
    ...library,
    ...[2, 3].map((i) => ({
      ...vary(library[i], 315 + i * 193),
      compact: i === 2,
      bpm: 180,
    })),
  ]) {
    const seq = generatedSong(arrange(song), spec)
    run(
      song.title + ' ' + song.bpm,
      seq.cues,
      seq.attacks.map((a) => a.at),
    )
  }
}
h.dispose()
console.log(JSON.stringify({ result, faults }, null, 2))
assert.equal(
  Object.keys(faults).length,
  0,
  'Unexpected picking-hand intersections',
)
