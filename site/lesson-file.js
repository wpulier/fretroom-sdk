// A piece of a lesson, the way a person or an agent writes it down, and the way the page
// holds it. Nothing that this page does not know gets lost between the two.
// `format.json` says the same for the check in `start.py`.
import { needs, songOf, techniques, tempoOf, viewOf, ways } from './pieces.js'
import { chordsIn } from './harmony.js'

// What a piece is called in a file, and what its fields are called there.
const plain = {
  music: [
    'music',
    { music: 'music', phrases: 'phrases', directions: 'directions' },
  ],
  tab: [
    'tab',
    {
      tab: 'tab',
      each: 'each',
      rhythm: 'rhythm',
      meter: 'meter',
      ring: 'ring',
    },
  ],
  chords: ['chords', { chords: 'chords', strum: 'strum', meter: 'meter' }],
  'board.chord': [
    'chord',
    { chord: 'root', quality: 'quality', place: 'place' },
  ],
  scale: ['scale', { root: 'root', type: 'type' }],
  arpeggio: ['arpeggio', { root: 'root', type: 'type' }],
  strum: ['strum', { strings: 'strings', frets: 'frets' }],
  pattern: [
    'pattern',
    { pattern: 'pattern', strings: 'strings', frets: 'frets', thumb: 'thumb' },
  ],
  'board.free': ['notes', {}],
  cues: ['cues', {}],
}
// The page writes roots with flats.
const flats = { 'C#': 'Db', 'D#': 'Eb', 'F#': 'Gb', 'G#': 'Ab', 'A#': 'Bb' }

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const filled = (x) => isObject(x) && Object.keys(x).length > 0
const lines = (x) => (Array.isArray(x) ? x.join('\n') : String(x))
const inRow = (x) =>
  Array.isArray(x) ? x.map((y) => y ?? 'x').join(' ') : String(x)

// What is on the sheet: the TAB, the chords or the notes, and whether the fingers stand
// under the TAB. Once several of them could be on at a time. Then the music goes first, and
// the piece says best whether that is the TAB or the chords.
function paperOf(show) {
  const tab = show.includes('tab'),
    chords = ['chords', 'sheet'].some((x) => show.includes(x))
  const view = tab
    ? !chords && 'tab'
    : chords
      ? 'chords'
      : show.includes('notes') && 'notes'
  return {
    ...(view && { view }),
    ...(show.includes('fingers') && { fingers: true }),
  }
}

/** The piece as it stands in a file. */
export function toFile(piece) {
  const { id, title, key, fields = {}, sheet, notes, value } = piece
  const named = { ...(id && { id }), ...(title && { title }) }
  // What this page does not know stays the way that somebody wrote it.
  if (piece.raw) return { ...piece.raw, ...named }
  // Whoever writes the code has made something else of it. A chord on the neck with other
  // notes is still that chord.
  const code = value && !key.startsWith('board.')
  const [play, map = {}] = plain[code ? 'cues' : key] ?? []
  const out = { ...named }
  if (play) out.play = play
  else if (key.startsWith('technique.'))
    Object.assign(out, { play: 'technique', technique: key.split('.')[1] })
  else Object.assign(out, { play: 'song', song: key })
  for (const [from, to] of Object.entries(map))
    if (fields[from] !== undefined) out[to] = fields[from]
  if (play === 'music' && piece.importInfo) out.importInfo = piece.importInfo
  // Somebody has taken it out, and the notes are all as long.
  if (!out.rhythm) delete out.rhythm
  if (out.tab !== undefined) out.tab = out.tab.split('\n')
  // The sheet says which chords they are.
  if (sheet && out.chords === chordsIn(sheet).join(' ')) delete out.chords
  if (sheet !== undefined) out.sheet = sheet.split('\n')
  if (piece.shapes) out.shapes = piece.shapes
  // A song that goes in its own tempo need not say so.
  const own = songOf(key) && tempoOf(key)
  if (!code && needs(key).includes('bpm') && fields.bpm && fields.bpm !== own)
    out.bpm = fields.bpm
  out.way = piece.style === 'fingerstyle' ? 'fingers' : piece.style
  out.guitar = piece.kind
  if (value) {
    const { frets, labels, ...more } = value
    if (play === 'notes' && frets && labels === 'note' && !filled(more))
      out.frets = frets
    else out.cues = value
  }
  if (!value && piece.fingers?.length) out.fingers = piece.fingers
  if (piece.guides) out.guides = piece.guides
  if (piece.view) out.view = piece.view
  if (filled(piece.layers)) out.layers = piece.layers
  if (piece.words) out.labels = piece.words
  if (filled(piece.paper))
    out.show = [viewOf(piece), ...(piece.paper.fingers ? ['fingers'] : [])]
  if (notes) out.notes = notes.includes('\n') ? notes.split('\n') : notes
  return { ...out, ...without(piece.rest, out) }
}
const without = (rest = {}, out) =>
  Object.fromEntries(Object.entries(rest).filter(([name]) => !(name in out)))

