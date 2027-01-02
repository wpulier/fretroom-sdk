import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { specs } from './hand-fixture.mjs'
const { initial } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
import { interpret, prepareGuide, explain } from '../site/guide-analysis.js'
import { preferences } from '../site/guide-layout.js'
globalThis.fetch = async (url) => new Response(await readFile(new URL(url)))
const { readLink, writeLink } = await import('../dist/links.js')
const { fromFile, toFile } = await import('../dist/lesson-file.js')
const { build, defaults } = await import('../dist/pieces.js')
const { readTab, writeTab, put } = await import('../dist/grid.js')
const { explore } = await import('../dist/explore.js')
const { resolveMusic } = await import('../dist/sdk/guitar.js')

const get = async (key, style, fields = {}) => {
  const input = { ...defaults, bpm: 92, style, kind: 'acoustic', ...fields }
  const piece = await build(key, input)
  const plan = score({ ...initial(), hands: 'both' }, piece.value, specs)
  const timeline = plan.timeline()
  return {
    timeline,
    piece,
    ...prepareGuide(timeline, { ...piece, key }, input),
  }
}
const travis = await get('pattern', 'fingerstyle')
const pick = await get('pattern', 'pick')
const fifth = travis.actions[4]
assert.equal(fifth.at, 1467)
assert.deepEqual(
  fifth.strikes.map((s) => [s.string, s.player]),
  [
    [6, 'thumb'],
    [2, 'middle'],
  ],
)
assert.deepEqual(
  pick.actions[4].strikes.map((s) => [s.string, s.type, s.direction]),
  [
    [6, 'strum', 'down'],
    [2, 'strum', 'down'],
  ],
)
assert.deepEqual(fifth.contacts, pick.actions[4].contacts)
assert.ok(pick.actions[4].strikes[1].at > 1467)
assert.equal(
  pick.timeline.at(1467).sounding.find((s) => s.string === 2)?.at,
  undefined,
)
assert.throws(() => {
  fifth.contacts[0].finger = 2
}, TypeError)
assert.throws(() => {
  fifth.strikes[0].path.push({})
}, TypeError)
const anchor = await get('technique.Anchor', 'fingerstyle')
const { timeline, actions, info } = anchor
const { current, next, change } = timeline.at(750)
assert.equal(current.contacts[5].finger, 1)
assert.equal(next.strikes[0].string, 2)
assert.equal(change.at, 1500)
assert.equal(change.contacts[5].held, true)
assert.equal(change.contacts[4].finger, 3)
assert.equal(change.contacts[3].display, 5)
assert.match(explain(current, change, info).join(' '), /1 of G.*5 of C/)
assert.equal(timeline.at(2900).change, undefined)
assert.equal(timeline.at(2900, [375, 3000]).change, actions[1])
assert.equal(timeline.at(1400, [375, 1500]).next, actions[1])
assert.equal(timeline.at(1400, [375, 1500]).change, undefined)
assert.equal(timeline.at(2900, [375, 1500]).next, undefined)
assert.equal(timeline.at(750).current, current)
// Keep the two fold-away TAB trials comparable as the examples evolve.
const trials = JSON.parse(await readFile('examples/practice-trials.json', 'utf8'))
const [first, second] = trials.items.map(fromFile)
assert.equal(first.key, 'technique.Anchor')
assert.equal(second.style, first.style)
const other = score({ ...initial(), hands: 'both' }, second.value, specs).timeline()
assert.equal(other.duration, timeline.duration)
const picking = (line) => line.actions.map((a) => [
  a.at, a.strikes.map((s) => [s.string, s.player]),
])
assert.deepEqual(picking(other), picking(timeline))
assert.equal(other.at(750).change.contacts[3].display, 7)
assert.equal(other.at(750).change.contacts[5].held, true)
const moved = explore(anchor.piece.value, timeline, 375, 2250, 2)
assert.deepEqual(moved[1].set.frets.slice(3), [6, 5, 5])
assert.deepEqual(moved.at(-2).set.frets.slice(3), [7, 7, 5])
assert.deepEqual(anchor.piece.value[0].set.frets.slice(3), [4, 3, 3])
assert.throws(() => explore(anchor.piece.value, timeline, 0, 1500, 22), /reach/)
const bass = { frets: [0, null, null, null, 3, 3], fingers: { 1: 1, 2: 1 } }
const take = score(
  initial(),
  [
    {
      at: 0,
      set: bass,
      actions: [
        { type: 'pluck', string: 6 },
        { type: 'pluck', string: 1 },
      ],
    },
    { at: 150, actions: [{ type: 'pluck', string: 2, duration: 50 }] },
    { at: 300, rest: true },
    { at: 500, actions: [{ type: 'mute', string: 6 }] },
    { at: 600 },
  ],
  specs,
).timeline()
assert.deepEqual(
  take.at(350).sounding.map((x) => x.string),
  [6, 1],
)
assert.equal(take.at(350).current.rest, true)
assert.deepEqual(
  take.at(510).sounding.map((x) => x.string),
  [1],
)
assert.deepEqual(
  take.at(180, [150, 190]).sounding.map((x) => [x.string, x.end]),
  [[2, 190]],
)
assert.equal(take.actions.length, 4)
assert.equal(interpret([62, 67]).name, undefined)
assert.deepEqual(
  interpret([62, 67])
    .alternatives.map((x) => x.name)
    .sort(),
  ['G', 'Gm'],
)
assert.equal(interpret([43, 62, 67], [59]).name, 'G')
assert.equal(interpret([43, 62, 67], [58]).name, 'Gm')
assert.match(interpret([43, 62, 67, 58], [], 'G').reason, /other tones/)
const scale = await get('scale', 'pick', { root: 'D', type: 'major' })
assert.equal(scale.info.get(scale.actions[0]).scale.name, 'D major')
const raw = {
  kind: 'tab',
  capo: 2,
  tuning: [38, 45, 50, 55, 59, 64],
  bpm: 80,
  events: [
    { id: 'a', notes: [{ string: 6, fret: 2, finger: 1, slideTo: 4 }] },
    { rest: true },
    { notes: [{ string: 2, fret: 0 }] },
    { notes: [{ string: 1, fret: 2, bend: 1 }] },
  ],
}
for (const [subdivision, at] of [
  ['eighth', 750],
  ['quarter', 1500],
]) {
  const result = resolveMusic({ ...raw, subdivision })
  assert.ok(result.ok, JSON.stringify(result.issues))
  const { cues, events } = result.arrangement
  const line = score(
    initial(),
    cues,
    specs,
    undefined,
    false,
    events,
  ).timeline()
  assert.equal(line.actions[0].sourceId, 'a')
  assert.equal(line.actions[0].contacts[0].display, 2)
  assert.equal(line.actions[0].contacts[0].fret, 4)
  assert.equal(line.actions[0].contacts[0].midi, 42)
  assert.equal(line.actions[0].strikes[0].path.at(-1).fret, 6)
  assert.equal(line.actions[1].rest, true)
  assert.equal(line.actions[2].at, at)
  assert.equal(line.actions[3].strikes[0].path.at(-1).bend, 1)
}
const tab = ['0-1-2-3', '-------', '-------', '-------', '-------', '-------']
  .map((s, i) => 'eBGDAE'[i] + '|' + s + '|')
  .join('\n')
