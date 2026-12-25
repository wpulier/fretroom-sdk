// Tries the grips of every single note and every chord by name on the hand and keeps
// what came of it, so that nobody has to wait for that while a lesson plays.
// `--write` makes the list anew. Without it, each entry has to be what the hand says.
// PART=1/4 does a quarter of them.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
const file = new URL('../src/known-grips.json', import.meta.url)
const writing = process.argv.includes('--write')
if (writing) writeFileSync(file, '{ "electric": {}, "acoustic": {} }\n')
await import('./hand-fixture.mjs')
const { candidates, issues, keyOf, models, trials, tryGrip } =
  await import('../src/fingering.ts')
const { chordNames, resolveMusic } = await import('../src/authoring.ts')
const known = (
  await import('../src/known-grips.json', { with: { type: 'json' } })
).default
// A piece may prefer another grip than the chord on its own, but not one that is
// so much harder.
const margin = 2.5
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number)
const made = {}
let count = 0
for (const instrument of ['electric', 'acoustic']) {
  const spec = models[instrument]
  if (!writing) {
    let n = 0
    for (const [shape, list] of Object.entries(known[instrument])) {
      if (n++ % parts !== part - 1) continue
      const frets = shape.split(',').map((f) => (f ? +f : null))
      const step = { frets, instrument }
      const grips = new Map(
        candidates(step, spec).map((g) => [keyOf(step, g), g]),
      )
      for (const word of list.split(' ')) {
        const [digits, code] = word.split(':')
        const grip = grips.get('0/' + shape + '/' + digits)
        assert.ok(grip, `${instrument} ${shape} is no longer held ${digits}`)
        assert.equal(
          tryGrip(step, grip, spec),
          issues[+code],
          `${instrument} ${shape} held ${digits}. Run npm run grips`,
        )
        count++
      }
    }
    continue
  }
  const found = new Map()
  for (let string = 1; string <= 6; string++)
    for (let fret = 1; fret <= spec.frets; fret++) {
      const frets = Array(6).fill(null)
      frets[6 - string] = fret
      const step = { frets, instrument }
      for (const grip of candidates(step, spec))
        found.set(keyOf(step, grip), tryGrip(step, grip, spec))
    }
  for (const chord of chordNames()) {
    // Every shape the chord could have comes up in turn, the easiest grip first,
    // until one can be held.
    const result = resolveMusic({ kind: 'chord', chord, instrument })
    assert.ok(result.ok || chord.includes('/'), chord)
    if (!result.ok) continue
    const frets = Array(6).fill(null)
    for (const n of result.arrangement.events[0].notes)
      frets[6 - n.string] = n.fret
    const step = { frets, instrument }
    let best = Infinity
    for (const grip of candidates(step, spec)) {
      if (!grip.pads.length || grip.cost > best + margin) break
      const key = keyOf(step, grip)
      const issue =
        found.get(key) ?? trials(spec).get(key) ?? tryGrip(step, grip, spec)
      if (!issue) best = Math.min(best, grip.cost)
      found.set(key, issue)
    }
  }
  for (const [key, issue] of trials(spec)) found.set(key, issue)
  const shapes = {}
  for (const [key, issue] of [...found].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [, shape, digits] = key.split('/')
    ;(shapes[shape] ??= []).push(digits + ':' + issues.indexOf(issue))
  }
  made[instrument] = Object.fromEntries(
    Object.entries(shapes).map(([shape, list]) => [shape, list.join(' ')]),
  )
  count += found.size
}
if (writing) writeFileSync(file, JSON.stringify(made, null, 2) + '\n')
console.log(writing ? 'Wrote' : 'PASS', count, 'grips of notes and chords')
