import { newTimeline, passageClock, type Timeline, type TimingChange } from './beat-map.ts'
import {
  interpretation,
  performanceEvents,
  ornaments,
  performanceProfile,
  phraseTiming,
} from './interpret.ts'
import { checkSetup, pitchClass, tonicName, type Shape } from './chart.ts'
import { tuning as standard, spell, type Kind } from './music.ts'
import {
  candidates,
  fingering,
  models,
  planFingerings,
  UnplayableGrip,
  type FingeringStep,
} from './fingering.ts'
import {
  chordLabels,
  chordQuality,
  chordsIn,
  degreeOf,
  harmony,
  lengths,
} from '../site/harmony.js'
import { lastBarre } from './over-body.ts'
import { finish } from './turns.ts'
import { planPicking } from './touch.ts'
import type { Action, Cue, Finger, GuitarState, Patch } from './program.ts'

export type LessonNote = {
  /** Explicit harmonic degree, checked against the sounding pitch. */
  role?: string
  pitch?: string | number
  string?: number
  /** Count from the capo. Zero is open. */
  fret?: number
  finger?: Finger
  player?: Action['player']
  technique?: 'pluck' | 'hammer' | 'pull' | 'dead' | 'harmonic' | 'palmMute'
  bend?: number
  slideTo?: number
  vibrato?: boolean
  duration?: number
  velocity?: number
  location?: { line: number; column: number; length: number }
}
export type LessonEvent = {
  /** TAB importer estimate. Changing either value locks the written time. */
  estimate?: { at: number; duration: number }
  id?: string
  root?: string
  at?: number
  duration?: number
  notes?: (LessonNote | string | number)[]
  rest?: boolean
  mute?: boolean
  chord?: string
  frets?: Shape
  stroke?: 'down' | 'up'
  spreadMs?: number
  velocity?: number
}
export type Timing = {
  changes?: TimingChange[]
  /** Written length excludes any remaining sustain. */
  lengthBeats?: number
  pickup?: number
  swing?: number
  bpm?: number
  /** Denominator of one beat. Defaults to the meter denominator or 4. */
  beatUnit?: 1 | 2 | 4 | 8 | 16
  subdivision?: 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth' | number
  timebase?: 'beats' | 'ms'
  /** Explicit onsets in the selected timebase. */
  onsets?: number[]
}
type Options = Timing & {
  instrument?: Kind
  tuning?: readonly number[]
  capo?: number
  position?: number
  style?: 'pick' | 'fingerstyle' | 'hybrid'
  correct?: boolean
  root?: string
  meter?: [number, number]
}
export type Passage = Options &
  (
    | { kind: 'note'; note: LessonNote | string | number }
    | { kind: 'notes'; notes: (LessonNote | string | number)[] }
    | { kind: 'events' | 'tab'; events: LessonEvent[] }
    | { kind: 'chord'; chord: string; frets?: Shape; stroke?: 'down' | 'up' }
    | {
        kind: 'progression'
        chords: string[]
        beatsPerChord?: number
        pattern?: 'down-on-beats' | 'alternate' | 'once'
      }
    | {
        kind: 'scale'
        root: string
        family?: string
        intervals?: number[]
        octaves?: number
        direction?: 'up' | 'down' | 'both'
        pins?: Record<number, LessonNote>
      }
    | { kind: 'textTab'; text: string }
    /** A chord sheet. Each symbol lasts a bar unless a length is written. */
    | { kind: 'sheet'; text: string }
  )
export type MusicInput =
  | Passage
  | (Options & {
      kind: 'song'
      sections: {
        id?: string
        name: string
        music: Passage
        repeat?: number
        /** One-based repetition, then source event ID. */
        variations?: Record<number, Record<string, LessonEvent>>
      }[]
    })
export type MusicIssue = {
  code: string
  message: string
  eventId?: string
  noteIndex?: number
  location?: LessonNote['location']
  original?: unknown
  suggestion?: LessonNote
  applied: boolean
}
export type ResolvedNote = LessonNote & {
  string: number
  fret: number
  midi: number
  role: string
}
export type Intent = {
  phrase: number
  repetition: number
  tension: number
  role: 'bass' | 'melody' | 'accompaniment'
  velocity: number
  ring?: number
  vibratoDepth?: number
  vibratoRate?: number
}

// Cues contain the shared physical keyframes. Intents attach to the same
// string and event as their contact, even inside a spread stroke.
export type PerformancePlan = {
  version: 1
  writtenAt: number
  performedAt: number
  timing: 'fixed' | 'estimated'
  strings: Record<number, Intent>
}
export type ResolvedEvent = {
  id: string
  sourceId: string
  at: number
  duration: number
  beatMs: number
  /** One-based onset in accumulated song beats. */
  beat: number
  declaredRoot?: string
  generated: boolean
  estimated?: boolean
  writtenAt?: number
  performedAt?: number
  performance?: PerformancePlan
  input: LessonEvent
  notes: ResolvedNote[]
  instrument: Kind
  tuning: readonly number[]
  capo: number
  root: string
  /** Earliest applicable change for an unkeyed attack, in milliseconds. */
  inferFrom?: number
  section?: string
  sectionId?: string
  occurrence?: number
  position?: number
  style?: Options['style']
  correct?: boolean
}
export type Arrangement = {
  version: 1
  source: MusicInput
  timeline: Timeline
  events: ResolvedEvent[]
  cues: Cue[]
  duration: number
  map: ResolvedNote[]
  issues: MusicIssue[]
}
export type MusicResult =
  | { ok: true; arrangement: Arrangement; issues: MusicIssue[] }
  | { ok: false; issues: MusicIssue[] }
