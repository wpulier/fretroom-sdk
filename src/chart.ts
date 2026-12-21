import {
  names,
  tuning,
  pitch,
  rootAt,
  voicing,
  type Sheet,
  type Spot,
} from './music.ts'

export type { Sheet, Spot, Kind, Point, Frame, Part } from './music.ts'
export type Position =
  { root: string | number; fret?: never } | { fret: number; root?: never }
export type Shape = readonly (number | null)[]
export type Cell = {
  index: number
  row: number
  column: number
  quality: string
  root: number
  rootString: number
  title: string
  tonic: string
  fret: number
  range: [number, number]
  notes: Spot[]
  frets: Shape
  /** Physical tuning used to place an adapted voicing. Omitted for standard. */
  tuning?: readonly number[]
}

export function pitchClass(input: string | number) {
  if (
    typeof input === 'number' &&
    Number.isInteger(input) &&
    input >= 0 &&
    input <= 11
  )
    return input
  if (typeof input === 'string') {
    const m = /^([A-Ga-g])([#♯♭b]?)$/.exec(input.trim())
    if (m) {
      const base = [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(m[1].toUpperCase())]
      return (base + (m[2] ? ('b♭'.includes(m[2]) ? -1 : 1) : 0) + 12) % 12
    }
  }
  throw new RangeError('Expected a pitch class 0–11 or a note such as D♭ or C#')
}
export function resolvePosition(position: Position) {
  if (
    !position ||
    typeof position !== 'object' ||
    'root' in position === 'fret' in position
  )
    throw new TypeError('Choose exactly one of root or fret')
  if ('fret' in position) {
    if (
      !Number.isInteger(position.fret) ||
      position.fret! < 2 ||
      position.fret! > 13
    )
      throw new RangeError('Root fret must be 2–13')
    return { fret: position.fret! } as const
  }
  return { root: pitchClass(position.root) } as const
}
export function checkShape(frets: Shape, limit: number) {
  if (
    !Array.isArray(frets) ||
    frets.length !== 6 ||
    Array.from(frets).some(
      (f) => f !== null && (!Number.isInteger(f) || f < 0 || f > limit),
    )
  )
    throw new RangeError(
      'Use six frets from 0 to ' +
        limit +
        ' or null for muted strings, low E first',
    )
}
const text = (x: unknown) =>
  typeof x === 'string' && x.trim().length > 0 && x.length <= 90
/** Validate once and index the chart by its own dimensions. Every position
 * must fit the shortest supported neck. No UI or renderer dependency. */
export function compileSheet(input: Sheet, maxFret = 20) {
  const s = structuredClone(input)
  if (
    !s ||
    s.mode !== 'comparison' ||
    s.version !== 1 ||
    !text(s.title) ||
    !Array.isArray(s.requires) ||
    !Array.isArray(s.rows) ||
    !s.rows.length ||
    new Set(s.rows).size !== s.rows.length ||
    !s.rows.every((x) => Number.isInteger(x) && x >= 1 && x <= 6) ||
    !Array.isArray(s.columns) ||
    !s.columns.length ||
    !s.columns.every(text) ||
    new Set(s.columns).size !== s.columns.length ||
    !Array.isArray(s.changes) ||
    s.changes.length !== s.columns.length ||
    !s.changes.every(text) ||
    !Array.isArray(s.offsets) ||
    s.offsets.length !== s.rows.length ||
    !s.roles ||
    s.roles[0] !== '1'
  )
    throw new TypeError('Invalid comparison sheet')
  if (!Number.isInteger(maxFret) || maxFret < 13)
    throw new RangeError('Invalid fret count')
  const spelling = Object.entries(s.roles)
  if (
    !spelling.every(
      ([k, v]) =>
        /^(?:[0-9]|1[01])$/.test(k) &&
        typeof v === 'string' &&
        /^[♭♯]{0,2}[1-9]$/.test(v),
    ) ||
    new Set(Object.values(s.roles)).size !== spelling.length
  )
    throw new TypeError('Invalid interval names')
  const width = s.columns.length
  const count = width * s.rows.length
  const spans = s.rows.map((str, r) => {
    const shapes = s.offsets[r]
    if (!Array.isArray(shapes) || shapes.length !== width)
      throw Error('Missing shapes on row ' + r)
    let min = 0,
      max = 0
    for (let c = 0; c < width; c++) {
      const shape = shapes[c]
      if (!Array.isArray(shape) || shape.length !== 6 || shape[6 - str] !== 0)
        throw Error('Missing root or string at ' + r + ':' + c)
      for (const n of shape) {
        if (n === null) continue
        if (!Number.isInteger(n) || n < -1 || n + 13 > maxFret)
          throw RangeError('Unreachable fret offset at ' + r + ':' + c)
        min = Math.min(min, n)
        max = Math.max(max, n)
      }
      const notes = voicing(s, r, c, 2)
      if (notes.some((x) => !x.role))
        throw Error('Missing interval at ' + r + ':' + c)
      const formula = (list: Spot[]) =>
        Array.from(new Set(list.map((n) => n.role)))
          .sort()
          .join(',')
      if (r && formula(notes) !== formula(voicing(s, 0, c, 2)))
        throw Error('Inconsistent chord on row ' + r + ', column ' + c)
    }
    return [min, Math.max(max, min + 2)]
  })
  function cell(index: number, position: Position): Cell {
    if (!Number.isInteger(index) || index < 0 || index >= count)
      throw RangeError('Unknown chord index ' + index)
    const pos = resolvePosition(position),
      row = Math.floor(index / width),
      column = index % width
    const rootString = s.rows[row],
      fret = pos.fret ?? rootAt(rootString, pos.root!)
    const root = pitch(rootString, fret) % 12,
      quality = s.columns[column]
    const notes = voicing(s, row, column, fret)
    const tonic =
      typeof position.root === 'string' ? tonicName(position.root) : names[root]
    return {
      index,
      row,
      column,
      quality,
      rootString,
      fret,
      root,
      tonic,
      title: tonic + quality,
      range: [fret + spans[row][0], fret + spans[row][1]],
      notes,
      frets: s.offsets[row][column].map((n) => (n === null ? null : n + fret)),
    }
  }
  return {
    width,
    count,
    cell,
    chord: (root: string | number, quality: string, rootString = s.rows[0]) => {
      const row = s.rows.indexOf(rootString),
        col = s.columns.indexOf(quality)
      if (row < 0 || col < 0)
        throw RangeError('Unknown chord quality or root string')
      return cell(row * width + col, { root })
    },
    cells: (position: Position) =>
      Array.from({ length: count }, (_, i) => cell(i, position)),
    definition: () => structuredClone(s),
  }
}
export type Chart = ReturnType<typeof compileSheet>

export function tonicName(root: number | string) {
  const pc = pitchClass(root)
  if (typeof root === 'number') return names[pc]
  const s = root.trim()
  return s[0].toUpperCase() + s.slice(1).replace('b', '♭').replace('#', '♯')
}
export function checkSetup(open: readonly number[], capo: number) {
  if (
    !Array.isArray(open) ||
    open.length !== 6 ||
    Array.from(open).some(
      (v, i) => !Number.isInteger(v) || Math.abs(v - tuning[i]) > 12,
    )
  )
    throw RangeError('Use six open MIDI pitches within an octave of standard')
  if (!Number.isInteger(capo) || capo < 0 || capo > 12)
    throw RangeError('Capo must be a fret from 0 to 12')
}
/** Keep concert pitch and string identity. Shift the entire voicing by octaves if necessary. */
export function adaptCell(
  cell: Cell,
  open: readonly number[] = tuning,
  capo = 0,
  maxFret = 20,
): Cell {
  checkSetup(open, capo)
  const offsets = cell.notes.map(
    (n) => n.f + (cell.tuning ?? tuning)[6 - n.s] - open[6 - n.s],
  )
  const shift = [0, 12, -12, 24, -24].find((k) =>
    offsets.every((f) => f + k >= capo && f + k <= maxFret),
  )
  if (shift === undefined)
    throw RangeError('No complete voicing fits above this capo')
  const notes = cell.notes.map((n, i) => ({ ...n, f: offsets[i] + shift }))
  const frets = Array<number | null>(6).fill(null)
  for (const n of notes) frets[6 - n.s] = n.f
  const positions = notes.map((n) => n.f)
  const fret = frets[6 - cell.rootString]!
  return {
    ...cell,
    tuning: [...open],
    fret,
    frets,
    notes,
    range: [
      Math.max(capo, Math.min(...positions, fret - 1)),
      Math.min(maxFret, Math.max(...positions, fret + 2)),
    ],
  }
}
