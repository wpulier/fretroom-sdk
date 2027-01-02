// Cover both sides of the neck joint, where a thumb that wraps at lower
// positions has to give the heel room. Use the same
// grip and string planning as the full player.
import assert from 'node:assert/strict'
import { Hands, models, phrase } from './hand-fixture.mjs'
import { guitarParts, inspectHand } from './pick-intersections.mjs'
const { perform } = await import('../src/hands.ts')
const { wristUse } = await import('./posture-lib.mjs')
const { faults, measure } = await import('./anatomy-measure.mjs')

function bend(spec, string, fret, finger, speed) {
  const note = (at, digit) => ({
    at: at / speed,
    set: {
      frets: Array.from({ length: 6 }, (_, i) =>
        i === 6 - string ? fret + digit - finger : null,
      ),
      fingers: { [string]: digit },
      bends: {},
    },
    actions: [{ type: 'pluck', string, player: 'pick' }],
  })
  return phrase(spec, [
    note(0, 1),
    note(450, finger),
    { at: 820 / speed, set: { bends: { [string]: 2 } } },
    { at: 1120 / speed, set: { bends: {} } },
    note(1280, 1),
    { at: 1700 / speed },
  ])
}

for (const spec of models) {
  const hands = new Hands()
  const check = inspectHand(hands, 'left')
  const parts = await guitarParts(spec.id)
  let peak = 0
  for (const fret of [8, 10, 11, 12, 13, 14, 15, 16])
    for (const string of [3, 2, 1])
      for (const finger of [2, 3]) {
        for (const speed of fret === 12 ? [0.75, 1, 1.25] : [1]) {
          const sample = bend(spec, string, fret, finger, speed)
          for (const t of [600, 755, 820, 1035, 1120]) {
            const where = [spec.id, fret, string, finger, speed, t].join(' ')
            const { o, rows } = sample(t / speed)
            const wire = rows.find((r) => r.string === string)
            if (t <= 820) assert.equal(wire.contact, 'pressed', where)
            if (t === 820) assert.ok(Math.abs(wire.offset) > 1, where)
            const pose = perform(o, rows, 'fret').fret
            const use = wristUse(pose)
            peak = Math.max(peak, use)
            assert.ok(use <= 1, where + ' wrist load ' + use)
            assert.deepEqual(faults(measure(pose)), [], where)
            if (t === 820 || t === 1120) {
              hands.update({ ...o, hands: 'fret' }, rows)
              const hits = check(parts).filter(({ pair }) =>
                /^thumb\/(base|studio)\./.test(pair),
              )
              assert.deepEqual(hits, [], where + ' thumb through instrument')
            }
          }
        }
      }
  hands.dispose()
  console.log(spec.id, 'bend support, peak wrist use', peak.toFixed(3))
}
