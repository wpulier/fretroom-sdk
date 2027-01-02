// Interleave old and new, checking all coordinates and every exposure bound.
import { models, phrase } from './hand-fixture.mjs'
import { stringsAt } from '../src/performance.ts'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const { stringsAt: reference } = await import(
  pathToFileURL(resolve(process.env.BASELINE, 'src/performance.ts'))
)
const frames = []
for (const spec of models) {
  const sample = phrase(spec)
  for (let t = 0; t < 2500; t += 1000 / 30) {
    const { o } = sample(t)
    frames.push({ ...o, shutter: 1000 / 60 })
  }
  const harmonic = phrase(spec, [
    {
      at: 0,
      set: { frets: [0, 0, 0, 0, 0, 0] },
      actions: [{ type: 'harmonic', string: 2 }],
    },
    { at: 600 },
  ])
  for (const t of [1, 15, 47, 150, 300])
    frames.push({ ...harmonic(t).o, shutter: 1000 / 120 })
}
let count = 0
for (const o of frames) {
  const rows = stringsAt(o)
  assert.deepEqual(rows, reference(o))
  count += rows.filter((r) => r.swing).length
}
assert.ok(count > frames.length)
const results = [[], []]
for (let i = 0; i < 16; i++) {
  for (const j of [i % 2, 1 - (i % 2)]) {
    const run = [reference, stringsAt][j]
    const start = process.cpuUsage()
    for (const o of frames) run(o)
    const { user, system } = process.cpuUsage(start)
    if (i > 3) results[j].push((user + system) / 1000)
  }
}
const [before, after] = results.map(
  (a) => a.sort((x, y) => x - y)[a.length >> 1],
)
console.log(
  frames.length,
  'frames,',
  count,
  'vibrating strings identical. Median process CPU ms',
  { before, after, ratio: after / before },
)
