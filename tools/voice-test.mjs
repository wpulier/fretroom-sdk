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
  assert.deepEqual(timed(), [
    [91, 608],
    [391, 608],
  ])
  assert.deepEqual(timed(300), [
    [91, 391],
    [391, 608],
  ])
  assert.deepEqual(timed(undefined, 430), [
    [91, 391],
    [430, 647],
  ])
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
assert.equal(bent.seq.sample(250).vibrato[2], undefined)
assert.ok(bent.seq.sample(800).vibrato[2].depth > 0)
console.log(
  'Inferred offbeats, explicit timing, melodic peak and expressive keys passed',
)

// A bare TAB line can lean into a held landing. Vibrato belongs to the
// same contact used by the visible fingertip and the sound scheduler.
function landing(last = {}, instrument = 'electric', duration = 2) {
  return compile({
    kind: 'tab',
    instrument,
    style: 'pick',
    bpm: 120,
    events: [
      { duration: 0.5, notes: [{ string: 2, fret: 5 }] },
      { duration: 0.5, notes: [{ string: 2, fret: 5 }] },
      { duration, notes: [{ string: 2, fret: 8, ...last }] },
    ],
  })
}
const line = landing()
assert.deepEqual(
  line.seq.voices.map((v) => v.at),
  [0, 250, 500],
)
assert.ok(line.seq.voices[1].velocity < line.seq.voices[0].velocity)
assert.ok(line.seq.voices[2].velocity > line.seq.voices[1].velocity)
assert.equal(line.seq.sample(600).vibrato[2], undefined)
assert.equal(line.seq.sample(1200).vibrato[2].depth, 0.26)
assert.equal(line.a.events[2].notes[0].vibrato, undefined)
assert.ok(line.seq.sample(1200).bends[2] > 0)
assert.deepEqual(line.a.cues, landing().a.cues)
for (const other of [
  landing({ vibrato: false }),
  landing({ duration: 1 }),
  landing({ bend: 1 }),
  landing({ fret: 0 }),
  landing({ slideTo: 10 }),
  landing({}, 'acoustic'),
  landing({}, 'electric', 0.75),
])
  assert.equal(other.seq.sample(800).vibrato[2], undefined)
assert.equal(landing({ velocity: 0.37 }).seq.voices[2].velocity, 0.37)
assert.equal(landing({ vibrato: true }).seq.sample(1200).vibrato[2].depth, 0.37)
console.log('Repeated notes, delayed lead vibrato and written overrides passed')

// Holding the arrival longer must not stretch the travel across the neck.
function gesture(note, duration = 2, repeat = false, capo = 0) {
  const attack = { string: 2, fret: 5 }
  return compile({
    kind: 'tab',
    instrument: 'electric',
    style: 'pick',
    bpm: 120,
    capo,
    events: [
      { duration, notes: [{ ...attack, ...note }] },
      ...(repeat ? [{ duration: 1, notes: [attack] }] : []),
    ],
  }).seq
}
for (const duration of [1, 2, 4]) {
  for (const slideTo of [1, 9]) {
    const seq = gesture({ slideTo }, duration, true, 2)
    const fret = (at) => seq.sample(at).slides[2] ?? seq.sample(at).frets[4]
    assert.equal(fret(50), 7, 'let the pick speak before travelling')
    assert.equal(fret(300), slideTo + 2, 'arrive before the sustain')
    assert.equal(
      fret(500 * duration - 1),
      slideTo + 2,
      'no glide back before a restrike',
    )
    assert.equal(fret(500 * duration), 7)
    assert.deepEqual(
      seq.voices.map((v) => v.at),
      [0, 500 * duration],
    )
  }
}
for (const bend of [0.5, 1, 2]) {
  const seq = gesture({ bend, vibrato: true })
  const pitch = (at) => seq.sample(at).bends[2] ?? 0
  assert.equal(pitch(70), 0)
  const held = Array.from({ length: 480 }, (_, j) => pitch(500 + j))
  assert.ok(Math.max(...held) <= bend && Math.max(...held) >= bend - 0.005)
  assert.ok(Math.min(...held) < bend - 0.08 && Math.min(...held) >= bend - 0.2)
  assert.ok(Math.abs(pitch(999) - bend) < 0.01)
  const still = gesture({ bend }, 2, true)
  assert.equal(still.sample(990).bends[2], bend)
}
const short = gesture({ slideTo: 8, duration: 0.4 })
assert.equal(short.sample(170).slides[2], 8)
const high = Array.from(
  { length: 640 },
  (_, j) => line.seq.sample(850 + j).bends[2] ?? 0,
)
assert.ok(Math.max(...high) > 0.22, 'keep audible vibrato')
assert.ok(
  high.reduce((a, b) => a + b) / high.length < 0.095,
  'return to the fret between peaks',
)
assert.deepEqual(
  gesture({ slideTo: 9, vibrato: true }).voices.map((v) => v.at),
  [0],
)
console.log(
  'Pitch destinations, bent vibrato, short notes, capo and restrikes passed',
)

