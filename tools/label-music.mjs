// Check the musical content consumed by both label renderers, independently of layout.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { specs } from './hand-fixture.mjs'
import { build, defaults, mapOf, songs } from '../dist/pieces.js'
import { harmony, withHarmony } from '../dist/harmony.js'
import { grips } from '../dist/fingering.js'
import {
  editPerformance,
  pitchClass,
  planFingerings,
  resolveMusic,
  sounding,
} from '../dist/sdk/guitar.js'
const { initial, patchState, timeline } = await import('../src/program.ts')
const { mapMarkers } = await import('../src/authoring.ts')
const play = (cues) => timeline(initial(), cues, specs).sample
const words = (state) =>
  sounding(state)
    .map((n) => n.role)
    .join(' ')
const make = (key, fields = {}) =>
  build(key, { ...defaults, kind: 'acoustic', style: 'pick', ...fields })
function compile(music) {
  const result = resolveMusic(music)
  assert.ok(result.ok, JSON.stringify(result.issues))
  return result.arrangement
}

test('Paper Moonrise follows the TAB across changes, backwards seeks and the repeat', async () => {
  const { value, duration } = await make('moonrise')
  const at = play(value)
  assert.equal(words(at(0)), '1 3 5 1 5 1')
  assert.equal(words(at(2608)), '1 3 5 1 5 1')
  assert.equal(words(at(2609)), '1 3 5 9 5')
  assert.equal(words(at(5217)), '1 5 1 ♭3 ♭7 ♭3')
  assert.equal(words(at(7826)), '1 5 1 3')
  assert.equal(words(at(duration)), '1 3 5 1 5 1')
  assert.equal(words(at(200)), '1 3 5 1 5 1')
})

test('every named change on the built-in TAB sets the same root on the neck', () => {
  for (const { id, cues, duration, guitar } of songs) {
    const at = play(cues)
    for (const c of harmony(
      cues,
      grips(cues, guitar, planFingerings),
      duration,
    ))
      assert.equal(
        at(c.at).root,
        pitchClass(c.name.match(/^[A-G][♯♭]?/)[0]),
        id + ' ' + c.name,
      )
  }
})

test('each SDK chord quality has the same degrees in all twelve keys', () => {
  // Independent of the resolver's semitone table. Ninth chords may omit
  // the fifth, so check the essential tones as well as any optional fifth.
  const formulas = {
    '': '1 3 5',
    m: '1 ♭3 5',
    5: '1 5',
    7: '1 3 5 ♭7',
    maj7: '1 3 5 7',
    m7: '1 ♭3 5 ♭7',
    m7b5: '1 ♭3 ♭5 ♭7',
    dim: '1 ♭3 ♭5',
    dim7: '1 ♭3 ♭5 ♭♭7',
    aug: '1 3 ♯5',
    sus2: '1 2 5',
    sus4: '1 4 5',
    6: '1 3 5 6',
    m6: '1 ♭3 5 6',
    9: '1 3 ♭7 9',
    m9: '1 ♭3 ♭7 9',
    maj9: '1 3 7 9',
    add9: '1 3 5 9',
    '7#5': '1 3 ♯5 ♭7',
    '7b5': '1 3 ♭5 ♭7',
    '7b9': '1 3 ♭7 ♭9',
    '7#9': '1 3 ♭7 ♯9',
  }
  for (const root of 'C C# D E♭ E F F# G A♭ A B♭ B'.split(' ')) {
    for (const [quality, formula] of Object.entries(formulas)) {
      const chord = root + quality
      const { cues } = compile({ kind: 'chord', chord })
      const state = patchState(initial(), cues[0].set, specs)
      assert.equal(state.root, pitchClass(root), chord)
      const roles = new Set(sounding(state).map((n) => n.role))
      if (['9', 'm9', 'maj9'].includes(quality)) roles.delete('5')
      assert.deepEqual(roles, new Set(formula.split(' ')), chord)
    }
  }
})

test('generated changes honor chord symbols, inversions, alterations and custom shapes', async () => {
  const { value } = await make('chords', {
    bpm: 120,
    chords: 'G/B:2 D/F#:2 Em7 Cadd9 E7#9',
    shapes: { 'E7#9': '076780' },
  })
  const at = play(value)
  assert.equal(words(at(0)), '3 5 1 3 1')
  assert.equal(words(at(1000)), '3 1 5 1 3')
  assert.equal(at(2000).tonic, 'E')
  assert.equal(words(at(4000)), '1 3 5 9 3')
  assert.equal(words(at(6000)), '1 1 3 ♭7 ♯9 1')
})

