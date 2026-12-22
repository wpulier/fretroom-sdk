// Run from the SDK root. Pass an optional JSON Cue[] as the first argument.
// Use separate Node processes for a cold run. Only print aggregate timings.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { specs } from './hand-fixture.mjs'
import { studies } from '../examples/performance-lab/takes.js'

const { initial, patchState } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
const { pluckContacts, cachedPluckContacts } = await import('../src/hands.ts')
const cues = process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], 'utf8'))
  : studies()[3].cues
const instrument = process.env.MODEL ?? 'acoustic'
const base = patchState(
  initial(),
  { instrument, hands: 'both', rig: { body: { visible: true, follow: 1 } } },
  specs,
)
let expected
for (const [path, probe] of [
  ['first', cachedPluckContacts],
  ['repeat', cachedPluckContacts],
  ['repeat', cachedPluckContacts],
  ['repeat', cachedPluckContacts],
  ['uncached', pluckContacts],
  ['full mesh', (pose, hits) => pluckContacts(pose, hits, true)],
]) {
  const results = []
  let calls = 0,
    ms = 0
  const start = performance.now()
  const compiled = score(base, cues, specs, (pose, hits) => {
    const t = performance.now()
    const decisions = probe(pose, hits)
    ms += performance.now() - t
    calls++
    results.push(...decisions)
    return decisions
  })
  const elapsed = performance.now() - start
  const signature = [
    results,
    compiled.voices.map((v) => [v.at, v.end, v.s, v.f, v.player]),
  ]
  if (expected)
    assert.deepEqual(signature, expected, 'Contact or voice mismatch')
  else expected = signature
  console.log(
    JSON.stringify({
      path,
      instrument,
      calls,
      checks: results.length,
      voices: compiled.voices.length,
      contactMs: +ms.toFixed(2),
      scoreMs: +elapsed.toFixed(2),
    }),
  )
}
