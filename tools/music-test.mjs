import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolveMusic, parseTextTab } from '../sdk/guitar.js'
import { specs } from './hand-fixture.mjs'
const { decodeHand } = await import('../src/hands/decode.ts')
const { pluckContacts, cachedPluckContacts } = await import('../src/hands.ts')
const { score } = await import('../src/score.ts')
const { initial } = await import('../src/program.ts')
function compile(input) {
  const r = resolveMusic(input)
  assert(r.ok, JSON.stringify(r.issues))
  return r.arrangement
}
for (const name of ['fretting-hand', 'picking-hand']) {
  const bytes = readFileSync('src/hands/assets/' + name + '.bin')
  assert(
    Buffer.from(decodeHand('data:;base64,' + bytes.toString('base64'))).equals(
      bytes,
    ),
  )
}
const scale = {
  kind: 'scale',
  family: 'minor pentatonic',
  root: 'A',
  bpm: 80,
  position: 5,
}
const text = [
  'e|-----------5-|',
  'B|-------5-8---|',
  'G|---5-7-------|',
  'D|-7-----------|',
  'A|-------------|',
  'E|-------------|',
].join('\n')
const tab = { kind: 'textTab', text, bpm: 80 }
const route = [
  [4, 7],
  [3, 5],
  [3, 7],
  [2, 5],
  [2, 8],
  [1, 5],
]
for (const instrument of ['acoustic', 'electric']) {
  for (const input of [
    scale,
    tab,
    {
      kind: 'tab',
      bpm: 80,
      events: route.map(([string, fret]) => ({ notes: [{ string, fret }] })),
    },
  ]) {
    const a = compile({ ...input, instrument })
    assert.deepEqual(
      a.events.map((e) => [e.notes[0].string, e.notes[0].fret]),
      route,
    )
    assert.deepEqual(
      a.events.map((e) => e.notes[0].midi),
      [57, 60, 62, 64, 67, 69],
    )
    assert.deepEqual(
      a.events.map((e) => e.at),
      [0, 375, 750, 1125, 1500, 1875],
    )
    assert.equal(a.duration, 2250)
    for (const hands of ['both', 'off', 'fret', 'pick']) {
      const s = score(
        { ...initial(), instrument, hands },
        a.cues,
        specs,
        pluckContacts,
      )
      assert.equal(s.voices.length, 6)
      assert.equal(s.duration, a.duration)
    }
  }
}
assert(compile(scale).map.length > 6)
assert.equal(compile({ ...tab, subdivision: 'quarter' }).events[2].at, 1500)
assert.equal(
  compile({ ...tab, timebase: 'ms', onsets: [0, 100, 260, 430, 610, 800] })
    .events[4].at,
  610,
)
const pinned = {
  kind: 'events',
  events: [
    {
      id: 'pair',
      notes: [
        { pitch: 'E4', string: 1, fret: 0 },
        { pitch: 'G4', string: 1, fret: 3 },
      ],
    },
  ],
}
const conflict = resolveMusic(pinned)
assert(!conflict.ok)
assert.equal(conflict.issues[0].code, 'STRING_CONFLICT')
assert.equal(conflict.issues[0].suggestion.fret, 5)
assert.equal(compile({ ...pinned, correct: true }).issues[0].applied, true)
assert.equal(pinned.events[0].notes[0].string, 1)
assert.equal(
  compile({ kind: 'events', events: [{ notes: ['E4', 'G4'] }] }).events[0].notes
    .length,
  2,
)
assert(!resolveMusic({ kind: 'chord', chord: 'Hmaj17' }).ok)
assert(!resolveMusic({ ...tab, text: text.slice(10) }).ok)
assert(
  !resolveMusic({
    kind: 'events',
    events: [{ notes: [{ string: 1, fret: 0, bend: 2 }] }],
  }).ok,
)
assert.equal(
  compile({ kind: 'note', note: { string: 6, fret: 0 }, capo: 2 }).events[0]
    .notes[0].midi,
  42,
)
for (const symbol of [
  'C',
  'Am',
  'F',
  'G7',
  'C/G',
  'Abmaj7',
  'B7b9',
  'Dm',
  'Em7',
  'G',
]) {
  const a = compile({ kind: 'chord', chord: symbol })
  const seq = score(initial(), a.cues, specs, pluckContacts)
  assert.equal(seq.voices.length, a.events[0].notes.length, symbol)
}
const row = '-5h7p5--5/8--7b9--x--12~--'
const system = [row, ...Array(5).fill('-'.repeat(row.length))]
  .map((s) => '|' + s + '|')
  .join('\n')
