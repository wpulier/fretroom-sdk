import { Hands, specs, phrase } from './hand-fixture.mjs'
import {
  library,
  roots,
  families,
  voicing,
  arrange,
  vary,
  tuning,
  names,
} from '../examples/performance-lab/scores.js'
import { padProbe, padIssue } from '../examples/performance-lab/measure.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
const { planFingerings } = await import('../src/fingering.ts')
const hands = new Hands()
let inspect
const collisions = []
const strict = []
const expected = {
  maj7: [0, 4, 7, 11],
  7: [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  m: [0, 3, 7],
  '': [0, 4, 7],
}
const variants = []
for (const [n, root] of roots.entries()) {
  for (const [q, steps] of Object.entries(expected)) {
    const barre = q === 'm' || !q
    for (const bass of barre ? [5, 6] : [4, 5, 6]) {
      const g = voicing(root + q, barre ? 'barre' : 'seventh', bass)
      const intervals = g.set.frets.flatMap((f, i) =>
        f === null ? [] : [(tuning[i] + f - n) % 12],
      )
      assert.deepEqual(
        [...new Set(intervals)].sort((a, b) => a - b),
        steps,
      )
      assert.equal(intervals[0], 0)
      variants.push({ label: g.label + '/' + bass, set: g.set })
    }
  }
  for (const family of Object.keys(families)) {
    const cfg = {
      ...library[5],
      prompt: root + ' ' + family + ' scale',
      bpm: 180,
    }
    const sheet = arrange(cfg)
    const expected = {
      major: [0, 2, 4, 5, 7, 9, 11, 12],
      minor: [0, 2, 3, 5, 7, 8, 10, 12],
      'major pentatonic': [0, 2, 4, 7, 9, 12],
      'minor pentatonic': [0, 3, 5, 7, 10, 12],
    }[family]
    assert.equal(sheet.attacks[0].midi % 12, n)
    assert.deepEqual(
      sheet.attacks
        .slice(0, expected.length)
        .map((a) => a.midi - sheet.attacks[0].midi),
      expected,
    )
    assert.equal(sheet.attacks.at(-1).midi, sheet.attacks[0].midi)
    for (const [i, e] of sheet.events.slice(0, expected.length).entries())
      variants.push({ label: cfg.prompt + ' ' + (i + 1), set: e.grip.set })
  }
}
for (const original of library) {
  for (const seed of [0, 5, 17, 42, 99, 1001]) {
    const cfg = vary(original, seed)
    const a = arrange(cfg)
    assert.deepEqual(a, arrange(vary(original, seed)))
    for (const e of a.events)
      assert.ok(e.strings.every((s) => e.grip.set.frets[6 - s] !== null))
    assert.ok(a.attacks.every((x, i) => !i || x.at > a.attacks[i - 1].at))
    assert.ok(a.attacks.at(-1).at < a.duration)
  }
}
for (const bad of [
  { bpm: 220 },
  { prompt: 'C Z' },
  { seed: -1 },
  { prompt: '' },
  { style: 'fake' },
])
  assert.throws(() => arrange({ ...library[0], ...bad }))
const problems = []
for (const spec of Object.values(specs)) {
  let count = 0
  const parts = process.env.GENERATED ? await guitarParts(spec.id) : []
  for (const { label, set } of variants) {
    const sample = phrase(spec, [
      { at: 0, set: process.env.GENERATED ? { frets: set.frets } : set },
      { at: 500 },
    ])
    const { o, rows } = sample(0)
    if (process.env.GENERATED)
      assert.equal(
        Object.keys(o.fingers).length,
        set.frets.filter((f) => f > 0).length,
        label,
      )
    const pose = hands.update(o, rows)
    assert.ok(pose.fret.reachError < 0.01)
    if (process.env.GENERATED) {
      inspect ??= inspectHand(hands, 'left')
      const hits = inspect(parts)
      if (hits.length) {
        collisions.push({ label, model: spec.id, frets: set.frets, hits })
        // An infeasible full barre must be reported to a strict caller.
        const step = {
          instrument: spec.id,
          frets: set.frets,
          requireBodyClearance: true,
        }
        try {
          const [fingers] = planFingerings([step])
          const test = phrase(spec, [
            { at: 0, set: { frets: set.frets, fingers } },
            { at: 500 },
          ])(0)
          hands.update(test.o, test.rows)
          if (inspect(parts).length)
            strict.push({ label, model: spec.id, hits })
          hands.update(o, rows)
        } catch (error) {
          if (
            !(error instanceof RangeError) ||
            !error.message.includes('(body)')
          )
            throw error
        }
      }
    }
    const ids = hands.left.geometry.attributes.digitId.array
    for (const r of rows) {
      if (!r.finger) continue
      count++
      const { gap } = padProbe(
        hands.left,
        r,
        (i) => names[ids[i] - 1] === r.finger,
      )
      if (padIssue(gap))
        problems.push({
          label,
          model: spec.id,
          string: r.string,
          finger: r.finger,
          gap,
        })
    }
  }
  console.log(spec.id, variants.length, 'poses', count, 'pad probes')
}
hands.dispose()
if (process.env.GENERATED) {
  if (process.env.CONFLICTS)
    fs.writeFileSync(
      process.env.CONFLICTS,
      JSON.stringify({ collisions, strict }, null, 2),
    )
  console.log(
    collisions.length,
    'body conflicts in permissive mode,',
    strict.length,
    'unreported in strict mode',
  )
  assert.deepEqual(strict, [])
}
if (process.env.SWEEP)
  fs.writeFileSync(process.env.SWEEP, JSON.stringify(problems))
console.log(problems.length, 'outside tolerance', problems.slice(0, 3))
assert.equal(problems.length, 0)
