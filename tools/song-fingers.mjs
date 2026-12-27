// The finger numbers under the TAB of the songs page. They say what the hands do,
// a finger somebody chooses is the one that plays, and nothing else changes.
import assert from 'node:assert/strict'
import { models, phrase } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
import { chords, line, scales } from '../examples/songs/practice.js'
import {
  choicesOf,
  crossed,
  grips,
  refinger,
  withChoices,
  written,
} from '../site/fingering.js'
const { planFingerings } = await import('../src/fingering.ts')
const { planPicking } = await import('../src/touch.ts')
const sdk = { planFingerings, planPicking }
const names = { T: 'thumb', 1: 'index', 2: 'middle', 3: 'ring', 4: 'pinky' }
const bare = (cues) =>
  cues.map(({ set, ...cue }) => {
    const { fingers, ...rest } = set ?? {}
    return set ? { ...cue, set: rest } : cue
  })
const only = (s, fret) => [6, 5, 4, 3, 2, 1].map((n) => (n === s ? fret : null))
const one = (at, s, fret) => ({
  at,
  set: { frets: only(s, fret) },
  actions: [{ type: 'pluck', string: s }],
})
let notes = 0

for (const spec of models) {
  const instrument = spec.id
  const scale = line(sdk, {
    root: 'A',
    steps: scales.major,
    style: 'fingerstyle',
    instrument,
  })
  const pieces = [
    ...songs.filter((s) => s.guitar === instrument),
    { id: 'scale', ...scale },
    // Without a finger from its author, the SDK chooses, and that is shown.
    { id: 'bare scale', ...scale, cues: bare(scale.cues) },
    {
      id: 'chords',
      ...chords(sdk, { names: 'C Am F G', style: 'pick', instrument }),
    },
  ]
  for (const { id, cues, duration } of pieces) {
    const held = grips(cues, instrument, planFingerings)
    for (const g of held) assert.ok(!crossed(g), id + ' crosses fingers')
    const play = phrase(spec, cues)
    for (const n of written(cues, duration, held)) {
      if (n.sweep) continue
      const where = [instrument, id, n.at, 'ms, string', n.s].join(' ')
      assert.equal(n.finger !== undefined, n.fret > 0, where)
      if (!n.fret) continue
      assert.equal(n.finger, play(n.at).o.fingers[n.s], where)
      notes++
    }
  }

  /* One finger of the scale: fret 7 on string 4 comes twice, up and down. */
  const change = (o) =>
    refinger(o.cues ?? scale.cues, {
      instrument,
      duration: scale.duration,
      plan: planFingerings,
      everywhere: true,
      ...o,
    })
  const fingers = (cues) => cues.map((c) => c.set?.fingers)
  const differs = (a, b) =>
    a.flatMap((c, i) => (JSON.stringify(c) === JSON.stringify(b[i]) ? [] : [i]))
  const seven = scale.cues.flatMap((c, i) => (c.set?.frets[2] === 7 ? [i] : []))
  assert.equal(seven.length, 2)
  const before = JSON.stringify(scale.cues)
  const both = change({ index: seven[1], strings: [4], finger: 3 })
  assert.deepEqual(differs(scale.cues, both.cues), seven)
  for (const i of seven) assert.deepEqual(both.cues[i].set.fingers, { 4: 3 })
  const once = change({
    index: seven[1],
    strings: [4],
    finger: 3,
    everywhere: false,
  })
  assert.deepEqual(differs(scale.cues, once.cues), [seven[1]])
  assert.equal(JSON.stringify(scale.cues), before, 'the song itself is changed')

  // The first note comes again where the loop closes. That is the same note.
  const tail = scale.cues.findIndex((c) => c.at === scale.duration)
  const first = change({ index: 0, strings: [6], finger: 1, everywhere: false })
  assert.deepEqual(differs(scale.cues, first.cues), [0, tail])

  // The finger that was chosen is the one on the string.
  const play = phrase(spec, both.cues)
  for (const i of seven) {
    const row = play(both.cues[i].at + 40).rows.find((r) => r.string === 4)
    assert.equal(row.finger, names[3])
    assert.equal(row.contact, 'pressed')
  }

  /* A chord. The other fingers make room when the chosen one is taken. */
  const C = [
    {
      at: 0,
      set: { frets: [null, 3, 2, 0, 1, 0], fingers: { 5: 3, 4: 2, 2: 1 } },
      actions: [{ type: 'strum', direction: 'down' }],
    },
    { at: 1000, actions: [{ type: 'pluck', string: 5 }] },
    { at: 2000 },
  ]
  const chord = (o) => change({ cues: C, duration: 2000, index: 0, ...o })
  assert.deepEqual(fingers(chord({ strings: [5], finger: 4 }).cues)[0], {
    5: 4,
    4: 2,
    2: 1,
  })
  const moved = chord({ strings: [4], finger: 3 })
  assert.equal(moved.cues[0].set.fingers[4], 3)
  assert.equal(new Set(Object.values(moved.cues[0].set.fingers)).size, 3)
  // What was chosen before stays, as long as a hand can do both.
  const D = [
    { at: 0, set: { frets: [null, null, 0, 2, 3, 2] }, actions: C[0].actions },
    { at: 2000 },
  ]
  const low = chord({ cues: D, strings: [3], finger: 1 })
  assert.equal(low.cues[0].set.fingers[3], 1)
  const high = { ...low, strings: [1], finger: 3 }
  assert.deepEqual(chord(high).cues[0].set.fingers, { 3: 1, 2: 4, 1: 3 })
  assert.equal(chord({ ...high, chosen: {} }).cues[0].set.fingers[3], 2)
  // No finger crosses the others to reach a note.
  const shape = [null, 0, 2, 2, 3, 0]
  const reach = (finger) =>
    chord({
      cues: [
        {
          at: 0,
          set: { frets: shape },
          actions: [{ type: 'pluck', string: 2 }],
        },
        { at: 2000 },
      ],
      strings: [2],
      finger,
    })
  assert.equal(reach(1), null, 'the index crosses under the others')
  const { fingers: easy } = reach(3).cues[0].set
  assert.equal(easy[2], 3)
  assert.ok(!crossed({ frets: shape, fingers: easy }))
  // A barre is one finger on several strings.
  const F = [
    { at: 0, set: { frets: [1, 3, 3, 2, 1, 1] }, actions: C[0].actions },
    { at: 2000 },
  ]
  const barre = (finger) => chord({ cues: F, strings: [1, 2, 6], finger })
  assert.equal(barre(1).cues[0].set.fingers[2], 1)
  assert.equal(barre(2), null)

  /* The same notes at another tempo, or plucked another way, keep the fingers. */
  const make = (o) =>
    line(sdk, {
      root: 'A',
      steps: scales.major,
      style: 'fingerstyle',
      instrument,
      ...o,
    })
  const choices = choicesOf(both.cues, both.chosen, make({}).duration)
  const again = ({ cues, duration }) =>
    withChoices(cues, choices, { duration, instrument, plan: planFingerings })
  for (const o of [{ bpm: 140 }, { style: 'pick' }]) {
    const kept = again(make(o))
    assert.deepEqual(fingers(kept.cues), fingers(both.cues))
    assert.deepEqual(kept.chosen, both.chosen)
    assert.equal(kept.cues[1].at, make(o).cues[1].at)
  }
  // Other notes have fingers of their own.
  const other = make({ root: 'B' })
  assert.deepEqual(again(other), { cues: other.cues, chosen: {} })

  // Nobody reaches this one, so nothing changes.
  const [s, fret, finger] = instrument === 'acoustic' ? [6, 19, 1] : [6, 22, 4]
  const far = [
    { ...one(0, s, fret), set: { frets: only(s, fret), fingers: { [s]: 3 } } },
    { at: 900 },
  ]
  assert.equal(
    change({ cues: far, duration: 900, index: 0, strings: [s], finger }),
    null,
  )

  /* A bass note that rings under a tune keeps its finger until it is struck again,
     also where a chord is ready before its first note. */
  const grip = (at, tune, finger, string) => ({
    at,
    set: {
      frets: [null, 3, null, null, tune, null],
      fingers: { 5: 2, 2: finger },
    },
    actions: [{ type: 'pluck', string }],
  })
  const tune = [
    grip(0, 3, 3, 2),
    grip(400, 5, 4, 5),
    grip(800, 3, 3, 2),
    grip(1200, 5, 4, 5),
    { at: 1600 },
  ]
  const low5 = change({
    cues: tune,
    duration: 1600,
    index: 1,
    strings: [5],
    finger: 1,
    everywhere: false,
  })
  assert.deepEqual(
    low5.cues.slice(0, 4).map((c) => c.set.fingers[5]),
    [1, 1, 1, 2],
    'the ringing bass changes fingers',
  )
}
console.log('PASS', notes, 'finger numbers, chosen fingers, chords, long notes')
