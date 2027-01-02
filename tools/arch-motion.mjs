// Hold the index next to a ringing string as the outer finger reaches
// and gives way to the middle. Include spans across the neck too. The
// wrist has to roll farther there to avoid locking the little finger.
import assert from 'node:assert/strict'
import { models, phrase } from './hand-fixture.mjs'
import { faults, measure } from './anatomy-measure.mjs'
import { wristUse } from './posture-lib.mjs'
const { perform } = await import('../src/hands.ts')
function approach([, , a, b]) {
  return (
    (Math.atan2(a[1] - b[1], Math.hypot(a[0] - b[0], a[2] - b[2])) * 180) /
    Math.PI
  )
}
const errors = []
for (const spec of models)
  for (const fret of [1, 3])
    for (const string of [3, 4, 5]) {
      const cues = [4, 2, 4, 2].map((finger, i) => {
        const frets = [null, null, null, null, fret, 0]
        frets[6 - string] = fret + finger - 1
        return {
          at: 370 * i,
          set: { frets, fingers: { 2: 1, [string]: finger } },
          actions: [
            { type: 'pluck', string },
            { type: 'pluck', string: 1 },
          ],
        }
      })
      const at = phrase(spec, [...cues, { at: 1480 }])
      let previous
      for (const t of [80, 310, 370, 630, 740, 995, 1110]) {
        const { o, rows } = at(t)
        const hand = perform(o, rows, 'fret').fret
        const { fingers, wrist } = hand.report
        const where = [spec.id, fret, string, t].join(' / ')
        const check = (ok, error) => {
          if (!ok) errors.push(where + ' ' + error)
        }
        check(faults(measure(hand)).length === 0, 'joint limit')
        check(wristUse(hand) < 1, 'overextended wrist')
        check(
          rows[4].finger === 'index' && rows[4].pressure > 0.98,
          'index lifted',
        )
        if (string <= 4)
          check(approach(fingers.index) > 18, 'index on its side')
        if (t === 80 || t === 740)
          check(approach(fingers.pinky) > 30, 'little finger flattened')
        if (previous)
          check(
            Math.hypot(...wrist.map((v, i) => v - previous[i])) < 40,
            'wrist swung away',
          )
        previous = wrist
      }
    }
// A full grip before the reach can change which palm the solver shares.
// Try all three lead-ins. In the same position, use the same 400 ms
// limits as quiet-hand when the third finger takes over from the pinky.
const chord = { frets: [0, 2, 2, 1, 0, 0], fingers: { 3: 1, 4: 3, 5: 2 } }
const reach = { frets: [0, null, 4, 1, 0, null], fingers: { 3: 1, 4: 4 } }
const next = { frets: [null, 0, 2, 2, 1, 0], fingers: { 2: 1, 3: 3, 4: 2 } }
for (const spec of models)
  for (const span of [150, 180])
    for (const lead of [[], [chord], [next, chord]]) {
      const arrival = lead.length * 300 + span
      const cues = [...lead, reach, chord, next].map((set, i) => ({
        at: i <= lead.length ? i * 300 : arrival + (i - lead.length - 1) * 300,
        set,
        actions: [{ type: 'pluck', string: set === reach ? 4 : 3 }],
      }))
      const sample = phrase(spec, [...cues, { at: arrival + 1050 }])
      function pose(t) {
        const { o, rows } = sample(t)
        const { wrist, fingers } = perform(o, rows, 'fret').fret.report
        return { wrist, thumb: fingers.thumb[3] }
      }
      const before = pose(arrival - 20)
      const after = pose(arrival + 380)
      for (const [part, limit] of [
        ['wrist', 18],
        ['thumb', 12],
      ]) {
        const mm = Math.hypot(...after[part].map((v, i) => v - before[part][i]))
        if (mm > limit)
          errors.push([spec.id, span, lead.length, part, mm].join(' / '))
      }
    }
assert.deepEqual(errors, [])
console.log('PASS independent tips over a ringing string')