// A rolling accompaniment keeps the treble line distinct across columns.
const roll = (start, velocity) =>
  compile({
    kind: 'tab',
    bpm: 120,
    instrument: 'acoustic',
    style: 'fingerstyle',
    events: [start, 3, 1, 3, start].map((string, i) => ({
      duration: 0.5,
      notes: [{ string, fret: 0, velocity: i === 1 ? velocity : undefined }],
    })),
  }).seq.voices.map((v) => v.velocity)
const levels = roll(6)
assert.ok(levels[0] > levels[1] && levels[2] > levels[3] + 0.13)
assert.ok(roll(2)[1] > levels[1] + 0.1, 'leave a treble melody alone')
assert.equal(roll(6, 0.93)[1], 0.93)
console.log('Bass, broken chord, melody balance and touch overrides passed')

// The editor still sees the BPM grid. Audio, TAB highlighting and the
// visible hand see the attack on a single, slightly inflected clock.
assert.ok(straight.seq.voices[1].at < 250)
for (const [i, e] of straight.a.events.entries()) {
  const turn = straight.seq.timeline().actions[i]
  assert.equal(turn.id, e.id)
  assert.equal(turn.writtenAt, i * 250)
  assert.equal(turn.at, straight.seq.voices[i].at)
  assert.equal(turn.strikes[0].intent.role, 'melody')
}
const timedLine = compile({ ...lead, timebase: 'ms', onsets })
assert.deepEqual(
  timedLine.seq.voices.map((v) => v.at),
  onsets,
)
const estimated = [5, 7, 10].map((fret, i) => ({
  at: i / 2,
  duration: 0.5,
  estimate: { at: i / 2, duration: 0.5 },
  notes: [{ string: 2, fret }],
}))
const imported = (events) =>
  compile({ kind: 'events', instrument: 'electric', bpm: 120, events })
assert.ok(imported(estimated).seq.voices[1].at < 250)
estimated[1].at = 0.51
assert.equal(imported(estimated).seq.voices[1].at, 255)
assert.equal(landing({ duration: 2 }).seq.sample(1200).vibrato[2].depth, 0.26)
const long = landing({ duration: 4 }, 'electric', 4)
assert.ok(long.seq.sample(1800).vibrato[2].depth > 0.4)
const turn = {
  ...lead,
  bpm: 200,
  text: lead.text.replace('2-3-5-3-2', '5-7-5-8-5'),
}
const ornament = compile(turn)
assert.deepEqual(
  ornament.seq.voices.slice(0, 3).map((v) => v.type),
  ['pluck', 'hammer', 'pull'],
)
assert.ok(ornament.seq.voices[1].remaining > 0)
assert.equal(
  ornament.a.events[0].notes[0].finger,
  ornament.a.events[2].notes[0].finger,
)
assert.equal(ornament.a.events[1].notes[0].player, undefined)
assert.deepEqual(
  compile({ ...turn, timebase: 'ms', onsets }).seq.voices.map((v) => v.type),
  onsets.map(() => 'pluck'),
)
const repeat = compile({
  kind: 'song',
  instrument: 'electric',
  bpm: 120,
  sections: [
    {
      name: 'verse',
      music: lead,
      repeat: 2,
    },
  ],
})
const first = repeat.seq.timeline().actions[0].strikes[0]
const answer = repeat.seq.timeline().actions[5].strikes[0]
assert.equal(answer.intent.repetition, 1)
assert.ok(answer.velocity < first.velocity)
const arpeggio = compile({
  kind: 'tab',
  bpm: 120,
  style: 'pick',
  events: [
    {
      duration: 0.5,
      notes: [
        { string: 6, fret: 0 },
        { string: 3, fret: 0 },
      ],
    },
    { duration: 0.5, notes: [{ string: 1, fret: 2 }] },
    { duration: 0.5, mute: true },
  ],
})
assert.equal(arpeggio.seq.voices[0].end, 500)
const travel = gesture({ slideTo: 9 })
const distance = travel.travel(travel.voices[0], 750)
assert.ok(distance > 0.84 && distance < 0.92, String(distance))
assert.equal(travel.travel(travel.voices[0], 750), distance)
console.log(
  'Inferred grid, intention, answer, legato, swept pedal and integrated travel passed',
)

