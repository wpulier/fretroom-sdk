// What an address asks for. `?play=` names a song or an exercise, and `?program=` with its
// `clip` whatever else there is. Links to every page before this one work on.
import { layout } from './guide-layout.js'
import { arpeggios, scales } from './practice.js'
import { demos } from './demos-list.js'
import { layers } from './layers.js'
import {
  catalog,
  patterns,
  qualities,
  songOf,
  songs,
  techniques,
  ways,
} from './pieces.js'
import { roots } from './scores.js'

const kinds = { scale: scales, arpeggio: arpeggios }
const views = ['neck', 'front', 'own', 'fret', 'pick', 'thumb', 'side']
const marks = ['interval', 'note', 'finger', 'all']
// The picking patterns were once named after the way they are played.
const styles = {
  travis: ['Travis', 'fingerstyle'],
  fingerstyle: ['Ballad', 'fingerstyle'],
  hybrid: ['Country', 'hybrid'],
  flatpick: ['Roll', 'pick'],
}
const known = qualities.map(([id]) => id)
const names = [
  ...['play', 'program', 'style', 'guitar', 'instrument'],
  ...['view', 'layers', 'labels', 'octaves', 'through'],
]
const strumming = catalog
  .flatMap((c) => c.items)
  .find((x) => x.key === 'strum').fields

function patternIn(style) {
  if (style === 'strum')
    return { key: 'strum', fields: { ...strumming }, style: 'pick' }
  const [pattern, way] = styles[style] ?? styles.travis
  const [, strings, bpm, frets] = patterns[pattern]
  return {
    key: 'pattern',
    fields: { pattern, strings, bpm, frets },
    style: way,
  }
}
/** The piece itself, with the way it was played when the link was made. */
function pieceIn(query, style) {
  const program = query.get('program')
  if (program === 'motion') {
    const clip = query.get('clip')?.toLowerCase() ?? 'bend'
    if (clip === 'pattern') return patternIn(style)
    if (clip === 'fingerstyle')
      return { key: 'technique.Fingerstyle', style: 'fingerstyle' }
    const name = Object.keys(techniques).find((n) => n.toLowerCase() === clip)
    return { key: 'technique.' + (name ?? 'Bend'), style: 'pick' }
  }
  if (program !== null) {
    // Free play once opened on a chord. In a lesson it starts empty.
    if (program === 'free')
      return {
        key: 'board.free',
        style: 'pick',
        value: {
          root: 'C',
          labels: 'note',
          frets: [null, 3, 2, 0, 1, 0],
          camera: { range: [0, 5], orbit: null },
        },
      }
    const key = 'board.' + program
    if (Object.hasOwn(demos, key)) return { key, style: 'pick' }
    const [root, quality] = [query.get('root'), query.get('quality')]
    return {
      key: 'board.chord',
      fields: roots.includes(root)
        ? { chord: root, quality: known.includes(quality) ? quality : '' }
        : { chord: 'C', quality: 'maj7' },
      style: 'pick',
    }
  }
  const played = Object.hasOwn(ways, style) && { style }
  const play = query.get('play')
  if (play === null)
    return {
      key: songs.find((s) => s.style === (played?.style ?? 'fingerstyle')).id,
      ...played,
    }
  if (play === 'pattern') return patternIn(style)
  if (songOf(play)) return { key: play, ...played }
  if (play === 'chords') {
    const chords = query.get('chords')?.trim() || 'Dm7 G7 Cmaj7 Am7'
    return { key: play, fields: { chords }, ...played }
  }
  if (!Object.hasOwn(kinds, play)) return
  const [type, root] = [query.get('type'), query.get('root')]
  return {
    key: play,
    fields: {
      ...(Object.hasOwn(kinds[play], type) && { type }),
      ...(roots.includes(root) && { root }),
    },
    ...played,
  }
}

/** What a link asks for, or nothing where it asks for no piece that there is. */
export function readLink(query) {
  if (!names.some((name) => query.has(name))) return
  const piece = pieceIn(query, query.get('style')?.toLowerCase())
  if (!piece) return
  const way = query.get('way')
  if (Object.hasOwn(ways, way)) piece.style = way
  const kind =
    ['guitar', 'instrument']
      .map((name) => query.get(name))
      .find((x) => ['acoustic', 'electric'].includes(x)) ??
    songOf(piece.key)?.guitar ??
    (/^(board|technique)\./.test(piece.key) ? 'electric' : 'acoustic')
  piece.kind = kind
  const view = query.get('view'),
    words = query.get('labels'),
    on = query.get('layers')?.split(',')
  if (query.has('guides')) {
    try {
      const modes = layout(JSON.parse(query.get('guides')))
      if (Object.keys(modes).length) piece.guides = modes
    } catch { /* A future layout must not prevent the music opening. */ }
  }
  if (views.includes(view)) piece.view = view
  if (marks.includes(words)) piece.words = words
  if (query.get('octaves') === '1') piece.octaves = true
  if (query.get('through') === '1') piece.through = true
  if (on)
    piece.layers = Object.fromEntries(
      Object.keys(layers).map((name) => [
        name,
        on.includes(name) || (name === 'hands' && on.includes('player')),
      ]),
    )
  return piece
}

function placeOf({ key, fields = {}, style }) {
  const [group, name] = key.split('.')
  const asked = (own = 'pick') => style && style !== own && { way: style }
  if (key === 'strum')
    return {
      ...{ program: 'motion', clip: 'Pattern', style: 'strum' },
      ...asked('pick'),
    }
  if (key === 'pattern') {
    const [old, [, own]] = Object.entries(styles).find(
      ([, [pattern]]) => pattern === fields.pattern,
    )
    return {
      ...{ program: 'motion', clip: 'Pattern', style: old },
      ...asked(own),
    }
  }
  if (group === 'technique')
    return {
      ...{ program: 'motion', clip: name },
      ...asked(demos[key]?.style),
    }
  if (group === 'board')
    return {
      program: name,
      ...(name === 'chord' &&
        fields.chord && {
          root: fields.chord,
          quality: fields.quality ?? '',
        }),
      ...asked(),
    }
  const { type, root, chords } = fields
  return {
    play: key,
    ...(Object.hasOwn(kinds, key) && {
      ...(type && { type }),
      ...(root && { root }),
    }),
    ...(key === 'chords' && chords && { chords }),
    ...(style && { style }),
  }
}
/** The same the other way round: what stands in an address, by name. */
export function writeLink(
  piece,
  { layers: on, words, octaves, through, view, guides } = {},
) {
  return {
    ...placeOf(piece),
    ...(guides && { guides: JSON.stringify(layout(guides)) }),
    ...(piece.kind && { guitar: piece.kind }),
    ...(view && { view }),
    ...(on && {
      layers: Object.keys(layers)
        .filter((name) => on[name])
        .join(),
    }),
    ...(words && { labels: words }),
    ...(octaves && { octaves: '1' }),
    ...(through && { through: '1' }),
  }
}
