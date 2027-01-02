// Written rhythm and string release are independent, including at section boundaries.
import assert from 'node:assert/strict'
const { resolveMusic } = await import('../src/authoring.ts')
const { score } = await import('../src/score.ts')
const { initial } = await import('../src/program.ts')
import { specs } from './hand-fixture.mjs'
const compile = (music) => {
  const result = resolveMusic(music)
  assert.ok(result.ok, JSON.stringify(result.issues))
  const a = result.arrangement
  const seq = score(initial(), a.cues, specs, undefined, false, a.events)
  return { a, seq }
}
const event = (string, duration, fret = 0) => ({
  duration: 1,
  notes: [{ string, fret, duration }],
})
const section = (...events) => ({
  name: 'part',
  music: { kind: 'tab', events },
})
for (const instrument of ['acoustic', 'electric']) {
  const song = (...sections) => ({
    kind: 'song',
    instrument,
    bpm: 120,
    style: 'fingerstyle',
    sections,
  })
  const bass = event(6, 2),
    melody = event(1)
  for (const music of [
    song(section(bass, melody)),
    song(section(bass), section(melody)),
  ]) {
    const { a, seq } = compile(music)
    assert.deepEqual(
      a.events.map((e) => [e.beat, e.at]),
      [
        [1, 0],
        [2, 500],
      ],
    )
    assert.equal(a.duration, 1000)
    assert.deepEqual(
      seq.voices.map((v) => [v.at, v.end]),
      [
        [0, 1000],
        [500, 1000],
      ],
    )
    const line = seq.timeline()
    assert.deepEqual(
      line.actions.map((a) => a.at),
      [0, 500],
    )
    assert.deepEqual(
      line.at(750).sounding.map((v) => [v.string, v.end]),
      [
        [6, 1000],
        [1, 1000],
      ],
    )
    assert.deepEqual(line.at(1000).sounding, [])
    assert.deepEqual(a.source, music)
  }
  const changed = section(melody)
  changed.music.bpm = 60
  assert.equal(compile(song(section(bass), changed)).a.duration, 1500)
  const repeat = compile(song({ ...section(bass), repeat: 2 }))
  assert.deepEqual(
    repeat.seq.voices.map((v) => [v.at, v.end]),
    [
      [0, 500],
      [500, 1500],
    ],
  )
  const end = (e, next = melody) =>
    compile(song(section(e), section(next))).seq.voices[0].end
  assert.equal(end(bass, { duration: 1, mute: true }), 500)
  assert.equal(end(bass, { duration: 1, rest: true }), 1000)
  assert.equal(end(event(6, 0.5)), 250)
  assert.equal(end(event(6), event(6)), 500)
  assert.equal(end(event(6), { duration: 1, rest: true }), 500)
  assert.equal(end(event(6)), 1000)
  assert.equal(end(event(6, undefined, 3)), 1000)
  const timed = (duration, at = 391) =>
    compile({
      kind: 'events',
      timebase: 'ms',
      style: 'fingerstyle',
      instrument,
      events: [
        { at: 91, duration: 300, notes: [{ string: 6, fret: 0, duration }] },
        { at, duration: 217, notes: [{ string: 1, fret: 0 }] },
      ],
    }).seq.voices.map((v) => [v.at, v.end])
  assert.deepEqual(timed(), [[91, 608], [391, 608]])
  assert.deepEqual(timed(300), [[91, 391], [391, 608]])
  assert.deepEqual(timed(undefined, 430), [[91, 391], [430, 647]])
  const chord = {
    duration: 1,
    notes: [1, 2, 3].map((string) => ({ string, fret: 2 })),
  }
  assert.equal(end(event(6, undefined, 2), chord), 500)
  assert.equal(end(event(6, 2, 2), chord), 1000)
  const swept = compile(
    song(
      section({
        duration: 1,
        stroke: 'down',
        spreadMs: 17,
        notes: [
          { string: 6, fret: 0, duration: 2, velocity: 0.33 },
          { string: 5, fret: 0, duration: 0.75, velocity: 0.91 },
        ],
      }),
      section(melody),
    ),
  )
  assert.deepEqual(
    swept.seq.voices.slice(0, 2).map((v) => [v.end, v.velocity]),
    [
      [1000, 0.33],
      [375, 0.91],
    ],
  )
  const hammer = compile(
    song(
      section(event(2, 1, 1), {
        duration: 1,
        notes: [{ string: 2, fret: 3, technique: 'hammer' }],
      }),
    ),
  )
  assert.ok(hammer.seq.timeline().actions[1].strikes[0].remaining > 0)
  const fixed = event(6, 1)
  fixed.notes[0].velocity = 0.43
  const test = compile(song(section(fixed, melody)))
  assert.equal(test.seq.voices[0].velocity, 0.43)
  assert.equal(test.seq.voices[0].end, 500)
}
console.log(
  'Section clock, repeats, held basses, explicit releases and dynamics passed',
)
// Only inferred rhythm may flex. The score stays deterministic, and explicit
// onsets, grid and raw expressive gestures keep their written times.
const lead = {
  kind: 'textTab',
  instrument: 'electric',
  style: 'pick',
  text: [
    'e|-2-3-5-3-2-|',
    'B|-----------|',
    'G|-----------|',
    'D|-----------|',
    'A|-----------|',
    'E|-----------|',
  ].join('\n'),
}
const inferred = compile(lead).a
assert.deepEqual(compile(lead).a.cues, inferred.cues)
const grid = inferred.events[0].beatMs / 2
const times = inferred.events.map((e) => e.at)
assert.ok(times[1] < grid && times[3] > 3 * grid, JSON.stringify(times))
assert.equal(times[2], grid * 2)
assert.equal(times[4], grid * 4)
const straight = compile({ ...lead, bpm: 120 })
assert.deepEqual(
  straight.a.events.map((e) => e.at),
  [0, 250, 500, 750, 1000],
)
const onsets = [0, 208, 500, 819, 1000]
assert.deepEqual(
  compile({ ...lead, timebase: 'ms', onsets }).a.events.map((e) => e.at),
  onsets,
)
const dynamics = straight.seq.voices.map((v) => v.velocity)
assert.ok(dynamics[2] > dynamics[1] && dynamics[2] > dynamics[4])
const bent = compile({
  kind: 'tab',
  bpm: 120,
  instrument: 'electric',
  events: [
    { duration: 2, notes: [{ string: 2, fret: 8, bend: 1, vibrato: true }] },
  ],
})
assert.equal(bent.seq.voices.length, 1)
assert.equal(bent.seq.timeline().actions.length, 1)
assert.equal(bent.seq.timeline().actions[0].strikes[0].path.at(-1).bend, 1)
assert.ok(
  bent.seq.sample(800).vibrato[2].depth > bent.seq.sample(250).vibrato[2].depth,
)
console.log(
  'Inferred offbeats, explicit timing, melodic peak and expressive keys passed',
)

