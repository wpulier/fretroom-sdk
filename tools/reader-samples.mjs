// A single pitch in two positions isolates the choice of string, finger and timing.
import { importer, exporter, Settings } from '@coderline/alphatab'
import { zipSync, strToU8 } from 'fflate'
export const input = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Guitar</part-name><score-instrument id="p1"><instrument-name>Acoustic Guitar</instrument-name></score-instrument><midi-instrument id="p1"><midi-channel>1</midi-channel><midi-program>25</midi-program></midi-instrument></score-part></part-list>
<part id="P1">
<measure number="1"><attributes><divisions>4</divisions><time><beats>3</beats><beat-type>4</beat-type></time><clef><sign>TAB</sign><line>5</line></clef><staff-details><staff-lines>6</staff-lines>${['E2', 'A2', 'D3', 'G3', 'B3', 'E4'].map(([pitch, oct], i) => '<staff-tuning line="' + (i + 1) + '"><tuning-step>' + pitch + '</tuning-step><tuning-octave>' + oct + '</tuning-octave></staff-tuning>').join('')}</staff-details></attributes>
<direction><sound tempo="80"/></direction>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type><notations><technical><string>2</string><fret>5</fret><fingering>2</fingering></technical></notations></note>
<note><rest/><duration>8</duration><type>half</type></note></measure>
<measure number="2"><direction><sound tempo="120"/></direction>
<note><pitch><step>E</step><octave>4</octave></pitch><duration>12</duration><type>half</type><dot/><notations><technical><string>1</string><fret>0</fret></technical></notations></note></measure>
</part></score-partwise>`

export const bare = input.replace(/<score-instrument.*?<\/midi-instrument>/, '')
export const gp = new exporter.Gp7Exporter().export(
  importer.ScoreLoader.loadScoreFromBytes(strToU8(input), new Settings()),
)
export const mxl = zipSync({
  'META-INF/container.xml': strToU8(
    '<container><rootfiles><rootfile full-path="music/main.musicxml"/></rootfiles></container>',
  ),
  'music/main.musicxml': strToU8(bare),
})

const u32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
const track = (events) => [
  ...strToU8('MTrk'),
  ...u32(events.length + 4),
  ...events,
  0,
  255,
  47,
  0,
]
const tempo = [
  0, 255, 81, 3, 11, 113, 176, 0, 255, 88, 4, 3, 2, 24, 8, 0x8b, 0x20, 255, 81,
  3, 7, 161, 32,
]
const guitar = [
  0, 0xc0, 24, 0, 144, 64, 90, 0x83, 0x60, 64, 0, 0x87, 0x40, 64, 80, 0x8b,
  0x20, 64, 0,
]
export const smf = (...tracks) =>
  Uint8Array.from([
    ...strToU8('MThd'),
    ...u32(6),
    0,
    tracks.length > 1 ? 1 : 0,
    0,
    tracks.length,
    1,
    224,
    ...tracks.flatMap(track),
  ])
export const mid = smf(tempo, guitar)
export const multiple = smf(
  tempo,
  [0, 0xc1, 0, 0, 145, 55, 100, 0x83, 0x60, 55, 0],
  guitar,
)