test('a held shape, a TAB column and a named diagram use the same degrees', async () => {
  const { value } = await make('pattern', {
    strings: '6 3 4 1',
    frets: '3 2 0 0 3 3',
  })
  assert.equal(words(play(value)(0)), '1 3 5 1 5 1')
  const tab = ['e|-3-|', 'B|-3-|', 'G|-0-|', 'D|-0-|', 'A|-2-|', 'E|-3-|'].join(
    '\n',
  )
  assert.equal(
    words(play((await make('tab', { tab })).value)(0)),
    '1 3 5 1 5 1',
  )
  const diagram = await make('board.chord', { chord: 'D', quality: 'dim7' })
  assert.ok(words(play([{ at: 0, set: diagram.value }])(0)).includes('♭♭7'))
})

test('agent edits and repeated sheets keep written roots independent of section names', () => {
  const source = {
    music: {
      kind: 'song',
      sections: [
        {
          id: 'verse',
          name: 'A',
          repeat: 2,
          music: {
            kind: 'events',
            events: [
              { id: 'one', chord: 'G' },
              { id: 'two', chord: 'D/F#' },
            ],
          },
        },
      ],
    },
  }
  const next = editPerformance(source, [
    { section: 'verse', occurrence: 2, event: 'one', patch: { chord: 'Em' } },
  ])
  const a = compile(next.music)
  const at = play(a.cues)
  assert.deepEqual(
    a.events.map((e) => at(e.at).tonic),
    ['G', 'D', 'E', 'D'],
  )
  const b = compile({ kind: 'sheet', text: '[G]First [D:2]then [Em:2]here' })
  assert.deepEqual(
    b.events.map((e) => e.root),
    ['G', 'D', 'E'],
  )
})

test('unnamed SDK grips use sounding pitches with capo and tuning, authored degrees win', () => {
  const frets = [3, 2, 0, 0, 3, 3]
  for (const setup of [{ capo: 2 }, { tuning: [42, 47, 52, 57, 61, 66] }]) {
    const a = compile({ kind: 'events', ...setup, events: [{ frets }] })
    assert.equal(a.events[0].root, 'A')
    assert.equal(words(play(a.cues)(0)), '1 3 5 1 5 1')
  }
  const a = compile({ kind: 'events', root: 'C', events: [{ frets }] })
  assert.equal(words(play(a.cues)(0)), '5 7 2 5 2 5')
  const b = compile({
    kind: 'events',
    root: 'G',
    events: [{ notes: [{ pitch: 69, role: '9' }] }],
  })
  assert.equal(words(play(b.cues)(0)), '9')
})

test('scale notes and the background map share spelling and degree, even after expansion', () => {
  const music = { kind: 'scale', root: 'C', family: 'lydian', position: 5 }
  const a = compile(music)
  assert.equal(a.events[3].notes[0].role, '♯4')
  assert.equal(a.map.find((n) => n.midi % 12 === 6).role, '♯4')
  assert.ok(mapMarkers(a, 'note', true).some((m) => /^F♯\d$/.test(m.text)))
  assert.equal(
    mapOf(a.cues, 'C', { words: 'interval' }).find((m) => m.text === '♯4')
      ?.text,
    '♯4',
  )
  const next = editPerformance({ music }, [{ expand: true }])
  assert.equal(compile(next.music).events[3].notes[0].role, '♯4')
})

test('a section name is never a chord and an unrelated section starts fresh', async () => {
  const music = {
    kind: 'song',
    sections: [
      { name: 'A', music: { kind: 'sheet', text: 'G Cadd9' } },
      { name: 'B', music: { kind: 'events', events: [{ notes: [60] }] } },
    ],
  }
  const piece = await make('music', { music })
  assert.deepEqual(
    harmony(piece.value, undefined, piece.duration, piece.events).map(
      (c) => c.name,
    ),
    ['G', 'Cadd9'],
  )
  const previous = compile({
    kind: 'song',
    sections: [
      { name: 'First', music: { kind: 'chord', chord: 'G' } },
      { name: 'Second', music: { kind: 'notes', notes: [60] } },
    ],
  })
  assert.equal(previous.events[1].notes[0].role, '1')
})