// A bare TAB line can lean into a held landing. Vibrato belongs to the
// same contact used by the visible fingertip and the sound scheduler.
function landing(last = {}, instrument = 'electric', duration = 2) {
  return compile({
    kind: 'tab', instrument, style: 'pick', bpm: 120,
    events: [
      { duration: 0.5, notes: [{ string: 2, fret: 5 }] },
      { duration: 0.5, notes: [{ string: 2, fret: 5 }] },
      { duration, notes: [{ string: 2, fret: 8, ...last }] },
    ],
  })
}
const line = landing()
assert.deepEqual(line.seq.voices.map((v) => v.at), [0, 250, 500])
assert.ok(line.seq.voices[1].velocity < line.seq.voices[0].velocity)
assert.ok(line.seq.voices[2].velocity > line.seq.voices[1].velocity)
assert.equal(line.seq.sample(600).vibrato[2], undefined)
assert.equal(line.seq.sample(1200).vibrato[2].depth, 0.26)
assert.equal(line.a.events[2].notes[0].vibrato, undefined)
assert.ok(line.seq.sample(1200).bends[2] > 0)
assert.deepEqual(line.a.cues, landing().a.cues)
for (const other of [
  landing({ vibrato: false }), landing({ duration: 1 }), landing({ bend: 1 }),
  landing({ fret: 0 }), landing({ slideTo: 10 }), landing({}, 'acoustic'),
  landing({}, 'electric', 0.75),
]) assert.equal(other.seq.sample(800).vibrato[2], undefined)
assert.equal(landing({ velocity: 0.37 }).seq.voices[2].velocity, 0.37)
assert.equal(landing({ vibrato: true }).seq.sample(1200).vibrato[2].depth, 0.37)
console.log('Repeated notes, delayed lead vibrato and written overrides passed')
