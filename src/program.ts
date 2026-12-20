import {
  validateControl,
  tweenControl,
  type RigControls,
  type Physics,
  type Digit,
} from './performance.ts'
import {
  checkShape,
  checkSetup,
  tonicName,
  pitchClass,
  type Cell,
  type Shape,
} from './chart.ts'
import {
  spell,
  tuning,
  pitch,
  type Kind,
  type Spec,
  type Point,
} from './music.ts'
export type Address = { string: number; fret: number }
export type Layer = { layer?: string; color?: string; ghost?: boolean }
export type Marker = Address & Layer & { text: string; follow?: boolean }
export type Callout = Layer & { part: string; text: string; offset?: Point }
export type Finger = 1 | 2 | 3 | 4 | 'T'
export type Action = {
  velocity?: number
  duration?: number
  player?: Digit | 'pick'
  direction?: 'up' | 'down'
} & (
  | { type: 'pluck' | 'hammer' | 'pull' | 'harmonic'; string: number }
  | {
      type: 'strum'
      spread?: number
      strings?: number[]
    }
  | { type: 'mute'; string?: number }
)
export type Vibrato = { depth: number; hz: number }

export type Guide = Layer & {
  from: Address
  to: Address
  kind: 'barre' | 'arrow' | 'region' | 'path'
  color?: string
}
export type Treatment = {
  hidden?: boolean
  lit?: boolean
  ghost?: boolean
  tint?: string
  gloss?: number
  value?: number
}
export type Camera = {
  range: [number, number]
  horizontal: boolean
  zoom: number
  orbit: [number, number] | null
  target: Point | null
  light: number
  whole: boolean
}
export type GuitarState = {
  rig: RigControls
  physics: Physics
  instrument: Kind
  frets: Shape
  root: number
  tonic: string
  tuning: number[]
  capo: number
  spelling: 'degree' | 'sharp' | 'flat'
  quality: 'study' | 'studio'
  fingers: Record<number, Finger>
  hands: 'off' | 'fret' | 'pick' | 'both'
  hiddenLayers: string[]
  callouts: Callout[]
  vibrato: Record<number, Vibrato>
  roles: Record<string, string>
  labels: 'interval' | 'note' | 'none' | 'finger' | 'all'
  bends: Record<number, number>
  slides: Record<number, number>
  markers: Marker[]
  guides: Guide[]
  parts: Record<string, Treatment>
  solo: string | null
  camera: Camera
}
export type Patch = Partial<Omit<GuitarState, 'camera' | 'root'>> & {
  root?: number | string
  camera?: Partial<Camera>
}
export type Cue = {
  ease?: 'linear' | 'smooth' | 'in' | 'out'
  at: number
  set?: Patch
  actions?: Action[]
  caption?: string
}
export const initial = (): GuitarState => ({
  instrument: 'acoustic',
  rig: {},
  physics: {},
  frets: [null, null, null, null, null, null],
  root: 0,
  tonic: 'C',
  tuning: [...tuning],
  capo: 0,
  quality: 'study',
  spelling: 'degree',
  fingers: {},
  hands: 'off',
  hiddenLayers: [],
  callouts: [],
  vibrato: {},
  roles: {},
  labels: 'interval',
  bends: {},
  slides: {},
  markers: [],
  guides: [],
  parts: {},
  solo: null,
  camera: {
    range: [3, 7],
    horizontal: false,
    zoom: 1,
    orbit: null,
    target: null,
    light: 0,
    whole: false,
  },
})
export function fromCell(cell: Cell): Patch {
  return {
    frets: [...cell.frets],
    root: cell.tonic ?? cell.root,
    roles: Object.fromEntries(cell.notes.map((n) => [n.s, n.role])),
    bends: {},
    slides: {},
    guides: [],
    markers: [],
    camera: { range: [...cell.range], target: null },
  }
}
const strings = ['1', '2', '3', '4', '5', '6']
function valid(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new RangeError('Invalid ' + reason)
}
function object(value: unknown, key: string, allowed?: string[]) {
  valid(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype,
    key,
  )
  if (allowed)
    for (const field of Object.keys(value))
      valid(allowed.includes(field), key + '.' + field)
}
function num(n: number, a: number, b: number, k: string, integer = false) {
  valid(
    Number.isFinite(n) && n >= a && n <= b && (!integer || Number.isInteger(n)),
    k,
  )
}
function tuple(x: number[], n: number, field: string) {
  valid(
    Array.isArray(x) && x.length === n && Array.from(x).every(Number.isFinite),
    field,
  )
}
const color = (v: unknown) =>
  valid(
    v === undefined || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)),
    'hex color',
  )
