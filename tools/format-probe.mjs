// Isolated dependency evaluation on a synthetic exercise. No user files.
// The readers and their assets stay out of the SDK, studio and starter.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

if (!process.argv[2])
  throw Error('Supply the isolated package directory. See STUDIO-TESTING.md.')
const load = createRequire(resolve(process.argv[2], 'package.json'))
const { importer, exporter, model, Settings } = load('@coderline/alphatab')
const midi = load('@tonejs/midi')
const input = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Guitar</part-name><score-instrument id="p1"><instrument-name>Acoustic Guitar</instrument-name></score-instrument><midi-instrument id="p1"><midi-channel>1</midi-channel><midi-program>25</midi-program></midi-instrument></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>${['E2', 'A2', 'D3', 'G3', 'B3', 'E4'].map(([pitch, oct], i) => '<staff-tuning line="' + (i + 1) + '"><tuning-step>' + pitch + '</tuning-step><tuning-octave>' + oct + '</tuning-octave></staff-tuning>').join('')}</staff-details></attributes>
<direction><sound tempo="80"/></direction>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>2</string><fret>5</fret><fingering>2</fingering></technical></notations></note>
<note><rest/><duration>8</duration><type>half</type></note></measure>
<measure number="2"><direction><sound tempo="120"/></direction>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>12</duration><type>half</type><dot/><notations><technical><string>1</string><fret>0</fret></technical></notations></note></measure>
</part></score-partwise>`
const cfg = new Settings()
cfg.importer.maxDecodingBufferSize = 8000000
const read = (data) => importer.ScoreLoader.loadScoreFromBytes(data, cfg)
const xml = read(new TextEncoder().encode(input))
const bytes = new exporter.Gp7Exporter().export(xml, cfg)
// One pitch in two different positions. Fretting finger 2 is explicit.
// The package orders its strings from the bass, unlike MusicXML and Fretroom.
for (const [format, score] of [
  ['MusicXML', xml],
  ['GP7', read(bytes)],
]) {
  const staff = score.tracks[0].staves[0]
  assert.deepEqual(staff.tuning, [64, 59, 55, 50, 45, 40])
  assert.deepEqual(
    score.masterBars.map((b) => [
      b.timeSignatureNumerator,
      b.timeSignatureDenominator,
      b.tempoAutomations[0].value,
    ]),
    [
      [3, 4, 80],
      [3, 4, 120],
    ],
  )
  const beats = staff.bars.flatMap((b) => b.voices[0].beats)
  assert.deepEqual(
    beats.map((b) => [b.absolutePlaybackStart, b.playbackDuration]),
    [
      [0, 960],
      [960, 1920],
      [2880, 2880],
    ],
  )
  assert.deepEqual(
    beats.flatMap((b) =>
      b.notes.map((n) => [7 - n.string, n.fret, n.realValue]),
    ),
    [
      [2, 5, 64],
      [1, 0, 64],
    ],
  )
  assert.equal(beats[0].notes[0].leftHandFinger, model.Fingers.MiddleFinger)
  console.log('PASS', format, 'position, fingering, meter, tempo and rest')
}
const m = new midi.Midi()
m.header.tempos = [
  { ticks: 0, bpm: 80 },
  { ticks: 1440, bpm: 120 },
]
m.header.timeSignatures = [{ ticks: 0, timeSignature: [3, 4], measures: 0 }]
m.header.update()
const t = m.addTrack()
t.addNote({ midi: 64, ticks: 0, durationTicks: 480, velocity: 1 })
t.addNote({ midi: 64, ticks: 1440, durationTicks: 1440, velocity: 1 })
const back = new midi.Midi(m.toArray())
assert.deepEqual(
  back.tracks[0].notes.map((n) => [n.midi, n.time, n.duration]),
  [
    [64, 0, 0.75],
    [64, 2.25, 1.5],
  ],
)
assert.deepEqual(back.header.timeSignatures[0].timeSignature, [3, 4])
console.log('PASS MIDI timing through a tempo change')

// A part labelled Guitar, even with a six-string TAB clef, can be given
// keyboard numbering if optional MIDI program information is absent.
const bare = input.replace(/<score-instrument.*?<\/midi-instrument>/, '')
const first = read(new TextEncoder().encode(bare)).tracks[0].staves[0].bars[0]
  .voices[0].beats[0].notes[0]
if (first.leftHandFinger !== model.Fingers.MiddleFinger) {
  console.error(
    'BLOCKED MusicXML guitar without MIDI program. Fretting finger 2 became',
    model.Fingers[first.leftHandFinger],
  )
  process.exitCode = 1
}
