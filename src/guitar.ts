import {
  cachePlayback,
  renderScore,
  prepareMusic,
  type Audition,
  type PrepareResult,
} from './live.ts'
import { resolveMusic, type MusicInput, type MusicResult } from './authoring.ts'
import type { Score, MutableProgram } from './score.ts'
import { nextPicture } from './ahead.ts'
import { inTurns } from './turns.ts'
export * from './session.ts'
export { checkPerformance } from './live.ts'
export { resolveMusic, parseTextTab } from './authoring.ts'
export type {
  Arrangement,
  MusicInput,
  MusicResult,
  MusicIssue,
  LessonEvent,
  LessonNote,
  ResolvedNote,
  ResolvedEvent,
  Passage,
  Timing,
} from './authoring.ts'
export type {
  Audition,
  PrepareResult,
  RevisionRequest,
  Revision,
  MusicView,
  LessonPlayer,
  ChangeOptions,
} from './live.ts'
import { cachedPluckContacts } from './hands.ts'
import { fingerDirection, sweepAt, fingerRelease } from './touch.ts'
import {
  isPlayer,
  offsetForBend,
  type Playing,
  type Stroke,
  type PerformanceFrame,
} from './performance.ts'
export type {
  Physics,
  StringSettings,
  Digit,
  DigitPose,
  HandPose,
  BodyControls,
  RigControls,
  StringPose,
  HandReport,
  PerformanceFrame,
} from './performance.ts'
export {
  createLesson,
  type Lesson,
  type Progress,
  type Question,
  type Step,
} from './lesson.ts'
import {
  score,
  scoring,
  transport,
  type Program,
  type ClockState,
} from './score.ts'
import { lay, layBar, readable, roomy } from './badges.ts'
import { beside, labels, seat, settle as spread, type Seat } from './layout.ts'
import { Studio, frame, project } from './studio.ts'
import { Sound } from './sound.ts'
import { compileSheet, type Cell, type Kind, type Part } from './chart.ts'
import { type Frame, type Point, type Spec } from './music.ts'
import {
  checkAddress,
  touchAt,
  initial,
  patchState,
  sounding,
  cellForTuning,
  type Cue,
  type Address,
  type GuitarState,
  type Action,
  type Patch,
} from './program.ts'
export {
  adaptCell,
  tonicName,
  compileSheet,
  pitchClass,
  resolvePosition,
} from './chart.ts'
export type { Movement, Contact as FretContact, Strike, PerformanceTimeline } from './timeline.ts'
export type { Program, ClockState } from './score.ts'
export { spell, tuning } from './music.ts'
export { fromCell, sounding } from './program.ts'
export type {
  Cell,
  Chart,
  Shape,
  Position,
  Sheet,
  Kind,
  Frame,
  Part,
  Point,
} from './chart.ts'
export type {
  Action,
  Finger,
  Callout,
  Layer,
  Vibrato,
  Cue,
  Address,
  Camera,
  Marker,
  Guide,
  Patch,
  GuitarState,
  Treatment,
} from './program.ts'
export * from './boards.ts'
export {
  excitation,
  planPicking,
  type PickingGroup,
  voiceTone,
  sweepAt,
  type Contact,
  type Excitation,
} from './touch.ts'
export { planFingerings, type FingeringStep } from './fingering.ts'
export { tuningOffset } from './program.ts'
export {
  name,
  names,
  distance,
  pitch,
  rootAt,
  checkLesson,
  cueState,
  crossed,
} from './music.ts'
export { createMidiInput, type MidiOptions } from './midi.ts'
export const version = '3.23.0'
export type GuitarEvent =
  | { type: 'time'; clock: ClockState }
  | { type: 'position'; string: number; fret: number; midi: number }
  | { type: 'change'; state: GuitarState }
  | { type: 'pluck'; string: number; fret: number; midi: number; cents: number }
  | { type: 'muted'; string: number }
  | { type: 'marker'; string: number; fret: number; midi: number; text: string }
  | { type: 'select'; part: string | null }
  | { type: 'error'; message: string }
export type Configuration = {
  assets?: string
  /** Legacy callers load both instruments. Auto waits only for the selected base. */
  loading?: 'eager' | 'auto'
  adaptive?: boolean
  reusePose?: boolean
  gpuHands?: boolean
  audio?: boolean
  /** Web Audio latency category or seconds. Defaults to interactive for live input. */
  latencyHint?: AudioContextLatencyCategory | number
  /** Auto uses 2D when both GPU backends are unavailable. Explicit webgl2 requires a context. */
  renderer?: 'auto' | 'webgl2' | '2d'
  initial?: Patch
  input?: 'play' | 'select' | 'fret'
  /** In fret input, audition open strings until the first fret is selected. */
  openWhenEmpty?: boolean
}
export type Direction = Pick<
  Patch,
  | 'hands'
  | 'rig'
  | 'physics'
  | 'camera'
  | 'fingers'
  | 'labels'
  | 'markers'
  | 'guides'
  | 'hiddenLayers'
  | 'lighting'
  | 'callouts'
  | 'labelStyle'
  | 'octaves'
>
export type Director = (
  clock: ClockState,
  state: GuitarState,
) => Direction | void
export type PluckOptions = Pick<
  Action,
  'player' | 'hybrid' | 'velocity' | 'direction'
