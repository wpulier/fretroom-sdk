import { pluckContacts } from './hands.ts'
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
import { score, transport, type Program, type ClockState } from './score.ts'
import { labels } from './layout.ts'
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
export const version = '3.5.0'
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
  audio?: boolean
  /** Auto uses 2D when both GPU backends are unavailable. Explicit webgl2 requires a context. */
  renderer?: 'auto' | 'webgl2' | '2d'
  initial?: Patch
  input?: 'play' | 'select' | 'fret'
}
export type Direction = Pick<
  Patch,
  'hands' | 'rig' | 'physics' | 'camera' | 'fingers'
>
export type Director = (
  clock: ClockState,
  state: GuitarState,
) => Direction | void
export type PluckOptions = Pick<
  Action,
  'player' | 'hybrid' | 'velocity' | 'direction'
>
export interface Guitar {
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
  /** 'fret' toggles a held dot. 'select' emits position or marker for app-directed input. */
  input(mode: NonNullable<Configuration['input']>): void
  /** Pass true to sound a note even on repeated taps. Pass null to clear the string. */
  fret(string: number, fret: number | null, pluck?: boolean): void
  locate(x: number, y: number): Address | null
  projectPart(id: string, offset?: Point): [number, number] | null
  prepareQuality(kind?: Kind): Promise<void>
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
  try {
    await engine.init([a, e], (config.renderer ?? 'auto') === 'auto')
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
      )
    : undefined
  let destroyed = false,
    raf = 0,
    revision = 0
  const waves = new Map<number, number>()
  let posedStrokes: Stroke[] = []
  let transition: Playing['transition']
  const dynamics = new Map<number, Omit<Stroke, 'age' | 'string'>>()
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
  const held = new Map<
    number,
    { fret: number; started: number; velocity: number }
  >()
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
  function prepareQuality(kind = state.instrument) {
    guard()
    if (!engine.renderer) return Promise.reject(Error('Studio requires 3D'))
    if (ready.has(kind)) return Promise.resolve()
    failed.delete(kind)
    const old = pending.get(kind)
    if (old) return old
    const job = engine
      .loadGallery(kind)
      .then(() => {
        if (destroyed) return
        ready.add(kind)
        const detail = engine.rigs.get(kind)!.detail!
        for (const [id, part] of Object.entries(detail.parts))
          if (!specs[kind].parts[id]) specs[kind].parts[id] = part
        painted = ''
        schedule()
      })
      .finally(() => pending.delete(kind))
    pending.set(kind, job)
    return job
  }
  const spec = () => specs[state.instrument]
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
      detailed: state.quality === 'studio',
      fingers: state.fingers,
      hands: state.hands,
      physics: state.physics,
      rig: state.rig,
      tuning: state.tuning,
      transition,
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
      motions: notes.map((n) => ({
        s: n.s,
        fret: n.actual,
        hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
        bend: state.bends[n.s] ?? 0,
      })),
      edits: state.parts,
      solo: state.solo ?? undefined,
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
  ) {
    const lo = spec().frames[s + ':' + Math.floor(f)].label,
      hi = spec().frames[s + ':' + Math.ceil(f)].label
    const point = lo.map((n, i) => n + (hi[i] - n) * (f % 1)) as Point
    point[0] += offsetForBend(spec(), s, f, bend, state.physics, state.capo)
    return project(cam, point, canvas.clientWidth, canvas.clientHeight) as [
      number,
      number,
    ]
  }
  function schedule() {
    if (!raf && !destroyed) raf = requestAnimationFrame(draw)
  }
  let painted = ''
  function draw(t: number) {
    raf = 0
    const o = opts()
    for (const [s, start] of waves) if (t - start > 1080) waves.delete(s)
    const cam = engine.draw(canvas, o)
    if (!cam) return
    if (waves.size) schedule()
    const key = JSON.stringify([state, canvas.width, canvas.height])
    if (key === painted) return
    painted = key
    overlay.replaceChildren()
    if (state.camera.orbit && Math.cos(state.camera.orbit[0]) <= 0) return
    const place = labels(canvas.clientWidth, canvas.clientHeight)
    const hidden = (layer: string) => state.hiddenLayers.includes(layer)
    const xy = (a: Address) => coords(cam, a.string, a.fret)
    const start = coords(cam, 1, o.range[0]),
      end = coords(cam, 6, o.range[0])
    const r = Math.max(
      10,
      Math.min(20, Math.hypot(start[0] - end[0], start[1] - end[1]) * 0.085),
    )
    for (const g of state.guides) {
      if (state.solo || hidden(g.layer ?? 'guides')) continue
      const [x, y] = xy(g.from),
        [endX, endY] = xy(g.to)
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
    ) => {
      const r = badgeRadius
      const point = place(p[0], p[1], r)
      if (!point) return
      const { x: cx, y: cy } = point
      if (p[0] !== cx || p[1] !== cy) {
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
        'pointer-events': 'auto',
        style: 'cursor:pointer',
        role: 'button',
        tabindex: 0,
        opacity: ghost ? 0.52 : 1,
        'aria-label': text + ', string ' + s + ', fret ' + fret,
      })
      if (index !== undefined) {
        group.setAttribute('data-marker', String(index))
        group.setAttribute('data-text', text)
      }
      group.append(
        svg('circle', {
          cx,
          cy,
          r,
          fill,
          stroke: 'white',
          'stroke-width': 1.7,
        }),
      )
      const title = svg('text', {
        x: cx,
        y: cy,
        fill: 'white',
        'dominant-baseline': 'central',
        'text-anchor': 'middle',
        'font-size': Math.min(1.1, 2.6 / text.length) * r,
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
    if (!state.solo && !hidden('notes') && state.labels !== 'none')
      for (const n of o.notes) {
        if (state.parts['string.' + n.s]?.hidden) continue
        dot(
          coords(cam, n.s, n.actual, state.bends[n.s]),
          state.labels === 'all'
            ? [
                n.role,
                n.note,
                state.fingers[n.s] ? 'F' + state.fingers[n.s] : '',
              ]
                .filter(Boolean)
                .join('\n')
            : state.labels === 'finger'
              ? String(state.fingers[n.s] ?? (n.f === state.capo ? 'O' : '·'))
              : state.labels === 'note'
                ? n.note
                : n.role,
          palette[n.role.slice(-1)] ?? '#006f68',
          n.s,
          undefined,
          false,
          state.labels === 'all' ? Math.max(r, 20) : r,
        )
      }
    // At full-neck scale, show the true positions on the model and a readable
    // enlarged diagram in the surrounding space. Both use the same addresses.
    const group = state.markers.filter((m) => !hidden(m.layer ?? 'markers'))
    let magnify: ((s: number, f: number) => number[]) | undefined
    const width = canvas.clientWidth,
      height = canvas.clientHeight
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
    if (!state.solo)
      state.markers.forEach((m, i) => {
        if (hidden(m.layer ?? 'markers')) return
        const n = m.follow && o.notes.find((x) => x.s === m.string)
        let point = n ? coords(cam, n.s, n.actual, state.bends[n.s]) : xy(m)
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
          i,
          m.ghost,
          Math.max(r, Math.min(42, m.text.length * 3.6)),
        )
      })
    for (const c of state.callouts) {
      if (hidden(c.layer ?? 'callouts')) continue
      const p = partPoint(c.part, c.offset, cam)
      if (!p) continue
      const w = Math.min(
        canvas.clientWidth - 4,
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
    transition = undefined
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
      state.quality === 'studio' &&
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
    const next = patchState(state, p, specs)
    if (
      cancelRun &&
      underlying &&
      Object.keys(p).every((k) =>
        [
          'camera',
          'hands',
          'labels',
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
      transition = undefined
      posedStrokes = []
    }
    commit(next)
  }
  function strike(
    strings: number[],
    spread: number,
    options: PluckOptions = {},
  ) {
    guard()
    const notes = sounding(state, spec().scale)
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
    transition = undefined
    posedStrokes = []
    function start() {
      if (destroyed || token !== revision) return
      const when = sound?.now ?? 0,
        now = performance.now()
      mix()
      hits.forEach((hit, i) => {
        if (ids.get(hit.s) !== invalid.get(hit.s)) return
        const fresh = sounding(state, spec().scale).find((x) => x.s === hit.s)
        if (!fresh) return
        const n = attackNote(fresh)
        const delay = (j: number) =>
          sweepAt(j, hits.length, spread, direction === 'up', state.physics)
        const ms = delay(i)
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
        waves.delete(n.s)
        waves.set(n.s, now + ms)
        dynamics.set(n.s, {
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
        })
        sound?.note(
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
      if (sound) sound.prepare(k, hits).then(start).catch(sound.failure)
      else start()
    }
  }
  function partPoint(
    id: string,
    offset: Point = [0, 0, 0],
    cam = camera(),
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
      return project(cam, p, canvas.clientWidth, canvas.clientHeight) as [
        number,
        number,
      ]
    }
    const p = engine.attachment(id, offset)
    if (!p) return null
    return project(cam, p, canvas.clientWidth, canvas.clientHeight) as [
      number,
      number,
    ]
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
      engine.dispose()
      throw error
    }
  }
  schedule()
  return {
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
    },
    locate,
    projectPart: partPoint,
    prepareQuality,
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
        )
      }
    },
    program(cues, direct, baseline) {
      guard()
      const base =
        baseline === undefined ? state : patchState(initial(), baseline, specs)
      const seq = score(base, cues, specs, pluckContacts)
      return transport(seq, {
        get sound() {
          return sound
        },
        guard,
        claim(cancel) {
          stop()
          cancelRun = cancel
        },
        render(next, clock, live, hits) {
          waves.clear()
          const gestures = seq.gestures(clock.time, clock.loop)
          posedStrokes = gestures.strokes ?? []
          transition = gestures.transition
          // A live visual override must not change pre-scheduled musical events.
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
    },
    stop,
    destroy() {
      if (destroyed) return
      destroyed = true
      stop()
      cancelAnimationFrame(raf)
      resize.disconnect()
      holder.remove()
      listeners.clear()
      engine.dispose()
      if (sound?.ctx && 'close' in sound.ctx) void sound.ctx.close()
    },
  }
}
