import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  editPerformance,
  performanceTrack,
  resolveMusic,
  createPerformanceSession,
  createMusicSet,
  createMusicPiece,
} from '../sdk/guitar.js'
import { specs } from './hand-fixture.mjs'
const { initial } = await import('../src/program.ts')
const { checkPerformance, prepareMusic } = await import('../src/live.ts')

// The fallback is a planning default, never an edit. A failed second
// attempt must leave the original diagnosis available to the author.
{
  const note = { string: 4, fret: 0 }
  const tab = { kind: 'tab', events: [{ notes: [note] }] }
  async function attempts(input, code = 'CONTACT') {
    const styles = []
    const first = { ok: false, issues: [{ code, eventId: 'first' }] }
    const snapshot = structuredClone(input)
    const result = await prepareMusic({
      base: initial(),
      plan: async ([source, defaults]) => {
        assert.deepEqual(source, snapshot)
        styles.push(defaults.style)
        return styles.length === 1 ? first : { ok: false, issues: [] }
      },
    }, input)
    assert.deepEqual(input, snapshot)
    assert.deepEqual(result, first)
    return styles
  }
  assert.deepEqual(await attempts(tab), [undefined, 'fingerstyle'])
  assert.deepEqual(await attempts(tab, 'INVALID_INPUT'), [undefined])
  for (const input of [
    { ...tab, kind: 'events' },
    { ...tab, style: 'pick' },
    { ...tab, style: 'fingerstyle' },
    { ...tab, style: 'hybrid' },
    { ...tab, events: [{ notes: [note], stroke: 'up' }] },
    { ...tab, events: [{ notes: [note], spreadMs: 0 }] },
    { ...tab, events: [{ notes: [{ ...note, player: 'ring' }] }] },
    { ...tab, events: [{ notes: [{ ...note, technique: 'palmMute' }] }] },
  ])
    assert.deepEqual(await attempts(input), [undefined])
  console.log('PASS TAB contact retry respects written picking and reports failed contacts')
}
const source = JSON.parse(readFileSync('examples/session-study.json')).items[0]
const changed = editPerformance(source, [
  { section: 'shape', event: 'third', occurrence: 2, patch: { notes: [65] } },
])
const result = resolveMusic(changed.music)
assert.ok(result.ok)
const a = result.arrangement
assert.deepEqual(
  a.events.map((e) => e.notes[0].midi),
  [60, 64, 60, 65, 60],
)
const both = editPerformance(changed, [
  { section: 'shape', event: 'third', patch: { notes: [67] } },
])
assert.deepEqual(
  resolveMusic(both.music).arrangement.events.map((e) => e.notes[0].midi),
  [60, 67, 60, 67, 60],
)
assert.deepEqual(
  resolveMusic(source.music).arrangement.events.map((e) => e.notes[0].midi),
  [60, 64, 60, 64, 60],
)
const track = performanceTrack(changed, a)
assert.equal(track.time({ beat: 3 }), 1250)
assert.equal(track.time({ event: 'shape/1/root' }), 1250)
assert.equal(track.phrases[0].to, 2500)
assert.throws(() =>
  performanceTrack(
    { ...changed, directions: [{ at: { event: 'missing' } }] },
    a,
  ),
)
assert.throws(() =>
  editPerformance(source, [{ event: 'root', patch: { id: 'new' } }]),
)
assert.throws(() =>
  editPerformance(source, [
    {
      section: 'shape',
      event: 'root',
      occurrence: 3,
      patch: { velocity: 0.8 },
    },
  ]),
)
for (const kind of ['acoustic', 'electric']) {
  const r = resolveMusic({ ...source.music, instrument: kind })
  assert.ok(r.ok)
  assert.deepEqual(
    checkPerformance(
      r.arrangement,
      { ...initial(), instrument: kind, hands: 'both' },
      specs,
    ),
    [],
  )
  for (const width of [390, 1440]) {
    const at = (ms) => track.sample(ms, { width, height: 800 }, kind)
    const frame = at(1420)
    at(3000)
    assert.deepEqual(at(1420), frame)
    assert.ok(frame.camera.target.every(Number.isFinite))
  }
}
const varying = structuredClone(source)
varying.music.sections[1].music.bpm = 60
const v = performanceTrack(varying, resolveMusic(varying.music).arrangement)
assert.equal(v.phrases[1].to, 4500)
const impossible = resolveMusic({
  kind: 'events',
  events: [
    {
      id: 'clash',
      notes: [
        { string: 1, fret: 2 },
        { string: 1, fret: 4 },
      ],
    },
  ],
})
assert.equal(impossible.ok, false)
assert.equal(impossible.issues[0].eventId, 'clash')
// A dynamics edit can change contact in its vicinity. A grip edit can change
// the complete palm path. Both must match an uncached planning pass.
const { score } = await import('../src/score.ts')
const { cachedPluckContacts } = await import('../src/hands.ts')
const base = { ...initial(), hands: 'both' }
const events = Array.from({ length: 20 }, (_, i) => ({
  id: 'n' + i,
  notes: [{ string: 2, fret: 1 }],
  duration: 1,
  velocity: 0.4,
}))
let probes = 0
function counted(...args) {
  probes++
  return cachedPluckContacts(...args)
}
function plan() {
  const input = resolveMusic({
    kind: 'events',
    events,
    style: 'fingerstyle',
    bpm: 96,
  })
  assert.ok(input.ok)
  probes = 0
  const cues = input.arrangement.cues
  const accelerated = score(base, cues, specs, counted, true)
  assert.deepEqual(
    accelerated.voices,
    score(base, cues, specs, cachedPluckContacts).voices,
  )
  return probes
}
const baseline = plan()
assert.ok(baseline >= 20)
events[10].velocity = 0.8
const nearby = plan()
assert.ok(nearby > 0 && nearby < baseline)
events[10].notes[0].fret = 2
assert.equal(plan(), baseline)
// Turn supplied TAB or a generated passage into editable notation on a copy.
const tab = {
  music: {
    kind: 'textTab',
    bpm: 80,
    text: 'e|--0-|\nB|1---|\nG|----|\nD|----|\nA|----|\nE|----|',
  },
}
const altered = editPerformance(tab, [
  { expand: true },
  { event: 'event-2', patch: { notes: ['F4'] } },
])
assert.equal(tab.music.kind, 'textTab')
assert.equal(resolveMusic(tab.music).arrangement.events[1].notes[0].midi, 64)
assert.equal(
  resolveMusic(altered.music).arrangement.events[1].notes[0].midi,
  65,
)
const generated = {
  music: {
    kind: 'song',
    sections: [
      {
        name: 'Scale',
        id: 'run',
        repeat: 2,
        music: { kind: 'scale', root: 'C', family: 'major' },
      },
    ],
  },
}
const expanded = editPerformance(generated, [{ section: 'run', expand: true }])
assert.deepEqual(
  resolveMusic(expanded.music).arrangement.cues,
  resolveMusic(generated.music).arrangement.cues,
)
let calls = 0
const instrument = {
  viewport: () => ({ width: 1200, height: 700 }),
  snapshot: initial,
  audioState: () => 'locked',
  checkView() {},
  async prepare(music) {
    calls++
    const result = resolveMusic(music)
    if (!result.ok) return result
    let clock
    return {
      ok: true,
      player: {
        arrangement: result.arrangement,
        duration: result.arrangement.duration,
        restore(c) {
          clock = c
        },
        snapshot: () => clock,
        seek(t) {
          clock.time = t
        },
        destroy() {},
        pause() {},
      },
    }
  },
}
// A slow draw makes a paused seek expensive. Exercise both a one-shot
// take and a loop beyond the short-loop buffer limit at practice speed.
for (const loop of [false, [0, 40000], [500, 20000]]) {
  const calls = []
  let clock
  const session = createPerformanceSession({
    ...instrument,
    audioState: () => 'running',
    async prepare(input) {
      const { arrangement } = resolveMusic(input)
      return {
        ok: true,
        player: {
          arrangement,
          duration: arrangement.duration,
          snapshot: () => clock,
          restore(c) {
            calls.push('restore')
            clock = c
          },
          handoffTime: () => 15120,
          resumeLoop: (a, b, at, rate) => calls.push([[a, b], at, rate]),
          resumeTake: (at, rate) => calls.push([false, at, rate]),
          pause: () => calls.push('pause'),
          play: () => calls.push('play'),
          destroy() {},
        },
      }
    },
  })
  const tab = {
    kind: 'tab', timebase: 'ms', instrument: 'electric', style: 'pick',
    events: [
      { at: 0, duration: 15100, notes: [{ string: 3, fret: 0 }] },
      { at: 15100, duration: 24900, notes: [{ string: 4, fret: 0 }] },
    ],
  }
  assert.ok((await session.apply(tab, 'open')).ok)
  clock = { loop, playing: true, time: 15000, caption: '', speed: 0.8 }
  calls.length = 0
  // The audio clock has crossed the onset at 15100. The current picture
  // still shows the earlier note. Changing hands must not wait for a paint.
  const paint = setTimeout(() => { clock.time = 15200 }, 0)
  try {
    assert.ok((await session.apply({ ...tab, style: 'hybrid' })).ok)
    assert.equal(clock.time, 15000)
  } finally {
    clearTimeout(paint)
  }
  const buffered = loop && loop[1] === 20000
  assert.deepEqual(calls, [[loop, buffered ? 15000 : 15120, 0.8]])
  if (!buffered) {
    calls.length = 0
    clock.time = 15200
    assert.ok((await session.apply({ ...tab, instrument: 'acoustic' })).ok)
    assert.deepEqual(calls, ['pause', 'restore', 'play'])
  }
  session.destroy()
}
console.log('PASS picking handoff keeps the audio clock, practice speed and loop')
const session = createPerformanceSession(instrument)
assert.ok((await session.validate(source)).ok)
assert.ok((await session.apply(source)).ok)
assert.equal(calls, 1)
assert.ok(
  (await session.apply([{ directions: [{ at: 0, view: 'thumb' }] }])).ok,
)
assert.equal(calls, 1)
assert.equal(
  (await session.apply([{ directions: [{ at: 0, view: 'invalid' }] }])).ok,
  false,
)
assert.equal(session.inspect().source.directions[0].view, 'thumb')
assert.ok((await session.undo()).ok)
assert.equal(session.inspect().source.directions[0].view, 'front')
assert.equal(calls, 1)
// Unscripted scores get loop ranges from the music, including repeats.
assert.ok((await session.apply({ music: source.music }, 'open')).ok)
assert.deepEqual(
  session.track.phrases.map((p) => [p.id, p.from, p.to]),
  [
    ['shape', 0, 2500],
    ['together', 2500, 3750],
  ],
)
assert.deepEqual(session.inspect().clock.loop, [0, 3750])
session.direct({ view: 'pick', camera: { zoom: 0.55 } })
session.direct({ labels: 'interval' })
assert.deepEqual(session.controls, {
  view: 'pick',
  camera: { zoom: 0.55 },
  labels: 'interval',
})
const original = session.exportPiece('original', 'Two shapes')
assert.ok((await session.apply({ music: changed.music })).ok)
assert.equal(session.controls.labels, 'interval')
assert.equal(session.controls.view, 'pick')
const variation = session.exportPiece('variation', 'Variation')
const set = createMusicSet('Music', [original, variation])
assert.deepEqual(JSON.parse(JSON.stringify(set.items[0])), {
  play: 'music',
  title: 'Two shapes',
  id: 'original',
  music: source.music,
})
assert.deepEqual(set.items[1].music, changed.music)
assert.throws(() => createMusicSet('Music', [original, original]))
set.items[1].music.bpm = 60
assert.equal(session.inspect().source.music.bpm, 96)
session.direct({ view: 'fret' })
assert.deepEqual(session.controls, { view: 'fret', labels: 'interval' })
session.releaseCamera()
assert.deepEqual(session.controls, { labels: 'interval' })
assert.ok((await session.apply(original, 'open')).ok)
assert.deepEqual(session.controls, {})
assert.equal(session.exportPiece().id, original.id)
assert.equal(session.exportPiece().title, original.title)
const sheet = { kind: 'sheet', bpm: 120, text: '[C:2] [G:2]\n[Am]' }
const scoreFile = createMusicPiece(sheet)
assert.equal(scoreFile.title, 'Chord sheet')
assert.deepEqual(scoreFile.music, sheet)
assert.notEqual(createMusicPiece(sheet).id, scoreFile.id)
assert.ok((await session.validate(sheet)).ok)
assert.ok((await session.apply(sheet, 'open')).ok)
assert.equal(session.inspect().duration, 4000)
assert.deepEqual(session.exportPiece().music, sheet)
assert.deepEqual(
  session.player.arrangement.events.map((e) => [
    e.input.chord,
    e.at,
    e.duration,
  ]),
  [
    ['C', 0, 1000],
    ['G', 1000, 1000],
    ['Am', 2000, 2000],
  ],
)
assert.deepEqual(
  createMusicSet('My set', [sheet, source.music]).items.map(
    (p) => p.music.kind,
  ),
  ['sheet', 'song'],
)
assert.equal(resolveMusic({ ...sheet, text: '[C:2]' }).ok, false)
assert.equal(
  resolveMusic({ ...sheet, text: 'No chord symbols here' }).ok,
  false,
)
const compound = { ...sheet, text: '[Am]', meter: [6, 8], timebase: 'ms' }
assert.equal(resolveMusic(compound).arrangement.duration, 3000)
const expandedSheet = editPerformance({ music: sheet }, [{ expand: true }])
assert.deepEqual(
  resolveMusic(expandedSheet.music).arrangement.cues,
  session.player.arrangement.cues,
)
const pending = session.apply(original)
session.cancelPending()
assert.equal((await pending).ok,false)
assert.deepEqual(session.exportPiece().music,sheet)
session.destroy()
console.log(
  'PASS directed performances, repeats, contacts, camera seeks, tempo, validation, cache and undo',
)