const label = (v: unknown) =>
  valid(typeof v === 'string' && v.length > 0 && v.length <= 24, 'marker label')
export function checkAddress(p: Address, spec: Spec) {
  num(p.string, 1, 6, 'string', true)
  num(p.fret, 0, spec.frets, 'fret', true)
}
export function patchState(
  state: GuitarState,
  patch: Patch,
  specs: Record<Kind, Spec>,
): GuitarState {
  object(patch, 'patch', Object.keys(state))
  if ('camera' in patch)
    object(patch.camera, 'camera', Object.keys(state.camera))
  const raw = structuredClone(patch)
  const next = {
    ...state,
    ...('frets' in raw
      ? { bends: {}, slides: {}, roles: {}, vibrato: {}, fingers: {} }
      : 'root' in raw || 'tuning' in raw || 'capo' in raw
        ? { roles: {} }
        : {}),
    ...raw,
    tonic: raw.tonic ?? ('root' in raw ? tonicName(raw.root!) : state.tonic),
    root: 'root' in raw ? pitchClass(raw.root!) : state.root,
    camera: { ...state.camera, ...raw.camera },
  }
  valid(
    next.instrument === 'acoustic' || next.instrument === 'electric',
    'instrument',
  )
  const spec = specs[next.instrument],
    cam = next.camera
  checkShape(next.frets, spec.frets)
  if (raw.frets && !raw.camera?.range && !cam.target) {
    const points = next.frets
      .filter((n): n is number => n !== null)
      .map((n) => n || next.capo)
    if (
      points.length &&
      points.every((f) => f < cam.range[0] || f > cam.range[1])
    )
      cam.range = [
        Math.max(0, Math.min(...points) - 1),
        Math.min(spec.frets, Math.max(...points) + 2),
      ]
  }
  checkSetup(next.tuning, next.capo)
  valid(
    pitchClass(next.tonic) === next.root && typeof next.tonic === 'string',
    'tonic',
  )
  valid(
    next.frets.every((f) => !f || f >= next.capo),
    'fret below capo',
  )
  valid(['degree', 'sharp', 'flat'].includes(next.spelling), 'spelling')
  valid(['study', 'studio'].includes(next.quality), 'quality')
  valid(['off', 'fret', 'pick', 'both'].includes(next.hands), 'hands')
  valid(
    ['interval', 'note', 'none', 'finger', 'all'].includes(next.labels),
    'labels',
  )
  if ('rig' in raw) validateControl('rig', next.rig)
  if ('physics' in raw) validateControl('physics', next.physics)
  object(next.fingers, 'fingers', strings)
  for (const n of Object.values(next.fingers))
    valid([1, 2, 3, 4, 'T'].includes(n), 'finger')
  object(next.vibrato, 'vibrato', strings)
  for (const [s, v] of Object.entries(next.vibrato)) {
    valid(Number(next.frets[6 - Number(s)]) > next.capo, 'vibrato contact')
    num(v.hz, 0.1, 18, 'vibrato rate')
    num(v.depth, 0, 2, 'vibrato depth')
  }
  valid(
    Array.isArray(next.hiddenLayers) && Array.isArray(next.callouts),
    'layers',
  )
  next.hiddenLayers.forEach(label)
  for (const c of next.callouts) {
    valid(Object.hasOwn(spec.parts, c.part), 'callout target')
    if (c.offset) tuple(c.offset, 3, 'callout offset')
    label(c.text)
    color(c.color)
  }
  object(next.bends, 'bends', strings)
  object(next.slides, 'slides', strings)
  object(next.roles, 'roles', strings)
  for (const role of Object.values(next.roles)) label(role)
  for (const [s, n] of Object.entries(next.bends)) {
    num(n, 0, 2, 'bend')
    valid(
      !n || Number(next.frets[6 - Number(s)]) > next.capo,
      'bend on muted or open string',
    )
  }
  for (const [s, n] of Object.entries(next.slides)) {
    num(n, Math.max(1, next.capo), spec.frets, 'slide')
    valid(
      Number(next.frets[6 - Number(s)]) > next.capo,
      'slide on muted or open string',
    )
  }
  tuple(cam.range, 2, 'range')
  const [a, b] = cam.range
  num(a, 0, spec.frets, 'first fret', true)
  num(b, a, spec.frets, 'last fret', true)
  valid(typeof cam.whole === 'boolean', 'whole')
  valid(typeof cam.horizontal === 'boolean', 'horizontal')
  if (cam.orbit !== null) {
    tuple(cam.orbit, 2, 'orbit')
    num(cam.orbit[1], -1.55, 1.55, 'elevation')
  }
  if (cam.target !== null) tuple(cam.target, 3, 'target')
  num(cam.zoom, 0.08, 6, 'zoom')
  num(cam.light, -1, 1, 'light')
  valid(Array.isArray(next.markers) && Array.isArray(next.guides), 'overlays')
  for (const m of [...next.markers, ...next.guides, ...next.callouts]) {
    if (m.layer !== undefined) label(m.layer)
    if (m.ghost !== undefined) valid(typeof m.ghost === 'boolean', 'ghost')
  }
  for (const m of next.markers) {
    if (m.follow !== undefined) valid(typeof m.follow === 'boolean', 'follow')
    checkAddress(m, spec)
    label(m.text)
    color(m.color)
  }
  for (const g of next.guides) {
    checkAddress(g.from, spec)
    checkAddress(g.to, spec)
    color(g.color)
    valid(
      ['arrow', 'region', 'path'].includes(g.kind) || g.kind === 'barre',
      'guide',
    )
    valid(g.kind !== 'barre' || g.from.fret === g.to.fret, 'barre fret')
  }
  object(next.parts, 'parts')
  valid(
    next.solo === null ||
      (typeof next.solo === 'string' && Object.hasOwn(spec.parts, next.solo)),
    'solo',
  )
  for (const [id, edit] of Object.entries(next.parts)) {
    valid(Object.hasOwn(spec.parts, id), 'part ' + id)
    object(edit, id, ['lit', 'hidden', 'ghost', 'tint', 'gloss', 'value'])
    color(edit.tint)
    for (const prop of ['hidden', 'lit', 'ghost'] as const)
      if (prop in edit) valid(typeof edit[prop] === 'boolean', prop)
    if ('gloss' in edit) num(edit.gloss!, 0, 1, 'roughness')
    if ('value' in edit) {
      const bounds = spec.parts[id].limits
      valid(bounds, 'non-movable part ' + id)
      num(edit.value!, bounds[0], bounds[1], id + ' movement')
    }
  }
  return next
}
/** Convert tuning hardware and bend travel into pitch change in cents. */
export function tuningOffset(
  scale: number,
  parts: GuitarState['parts'],
  s: number,
  fret: number,
  bend = 0,
) {
  const length = scale * 2 ** (-fret / 12)
  return (
    100 * bend +
    (parts['tuner.' + s]?.value ?? 0) * 0.66 +
    (parts.bridge?.value ?? 0) * 20 -
    1200 * Math.log2(1 + (parts['saddle.' + s]?.value ?? 0) / length)
  )
}
export function sounding(st: GuitarState, scale = 647.7) {
  const intervals = [
    '1',
    '♭2',
    '2',
    '♭3',
    '3',
    '4',
    '♭5',
    '5',
    '♭6',
    '6',
    '♭7',
    '7',
  ]
  return st.frets.flatMap((f, i) => {
    if (f === null) return []
    const s = 6 - i,
      physical = f || st.capo,
      midi = st.tuning[i] + physical,
      actual = st.slides[s] ?? physical
    const cents = tuningOffset(
      scale,
      st.parts,
      s,
      actual,
      actual - physical + (st.bends[s] ?? 0),
    )
    // Preserve the chart's spelling (e.g. a diminished seventh) at rest.
    // During motion the interval and note must describe the same pitch.
    const nearest = Math.round(midi + cents / 100)
    const lowered =
      nearest === midi - 1 && ['3', '5', '7', '♭7'].includes(st.roles[s])
        ? '♭' + st.roles[s]
        : undefined
    const role =
      (nearest === midi ? st.roles[s] : lowered) ??
      intervals[(nearest - st.root + 12) % 12]
    return [
      {
        s,
        f: physical,
        role,
        note: spell(nearest, st.tonic, role, st.spelling),
        midi,
        actual,
        cents,
        detune: cents + (midi - pitch(s, physical)) * 100,
      },
    ]
  })
}
/** Sample immutable cumulative steps. All cues are validated before use.
 * Between cues, only continuous controls interpolate. Frets/labels step. */