const tokens = parseTextTab(system)
assert.deepEqual(
  tokens.map((t) => t.notes[0].fret),
  [5, 7, 5, 5, 7, 0, 12],
)
assert.equal(tokens[3].notes[0].slideTo, 8)
assert.equal(tokens[4].notes[0].bend, 2)
assert.equal(tokens[6].notes[0].vibrato, true)
assert.equal(
  score(initial(), compile({ ...tab, text: system }).cues, specs, pluckContacts)
    .voices.length,
  7,
)
const song = compile({
  kind: 'song',
  sections: [
    { name: 'intro', music: scale, repeat: 2 },
    {
      name: 'chorus',
      music: { kind: 'progression', bpm: 120, chords: ['C', 'Am', 'F', 'G'] },
    },
  ],
})
assert.equal(song.duration, 12500)
assert.equal(new Set(song.events.map((e) => e.id)).size, song.events.length)
assert.deepEqual(
  compile(JSON.parse(JSON.stringify(song.source))).cues,
  song.cues,
)
// Contact correctness includes intentional misses, also with the hands hidden.
for (const instrument of ['acoustic', 'electric']) {
  for (const hands of ['both', 'off']) {
    for (const offset of [undefined, [-2, 6, 2]]) {
      const pick = {
        fingers: { thumb: { approach: [0.46, -0.56, -0.7], twist: -16 } },
      }
      if (offset) pick.offset = offset
      const set = {
        instrument,
        hands,
        frets: [0, 0, 0, 0, 0, 0],
        rig: { pick },
      }
      const actions = [
        { type: 'pluck', string: 6, player: 'thumb', velocity: 0.74 },
        { type: 'pluck', string: 1, player: 'index', velocity: 0.74 },
      ]
      const seq = score(
        initial(),
        [{ at: 0, set }, { at: 310, actions }, { at: 1000 }],
        specs,
        (pose, hits) => {
          const fast = pluckContacts(pose, hits)
          assert.deepEqual(fast, pluckContacts(pose, hits, true))
          const copy = cachedPluckContacts(pose, hits)
          assert.deepEqual(copy, fast)
          copy.fill(!copy[0])
          assert.deepEqual(cachedPluckContacts(pose, hits), fast)
          return fast
        },
      )
      assert.equal(seq.voices.length, offset ? 0 : 2)
    }
  }
}
const ringing = compile({
  kind: 'events',
  timebase: 'ms',
  events: [
    { at: 120, duration: 200, notes: [{ string: 6, fret: 0, duration: 600 }] },
    { at: 320, duration: 150, notes: [{ string: 1, fret: 1 }] },
    { at: 500, duration: 220, mute: true },
  ],
})
assert.equal(ringing.cues[0].at, 0)
const sustained = score(initial(), ringing.cues, specs, pluckContacts)
assert.deepEqual(
  sustained.voices.map((v) => [v.at, v.end]),
  [
    [120, 500],
    [320, 470],
  ],
)
assert.equal(
  compile({ kind: 'progression', chords: ['Am'], bpm: 120, timebase: 'ms' })
    .duration,
  2000,
)
assert(!resolveMusic({ ...scale, pins: { 0: { pitch: 'C3' } } }).ok)
assert.equal(compile({ ...scale, beatUnit: 8 }).events[1].at, 750)
assert.deepEqual(
  compile({
    kind: 'tab',
    style: 'pick',
    events: [{ notes: ['E4', 'G4'] }, { notes: ['D4', 'G4'] }],
  })
    .cues.slice(0, 2)
    .map((c) => c.actions[0].direction),
  ['down', 'up'],
)
console.log(
  'Authoring tests passed including both instruments, TAB, timing, chords, scales and sections.',
)
