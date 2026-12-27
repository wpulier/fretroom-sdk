// The addresses of the Playground. Every link to 3.11.0 opens the same piece, and what
// the page writes into its address, it reads back. Looks at the built site in dist/.
import assert from 'node:assert/strict'
import { readLink, writeLink } from '../dist/links.js'
import { build, defaults } from '../dist/pieces.js'

const read = (link) => readLink(new URLSearchParams(link))
const opens = {
  'play=whiskey&style=pick': 'whiskey',
  'play=scale': 'scale',
  'play=chords&view=front&labels=all': 'chords',
  'play=pattern': 'pattern',
  'program=chord&guitar=electric': 'board.chord',
  'program=chord&instrument=electric': 'board.chord',
  'program=nothing': 'board.chord',
  'program=motion': 'technique.Bend',
  'program=motion&clip=slide': 'technique.Slide',
  'program=motion&clip=Fingerstyle': 'technique.Fingerstyle',
  'program=motion&clip=Pattern&style=travis': 'pattern',
  'program=motion&clip=Pattern&style=strum': 'strum',
  'program=scale&through=1': 'board.scale',
  'program=free': 'board.free',
  'program=midi': 'board.midi',
  'program=parts': 'board.parts',
  'program=bend': 'board.bend',
  'program=barre': 'board.barre',
  'program=studio': 'board.studio',
  'program=lesson': 'board.lesson',
  'style=hybrid': 'rising-sun',
  // Without a style that was the first song for the fingers.
  'guitar=electric': 'porch-light',
}
for (const [link, key] of Object.entries(opens))
  assert.equal(read(link)?.key, key, link)
assert.equal(read('play=nothing'), undefined)
assert.equal(read(''), undefined)

// Everything that 3.11.0 read from an address.
assert.equal(read('program=chord&guitar=electric').kind, 'electric')
assert.equal(read('program=chord&instrument=acoustic').kind, 'acoustic')
assert.equal(read('program=motion&clip=Bend').kind, 'electric')
assert.equal(read('play=whiskey&guitar=banjo').kind, 'acoustic')
assert.equal(read('play=whiskey&style=hybrid').style, 'hybrid')
assert.equal(read('play=whiskey&view=fret').view, 'fret')
assert.equal(read('play=whiskey&view=moon').view, undefined)
assert.equal(read('play=whiskey&labels=finger').words, 'finger')
assert.equal(read('play=whiskey&labels=loud').words, undefined)
assert.equal(read('play=whiskey&through=1').through, true)
assert.deepEqual(read('play=whiskey&layers=strings,player').layers, {
  strings: true,
  frets: false,
  labels: false,
  guitar: false,
  hands: true,
  player: true,
})
// What they opened on, where the examples start with something else by now.
const { chord, quality } = read('program=chord&guitar=electric').fields
assert.equal(chord + quality, 'Cmaj7')
assert.equal(read('play=chords&style=pick').fields.chords, 'Dm7 G7 Cmaj7 Am7')
assert.equal(read('program=motion&clip=Pattern&style=travis').kind, 'acoustic')
assert.equal(writeLink(read('program=motion')).way, undefined)
// Each picking pattern came with the way it is played.
for (const [style, pattern, way] of [
  ['travis', 'Travis', 'fingerstyle'],
  ['fingerstyle', 'Ballad', 'fingerstyle'],
  ['hybrid', 'Country', 'hybrid'],
  ['flatpick', 'Roll', 'pick'],
]) {
  const piece = read('program=motion&clip=Pattern&style=' + style)
  assert.deepEqual([piece.fields.pattern, piece.style], [pattern, way], style)
}
assert.equal(read('program=motion&clip=Pattern&style=strum').style, 'pick')

// What the page writes, it reads back.
for (const link of [
  'play=whiskey&style=hybrid&guitar=electric&view=fret&layers=strings,frets&labels=note&through=1',
  'play=scale&type=major&root=D&style=pick&guitar=acoustic',
  'play=arpeggio&type=m7&root=Gb&style=fingerstyle&guitar=electric',
  'program=motion&clip=Pattern&style=hybrid&way=pick&guitar=acoustic',
  'program=motion&clip=Pattern&style=strum&guitar=acoustic',
  'program=motion&clip=Bend&way=fingerstyle&guitar=acoustic',
  'program=chord&guitar=electric&way=pick',
  'program=midi&guitar=electric',
  'program=chord&root=Ab&quality=m7&guitar=acoustic',
  'program=chord&root=G&quality=&guitar=acoustic',
  'play=chords&chords=C+Am+F+G&style=pick&guitar=acoustic',
]) {
  const { layers, words, through, view, ...piece } = read(link)
  const parts = writeLink(piece, { layers, words, through, view })
  assert.deepEqual(
    read(new URLSearchParams(parts).toString()),
    read(link),
    link,
  )
}

// Every one of them is a piece that the page can make.
for (const [link, key] of Object.entries(opens)) {
  if (key.startsWith('technique.')) continue // These need the web for their cues.
  const { fields, style = 'pick', kind = 'acoustic' } = read(link)
  const made = await build(key, {
    ...defaults,
    bpm: 96,
    ...fields,
    style,
    kind,
  })
  assert.ok(made.title && made.value, link)
}

// Travis picking can leave everything but the thumb out.
const travis = { ...defaults, ...read('program=motion&clip=Pattern').fields }
const players = async (set) => {
  const { value } = await build('pattern', {
    ...travis,
    kind: 'acoustic',
    ...set,
  })
  return new Set(value.flatMap((c) => c.actions ?? []).map((a) => a.player))
}
assert.ok((await players({ style: 'fingerstyle' })).size > 1)
assert.deepEqual(
  [...(await players({ style: 'fingerstyle', thumb: true }))],
  ['thumb'],
)
assert.ok(!(await players({ style: 'pick', thumb: true })).has('thumb'))
console.log('Old links open what they opened, and new ones come back the same.')
