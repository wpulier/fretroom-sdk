import assert from 'node:assert/strict'
import { resolveMusic, performanceTrack } from '../sdk/guitar.js'
import { boundaries } from '../site/practice-state.js'

const open = (duration, string = 1) => ({
  duration,
  notes: [{ string, fret: 0 }],
})
const compile = (music) => {
  const result = resolveMusic(music)
  assert.ok(result.ok, JSON.stringify(result.issues))
  return result.arrangement
}
const close = (a, b) =>
  assert.ok(Math.abs(a - b) <= 0.5, JSON.stringify([a, b]))
const song = {
  kind: 'song',
  sections: [
    {
      id: 'first',
      name: 'Verse',
      music: { kind: 'events', bpm: 120, meter: [4, 4], events: [open(4)] },
    },
    {
      id: 'second',
      name: 'Verse',
      music: { kind: 'events', bpm: 60, meter: [3, 4], events: [open(3)] },
    },
  ],
}
const a = compile(song)
assert.deepEqual(boundaries(a.events, a.duration, song), [0, 2000, 5000])
assert.deepEqual(
  a.timeline.bars.map((b) => b.at),
  [0, 2000],
)
assert.deepEqual(
  a.timeline.clicks.map((c) => c.at),
  [0, 500, 1000, 1500, 2000, 3000, 4000],
)
assert.deepEqual(
  a.timeline.clicks.filter((c) => c.accent).map((c) => c.at),
  [0, 2000],
)
const changing = {
  kind: 'events',
  bpm: 120,
  meter: [4, 4],
  beatUnit: 4,
  pickup: 1,
  changes: [
    { beat: 3, bpm: 60 },
    { beat: 6, meter: [6, 8] },
  ],
  events: [open(1), open(4), open(3)],
}
const b = compile(changing)
assert.deepEqual(
  b.timeline.bars.map((b) => [b.at, b.count]),
  [
    [0, 4],
    [500, 4],
    [4000, 6],
  ],
)
assert.deepEqual(
  b.timeline.clicks.slice(-6).map((c) => c.at),
  [4000, 4500, 5000, 5500, 6000, 6500],
)
assert.equal(b.duration, 7000)
assert.equal(performanceTrack({ music: changing }, b).time({ beat: 5 }), 3000)
const sustained = {
  kind: 'song',
  bpm: 120,
  sections: [
    {
      id: 'one',
      name: 'First',
      music: {
        kind: 'events',
        lengthBeats: 4,
        events: [
          { at: 3, duration: 1, notes: [{ string: 6, fret: 0, duration: 2 }] },
        ],
      },
    },
    {
      id: 'two',
      name: 'Second',
      repeat: 2,
      music: { kind: 'events', events: [open(4)] },
      variations: { 2: { 'event-1': open(4, 2) } },
    },
  ],
}
const c = compile(sustained)
assert.deepEqual(
  c.events.map((e) => e.at),
  [1500, 2000, 4000],
)
assert.equal(c.events[0].notes[0].duration, 1000)
const withoutLength = structuredClone(sustained)
delete withoutLength.sections[0].music.lengthBeats
assert.deepEqual(compile(withoutLength).timeline.bars, c.timeline.bars)
assert.deepEqual(
  c.timeline.bars.map((b) => b.at),
  [0, 2000, 4000],
)
assert.equal(c.events[2].notes[0].string, 2)
assert.deepEqual(
  performanceTrack({ music: sustained }, c).phrases.map((p) => [p.from, p.to]),
  [
    [0, 2000],
    [2000, 6000],
  ],
)
const swing = compile({
  kind: 'events',
  bpm: 60,
  swing: 2 / 3,
  events: [open(0.5), open(0.5), open(1)],
})
close(swing.events[1].at, 2000 / 3)
close(swing.duration, 2000)
const exact = {
  kind: 'events',
  timebase: 'ms',
  bpm: 66,
  events: [
    {
      at: 17.25,
      duration: 293.125,
      notes: [{ string: 1, fret: 3, duration: 491.25 }],
    },
    { at: 330.41, duration: 267.12, notes: [{ string: 2, fret: 0 }] },
  ],
}
for (const e of compile(exact).events) {
  const original = exact.events.find((x) => x.at === e.at)
  assert.equal(e.duration, original.duration)
  assert.equal(e.notes[0].duration, original.notes[0].duration)
}
console.log('PASS written time and sustain, accents, tempo, swing, pickup and endings')
