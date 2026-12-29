// What the sheet under the guitar knows about chords: how they are written over words, how
// they lie on the neck, and what somebody holds at a time.

const letters = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const names = 'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' ')
const strings = [40, 45, 50, 55, 59, 64] // From the low E string up.
const degrees = '1 ♭2 2 ♭3 3 4 ♭5 5 ♭6 6 ♭7 7'.split(' ')
// The same pitch can have different jobs. Keep the spelling when a chord
// supplies it, including on a string that rings across a change.
const extensions = {
  dim7: { 9: '♭♭7' },
  aug: { 8: '♯5' },
  '7#5': { 8: '♯5' },
  '7b9': { 1: '♭9' },
  '7#9': { 3: '♯9' },
  9: { 2: '9' },
  m9: { 2: '9' },
  maj9: { 2: '9' },
  add9: { 2: '9' },
}
export function degreeOf(distance, quality) {
  const step = ((distance % 12) + 12) % 12
  return extensions[quality]?.[step] ?? degrees[step]
}
export function chordQuality(quality) {
  return quality
    .replace(/^major$|^maj$|^M$/, '')
    .replace(/^minor|^min/, 'm')
    .replace(/^M7$/, 'maj7')
    .replace(/^sus$/, 'sus4')
}
function writtenSymbol(name) {
  return name
    .trim()
    .replace(
      /^([A-Ga-g][#b♯♭]?)([^/]*)(.*)$/,
      (_, root, kind, bass) =>
        root[0].toUpperCase() +
        root.slice(1) +
        chordQuality(kind) +
        bass.replace(/^\/[a-g]/, (s) => s.toUpperCase()),
    )
}
export const pretty = (name) =>
  name.replace(/([A-G])b/g, '$1♭').replace(/([A-G])#/g, '$1♯')
export const plain = (name) => name.replaceAll('♭', 'b').replaceAll('♯', '#')

/* --------------------------------------------------------- a sheet of chords */

const chord =
  /^[A-G][#b♯♭]?(?:maj|min|dim|aug|sus|add|m|M|°|ø|\+|\d|[#b♯♭]\d|\(|\))*(?:\/[A-G][#b♯♭]?)?$/
const isChord = (word) => chord.test(word.replace(length, ''))
// `G:2` lasts two beats.
const length = /:[\d.]+$/
// A line of nothing but chords, with or without bars between them.
const chordsOnly = (line) => {
  const words = line.replaceAll('|', ' ').trim().split(/\s+/)
  return (
    words[0] !== '' &&
    words.every((w) => isChord(w) || /^[-/.%]$/.test(w)) &&
    words.some(isChord)
  )
}
const parts = 'intro|verse|pre-?chorus|chorus|refrain|bridge|solo|outro'
function heading(line) {
  const [, name] =
    line.match(/^\s*\[([^\]]+)\]\s*$/) ??
    line.match(new RegExp(`^\\s*((?:${parts})\\b[^:]{0,12}):?\\s*$`, 'i')) ??
    []
  return name && !isChord(name) ? name : undefined
}
const placed = (line) =>
  [...line.matchAll(/[^\s|]+/g)]
    .filter(([word]) => isChord(word))
    .map(({ 0: name, index }) => ({ name, index }))
const named = (word) => {
  const [chord, beats] = word.split(':')
  return { chord, ...(beats && { beats }) }
}
// A line of words cut up at its chords: [{ chord, beats, text }].
function cut(words, marks) {
  const line = [],
    end = Math.max(words.length, (marks.at(-1)?.index ?? 0) + 1)
  const text = words.padEnd(end)
  if (marks[0]?.index > 0) line.push({ text: text.slice(0, marks[0].index) })
  marks.forEach(({ name, index }, i) =>
    line.push({
      ...named(name),
      text: text.slice(index, marks[i + 1]?.index),
    }),
  )
  return line.length ? line : [{ text }]
}
/**
 * Reads a chord sheet the two ways that people write one: `[G]Words with the [D]chords in
 * them`, or a line of chords over a line of words. `[Verse]` and `Verse:` are headings.
 * Gives back lines of `{ head }` or `{ parts, bare }`.
 */
export function readSheet(text = '') {
  const lines = text.replaceAll('\t', '    ').split(/\r?\n/),
    out = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd()
    if (!line.trim()) {
      if (out.length && !out.at(-1).gap) out.push({ gap: true })
      continue
    }
    const head = heading(line)
    if (head) out.push({ head })
    else if (line.includes('[')) {
      const marks = []
      let words = ''
      for (const [, name, rest] of line.matchAll(/(?:\[([^\]]*)\])?([^[]*)/g)) {
        if (name && isChord(name)) marks.push({ name, index: words.length })
        // Two chords without a word between them do not lie on top of each other.
        words += name && !rest ? ' '.repeat(name.length + 1) : rest
      }
      out.push({ parts: cut(words, marks), bare: !words.trim() })
    } else if (chordsOnly(line)) {
      const next = lines[i + 1]?.trimEnd() ?? ''
      const over = next.trim() && !/[[|]/.test(line + next)
      if (over && !heading(next) && !chordsOnly(next)) {
        out.push({ parts: cut(next, placed(line)) })
        i++
      } else
        out.push({
          parts: placed(line).map(({ name }) => ({ ...named(name), text: '' })),
          bare: true,
        })
    } else out.push({ parts: [{ text: line }] })
  }
  if (out.at(-1)?.gap) out.pop()
  return out
}
/** The chords of a sheet, one after another, each with its length if it says one. */
export const chordsIn = (text) =>
  readSheet(text)
    .flatMap((l) => l.parts ?? [])
    .flatMap(({ chord, beats }) =>
      chord ? [plain(chord) + (beats ? ':' + beats : '')] : [],
    )
/**
 * How long the chords of `G D:2 Em:2` last, in quarter notes: `{ name, beats, at }`. One
 * without a length has a whole `bar`, and every bar has to be full.
 */
export function lengths(names, bar) {
  const out = []
  let at = 0
  const full = () => {
    const over = bar - (at % bar)
    if (over !== bar)
      throw Error(
        `Bar ${Math.floor(at / bar) + 1} does not add up. ${out.at(-1).word} leaves ${over} beat${over === 1 ? '' : 's'} over.`,
      )
  }
  for (const word of names
    .trim()
    .split(/[\s|,]+/)
    .filter(Boolean)) {
    const [name, ...rest] = word.split(':')
    const beats = rest.length ? Number(rest.join(':') || NaN) : bar
    if (!(beats > 0) || beats % 0.5)
      throw Error(`“${word}” is not a length. Write ${name}:2 for two beats.`)
    if (!rest.length) full()
    out.push({ word, name, beats, at })
    at += beats
  }
  if (out.length) full()
  return out.map(({ word, ...chord }) => chord)
}
// `A#`, `Bb` and `B♭` are the same, and so are `CM7` and `Cmaj7`.
function same(a, b) {
  const [one, other] = [a, b].map((name) =>
    plain(name)
      .split('/')
      .map((part) => {
        const [, letter, sign, kind] = /^([A-G])([#b]?)(.*)$/.exec(part)
        const note = letters[letter] + { '#': 1, b: 11, '': 0 }[sign]
        return (
          (note % 12) + kind.replace('min', 'm').replace(/^M(?=\d|$)/, 'maj')
        )
      })
      .join('/'),
  )
  return one === other
}
/** Whether every chord of a sheet is one that is played, in the same order. */
export function follows(sheet, list) {
  const chords = chordsIn(sheet).map((c) => c.split(':')[0])
  return (
    !!chords.length &&
    chords.length === list.length &&
    chords.every((c, i) => same(c, list[i].name))
  )
}

/* ---------------------------------------------------------- what is held */

// Chords by their steps over the root. Only what is exactly one of them gets a name.
const kinds = Object.entries({
  '': [0, 4, 7],
  m: [0, 3, 7],
  7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  '7sus4': [0, 5, 7, 10],
  add9: [0, 2, 4, 7],
  6: [0, 4, 7, 9],
  9: [0, 2, 4, 7, 10],
}).map(([name, steps]) => [name, String(steps)])
/** What the notes of a shape are called, or nothing when that is not beyond doubt. */
export function nameOf(frets, tuning = strings, capo = 0, block = false) {
  const notes = frets.flatMap((f, i) =>
    f === null ? [] : [tuning[i] + (f || capo)],
  )
  if (notes.length < (block ? 3 : 4)) return
  const set = [...new Set(notes.map((n) => n % 12))],
    bass = Math.min(...notes) % 12
  const over = (root) =>
    kinds.find(
      ([, steps]) =>
        steps ===
        String(set.map((n) => (n - root + 12) % 12).sort((a, b) => a - b)),
    )
  const own = over(bass)
  if (own) return names[bass] + pretty(own[0])
  // Another note in the bass: only for the plain chords, which have one name.
  for (const root of set) {
    const kind = over(root)
    if (kind && ['', 'm', '7'].includes(kind[0]))
      return names[root] + kind[0] + '/' + names[bass]
  }
}

/**
 * The chords of a piece in the order in which they are held: `{ at, name, frets, fingers }`.
 * `shapes` are the grips of the left hand. A piece that names its chords has one for each
 * bar. In any other the same chord goes on until another one comes.
 */
export function harmony(cues, shapes, duration, events) {
  const written = events && new Map(events.map((e) => [e.at, e]))
  const out = []
  const planned = new Map(shapes?.map((s) => [s.index, s.fingers]))
  let tuning = strings,
    capo = 0
  for (const [index, { at, set, caption, actions }] of cues.entries()) {
    if (at >= duration && duration) break
    tuning = set?.tuning ?? tuning
    capo = set?.capo ?? capo
    const frets = set?.frets
    if (!frets) continue
    // A section called "A" is a caption too. Structured music has its own
    // chord field, independent of whatever caption the section displays.
    const event = written?.get(at)
    const symbol = written
      ? event?.input.chord && writtenSymbol(event.input.chord)
      : caption
    const stated = typeof symbol === 'string' && isChord(plain(symbol))
    // A written symbol may deliberately omit notes. A lone caption such
    // as "A" on a legacy scale is simply the name of that note.
    if (!(written && stated) && frets.filter((f) => f !== null).length < 3)
      continue
    const block =
      actions?.some((a) => a.type === 'strum' && a.strings?.length >= 3) ||
      actions?.filter((a) => a.string && a.type !== 'mute').length >= 3
    const name = stated
      ? pretty(symbol.replace(length, ''))
      : nameOf(frets, tuning, capo, block)
    const fingers = planned.get(index) ?? set.fingers
    if (!name) continue
    out.push({
      at,
      name,
      frets,
      fingers,
      stated,
      block,
      from: event?.inferFrom,
    })
  }
  // A melody makes other chords in passing. Nobody would write those down.
  const lasts = ({ at, stated, block }, i, list) =>
    stated ||
    block ||
    list[i + 1]?.from !== list[i].from ||
    (list[i + 1]?.at ?? Infinity) - at > 400
  const joined = (c, i, list) =>
    c.stated || list[i - 1]?.name !== c.name || list[i - 1]?.from !== c.from
  return out.filter(joined).filter(lasts).filter(joined)
}

/** The note before the quality is the root, even with a different bass. */
export function chordLabels(name, frets, tuning = strings, capo = 0) {
  const match = /^([A-Ga-g][#b]?)([^/]*)/.exec(plain(name.trim()))
  if (!match) return {}
  const root = match[1][0].toUpperCase() + match[1].slice(1)
  const quality = chordQuality(match[2])
  const home =
    letters[root[0]] + (root[1] === '#' ? 1 : root[1] === 'b' ? -1 : 0)
  const roles = {}
  frets.forEach((f, i) => {
    if (f === null) return
    const distance = tuning[i] + (f || capo) - home
    const degree = degreeOf(distance, quality)
    if (degree !== degreeOf(distance)) roles[6 - i] = degree
  })
  return Object.keys(roles).length ? { root, roles } : { root }
}

/** Give plain, unkeyed cues the changes written over their TAB. A root
 * supplied by the author stays in force across subsequent fret changes. */
export function withHarmony(cues, duration) {
  const changes = harmony(cues, undefined, duration)
  let next = 0,
    name,
    tuning = strings,
    capo = 0,
    authored = false
  return cues.map((cue) => {
    const { at, set } = cue
    if (set?.root !== undefined) authored = true
    if (authored || !set) return cue
    tuning = set.tuning ?? tuning
    capo = set.capo ?? capo
    if (changes[next]?.at === at) name = changes[next++].name
    if (!name || !set.frets) return cue
    return {
      ...cue,
      set: { ...chordLabels(name, set.frets, tuning, capo), ...set },
    }
  })
}
/** Each different chord once. */
export const different = (list) =>
  list.filter(
    ({ name }, i) => list.findIndex((other) => other.name === name) === i,
  )

/* ------------------------------------------- shapes that the page adds itself */

// Common chords that the examples have no shape for, from the low E string.
export const known = {
  Asus2: 'x02200',
  Asus4: 'x02230',
  Dsus2: 'xx0230',
  Dsus4: 'xx0233',
  Esus4: '022200',
  Cadd9: 'x32030',
  Gsus4: '3x0013',
  'G/B': 'x20003',
  'C/G': '332010',
  'D/F#': '2x0232',
  'Am/G': '3x2210',
  'C/E': '032010',
}
/** `x32010`, `x 3 2 0 1 0` or a list, as six frets. */
export function fretsOf(shape) {
  const list = Array.isArray(shape)
    ? shape
    : /[\s-]/.test(String(shape).trim())
      ? String(shape)
          .trim()
          .split(/[\s-]+/)
      : [...String(shape)]
  const frets = list.map((f) =>
    f === null || /^x$/i.test(String(f)) ? null : +f,
  )
  if (
    frets.length !== 6 ||
    frets.some((f) => f !== null && !(Number.isInteger(f) && f >= 0 && f <= 20))
  )
    throw Error(
      `Write a shape with six frets from the low E string, like x32010.`,
    )
  return frets
}
