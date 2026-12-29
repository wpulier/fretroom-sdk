// Score preparation only. Browser frame rate, device latency and media transfer
// are separate from this reproducible comparison of edit workloads.
import assert from 'node:assert/strict'
import { specs } from './hand-fixture.mjs'
import { resolveMusic, editPerformance } from '../sdk/guitar.js'
const { initial } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
const { cachedPluckContacts } = await import('../src/hands.ts')
const base = { ...initial(), hands: 'both' }
const study = {
  kind: 'scale',
  family: 'major',
  root: 'C',
  direction: 'up',
  octaves: 1,
  bpm: 120,
  subdivision: 'eighth',
  style: 'fingerstyle',
}
const original = resolveMusic(study).arrangement
const passage = {
  kind: 'events',
  bpm: 120,
  style: 'fingerstyle',
  events: original.events.map(({ id, notes }) => ({
    id,
    duration: 0.5,
    notes: notes.map(({ string, fret }) => ({ string, fret })),
  })),
}
const source = {
  music: {
    kind: 'song',
    sections: Array.from({ length: 16 }, (_, i) => ({
      name: 'Study ' + i,
      id: 's' + i,
      repeat: 4,
      music: passage,
    })),
  },
}
const times = []
for (let i = 0; i < 23; i++) {
  const start = performance.now()
  const events = passage.events.map((e) => ({ ...e, velocity: 0.5 + i / 64 }))
  const edited = editPerformance(source, [
    { section: 's8', music: { ...passage, events } },
  ])
  const r = resolveMusic(edited.music)
  assert.ok(r.ok)
  const resolved = performance.now()
  const seq = score(base, r.arrangement.cues, specs, cachedPluckContacts, true)
  assert.equal(seq.voices.length, 512)
  const end = performance.now()
  if (i >= 3)
    times.push({
      resolve: resolved - start,
      score: end - resolved,
      total: end - start,
    })
}
for (const key of ['resolve', 'score', 'total']) {
  const data = times.map((x) => x[key]).sort((a, b) => a - b)
  console.log(
    key,
    'median',
    Math.round((data[9] + data[10]) / 2),
    'ms, p95',
    Math.round(data[18]),
    'ms',
  )
}