const pasted = readTab({ tab })
assert.equal(writeTab(put(pasted, 240, 1, { fret: 5 })).rhythm, undefined)
assert.equal(writeTab(readTab({ tab, rhythm: 'e e q e' })).rhythm, 'e e q e')
const memory = new Map()
const prefs = preferences(memory)
prefs.open('one')
assert.equal(prefs.display().full, true)
prefs.remember({ label: 'notes' })
assert.deepEqual(prefs.display(), { label: 'notes', full: true })
prefs.remember({ full: false })
prefs.change('notes', 'pin')
prefs.saveDefault()
prefs.open('two', { notes: 'hide' })
assert.equal(prefs.display().full, true)
prefs.change('notes', 'auto')
prefs.open('one')
assert.equal(prefs.display().full, false)
prefs.change('scale', 'pin')
prefs.saveDefault()
assert.equal(prefs.open('two', { notes: 'hide' }).notes, 'auto')
assert.equal(prefs.get().scale, 'pin')
prefs.reset()
assert.equal(prefs.get().notes, 'pin')
assert.equal(prefs.open('one').notes, 'pin')
const broken = preferences({
  get() {
    throw Error()
  },
  set() {
    throw Error()
  },
})
broken.open('test')
broken.change('chord', 'hide')
assert.equal(broken.open('test').chord, 'hide')
const item = {
  play: 'technique',
  technique: 'Anchor',
  guides: { notes: 'pin', newer: 'future' },
  future: 3,
}
assert.deepEqual(toFile(fromFile(item)).guides, item.guides)
assert.equal(toFile(fromFile(item)).future, 3)
const link = writeLink(
  { key: 'technique.Anchor', style: 'pick' },
  { guides: item.guides },
)
assert.deepEqual(readLink(new URLSearchParams(link)).guides, { notes: 'pin' })
console.log(
  'PASS resolved movements, loops, releases, interpretation, positions, practice rhythm and preference inheritance',
)