const knows = ({ play, song, technique }) =>
  play === 'song'
    ? !!songOf(song)
    : play === 'technique'
      ? Object.hasOwn(techniques, technique)
      : Object.values(plain).some(([name]) => name === play)

/**
 * The piece as the page holds it. `rest` has the fields that it does not know, and `raw`
 * a whole piece that it does not know.
 */
export function fromFile(item) {
  const rest = { ...item }
  const take = (name, fits = () => true) => {
    const value = rest[name]
    if (value === undefined || !fits(value)) return
    delete rest[name]
    return value
  }
  const id = take('id'),
    title = take('title')
  if (!knows(item))
    return {
      ...{ id, title, raw: item, key: 'unknown', fields: {} },
      ...{ style: 'pick', kind: 'acoustic' },
    }
  const play = take('play')
  const [key, [, map]] = Object.entries(plain).find(
    ([, [name]]) => name === play,
  ) ?? [
    play === 'song' ? take('song') : 'technique.' + take('technique'),
    [play, {}],
  ]
  const song = songOf(key),
    text = (name) => {
      const value = take(name)
      return value === undefined ? undefined : lines(value)
    }
  const fields = {}
  for (const [to, from] of Object.entries(map)) {
    const value = take(from)
    if (value === undefined) continue
    fields[to] =
      from === 'tab'
        ? lines(value)
        : ['chords', 'strings', 'frets', 'rhythm', 'strum'].includes(from)
          ? inRow(value)
          : from === 'root'
            ? (flats[value] ?? value)
            : value
  }
  const sheet = text('sheet')
  if (key === 'chords' && sheet !== undefined && fields.chords === undefined)
    fields.chords = chordsIn(sheet).join(' ')
  if (needs(key).includes('bpm'))
    fields.bpm = +(take('bpm', (n) => n > 0) ?? tempoOf(key) ?? 96)
  const way = take('way', (x) => x === 'fingers' || Object.hasOwn(ways, x)),
    frets = play === 'notes' ? take('frets', Array.isArray) : undefined,
    show = take('show')
  const piece = {
    id,
    title: title === undefined ? undefined : String(title),
    key,
    fields,
    style: way === 'fingers' ? 'fingerstyle' : (way ?? song?.style ?? 'pick'),
    kind:
      take('guitar', (x) => x === 'acoustic' || x === 'electric') ??
      song?.guitar ??
      'acoustic',
    value:
      take('cues', (x) => !!x && typeof x === 'object') ??
      (frets && { labels: 'note', frets }),
    view: take('view'),
    guides: take('guides', isObject),
    layers: take('layers', isObject),
    words: take('labels'),
    sheet,
    notes: text('notes'),
    shapes: take('shapes', isObject),
    paper: paperOf([show].flat()),
  }
  if (key === 'music') {
    if (item.importInfo !== undefined) piece.importInfo = take('importInfo')
    piece.style = fields.music?.style ?? piece.style
    piece.kind = fields.music?.instrument ?? piece.kind
  }
  // Fingers beside cues are not the page's own.
  if (!piece.value) piece.fingers = take('fingers', Array.isArray)
  return filled(rest) ? { ...piece, rest } : piece
}

/* --------------------------------------------------------- which one is which */

const sorted = (x) =>
  isObject(x)
    ? Object.fromEntries(
        Object.keys(x)
          .sort()
          .map((name) => [name, sorted(x[name])]),
      )
    : Array.isArray(x)
      ? x.map(sorted)
      : x
