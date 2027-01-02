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
// A fretting-hand ornament is not part of a simultaneous pick stroke.
for (const style of ['pick', 'fingerstyle', 'hybrid']) {
  const bass = { string: 5, fret: 0 }
  const top = { string: 2, fret: 1 }
  const hammer = { ...top, fret: 3, technique: 'hammer' }
  const pull = { ...top, technique: 'pull' }
  const a = compile({
    kind: 'tab', style, bpm: 92,
    events: [
      { notes: [top] },
      { notes: [hammer, bass] },
      { notes: [pull, bass, { string: 4, fret: 0 }] },
    ],
  })
  const [, second, third] = a.cues
  assert.equal(second.actions.find(x => x.type === 'hammer').player, undefined)
  assert.equal(third.actions.find(x => x.type === 'pull').player, undefined)
  assert.equal(second.actions.find(x => x.string === 5).player,
    style === 'fingerstyle' ? 'thumb' : 'pick')
  if (style === 'pick') {
    assert.equal(second.actions.find(x => x.string === 5).direction, 'up')
    assert.deepEqual(third.actions.find(x => x.type === 'strum').strings, [5, 4])
  }
}
// Allow the thumb time to plant again on fast repeated bass notes.
for (const instrument of ['acoustic', 'electric']) {
  for (const string of [4, 5, 6]) {
    const repeat = (gap, player) => compile({
      kind: 'tab', style: 'fingerstyle', timebase: 'ms', instrument,
      events: Array.from({ length: 4 }, (_, i) => ({
        at: i * gap, duration: gap, notes: [{ string, fret: 0, player }],
      })),
    })
    const players = a => a.events.map(e => e.notes[0].player)
    assert.deepEqual(players(repeat(170)), Array(4).fill('thumb'))
    assert.deepEqual(players(repeat(62, 'thumb')), Array(4).fill('thumb'))
    for (const gap of [58, 72]) {
      const a = repeat(gap)
      assert.deepEqual(players(a), ['thumb', 'index', 'thumb', 'index'])
      const seq = score({ ...initial(), instrument }, a.cues, specs, pluckContacts)
      assert.equal(seq.voices.length, 4, [instrument, string, gap].join(' '))
    }
  }
}
// A lower finger still holding a note underneath a hammer can stay
// through its return. Respect an explicit change of finger.
for (const instrument of ['electric', 'acoustic']) {
  for (let string = 1; string <= 6; string++) {
    const play = (finger) =>
      compile({
        kind: 'tab',
        timebase: 'ms',
        instrument,
        events: [
          { fret: 4, finger: 1 },
          { fret: 6, finger: 4, technique: 'hammer' },
          { fret: 4, finger, technique: 'pull' },
          { fret: 4 },
        ].map((note, i) => ({
          at: i * 190,
          duration: 190,
          notes: [{ ...note, string }],
        })),
      }).events.map((e) => e.notes[0].finger)
    assert.deepEqual(play(), [1, 4, 1, 1])
    assert.equal(play(2)[2], 2)
  }
}
const bytes = readFileSync('src/hands/assets/hand.bin')
assert(
  Buffer.from(decodeHand('data:;base64,' + bytes.toString('base64'))).equals(
    bytes,
  ),
)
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
// One continuous hand must play both the pinch and the intervening notes.
// No player, fingering or picking direction was supplied in this TAB.
const pinch = {
  kind: 'textTab',
  text: [
    'e|--2---0-|',
    'B|----3---|',
    'G|0-------|',
    'D|--------|',
    'A|------0-|',
    'E|--0-----|',
  ].join('\n'),
}
for (const instrument of ['acoustic', 'electric']) {
  const input = { ...pinch, instrument }
  const hand = compile(input)
  assert.ok(
    hand.events
      .flatMap((e) => e.notes)
      .every((n) => n.player && n.player !== 'pick'),
  )
  assert.deepEqual(hand.source, input)
  const picked = compile({ ...input, style: 'pick' })
  assert.ok(
    picked.cues.some((c) =>
      c.actions?.some((a) => a.type === 'strum' && a.player === 'pick'),
    ),
  )
  assert.ok(
    compile({ ...tab, instrument }).events.every(
      (e) => e.notes[0].player === 'pick',
    ),
  )
  assert.deepEqual(
    hand.events.map((e) => e.at),
    picked.events.map((e) => e.at),
  )
}
const route = [
  [4, 7],
  [3, 5],
  [3, 7],
  [2, 5],
  [2, 8],
  [1, 5],
]
// A rake is one continuous stroke, including strings that make only a click.
// Pick motion and per-string damping must survive in both directions.
for (const instrument of ['electric', 'acoustic']) {
  const input = {
    kind: 'tab',
    instrument,
    style: 'pick',
    events: [
      {
        stroke: 'down',
        notes: [6, 5, 4, 3, 2, 1].map((string) => ({
          string,
          fret: 0,
          technique: 'dead',
        })),
      },
      {
        stroke: 'up',
        notes: [
          { string: 4, fret: 0, technique: 'dead' },
          { string: 2, fret: 12, technique: 'harmonic' },
          { string: 1, fret: 0 },
        ],
      },
    ],
  }
  const a = compile(input)
  assert.deepEqual(a.source, input)
  const plan = score({ ...initial(), instrument }, a.cues, specs, pluckContacts)
  assert.deepEqual(
    plan.voices.map((v) => v.s),
    [6, 5, 4, 3, 2, 1, 1, 2, 4],
  )
  assert.ok(
    plan.voices.every((v) => v.type === 'strum' && v.sweep && !v.missed),
  )
  assert.deepEqual(
    plan.voices.map((v) => v.articulation),
    [...Array(6).fill('dead'), undefined, 'harmonic', 'dead'],
  )
  for (const v of plan.voices.filter((v) => v.articulation === 'dead'))
    assert.ok(v.end > v.at && v.end - v.at <= 120)
  for (const articulations of [
    { 1: 'pull' },
    { 7: 'dead' },
    { 3: 'dead' },
    [],
  ]) {
    assert.throws(
      () =>
        score(
          { ...initial(), instrument },
          [
            {
              at: 0,
              actions: [{ type: 'strum', strings: [1, 2], articulations }],
            },
            { at: 400 },
          ],
          specs,
        ),
      /Invalid strum articulation/,
    )
  }
  input.events[1].notes[0].player = 'thumb'
  assert.equal(resolveMusic(input).ok, false)
}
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
// Only the blade changes sides. Legato and a free finger can both
// sound notes while the pick is waiting for the return stroke.
for (const instrument of ['electric', 'acoustic']) {
  for (const technique of ['hammer', 'pull']) {
    const start = technique === 'hammer' ? 0 : 2
    const pair = [{ string: 3, fret: 0 }, { string: 2, fret: 0 }]
    const passage = compile({
      kind: 'events',
      instrument,
      style: 'pick',
      events: [
        { notes: [{ string: 3, fret: start }] },
        { notes: [{ string: 3, fret: 2 - start, technique }] },
        { notes: pair },
        { notes: [{ string: 1, fret: 0, player: 'middle' }] },
        { notes: pair },
        { notes: pair, stroke: 'down' },
        { notes: [{ string: 3, fret: 0 }] },
      ],
    })
    const blade = passage.cues
      .flatMap((cue) => cue.actions ?? [])
      .filter((action) => action.player === 'pick')
    assert.deepEqual(
      blade.map((a) => a.direction),
      ['down', 'up', 'down', 'down', 'up'],
    )
    assert.deepEqual(blade[1].strings, [2, 3])
    assert.deepEqual(blade[2].strings, [3, 2])
  }
}
console.log(
  'Authoring tests passed including both instruments, TAB, timing, chords, scales and sections.',
)
