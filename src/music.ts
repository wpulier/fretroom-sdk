export type Kind = 'acoustic' | 'electric'
export type Spot = { s: number; f: number; role: string }
export type Point = [number, number, number]
export type Frame = {
  label: Point
  contact: Point
  along: Point
  normal: Point
  cross: Point
  pick: Point
  finger: Point | null
}
export type Part = {
  pivot: Point
  material: string
  axis?: Point
  limits?: number[]
  unit?: string
  dependencies?: string[]
}
export type Spec = {
  id: Kind
  frets: number
  scale: number
  width: [number, number]
  radius?: number
  crown?: number
  joint?: number
  tuning: number[]
  paths: { nut: Point; saddle: Point; radius: number; string: number }[]
  frames: Record<string, Frame>
  parts: Record<string, Part>
  capabilities: string[]
}
export type Cue = {
  type: 'bend' | 'slide'
  duration: number
  start: number
  peak: number
  release: number
  end: number
  zoom: number
  caption: string
}
type Lesson = { title: string; version: number; requires: string[] }
export type Exercise = Lesson & {
  mode: 'target'
  sharps?: boolean
  string: number
  from: number
  answer: number
  targets: number[]
  camera: [number, number]
  prompt: string
  retry: string
  cues: Cue[]
  locks: string[]
}
export type Sheet = Lesson & {
  mode: 'comparison'
  columns: string[]
  rows: number[]
  changes: string[]
  offsets: (number | null)[][][]
  roles: Record<string, string>
}
export const tuning = Object.freeze([40, 45, 50, 55, 59, 64])
export const names = Object.freeze('C D♭ D E♭ E F G♭ G A♭ A B♭ B'.split(' '))
export function pitch(s: number, f: number) {
  return tuning[6 - s] + f
}
export function name(n: number) {
  return names[n % 12] + (Math.floor(n / 12) - 1)
}
/** A chord degree determines the letter. The sounding pitch determines its accidental. */
export function spell(
  midi: number,
  tonic: string,
  role: string,
  preference: 'degree' | 'sharp' | 'flat' = 'degree',
) {
  const letters = 'CDEFGAB'
  const degree = Number(role.match(/\d+$/)?.[0])
  if (preference === 'flat' || (!degree && preference === 'degree'))
    return name(midi)
  if (preference === 'sharp')
    return (
      'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[midi % 12] +
      (Math.floor(midi / 12) - 1)
    )
  const letter = (letters.indexOf(tonic[0].toUpperCase()) + degree - 1) % 7
  const natural = [0, 2, 4, 5, 7, 9, 11][letter]
  const delta = ((midi - natural + 126) % 12) - 6
  if (Math.abs(delta) > 3) return name(midi)
  return (
    letters[letter] +
    (delta < 0 ? '♭' : '♯').repeat(Math.abs(delta)) +
    (Math.floor((midi - delta) / 12) - 1)
  )
}
export function distance(scale: number, n: number) {
  return scale * (1 - 2 ** (-n / 12))
}
export function rootAt(row: number, key: number) {
  return 2 + ((key + 120 - pitch(row, 2)) % 12)
}
export function voicing(sheet: Sheet, row: number, col: number, R: number) {
  const root = pitch(sheet.rows[row], R)
  return sheet.offsets[row][col].flatMap((o, i) =>
    o === null
      ? []
      : [
          {
            s: 6 - i,
            f: R + o,
            role: sheet.roles[(pitch(6 - i, R + o) - root + 120) % 12],
          },
        ],
  )
}
export function checkLesson(l: Sheet | Exercise, spec: Spec) {
  if (l.version !== 1) throw Error('Unsupported lesson version')
  for (const a of l.requires)
    if (!spec.capabilities.includes(a)) throw Error('Unsupported action ' + a)
  const exists = (s: number, f: number) => {
    if (!spec.frames[s + ':' + f]) throw Error('Missing target ' + s + ':' + f)
  }
  if (l.mode === 'target') {
    for (const f of [...l.targets, l.answer, l.from, ...l.camera])
      exists(l.string, f)
    if (
      l.from === l.answer ||
      !l.targets.includes(l.answer) ||
      new Set(l.targets).size !== l.targets.length
    )
      throw Error('Invalid answer set')
    if (l.cues.length === 0) throw Error('No cues')
    for (const c of l.cues)
      if (
        !spec.capabilities.includes(c.type) ||
        !['bend', 'slide'].includes(c.type) ||
        !(
          0 <= c.start &&
          c.start < c.peak &&
          c.peak <= c.release &&
          c.release <= c.end &&
          c.end <= c.duration
        )
      )
        throw Error('Invalid cue ' + c.type)
  } else if (l.mode === 'comparison') {
    for (let r = 0; r < l.rows.length; r++)
      for (let c = 0; c < l.columns.length; c++)
        for (let f = 2; f <= 13; f++) {
          const notes = voicing(l, r, c, f)
          if (!notes.length || notes.some((n) => !n.role))
            throw Error('Invalid voicing ' + r + ':' + c)
          notes.forEach((n) => exists(n.s, n.f))
        }
  } else throw Error('Unknown lesson')
}
export function cueState(l: Exercise, time: number) {
  let i = 0
  while (i < l.cues.length - 1 && time >= l.cues[i].duration)
    time -= l.cues[i++].duration
  const c = l.cues[i]
  const ease = (fraction: number) =>
    0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, fraction)))
  const amount =
    ease((time - c.start) / (c.peak - c.start)) *
    (time > c.release ? 1 - ease((time - c.release) / (c.end - c.release)) : 1)
  const semis = (l.answer - l.from) * amount
  return {
    i,
    c,
    time,
    semis,
    fret: l.from + (c.type === 'slide' ? semis : 0),
    bend: c.type === 'bend' ? semis : 0,
    zoom: 1 + (c.zoom - 1) * Math.sin((Math.PI * time) / c.duration) ** 2,
  }
}
export function crossed(a: number, b: number, positions: number[]) {
  const hits = positions
    .map((p, i) => ({ i, p }))
    .filter(({ p }) => (a < b ? p > a && p <= b : p < a && p >= b))
  return (a > b ? hits.reverse() : hits).map((h) => 6 - h.i)
}
