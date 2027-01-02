// Reproduce the browser study with its authored digits removed. Probe the
// rendered mesh independently of the planner, including the loop return.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { Hands, phrase, specs } from './hand-fixture.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { studies } from '../examples/performance-lab/takes.js'
import {
  automaticSong,
  arrangeAutomatic,
  roots,
  arrange,
  library,
  names,
  vary,
} from '../examples/performance-lab/scores.js'
import {
  obstruction,
  padIssue,
  padProbe,
  pickGap,
  pickIssue,
} from '../examples/performance-lab/measure.js'
import { sweepAt } from '../src/touch.ts'

const { planFingerings } = await import('../src/fingering.ts')
const { lastBarre } = await import('../src/over-body.ts')
const { initial, patchState } = await import('../src/program.ts')
const hands = new Hands()
let inspect
for (const spec of Object.values(specs)) {
  const parts = await guitarParts(spec.id)
  // Past the last barre the hand would have to pass through the body. The
  // planner finds separate fingers if it can, and says so if it cannot.
  const strings = [6, 5, 4, 3, 2, 1]
  const last = Math.floor(lastBarre[spec.id])
  for (let fret = last + 1; fret <= spec.frets; fret++)
    for (let hi = 2; hi <= 6; hi++)
      for (let lo = 1; lo < hi; lo++) {
        const held = strings.filter((s) => s <= hi && s >= lo)
        const step = {
          instrument: spec.id,
          frets: strings.map((s) => (held.includes(s) ? fret : null)),
          fingers: Object.fromEntries(held.map((s) => [s, 1])),
        }
        assert.throws(
          () => planFingerings([{ ...step, requireBodyClearance: true }]),
          /Unplayable/,
          `${spec.id} barre ${hi}-${lo} fret ${fret} is past the body`,
        )
      }
  const short = [null, null, null, 1, 1, 1].map((f) => f && last + 2)
  const [apart] = planFingerings([{ instrument: spec.id, frets: short }])
  assert.equal(
    new Set(Object.values(apart)).size,
    3,
    'a high barre was chosen over three fingers',
  )
  const forced = { 3: 1, 2: 1, 1: 1 }
  const asked = {
    instrument: spec.id,
    hands: 'both',
    frets: short,
    fingers: forced,
  }
  assert.deepEqual(
    patchState(initial(), asked, specs).fingers,
    forced,
    'an author can still ask for a high barre',
  )
  const study = studies()[1]
  const steps = study.cues
    .filter((c) => c.set?.frets)
    .map((c) => ({ instrument: spec.id, frets: c.set.frets }))
  const expected = study.cues
    .filter((c) => c.set?.frets)
    .map((c) => c.set.fingers)
  const path = planFingerings(steps)
  assert.deepEqual(
    planFingerings(steps.map((s) => ({ ...s, requireBodyClearance: true }))),
    path,
  )
  // A full barre with two fingers reaching two frets farther crosses
  // the heel earlier on the acoustic. Check both the rejected shape and
  // the actual skinned electric hand where the cutaway makes space.
  const barre = (f) => ({
    instrument: spec.id,
    frets: [f, f + 2, f + 2, f + 1, f, f],
    requireBodyClearance: true,
  })
  assert.throws(() => planFingerings([barre(last)]), /body/)
  if (spec.id === 'electric') {
    const step = barre(12)
    const [fingers] = planFingerings([step])
    const { o, rows } = phrase(spec, [
      { at: 0, set: { frets: step.frets, fingers } },
      { at: 600 },
    ])(0)
    hands.update(o, rows)
    inspect ??= inspectHand(hands, 'left')
    assert.deepEqual(inspect(parts, [], true), [], 'electric fret 12')
  }
  assert.deepEqual(path, expected)
  path[0][5] = 4
  assert.deepEqual(
    planFingerings(steps),
    expected,
    'mutating a result affected a later plan',
  )
  const pinned = { ...steps[0], fingers: { 2: 1 } }
  const base = patchState(
    initial(),
    { instrument: spec.id, hands: 'both' },
    specs,
  )
  assert.deepEqual(patchState(base, pinned, specs).fingers, expected[0])
  assert.deepEqual(pinned.fingers, { 2: 1 })
  assert.throws(
    () =>
      planFingerings([
        { instrument: spec.id, frets: [0, 0, 0, 0, 0, spec.frets + 1] },
      ]),
    RangeError,
  )
  assert.throws(
    () => planFingerings([{ ...steps[0], fingers: { 2: 1, 4: 1 } }]),
    RangeError,
  )
  const partial = phrase(spec, [
    { at: 0, set: pinned },
    { at: 50, caption: 'C' },
    { at: 960, set: steps[1] },
    { at: 1800 },
  ])
  assert.deepEqual(partial(50).o.fingers, expected[0])
  for (const c of study.cues) if (c.set) delete c.set.fingers
  const take = phrase(spec, study.cues)
  let n = 0,
    frames = 0
  function check(play, t, at) {
    const { o, rows } = play(t)
    hands.update(o, rows)
    inspect ??= inspectHand(hands, 'left')
    assert.deepEqual(inspect(at ? parts : []), [], spec.id + ' ' + t + ' ms')
    return { o, rows }
  }
  // Both bass strings, all roots. Revoicing is opt-in. Verify the actual
  // hand against the full instrument, independently of the planning shell.
  let resolved = 0
  for (const minor of ['', 'm'])
    for (const root of roots)
      for (const seed of [0, 1]) {
        const prompt = root + minor
        const cfg = { ...library[2], prompt, seed }
        const original = arrangeAutomatic(cfg, spec.id, planFingerings)
        assert.equal(original.bars[0].rootString, 6 - seed)
        const originalHits = (() => {
          const { o, rows } = phrase(spec, original.cues)(0)
          hands.update(o, rows)
          inspect ??= inspectHand(hands, 'left')
          return inspect(parts)
        })()
        // Both major and minor shapes extend two frets past the index.
        // The SDK reserves half a fret more on the sixth string. This
        // margin still applies if the posed mesh just clears the binding.
        const bass = 6 - seed
        const fret = original.bars[0].events[0].grip.set.frets[seed]
        const limit = spec.id === 'acoustic' ? (bass === 6 ? 10 : 11) : 15
        const high = fret > limit
        const label = spec.id + ' ' + prompt + ' ' + bass
        assert.deepEqual(original.reachWarnings, high ? [1] : [], label)
        if (!high) {
          assert.deepEqual(originalHits, [], label)
          continue
        }
        const fitted = arrangeAutomatic(
          { ...cfg, compact: true },
          spec.id,
          planFingerings,
        )
        assert.deepEqual(fitted.reachWarnings, [])
        assert.equal(fitted.bars[0].label, prompt)
        assert.equal(fitted.duration, original.duration)
        assert.notEqual(fitted.bars[0].rootString, original.bars[0].rootString)
        check(phrase(spec, fitted.cues), 0, true)
        resolved++
      }
  assert.equal(resolved, spec.id === 'electric' ? 0 : 6)
  for (const c of study.cues) {
    if (c.at >= study.duration) continue
    const { o } = take(c.at)
    const a = c.actions[0],
      up = a.direction === 'up'
    const order = (up ? [1, 2, 3, 4, 5, 6] : [6, 5, 4, 3, 2, 1]).filter(
      (s) => o.frets[6 - s] !== null,
    )
    for (const [i, s] of order.entries()) {
      const t = c.at + sweepAt(i, order.length, a.spread, up, o.physics)
      const { o: st, rows } = check(take, t, true)
      const row = rows[6 - s]
      assert.deepEqual(st.fingers, expected[Math.floor(t / 1380)])
      assert.ok(!obstruction(T, hands.left, row))
      const ids = hands.left.geometry.attributes.digitId.array
      if (row.finger)
        assert.ok(
          !padIssue(
            padProbe(hands.left, row, (k) => names[ids[k] - 1] === row.finger)
              .gap,
          ),
        )
      assert.ok(!pickIssue(pickGap(T, hands.pick, row)))
      n++
    }
  }
  assert.equal(n, 40)
  assert.deepEqual(take(5520).o.fingers, expected[0])
  // The pinky used to pass through the ring halfway through these
  // changes. The contact frames on either side were already clean.
  for (const [cfg, end] of [
    [library[4], 17684],
    [{ ...vary(library[3], 894), bpm: 180 }, 6667],
    [{ ...vary(library[3], 894), bpm: 180, compact: true }, 8000],
  ]) {
    const song = automaticSong(arrange(cfg), spec.id, planFingerings)
    const play = phrase(spec, song.cues)
    assert.ok(song.cues.some((c) => c.at === end && c.set))
    for (let t = end - 185; t <= end; t += 5) {
      check(play, t, false)
      frames++
    }
  }
  console.log(
    spec.id,
    n,
    'automatic attacks and',
    frames,
    'transition samples passed',
  )
}
hands.dispose()
