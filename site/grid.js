// TAB as somebody writes it on the strings: where a number stands is when it is played, and
// it lasts until the next one. The marks of a rhythm follow from that, so that the bars add
// up whatever somebody writes. Time is counted in ticks, 480 to a quarter note.
import { marks, plainTab, quarters } from './rhythm.js'

export const quarter = 480
const ticks = (mark) => Math.round(marks(mark)[0].beats * quarter)
const sizes = 'w. w h. h q. ht q e. qt e s. et s st'
  .split(' ')
  .map((mark) => [mark, ticks(mark)])
/** The fewest marks that last this long together, or nothing when there are none. */
const known = new Map([[0, []]])
function fill(length) {
  if (known.has(length)) return known.get(length)
  let best
  for (const [mark, size] of sizes) {
    const rest = size <= length && fill(length - size)
    if (rest && (!best || rest.length + 1 < best.length)) best = [mark, ...rest]
  }
  known.set(length, best)
  return best
}

/**
 * A TAB is `{ meter, bar, bars, notes }`. Each of `notes` has `at` and what is `on` its
 * strings, as `{ fret, link, move, to, back, shake }`: `x` is a string that is muted, `link`
 * is hammered on or pulled off, `move` is a `slide` or a `bend` to the fret `to`, which may
 * go `back`. `stop` is there where the note ends before the next one.
 */
export function readTab({ tab = '', rhythm = '', each = 'eighth', meter }) {
  const bar = quarters(meter) * quarter,
    columns = columnsOf(plainTab(tab))
  let written = []
  try {
    written = marks(rhythm)
  } catch {}
  const usual = { quarter: 480, sixteenth: 120 }[each] ?? 240,
    notes = []
  let now = 0
  const column = (long, stop) => {
    const on = columns[notes.length]
    if (on) notes.push({ at: now, on, ...(stop && { stop: now + long }) })
    now += long
  }
  written.forEach(({ beats, rest }, i) => {
    const long = Math.round(beats * quarter)
    if (rest) now += long
    else column(long, written[i + 1]?.rest)
  })
  while (notes.length < columns.length) column(usual)
  // Of marks that do not add up, some would leave a gap that no mark is as long as.
  let last = 0
  for (const note of notes) {
    const from = Math.max(last, Math.floor(note.at / bar) * bar)
    const end = (Math.floor(note.at / bar) + 1) * bar
    if (note.at < last || !fill(note.at - from) || !fill(end - note.at)) {
      note.at = Math.ceil(Math.max(note.at, last) / 120) * 120
      delete note.stop
    }
    last = note.at + 80
  }
  const practice = !written.length && columns.length ? usual : undefined
  const end = written.length && now >= last ? now : undefined
  return sized({ meter, bar, notes, practice, end, least: Math.ceil(now / bar) })
}
// As many bars as there is music in. Silence at the end counts when it was written there.
function sized({ least = 0, ...tab }) {
  const last = tab.notes.at(-1),
    used = last ? Math.floor(last.at / tab.bar) + 1 : 0
  return { ...tab, bars: Math.max(used, least), ...(least > used && { least }) }
}

const token = /([hp])?(\d+|x)(?:([b/\\])(\d+)(?:r(\d+))?)?(~+)?/gi
/** What is played at the same time, in the order of the text. */
function columnsOf(text) {
  const lines = text.split('\n').filter((l) => l.trim()),
    all = []
  for (let block = 0; block < lines.length; block += 6) {
    const found = new Map()
    lines.slice(block, block + 6).forEach((line, i) => {
      const body = line.slice(line.indexOf('|') + 1)
      let end = -1
      for (const m of body.matchAll(token)) {
        const [, link, fret, move, to, back, shake] = m,
          at = m.index + (link ? 1 : 0)
        if (!found.has(at)) found.set(at, {})
        found.get(at)[i + 1] = {
          fret: /x/i.test(fret) ? 'x' : +fret,
          ...(link && m.index === end && { link: true }),
          ...(move && { move: /b/i.test(move) ? 'bend' : 'slide', to: +to }),
          ...(back && { back: +back }),
          ...(shake && { shake: true }),
        }
        end = m.index + m[0].length
      }
    })
    all.push(...[...found].sort((a, b) => a[0] - b[0]).map(([, on]) => on))
  }
  return all
}

const landing = (n) => (n.move === 'slide' ? n.to : n.fret)
/** `h` or `p` for a note that the one before it on the string leads to, or nothing. */
export function linked(before, note) {
  if (!note?.link || !before || before.back !== undefined) return ''
  if (note.fret === 'x' || before.fret === 'x') return ''
  const from = landing(before)
  return note.fret > from ? 'h' : note.fret < from ? 'p' : ''
}
export const spell = ({ fret, move, to, back, shake }) =>
  fret +
  (!move ? '' : move === 'bend' ? 'b' : to > fret ? '/' : '\\') +
  (move ? to : '') +
  (back === undefined ? '' : 'r' + back) +
  (shake ? '~' : '')