const missed = score(
  initial(),
  [
    {
      at: 0,
      set: { frets: [0, null, null, null, null, null] },
      actions: [{ type: 'pluck', string: 6 }],
    },
    { at: 120, actions: [{ type: 'pluck', string: 6 }] },
    { at: 400 },
  ],
  specs,
  (_, hits) => hits.map((hit) => hit.at !== 120),
).timeline()
assert.equal(missed.actions[1].strikes[0].missed, true)
assert.equal(missed.at(150).sounding[0].at, 0)
const grip = [null, 3, 2, 4, null, 3]
const compare = score(
  initial(),
  [
    {
      at: 0,
      caption: 'Cmaj7',
      set: { frets: [null, 3, 2, 4, 1, null] },
      actions: [{ type: 'strum' }],
    },
    {
      at: 600,
      caption: 'C7',
      set: { frets: [null, 3, 2, 3, 1, null] },
      actions: [{ type: 'strum' }],
    },
    { at: 1200 },
  ],
  specs,
).timeline()
const analysis = prepareGuide(compare, { duration: 1200 }, {})
const words = explain(...compare.actions, analysis.info).join(' ')
assert.match(words, /String 3 .*4 → 3.*B .*B♭/)
assert.match(words, /major seventh.*minor seventh/)
const bare = (grip) =>
  score(
    initial(),
    [{ at: 0, set: { frets: grip, hands: 'off' } }, { at: 200 }],
    specs,
  ).timeline()
assert.ok(bare(grip).actions[0].contacts[1].finger)
const switches = score(
  initial(),
  [
    ...['down', 'up', 'pluck', 'down', 'up', 'pluck', 'pluck', 'pluck'].map(
      (v, i) => ({
        at: 300 * i,
        ...(!i && { set: { frets: [0, 2, 2, 1, 0, 0] } }),
        actions: [
          v === 'pluck'
            ? { type: v, string: 2, player: 'middle' }
            : { type: 'strum', direction: v },
        ],
      }),
    ),
    { at: 2400 },
  ],
  specs,
).timeline()
const mixed = prepareGuide(switches, { duration: 2400 }, {})
assert.deepEqual(
  mixed.actions.map((a) => mixed.info.get(a).auto),
  [...Array(5).fill('rhythm'), ...Array(3).fill('picking')],
)
const isolated = await get('pattern', 'fingerstyle', {
  strings: '6 3 - 2 6+1 3 4 2',
})
assert.equal(isolated.actions[2].rest, true)
assert.deepEqual(
  isolated.actions[4].strikes.map((s) => s.string),
  [6, 1],
)
const alternative = explore(anchor.piece.value, timeline, 0, 2250, 0)
assert.notDeepEqual(alternative[0].set.frets, anchor.piece.value[0].set.frets)
assert.deepEqual(
  score(initial(), alternative, specs)
    .timeline()
    .actions.map((a) => a.strikes[0].midi),
  timeline.actions.slice(0, 6).map((a) => a.strikes[0].midi),
)
console.log(
  'PASS missed attacks, chord explanation, hidden hands, stable technique, rests and alternative position',
)