function pedal(fret, destination, duration) {
  return compile({
    kind: 'tab',
    style: 'pick',
    instrument: 'electric',
    bpm: 100,
    events: [
      { duration: 0.5, notes: [{ string: 6, fret, duration }] },
      { duration: 0.5, notes: destination },
    ],
  }).seq
}
const answerDyad = [
  { string: 4, fret: 7 },
  { string: 3, fret: 6 },
]
for (const shift of [0, 3, 6]) {
  const voice = pedal(
    5 + shift,
    answerDyad.map((n) => ({ ...n, fret: n.fret + shift })),
  )
  assert.equal(voice.voices[0].end, 600)
  assert.equal(voice.timeline().at(450).sounding.length, 3)
  assert.equal(voice.timeline().actions[1].contacts[0].held, true)
}
assert.equal(pedal(5, answerDyad, 0.5).voices[0].end, 300)
assert.equal(pedal(5, [{ string: 5, fret: 2 }]).voices[0].end, 300)
assert.equal(pedal(5, [{ string: 2, fret: 14 }]).voices[0].end, 300)
console.log(
  'Playable picked bass under a fourth-string answer, explicit lifts, steps and shifts passed',
)

// A new, evenly authored drill makes the pick turn around quickly and
// then land. Dynamics and take choice must survive a reverse seek.
{
  const exercise = {
    kind: 'tab',
    style: 'pick',
    bpm: 120,
    instrument: 'electric',
    events: [0.25, 0.25, 0.25, 0.25, 1].map((duration) => ({
      duration, notes: [{ string: 1, fret: 11, velocity: 0.78 }],
    })),
  }
  const { seq } = compile(exercise)
  const snapshot = (s) => s.voices.map((v) => [v.at, v.velocity, v.speed, v.take])
  const before = snapshot(seq)
  assert.deepEqual(seq.voices.map((v) => v.take), [0, 1, 2, 0, 1])
  assert.deepEqual(seq.voices.map((v) => v.at), [0, 125, 250, 375, 500])
  assert.ok(seq.voices.every((v) => v.velocity === 0.78))
  assert.ok(seq.voices[1].speed < seq.voices[2].speed)
  assert.ok(seq.voices[4].speed > seq.voices[2].speed)
  seq.sample(800)
  seq.sample(0)
  assert.deepEqual(snapshot(seq), before)
  assert.deepEqual(snapshot(compile(exercise).seq), before)
  const slow = compile({ ...exercise, bpm: 55 }).seq
  assert.ok(slow.voices.every((v) => v.speed === 1))
  for (const fret of [3, 8, 13]) {
    const note = { string: 2, fret, slideTo: fret + 3, vibrato: true }
    const held = gesture(note, 3)
    const quick = gesture(note, 1)
    assert.ok(held.sample(1050).vibrato[2].depth > 0.65)
    assert.ok(quick.sample(370).vibrato[2].depth < 0.4)
    assert.equal(held.voices.length, 1)
    assert.equal(held.sample(1200).slides[2], fret + 3)
  }
}
console.log('Pick recovery, repeatability and expressive slide landings passed')