/** The same as text, with a mark for each column. */
export function writeTab({ bar, bars, notes, practice, end }) {
  if (!notes.length) return { tab: rows(Array(6).fill('-'.repeat(40))) }
  const tab = textOf(notes, bar, bars)
  if (practice && notes.every((n, i) => n.at === i * practice)) return { tab }
  const last = notes.at(-1).at
  const until = practice ? last + practice : end > last ? end : bars * bar
  return { tab, rhythm: rhythmOf(notes, bar, bars, until) }
}
const rows = (lines) => lines.map((l, i) => `${'eBGDAE'[i]}|${l}|`).join('\n')
function rhythmOf(notes, bar, bars, until) {
  const all = Array.from({ length: bars }, () => [])
  const say = (at, mark) => all[Math.floor(at / bar)].push(mark)
  const rest = (from, to) => {
    while (from < to) {
      const end = Math.min(to, (Math.floor(from / bar) + 1) * bar)
      for (const mark of fill(end - from)) say(from, 'r' + mark)
      from = end
    }
  }
  rest(0, notes[0].at)
  notes.forEach(({ at, stop = Infinity }, i) => {
    const next = notes[i + 1]?.at ?? until,
      end = Math.min(next, (Math.floor(at / bar) + 1) * bar),
      longest = Math.min(end, stop) - at
    const [mark, long] = sizes.find(
      ([, size]) => size <= longest && fill(end - at - size),
    )
    say(at, mark)
    rest(at + long, next)
  })
  return all.filter(m => m.length).map((marks) => marks.join(' ')).join(' | ')
}
function textOf(notes, bar, bars) {
  const blocks = []
  let lines = Array(6).fill('')
  const add = (part) => (lines = lines.map((l, i) => l + part(i + 1)))
  const next = (n) => notes.findIndex(({ at }) => at >= n * bar)
  for (let n = 0; n < bars; n++) {
    const from = next(n),
      to = next(n + 1),
      here = from < 0 ? [] : notes.slice(from, to < 0 ? undefined : to)
    // A note that is hammered on stands right behind the one before, also in the next bar.
    const tied = here[0] && links(notes[from - 1], here[0]).some(Boolean)
    if (n && !tied) {
      if (n % 4 === 0 || lines[0].length > 60) {
        blocks.push(rows(lines))
        lines = Array(6).fill('')
      } else add(() => '|')
    }
    if (!tied) add(() => '-')
    if (!here.length) add(() => '--')
    here.forEach(({ on }, i) => {
      const after = links(here[i], notes[from + i + 1]),
        words = [1, 2, 3, 4, 5, 6].map((s) => (on[s] ? spell(on[s]) : '')),
        wide = Math.max(...words.map((w) => w.length))
      add((s) =>
        after[s]
          ? words[s - 1].padStart(wide, '0') + after[s]
          : words[s - 1].padEnd(wide, '-') + '-',
      )
    })
  }
  return [...blocks, rows(lines)].join('\n\n')
}
const links = (before, note) =>
  [0, 1, 2, 3, 4, 5, 6].map((s) => linked(before?.on[s], note?.on[s]))

/** Another TAB with this on a string at a time, or with nothing there. */
export function put(tab, at, string, what) {
  const notes = tab.notes.filter((n) => n.at !== at),
    on = { ...tab.notes.find((n) => n.at === at)?.on }
  const { stop } = tab.notes.find((n) => n.at === at) ?? {}
  if (what) on[string] = what
  else delete on[string]
  if (Object.keys(on).length)
    notes.push({ at, on, ...(stop !== undefined && { stop }) })
  notes.sort((a, b) => a.at - b.at)
  return sized({ ...tab, notes })
}
export const noteAt = (tab, at) => tab.notes.find((n) => n.at === at)
/** What stands on the string right before it, which can lead to it. */
export const noteBefore = (tab, at) => tab.notes.findLast((n) => n.at < at)

/** Where a number can stand in a bar: every `step`, and where there is one already. */
export function slots({ bar, notes }, n, step) {
  const start = n * bar,
    end = start + bar,
    taken = notes.map((x) => x.at).filter((at) => at >= start && at < end),
    all = new Set(taken)
  for (let at = start; at < end; at += step) {
    const before = taken.findLast((x) => x < at) ?? start,
      after = taken.find((x) => x > at) ?? end
    if (fill(at - before) && fill(after - at)) all.add(at)
  }
  return [...all].sort((a, b) => a - b)
}
/** How many notes there are to a beat: 2, or 3 or 4 where a TAB needs them. */
export function perBeat({ notes }) {
  const off = notes.map((n) => n.at % quarter).filter((at) => at % 240)
  if (!off.length) return 2
  const threes = off.filter((at) => at % 160 === 0).length
  return threes > off.length / 2 ? 3 : 4
}
/** What somebody says who counts aloud. */
export function countAt(at, meter = '4/4') {
  const eighths = +meter.split('/')[1] === 8,
    beat = eighths ? quarter / 2 : quarter,
    off = at % beat
  if (!off) return String(at / beat + 1)
  if (off === beat / 2) return '&'
  return eighths ? '·' : ({ 120: 'e', 360: 'a' }[off] ?? '·')
}