const modes: Record<string, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  'minor pentatonic': [0, 3, 5, 7, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  blues: [0, 3, 5, 6, 7, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  'melodic minor': [0, 2, 3, 5, 7, 9, 11],
  chromatic: Array.from({ length: 12 }, (_, i) => i),
}
const qualities: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  5: [0, 7],
  7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  6: [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  9: [0, 2, 4, 10],
  m9: [0, 2, 3, 10],
  maj9: [0, 2, 4, 11],
  add9: [0, 2, 4, 7],
  '7#5': [0, 4, 8, 10],
  '7b5': [0, 4, 6, 10],
  '7b9': [0, 1, 4, 10],
  '7#9': [0, 3, 4, 10],
}
/** Every chord that can be asked for by name, and the plain ones over another bass. */
export function chordNames() {
  const notes = 'C C# D D# E F F# G G# A A# B'.split(' ')
  return notes.flatMap((root, i) => [
    ...Object.keys(qualities).map((q) => root + q),
    ...['', 'm'].flatMap((q) =>
      [2, q ? 3 : 4, 5, 7, 10, 11].map(
        (up) => root + q + '/' + notes[(i + up) % 12],
      ),
    ),
  ])
}
const common: Record<string, string> = {
  C: 'x32010',
  D: 'xx0232',
  Dm: 'xx0231',
  E: '022100',
  Em: '022000',
  F: '133211',
  G: '320003',
  A: 'x02220',
  Am: 'x02210',
  Bm: 'x24432',
  B: 'x24442',
  Cmaj7: 'x32000',
  D7: 'xx0212',
  E7: '020100',
  A7: 'x02020',
  G7: '320001',
  Am7: 'x02010',
  Em7: '020000',
  'C/G': '332010',
  'D/F#': '200232',
}
class Problem extends Error {
  issue: MusicIssue
  constructor(code: string, message: string, fields: Partial<MusicIssue> = {}) {
    super(message)
    this.issue = { code, message, applied: false, ...fields }
  }
}
function requireMusic(
  valid: unknown,
  message: string,
  fields: Partial<MusicIssue> = {},
): asserts valid {
  if (!valid) throw new Problem('INVALID_INPUT', message, fields)
}
function midi(pitch: string | number) {
  if (
    typeof pitch === 'number' &&
    Number.isInteger(pitch) &&
    pitch >= 0 &&
    pitch <= 127
  )
    return pitch
  const match = /^([A-Ga-g])([#b♭♯]?)(-?\d)$/.exec(String(pitch))
  if (!match)
    throw new Problem(
      'PITCH',
      'Use a pitch with an octave such as E4 or a MIDI number.',
      { original: pitch },
    )
  const pc =
    pitchClass(match[1]) + (match[2] ? ('b♭'.includes(match[2]) ? -1 : 1) : 0)
  return 12 * (+match[3] + 1) + pc
}
const asNote = (n: LessonNote | string | number): LessonNote =>
  typeof n === 'object' ? { ...n } : { pitch: n }
const frac = (s: Timing['subdivision']) =>
  typeof s === 'number'
    ? s
    : { whole: 4, half: 2, quarter: 1, eighth: 0.5, sixteenth: 0.25 }[
        s ?? 'eighth'
      ]
const mod = (n: number) => ((n % 12) + 12) % 12
const indexOfNote = (s: number, fret: number, o: Options) =>
  (o.tuning ?? standard)[6 - s] + (o.capo ?? 0) + fret
function degree(n: LessonNote, pitch: number, e: ResolvedEvent) {
  const delta = mod(pitch - pitchClass(e.root))
  if (n.role !== undefined) {
    const m = /^([♭♯]{0,2})([1-9]|1[0-3])$/.exec(n.role)
    const alteration = m ? m[1].length * (m[1][0] === '♭' ? -1 : 1) : 0
    requireMusic(
      m && mod([0, 2, 4, 5, 7, 9, 11][(+m[2] - 1) % 7] + alteration) === delta,
      'The degree does not match the note and root.',
      { eventId: e.id },
    )
    return n.role
  }
  if (e.input.chord) {
    // Explicit voicings may have a custom name outside the symbol grammar.
    try {
      const { q } = parseChord(e.input.chord)
      return degreeOf(delta, q)
    } catch (err) {
      if (!e.input.frets) throw err
    }
  }
  return degreeOf(delta)
}

/** Text TAB uses columns for order and simultaneous notes, never for duration. */
export function parseTextTab(
  text: string,
  tuning: readonly number[] = standard,
): LessonEvent[] {
  const events: LessonEvent[] = []
  const lines = text
    .split(/\r?\n/)
    .map((raw, i) => ({ raw, line: i + 1 }))
    .filter((l) => l.raw.trim())
  if (!lines.length || lines.length % 6)
    throw new Problem(
      'TAB_LINES',
      'Paste complete groups of six strings, high to low.',
    )
  for (let block = 0; block < lines.length; block += 6) {
    const groups = new Map<number, LessonNote[]>()
    let width: number | undefined, bars: string | undefined
    for (let row = 0; row < 6; row++) {
      const { raw, line } = lines[block + row]
      const m = /^\s*([A-Ga-g][#b♯♭]?)?\s*\|([^\t]*?)\s*$/.exec(raw)
      const fail = (msg: string, col = 0, length = 1): never => {
        throw new Problem('TAB_SYNTAX', msg, {
          location: {
            line,
            column: Math.max(0, raw.indexOf('|') + 1) + col + 1,
            length,
          },
          original: raw,
        })
      }
      if (!m)
        return fail('Use a string label and | followed by frets and dashes.')
      const s = row + 1
      if (m[1] && pitchClass(m[1]) !== mod(tuning[6 - s]))
        fail('String ' + s + ' does not match this tuning.')
      const body = m[2]
      const dividers = [...body.matchAll(/\|/g)].map((b) => b.index).join(',')
      if (width !== undefined && (width !== body.length || bars !== dividers))
        fail('Align the six lines and bar lines.')
      width = body.length
      bars = dividers
      let last: LessonNote | undefined
      for (let i = 0; i < body.length; ) {
        const c = body[i]
        if (/[- |]/.test(c)) {
          last = undefined
          i++
          continue
        }
        const t = /^(?:[hHpP])?(?:\d+|[xX])/.exec(body.slice(i))?.[0]
        if (!t) fail('Unsupported symbol or missing target at ' + c, i)
        const token = t!,
          link = /^[hp]/i.test(token) ? token[0].toLowerCase() : ''
        if (link && !last)
          fail(
            'A hammer-on or pull-off needs a preceding fret.',
            i,
            token.length,
          )
        const at = i + link.length,
          rawFret = token.slice(link.length),
          dead = /^x$/i.test(rawFret)
        const note: LessonNote = {
          string: s,
          fret: dead ? 0 : Number(rawFret),
          location: {
            line,
            column: raw.indexOf('|') + 2 + at,
            length: rawFret.length,
          },
        }
        if (dead) note.technique = 'dead'
        else if (link) note.technique = link === 'h' ? 'hammer' : 'pull'
        i += token.length
        if (/[bB/\\]/.test(body[i] ?? '')) {
          const move = body[i++],
            target = /^\d+/.exec(body.slice(i))?.[0]
          if (!target)
            fail('Supply a destination fret for this technique.', i - 1)
          const dest = Number(target)
          if (move.toLowerCase() === 'b') note.bend = dest - note.fret!
          else {
            if (
              (move === '/' && dest <= note.fret!) ||
              (move === '\\' && dest >= note.fret!)
            )
              fail('Slide direction conflicts with its target.', i)
            note.slideTo = dest
          }
          i += target!.length
        }
        if (body[i] === '~') {
          note.vibrato = true
          while (body[i] === '~') i++
        }
        const group = groups.get(at) ?? []
        group.push(note)
        groups.set(at, group)
        last = note
      }
    }
    for (const [, notes] of [...groups].sort((a, b) => a[0] - b[0]))
      events.push({ notes })
  }
  requireMusic(events.length, 'No notes in TAB.')
  return events
}

// Generate compact shapes in a four-fret window. Require every named tone,
// the requested bass, and a grip accepted by the same solver as playback.
function parseChord(symbol: string) {
  const name = symbol.trim().replaceAll('♯', '#').replaceAll('♭', 'b')
  const match = /^([A-Ga-g][b#]?)([^/]*)(?:\/([A-Ga-g][b#]?))?$/.exec(name)
  if (!match)
    throw new Problem(
      'CHORD',
      'Unknown chord. Supply a chord symbol or an explicit six-string shape.',
      { original: symbol },
    )
  const root = pitchClass(match[1]),
    bass = pitchClass(match[3] ?? root)
  const q = chordQuality(match[2])
  if (!Object.hasOwn(qualities, q))
    throw new Problem(
      'CHORD',
      'Unknown quality in ' + symbol + '. Supply a six-string shape.',
      { original: symbol },
    )
  return { name, match, root, bass, q }
}
function chordShape(symbol: string, o: Options, limit: number) {
  const { name, match, root, bass, q } = parseChord(symbol)
  const tones = new Set(qualities[q].map((n) => mod(root + n)))
  const tuning = o.tuning ?? standard
  if (
    !o.position &&
    !o.capo &&
    tuning.every((n, i) => n === standard[i]) &&
    Object.hasOwn(common, name)
  ) {
    const shape = Array.from(common[name], (c) => (c === 'x' ? null : +c))
    try {
      planFingerings([{ frets: shape, instrument: o.instrument }])
      return { shape, root: match[1] }
    } catch {}
  }
  const best = new Map<string, { cost: number; shape: (number | null)[] }>()
  const shape: Array<number | null> = Array(6).fill(null)
  const pos = o.position ?? 1
  for (let lo = 1; lo <= limit; lo++) {
    function visit(i: number, pitches: number[]) {
      if (i === 6) {
        if (
          pitches.length < tones.size ||
          [...tones].some((pc) => !pitches.includes(pc))
        )
          return
        const used = shape.filter((n): n is number => n !== null && n !== 0)
        const span = used.length ? Math.max(...used) - Math.min(...used) : 0
        const gaps = shape
          .slice(
            shape.findIndex((n) => n !== null),
            shape.findLastIndex((n) => n !== null) + 1,
          )
          .filter((n) => n === null).length
        const cost =
          span +
          Math.abs(lo - pos) * 1.8 +
          gaps * 4 +
          (6 - pitches.length) * 2 +
          used.length * 0.16
        const key = shape.join(',')
        if ((best.get(key)?.cost ?? Infinity) > cost)
          best.set(key, { cost, shape: shape.slice() })
        return
      }
      shape[i] = null
      visit(i + 1, pitches)
      for (let f = 0; f <= Math.min(limit, lo + 3); f++) {
        if (f < lo && (f !== 0 || lo > 4)) continue
        const pc = mod(indexOfNote(6 - i, f, o))
        if (pitches.length ? !tones.has(pc) : pc !== bass) continue
        shape[i] = f
        visit(i + 1, [...pitches, pc])
      }
      shape[i] = null
    }
    visit(0, [])
  }
  for (const { shape } of [...best.values()]
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 64)) {
    try {
      planFingerings([
        {
          frets: shape.map((f) => (f ? f + (o.capo ?? 0) : f)),
          capo: o.capo,
          instrument: o.instrument,
        },
      ])
      return { shape, root: match[1] }
    } catch {}
  }
  throw new Problem(
    best.size ? 'SEARCH_LIMIT' : 'NO_VOICING',
    'No verified grip for ' +
      symbol +
      '. Try a different position or supply a shape.',
  )
}

function scale(p: Extract<Passage, { kind: 'scale' }>, limit: number) {
  const alias = (p.family ?? 'major')
    .toLowerCase()
    .trim()
    .replace(/^natural minor$|^aeolian$/, 'minor')
    .replace(/^ionian$/, 'major')
  const steps =
    p.intervals ?? (Object.hasOwn(modes, alias) ? modes[alias] : undefined)
  requireMusic(
    steps?.length &&
      steps[0] === 0 &&
      steps.every(
        (v, i) => Number.isInteger(v) && v < 12 && (!i || v > steps[i - 1]),
      ),
    'Supply a known scale or increasing semitones from 0 to 11.',
  )
  const pos = p.position ?? 1,
    octaves = p.octaves ?? 1
  requireMusic(
    Number.isInteger(octaves) && octaves >= 1 && octaves <= 5,
    'Choose one to five octaves.',
  )
  const home = pitchClass(p.root)
  // The tritone in Lydian is a raised fourth. Other built-in scales
  // containing that pitch use a diminished fifth.
  const raisedFourth = (pitch: number) =>
    !p.intervals && alias === 'lydian' && mod(pitch - home) === 6
  const points: ResolvedNote[] = []
  for (let s = 6; s >= 1; s--)
    for (let f = 0; f <= limit; f++) {
      const n = indexOfNote(s, f, p)
      if (steps.includes(mod(n - home)))
        points.push({
          fret: f,
          string: s,
          midi: n,
          role: raisedFourth(n) ? '♯4' : degreeOf(n - home),
        })
    }
  const map = points.filter((n) => n.fret >= pos && n.fret <= pos + 3)
  // Prefer the highest octave fully available in the selected box.
  const offsets = Array.from({ length: octaves }, (_, i) =>
    steps.map((v) => v + i * 12),
  )
    .flat()
    .concat(octaves * 12)
  const candidates = [
    ...new Set(points.filter((n) => n.role === '1').map((n) => n.midi)),
  ]
    .flatMap((base) => {
      const sequence = offsets.map((v) => base + v)
      if (!sequence.every((n) => points.some((pt) => pt.midi === n))) return []
      const cost = sequence.reduce(
        (c, n) =>
          c +
          Math.min(
            ...points
              .filter((pt) => pt.midi === n)
              .map((pt) => Math.max(0, pos - pt.fret, pt.fret - pos - 3)),
          ),
        0,
      )
      return [{ sequence, cost, base }]
    })
    .sort((a, b) => a.cost - b.cost || b.base - a.base)
  requireMusic(candidates.length, 'The scale exceeds the fretboard range.')
  const up = candidates[0].sequence
  const pitches =
    p.direction === 'down'
      ? up.toReversed()
      : p.direction === 'both'
        ? [...up, ...up.slice(0, -1).reverse()]
        : up
  for (const [index, pin] of Object.entries(p.pins ?? {})) {
    requireMusic(
      Number.isInteger(+index) && +index >= 0 && +index < pitches.length,
      'Scale pin outside this phrase.',
      { original: pin },
    )
    requireMusic(
      pin.pitch === undefined || midi(pin.pitch) === pitches[+index],
      'Pinned pitch conflicts with the requested scale.',
      { original: pin },
    )
  }
  const events = pitches.map((pitch, i) => ({
    notes: [
      { ...(raisedFourth(pitch) && { role: '♯4' }), ...p.pins?.[i], pitch },
    ],
  }))
  return { map, events }
}

function expand(
  p: Passage,
  limit: number,
): { events: LessonEvent[]; map?: ResolvedNote[] } {
  switch (p.kind) {
    case 'tab':
    case 'events':
      return { events: p.events }
    case 'note':
      return { events: [{ notes: [p.note] }] }
    case 'notes':
      return { events: p.notes.map((n) => ({ notes: [n] })) }
    case 'chord':
      return {
        events: [
          {
            chord: p.chord,
            frets: p.frets,
            stroke: p.stroke ?? 'down',
            duration: p.timebase === 'ms' ? 60000 / (p.bpm ?? 100) : 1,
          },
        ],
      }
    case 'scale':
      return scale(p, limit)
    case 'textTab':
      return { events: parseTextTab(p.text, p.tuning) }
    case 'sheet': {
      requireMusic(
        typeof p.text === 'string',
        'Supply the chord sheet as text.',
      )
      const chords = chordsIn(p.text)
      requireMusic(chords.length, 'No chords in the sheet. Try [C] or [Am].')
      const [count, unit] = p.meter ?? [4, 4]
      const beat =
        ((p.beatUnit ?? unit) / 4) *
        (p.timebase === 'ms' ? 60000 / (p.bpm ?? 100) : 1)
      // Use the editor's bar rules. Sheet lengths are written in quarter notes.
      const bars = lengths(chords.join(' '), (count * 4) / unit)
      return {
        events: bars.map(({ name, beats }) => ({
          chord: name,
          duration: beats * beat,
          stroke: 'down',
        })),
      }
    }
    case 'progression': {
      const count = p.beatsPerChord ?? p.meter?.[0] ?? 4
      requireMusic(
        Number.isInteger(count) && count > 0 && count <= 128,
        'Invalid beats per chord.',
      )
      return {
        events: p.chords.flatMap((chord, j) =>
          Array.from({ length: p.pattern === 'once' ? 1 : count }, (_, i) => ({
            id: 'chord-' + (j + 1) + '-' + (i + 1),
            chord,
            stroke:
              p.pattern === 'alternate' && (i + j * count) % 2
                ? ('up' as const)
                : ('down' as const),
            duration:
              (p.pattern === 'once' ? count : 1) *
              (p.timebase === 'ms' ? 60000 / (p.bpm ?? 100) : 1),
          })),
        ),
      }
    }
    default:
      throw new Problem('INPUT', 'Unknown passage type.')
  }
}

// Convert a generated passage to the same editable events used by compile.
// Keep the passage's timing and setup, including inheritance from a song.
export function explicitPassage(p: Passage, parent: Options = {}): Passage {
  if (p.kind === 'events' || p.kind === 'tab') return p
  const setup = { ...parent, ...p }
  const limit = (setup.instrument === 'electric' ? 22 : 20) - (setup.capo ?? 0)
  const { events } = expand(setup, limit)
  const fields = Object.fromEntries(
    Object.entries(p).filter(([key]) =>
      [
        'bpm',
        'beatUnit', 'changes', 'pickup', 'lengthBeats', 'swing',
        'subdivision',
        'timebase',
        'onsets',
        'instrument',
        'tuning',
        'capo',
        'position',
        'style',
        'correct',
        'root',
        'meter',
      ].includes(key),
    ),
  )
  return { ...fields, kind: 'events', events }
}

function assign(
  notes: LessonNote[],
  ev: ResolvedEvent,
  previous: ResolvedNote[],
  limit: number,
  issues: MusicIssue[],
) {
  const options = { tuning: ev.tuning, capo: ev.capo }
  const fields = { eventId: ev.id }
  const choices = notes.map((n, i) => {
    const meta = { ...fields, location: n.location, original: n }
    requireMusic(
      n.finger === undefined || [1, 2, 3, 4, 'T'].includes(n.finger),
      'Choose a fretting finger from 1 to 4 or T.',
      meta,
    )
    requireMusic(
      n.player === undefined ||
        ['pick', 'thumb', 'index', 'middle', 'ring', 'pinky'].includes(
          n.player,
        ),
      'Invalid picking finger.',
      meta,
    )
    requireMusic(
      n.velocity === undefined || (n.velocity >= 0 && n.velocity <= 1),
      'Velocity must be between 0 and 1.',
      meta,
    )
    requireMusic(
      n.technique === undefined ||
        ['pluck', 'dead', 'hammer', 'pull', 'harmonic', 'palmMute'].includes(
          n.technique,
        ),
      'Unknown technique.',
      meta,
    )
    requireMusic(
      n.string === undefined ||
        (Number.isInteger(n.string) && n.string >= 1 && n.string <= 6),
      'String must be 1 through 6.',
      meta,
    )
    requireMusic(
      n.fret === undefined ||
        (Number.isInteger(n.fret) && n.fret >= 0 && n.fret <= limit),
      'Fret outside this instrument.',
      meta,
    )
    requireMusic(
      n.pitch !== undefined || (n.string !== undefined && n.fret !== undefined),
      'Give a pitch or a string and fret.',
      meta,
    )
    const pitch =
      n.pitch !== undefined
        ? midi(n.pitch)
        : indexOfNote(n.string!, n.fret!, options)
    const candidates: ResolvedNote[] = []
    for (let s = 1; s <= 6; s++) {
      const fret = pitch - indexOfNote(s, 0, options)
      if (
        fret < 0 ||
        fret > limit ||
        ((n.bend !== undefined ||
          n.slideTo !== undefined ||
          n.finger !== undefined) &&
          fret === 0)
      )
        continue
      if (
        n.slideTo !== undefined &&
        (!Number.isInteger(n.slideTo) ||
          n.slideTo < 1 ||
          n.slideTo > limit ||
          n.slideTo === fret)
      )
        continue
      if (n.bend !== undefined && !(n.bend > 0 && n.bend <= 2)) continue
      if (n.technique === 'hammer' || n.technique === 'pull') {
        const prev = previous.find((q) => q.string === s)
        if (
          !prev ||
          (n.technique === 'hammer' ? prev.fret >= fret : prev.fret <= fret)
        )
          continue
      }
      candidates.push({
        ...n,
        string: s,
        fret,
        midi: pitch,
        role: degree(n, pitch, ev),
      })
    }
    const exact = (a: ResolvedNote) =>
      (!n.string || a.string === n.string) &&
      (n.fret === undefined || n.fret === a.fret)
    const anchor = ev.position ?? previous[0]?.fret ?? 1
    const rank = (a: ResolvedNote) =>
      Math.abs(a.fret - anchor - 1.25) +
      (a.fret === 0 && ev.position === undefined ? -3 : 0) +
      Math.abs((previous[0]?.string ?? a.string) - a.string) * 0.3
    candidates.sort((a, b) => rank(a) - rank(b))
    const pinned = candidates.filter(exact)
    if (!pinned.length && !candidates.length)
      throw new Problem(
        'POSITION',
        'No legal position for this note or technique. Check the direction, fret, capo and bend range.',
        meta,
      )
    return { i, meta, pinned, candidates, rank, exact }
  })
  let best: ResolvedNote[] | undefined
  // A compact pitch assignment may still cross fingers or miss a reachable
  // barre. Keep other positions available until the rig accepts a grip.
  const alternatives: { row: ResolvedNote[]; cost: number }[] = []
  function search(correct: boolean) {
    let cost = Infinity
    const row: ResolvedNote[] = []
    function visit(i: number, sum: number) {
      if (i === choices.length) {
        if (row.length > 1) alternatives.push({ row: row.slice(), cost: sum })
        if (sum < cost) {
          cost = sum
          best = row.slice()
        }
        return
      }
      const x = choices[i]
      for (const n of correct ? x.candidates : x.pinned) {
        if (row.some((a) => a.string === n.string)) continue
        if (n.fret && row.some((a) => a.fret && Math.abs(a.fret - n.fret) > 5))
          continue
        row.push(n)
        visit(i + 1, sum + x.rank(n) + (x.exact(n) ? 0 : 100))
        row.pop()
      }
    }
    visit(0, 0)
  }
  search(false)
  const conflict = !best
  if (conflict) search(true)
  if (!best)
    throw new Problem(
      'UNPLAYABLE',
      'The notes cannot share this grip. Split the group or change the requested pitches.',
      fields,
    )
  if (alternatives.length > 1) {
    const ordered = alternatives.sort((a, b) => a.cost - b.cost)
    for (const candidate of ordered.slice(0, 64)) {
      const frets: Array<number | null> = Array(6).fill(null),
        fingers: Record<number, Finger> = {}
      for (const n of candidate.row) {
        frets[6 - n.string] = n.fret ? n.fret + ev.capo : 0
        if (n.finger) fingers[n.string] = n.finger
      }
      try {
        planFingerings([
          { instrument: ev.instrument, capo: ev.capo, frets, fingers },
        ])
      } catch {
        continue
      }
      best = candidate.row
      break
    }
  }
  if (conflict)
    for (const x of choices) {
      const n = best[x.i]
      if (x.exact(n)) continue
      const { string, fret } = n
      const issue = new Problem(
        x.pinned.length ? 'STRING_CONFLICT' : 'POSITION_CONFLICT',
        'The specified positions conflict. Try string ' +
          string +
          ', fret ' +
          fret +
          '.',
        {
          ...x.meta,
          noteIndex: x.i,
          suggestion: { ...notes[x.i], string, fret },
          applied: !!ev.correct,
        },
      )
      if (!ev.correct) throw issue
      issues.push(issue.issue)
    }
  return best
}

function compile(source: MusicInput, defaults: Options): Arrangement {
  const events: ResolvedEvent[] = [],
    issues: MusicIssue[] = [],
    ids = new Set<string>()
  const sections =
    source.kind === 'song' ? source.sections : [{ name: '', music: source }]
  const timeline = newTimeline()
  let map: ResolvedNote[] = [],
    duration = 0,
    writtenEnd = 0,
    beat = 1
  for (const [si, section] of sections.entries()) {
    const p = { ...defaults, ...source, ...section.music } as Passage
    const denominator = p.beatUnit ?? p.meter?.[1] ?? 4
    requireMusic(
      [1, 2, 4, 8, 16].includes(denominator),
      'Choose a valid beat unit.',
    )
    const bpm = p.bpm ?? 100,
      beatMs = 60000 / bpm,
      step =
        frac(p.subdivision) *
        (typeof p.subdivision === 'number' ? 1 : denominator / 4)
    requireMusic(
      Number.isFinite(beatMs) &&
        bpm >= 1 &&
        bpm <= 600 &&
        Number.isFinite(step) &&
        step > 0,
      'Check the tempo and subdivision.',
    )
    const instrument = p.instrument ?? 'acoustic',
      capo = p.capo ?? 0,
      tuning = p.tuning ?? standard
    requireMusic(
      ['acoustic', 'electric'].includes(instrument),
      'Select an acoustic or electric guitar.',
    )
    checkSetup(tuning, capo)
    const limit = (instrument === 'acoustic' ? 20 : 22) - capo
    requireMusic(
      p.position === undefined ||
        (Number.isInteger(p.position) &&
          p.position >= 0 &&
          p.position <= limit),
      'Position outside the fretboard.',
    )
    requireMusic(
      !p.meter ||
        (p.meter.length === 2 &&
          Number.isInteger(p.meter[0]) &&
          p.meter[0] > 0 &&
          [1, 2, 4, 8, 16].includes(p.meter[1])),
      'Use a meter such as [4,4].',
    )
    requireMusic(
      !p.timebase || ['ms', 'beats'].includes(p.timebase),
      'Use beats or milliseconds.',
    )
    requireMusic(
      !p.style || ['hybrid', 'fingerstyle', 'pick'].includes(p.style),
      'Invalid playing style.',
    )
    requireMusic(p.changes === undefined || (Array.isArray(p.changes) &&
      p.changes.length <= 10000), 'Check the tempo map.')
    const clock = passageClock(p, denominator)
    const part = expand(p, limit)
    // A pinch needs free fingers. Carry that grip through the single notes
    // around it so a pick cannot appear between successive TAB columns.
    // Keep the inference local to the section and the source editable.
    const style =
      p.style ??
      (p.kind === 'textTab' &&
      part.events.some(
        ({ notes }) => notes && notes.length > 1 && notes.length <= 4,
      )
        ? 'fingerstyle'
        : undefined)
    const shapes = new Map<string, ReturnType<typeof chordShape>>()
    // A single section can carry a persistent overlay. A later section may
    // change instrument, tuning or key, so never reuse an unrelated box.
    if (part.map && sections.length === 1) map = part.map
    const repeats = section.repeat ?? 1
    requireMusic(
      Number.isInteger(repeats) && repeats > 0 && repeats <= 1024,
      'Invalid repeat count.',
    )
    requireMusic(events.length + repeats * part.events.length <= 20000 &&
      (p.changes?.length ?? 0) * repeats + timeline.changes.length <= 20000,
      'Split this score into smaller pieces.')
    if (p.onsets)
      requireMusic(
        p.onsets.length === part.events.length,
        'Supply one onset per event.',
      )
    for (let rep = 0; rep < repeats; rep++) {
      requireMusic(part.events.length, 'A section needs at least one event.')
      const offset = writtenEnd
      let end = 0
      for (const [i, original] of part.events.entries()) {
        const sourceId = original.id ?? 'event-' + (i + 1)
        const changes = section.variations?.[rep + 1]
        const e =
          changes && Object.hasOwn(changes, sourceId)
            ? changes[sourceId]
            : original
        const absolute = p.timebase === 'ms'
        const given = p.onsets?.[i] ?? e.at
        const local = given ?? end
        requireMusic(Number.isFinite(local) && local >= 0, 'Use increasing onsets and positive durations. Group simultaneous notes.')
        const startBeat = absolute ? clock.beats(local) : local
        const startMs = absolute ? local : clock.ms(local)
        const at = offset + startMs
        const span = (d: number) => absolute ? d : clock.ms(startBeat + d) - startMs
        const length = e.duration === undefined
          ? clock.ms(startBeat + step) - startMs : span(e.duration)
        const id =
          source.kind === 'song'
            ? [section.id ?? si, rep, sourceId].join('/')
            : sourceId
        requireMusic(
          typeof id === 'string' && id && !ids.has(id),
          'Each event needs a unique ID.',
          { eventId: id },
        )
        ids.add(id)
        requireMusic(
          Number.isFinite(at) &&
            at >= 0 &&
            Number.isFinite(length) &&
            length >= 1 &&
            (!events.length || at > events.at(-1)!.at),
          'Use increasing onsets and positive durations. Group simultaneous notes.',
          { eventId: id },
        )
        end = local + (absolute ? length : e.duration ?? step)
        // The notated advance and the audible tail are independent.
        writtenEnd = Math.max(writtenEnd, at + length)
        duration = Math.max(duration, at + length)
        let root = e.root ?? p.root ?? 'C',
          shape = e.frets
        requireMusic(
          !(e.notes?.length && (e.chord || shape)),
          'Choose notes or a chord shape for one attack.',
          { eventId: id },
        )
        requireMusic(
          !e.stroke || ['down', 'up'].includes(e.stroke),
          'Invalid stroke direction.',
          { eventId: id },
        )
        requireMusic(
          e.velocity === undefined || (e.velocity >= 0 && e.velocity <= 1),
          'Velocity must be between 0 and 1.',
          { eventId: id },
        )
        if (e.chord && shape) {
          const name = /^[A-Ga-g][#b♯♭]?/.exec(e.chord)
          if (name) root = name[0]
        }
        if (e.chord && !shape) {
          const chord = shapes.get(e.chord) ?? chordShape(e.chord, p, limit)
          shapes.set(e.chord, chord)
          root = chord.root
          shape = chord.shape
        }
        if (shape)
          requireMusic(
            shape.length === 6,
            'Use six frets in low-to-high order.',
            { eventId: id },
          )
        const raw = shape
          ? shape.flatMap((f, j) =>
              f === null ? [] : [{ fret: f, string: 6 - j }],
            )
          : (e.notes?.map(asNote) ?? [])
        const silent = e.rest || e.mute
        requireMusic(
          silent ? !raw.length : raw.length >= 1 && raw.length <= 6,
          'Supply at most six notes, or a rest or mute.',
          { eventId: id },
        )
        const ev: ResolvedEvent = {
          id,
          sourceId,
          section: section.name,
          sectionId: String(section.id ?? si),
          occurrence: rep,
          at,
          duration: length,
          beatMs: clock.at(startMs).beatMs,
          beat: beat + startBeat,
          ...(p.root && { declaredRoot: p.root }),
          generated: given === undefined && e.duration === undefined,
          estimated: !absolute && !p.onsets && !p.swing && !p.changes &&
            !p.subdivision && ((p.kind === 'textTab' && given === undefined) ||
              (!!e.estimate && e.at === e.estimate.at && e.duration === e.estimate.duration)),
          notes: [],
          input: structuredClone(e),
          instrument,
          tuning,
          capo,
          root: tonicName(root),
          ...(!e.chord &&
            e.root === undefined &&
            p.root === undefined &&
            !raw.some((n: LessonNote) => n.role !== undefined) && {
              inferFrom: offset,
            }),
          position: p.position,
          style,
          correct: p.correct,
        }
        if (!silent) {
          ev.notes = assign(raw, ev, events.at(-1)?.notes ?? [], limit, issues)
          for (const n of ev.notes) {
            if (n.duration !== undefined) {
              n.duration = span(n.duration)
              requireMusic(
                Number.isFinite(n.duration) && n.duration > 0,
                'Invalid note duration.',
                { eventId: id },
              )
              duration = Math.max(duration, at + n.duration)
            }
          }
        }
        events.push(ev)
      }
      if (p.lengthBeats !== undefined) writtenEnd = offset + clock.ms(p.lengthBeats)
      requireMusic(writtenEnd > events.at(-1)!.at, 'An attack falls outside the written passage.')
      duration = Math.max(duration, writtenEnd)
      beat += clock.append(timeline, offset, beat, writtenEnd - offset, String(section.id ?? si), rep)
    }
  }
  requireMusic(events.length > 0, 'The passage needs at least one event.')
  phraseTiming(events,
    source.kind === 'textTab' &&
    !source.bpm &&
    !source.onsets &&
    !source.changes &&
    !source.swing &&
    !source.subdivision &&
    !defaults.bpm &&
    !defaults.subdivision &&
    !defaults.changes &&
    !defaults.swing &&
    !defaults.onsets
  )
  return buildArrangement({ version: 1, source, duration, timeline, events, map, issues })
}

// These are alternatives to an already playable path. Keep the original
// if even one grip in a proposed change fails the hand or body checks.
function* alternative(steps: FingeringStep[]) {
  try {
    return yield* fingering(
      steps.map((step) => ({ ...step, requireBodyClearance: true })),
    )
  } catch (err) {
    if (err instanceof UnplayableGrip) return
    throw err
  }
}

// When all four fingers are busy, two neighbours on the same fret may
// share the index. Reserve the hammer finger without dropping a chord tone.
function* freeHammer(step: FingeringStep, s: number) {
  // The little finger can reach over the other two curled fingers.
  // A longer barre risks losing its outer string during the reach.
  const options = candidates(step, models[step.instrument ?? 'electric'])
    .filter(({ fingers }) => {
      const used = Object.values(fingers)
      return (
        fingers[s] === 1 &&
        (fingers[s + 1] === 1 || fingers[s - 1] === 1) &&
        used.filter((f) => f === 1).length === 2 &&
        !used.includes(4)
      )
    })
    .sort((a, b) => a.cost - b.cost)
  for (const { fingers } of options) {
    const revised = yield* alternative([{ ...step, fingers }])
    if (revised) return revised[0]
  }
}

function* legatoGrips(
  sounding: ResolvedEvent[],
  shapes: FingeringStep[],
  grips: Record<number, Finger>[],
) {
  for (let i = 1; i < sounding.length; i++) {
    const event = sounding[i]
    if (
      !event.notes.some(
        (n) => n.technique === 'hammer' || n.technique === 'pull',
      )
    )
      continue
    const start = sounding[i - 2],
      last = sounding[i - 1]
    const same = (e: ResolvedEvent) =>
      e.instrument === event.instrument &&
      e.capo === event.capo &&
      e.tuning.every((v, j) => v === event.tuning[j])
    if (!same(last)) continue
    const prior = grips[i - 1],
      busy = Object.values(prior)
    const fingers = { ...grips[i] }
    let preceding: Record<number, Finger> | undefined
    let carry: number[] = []
    for (const n of event.notes) {
      if (n.finger || !n.fret) continue
      const s = n.string
      let use: Finger | undefined
      if (n.technique === 'hammer') {
        const down = prior[s]
        const full = Object.keys(prior).length === 4 && last.notes.length === 4
        const crowded =
          busy.includes(fingers[s]) || busy.filter((f) => f === down).length > 1
        if (
          full &&
          // A full index barre already leaves three fingers available.
          // Breaking it up here forces the little finger to reach around them.
          !busy.every((digit) => digit === 1) &&
          crowded &&
          Object.keys(fingers).length === 1 &&
          last.notes.every(
            (m) =>
              !m.slideTo && m.technique !== 'hammer' && m.technique !== 'pull',
          )
        ) {
          preceding = yield* freeHammer(shapes[i - 1], s)
        }
        if (preceding) use = 4
        else if (busy.includes(fingers[s])) {
          const below = Number(prior[s]) || 0
          const taken = Object.values(fingers)
          use = ([1, 2, 3, 4] as const).find(
            (f) => f > below && !busy.includes(f) && !taken.includes(f),
          )
        }
      } else if (
        n.technique === 'pull' &&
        start &&
        same(start) &&
        last.notes.some((m) => m.string === s && m.technique === 'hammer') &&
        start.notes.some(
          (m) => m.string === s && m.fret === n.fret && !m.slideTo,
        )
      ) {
        // The lower finger is still under the hammer. Let it play the
        // return without swapping fingers on the vibrating string.
        const original = grips[i - 2][s]
        if (!busy.includes(original)) use = original
      }
      if (!use || use === grips[i][s]) continue
      fingers[s] = use
      carry.push(s)
    }
    if (!carry.length) {
      if (preceding) grips[i - 1] = preceding
      continue
    }
    const plan = [{ ...shapes[i], fingers }]
    // Preserve the pad through repeated notes until the player requests
    // another finger or the original path moves it away.
    for (let j = i + 1; j < shapes.length && same(sounding[j]); j++) {
      const grip = shapes[j]
      carry = carry.filter(
        (s) =>
          grip.frets[6 - s] === shapes[i].frets[6 - s] &&
          !grip.fingers?.[s] &&
          grips[j][s] === grips[i][s],
      )
      if (!carry.length) break
      const next = { ...grips[j] }
      for (const s of carry) next[s] = fingers[s]
      plan.push({ ...grip, fingers: next })
    }
    const revised = yield* alternative(plan)
    if (!revised) continue
    if (preceding) grips[i - 1] = preceding
    for (const [offset, grip] of revised.entries()) grips[i + offset] = grip
  }
}

// Hammer-ons and pull-offs sound from the fretting hand. They need no
// picking finger, even when another string sounds at the same onset.
const pickedNote = (n: LessonNote) =>
  n.technique !== 'hammer' && n.technique !== 'pull'

// The same distinction matters to the picking and fretting hands. A sweep
// can catch every string on the way. Only independent plucks may take
// turns above an index that stays across otherwise silent strings.
function sweep(
  e: ResolvedEvent,
  next: 'up' | 'down',
  notes = e.notes.filter(pickedNote),
) {
  const { input, style } = e
  if (input.stroke) return input.stroke
  if (input.chord || input.frets || notes.length > 4) return 'down'
  if (
    notes.length > 1 &&
    (style === 'pick' || (style === 'hybrid' && notes.length > 3))
  )
    return next
}

const together = (
  e: ResolvedEvent,
  shape: FingeringStep,
  technique = 'pluck',
) =>
  e.notes.length > 0 &&
  !e.input.mute &&
  shape.frets.filter((f) => f !== null).length === e.notes.length &&
  e.notes.every(
    (n) =>
      n.finger === undefined &&
      !n.vibrato &&
      n.slideTo === undefined &&
      !n.bend &&
      (n.duration === undefined || Math.abs(n.duration - e.duration) < 1e-7) &&
      (n.technique ?? 'pluck') === technique,
  )
const follows = (e: ResolvedEvent, last: ResolvedEvent) =>
  Math.abs(e.at - last.at - last.duration) < 1e-7 &&
  e.instrument === last.instrument &&
  e.capo === last.capo &&
  e.tuning.every((t, h) => t === last.tuning[h])

// Different release times, ringing notes and ornaments need independent
// fingers. A plain stack of notes reaching the high E can use one index.
function trebleBarres(events: ResolvedEvent[], shapes: FingeringStep[]) {
  const shared = new Set<number>()
  for (const [i, e] of events.entries()) {
    const shape = shapes[i]
    const fret = shape.frets[5]
    if (
      !fret ||
      fret >= lastBarre[e.instrument] ||
      e.notes.length < 3 ||
      !together(e, shape)
    )
      continue
    let width = 1
    while (width < 6 && shape.frets[5 - width] === fret) width++
    if (width < 3 || shape.frets.slice(0, 6 - width).some(Boolean)) continue
    const pairs: number[] = []
    let needsSeparate = false
    for (const j of [i - 1, i + 1]) {
      if (
        !events[j] ||
        !follows(events[Math.max(i, j)], events[Math.min(i, j)])
      )
        continue
      const next = shapes[j]
      const top = next.frets.slice(6 - width)
      if (top.filter((f) => f === fret).length < 2) continue
      // Rolling onto an open neighbour can cut the note off before
      // the next attack. Leave both shapes to the ordinary planner.
      if (top.includes(0)) needsSeparate = true
      // Two adjacent notes may be the start or end of the same barre.
      if (
        next.frets.filter(Boolean).length === 2 &&
        top.some((f, k) => f === fret && top[k + 1] === fret) &&
        together(events[j], next)
      )
        pairs.push(j)
    }
    if (needsSeparate) continue
    // A single higher note can be played over the index. When the other
    // string remains at the same fret, roll back onto the pair on release.
    const lift = events[i + 1],
      back = events[i + 2]
    if (
      lift &&
      back &&
      follows(lift, e) &&
      follows(back, lift) &&
      together(lift, shapes[i + 1]) &&
      together(back, shapes[i + 2]) &&
      lift.notes.length === 2 &&
      back.notes.length === 2 &&
      shapes[i + 2].frets[4] === fret &&
      shapes[i + 2].frets[5] === fret &&
      shapes[i + 1].frets.slice(4).includes(fret) &&
      shapes[i + 1].frets.slice(4).some((f) => f !== null && f > fret)
    )
      pairs.push(i + 2)
    shared.add(i)
    for (const j of pairs) shared.add(j)
  }
  return shared
}

function* keepBarres(
  events: ResolvedEvent[],
  shapes: FingeringStep[],
  grips: Record<number, Finger>[],
) {
  const kept = new Map<ResolvedEvent, number[]>()
  const plain = (e: ResolvedEvent, k: number, technique = 'pluck') =>
    !sweep(e, 'down') && together(e, shapes[k], technique)
  let slot = -1,
    plannedUntil = 0
  for (const [i, start] of events.entries()) {
    if (!start.notes.length) continue
    slot++
    if (i < plannedUntil || !plain(start, slot)) continue
    const shape = shapes[slot]
    const fret = Math.min(
      ...shape.frets.filter((f): f is number => !!f && f > start.capo),
    )
    const strings = shape.frets.flatMap((f, k) => (f === fret ? [6 - k] : []))
    if (strings.length < 2) continue
    const [bass] = strings,
      top = strings.at(-1)!
    const span = (frets: FingeringStep['frets']) =>
      frets.slice(6 - bass, 7 - top)
    if (span(shape.frets).some((f) => f !== null && f < fret)) continue
    // A hammer on another string should not fold a barre that will be
    // needed again. Neither end is sounded by the hammer itself.
    const hammer = events[i + 1],
      end = events[i + 2]
    if (
      hammer &&
      end &&
      hammer.notes.length === 1 &&
      plain(hammer, slot + 1, 'hammer') &&
      plain(end, slot + 2) &&
      follows(hammer, start) &&
      follows(end, hammer) &&
      !Object.values(grips[slot + 1]).includes(1) &&
      strings.every(
        (s) =>
          grips[slot][s] === 1 &&
          shapes[slot + 1].frets[6 - s] === null &&
          shapes[slot + 2].frets[6 - s] === fret &&
          grips[slot + 2][s] === 1,
      )
    ) {
      const next = shapes[slot + 1],
        frets = next.frets.slice(),
        fingers = { ...grips[slot + 1] }
      for (const s of strings) {
        frets[6 - s] = fret
        fingers[s] = 1
      }
      if (yield* alternative([{ ...next, frets, fingers }]))
        kept.set(hammer, strings)
    }
    if (bass - top < 2) continue
    // For alternating bass, try one index across the whole passage.
    // Both ends must be picked independently before the change pays.
    const plan: FingeringStep[] = []
    const extra: number[][] = []
    let bassOnly = false,
      topOnly = false
    for (let j = i; j < events.length; j++) {
      const e = events[j],
        k = slot + j - i
      if (
        !plain(e, k) ||
        e.at - start.at > 2500 ||
        (j > i && !follows(e, events[j - 1]))
      )
        break
      const frets = shapes[k].frets.slice()
      const low = frets[6 - bass],
        high = frets[6 - top]
      if (
        (low !== fret && high !== fret) ||
        (low !== null && low !== fret) ||
        (high !== null && high !== fret) ||
        span(frets).some((f) => f !== null && f < fret)
      )
        break
      bassOnly ||= high === null
      topOnly ||= low === null
      const silent = strings.filter((s) => frets[6 - s] === null)
      const fingers: Record<number, Finger> = {}
      for (const s of strings)
        if (frets[6 - s] === null || frets[6 - s] === fret) {
          frets[6 - s] = fret
          fingers[s] = 1
        }
      plan.push({ ...shapes[k], frets, fingers })
      extra.push(silent)
    }
    // A bass already held by the same index can also stay flat until
    // the bass is played open. The open attack itself must be free.
    const after = i + plan.length
    const opensBass =
      topOnly &&
      strings.every((s) => grips[slot][s] === 1) &&
      events[after]?.notes.some((n) => n.string === bass && n.fret === 0) &&
      follows(events[after], events[after - 1]) &&
      plain(events[after], slot + plan.length)
    if (!opensBass && (!bassOnly || !topOnly)) continue
    // Never change the supporting digit of an adjacent ornament.
    if (
      events[i + plan.length]?.notes.some(
        (n) => n.technique === 'pull' || n.technique === 'hammer',
      )
    )
      continue
    const proposed = yield* alternative(plan)
    if (!proposed) continue
    plannedUntil = after
    for (const [j, fingers] of proposed.entries()) {
      const next = { ...fingers }
      for (const s of extra[j]) delete next[s]
      grips[slot + j] = next
      if (extra[j].length) kept.set(events[i + j], extra[j])
    }
  }
  return kept
}

type Pending = Omit<Arrangement, 'cues'>
export const buildArrangement = (data: Pending) => finish(arranging(data))
/** The same in steps, one for every grip that has to be tried on the hand. */
export function* arranging(data: Pending): Generator<void, Arrangement> {
  const { duration } = data
  const events = performanceEvents(data.events)
  const proposed = ornaments(events)
  const cues: Cue[] = []
  let prior: ResolvedNote[] = []
  // A hammer-on, pull-off or finger pluck leaves the blade on the same
  // side. Alternate from the previous pick action, including overrides.
  let nextPick: 'down' | 'up' = 'down'
  const picks = planPicking(
    events.map((e) => e.notes.map((n) => n.string)),
    'fingerstyle',
  )
  const sounding = events.filter((e) => e.notes.length)
  const phrasing = interpretation(events)
  const length = (note: ResolvedNote, e: ResolvedEvent) =>
    note.duration ?? phrasing.get(note)?.ring ?? e.duration
  const hold = new Map<
    number,
    { note: ResolvedNote; until: number; setup: string }
  >()
  const makeShapes = () =>
    events.flatMap((e) => {
      if (e.input.mute) hold.clear()
      if (!e.notes.length) return []
      const setup = JSON.stringify([e.instrument, e.tuning, e.capo])
      for (const [s, h] of hold)
        if (h.until <= e.at + 1e-7 || setup !== h.setup) hold.delete(s)
      for (const note of e.notes)
        hold.set(note.string, {
          note,
          until: e.at + length(note, e),
          setup,
        })
      const frets: Array<number | null> = Array(6).fill(null)
      const fingers: Record<number, Finger> = {}
      for (const { note: n } of hold.values()) {
        frets[6 - n.string] = n.fret ? n.fret + e.capo : 0
        if (n.finger !== undefined) fingers[n.string] = n.finger
      }
      return [{ frets, fingers, capo: e.capo, instrument: e.instrument }]
    })
  let shapes = makeShapes()
  let grips: Record<number, Finger>[]
  try {
    try {
      grips = yield* fingering(shapes, trebleBarres(sounding, shapes))
    } catch (err) {
      // Inference may never make an otherwise playable score impossible.
      if (![...phrasing.values()].some((t) => t.ring)) throw err
      // Retry locally before removing unrelated holds elsewhere in a
      // long arrangement. Bound retries even on adversarial input.
      const failed = Number(String((err as Error).message).match(/step (\d+)/)?.[1])
      const conflict = sounding[failed]
      if (conflict)
        for (const e of sounding.slice(Math.max(0, failed-6),failed))
          for (const n of e.notes) {
            const t = phrasing.get(n)
            if (t?.ring && e.at+t.ring > conflict.at) delete t.ring
          }
      hold.clear()
      shapes = makeShapes()
      try {
        grips = yield* fingering(shapes, trebleBarres(sounding, shapes))
      } catch {
        for (const t of phrasing.values()) delete t.ring
        hold.clear()
        shapes = makeShapes()
        grips = yield* fingering(shapes, trebleBarres(sounding, shapes))
      }
    }
  } catch (err) {
    const message = String((err as Error).message)
    const index = Number(message.match(/step (\d+)/)?.[1] ?? 0)
    throw new Problem(
      'GRIP',
      message + '. Try another position or relax a finger instruction.',
      { eventId: sounding[index]?.id },
    )
  }
  // Only accept the ornament when all three grips are already compatible.
  // No new reach, no loose lower pad and no inferred change to a barre.
  for (const [k,e] of sounding.entries()) {
    const note = e.notes[0]
    if (proposed.get(note) !== 'hammer') continue
    const s = note.string
    const back = sounding[k+1].notes[0]
    if (grips[k-1][s] !== grips[k+1][s] ||
        !(Number(grips[k-1][s]) < Number(grips[k][s])) ||
        grips.slice(k-1,k+2).some(g => Object.keys(g).length !== 1)) {
      proposed.delete(note)
      proposed.delete(back)
    }
  }
  yield* legatoGrips(sounding, shapes, grips)
  const kept = yield* keepBarres(events, shapes, grips)
  let j = 0
  let lastThumb: { at: number; string: number } | undefined
  for (const [i, e] of events.entries()) {
    const { input, notes, at } = e
    if (!notes.length) {
      cues.push({ at, actions: input.mute ? [{ type: 'mute' }] : [] })
      prior = []
      continue
    }
    const { frets } = shapes[j],
      fingers = grips[j++]
    const set: Patch = {
      instrument: e.instrument,
      tuning: e.tuning,
      capo: e.capo,
      frets,
      root: e.root,
      fingers,
      roles: input.chord
        ? (chordLabels(input.chord, frets, e.tuning, e.capo).roles ?? {})
        : {},
      vibrato: {},
    }
    const next = events[i + 1]?.at ?? duration
    const attacks = notes.filter(pickedNote)
    const stroke = sweep(e, nextPick, attacks)
    const actions: Action[] = []
    for (const note of notes)
      if (note.technique === 'palmMute')
        requireMusic(
          notes.length === 1 &&
            !stroke &&
            (!note.player || note.player === 'pick') &&
            (!e.style || e.style === 'pick'),
          'A palm mute requires an individual flatpick attack.',
          { eventId: e.id },
        )
    const sustain = Math.min(e.duration, next - at)
    const bends: Record<number, number> = {},
      slides: Record<number, number> = {}
    if (stroke) {
      requireMusic(
        !notes.some((n) => n.player) &&
          (!input.stroke || attacks.length === notes.length),
        'A sweep cannot also specify individual attacks.',
        { eventId: e.id },
      )
      const spread =
        input.spreadMs ??
        Math.min(
          performanceProfile.interpret
            ? 12 +
                20 *
                  (1 -
                    (input.velocity ??
                      phrasing.get(attacks[0])?.velocity ??
                      0.8))
            : 18,
          sustain / (2 * attacks.length),
        )
      requireMusic(
        spread >= 0 && spread * (attacks.length - 1) < sustain,
        'Strum extends past the next event.',
        { eventId: e.id },
      )
      const strings = attacks
        .map((n) => n.string)
        .sort((a, b) => (stroke === 'up' ? a - b : b - a))
      const articulations: Record<number, 'dead' | 'harmonic'> = {}
      for (const n of notes)
        if (n.technique === 'dead' || n.technique === 'harmonic')
          articulations[n.string] = n.technique
      actions.push({
        type: 'strum',
        strings,
        ...(Object.keys(articulations).length && { articulations }),
        ...(attacks.some((n) => n.duration !== undefined || phrasing.get(n)?.ring) && {
          stops: Object.fromEntries(
            attacks
              .filter((n) => n.duration !== undefined || phrasing.get(n)?.ring)
              .map((n) => [n.string, length(n, e)]),
          ),
        }),
        ...((performanceProfile.interpret ||
          attacks.some((n) => n.velocity !== undefined)) && {
          velocities: Object.fromEntries(
            attacks.map((n) => [
              n.string,
              n.velocity ?? input.velocity ?? phrasing.get(n)?.velocity ?? 0.85,
            ]),
          ),
        }),
        direction: stroke,
        spread,
        player:
          e.style === 'fingerstyle'
            ? stroke === 'down'
              ? 'thumb'
              : 'index'
            : 'pick',
        velocity: input.velocity ?? phrasing.get(attacks[0])?.velocity,
      })
    }
    const assigned =
      e.style === 'hybrid'
        ? planPicking([attacks.map((n) => n.string)], 'hybrid')[0]
        : picks[i]
    const occupied = new Set<string>()
    const reserved = new Set(notes.map((n) => n.player).filter(Boolean))
    for (const n of notes) {
      const s = n.string
      n.finger = fingers[s]
      set.roles![s] = n.role
      if (n.vibrato && !performanceProfile.interpret)
        set.vibrato![s] = { depth: 0.18, hz: 5 }
      if (n.bend) bends[s] = n.bend
      if (n.slideTo) slides[s] = n.slideTo + e.capo
      const technique = n.technique ?? proposed.get(n)
      const legato = technique === 'hammer' || technique === 'pull'
      if (stroke && !legato) continue
      const auto = assigned.find((a) => 'string' in a && a.string === s)
      let player =
        n.technique === 'palmMute'
          ? 'pick'
          : legato
            ? undefined
            : (n.player ??
              (attacks.length === 1 &&
              e.style !== 'fingerstyle' &&
              e.style !== 'hybrid'
                ? 'pick'
                : auto?.player))
      // A free thumb plants for 40 ms before release. On a fast repeated
      // bass, allow the same time to clear the string before planting again.
      if (
        player === 'thumb' &&
        !n.player &&
        e.style === 'fingerstyle' &&
        notes.length === 1 &&
        lastThumb?.string === s &&
        at - lastThumb.at < 80
      )
        player = 'index'
      if (
        player &&
        !n.player &&
        (reserved.has(player) || occupied.has(player))
      ) {
        const available: NonNullable<Action['player']>[] =
          e.style === 'hybrid'
            ? ['pick', 'middle', 'ring']
            : ['thumb', 'index', 'middle', 'ring']
        player =
          available.find((p) => !reserved.has(p) && !occupied.has(p)) ?? player
      }
      requireMusic(
        !player || !occupied.has(player),
        'One picking finger cannot pluck two strings simultaneously.',
        { eventId: e.id, location: n.location },
      )
      if (player) occupied.add(player)
      if (player === 'thumb') lastThumb = { at, string: s }
      if (legato)
        requireMusic(
          prior.some(
            (x) =>
              x.string === s &&
              (technique === 'hammer' ? x.fret < n.fret : x.fret > n.fret),
          ),
          'Legato requires a preceding note on the same string.',
          { eventId: e.id },
        )
      n.player = player
      actions.push({
        type: technique ?? 'pluck',
        player,
        string: s,
        direction: player === 'pick' ? nextPick : undefined,
        hybrid: e.style === 'hybrid',
        duration: length(n, e),
        velocity: n.velocity ?? input.velocity ?? phrasing.get(n)?.velocity,
      })
    }
    const blade = actions.find((action) => action.player === 'pick')
    if (blade) nextPick = blade.direction === 'down' ? 'up' : 'down'
    const cue: Cue = { at, set, actions }
    const rest = kept.get(e)
    if (rest) cue.restIndex = rest
    if (e.section) cue.caption = e.section
    else if (input.chord) cue.caption = input.chord
    cues.push(cue)
    // Only a free, single contact may rock automatically. A bass carried
    // from an earlier event or a planted barre has to stay undisturbed.
    const inferred =
      notes.length === 1 &&
      frets.filter((f) => f !== null).length === 1 &&
      !rest?.length &&
      sustain >= 520
        ? phrasing.get(notes[0])?.vibratoDepth
        : undefined
    if (notes.length === 1 && inferred === undefined) {
      const touch = phrasing.get(notes[0])
      if (touch) {
        delete touch.vibratoDepth
        delete touch.vibratoRate
      }
    }
    // Budget travel by fret distance and bend width. Leave a longer
    // written hold ringing at the destination.
    const moving = notes.filter(n => n.slideTo || n.bend)
    let arrival = 0
    if (moving.length) {
      const span = Math.min(sustain, ...moving.map(n => length(n, e)))
      if (performanceProfile.interpret) {
        const start = Math.min(140, span * 0.16)
        const travel = Math.max(...moving.map(n => Math.max(
          n.bend ? 95 + 45 * n.bend : 0,
          n.slideTo ? 70 + 18 * Math.abs(n.slideTo - n.fret) : 0,
        )))
        const rest: Patch = {}
        if (Object.keys(slides).length)
          rest.slides = Object.fromEntries(moving.filter(n => n.slideTo)
            .map(n => [n.string, n.fret + e.capo]))
        if (Object.keys(bends).length)
          rest.bends = Object.fromEntries(moving.filter(n => n.bend).map(n => [n.string, 0]))
        cues.push({ at: at + start, set: rest })
        arrival = start + Math.min(span * 0.34, travel)
      } else arrival = span * 0.8
      cues.push({ at: at + arrival, set: { slides, bends }, ease: 'smooth' })
    }
    const rocked = notes.filter((n) => n.vibrato || inferred)
    if (performanceProfile.interpret && rocked.length) {
      const span = Math.min(sustain, ...rocked.map((n) => length(n, e)))
      // A TAB vibrato mark gives no depth. On an exposed electric slide
      // the wrist can open up once the finger has settled. Keep double
      // stops, short slides and already bent notes under tighter control.
      const lead = e.instrument === 'electric' && notes.length === 1 &&
        !!notes[0].slideTo && !notes[0].bend && e.style === 'pick'
      const room = Math.max(0, Math.min(1, (span - arrival - 330) / 700))
      const full = inferred ??
        (e.instrument === 'electric' ? 0.37 + (lead ? 0.49 * room : 0) : 0.17)
      const rate = inferred ? phrasing.get(notes[0])?.vibratoRate ?? 5.35 : 5.35
      const wave = (amount: number, hz: number) =>
        Object.fromEntries(rocked.map((n) => [
          n.string,
          { depth: (n.bend ? Math.min(0.16, full) : full) * amount, hz },
        ]))
      if (arrival && span > arrival) {
        // The hand needs to find the target before it can rock there.
        const hold = span - arrival
        cues.push({
          at: at + arrival + Math.min(55, hold * 0.14),
          set: { vibrato: wave(lead ? 0.86 : 1, 5.2) },
        })
        if (lead && hold > 480) {
          cues.push({ at: at + arrival + 0.42 * hold, set: { vibrato: wave(1, 5.56) } })
          cues.push({ at: at + arrival + 0.8 * hold, set: { vibrato: wave(0.72, 4.98) } })
        }
      } else if (!arrival && span > 180) {
        cues.push({
          at: at + (inferred ? Math.min(240, span * 0.31) : Math.min(120, span * 0.22)),
          set: { vibrato: wave(0.55, rate - 0.65) },
        })
        cues.push({ at: at + span * 0.56, set: { vibrato: wave(1, rate) } })
        if (inferred && span > 1300)
          cues.push({ at: at + span * 0.82, set: { vibrato: wave(0.8, rate - 0.32) } })
      } else set.vibrato = wave(1, 5)
    }
    if (stroke && at + e.duration < next) {
      const actions: Action[] = attacks
        .filter((n) => n.duration === undefined)
        .map((n) => ({ type: 'mute', string: n.string }))
      if (actions.length) cues.push({ at: at + e.duration, actions })
    }
    prior = notes
  }
  cues.sort((a, b) => a.at - b.at)
  if (cues[0].at > 0) cues.unshift({ at: 0 })
  if (cues.at(-1)!.at < duration) cues.push({ at: duration })
  // Infer only after assembling the real grips and attacks, so the TAB and
  // the player see identical ringing strings, strums and passing notes.
  if (sounding.some((e) => e.inferFrom !== undefined)) {
    const changes = harmony(cues, undefined, duration, sounding)
    const byTime = new Map(cues.map((cue) => [cue.at, cue.set]))
    let change = -1
    for (const e of sounding) {
      if (e.inferFrom === undefined) continue
      while (changes[change + 1]?.at <= e.at) change++
      const active = changes[change]
      const set = byTime.get(e.at)!
      const labels =
        active && active.at >= e.inferFrom
          ? chordLabels(active.name, set.frets!, e.tuning, e.capo)
          : {}
      e.root = tonicName(labels.root ?? 'C')
      set.root = e.root
      set.roles = labels.roles ?? {}
      const home = pitchClass(e.root)
      for (const n of e.notes) {
        n.role = set.roles[n.string] ?? degreeOf(n.midi - home)
        set.roles[n.string] = n.role
      }
    }
  }
  for (const [i,e] of events.entries()) {
    const written = data.events[i]
    written.root = e.root
    written.performance = {
      version: 1,
      writtenAt: written.writtenAt ?? written.at,
      performedAt: e.at,
      timing: e.estimated ? 'estimated' : 'fixed',
      strings: Object.fromEntries(e.notes.flatMap(n => {
        const t = phrasing.get(n)
        return t ? [[n.string,t]] : []
      })),
    }
  }
  return { ...data, cues }
}

export function musicFailure(error: unknown): MusicResult {
  return {
    ok: false,
    issues: [
      error instanceof Problem
        ? error.issue
        : {
            code: 'INVALID_INPUT',
            message: error instanceof Error ? error.message : String(error),
            applied: false,
          },
    ],
  }
}

/** Pure authoring entry. No renderer, audio context or network is needed. */
export function resolveMusic(
  input: MusicInput,
  defaults: Options = {},
): MusicResult {
  try {
    const arrangement = compile(
      structuredClone(input),
      structuredClone(defaults),
    )
    return { ok: true, arrangement, issues: arrangement.issues }
  } catch (e) {
    return musicFailure(e)
  }
}

export function mapMarkers(
  a: Arrangement,
  labels: GuitarState['labels'],
  octaves = false,
  spelling: GuitarState['spelling'] = 'degree',
) {
  const name = (n: ResolvedNote) => {
    const note = spell(n.midi, a.events[0].root, n.role, spelling)
    return octaves ? note : note.replace(/-?\d+$/, '')
  }
  if (labels === 'none' || !a.map.length) return []
  const capo = a.events[0].capo
  const fingers = new Map<string, Finger>()
  if (labels === 'finger')
    for (const { notes } of a.events)
      for (const n of notes)
        if (n.finger) fingers.set(n.string + ':' + n.fret, n.finger)
  return a.map.map((n) => ({
    string: n.string,
    fret: n.fret ? n.fret + capo : 0,
    text:
      labels === 'note'
        ? name(n)
        : labels === 'finger'
          ? n.fret
            ? String(fingers.get(n.string + ':' + n.fret) ?? '·')
            : 'O'
          : n.role,
    ghost: true,
    hideOnNote: true,
    layer: 'scale',
  }))
}
