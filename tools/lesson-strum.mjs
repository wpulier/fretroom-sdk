// Build first. Use the Playground's real accent, sweep, spread cap and loop.
import assert from 'node:assert/strict'
import { build } from '../dist/pieces.js'
import { models, phrase, specs } from './hand-fixture.mjs'
const { perform, pluckContacts } = await import('../src/hands.ts')
const { score } = await import('../src/score.ts')
const { initial } = await import('../src/program.ts')

const pattern = 'D - D U - U D U'
const patterns = [
  [pattern, '654321 654321 123456 123456 654321 123456'],
  ['6 D - U 6 U123 5 D', '6 654321 123456 6 123 5 654321'],
  ['D D U123 U123', '654321 654321 123 123'],
]
const failures = []
const limits = { wrist: 45, elbow: 20, shoulder: 0.2 }
for (const spec of models) {
  for (const bpm of [60, 96, 140, 180, 220]) {
    // The shortest loop exercises more than one rehearsal either side.
    const short = bpm === 220
      ? [['D', '654321'], ['U', '123456'], ['D U', '654321 123456'],
          ['D -', '654321'], ['D U123', '654321 123']]
      : []
    for (const [strings, wires] of [...patterns, ...short]) {
      const { value, duration } = await build('strum', {
        strings,
        frets: '0 2 2 0 0 0',
        kind: spec.id,
        style: 'pick',
        bpm,
      })
      value[0].set.rig.body = { visible: true, follow: 1 }
      const take = score(
        { ...initial(), hands: 'both', instrument: spec.id },
        value,
        specs,
        pluckContacts,
      )
      const at = phrase(spec, value, [0, duration])
      const label = spec.id + ' ' + bpm + ' ' + strings
      assert.equal(
        take.voices.map((v) => v.s).join(''),
        wires.replaceAll(' ', ''),
        label,
      )
      for (const v of take.voices) {
        const where = label + ' string ' + v.s + ' at ' + v.at
        assert.ok(!v.missed && v.at >= 0 && v.at < duration, where)
        // Contact in the loop can differ from the one-shot audio probe.
        assert.deepEqual(pluckContacts(at(v.at).o, [v]), [true], where)
      }
      const sample = (t) => {
        const { o, rows } = at((t + duration) % duration)
        return perform(o, rows, 'pick').report.pick
      }
      for (const part of Object.keys(limits)) {
        const end = sample(-1e-5)[part]
        const first = sample(0)[part]
        const jump = end.map((x, i) => x - first[i])
        assert.ok(Math.hypot(...jump) < 0.001, label + ' ' + part)
      }
      if (strings !== pattern) continue
      // Centre the same 4 ms differences as test:strum at every millisecond,
      // including across the seam even if the bar lasts a fractional time.
      const step = 4
      const path = []
      for (let t = -step; t < duration + step; t++) path.push(sample(t))
      for (let i = path.length - 1; i >= 0; i -= 13)
        assert.deepEqual(sample(i - step), path[i])
      for (const [part, limit] of Object.entries(limits)) {
        let peak = 0,
          when = 0
        for (let t = 0; t < duration; t++) {
          const delta = path[t + step][part].map(
            (x, j) => path[t + 2 * step][part][j] + path[t][part][j] - 2 * x,
          )
          const a = (1000 * Math.hypot(...delta)) / step ** 2
          assert.ok(Number.isFinite(a), label)
          if (a > peak) {
            peak = a
            when = t
          }
        }
        const msg = label + ' ' + part + ' ' + peak.toFixed(2) + ' m/s² at ' + when + ' ms'
        if (process.env.SHOW) console.log(msg)
        if (peak >= limit) failures.push(msg)
      }
    }
  }
}
assert.ok(!failures.length, failures.join('\n'))
console.log('PASS lesson strums, releases, reverse seeks and loop boundaries')