test('separate fast block chords are changes even below the passing-note threshold', () => {
  const a = compile({
    kind: 'events',
    events: [
      { frets: [3, 2, 0, 0, 3, 3] },
      { frets: [null, null, 0, 2, 3, 2] },
    ],
  })
  assert.deepEqual(
    a.events.map((e) => e.root),
    ['G', 'D'],
  )
})

test('chord spellings cover notes held over from earlier attacks', () => {
  const a = compile({
    kind: 'events',
    events: [
      { notes: [{ string: 4, fret: 0, duration: 2 }] },
      { chord: 'Cadd9', frets: [null, 3, null, 0, 1, 0] },
    ],
  })
  assert.equal(words(play(a.cues)(a.events[1].at)), '1 9 5 1 3')
})

test('a finger map never substitutes a harmonic interval for a finger', () => {
  const a = compile({ kind: 'scale', root: 'G', position: 0 })
  const markers = mapMarkers(a, 'finger')
  assert.ok(markers.some((m) => m.text === 'O'))
  assert.ok(markers.every((m) => /^[O1234T·]$/.test(m.text)))
})

test('the tune, power chords and three-note jazz grips have an explicit tonal context', () => {
  for (const [id, root] of [
    ['whiskey', 'D'],
    ['motor', 'A'],
    ['blue-hour', 'D'],
  ]) {
    const at = play(songs.find((s) => s.id === id).cues)
    assert.equal(at(0).tonic, root, id)
    if (id === 'blue-hour') assert.equal(words(at(2500)), '1 ♭7 3')
    if (id === 'motor') assert.equal(words(at(900)), '1 5 1')
  }
})

test('an implicit grip repeated over a section boundary keeps its own root', () => {
  const a = compile({
    kind: 'song',
    sections: [
      {
        name: 'Riff',
        repeat: 2,
        music: { kind: 'events', events: [{ frets: [3, 2, 0, 0, 3, 3] }] },
      },
    ],
  })
  assert.deepEqual(
    a.events.map((e) => e.root),
    ['G', 'G'],
  )
})

test('legacy cues respect explicit roots and roles and skip non-chord captions', () => {
  const frets = [3, 2, 0, 0, 3, 3]
  const cues = [
    { at: 0, caption: 'G/B', set: { frets: [null, 2, 0, 0, 0, 3] } },
    {
      at: 800,
      caption: 'D',
      set: { frets: [null, null, null, null, null, 3] },
    },
    { at: 1500, set: { root: 'C', frets, roles: { 4: '9' } } },
    { at: 2300, set: { frets } },
  ]
  const before = structuredClone(cues)
  const at = play(withHarmony(cues))
  assert.deepEqual(cues, before)
  assert.equal(words(at(0)), '3 5 1 3 1')
  assert.equal(words(at(800)), '1')
  assert.equal(words(at(1500)), '5 7 9 5 2 5')
  assert.equal(words(at(2300)), '5 7 2 5 2 5')
})

test('three simultaneous notes can establish a triad, a lone bass cannot', () => {
  const a = compile({
    kind: 'events',
    events: [
      { notes: [55] },
      { notes: [55, 59, 62] },
      { notes: [54, 57, 62] },
      { notes: [57] },
    ],
  })
  assert.deepEqual(
    a.events.map((e) => e.root),
    ['C', 'G', 'D', 'D'],
  )
  assert.deepEqual(
    a.events[2].notes.map((n) => n.role),
    ['3', '5', '1'],
  )
})

test('a tapped grip can change harmony without saving an implicit key', async () => {
  const { value } = await make('board.free')
  for (const [frets, expected] of [
    [[3, 2, 0, 0, 3, 3], '1 3 5 1 5 1'],
    [[null, null, 0, 2, 3, 2], '1 5 1 3'],
  ]) {
    const cues = [{ at: 0, set: { ...value, frets } }]
    assert.equal(words(play(withHarmony(cues))(0)), expected)
    assert.equal(cues[0].set.root, undefined)
  }
})

test('a written chord remains the reference through a partial voicing and a pickup', () => {
  const a = compile({
    kind: 'events',
    events: [
      { chord: 'g5', frets: [3, null, 0, null, null, null] },
      { notes: [59] },
    ],
  })
  assert.deepEqual(
    a.events.map((e) => e.root),
    ['G', 'G'],
  )
  assert.equal(a.events[1].notes[0].role, '3')
})
