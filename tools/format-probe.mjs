// Compare the shipped reader against independently specified values. The
// three legacy fixtures were written by PyGuitarPro 0.11 with two half notes,
// string 2 fret 5 and string 1 open, at 90 BPM on a standard six-string.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { zipSync, unzipSync, strToU8 } from 'fflate'
import { importer, exporter, Settings, model } from '@coderline/alphatab'
import { input, bare, mxl, mid, multiple, gp, smf } from './reader-samples.mjs'
import { readScore } from '../dist/score-reader.js'
import { resolveMusic } from '../dist/sdk/guitar.js'
import { checkBudget } from '../site/import-music.js'
import { audit } from './import-audit.mjs'
const load = (bytes, choice) =>
  readScore(bytes, choice, () => import('../dist/gp-reader.js'))
const read = (text) => load(strToU8(text))
const compiled = (doc) => {
  checkBudget(doc.data)
  const result = resolveMusic(doc.data.music)
  assert.ok(result.ok, JSON.stringify(result.issues))
  return result.arrangement
}
// Minimal GP6 sector fixture. Include the compressed literal-block encoding.
const gpif = unzipSync(gp)['Content/score.gpif']
const sectors = 2 + Math.ceil(gpif.length / 4096)
const raw = new Uint8Array(4 + sectors * 4096),
  view = new DataView(raw.buffer)
raw.set(strToU8('BCFS'))
view.setUint32(4100, 2, true)
raw.set(strToU8('score.gpif'), 4104)
view.setUint32(4240, gpif.length, true)
for (let i = 2; i < sectors; i++) view.setUint32(4248 + (i - 2) * 4, i, true)
raw.set(gpif, 8196)
function compress(bytes) {
  const out = [
    ...strToU8('BCFZ'),
    bytes.length & 255,
    (bytes.length >> 8) & 255,
    (bytes.length >> 16) & 255,
    0,
  ]
  let bit = 0,
    octet = 0
  const write = (value) => {
    octet = (octet << 1) | value
    if (++bit === 8) {
      out.push(octet)
      bit = octet = 0
    }
  }
  for (let p = 0; p < bytes.length; p += 3) {
    const n = Math.min(3, bytes.length - p)
    write(0)
    write(n & 1)
    write(n >> 1)
    for (let i = 0; i < n; i++)
      for (let k = 7; k >= 0; k--) write((bytes[p + i] >> k) & 1)
  }
  while (bit) write(0)
  return Uint8Array.from(out)
}
for (const source of [
  strToU8(input),
  strToU8(bare),
  mxl,
  gp,
  raw,
  compress(raw),
  mid,
]) {
  const doc = await load(source)
  const a = compiled(doc)
  assert.equal(a.duration, 3750)
  assert.deepEqual(
    a.events.map((e) => [e.at, e.notes[0].midi, e.notes[0].duration]),
    [
      [0, 64, 750],
      [2250, 64, 1500],
    ],
  )
  assert.deepEqual(
    a.timeline.bars.map((b) => [b.at, b.count]),
    [
      [0, 3],
      [2250, 3],
    ],
  )
  if (source !== mid) {
    assert.deepEqual(
      a.events.map((e) => [e.notes[0].string, e.notes[0].fret]),
      [
        [2, 5],
        [1, 0],
      ],
    )
    assert.equal(a.events[0].notes[0].finger, 2)
  } else assert.deepEqual(doc.info.estimated, ['positions'])
}
for (const ext of ['gp3', 'gp4', 'gp5']) {
  const a = compiled(await load(readFileSync('tools/fixtures/test.' + ext)))
  assert.equal(a.source.bpm, 90)
  assert.deepEqual(
    a.events.map((e) => [e.notes[0].string, e.notes[0].fret]),
    [
      [2, 5],
      [1, 0],
    ],
  )
  assert.ok(Math.abs(a.duration - 8000 / 3) < 0.0001)
}
const options = await load(multiple)
assert.deepEqual(
  options.choices.map((c) => c.id),
  [1, 0],
)
assert.equal(compiled(await load(multiple, 1)).events.length, 2)
// A guitar part may duplicate only some of the conductor's tempo marks.
// Both parts still play against the same clock, including mid-measure offsets.
const duet = (second) =>
  strToU8(
    bare
      .replace(
        '</part-list>',
        '<score-part id="P2"><part-name>Second Guitar</part-name></score-part></part-list>',
      )
      .replace('</score-partwise>', second.replace('id="P1"', 'id="P2"')),
  )
const staff = bare.slice(bare.indexOf('<part id='))
const openingOnly = staff.replace(
  '<direction><sound tempo="120"/></direction>',
  '',
)
assert.equal(compiled(await load(duet(openingOnly), 1)).duration, 3750)
await assert.rejects(
  load(duet(staff.replace('tempo="80"', 'tempo="90"')), 1),
  /conflicting tempo/i,
)
const offset = openingOnly.replace(
  '<sound tempo="80"/>',
  '<sound tempo="80"/></direction><direction><offset>4</offset><sound tempo="60"/>',
)
for (const choice of [0, 1])
  assert.equal(compiled(await load(duet(offset), choice)).duration, 4250)