// An item of a file is never changed, only replaced.
const contents = new WeakMap()
/** Everything about a piece but its id. The same for the same piece, however it is written. */
export function content(item) {
  if (!contents.has(item)) {
    const { id, importInfo, ...rest } = toFile(fromFile(item))
    contents.set(item, JSON.stringify(sorted(rest)))
  }
  return contents.get(item)
}

/**
 * The items of a lesson with an id for each. An agent need not write any. A piece without
 * one is the one with the same content in an earlier version, or else the one with the same
 * title, and otherwise it is new. `versions` are `{ items }`, the oldest first.
 */
export function named(items, versions = []) {
  const used = new Set(),
    known = versions.toReversed().flatMap((v) => v.items),
    out = items.map((item) => {
      const { id, ...rest } = item
      if (typeof id !== 'string' || !id || used.has(id)) return rest
      used.add(id)
      return item
    })
  const give = (same) =>
    out.forEach((item, i) => {
      if (item.id) return
      const old = known.find((x) => x.id && !used.has(x.id) && same(x, item))
      if (!old) return
      used.add(old.id)
      out[i] = { ...item, id: old.id }
    })
  give((x, item) => content(x) === content(item))
  give((x, item) => x.play === item.play && x.title === item.title)
  const taken = new Set([...used, ...known.map((x) => x.id)])
  let n = 0
  return out.map((item) => {
    if (item.id) return item
    do n++
    while (taken.has('item-' + n))
    return { ...item, id: 'item-' + n }
  })
}

// A grip can be tried on a free fretboard before a song is loaded. Use
// the same decision for the current player and every row in My Pieces.
export const needsSong = (piece) =>
  piece.key === 'board.free' && !piece.notes && !piece.sheet

// Empty fretboards have been saved both as six null frets and as a pose
// with display settings. Older files and versions may have no draft flag.
export const blankFrets = (frets) =>
  Array.isArray(frets) && frets.length === 6 && frets.every((f) => f === null)

export function emptyTab(piece) {
  if (piece?.play !== 'notes' || piece.music || piece.notes || piece.sheet || piece.tab)
    return false
  if (piece.frets !== undefined && !blankFrets(piece.frets)) return false
  if (piece.cues !== undefined) {
    const pose = piece.cues
    return blankFrets(pose?.frets) && !pose.actions && !pose.events
  }
  return true
}

// Untargeted agent saves require an explicit draft. Displaying a blank TAB
// alone does not give an agent permission to replace an older saved file.
export function emptyLesson(piece) {
  return piece?.draft === true && emptyTab(piece) &&
    (blankFrets(piece.frets) || blankFrets(piece.cues?.frets))
}

// Generated draft names give way to the incoming score title. Once filled,
// even a piece called Untitled is ordinary saved music.
export function placeholderTitle(piece) {
  return emptyTab(piece) && /^(?:Untitled(?: \d+)?|Lesson \d+)$/.test(piece.title)
}

// Older files may contain a sync placeholder as their title. Keep the
// original in storage and backups, including when the file is only viewed.
export const displayName = (name) =>
  String(name).replace(/\bsync[\s_-]+check\b/gi, 'Saved music')

// Give older automatically numbered versions the same display name as new ones.
// The saved title remains available to file and bookmark operations.
export const versionTitle = (title) =>
  typeof title === 'string'
    ? title.replace(/(^| · )Variation (\d+)$/, '$1Version $2')
    : title

// Variations share their original's file, with a separate ID and practice state.
// Always attach to the original, even when the source is itself a variation.
export function variation(items, source, piece, title) {
  const root =
    items.find((x) => x.id === source.variationOf && !x.variationOf) ?? source
  const names = new Set(items.map((x) => x.title))
  for (const x of items) if (x.variationOf) names.add(versionTitle(x.title))
  if (!title || names.has(title) || names.has(versionTitle(title))) {
    const base = root.title ? root.title + ' · ' : ''
    let n = 1
    do title = base + 'Version ' + n++
    while (names.has(title))
  }
  return { ...piece, title, variationOf: root.id }
}
