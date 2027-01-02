import { degreeOf } from '../site/harmony.js'
import { fingering, planFingerings } from './fingering.ts'
import { finish } from './turns.ts'
import { padLoad, type Excitation } from './touch.ts'
import {
  digits,
  validateControl,
  tweenControl,
  smooth,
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
export type Marker = Address &
  Layer & { text: string; follow?: boolean; hideOnNote?: boolean }
export type Callout = Layer & { part: string; text: string; offset?: Point }
export type Finger = 1 | 2 | 3 | 4 | 'T'
export type Action = {
  velocity?: number
  duration?: number
  player?: Digit | 'pick'
  /** Hold the pick with thumb and index while the outer fingers pluck. */
  hybrid?: boolean
  direction?: 'up' | 'down'
} & (
  | {
      type: 'pluck' | 'dead' | 'hammer' | 'pull' | 'harmonic' | 'palmMute'
      string: number
    }
  | {
      type: 'strum'
      spread?: number
      strings?: number[]
      /** Per-string overrides. Stops are milliseconds from the start of the stroke. */
      velocities?: Record<number, number>
      stops?: Record<number, number>
      /** Sound of individual strings within the same continuous stroke. */
      articulations?: Record<number, 'dead' | 'harmonic'>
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
  /** Keep every active contact in range unless the caller requests a crop. */
  autoFit?: boolean
  range: [number, number]
  horizontal: boolean
  zoom: number
  /** Bank of the view around its optical axis, in radians. */
  roll?: number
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
  /** Whose lamp and room the guitar stands in. 'auto' changes them when hands come in,
   * and 'player' keeps the player's, whoever is in the picture. */
  lighting: 'auto' | 'player'
  /** Labels are discs on the neck. Hands cover them on the 'board', or they shine
   * 'through'. 'flat' ones lie over the picture, as they do where there is no 3D. */
  labelStyle: 'through' | 'board' | 'flat'
  /** 'strings', 'frets', 'guitar', 'notes', 'markers', 'guides', 'callouts' or a name of
   * your own. The hands are in `hands` and the player is in `rig.body`. */
  hiddenLayers: string[]
  callouts: Callout[]
  vibrato: Record<number, Vibrato>
  roles: Record<string, string>
  labels: 'interval' | 'note' | 'none' | 'finger' | 'all'
  /** Whether the name of a note says its octave too, as in G3. */
  octaves: boolean
  bends: Record<number, number>
  slides: Record<number, number>
  markers: Marker[]
  guides: Guide[]
  parts: Record<string, Treatment>
  solo: string | null
  camera: Camera
}
export type Patch = Partial<Omit<GuitarState, 'camera' | 'root' | 'tuning'>> & {
  tuning?: readonly number[]
  root?: number | string
  camera?: Partial<Camera>
}
export type Cue = {
  /** Explicit rest. Does not damp ringing strings. */
  rest?: boolean
  ease?: 'linear' | 'smooth' | 'in' | 'out'
  at: number
  set?: Patch
  /** Silent strings under a continuing index barre. No additional pitches. */
  restIndex?: number[]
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
  lighting: 'auto',
  labelStyle: 'board',
  hiddenLayers: [],
  callouts: [],
  vibrato: {},
  roles: {},
  labels: 'interval',
  octaves: false,
  bends: {},
  slides: {},
  markers: [],
  guides: [],
  parts: {},
  solo: null,
  camera: {
    range: [3, 7],
    autoFit: true,
    horizontal: false,
    zoom: 1,
    orbit: null,
    roll: 0,
    target: null,
    light: 0,
    whole: false,
  },
})
export function fromCell(cell: Cell): Patch {
  return cellForTuning(cell, cell.tuning ?? tuning)
}
export function cellForTuning(cell: Cell, open: readonly number[]): Patch {
  const authored = cell.tuning ?? tuning
  // Preserve enharmonic degrees only on strings that still play those pitches.
  const notes = cell.notes.filter(
    ({ s }) => (open[6 - s] - authored[6 - s]) % 12 === 0,
  )

  return {
    frets: [...cell.frets],
    root: cell.tonic ?? cell.root,
    roles: Object.fromEntries(notes.map((n) => [n.s, n.role])),
    bends: {},
    slides: {},
    guides: [],
    markers: [],
    camera: { range: [...cell.range], target: null, autoFit: true },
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
  return applyPatch(state, patch, specs, true)
}
function applyPatch(
  state: GuitarState,
  patch: Patch,
  specs: Record<Kind, Spec>,
  planSingle: boolean,
): GuitarState {
  object(patch, 'patch', Object.keys(state))
  if ('camera' in patch)
    object(patch.camera, 'camera', Object.keys(state.camera))
  const raw = structuredClone(patch)
  if ('tuning' in raw) valid(Array.isArray(raw.tuning), 'tuning')
  const next = {
    ...state,
    ...('frets' in raw
      ? { bends: {}, slides: {}, roles: {}, vibrato: {}, fingers: {} }
      : 'root' in raw || 'tuning' in raw || 'capo' in raw
        ? { roles: {} }
        : {}),
    ...raw,
    tuning: raw.tuning ? [...raw.tuning] : state.tuning,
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
  if (raw.camera?.range && raw.camera.autoFit === undefined) cam.autoFit = false
  valid(typeof cam.autoFit === 'boolean', 'camera.autoFit')
  if (
    (raw.frets ||
      raw.capo !== undefined ||
      raw.camera?.autoFit ||
      raw.instrument) &&
    cam.autoFit &&
    !raw.camera?.range &&
    !cam.target &&
    !cam.whole
  ) {
    const points = next.frets
      .filter((n): n is number => n !== null)
      .map((n) => n || next.capo)
    if (
      points.length &&
      (cam.range[1] > spec.frets ||
        points.some((f) => f < cam.range[0] || f > cam.range[1]))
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
  valid(['auto', 'player'].includes(next.lighting), 'lighting')
  valid(['through', 'board', 'flat'].includes(next.labelStyle), 'labelStyle')
  valid(
    ['interval', 'note', 'none', 'finger', 'all'].includes(next.labels),
    'labels',
  )
  valid(typeof next.octaves === 'boolean', 'octaves')
  if ('rig' in raw) validateControl('rig', next.rig)
  if ('physics' in raw) validateControl('physics', next.physics)
  object(next.fingers, 'fingers', strings)
  for (const n of Object.values(next.fingers))
    valid([1, 2, 3, 4, 'T'].includes(n), 'finger')
  // Keep arbitrary diagram-only shapes legal. Physically impossible grips
  // can be rejected explicitly with planFingerings before publishing a lesson.
  if (
    planSingle &&
    raw.frets &&
    next.hands !== 'off' &&
    next.frets.some((f, i) => f && f > next.capo && !next.fingers[6 - i])
  ) {
    try {
      next.fingers = planFingerings([next])[0]
    } catch (e) {
      if (!(e instanceof RangeError)) throw e
    }
  }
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
  if (cam.roll !== undefined)
    num(cam.roll, -Math.PI * 8, Math.PI * 8, 'camera.roll')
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
    if (m.hideOnNote !== undefined)
      valid(typeof m.hideOnNote === 'boolean', 'hideOnNote')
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
      (nearest === midi ? st.roles[s] : lowered) ?? degreeOf(nearest - st.root)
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
export function touchAt(
  st: GuitarState,
  s: number,
  velocity: number,
  technique: string,
  direction?: Action['direction'],
  player?: Action['player'],
  speed?: number,
  hybrid?: boolean,
): Excitation {
  const i = 6 - s
  const fret = st.slides[s] ?? (st.frets[i] || st.capo)
  const finger = st.fingers[s]
  const digit =
    finger && fret > st.capo ? digits[finger === 'T' ? 0 : finger] : undefined
  const { pressure, contact } = padLoad(digit, st.rig)
  const actual = contact === 'hover' ? st.capo : fret
  return {
    kind: st.instrument,
    openPitches: st.tuning.map((n) => n + st.capo),
    string: s,
    fret: actual,
    hz:
      440 *
      2 **
        ((st.tuning[i] +
          actual +
          (contact === 'hover' ? 0 : (st.bends[s] ?? 0)) -
          69) /
          12),
    contact:
      technique === 'dead'
        ? 'touch'
        : technique === 'harmonic'
          ? 'harmonic'
          : contact,
    pressure,
    velocity,
    technique,
    direction,
    player: player ?? st.rig.plectrum?.player,
    hybrid: st.rig.plectrum?.hybrid ?? hybrid,
    distance: st.rig.plectrum?.distance,
    depth: st.rig.plectrum?.depth,
    resonance: st.physics.resonance,
    damping: st.physics.strings?.[s]?.damping,
    speed,
  }
}
/** Sample immutable cumulative steps. All cues are validated before use.
 * Between cues, only continuous controls interpolate. Frets/labels step. */
export const timeline = (...args: Parameters<typeof timing>) =>
  finish(timing(...args))
/** The same in steps, one for every grip that has to be tried on the hand. */
export function* timing(
  base: GuitarState,
  cues: readonly Cue[],
  specs: Record<Kind, Spec>,
) {
  valid(Array.isArray(cues) && cues.length, 'timeline')
  let last = -1,
    current = base
  const writes = new Map<number, Patch>()
  const keys = cues.map((cue: Cue) => {
    object(cue, 'cue', ['at', 'set', 'actions', 'caption', 'ease', 'restIndex', 'rest'])
    const { at, set = {}, actions = [], caption } = cue
    valid(caption === undefined || typeof caption === 'string', 'caption')
    valid(Array.isArray(actions), 'actions')
    valid(cue.rest === undefined || typeof cue.rest === 'boolean', 'rest')
    valid(Number.isFinite(at) && at >= 0 && at > last, 'cue time')
    last = at
    writes.set(at, set)
    // Plan the phrase once after all authored constraints are known.
    const prior = current
    current = applyPatch(current, set, specs, false)
    let barre: { fret: number; strings: number[] } | undefined
    if (cue.restIndex !== undefined) {
      const strings = cue.restIndex
      valid(
        set.frets &&
          Array.isArray(strings) &&
          strings.length > 0 &&
          strings.length <= 5 &&
          new Set(strings).size === strings.length &&
          strings.every(
            (s) =>
              Number.isInteger(s) &&
              s >= 1 &&
              s <= 6 &&
              current.frets[6 - s] === null,
          ),
        'index support',
      )
      // During a hammer the index can be entirely silent. In that case
      // it must already be down on these strings at one common fret.
      const state = actions.some((a) => a.type === 'hammer') ? prior : current
      const on = state.frets.filter((f, i) => f && state.fingers[6 - i] === 1)
      const fret = on[0]
      valid(
        fret &&
          fret > current.capo &&
          on.every((f) => f === fret) &&
          (state === current ||
            strings.every(
              (s) => state.frets[6 - s] === fret && state.fingers[s] === 1,
            )),
        'index support',
      )
      barre = { fret: fret!, strings: [...strings] }
    }
    const ease = cue.ease ?? 'linear'
    valid(['smooth', 'linear', 'in', 'out'].includes(ease), 'ease')
    return {
      at,
      ease,
      state: current,
      ...(barre && { barre }),
      ...(cue.rest && { rest: true }),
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
  // A hidden hand still supplies the sheet and guide with its assignments.
  const grips = keys.filter((k) => writes.get(k.at)?.frets)
  if (
    grips.some(
      (k) =>
        k.state.frets.some(
          (f, i) =>
            f && f > k.state.capo && !writes.get(k.at)?.fingers?.[6 - i],
        ),
    )
  ) {
    try {
      const plans = yield* fingering(
        grips.map((k) => ({
          instrument: k.state.instrument,
          frets: k.state.frets,
          capo: k.state.capo,
          fingers: writes.get(k.at)?.fingers,
        })),
      )
      // Apply a plan to inherited frames up to the next written grip.
      const replacements = new Map(
        grips.map((k, i) => [k.state.fingers, plans[i]]),
      )
      for (const k of keys) {
        const fingers = replacements.get(k.state.fingers)
        if (fingers) k.state = { ...k.state, fingers }
      }
    } catch (e) {
      if (!(e instanceof RangeError)) throw e
      // Keep an unplayable diagram from disabling inference on all
      // neighbouring grips. Explicitly authored assignments are retained.
      const individual = new Map<
        GuitarState['fingers'],
        GuitarState['fingers']
      >()
      for (const k of grips) {
        const st = k.state
        if (
          !st.frets.some((f, i) => f && f > st.capo && !st.fingers[6 - i])
        )
          continue
        try {
          individual.set(st.fingers, (yield* fingering([st]))[0])
        } catch (fault) {
          if (!(fault instanceof RangeError)) throw fault
        }
      }
      for (const k of keys) {
        const fingers = individual.get(k.state.fingers)
        if (fingers) k.state = { ...k.state, fingers }
      }
    }
  }
  // Store the preceding and following authored keys at each step. A caption
  // or a camera move must never become a control point on a string curve.
  function track(
    written: (patch: Patch, state: GuitarState, prev: GuitarState) => boolean,
  ) {
    let left = 0,
      right = -1
    const slots = keys.map(({ at, state }, i) => {
      const authored = !i || written(writes.get(at)!, state, keys[i - 1].state)
      if (authored) left = i
      return { left, right }
    })
    for (let i = slots.length - 1; i >= 0; i--) {
      slots[i].right = right
      if (slots[i].left === i) right = i
    }
    return (i: number, ms: number) => {
      const slot = slots[i]
      const a = keys[slot.left],
        b = keys[slot.right]
      if (!b) return { a: a.state, b: a.state, t: 0 }
      const u = (ms - a.at) / (b.at - a.at)
      const t =
        b.ease === 'smooth'
          ? u * u * (3 - 2 * u)
          : b.ease === 'in'
            ? u * u
            : b.ease === 'out'
              ? u * (2 - u)
              : u
      return { a: a.state, b: b.state, t, patch: writes.get(b.at) }
    }
  }
  const strings = Array.from({ length: 6 }, (_, i) => {
    const segment = (state: GuitarState, prev: GuitarState) =>
      state.instrument !== prev.instrument ||
      state.capo !== prev.capo ||
      state.tuning[i] !== prev.tuning[i] ||
      state.frets[i] !== prev.frets[i]
    const curve = (key: 'slides' | 'bends') =>
      track(
        (p, st, prev) =>
          segment(st, prev) ||
          !!p.frets ||
          !!(p[key] && (6 - i in p[key]! || 6 - i in prev[key])),
      )
    return { bend: curve('bends'), slide: curve('slides'), segment }
  })
  // One pressure cycle belongs to the fretting contact. Phase survives
  // changes in width and rate, and seeking samples that same cycle.
  type Rock = {
    at: number
    contact: { start: number; end: number; rebound: number }
    phase: number
    hz: number
    from: number
    to: number
  }
  const swing = ({ at, from, to }: Rock, ms: number) =>
    from + (to - from) * smooth((ms - at) / 120)
  const phase = (r: Rock, ms: number) => r.phase + ((ms - r.at) / 1000) * r.hz
  const rocks = strings.map(({ segment }, j) => {
    let now: Rock | undefined
    let bentAt = 0, releasedAt = 0, rebound = 0
    return keys.map(({ at, state, actions }, i) => {
      const s = 6 - j
      const v = state.vibrato[s]
      const prev = keys[i - 1]?.state
      const reset = !prev || segment(state, prev) ||
        actions.some(a => a.type === 'strum'
          ? !a.strings || a.strings.includes(s)
          : a.string === s || (a.type === 'mute' && !a.string))
      if (now && (!v || reset)) {
        now.contact.end = at
        now = undefined
      }
      // A quick return from a bend leaves the wrist moving. Only a
      // continuous contact can use this impulse. Track authored pressure
      // keys, never the number of frames or unrelated camera cues.
      const held = !reset && state.fingers[s] === prev.fingers[s]
      const bend = state.bends[s] ?? 0
      if (!held || bend) rebound = 0
      if (!held || writes.get(at)?.bends?.[s] !== undefined) {
        const drop = held ? prev.bends[s] ?? 0 : 0
        if (drop > 0 && !bend) {
          releasedAt = at
          rebound = Math.min(1, drop) * smooth((400 - (at - bentAt)) / 230)
        }
        bentAt = at
      }
      if (!v) return undefined
      const to = Math.sqrt(v.depth)
      const carry = rebound * smooth(1 - (at - releasedAt) / 180)
      rebound = 0
      if (now && to === now.to && v.hz === now.hz) return now
      return (now = {
        at,
        contact: now?.contact ?? { start: at, end: last, rebound: carry },
        phase: now ? phase(now, at) : 0,
        hz: v.hz,
        from: now ? swing(now, at) : to * carry,
        to,
      })
    })
  })
  // A lateral rock can only sharpen a resting string. Return to the
  // fret between excursions. A fresh attack builds into the movement,
  // while the first excursion after a quick bend release is the widest.
  // At an already bent target the finger can relax and pull back up.
  const rocked = (r: Rock, ms: number, bend: number) => {
    const { start, end, rebound } = r.contact
    if (ms >= end) return 0
    const span = end - start
    const grow = smooth((ms - start) / Math.min(450, span * 0.64))
    const release = smooth((end - ms) / Math.min(92, span * 0.25))
    // The wrist loads against the string and returns under tension.
    // Let the pad dwell near the high point as the stroke opens up.
    // Each cycle still reaches the written depth and returns to the
    // original pitch at the specified rate, including on random seeks.
    const theta = 2 * Math.PI * phase(r, ms)
    const travel = theta + (0.06 + 0.19 * grow) * Math.sin(theta) -
      0.095 * (1 - Math.cos(2 * theta))
    const u = (1 - Math.cos(travel)) / 2
    const depth = swing(r, ms) ** 2
    // Cross smoothly through a written release into a straight note.
    const relax = smooth(bend / Math.max(0.01, depth))
    const width = (1 - relax) * depth - relax * Math.min(depth, bend)
    const fresh = 0.42 + 0.58 * grow
    const returning = 1 - 0.42 * smooth((phase(r, ms) - 0.5) / 3.5)
    const effort = fresh + rebound * (returning - fresh)
    // Pitch is quadratic in lateral travel. Taper displacement so the finger
    // reaches rest without a jump in velocity at an arbitrary cutoff.
    return width * effort * release ** 2 * u ** (bend ? 2.95 : 2.35)
  }
  const cameraTracks = (
    ['zoom', 'light', 'orbit', 'target', 'roll'] as const
  ).map((k) => [k, track((p) => !!p.camera && k in p.camera)] as const)
  const rigTrack = track((p) => !!p.rig),
    physicsTrack = track((p) => !!p.physics)
  const partTrack = track((p) => !!p.parts || !!p.instrument)
  function stepAt(ms: number) {
    num(ms, 0, Number.MAX_VALUE, 'time')
    let lo = 0,
      hi = keys.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (keys[mid].at <= ms) lo = mid + 1
      else hi = mid
    }
    return lo - 1
  }
  function rawSample(step: number, ms: number) {
    const a = keys[step].state
    if (step === keys.length - 1) return a
    const camera = { ...a.camera }
    for (const [field, sampleTrack] of cameraTracks) {
      const { a: from, b: to, t } = sampleTrack(step, ms)
      const x = field === 'roll' ? (from.camera.roll ?? 0) : from.camera[field],
        y = field === 'roll' ? (to.camera.roll ?? 0) : to.camera[field]
      if (x !== null && y !== null)
        Object.assign(camera, { [field]: tweenControl(x, y, t) })
    }
    const bends = { ...a.bends },
      slides = { ...a.slides }
    for (let j = 0; j < 6; j++) {
      const f = a.frets[j],
        s = 6 - j
      if (!f) continue
      const { bend, slide, segment } = strings[j]
      for (const [key, source, output, rest] of [
        ['bends', bend, bends, 0],
        ['slides', slide, slides, f],
      ] as const) {
        const { a: from, b: to, t, patch } = source(step, ms)
        // A fresh grip resets the curve at its attack. Do not glide
        // backwards into a repeated fret unless a return was written.
        if (patch?.frets && !patch[key]) continue
        if (segment(from, to) || !(s in from[key] || s in to[key])) continue
        const x = from[key][s] ?? rest
        output[s] = x + ((to[key][s] ?? rest) - x) * t
      }
    }
    const rig = rigTrack(step, ms),
      physics = physicsTrack(step, ms)
    const { b, t } = partTrack(step, ms)
    const lerp = (x: number, y: number) => x + (y - x) * t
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
      rig: tweenControl(rig.a.rig, rig.b.rig, rig.t),
      physics: tweenControl(physics.a.physics, physics.b.physics, physics.t),
      parts,
      camera,
      bends: { ...a.bends, ...bends },
      slides: { ...a.slides, ...slides },
    }
  }
  function sample(ms: number) {
    const step = stepAt(ms)
    const value = rawSample(step, ms)
    let bends: Record<number, number> | undefined
    rocks.forEach((rock, j) => {
      const r = rock[step],
        s = 6 - j
      if (!r || !value.frets[j]) return
      const by = rocked(r, ms, value.bends[s] ?? 0)
      if (!by) return
      bends ??= { ...value.bends }
      bends[s] = Math.min(2, (bends[s] ?? 0) + by)
    })
    return bends ? { ...value, bends } : value
  }
  return { duration: last, sample, keys }
}