export function timeline(
  base: GuitarState,
  cues: readonly Cue[],
  specs: Record<Kind, Spec>,
) {
  valid(Array.isArray(cues) && cues.length, 'timeline')
  let last = -1,
    current = base
  const keys = cues.map((cue: Cue) => {
    object(cue, 'cue', ['at', 'set', 'actions', 'caption', 'ease'])
    const { at, set = {}, actions = [], caption } = cue
    valid(caption === undefined || typeof caption === 'string', 'caption')
    valid(Array.isArray(actions), 'actions')
    valid(Number.isFinite(at) && at >= 0 && at > last, 'cue time')
    last = at
    current = patchState(current, set, specs)
    const ease = cue.ease ?? 'linear'
    valid(['smooth', 'linear', 'in', 'out'].includes(ease), 'ease')
    return {
      at,
      ease,
      state: current,
      actions: structuredClone(actions),
      caption,
    }
  })
  if (keys[0].at > 0)
    keys.unshift({
      at: 0,
      ease: 'linear',
      state: base,
      actions: [],
      caption: undefined,
    })
  function rawSample(ms: number) {
    num(ms, 0, Number.MAX_VALUE, 'time')
    let lo = 0,
      hi = keys.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (keys[mid].at <= ms) lo = mid + 1
      else hi = mid
    }
    const i = lo === keys.length ? -1 : lo
    if (i < 0) return keys[keys.length - 1].state
    const left = keys[i - 1],
      right = keys[i]
    const a = left.state,
      b = right.state
    const u = (ms - left.at) / (right.at - left.at)
    const t =
      right.ease === 'smooth'
        ? u * u * (3 - 2 * u)
        : right.ease === 'in'
          ? u * u
          : right.ease === 'out'
            ? u * (2 - u)
            : u
    const lerp = (x: number, y: number) => x + (y - x) * t
    const camera = {
      ...a.camera,
      zoom: lerp(a.camera.zoom, b.camera.zoom),
      light: lerp(a.camera.light, b.camera.light),
    }
    if (a.camera.orbit && b.camera.orbit)
      camera.orbit = [
        lerp(a.camera.orbit[0], b.camera.orbit[0]),
        lerp(a.camera.orbit[1], b.camera.orbit[1]),
      ]
    if (a.camera.target && b.camera.target)
      camera.target = a.camera.target.map((x, i) =>
        lerp(x, b.camera.target![i]),
      ) as Point
    const bends: Record<number, number> = {},
      slides: Record<number, number> = {}
    if (a.instrument === b.instrument)
      for (let s = 1; s <= 6; s++) {
        const f = a.frets[6 - s]
        if (!f || b.frets[6 - s] !== f) continue
        if (s in a.bends || s in b.bends)
          bends[s] = lerp(a.bends[s] ?? 0, b.bends[s] ?? 0)
        if (s in a.slides || s in b.slides)
          slides[s] = lerp(a.slides[s] ?? f, b.slides[s] ?? f)
      }
    let parts = a.parts
    if (a.instrument === b.instrument) {
      for (const [id, next] of Object.entries(b.parts)) {
        if (next.value === undefined || a.parts[id]?.value === next.value)
          continue
        if (parts === a.parts) parts = { ...parts }
        parts[id] = {
          ...a.parts[id],
          value: lerp(a.parts[id]?.value ?? 0, next.value),
        }
      }
    }
    return {
      ...a,
      rig: tweenControl(a.rig, b.rig, t),
      physics: tweenControl(a.physics, b.physics, t),
      parts,
      camera,
      bends: { ...a.bends, ...bends },
      slides: { ...a.slides, ...slides },
    }
  }
  function sample(ms: number) {
    const value = rawSample(ms)
    if (!Object.keys(value.vibrato).length) return value
    const bends = { ...value.bends }
    for (const [k, v] of Object.entries(value.vibrato)) {
      const s = Number(k)
      bends[s] = Math.min(
        2,
        (bends[s] ?? 0) +
          (v.depth * (1 - Math.cos((ms / 1000) * 2 * Math.PI * v.hz))) / 2,
      )
    }
    return { ...value, bends }
  }
  return { duration: last, sample, keys }
}