> & {
  /** Keep successive crossings in order, even if their samples load out of order. */
  brush?: boolean
}
export interface Guitar {
  prepare(
    input: MusicInput,
    options?: { initial?: Patch; direct?: Director; bufferLoops?: boolean },
  ): Promise<PrepareResult>
  viewport(): { width: number; height: number }
  capture(): Promise<string>
  checkView(patch: Direction, instrument: Kind): void
  audioState(): string
  audition(input: Audition): MusicResult
  readonly backend: string
  readonly chart: ReturnType<typeof compileSheet>
  performance(): PerformanceFrame
  snapshot(): GuitarState
  set(patch: Patch): void
  releaseView(property?: keyof GuitarState['camera'] | 'labels' | 'hands'): void
  /** Overlay a held note on the current program. The returned release only owns this attack. */
  liveNote(
    string: number,
    fret: number,
    velocity: number,
  ): (() => void) | undefined
  show(cell: Cell): void
  parts(): Record<string, Part>
  anchor(string: number, fret: number): Frame
  project(string: number, fret: number): [number, number]
  /** Visible strings in host pixels, measured from nut to saddle. */
  projectStrings(): { string: number; nut: number[]; saddle: number[] }[]
  pick(x: number, y: number): string | null
  subscribe(handler: (event: GuitarEvent) => void): () => void
  pluck(string: number, options?: PluckOptions): void
  strum(direction?: 'down' | 'up', spreadMs?: number): void
  stop(): void
  program(
    cues: readonly Cue[],
    direct?: Director,
    baseline?: GuitarState,
  ): Program
  /**
   * The same as `program`, worked out in small steps. A song of a minute takes a
   * second or two, and the page stays free to respond meanwhile.
   */
  prepareProgram(
    cues: readonly Cue[],
    direct?: Director,
    baseline?: GuitarState,
  ): Promise<Program>
  /** 'fret' toggles a held dot. 'select' emits position or marker for app-directed input. */
  input(mode: NonNullable<Configuration['input']>): void
  /** Pass true to sound a note even on repeated taps. Pass null to clear the string. */
  fret(string: number, fret: number | null, pluck?: boolean): void
  locate(x: number, y: number): Address | null
  projectPart(id: string, offset?: Point): [number, number] | null
  prepareQuality(kind?: Kind): Promise<void>
  prepareInstrument(kind: Kind): Promise<void>
  /** Settles once the canvas shows all of what was last asked for. */
  shown(): Promise<void>
  switchInstrument(kind: Kind): Promise<boolean>
  mute(string?: number): void
  enableAudio(): Promise<void>
  disableAudio(): void
  destroy(): void
}
const ns = 'http://www.w3.org/2000/svg'
function svg(tag: string, attrs: Record<string, number | string>) {
  const el = document.createElementNS(ns, tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
  return el
}
const palette: Record<string, string> = {
  '1': '#006f68',
  '3': '#7146a3',
  '5': '#3159b0',
  '7': '#b04316',
}

/** Mount an independent instrument into a host with a CSS width and height.
 * Enable audio explicitly, then start playback from a user gesture. */
export async function createGuitar(
  host: HTMLElement,
  config: Configuration = {},
): Promise<Guitar> {
  if (!host || typeof host.append !== 'function')
    throw new TypeError('Expected a mount element')
  if (!['auto', 'eager'].includes(config.loading ?? 'eager'))
    throw new TypeError('Invalid loading mode')
  if (!['auto', 'webgl2', '2d'].includes(config.renderer ?? 'auto'))
    throw new TypeError('Invalid renderer')
  const url = new URL(
    config.assets ?? '.',
    config.assets ? document.baseURI : import.meta.url,
  ).href.replace(/\/$/, '')
  const fetchJSON = async (path: string) => {
    const res = await fetch(url + path)
    if (!res.ok) throw Error('Unable to load ' + path)
    return res.json()
  }
  const [a, e, defaultSheet, index] = await Promise.all([
    fetchJSON('/models/acoustic.json'),
    fetchJSON('/models/electric.json'),
    fetchJSON('/chords.json'),
    config.audio ? fetchJSON('/audio/index.json') : undefined,
  ])
  const specs: Record<Kind, Spec> = { acoustic: a, electric: e }
  const chart = compileSheet(defaultSheet, Math.min(a.frets, e.frets))
  let state = patchState(initial(), config.initial ?? {}, specs)
  const engine = new Studio(
    url,
    new URLSearchParams(
      config.renderer === 'webgl2'
        ? 'gl'
        : config.renderer === '2d'
          ? 'flat'
          : '',
    ),
  )
  const automatic = config.loading === 'auto'
  engine.adaptive = config.adaptive ?? automatic
  engine.reusePose = config.reusePose !== false
  engine.compute = config.gpuHands ?? automatic
  engine.background = true
  const spec = () => specs[state.instrument]
  // How long the picture on screen lasts, in milliseconds.
  const picture = 1000 / 60
  const waves = new Map<number, number>()
  let posedStrokes: Stroke[] = []
  let travel: Pick<
    Playing,
    'transition' | 'palm' | 'arm' | 'legato' | 'places' | 'damping' | 'barre' | 'shutter'
  > = {}
  const dynamics = new Map<number, Omit<Stroke, 'age' | 'string'>>()
  const held = new Map<
    number,
    { fret: number; started: number; velocity: number }
  >()
  try {
    await engine.init(
      automatic ? [specs[state.instrument]] : [a, e],
      (config.renderer ?? 'auto') === 'auto',
      opts(),
    )
  } catch (err) {
    engine.dispose()
    throw err
  }
  const holder = document.createElement('div')
  holder.style.cssText =
    'width:100%;height:100%;position:relative;overflow:hidden;isolation:isolate;'
  const canvas = document.createElement('canvas')
  canvas.style.cssText =
    'display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:auto;touch-action:manipulation'
  canvas.setAttribute('aria-label', 'Guitar fretboard')
  const overlay = svg('svg', {
    role: 'group',
    'aria-label': 'Guitar notes',
    width: '100%',
    height: '100%',
    style: 'position:absolute;inset:0;pointer-events:none;overflow:hidden',
  })
  holder.append(canvas, overlay)
  host.append(holder)
  const listeners = new Set<(event: GuitarEvent) => void>()
  const emit = (event: GuitarEvent) => {
    for (const fn of listeners)
      try {
        fn(structuredClone(event))
      } catch (err) {
        console.error(err)
      }
  }
  let sound = index
    ? new Sound(
        index,
        () => emit({ type: 'error', message: 'Sample playback failed' }),
        url,
        config.latencyHint,
      )
    : undefined
  let destroyed = false,
    raf = 0,
    revision = 0
  function liveStrokes() {
    const now = performance.now()
    return [...waves]
      .map(([string, start]) => ({
        string,
        age: now - start,
        ...dynamics.get(string),
      }))
      .sort((a, b) => b.age - a.age)
  }
  let underlying: GuitarState | undefined,
    view: Patch = {}
  let cancelRun: (() => void) | undefined
  let input = config.input ?? 'play'
  function fret(s: number, f: number | null, pluck = false) {
    guard()
    checkAddress({ string: s, fret: f ?? 0 }, spec())
    const frets = [...state.frets]
    frets[6 - s] = f
    const { roles, fingers, slides, bends, vibrato } = structuredClone(state)
    for (const map of [roles, fingers, slides, bends, vibrato])
      Reflect.deleteProperty(map, String(s))
    set({ frets, roles, fingers, slides, bends, vibrato })
    if (f !== null && pluck) strike([s], 0)
  }
  const invalid = new Map<number, number>()
  const pending = new Map<Kind, Promise<void>>()
  const ready = new Set<Kind>()
  const failed = new Set<Kind>()
  let switching = 0
  // The studio model replaces most parts of the plain one. On a fast connection
  // wait for it, and do not prepare a picture of parts that are about to go.
  const patience = 1200
  const since = new Map<Kind, number>()
  function coming() {
    const start = since.get(state.instrument)
    return (
      start !== undefined &&
      state.quality === 'studio' &&
      performance.now() - start < patience
    )
  }
  async function loadInstrument(kind: Kind) {
    guard()
    if (kind !== 'acoustic' && kind !== 'electric')
      throw RangeError('Unknown instrument')
    if (engine.renderer && !engine.rigs.has(kind))
      await engine.loadModels([specs[kind]])
    guard()
    // Its programs are made once the page has nothing to draw.
    if (kind !== state.instrument) schedule()
  }
  async function prepareInstrument(kind: Kind) {
    const plain = loadInstrument(kind)
    // The finer parts would be asked for as soon as it comes into the picture.
    if (state.quality === 'studio' && engine.renderer && !failed.has(kind))
      void prepareQuality(kind).catch(() => {})
    await plain
  }
  async function switchInstrument(kind: Kind) {
    const token = ++switching
    await prepareInstrument(kind)
    if (token !== switching) return false
    if (state.instrument !== kind) set({ instrument: kind })
    // The change itself counts as the newest choice.
    const mine = switching
    await whole({ anew: true })
    return mine === switching
  }
  function prepareQuality(kind = state.instrument) {
    guard()
    if (!engine.renderer) return Promise.reject(Error('Studio requires 3D'))
    if (ready.has(kind)) return Promise.resolve()
    failed.delete(kind)
    const old = pending.get(kind)
    if (old) return old
    const job = loadInstrument(kind)
      .then(() => engine.loadGallery(kind))
      .then(() => {
        if (destroyed) return
        ready.add(kind)
        const detail = engine.rigs.get(kind)!.detail!
        for (const [id, part] of Object.entries(detail.parts))
          if (!specs[kind].parts[id]) specs[kind].parts[id] = part
        painted = ''
        schedule()
      })
      .finally(() => {
        pending.delete(kind)
        since.delete(kind)
        schedule()
      })
    pending.set(kind, job)
    since.set(kind, performance.now())
    setTimeout(schedule, patience)
    return job
  }
  const guard = () => {
    if (destroyed) throw Error('Guitar destroyed')
  }
  const anchor = (s: number, f: number) => {
    guard()
    checkAddress({ string: s, fret: f }, spec())
    return structuredClone(spec().frames[s + ':' + f])
  }
  function opts() {
    const c = state.camera
    const notes = sounding(state, spec().scale)
    return {
      spec: spec(),
      view: 0,
      notes,
      range: c.range,
      horizontal: c.horizontal,
      relative: false,
      whole: c.whole,
      detailed:
        state.quality === 'studio' ||
        (automatic && c.zoom >= (c.whole ? 2 : 1.3) && !engine.reducedDetail),
      fingers: state.fingers,
      hands: state.hands,
      physics: state.physics,
      rig: state.rig,
      tuning: state.tuning,
      ...travel,
      ...((held.size || waves.size) && { shutter: picture }),
      capo: state.capo,
      strokes: held.size
        ? [
            ...posedStrokes.filter((st) => !held.has(st.string)),
            ...Array.from(held, ([string, h]) => ({
              string,
              age: performance.now() - h.started,
              velocity: h.velocity,
            })),
          ].sort((a, b) => b.age - a.age)
        : posedStrokes.length
          ? posedStrokes
          : liveStrokes(),
      orbit: c.orbit ?? undefined,
      roll: c.roll,
      target: c.target ?? undefined,
      zoom: c.zoom,
      light: c.light,
      lighting: state.lighting,
      motions: notes.map((n) => ({
        s: n.s,
        fret: n.actual,
        hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
        bend: state.bends[n.s] ?? 0,
      })),
      edits: state.parts,
      solo: state.solo ?? undefined,
      without: (['strings', 'frets', 'guitar'] as const).filter((layer) =>
        state.hiddenLayers.includes(layer),
      ),
    }
  }
  function camera() {
    guard()
    if (!canvas.clientWidth || !canvas.clientHeight)
      throw Error('Guitar host needs a nonzero width and height')
    return frame(opts(), canvas.clientWidth, canvas.clientHeight)
  }
  function coords(
    cam: ReturnType<typeof frame>,
    s: number,
    f: number,
    bend = 0,
    width = canvas.clientWidth,
    height = canvas.clientHeight,
  ) {
    const lo = spec().frames[s + ':' + Math.floor(f)].label,
      hi = spec().frames[s + ':' + Math.ceil(f)].label
    const point = lo.map((n, i) => n + (hi[i] - n) * (f % 1)) as Point
    point[0] += offsetForBend(spec(), s, f, bend, state.physics, state.capo)
    return project(cam, point, width, height) as [number, number]
  }
  const off = (layer: string) => state.hiddenLayers.includes(layer)
  /** Everybody who gets a label, and where it goes. */
  function labelled(
    o: ReturnType<typeof opts>,
    cam: ReturnType<typeof frame>,
    width: number,
    height: number,
  ) {
    const sit = (s: number, fret: number, bend = 0) => {
      const on = (s: number, bend: number) => (f: number) =>
        coords(cam, s, Math.max(0, Math.min(spec().frets, f)), bend, width, height)
      const next = on(s === 6 ? 5 : s + 1, 0)
      return seat(on(s, bend), next, s, fret, state.capo)
    }
    const named = o.notes.filter(
      (n) =>
        !state.solo &&
        !off('notes') &&
        state.labels !== 'none' &&
        !state.parts['string.' + n.s]?.hidden,
    )
    const marked = state.markers.filter(
      (m) =>
        !state.solo &&
        !off(m.layer ?? 'markers') &&
        !(
          m.hideOnNote &&
          named.some(
            (n) => n.s === m.string && n.actual === (m.fret || state.capo),
          )
        ),
    )
    const followed = (m: (typeof marked)[number]) =>
      m.follow ? o.notes.find((n) => n.s === m.string) : undefined
    const seats = new Map<object, Seat>()
    for (const n of named) seats.set(n, sit(n.s, n.actual, state.bends[n.s]))
    for (const m of marked) {
      const n = followed(m)
      // Longer words do not fit on a string.
      if (m.text.length < 4)
        seats.set(
          m,
          n ? sit(n.s, n.actual, state.bends[n.s]) : sit(m.string, m.fret),
        )
    }
    const taken = [...seats.values()]
    spread(taken)
    return { named, marked, followed, seats, taken, sit }
  }
  /** A barre lies on the wood, across the strings of one fret. */
  const lies = (g: GuitarState['guides'][number]) =>
    g.kind === 'barre' &&
    g.from.fret === g.to.fret &&
    !state.solo &&
    !off(g.layer ?? 'guides')
  type Named = ReturnType<typeof labelled>['named'][number]
  const colorOf = (n: Named) => palette[n.role.slice(-1)] ?? '#006f68'
  const nameOf = ({ note }: Named) =>
    state.octaves ? note : note.replace(/-?\d+$/, '')
  const wordOf = (n: Named) =>
    state.labels === 'finger'
      ? String(state.fingers[n.s] ?? (n.f === state.capo ? 'O' : '·'))
      : state.labels === 'note'
        ? nameOf(n)
        : n.role
  // What a label says beside that, where there is room.
  const besides = (n: Named) => {
    const finger = state.fingers[n.s]
    if (state.labels !== 'all') return []
    return [nameOf(n), ...(finger ? [String(finger)] : [])]
  }
  /** The same labels as discs on the wood. */
  function discs({
    named,
    marked,
    followed,
    seats,
  }: ReturnType<typeof labelled>) {
    const put = (
      label: object,
      s: number,
      bent: boolean,
      words: Parameters<typeof lay>[4],
    ) => {
      const p = seats.get(label)
      if (!p) return []
      const aside = (f: number) =>
        bent
          ? offsetForBend(
              spec(),
              s,
              f,
              state.bends[s],
              state.physics,
              state.capo,
            )
          : 0
      return [lay(spec(), p, state.capo, aside, words)]
    }
    const all =
      state.labels === 'all' &&
      roomy(
        spec(),
        named.map((n) => seats.get(n)!),
        state.capo,
      )
    return [
      ...marked.flatMap((m) =>
        put(m, m.string, !!followed(m), {
          text: m.text,
          more: '',
          fill: m.color ?? '#143a32',
          ghost: m.ghost,
        }),
      ),
      ...named.flatMap((n) =>
        put(n, n.s, true, {
          text: wordOf(n),
          more: all ? besides(n).join(' · ') : '',
          fill: colorOf(n),
        }),
      ),
    ]
  }
  function schedule() {
    if (!raf && !destroyed) raf = requestAnimationFrame(draw)
  }
  engine.awake = schedule
  // Those who wait for a picture, and whether nothing less than the finished one
  // will do.
  const watching = new Map<() => void, boolean>()
  const release = (finished = true) => {
    for (const [done, strict] of watching) {
      if (strict && !finished) continue
      watching.delete(done)
      done()
    }
  }
  // Nobody waits for a picture that a hidden page is not going to draw.
  const conceal = () => {
    if (document.hidden) release()
    else schedule()
  }
  document.addEventListener('visibilitychange', conceal)
  // A frame further down on somebody else's page gets no pictures either, though
  // it counts as visible.
  let pictures = 0,
    unseen = false,
    lookout: ReturnType<typeof setTimeout> | undefined
  function lookOut(before = -1) {
    lookout = setTimeout(() => {
      lookout = undefined
      if (!watching.size) return
      if (!raf || pictures !== before) return lookOut(pictures)
      unseen = true
      release(false)
    }, 700)
  }
  // Settles once the canvas shows the whole scene, with the hands on it. Asked
  // for a new picture, it waits even if one like it has been drawn before. The
  // finished one has the finer parts of the guitar on it, which can take long.
  function whole({ anew = false, finished = false } = {}) {
    if (
      (!engine.renderer && !anew) ||
      document.hidden ||
      (unseen && !finished) ||
      !canvas.clientWidth ||
      !canvas.clientHeight ||
      (!anew &&
        !(finished && pending.has(state.instrument)) &&
        engine.shows(opts()))
    )
      return
    return new Promise<void>((done) => {
      if (!lookout) lookOut()
      watching.set(done, finished)
      schedule()
    })
  }
  let painted = ''
  // On some renderers even copying the finished image can outlast the
  // streaming audio window. Count consecutive slow foreground draws only.
  let slowDraws = 0
  let recentDraw = 0
  function draw(
    t: number,
    width = canvas.clientWidth,
    height = canvas.clientHeight,
  ) {
    raf = 0
    pictures++
    unseen = false
    const o = opts()
    for (const [s, start] of waves) if (t - start > 1080) waves.delete(s)
    // Project the whole frame using one measurement. Reading layout again
    // after writing each SVG label can force a reflow for every finger.
    const about =
      width && height ? labelled(o, frame(o, width, height), width, height) : null
    const inside3d = !!engine.renderer && state.labelStyle !== 'flat'
    let drawn: ReturnType<typeof engine.draw>
    try {
      if (about && inside3d)
        Object.assign(o, {
          // Even without a note there is a layer for them, which comes and goes softly.
          ...(((state.labels !== 'none' && !off('notes')) ||
            about.marked.length) && { badges: discs(about) }),
          bars: state.guides
            .filter((g) => lies(g))
            .map((g) => {
              const { string, fret } = g.from
              const p = about.sit(string, fret)
              const ends: [number, number] = [string, g.to.string]
              return layBar(
                spec(),
                fret,
                ends,
                p,
                g.color ?? '#00746a',
                g.ghost,
              )
            }),
          through: state.labelStyle === 'through',
        })
      const before = performance.now()
      drawn = coming() ? undefined : engine.draw(canvas, o, false, width, height)
      if (drawn && engine.renderer && !document.hidden) {
        const cost = performance.now() - before
        recentDraw = Math.max(recentDraw * 0.9, cost)
        slowDraws = cost > 280 ? slowDraws + 1 : 0
      }
    } catch (error) {
      // There will be no picture to wait for.
      release()
      throw error
    }
    if (!engine.renderer || !width || !height)
      release()
    else if (drawn && watching.size && engine.shows(o))
      release(!pending.has(state.instrument))
    if (!about) return
    const { named, marked, followed, seats, taken } = about
    if (drawn && waves.size) schedule()
    // Labels and markers follow the state at once, as a tap on the neck does, even
    // while parts of the picture are still being made.
    const cam = drawn ?? frame(o, width, height)
    const key = JSON.stringify([state, canvas.width, canvas.height])
    if (key === painted) return
    painted = key
    overlay.replaceChildren()
    if (state.camera.orbit && Math.cos(state.camera.orbit[0]) <= 0) return
    const { place, take } = labels(width, height)
    const hidden = (layer: string) => state.hiddenLayers.includes(layer)
    const screen = (s: number, f: number, bend = 0) =>
      coords(cam, s, f, bend, width, height)
    const xy = (a: Address) => screen(a.string, a.fret)
    const strips: Parameters<typeof beside>[4] = []
    const start = screen(1, o.range[0]),
      end = screen(6, o.range[0])
    const r = Math.max(
      10,
      Math.min(20, Math.hypot(start[0] - end[0], start[1] - end[1]) * 0.085),
    )
    for (const g of state.guides) {
      if (state.solo || hidden(g.layer ?? 'guides')) continue
      if (inside3d && lies(g)) continue
      const ends = [g.from, g.to].map((a) => {
        const p =
          g.kind === 'arrow' &&
          taken.find((p) => p.string === a.string && p.fret === a.fret)
        return p ? [p.x, p.y] : xy(a)
      })
      const [[x, y], [endX, endY]] = ends
      const color = g.color ?? '#00746a',
        bar = g.kind === 'barre'
      if (g.kind === 'region') {
        const corners = [
          g.from,
          { ...g.from, fret: g.to.fret },
          g.to,
          { ...g.to, fret: g.from.fret },
        ]
        overlay.append(
          svg('polygon', {
            points: corners.map((a) => xy(a).join(',')).join(' '),
            stroke: color,
            'stroke-width': r,
            fill: color,
            opacity: g.ghost ? 0.08 : 0.24,
            'stroke-linejoin': 'round',
          }),
        )
        continue
      }
      // Leave room for the marker when a slide lands on the arrow tip.
      const length = Math.hypot(endX - x, endY - y)
      const gap =
        g.kind !== 'arrow' || length < 1 ? 0 : Math.min((r + 3) / length, 0.4)
      const u = endX - (endX - x) * gap,
        v = endY - (endY - y) * gap
      overlay.append(
        svg('line', {
          x1: x,
          y1: y,
          x2: u,
          y2: v,
          stroke: color,
          'stroke-width': bar ? r * 1.6 : 3,
          'stroke-linecap': 'round',
          opacity: g.ghost ? 0.4 : bar ? 0.8 : 1,
          'stroke-dasharray': g.ghost ? '4 4' : 'none',
        }),
      )
      if (g.kind === 'arrow')
        overlay.append(
          svg('path', {
            d: 'M-12 -7L0 0L-12 7Z',
            fill: color,
            transform: `translate(${u} ${v}) rotate(${(Math.atan2(v - y, u - x) * 180) / Math.PI})`,
          }),
        )
    }
    const dot = (
      p: number[],
      text: string,
      fill: string,
      s: number,
      index?: number,
      ghost = false,
      badgeRadius = r,
      own?: Seat,
      more: string[] = [],
    ) => {
      const inside = p[0] >= 0 && p[0] <= width && p[1] >= 0 && p[1] <= height
      if (own && !inside) return
      const point = own
        ? take(own.x, own.y, own.r)
        : place(p[0], p[1], badgeRadius)
      if (!point) return
      const { x: cx, y: cy, r } = point
      // Only what is too long for a badge on its string leaves it, on a lead.
      if (!own && (p[0] !== cx || p[1] !== cy)) {
        overlay.prepend(
          svg('line', {
            x1: p[0],
            y1: p[1],
            x2: cx,
            y2: cy,
            stroke: fill,
            'stroke-width': 1.4,
          }),
        )
        overlay.prepend(
          svg('path', {
            d: 'M' + p[0] + ' ' + p[1] + ' h.1',
            stroke: fill,
            'stroke-width': 4,
            'stroke-linecap': 'round',
          }),
        )
      }
      // Keep the rendered address on the actual button. A later animation
      // frame can already be queued when a learner taps the visible one.
      const marker = index === undefined ? undefined : state.markers[index]
      const contact =
        !marker || marker.follow ? o.notes.find((n) => n.s === s) : undefined
      const fret = contact ? Math.round(contact.actual) : marker!.fret
      const midi = contact
        ? Math.round(contact.midi + contact.cents / 100)
        : state.tuning[6 - s] + (fret || state.capo)
      const group = svg('g', {
        'data-string': s,
        'data-fret': fret,
        'data-midi': midi,
        'data-text': text,
        'pointer-events': 'auto',
        style: 'cursor:pointer',
        role: 'button',
        tabindex: 0,
        opacity: ghost ? 0.52 : 1,
        'aria-label': [text, ...more, 'string ' + s, 'fret ' + fret]
          .filter(Boolean)
          .join(', '),
      })
      if (index !== undefined) group.setAttribute('data-marker', String(index))
      const stripHeight = own && Math.min(2 * r, Math.max(12, own.apart - 1)),
        size = stripHeight && Math.min(10.5, stripHeight * 0.82)
      // The disc is in the picture itself, and this is where to tap it.
      if (own && inside3d) {
        group.append(svg('circle', { cx, cy, r, fill: 'transparent' }))
        overlay.append(group)
        return
      }
      // As much as there is room for, and nothing but the badge from far away.
      const said = own && readable(own) ? [...more] : []
      let strip: ReturnType<typeof beside>
      while (own && said.length && !strip) {
        const width = r + 10 + said.join(' · ').length * size! * 0.56
        strip = beside(own, width, stripHeight!, taken, strips)
        if (!strip) said.pop()
      }
      if (strip) {
        strips.push(strip)
        const { side, ...box } = strip
        const words = svg('text', {
          x: cx + (side * (r + box.width - 1)) / 2,
          y: cy,
          fill,
          'dominant-baseline': 'central',
          'text-anchor': 'middle',
          'font-size': size!,
          'font-family': 'system-ui,sans-serif',
          'font-weight': 650,
        })
        words.textContent = said.join(' · ')
        group.append(
          svg('rect', { ...box, rx: stripHeight! / 2, fill: 'white' }),
          words,
        )
      }
      group.append(
        // A soft edge, for the white ring to show on pale wood.
        svg('ellipse', {
          cx,
          cy: cy + 0.5,
          rx: r + 1.6,
          ry: r + 1.6,
          fill: '#0003',
        }),
        svg('circle', {
          cx,
          cy,
          r,
          fill,
          stroke: 'white',
          'stroke-width': Math.min(1.7, r * 0.16),
        }),
      )
      const title = svg('text', {
        x: cx,
        y: cy,
        fill: 'white',
        'dominant-baseline': 'central',
        'text-anchor': 'middle',
        'font-size': Math.min(1.25, 2.3 / text.length) * r,
        'font-family': 'system-ui,sans-serif',
        'font-weight': 650,
      })
      const lines = text.split('\n')
      if (lines.length === 1) title.textContent = text
      else {
        title.setAttribute('font-size', String(r * 0.59))
        lines.forEach((v, i) => {
          const t = svg('tspan', {
            x: cx,
            y: cy + (i - (lines.length - 1) / 2) * r * 0.64,
            'font-size': Math.min(0.59, 2.55 / v.length) * r,
          })
          t.textContent = v
          title.append(t)
        })
      }
      group.append(title)
      overlay.append(group)
    }
    for (const n of named) {
      const at = screen(n.s, n.actual, state.bends[n.s]),
        own = seats.get(n)!,
        finger = state.fingers[n.s]
      // All in one badge where that is large, or the rest beside it on the string.
      const all =
        state.labels === 'all' &&
        !inside3d &&
        !(own.r < 15 && Math.abs(own.ux) >= 0.7)
      dot(
        at,
        all
          ? [n.role, nameOf(n), finger && 'F' + finger]
              .filter(Boolean)
              .join('\n')
          : wordOf(n),
        colorOf(n),
        n.s,
        undefined,
        false,
        all ? Math.max(r, 20) : r,
        all && own.r < 15 ? undefined : own,
        all ? [] : besides(n),
      )
    }
    // At full-neck scale, show the true positions on the model and a readable
    // enlarged diagram in the surrounding space. Both use the same addresses.
    const group = state.markers.filter((m) => !hidden(m.layer ?? 'markers'))
    let magnify: ((s: number, f: number) => number[]) | undefined
    if (
      !state.solo &&
      group.length >= 5 &&
      state.labels === 'none' &&
      Math.hypot(start[0] - end[0], start[1] - end[1]) < 86 &&
      !group.some((m) => m.follow)
    ) {
      const lo = Math.min(...group.map((m) => m.fret)),
        hi = Math.max(...group.map((m) => m.fret)),
        n = hi - lo + 1
      const turn = state.camera.horizontal
      const size = Math.min(
        32,
        Math.floor(((turn ? height : width) / 2 - 40) / 6),
        Math.floor(((turn ? width : height) - 40) / n),
      )
      if (size >= 21 && n <= 10) {
        const cx = turn ? width / 2 : width - 18 - 3 * size,
          cy = turn ? height - 18 - 3 * size : height / 2
        const w = (turn ? n : 6) * size,
          h = (turn ? 6 : n) * size
        const back = svg('rect', {
          x: cx - w / 2 - 4,
          y: cy - h / 2 - 4,
          width: w + 8,
          height: h + 8,
          fill: '#fffcf5',
          rx: 8,
          stroke: '#d7cec1',
        })
        overlay.append(back)
        magnify = (s, f) =>
          turn
            ? [cx + (f - (lo + hi) / 2) * size, cy + (s - 3.5) * size]
            : [cx + (3.5 - s) * size, cy + (f - (lo + hi) / 2) * size]
        function wire(a: number[], b: number[], thickness: number) {
          overlay.append(
            svg('line', {
              x1: a[0],
              y1: a[1],
              x2: b[0],
              y2: b[1],
              stroke: '#ad9d8b',
              'stroke-width': thickness,
            }),
          )
        }
        for (let s = 1; s <= 6; s++)
          wire(magnify(s, lo - 0.5), magnify(s, hi + 0.5), 0.45 + s * 0.18)
        for (let f = lo - 0.5; f <= hi + 0.5; f++)
          wire(magnify(1, f), magnify(6, f), 1.3)
      }
    }
    for (const m of marked) {
      const n = followed(m)
      let point = n ? screen(n.s, n.actual, state.bends[n.s]) : xy(m)
      if (magnify) {
        overlay.append(
          svg('path', {
            d: 'M' + point[0] + ' ' + point[1] + ' h.1',
            stroke: m.color ?? '#143a32',
            'stroke-width': 4,
            'stroke-linecap': 'round',
          }),
        )
        point = magnify(m.string, m.fret) as [number, number]
      }
      dot(
        point,
        m.text,
        m.color ?? '#143a32',
        m.string,
        state.markers.indexOf(m),
        m.ghost,
        Math.max(r, Math.min(42, m.text.length * 3.6)),
        magnify ? undefined : seats.get(m),
      )
    }
    for (const c of state.callouts) {
      if (hidden(c.layer ?? 'callouts')) continue
      const p = partPoint(c.part, c.offset, cam, width, height)
      if (!p) continue
      const w = Math.min(
        width - 4,
        Math.max(54, 14 + c.text.length * 7.5),
      )
      const pos = place(p[0], p[1], Math.max(w / 2, 16))
      if (!pos) continue
      const x = pos.x,
        y = pos.y
      const color = c.color ?? '#153d35'
      const g = svg('g', { opacity: c.ghost ? 0.5 : 1 })
      g.append(
        svg('line', {
          x1: p[0],
          y1: p[1],
          x2: x,
          y2: y,
          stroke: color,
          'stroke-width': 1.5,
        }),
        svg('rect', {
          x: x - w / 2,
          y: y - 12,
          width: w,
          height: 24,
          rx: 6,
          fill: color,
        }),
      )
      const label = svg('text', {
        x,
        y: y + 4,
        'font-size': 12,
        'font-family': 'system-ui',
        'text-anchor': 'middle',
        fill: 'white',
      })
      label.textContent = c.text
      g.append(label)
      overlay.append(g)
    }
  }
  engine.failure = () => {
    emit({
      type: 'error',
      message: 'Graphics context lost. Using the flat view.',
    })
    schedule()
  }
  function clearLayers() {
    owner = undefined
    view = {}
    underlying = undefined
    for (const s of held.keys()) sound?.cover(s, false)
    held.clear()
  }
  function stop() {
    clearLayers()
    cancelRun?.()
    cancelRun = undefined
    revision++
    travel = {}
    posedStrokes = []
    waves.clear()
    sound?.stop()
    schedule()
  }
  function mute(s?: number) {
    guard()
    if (s === undefined) {
      stop()
      return
    }
    checkAddress({ string: s, fret: 0 }, spec())
    invalid.set(s, (invalid.get(s) ?? 0) + 1)
    waves.delete(s)
    sound?.mute(s)
    schedule()
  }
  function mix() {
    if (!sound) return
    const level = state.parts.volume?.value,
      selector = state.parts.selector?.value ?? 0
    sound.mix(
      level === undefined ? 1 : Math.max(0, 1 + level / 130),
      Math.max(
        500,
        Math.min(
          20000,
          15500 +
            selector * 180 +
            (state.parts['tone.1']?.value ?? 0) * 50 +
            (state.parts['tone.2']?.value ?? 0) * 50,
        ),
      ),
    )
  }
  function commit(next: GuitarState, scheduled = false) {
    if (!scheduled) {
      if (state.instrument !== next.instrument) stop()
      else
        state.frets.forEach((v, i) => {
          if (
            v !== next.frets[i] ||
            state.tuning[i] !== next.tuning[i] ||
            state.capo !== next.capo
          )
            mute(6 - i)
        })
    }
    state = next
    if (
      (state.quality === 'studio' ||
        (automatic &&
          state.camera.zoom >= (state.camera.whole ? 2 : 1.3) &&
          !engine.reducedDetail)) &&
      engine.renderer &&
      !ready.has(state.instrument) &&
      !pending.has(state.instrument) &&
      !failed.has(state.instrument)
    ) {
      const kind = state.instrument
      void prepareQuality().catch(() => {
        failed.add(kind)
        if (!destroyed)
          emit({
            type: 'error',
            message: 'Studio detail unavailable. Using the study model.',
          })
      })
    }
    mix()
    if (!scheduled && sound?.live.length) {
      const notes = sounding(state, spec().scale)
      for (const v of sound.live) {
        const n = notes.find((x) => x.s === v.s)
        if (n)
          v.node.detune.setTargetAtTime(v.bias + n.detune, sound.now, 0.012)
      }
    }
    schedule()
    emit({ type: 'change', state })
  }
  function drawLayers() {
    if (!underlying) return
    let result = Object.keys(view).length
      ? patchState(underlying, view, specs)
      : underlying
    if (held.size) {
      result = structuredClone(result)
      for (const [s, n] of held) {
        result.frets = result.frets.with(6 - s, n.fret)
        for (const map of [
          result.bends,
          result.slides,
          result.fingers,
          result.vibrato,
          result.roles,
        ])
          Reflect.deleteProperty(map, String(s))
      }
    }
    commit(result, true)
  }
  function releaseView(
    property?: keyof GuitarState['camera'] | 'hands' | 'labels',
  ) {
    guard()
    if (!property) view = {}
    else if (property === 'hands' || property === 'labels')
      delete view[property]
    else if (view.camera) delete view.camera[property]
    drawLayers()
  }
  // A raised finger selects the open (or capo) sample without moving
  // the target marker. A resting pad keeps the muted attack on that string.
  function attackNote(n: ReturnType<typeof sounding>[number]) {
    const touch = touchAt(state, n.s, 1, 'pluck')
    if (touch.contact !== 'hover') return n
    const midi = state.tuning[6 - n.s] + state.capo
    return {
      ...n,
      f: state.capo,
      actual: state.capo,
      midi,
      cents: 0,
      detune: 100 * (state.tuning[6 - n.s] - [40, 45, 50, 55, 59, 64][6 - n.s]),
    }
  }
  function liveNote(s: number, fret: number, velocity: number) {
    guard()
    checkAddress({ string: s, fret }, spec())
    if (!underlying || !cancelRun) return
    if (!Number.isFinite(velocity) || velocity < 0 || velocity > 1)
      throw RangeError('Invalid note velocity')
    const note = { fret, started: performance.now(), velocity },
      kind = state.instrument
    held.set(s, note)
    sound?.cover(s, true)
    drawLayers()
    const hit = attackNote(
      sounding(state, spec().scale).find((n) => n.s === s)!,
    )
    const bank = sound
    if (bank)
      bank
        .prepare(kind, [hit])
        .then(() => {
          if (!destroyed && held.get(s) === note && sound === bank)
            bank.note(
              kind,
              s,
              hit.f,
              -3,
              bank.now,
              0,
              hit.detune,
              velocity,
              false,
              'pluck',
              0,
              touchAt(state, s, velocity, 'pluck'),
            )
        })
        .catch(bank.failure)
    return () => {
      if (destroyed || held.get(s) !== note) return
      held.delete(s)
      if (bank) {
        for (const v of [...bank.live])
          if (v.view === -3 && v.s === s) bank.cut(v)
        bank.cover(s, false)
      }
      drawLayers()
    }
  }
  function set(p: Patch) {
    guard()
    if (p.instrument) {
      if (engine.renderer && !engine.rigs.has(p.instrument))
        throw Error('Await prepareInstrument(kind) before changing the model')
      ++switching
    }
    const next = patchState(state, p, specs)
    if (
      cancelRun &&
      underlying &&
      Object.keys(p).every((k) =>
        [
          'camera',
          'hands',
          'lighting',
          'labelStyle',
          'labels',
          'octaves',
          'quality',
          'hiddenLayers',
          'markers',
          'guides',
          'callouts',
          'rig',
          'solo',
        ].includes(k),
      )
    ) {
      view = {
        ...view,
        ...structuredClone(p),
        camera: { ...view.camera, ...structuredClone(p.camera) },
      }
      drawLayers()
      return
    }
    if (cancelRun) {
      clearLayers()
      cancelRun()
      cancelRun = undefined
      sound?.interrupt()
      travel = {}
      posedStrokes = []
    }
    commit(next)
  }
  // Sound the empty instrument without writing open notes into the score or
  // displaying six markers. Once there's a grip, null still means muted.
  const openStrings = () => config.openWhenEmpty && input === 'fret' &&
    state.frets.every((f) => f === null)
  function playable() {
    return sounding(openStrings() ? { ...state, frets: [0, 0, 0, 0, 0, 0] } : state, spec().scale)
  }
  let brushing = Promise.resolve(), nextCrossing = 0
  function strike(
    strings: number[],
    spread: number,
    options: PluckOptions = {},
    durationMs?: number,
  ) {
    guard()
    const notes = playable()
    const hits: typeof notes = []
    const ids = new Map(invalid)
    const token = revision
    for (const s of strings) {
      checkAddress({ string: s, fret: 0 }, spec())
      const n = notes.find((x) => x.s === s)
      if (!n) {
        emit({ type: 'muted', string: s })
        continue
      }
      hits.push(attackNote(n))
    }
    const k = state.instrument
    const direction =
      options.direction ??
      (strings.length === 1
        ? fingerDirection(options.player ?? state.rig.plectrum?.player)
        : strings[0] < strings.at(-1)!
          ? 'up'
          : 'down')
    travel = {}
    posedStrokes = []
    function start() {
      if (destroyed || token !== revision) return
      // A quick swipe can cross several strings in the same pointer event.
      // Leave just enough space for each attack, without slowing a normal drag.
      const lead = options.brush && sound ? Math.max(0, nextCrossing - sound.now) : 0
      const planned: {
        n: (typeof notes)[number]
        ms: number
        stroke: Omit<Stroke, 'age' | 'string'>
      }[] = []
      hits.forEach((hit, i) => {
        if (ids.get(hit.s) !== invalid.get(hit.s)) return
        const fresh = playable().find((x) => x.s === hit.s)
        if (!fresh) return
        const n = attackNote(fresh)
        const delay = (j: number) =>
          sweepAt(j, hits.length, spread, direction === 'up', state.physics)
        const ms = delay(i) + lead * 1000
        const interval = hits.length < 2 ? 0 : i ? ms - delay(i - 1) : delay(1)
        const speed = interval ? Math.sqrt(22 / Math.max(6, interval)) : 1
        const player = options.player ?? state.rig.plectrum?.player
        const velocity = options.velocity ?? 1
        const duration = delay(hits.length - 1)
        const release =
          hits.length === 1 && player && player !== 'pick'
            ? fingerRelease(
                k,
                spec().scale,
                n.actual,
                velocity,
                state.rig,
                player,
              )
            : undefined
        if (release?.energy === 0) return
        planned.push({
          n,
          ms,
          stroke: {
            direction,
            player,
            velocity,
            release,
            type: hits.length === 1 ? 'pluck' : 'strum',
            sweep: duration
              ? { offset: ms, duration, count: hits.length }
              : undefined,
            hybrid: options.hybrid,
            speed,
          },
        })
      })
      const context = opts()
      const attacks = planned.filter(
        ({ n, ms, stroke }) =>
          cachedPluckContacts(
            {
              ...context,
              strokes: planned.map((p) => ({
                ...p.stroke,
                string: p.n.s,
                age: ms - p.ms,
              })),
            },
            [{ s: n.s, player: stroke.player }],
          )[0],
      )
      // Prepare geometry before sampling the audio clock.
      const when = sound?.now ?? 0,
        now = performance.now()
      if (options.brush) nextCrossing = when + lead + 0.008
      mix()
      attacks.forEach(({ n, ms, stroke }) => {
        const { release, velocity = 1, player, speed } = stroke
        waves.delete(n.s)
        waves.set(n.s, now + ms)
        dynamics.set(n.s, stroke)
        const voice = sound?.note(
          k,
          n.s,
          n.f,
          0,
          when + ms / 1000,
          0,
          n.detune,
          release?.intensity ?? velocity,
          false,
          'pluck',
          0,
          touchAt(
            state,
            n.s,
            release?.intensity ?? velocity,
            'pluck',
            direction,
            player,
            speed,
            options.hybrid,
          ),
        )
        if (voice && durationMs !== undefined) {
          const off = voice.onset + durationMs / 1000
          voice.gain.gain.setTargetAtTime(0, off, 0.007)
          voice.node.stop(off + 0.05)
        }
        emit({
          type: 'pluck',
          string: n.s,
          fret: n.actual,
          midi: n.midi,
          cents: n.cents,
        })
      })
      schedule()
    }
    if (hits.length) {
      if (!sound) return start()
      const ready = sound.prepare(k, hits)
      if (options.brush) brushing = Promise.all([brushing, ready]).then(start).catch(sound.failure)
      else ready.then(start).catch(sound.failure)
    }
  }
  function partPoint(
    id: string,
    offset: Point = [0, 0, 0],
    cam = camera(),
    width = canvas.clientWidth,
    height = canvas.clientHeight,
  ): [number, number] | null {
    if (id.startsWith('string.')) {
      const s = Number(id.split('.')[1]),
        f = state.slides[s] ?? (state.frets[6 - s] || state.capo)
      if (!spec().parts[id] || state.parts[id]?.hidden) return null
      const a = spec().frames[s + ':' + Math.floor(f)].contact,
        b = spec().frames[s + ':' + Math.ceil(f)].contact
      const p = a.map((n, i) => n + (b[i] - n) * (f % 1) + offset[i]) as Point
      p[0] += offsetForBend(
        spec(),
        s,
        f,
        state.bends[s] ?? 0,
        state.physics,
        state.capo,
      )
      return project(cam, p, width, height) as [number, number]
    }
    const p = engine.attachment(id, offset)
    if (!p) return null
    return project(cam, p, width, height) as [number, number]
  }
  function locate(x: number, y: number): Address | null {
    const cam = camera()
    if (
      state.solo ||
      (state.camera.orbit && Math.cos(state.camera.orbit[0]) <= 0)
    )
      return null
    let best: Address | null = null,
      distance = Infinity
    for (let string = 1; string <= 6; string++) {
      if (state.parts['string.' + string]?.hidden) continue
      for (let fret = state.capo; fret <= spec().frets; fret++) {
        const [a, b] = coords(cam, string, fret)
        const [u, v] = coords(
          cam,
          string,
          fret === spec().frets ? fret - 1 : fret + 1,
        )
        const [c, d] = coords(cam, string === 1 ? 2 : string - 1, fret)
        const r = Math.max(9, Math.hypot(a - u, b - v) * 0.56),
          h = Math.max(8, Math.hypot(a - c, b - d) * 0.68)
        const angle = Math.atan2(b - v, a - u)
        const dx = (x - a) * Math.cos(angle) + (y - b) * Math.sin(angle)
        const dy = (y - b) * Math.cos(angle) - (x - a) * Math.sin(angle)
        const metric = (dx / r) ** 2 + (dy / h) ** 2
        if (Math.abs(dx) <= r && Math.abs(dy) <= h && metric < distance) {
          distance = metric
          best = { string, fret }
        }
      }
    }
    return best
  }
  const pick = (x: number, y: number) => {
    const cam = camera()
    if (!engine.renderer) return null
    if (raf) {
      cancelAnimationFrame(raf)
      draw(performance.now())
    }
    return (
      engine.pick(x / canvas.clientWidth, y / canvas.clientHeight, cam) ?? null
    )
  }
  holder.onkeydown = (e) => {
    if (
      (e.key === 'Enter' || e.key === ' ') &&
      e.target instanceof SVGElement
    ) {
      e.preventDefault()
      e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }
  }
  holder.onclick = (e) => {
    const marker = (e.target as Element).closest('[data-string]')
    const rendered = marker && {
      string: Number(marker.getAttribute('data-string')),
      fret: Number(marker.getAttribute('data-fret')),
      midi: Number(marker.getAttribute('data-midi')),
    }
    if (rendered && marker?.hasAttribute('data-marker')) {
      emit({
        type: 'marker',
        ...rendered,
        text: marker.getAttribute('data-text')!,
      })
      return
    }
    if (input !== 'play') {
      const rect = canvas.getBoundingClientRect()
      const a = rendered ?? locate(e.clientX - rect.left, e.clientY - rect.top)
      if (a) {
        if (input === 'fret') fret(a.string, marker ? null : a.fret, true)
        emit({
          type: 'position',
          ...a,
          midi: rendered?.midi ?? state.tuning[6 - a.string] + a.fret,
        })
      }
      return
    }
    if (marker) {
      strike([Number(marker.getAttribute('data-string'))], 0)
      return
    }
    const box = canvas.getBoundingClientRect()
    const part = pick(e.clientX - box.left, e.clientY - box.top)
    emit({ type: 'select', part })
    if (part?.startsWith('string.')) strike([+part.split('.')[1]], 0)
  }
  const resize = new ResizeObserver(schedule)
  resize.observe(holder)
  if (state.quality === 'studio' && engine.renderer) {
    try {
      await prepareQuality()
    } catch (error) {
      holder.remove()
      resize.disconnect()
      document.removeEventListener('visibilitychange', conceal)
      engine.dispose()
      throw error
    }
  }
  schedule()
  let owner: Program | undefined
  function bind(
    seq: Score,
    direct?: Director,
    decorate?: (n: GuitarState) => GuitarState,
  ): MutableProgram {
    if ((automatic || decorate) && sound)
      for (const v of seq.voices)
        if (v.at < 1000) sound.warm(v.kind, v.s, v.recording ?? v.f)
    let advancing = false
    const player = transport(seq, {
      // The transport used to queue the guitar for the next frame while
      // publishing the new TAB position immediately. Paint the latest state
      // in this frame, after the score and all its listeners have run.
      requestFrame(advance) {
        const id = requestAnimationFrame((t) => {
          // Measure before listeners move the TAB cursor and scrubber.
          // Reading the canvas after those writes forces a layout per frame.
          const width = canvas.clientWidth,
            height = canvas.clientHeight
          advancing = true
          try {
            advance()
          } finally {
            advancing = false
          }
          if (raf && owner === player && !destroyed && !document.hidden) {
            cancelAnimationFrame(raf)
            draw(t, width, height)
          }
        })
        // On startup a resize or a seek may have queued a paint first.
        // Keep that paint if play is cancelled, but let the clock go first.
        if (raf && !advancing) {
          cancelAnimationFrame(raf)
          raf = 0
          schedule()
        }
        return id
      },
      progressive: automatic || !!decorate,
      // A single long shader compilation can be followed by a cheap draw
      // before Play. Keep that evidence until the renderer has settled.
      slowFrames: () => slowDraws >= 2 || recentDraw > 500,
      // WebGL shader compilation can block the first paint before two
      // consecutive slow draws trigger full buffering.
      warmupMs: () =>
        Math.min(6000, Math.max(engine.backend === 'WebGL 2' ? 3500 : 1000, recentDraw * 3)),
      largeBuffer:
        typeof navigator !== 'undefined' &&
        ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0) >= 4,
      get sound() {
        return sound
      },
      guard,
      ready: () => whole(),
      owns: () => owner === player,
      claim(cancel) {
        const previous = owner === player ? view : {}
        stop()
        view = previous
        cancelRun = cancel
        owner = player
      },
      render(next, clock, live, hits) {
        waves.clear()
        const gestures = seq.gestures(clock.time, clock.loop)
        posedStrokes = gestures.strokes ?? []
        const { transition, palm, arm, legato, places, damping, barre } = gestures
        // A still picture is sharp.
        const shutter =
          clock.playing && !clock.buffering ? clock.speed * picture : 0
        travel = { transition, palm, arm, legato, places, damping, barre, shutter }
        // A live visual override must not change pre-scheduled musical events.
        if (decorate) next = decorate(next)
        if (direct) {
          try {
            const command = direct(
              structuredClone(clock),
              structuredClone(next),
            )
            if (command) {
              if (
                Object.keys(command).some(
                  (k) =>
                    ![
                      'hands',
                      'rig',
                      'physics',
                      'camera',
                      'fingers',
                      'labels',
                      'markers',
                      'guides',
                      'hiddenLayers',
                      'lighting',
                      'callouts',
                      'labelStyle',
                      'octaves',
                    ].includes(k),
                )
              )
                throw new RangeError(
                  'Only visual controls can change during playback',
                )
              next = patchState(next, command, specs)
            }
          } catch (error) {
            emit({
              type: 'error',
              message:
                error instanceof Error ? error.message : 'Invalid direction',
            })
          }
        }
        underlying = next
        drawLayers()
        for (const v of hits) {
          const onset = seq.sample(v.at)
          const n = sounding(onset).find((n) => n.s === v.s)
          if (n)
            emit({
              type: 'pluck',
              string: n.s,
              fret: v.recording ?? n.actual,
              midi:
                v.recording === undefined
                  ? n.midi
                  : onset.tuning[6 - v.s] + v.recording,
              cents: v.recording === undefined ? n.cents : 0,
            })
        }
        emit({ type: 'time', clock })
      },
    })
    // Fixed practice patterns run through the cue API. Give short repeats
    // the same audio-thread loop as the editable lesson player. Live music
    // installs its own cache according to the session's bufferLoops option.
    if (automatic && !decorate && typeof OfflineAudioContext !== 'undefined') {
      const render = renderScore(
        seq,
        { assets: url, sound: () => sound },
        guard,
      )
      cachePlayback(player, seq, render)
    }
    return player
  }
  // Reuse the already cached SDK module in a same-origin worker. A
  // sandboxed embed may disallow workers, so keep the synchronous API viable.
  let planner: Worker | undefined,
    serial = 0,
    inline = false
  const jobs = new Map<
    number,
    { done: (value: MusicResult) => void; fallback: () => void }
  >()
  function stopPlanner() {
    planner?.terminate()
    planner = undefined
    inline = true
    for (const job of jobs.values()) {
      if (destroyed)
        job.done({
          ok: false,
          issues: [
            { code: 'CANCELLED', message: 'Guitar destroyed.', applied: false },
          ],
        })
      else job.fallback()
    }
    jobs.clear()
  }
  function resolve(
    ...args: Parameters<typeof resolveMusic>
  ): Promise<MusicResult> {
    return dispatch(args)
  }
  function dispatch(
    args: Parameters<typeof resolveMusic>,
    base?: GuitarState,
  ): Promise<MusicResult> {
    return new Promise((done) => {
      const fallback = () => done(resolveMusic(...args))
      if (inline || typeof Worker === 'undefined') return fallback()
      const id = ++serial
      jobs.set(id, { done, fallback })
      try {
        if (!planner) {
          planner = new Worker(url + '/planner.js', { type: 'module' })
          planner.postMessage({ specs })
          planner.onmessage = ({ data }) => {
            jobs.get(data.id)?.done(data.result)
            jobs.delete(data.id)
          }
          planner.onerror = stopPlanner
          planner.onmessageerror = stopPlanner
        }
        planner.postMessage({ id, args, base })
      } catch {
        stopPlanner()
      }
    })
  }
  function take(
    cues: readonly Cue[],
    baseline?: GuitarState,
  ): Parameters<typeof score> {
    guard()
    const base =
      baseline === undefined ? state : patchState(initial(), baseline, specs)
    if (
      engine.renderer &&
      [base.instrument, ...cues.map((c) => c.set?.instrument)].some(
        (k) => k && !engine.rigs.has(k),
      )
    )
      throw Error(
        'Await prepareInstrument(kind) before programming this instrument',
      )
    return [base, cues, specs, cachedPluckContacts]
  }
  const guitar: Guitar = {
    viewport: () => ({
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    }),
    async capture() {
      await guitar.shown()
      if (!overlay.childElementCount) return canvas.toDataURL('image/jpeg', 0.9)
      // Flat labels and callouts live in a separate SVG surface.
      const copy = overlay.cloneNode(true) as SVGSVGElement
      copy.setAttribute('width', String(canvas.clientWidth))
      copy.setAttribute('height', String(canvas.clientHeight))
      const picture = new Image()
      picture.src =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(new XMLSerializer().serializeToString(copy))
      const still = document.createElement('canvas')
      still.width = canvas.width
      still.height = canvas.height
      const context = still.getContext('2d')!
      context.drawImage(canvas, 0, 0)
      await picture.decode()
      context.drawImage(picture, 0, 0, still.width, still.height)
      return still.toDataURL('image/jpeg', 0.9)
    },
    checkView(patch, instrument) {
      patchState({ ...initial(), instrument }, patch, specs)
    },
    audioState: () => (sound ? (sound.ctx?.state ?? 'locked') : 'disabled'),
    prepare(input, options = {}) {
      guard()
      return prepareMusic(
        {
          guitar,
          resolve,
          specs,
          guard,
          sound: () => sound,
          owns: (p) => p === owner,
          plan: options.direct ? dispatch : undefined,
          bufferLoops: options.bufferLoops,
          base:
            options.initial && patchState(initial(), options.initial, specs),
          assets: url,
          transport: (seq, decorate) => bind(seq, options.direct, decorate),
        },
        input,
      )
    },
    audition(input) {
      guard()
      if (
        input.durationMs !== undefined &&
        (!Number.isFinite(input.durationMs) || input.durationMs <= 0)
      )
        return {
          ok: false,
          issues: [
            {
              code: 'DURATION',
              message: 'Use a positive audition duration.',
              applied: false,
            },
          ],
        }
      const result = resolveMusic(
        'chord' in input
          ? { kind: 'chord', ...input }
          : { kind: 'note', note: { ...input, pitch: input.note } },
        {
          instrument: state.instrument,
          tuning: state.tuning,
          capo: state.capo,
        },
      )
      if (!result.ok) return result
      const arrangement = result.arrangement,
        first = arrangement.events[0]
      if (cancelRun && underlying) {
        const notes = first.notes.slice()
        if ('stroke' in input && input.stroke === 'up') notes.reverse()
        const token = revision
        notes.forEach((n, i) => {
          const start = () => {
            if (token !== revision || destroyed) return
            const release = liveNote(
              n.string,
              n.fret ? n.fret + first.capo : first.capo,
              n.velocity ?? 0.85,
            )
            if (release) setTimeout(release, input.durationMs ?? 550)
          }
          if (i === 0) start()
          else setTimeout(start, i * 18)
        })
      } else {
        set(arrangement.cues[0].set!)
        const notes = first.notes.map((n) => n.string)
        if ('chord' in input) {
          if (input.stroke === 'up') notes.reverse()
          strike(
            notes,
            18,
            { direction: input.stroke ?? 'down' },
            input.durationMs,
          )
        } else
          strike(
            notes,
            0,
            { player: first.notes[0].player, velocity: input.velocity },
            input.durationMs,
          )
      }
      return result
    },
    get backend() {
      return engine.backend
    },
    chart,
    snapshot: () => structuredClone(state),
    performance: () => {
      guard()
      return structuredClone(engine.performance(opts()))
    },
    parts: () =>
      structuredClone({
        ...spec().parts,
        ...(state.quality === 'studio'
          ? engine.rigs.get(state.instrument)?.detail?.parts
          : {}),
      }),
    anchor,
    project(s, f) {
      checkAddress({ string: s, fret: f }, spec())
      return coords(camera(), s, f)
    },
    projectStrings() {
      if (state.solo || state.hiddenLayers.includes('strings')) return []
      const cam = camera()
      const xy = (p: Point) => project(cam, p, canvas.clientWidth, canvas.clientHeight)
      return spec().paths
        .filter(({ string }) => !state.parts['string.' + string]?.hidden)
        .map(({ string, nut, saddle }) => ({ string, nut: xy(nut), saddle: xy(saddle) }))
    },
    set,
    releaseView,
    liveNote,
    show: (cell) => set(cellForTuning(cell, state.tuning)),
    pick,
    subscribe(fn) {
      guard()
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    pluck(s, options = {}) {
      if (
        (options.velocity !== undefined &&
          (!Number.isFinite(options.velocity) ||
            options.velocity < 0 ||
            options.velocity > 1)) ||
        (options.direction !== undefined &&
          !['up', 'down'].includes(options.direction)) ||
        (options.hybrid !== undefined && typeof options.hybrid !== 'boolean') ||
        (options.brush !== undefined && typeof options.brush !== 'boolean') ||
        ((state.rig.plectrum?.hybrid ?? options.hybrid) &&
          ['thumb', 'index'].includes(
            options.player ?? state.rig.plectrum?.player ?? 'pick',
          )) ||
        (options.player !== undefined && !isPlayer(options.player))
      )
        throw RangeError('Invalid pluck options')
      strike([s], 0, { ...options })
    },
    strum(direction = 'down', spread = 22) {
      if (
        !['down', 'up'].includes(direction) ||
        !Number.isFinite(spread) ||
        spread < 0 ||
        spread > 1000
      )
        throw RangeError('Invalid stroke')
      strike(
        direction === 'up' ? [1, 2, 3, 4, 5, 6] : [6, 5, 4, 3, 2, 1],
        spread,
      )
    },
    fret,
    input(mode) {
      guard()
      if (!['play', 'select', 'fret'].includes(mode))
        throw RangeError('Unknown input mode')
      input = mode
      if (sound && config.openWhenEmpty && mode === 'fret') {
        // The incoming diagram is applied by the end of this turn. Do not
        // prepare the outgoing instrument or delay the first visible frame.
        queueMicrotask(() => {
          if (!sound || destroyed || !openStrings()) return
          sound.warmStrings(state.instrument, playable())
          if (!sound.ctx && navigator.userActivation?.hasBeenActive)
            globalThis.requestIdleCallback?.(() => {
              if (!destroyed && !document.hidden && openStrings()) sound?.primeOutput()
            })
        })
      }
    },
    locate,
    projectPart: partPoint,
    prepareQuality,
    async shown() {
      guard()
      // Nothing is drawn in a tab that lies in the background.
      do {
        if (document.hidden)
          await new Promise((done) =>
            document.addEventListener('visibilitychange', done, { once: true }),
          )
        await whole({ anew: true, finished: true })
        while (engine.entering && !destroyed) await nextPicture()
      } while (document.hidden && !destroyed)
    },
    prepareInstrument,
    switchInstrument,
    mute,
    disableAudio() {
      guard()
      stop()
      if (sound?.ctx && 'close' in sound.ctx) void sound.ctx.close()
      sound = undefined
    },
    async enableAudio() {
      guard()
      if (!sound) {
        const data = await fetchJSON('/audio/index.json')
        guard()
        sound ??= new Sound(
          data,
          () => emit({ type: 'error', message: 'Sample playback failed' }),
          url,
          config.latencyHint,
        )
      }
    },
    program(cues, direct, baseline) {
      return bind(score(...take(cues, baseline)), direct)
    },
    async prepareProgram(cues, direct, baseline) {
      return bind(
        await inTurns(scoring(...take(cues, baseline)), guard),
        direct,
      )
    },
    stop,
    destroy() {
      if (destroyed) return
      destroyed = true
      stopPlanner()
      stop()
      release()
      document.removeEventListener('visibilitychange', conceal)
      cancelAnimationFrame(raf)
      resize.disconnect()
      holder.remove()
      listeners.clear()
      engine.dispose()
      if (sound?.ctx && 'close' in sound.ctx) void sound.ctx.close()
    },
  }
  // The shaders compile while the page goes on, and what was asked for can be
  // drawn at once from here on.
  await whole({ anew: true })
  return guitar
}
