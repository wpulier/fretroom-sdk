// How long the notes of a TAB last. TAB says what comes after what, and a rhythm gives one
// mark to each of its columns. Everything counts in quarter notes, as `bpm` does.
// `check` in start.py reads the same rules.

/** Quarter notes in a bar. */
export function quarters(meter = '4/4') {
  const [, over, under] = /^(\d{1,2})\/(1|2|4|8|16)$/.exec(meter) ?? []
  if (!+over)
    throw Error(`“${meter}” is not a meter. Write it like 4/4 or 6/8.`)
  return (over * 4) / under
}

// Counted in whole numbers, so that three triplets are exactly as long as two eighths.
const quarter = 480,
  lengths = { w: 4, h: 2, q: 1, e: 1 / 2, s: 1 / 4 }
/** `q e e rq`: a quarter, two eighths and a rest that is a quarter long. */
export const marks = (text) =>
  text
    .trim()
    .split(/[\s|]+/)
    .filter(Boolean)
    .map((mark) => {
      const [, rest, length, dot, three] =
        /^(r?)([whqes])(\.?)(t?)$/.exec(mark) ?? []
      if (!length)
        throw Error(
          `“${mark}” is not a length. Use w, h, q, e or s, with a dot or t after it and r before it.`,
        )
      const ticks =
        (lengths[length] * quarter * (dot ? 3 : 2) * (three ? 2 : 3)) / 6
      return { beats: ticks / quarter, rest: !!rest, mark }
    })

const evenly = { quarter: 1, eighth: 1 / 2, sixteenth: 1 / 4 }
/**
 * The columns of a TAB with `at` and `duration`, and how many `beats` there are. Without a
 * rhythm every column lasts one `each`. `written` are the marks, each with its `at`.
 */
export function timed(columns, { rhythm, each = 'eighth', meter } = {}) {
  const bar = quarters(meter) * quarter
  if (!rhythm?.trim()) {
    const length = evenly[each] ?? evenly.eighth
    return {
      events: columns.map((column, i) => ({
        ...column,
        ...{ at: i * length, duration: length },
      })),
      beats: columns.length * length,
    }
  }
  const all = marks(rhythm),
    count = all.filter((m) => !m.rest).length
  if (count !== columns.length)
    throw Error(
      `The rhythm has ${count} mark${count === 1 ? '' : 's'} for ${columns.length} column${columns.length === 1 ? '' : 's'} of TAB.`,
    )
  const events = [],
    written = []
  let now = 0
  for (const { beats, rest, mark } of all) {
    const ticks = beats * quarter,
      at = now / quarter
    if ((now % bar) + ticks > bar)
      throw Error(
        `Bar ${Math.floor(now / bar) + 1} does not add up. A note goes on over its end.`,
      )
    written.push({ at, mark, beats })
    if (!rest) events.push({ ...columns[events.length], at, duration: beats })
    now += ticks
  }
  return { events, beats: now / quarter, written }
}

/**
 * The same with a length for each note, so that it rings until its string is struck again
 * or its finger has to go. It has to go when the next note is out of reach, and at the
 * events in `cuts`, which no hand could play otherwise.
 */
export function ringing(events, end, cuts = new Set()) {
  const held = new Map(),
    out = events.map((e) => ({ ...e, notes: e.notes.map((n) => ({ ...n })) }))
  const stop = (string, at) => {
    const { note, since } = held.get(string)
    note.duration = at - since
    held.delete(string)
  }
  for (const [i, { at, notes }] of out.entries()) {
    const pressed = (n) => n.fret > 0
    for (const { string } of notes) if (held.has(string)) stop(string, at)
    const frets = [...held.values()]
      .map((h) => h.note)
      .concat(notes)
      .filter(pressed)
      .map((n) => n.fret)
    const far =
      notes.some(pressed) && Math.max(...frets) - Math.min(...frets) > 4
    for (const [string, { note }] of [...held])
      if ((far && pressed(note)) || cuts.has(i) || note.slideTo || note.bend)
        stop(string, at)
    for (const note of notes) held.set(note.string, { note, since: at })
  }
  for (const string of [...held.keys()]) stop(string, end)
  return out
}

/** The strokes of a strumming pattern: one eighth each, and a whole bar of them. */
export function strokesOf(text, meter = '4/4') {
  const strokes = text.trim().split(/[\s|]+/)
  const odd = strokes.find((s) => !/^[DUdu-]$/.test(s))
  if (odd)
    throw Error(
      `“${odd}” is not a stroke. Use D for down, U for up and - for a rest.`,
    )
  const eighths = (n) => `${n} eighth${n === 1 ? '' : 's'}`,
    all = quarters(meter) * 2
  if (strokes.length !== all)
    throw Error(
      `The strumming pattern has ${eighths(strokes.length)}. A bar of ${meter} has ${all}.`,
    )
  if (strokes.every((s) => s === '-'))
    throw Error('Give the strumming pattern at least one stroke.')
  return strokes.map((s) => s.toUpperCase())
}

const string = /^\s*(?:[A-Ga-g][#b♯♭]?)?\s*\|(?:.*-|[\dxhpbr/\\~| ]+$)/i
/** Only the strings of a TAB. What stands between them makes room for an empty line. */
export const plainTab = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => (string.test(line) ? line : ''))
    .join('\n')

// `8b10r8` bends and lets the string down again, which the SDK does not read.
const down = /(\d+[bB]\d+)(r\d+)/g
/** The TAB without that, and where the notes stand that are let down. */
export function bentBack(text) {
  const notes = new Set()
  const lines = text.split('\n').map((line, i) =>
    line.replace(down, (all, bend, back, at) => {
      notes.add(i + 1 + ':' + (at + 1))
      return bend + '-'.repeat(back.length)
    }),
  )
  return { text: lines.join('\n'), notes }
}
