// Keep both hands playable on a bare TAB. Check the actual clearances,
// the approach, the release and the resulting scheduled audio.
import assert from 'node:assert/strict'
import { models, phrase, specs } from './hand-fixture.mjs'
const { score, scheduleAudio } = await import('../src/score.ts')
const { initial, patchState } = await import('../src/program.ts')
const { gripIssue } = await import('../src/grip-fit.ts')
const { stringsAt } = await import('../src/performance.ts')
const { fretProbe, perform, pluckContacts } = await import('../src/hands.ts')
const { resolveMusic } = await import('../src/authoring.ts')
for (const spec of models) {
  const base = patchState(initial(), { instrument: spec.id, hands: 'both' }, specs)
  for (const fret of [3, 4]) {
    const notes = [{ string: 3, fret }, { string: 2, fret: 1 }, { string: 1, fret: 0 }]
    const result = resolveMusic({
      kind: 'tab', instrument: spec.id, style: 'fingerstyle',
      events: [{ notes }],
    })
    assert.ok(result.ok, JSON.stringify(result.issues))
    const take = score(base, result.arrangement.cues, specs, pluckContacts)
    assert.equal(take.voices.length, 3)
    assert.deepEqual(take.sample(0).frets, [null, null, null, fret, 1, 0])
  }
  // On a long treble stretch, a solution can clear the first string by
  // folding the index back under the palm. Check the direction of its
  // last bone as well as the real contact and open-string clearances.
  const probe = fretProbe()
  for (const open of [1, 2]) {
    const stretch = {
      spec, arm: [], capo: 0, fingers: { [open + 1]: 1, [open + 2]: 4 },
      motions: [
        { s: open + 2, fret: 4, bend: 0 },
        { s: open + 1, fret: 1, bend: 0 },
        { s: open, fret: 0, bend: 0 },
      ],
    }
    const { index } = probe.pose(stretch, stringsAt(stretch)).fingers
    const [x, y, z] = index[3].map((p, i) => p - index[2][i])
    const where = spec.id + ' reach over string ' + open
    assert.ok(Math.abs(z) < Math.hypot(x, y), where + ' folded along the neck')
    assert.equal(gripIssue(stretch), '', where + ' must leave the wire free')
  }
  // Hold the index, release the stretch, and return. The thumb should
  // stay within one pad width of its support on both changes.
  const reach = { frets: [null, null, null, 4, 1, 0], fingers: { 2: 1, 3: 4 } }
  const close = { frets: [null, null, null, 2, 1, 0], fingers: { 2: 1, 3: 2 } }
  const sample = phrase(spec, [
    { at: 0, set: reach },
    { at: 500, set: close },
    { at: 1000, set: reach },
    { at: 1500 },
  ])
  let prior
  for (const at of [150, 650, 1150]) {
    const { o, rows } = sample(at)
    const { thumb } = perform(o, rows, 'fret').fret.report.fingers
    if (prior) {
      const moved = Math.hypot(...thumb[3].map((p, i) => p - prior[i]))
      assert.ok(moved < 20, spec.id + ' thumb moved ' + moved.toFixed(1) + ' mm')
    }
    prior = thumb[3]
  }
  // The thumb has left the treble strings when the next bass draw begins.
  // Check both ends of that draw against the complete rendered fingertip.
  for (const [string, gap, spread] of [
    [6, 80, 12],
    [5, 90, 10],
    [4, 95, 15],
    [6, 120, 9],
    [5, 100, 5],
  ]) {
    const at = 400 + 3 * spread + gap
    const where = `${spec.id} brush to string ${string} in ${gap} ms`
    let checks = 0
    const seq = score(
      base,
      [
        { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] } },
        {
          at: 400,
          actions: [
            {
              type: 'strum',
              player: 'thumb',
              direction: 'down',
              strings: [4, 3, 2, 1],
              spread,
            },
          ],
        },
        { at, actions: [{ type: 'pluck', player: 'thumb', string }] },
        { at: at + 450 },
      ],
      specs,
      (o, hits) => {
        const result = pluckContacts(o, hits)
        if (hits[0].at === at) {
          assert.deepEqual(pluckContacts(o, hits, true), [true], where)
          assert.deepEqual(result, [true], where)
          checks++
        }
        return result
      },
    )
    assert.equal(checks, 2, where)
    const calls = []
    scheduleAudio(
      {
        note(...args) {
          calls.push(args[4])
        },
      },
      seq,
      0,
      at + 450,
      0,
      1,
    )
    assert.equal(calls.length, 5, where)
    assert.equal(calls.at(-1), at / 1000, where)
    console.log(where, calls)
  }
}
