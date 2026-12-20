import { strict as assert } from 'node:assert'
import * as api from '../sdk/guitar.js'
import { readFileSync } from 'node:fs'
for (const method of [
  'createGuitar',
  'createBoards',
  'boardFrame',
  'createMidiInput',
  'compileSheet',
  'createLesson',
  'cueState',
  'checkLesson',
  'tuningOffset',
])
  assert.equal(typeof api[method], 'function', method)
for (const name of ['Studio', 'Sound', 'Hands', 'renderer'])
  assert.equal(api[name], undefined)
const spec = JSON.parse(readFileSync('sdk/models/acoustic.json', 'utf8'))
const cell = api
  .compileSheet(JSON.parse(readFileSync('sdk/chords.json', 'utf8')))
  .cell(0, { root: 'C' })
const view = api.boardFrame(
  {
    spec,
    view: 0,
    notes: cell.notes,
    range: cell.range,
    horizontal: true,
    relative: true,
  },
  600,
  300,
)
assert.ok(
  view.project(spec.frames['6:8'].label, 600, 300).every(Number.isFinite),
)
const log = []
const state = { tuning: api.tuning, capo: 0, frets: Array(6).fill(null) }
const guitar = {
  snapshot: () => structuredClone(state),
  fret: (s, f) => (state.frets[6 - s] = f),
  mute: (s) => log.push(['mute', s]),
  pluck: (s, o) => log.push([s, o.velocity]),
}
const m = api.createMidiInput(guitar, { channelStrings: { 1: 2, 3: 6 } })
assert.ok(m.send(new Uint8Array([144, 66, 95])))
assert.equal(state.frets[4], 7)
assert.deepEqual(log[0], [2, 95 / 127])
assert.equal(m.send([144, 30, 100]), false)
assert.ok(m.send([144, 67, 65]))
assert.equal(m.send([128, 66, 0]), false)
assert.equal(state.frets[4], 8)
assert.ok(m.send([144, 67, 0]))
assert.ok(m.send([145, 69, 127]))
assert.ok(m.send([146, 40, 127]))
assert.equal(state.frets[0], 0)
m.send([178, 123, 0])
assert.equal(state.frets[0], null)
assert.equal(state.frets.filter((f) => f !== null).length, 1)
m.reset()
state.capo = 3
assert.equal(m.send([146, 42, 100]), false)
assert.ok(m.send([146, 43, 100]))
assert.equal(state.frets[0], 0)
m.reset()
assert.deepEqual(state.frets, Array(6).fill(null))
state.instrument = 'electric'
assert.ok(m.send([144, 81, 110]))
assert.equal(state.frets[4], 22)
m.reset()
for (const msg of [
  [144, 64],
  [144, 256, 9],
  [224, 32, 90],
  [144, 64, -1],
])
  assert.equal(m.send(msg), false)
console.log(
  'Public SDK exports, board projection, MIDI velocity, capo, channel allocation and release passed',
)