// Exercise the independent scorer with exact expectations, a deliberately
// wrong finger and a damaged file. Never include public controls in a holdout.
for (const [format, bytes] of [
  ['MusicXML', mxl],
  ['Guitar Pro', gp],
]) {
  const control = {
    format,
    sourceBase64: Buffer.from(bytes).toString('base64'),
    estimated: [],
    interpretations: [
      [
        {
          at: 0,
          duration: 750,
          notes: [{ string: 2, fret: 5, midi: 64, finger: 2 }],
        },
        { at: 2250, duration: 1500, notes: [{ string: 1, fret: 0, midi: 64 }] },
      ],
    ],
  }
  const wrong = structuredClone(control)
  wrong.interpretations[0][0].notes[0].finger = 1
  const result = await audit([
    control,
    wrong,
    { ...control, sourceBase64: 'AAAA' },
  ])
  assert.equal(result.parsed, 2)
  assert.equal(result.matched, 1)
  assert.equal(result.technique, 1)
  assert.equal(result.explicitMaxErrorMs, 0)
}
const marked = importer.ScoreLoader.loadScoreFromBytes(gp, new Settings())
const beats = marked.tracks[0].staves[0].bars[0].voices[0].beats
beats[0].pickStroke = model.PickStroke.Up
for (const doc of [
  await read(bare.replace('<technical>', '<technical><up-bow/>')),
  await load(new exporter.Gp7Exporter().export(marked)),
]) {
  const [action] = compiled(doc).cues[0].actions
  assert.equal(action.player, 'pick')
  assert.equal(action.direction, 'up')
  assert.deepEqual(action.strings, [2])
}
const ringing = importer.ScoreLoader.loadScoreFromBytes(gp, new Settings())
const start = ringing.tracks[0].staves[0].bars[0].voices[0].beats
start[0].notes[0].isLetRing = true
const bass = new model.Note()
bass.string = 1
bass.fret = 0
start[1].addNote(bass)
const sustained = await load(new exporter.Gp7Exporter().export(ringing))
assert.equal(compiled(sustained).events[0].notes[0].duration, 2250)
const pedal = compiled(
  await load(
    smf([0, 0xb0, 64, 127, 0, 144, 64, 100, 120, 64, 0, 120, 0xb0, 64, 0]),
  ),
)
assert.equal(pedal.events[0].notes[0].duration, 250)
const simultaneous = compiled(
  await load(smf([0, 144, 64, 100, 0, 59, 80, 120, 64, 0, 120, 59, 0])),
)
assert.deepEqual(
  simultaneous.events[0].notes.map((n) => n.duration),
  [125, 250],
)
const repeat = bare
  .replace(
    '<measure number="1">',
    '<measure number="1"><barline><repeat direction="forward"/></barline>',
  )
  .replace(
    '</measure>\n</part>',
    '<barline><repeat direction="backward"/></barline></measure>\n</part>',
  )
assert.equal(compiled(await read(repeat)).duration, 7500)
const tie = bare
  .replace(
    '<duration>4</duration>',
    '<duration>12</duration><tie type="start"/>',
  )
  .replace(/<note><rest.*?<\/note>/, '')
  .replace(
    '<string>1</string><fret>0</fret>',
    '<string>2</string><fret>5</fret>',
  )
  .replace(
    '<type>half</type><dot/>',
    '<tie type="stop"/><type>half</type><dot/>',
  )
const tied = compiled(await read(tie))
assert.equal(tied.events.length, 1)
assert.equal(tied.events[0].notes[0].duration, 3750)
assert.equal(tied.timeline.bars.length, 2)
await assert.rejects(read(tie.replace('<tie type="start"/>', '')), /tie/)
await assert.rejects(
  read(bare.replace('<technical>', '<technical><up-bow/><down-bow/>')),
  /Conflicting/,
)
await assert.rejects(load(mid.slice(0, -1)), /Truncated/)
await assert.rejects(load(smf([0, 144, 64, 100])), /release/)
await assert.rejects(
  load(smf([0, 224, 0, 66, 0, 144, 64, 100, 48, 64, 0])),
  /Pitch wheel/,
)
await assert.rejects(
  read('<!DOCTYPE score-partwise [<!ENTITY x "test">]><score-partwise/>'),
  /entities/,
)
await assert.rejects(
  read('<score-partwise><script/></score-partwise>'),
  /Embedded/,
)
await assert.rejects(load(zipSync({ '../score.gpif': gpif })), /Unsafe/)
await assert.rejects(
  load(zipSync({ 'Content/score.gpif': new Uint8Array(300000) })),
  /expansion/,
)
await assert.rejects(
  load(
    zipSync(
      Object.fromEntries(
        Array.from({ length: 129 }, (_, i) => ['file' + i, new Uint8Array(2)]),
      ),
    ),
  ),
  /directory/,
)
await assert.rejects(load(strToU8('BCFZxxxx')), /expansion/)
const corrupt = mxl.slice()
const index = Buffer.from(corrupt).indexOf(Buffer.from([80, 75, 1, 2]))
corrupt[index + 16] ^= 1
await assert.rejects(load(corrupt), /Damaged/)
console.log(
  'PASS GP3–5, GPX sector and compressed containers, GP7, XML, MXL, MIDI, fingering without program metadata, polyphony, tempo, repeats and malformed files',
)
