import { beatTime } from './beat-map.ts'
import { camera, handPath, neck, onTheWay } from '../site/camera.js'
import { explicitPassage } from './authoring.ts'
import type {
  Arrangement,
  LessonEvent,
  MusicInput,
  MusicIssue,
  Passage,
} from './authoring.ts'
import type { Director, Guitar } from './guitar.ts'
import type { LessonPlayer } from './live.ts'
import type { GuitarState, Patch } from './program.ts'

const views = ['front', 'own', 'fret', 'pick', 'thumb', 'side', 'neck'] as const
export type Anchor = number | { beat: number } | { event: string }
export type Shot = Pick<
  Patch,
  | 'camera'
  | 'hands'
  | 'labels'
  | 'markers'
  | 'guides'
  | 'hiddenLayers'
  | 'lighting'
  | 'callouts'
  | 'labelStyle'
  | 'octaves'
> & {
  view?: (typeof views)[number]
}
export type DirectionPoint = Shot & {
  at: Anchor
  caption?: string
  /** Transition duration in score milliseconds. Zero is a cut. */
  glide?: number
}
export type PerformanceSource = {
  music: MusicInput
  directions?: DirectionPoint[]
  phrases?: {
    id: string
    title: string
    from: Anchor
    to: Anchor
    instruction?: string
  }[]
}
export type MusicPiece = PerformanceSource & {
  id: string
  title: string
  play: 'music'
}
export type MusicSet = { name: string; items: MusicPiece[] }

function musicTitle(music: MusicInput) {
  switch (music.kind) {
    case 'chord':
      return music.chord
    case 'progression':
      return music.chords.slice(0, 4).join(' · ')
    case 'scale':
      return music.root + ' ' + (music.family ?? 'scale')
    case 'sheet':
      return 'Chord sheet'
    case 'song':
      return music.sections.length > 1
        ? 'Song (' + music.sections.length + ' sections)'
        : music.sections[0]?.name || 'Song'
    case 'tab':
    case 'textTab':
      return 'TAB'
    case 'note':
      return 'Note'
    case 'notes':
      return 'Notes'
    default:
      return 'Music'
  }
}

/** Wrap editable notation for storage. Rendering and transport stay with the player. */
export function createMusicPiece(
  music: MusicInput,
  options: { id?: string; title?: string } = {},
): MusicPiece {
  const source = editPerformance({ music })
  const id =
    options.id ??
    'piece-' + crypto.getRandomValues(new Uint32Array(3)).join('-')
  const title = options.title ?? musicTitle(source.music)
  requireValid(
    typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id),
    'Invalid piece ID',
  )
  requireValid(typeof title === 'string' && title.trim(), 'Name the piece')
  return { ...source, id, title, play: 'music' }
}

function copyPiece(piece: MusicPiece): MusicPiece {
  requireValid(
    piece.play === 'music' &&
      typeof piece.id === 'string' &&
      typeof piece.title === 'string',
    'Supply a named piece with an ID',
  )
  return {
    ...createMusicPiece(piece.music, piece),
    ...structuredClone({
      directions: piece.directions,
      phrases: piece.phrases,
    }),
  }
}

/** A portable, ordered set of editable scores. No running player or renderer state. */
export function createMusicSet(
  name: string,
  pieces: readonly (MusicPiece | MusicInput)[],
): MusicSet {
  requireValid(typeof name === 'string' && name.trim(), 'Name the set')
  const ids = new Set<string>()
  const items = pieces.map((input) => {
    const piece = 'kind' in input ? createMusicPiece(input) : copyPiece(input)
    requireValid(!ids.has(piece.id), 'Choose a unique piece ID')
    ids.add(piece.id)
    return piece
  })
  return { name: name.trim(), items }
}
export type PerformanceEdit =
  | { section?: string; expand: true }
  | { section: string; music: Passage }
  | {
      section?: string
      event: string
      patch: Partial<LessonEvent>
      occurrence?: number
    }
  | { directions: DirectionPoint[] }
  | { phrases: PerformanceSource['phrases'] }

function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new RangeError(message)
}
const identifier = (id: string) =>
  typeof id === 'string' &&
  id.length > 0 &&
  !id.includes('/') &&
  !['__proto__', 'constructor', 'prototype'].includes(id)
function normalize(p: Passage) {
  if (p.kind === 'events' || p.kind === 'tab') {
    p.events.forEach((e, i) => {
      e.id ??= 'event-' + (i + 1)
      requireValid(identifier(e.id), 'Invalid event ID')
    })
  }
}
/** Edits always work on a copy. A variation never rewrites the other repeats. */
export function editPerformance(
  source: PerformanceSource,
  edits: PerformanceEdit[] = [],
) {
  const next = structuredClone(source)
  const m = next.music
  requireValid(
    m &&
      [
        'note',
        'notes',
        'events',
        'tab',
        'chord',
        'progression',
        'scale',
        'textTab',
        'sheet',
        'song',
      ].includes(m.kind),
    'Invalid music kind',
  )
  const sections = m.kind === 'song' ? m.sections : []
  if (m.kind !== 'song') normalize(m)
  const ids = new Set<string>()
  for (const [i, s] of sections.entries()) {
    s.id ??= 'section-' + (i + 1)
    requireValid(
      identifier(s.id) && !ids.has(s.id),
      'Invalid or duplicate section ID',
    )
    ids.add(s.id)
    requireValid(typeof s.name === 'string', 'Supply a section name')
    normalize(s.music)
    for (const [rep, changes] of Object.entries(s.variations ?? {})) {
      const p = s.music
      requireValid(
        Number.isInteger(+rep) && +rep >= 1 && +rep <= (s.repeat ?? 1),
        'Invalid variation number',
      )
      requireValid(
        (p.kind === 'tab' || p.kind === 'events') &&
          Object.keys(changes).every((id) => p.events.some((e) => e.id === id)),
        'Unknown variation event',
      )
    }
  }
  for (const edit of structuredClone(edits)) {
    if ('directions' in edit) {
      next.directions = edit.directions
      continue
    }
    if ('phrases' in edit) {
      next.phrases = edit.phrases
      continue
    }
    const section = sections.find((s) => s.id === edit.section)
    if (m.kind === 'song' || edit.section !== undefined)
      requireValid(section, 'Unknown section')
    if ('music' in edit) {
      requireValid(section, 'Choose a song section')
      normalize(edit.music)
      section.music = edit.music
      delete section.variations
      continue
    }
    const p = section?.music ?? next.music
    if ('expand' in edit) {
      requireValid(
        edit.expand === true && p.kind !== 'song',
        'Choose a passage to expand',
      )
      const converted = explicitPassage(p, m.kind === 'song' ? m : {})
      normalize(converted)
      if (section) section.music = converted
      else next.music = converted
      continue
    }
    requireValid(
      p.kind === 'events' || p.kind === 'tab',
      'Expand the passage with {expand:true} before editing a generated event',
    )
    const original = p.events.find((e) => e.id === edit.event)
    requireValid(
      original && edit.patch && !('id' in edit.patch),
      'Unknown event or attempted ID change',
    )
    const update = (e: LessonEvent) => {
      if (
        ['notes', 'frets', 'chord', 'rest', 'mute'].some((k) =>
          Object.hasOwn(edit.patch, k),
        )
      ) {
        delete e.notes
        delete e.frets
        delete e.chord
        delete e.rest
        delete e.mute
      }
      requireValid(
        Object.keys(edit.patch).every((key) =>
          [
            'at',
            'duration',
            'notes',
            'root',
            'rest',
            'mute',
            'chord',
            'frets',
            'stroke',
            'spreadMs',
            'velocity',
          ].includes(key),
        ),
        'Unknown event field',
      )
      Object.assign(e, edit.patch)
    }
    const n = edit.occurrence
    if (n === undefined) {
      update(original)
      for (const variations of Object.values(section?.variations ?? {}))
        if (Object.hasOwn(variations, edit.event))
          update(variations[edit.event])
    } else {
      requireValid(
        section && Number.isInteger(n) && n >= 1 && n <= (section.repeat ?? 1),
        'Invalid occurrence',
      )
      const row = ((section.variations ??= {})[n] ??= {})
      if (!Object.hasOwn(row, edit.event))
        row[edit.event] = structuredClone(original)
      update(row[edit.event])
    }
  }
  return next
}

export function performanceTrack(source: PerformanceSource, a: Arrangement) {
  const byID = new Map(a.events.map((e) => [e.id, e]))
  const time = (anchor: Anchor) => {
    let ms: number
    if (typeof anchor === 'number') ms = anchor
    else if ('event' in anchor) {
      const e = byID.get(anchor.event)
      requireValid(e, 'Unknown event ' + anchor.event)
      ms = e.at
    } else {
      ms = beatTime(a.timeline.changes, anchor.beat)
    }
    requireValid(
      Number.isFinite(ms) && ms >= 0 && ms <= a.duration + 1e-6,
      'Anchor outside the performance',
    )
    return Math.min(a.duration, ms)
  }
  const ids = new Set<string>()
  // A plain song is its own loop list. Include all repeats of each section.
  const ranges: NonNullable<PerformanceSource['phrases']> = []
  if (!source.phrases?.length && source.music.kind === 'song') {
    let cursor = 0
    for (const [i, section] of source.music.sections.entries()) {
      const prefix = (section.id ?? i) + '/'
      if (!a.events[cursor]?.id.startsWith(prefix)) continue
      const from = a.timeline.sections.find(s => s.id === String(section.id ?? i))!.at
      while (a.events[cursor]?.id.startsWith(prefix)) cursor++
      const to = a.timeline.sections.findLast(s => s.id === String(section.id ?? i))!.end
      if (to - from >= 50)
        ranges.push({
          id: section.id ?? 'section-' + (i + 1),
          title: section.name,
          from,
          to,
        })
    }
  }
  const phrases = (source.phrases?.length ? source.phrases : ranges).map(
    (p) => {
      const from = time(p.from),
        to = time(p.to)
      requireValid(
        identifier(p.id) &&
          !ids.has(p.id) &&
          typeof p.title === 'string' &&
          (p.instruction === undefined || typeof p.instruction === 'string') &&
          to - from >= 50,
        'Invalid practice phrase',
      )
      ids.add(p.id)
      return { ...p, from, to }
    },
  )
  const points = (source.directions ?? [])
    .map(({ at, caption, glide = 0, ...shot }) => {
      requireValid(
        Number.isFinite(glide) &&
          glide >= 0 &&
          (caption === undefined || typeof caption === 'string'),
        'Invalid direction',
      )
      return { at: time(at), caption, glide, shot }
    })
    .sort((x, y) => x.at - y.at)
  const wide = neck(a.cues)
  const paths = new Map<number, ReturnType<typeof handPath>>()
  function sample(
    ms: number,
    size: { width: number; height: number },
    kind: GuitarState['instrument'],
    manual: Shot = {},
  ) {
    const scale = kind === 'acoustic' ? 645 : 648
    function lens(shot: Shot) {
      const view = shot.view ?? 'front'
      if (view === 'fret' && !paths.has(scale))
        paths.set(scale, handPath(a.cues, a.duration, scale))
      const preset =
        view === 'neck'
          ? wide
          : camera(size, { view, kind, zoom: 1 }, paths.get(scale)!, ms)
      return { ...preset, ...shot.camera }
    }
    const i = points.findLastIndex((p) => p.at <= ms)
    const point = points[i]
    const shot = point?.shot ?? {}
    const { view, ...patch } = { ...shot, ...manual }
    let cam = lens(shot)
    if (point && ms - point.at < point.glide) {
      const t = (ms - point.at) / point.glide
      cam = onTheWay(
        size,
        lens(points[i - 1]?.shot ?? {}),
        cam,
        t * t * (3 - 2 * t),
        scale,
      )
    }
    if (manual.view) cam = lens(manual)
    return { ...patch, camera: { ...cam, ...manual.camera } }
  }
  return {
    time,
    phrases,
    points,
    sample,
    caption: (ms: number) => points.findLast((p) => p.at <= ms)?.caption,
  }
}

type Ready = {
  source: PerformanceSource
  player: LessonPlayer
  arrangement: Arrangement
  track: ReturnType<typeof performanceTrack>
}
function sameTimeline(a: Arrangement, b: Arrangement) {
  return (
    a.duration === b.duration &&
    a.events.length === b.events.length &&
    a.events.every(
      (e, i) =>
        e.at === b.events[i].at && e.instrument === b.events[i].instrument,
    )
  )
}
export type TransportCommand = {
  action?: 'play' | 'pause' | 'seek' | 'stop'
  at?: Anchor
  section?: string
  phrase?: string
  speed?: number
  loop?: boolean | [Anchor, Anchor]
}
export const performanceCapabilities = () => ({
  version: 1,
  instruments: ['acoustic', 'electric'],
  views,
  music: [
    'note',
    'notes',
    'events',
    'tab',
    'textTab',
    'sheet',
    'chord',
    'progression',
    'scale',
    'song',
  ],
  techniques: [
    'pluck',
    'dead',
    'harmonic',
    'palmMute',
    'hammer',
    'pull',
    'bend',
    'slideTo',
    'vibrato',
    'strum',
  ],
  styles: ['pick', 'hybrid', 'fingerstyle'],
  anchors: ['milliseconds', { beat: 1 }, { event: 'section-1/0/event-1' }],
  controls: [
    'capabilities',
    'inspect',
    'validate',
    'apply',
    'transport',
    'direct',
    'preview',
    'undo',
  ],
  preview: ['frame', 'audio'],
  live: {
    usage:
      'direct merges independent controls. shot:null clears them. A new view clears the previous custom lens.',
    labels: ['note', 'interval', 'finger', 'all', 'none'],
    sections:
      'A song supplies loop sections automatically. Pass a section ID as section to transport.',
    example: {
      shot: {
        view: 'fret',
        camera: { orbit: [-0.5, -0.28], zoom: 0.57 },
        labels: 'interval',
        labelStyle: 'through',
      },
    },
    camera:
      'Orbit and roll in radians, target in guitar millimetres, zoom from 0.08 to 6. Camera moves never rewrite music.',
  },
  occurrence: 'one-based, omit for all repeats',
  example: {
    id: 'study',
    title: 'Two notes',
    play: 'music',
    music: {
      kind: 'events',
      bpm: 80,
      events: [
        { id: 'start', notes: [{ string: 2, fret: 1 }], duration: 1 },
        { id: 'end', notes: ['E4'], duration: 1 },
      ],
    },
  },
  expand:
    'Use {expand:true,section?} to turn generated music or textTab into individual events before editing.',
  edits: [
    { event: 'end', patch: { velocity: 0.6 } },
    { directions: [{ at: 0, view: 'pick' }] },
  ],
  limits: { previewMs: 10000, speed: [0.1, 3] },
  timing:
    'Beats start at 1. Durations are in beats. Resolved repeat indices start at 0.',
})
function checkShot(g: Guitar, shot: Shot, a: Arrangement) {
  const { view, ...patch } = shot
  requireValid(
    view === undefined || views.includes(view),
    'Unknown camera view',
  )
  const fields = [
    'camera',
    'hands',
    'labels',
    'markers',
    'guides',
    'hiddenLayers',
    'lighting',
    'callouts',
    'labelStyle',
    'octaves',
  ]
  requireValid(
    Object.keys(patch).every((k) => fields.includes(k)),
    'Unknown direction field',
  )
  for (const k of new Set(a.events.map((e) => e.instrument)))
    g.checkView(patch, k)
}
const problem = (e: unknown): MusicIssue => ({
  code: 'PERFORMANCE',
  message: e instanceof Error ? e.message : String(e),
  applied: false,
})
type Validation =
  | {
      ok: true
      issues: MusicIssue[]
      duration: number
      events?: Arrangement['events']
    }
  | { ok: false; issues: MusicIssue[] }

/** One independent editable performance. Preparing a candidate never claims the transport. */
export function createPerformanceSession(
  g: Guitar,
  options: {
    override?: Director
    quality?: GuitarState['quality']
    bufferLoops?: boolean
  } = {},
) {
  const cache = new Map<
    string,
    { player: LessonPlayer; arrangement: Arrangement }
  >()
  let active: Ready | undefined,
    manual: Shot = {},
    serial = 0,
    revision = 0,
    disposed = false
  const history: PerformanceSource[] = []
  function current() {
    requireValid(active && !disposed, 'No active performance')
    return active
  }
  const direct: Director = (clock, state) => {
    if (!active) return
    const size = g.viewport()
    if (!size.width || !size.height) return
    const patch = active.track.sample(
      clock.time,
      size,
      state.instrument,
      g.backend === '2D' ? { ...manual, view: 'neck' } : manual,
    )
    const over = options.override?.(clock, { ...state, ...patch }) ?? {}
    return { ...patch, ...over }
  }
  async function prepare(
    input: MusicInput | PerformanceSource,
  ): Promise<Ready | MusicIssue[]> {
    const source = editPerformance('kind' in input ? { music: input } : input)
    const key = JSON.stringify(source.music)
    let entry = cache.get(key)
    if (!entry) {
      const made = await g.prepare(source.music, {
        direct,
        bufferLoops: options.bufferLoops ?? true,
        initial: {
          hands: 'both',
          lighting: 'player',
          quality: options.quality ?? 'study',
          rig: { body: { visible: true, follow: 1 } },
        },
      })
      if (!made.ok) return made.issues
      if (disposed || cache.has(key)) made.player.destroy()
      requireValid(!disposed, 'Session destroyed')
      entry = cache.get(key) ?? {
        player: made.player,
        arrangement: made.player.arrangement,
      }
      cache.set(key, entry)
      while (cache.size > 3) {
        const old = [...cache].find(
          ([, v]) => v.player !== active?.player && v !== entry,
        )!
        cache.delete(old[0])
        old[1].player.destroy()
      }
    }
    const track = performanceTrack(source, entry.arrangement)
    for (const point of track.points)
      checkShot(g, point.shot, entry.arrangement)
    return { source, ...entry, track }
  }
  async function validate(
    input: MusicInput | PerformanceSource,
    options: { events?: boolean; warmLoop?: boolean } = {},
  ): Promise<Validation> {
    try {
      const ready = await prepare(input)
      if (Array.isArray(ready)) return { ok: false, issues: ready }
      // Overlap rendering a candidate loop with the controller round trip
      // and file save. Only apply() can claim the transport.
      const clock = options.warmLoop && active?.player.snapshot()
      if (
        clock &&
        clock.playing &&
        clock.loop &&
        clock.loop[1] <= ready.player.duration &&
        ready.player !== active?.player
      )
        void ready.player
          .warmLoop?.(clock.loop[0], clock.loop[1], clock.speed)
          .catch(() => {}) // A failed prefetch is retried on apply.
      return {
        ok: true,
        duration: ready.player.duration,
        ...(options.events && {
          events: structuredClone(ready.arrangement.events),
        }),
        issues: ready.arrangement.issues,
      }
    } catch (e) {
      return { ok: false, issues: [problem(e)] }
    }
  }
  async function apply(
    input: MusicInput | PerformanceSource | PerformanceEdit[],
    mode: 'edit' | 'open' | 'undo' = 'edit',
  ): Promise<Validation> {
    const id = ++serial
    try {
      const next = await prepare(
        Array.isArray(input) ? editPerformance(current().source, input) : input,
      )
      if (Array.isArray(next)) return { ok: false, issues: next }
      const old = active
      const changing = old && old.player !== next.player
      const aligned =
        changing && mode !== 'open' &&
        sameTimeline(old.arrangement, next.arrangement)
      if (mode !== 'open' && changing && old.player.snapshot().playing) {
        const prior = old.player.snapshot()
        if (prior.loop && prior.loop[1] <= next.player.duration)
          await next.player.warmLoop?.(
            prior.loop[0],
            prior.loop[1],
            prior.speed,
          )
        const now = old.player.snapshot()
        const boundary = old.arrangement.events.find(
          (e) => e.at > now.time + 25 * now.speed,
        )?.at
        if (boundary !== undefined) {
          const deadline = performance.now() + 1500
          while (id === serial && performance.now() < deadline) {
            const c = old.player.snapshot()
            // The next onset may have sounded during the last paint.
            // Waiting for that pose can defer a switch by an entire frame.
            const at = aligned ? old.player.handoffTime?.() ?? c.time : c.time
            if (!c.playing || at < now.time || at >= boundary) break
            await new Promise((r) => setTimeout(r, 8))
          }
        }
      }
      requireValid(id === serial && !disposed, 'Superseded performance')
      const clock = mode !== 'open' && old ? old.player.snapshot() : undefined
      if (mode === 'open') history.length = 0
      else if (mode === 'undo') history.pop()
      else if (old) {
        history.push(old.source)
        if (history.length > 20) history.shift()
      }
      // A change of hand can keep playing the same timeline. Stopping,
      // restoring and starting would draw three paused poses before
      // scheduling audio. A slow canvas can cost entire beats here.
      const shortLoop =
        clock?.loop && (clock.loop[1] - clock.loop[0]) / clock.speed <= 30000
      const resume =
        changing &&
        clock?.playing &&
        next.player.duration === old.player.duration &&
        (clock.loop ? next.player.resumeLoop : next.player.resumeTake) &&
        (shortLoop || (aligned && !clock.buffering)) &&
        g.audioState() === 'running'
      const at = resume && !shortLoop
        ? old.player.handoffTime?.() ?? clock.time
        : clock?.time
      const handoff =
        resume && at !== undefined && (clock.loop || at < next.player.duration)
      if (changing && !handoff) old.player.pause()
      active = next
      revision++
      if (mode === 'open') manual = {}
      const player = next.player
      if (handoff && clock.loop) {
        await player.resumeLoop!(clock.loop[0], clock.loop[1], at, clock.speed)
      } else if (handoff) {
        await player.resumeTake!(at, clock.speed)
      } else if (!clock || changing) {
        const loop = clock?.loop
        player.restore({
          time: Math.min(clock?.time ?? 0, player.duration),
          speed: clock?.speed ?? 1,
          loop:
            !clock && player.duration >= 50
              ? [0, player.duration]
              : loop &&
                  loop[0] === 0 &&
                  loop[1] === old?.player.duration &&
                  player.duration >= 50
                ? [0, player.duration]
                : loop && loop[1] <= player.duration
                  ? loop
                  : false,
          playing: false,
          caption: '',
        })
        if (clock?.playing) await player.play()
      } else if (!clock.playing) player.seek(clock.time)
      return {
        ok: true,
        duration: player.duration,
        issues: next.arrangement.issues,
      }
    } catch (e) {
      return { ok: false, issues: [problem(e)] }
    }
  }
  function refresh() {
    const p = current().player
    if (p.redraw) p.redraw()
    else if (!p.snapshot().playing) p.seek(p.snapshot().time)
  }
  return {
    capabilities: performanceCapabilities,
    validate,
    apply,
    // A newer studio load can still be validating while the previous one
    // waits for an onset. Only the newest request may take the transport.
    cancelPending() {
      serial++
    },
    exportPiece(id?: string, title?: string): MusicPiece {
      const source = current().source
      const { music, directions, phrases } = source
      const piece =
        'play' in source && source.play === 'music'
          ? (source as MusicPiece)
          : undefined
      return {
        ...createMusicPiece(music, {
          id: id ?? piece?.id,
          title: title ?? piece?.title,
        }),
        ...structuredClone({ directions, phrases }),
      }
    },
    get controls() {
      return structuredClone(manual)
    },
    get liveLabels() {
      return manual.labels
    },
    get hasCamera() {
      return !!(manual.camera || manual.view)
    },
    get directedView() {
      return manual.view
    },
    get player() {
      return current().player
    },
    get track() {
      return current().track
    },
    inspect() {
      const { source, player, track } = current()
      return {
        source: structuredClone(source),
        controls: structuredClone(manual),
        revision,
        clock: player.snapshot(),
        phrases: structuredClone(track.phrases),
        duration: player.duration,
        camera: g.snapshot().camera,
        backend: g.backend,
        audio: g.audioState(),
      }
    },
    undo() {
      const last = history.at(-1)
      requireValid(last, 'Nothing to undo')
      return apply(last, 'undo')
    },
    // Live controls belong to the player. A change to labels leaves the lens
    // alone, and a new lens keeps teaching overlays on screen.
    direct(shot: Shot | null, replace = false) {
      const a = current().arrangement
      requireValid(
        shot === null || (typeof shot === 'object' && !Array.isArray(shot)),
        'Supply a shot or null',
      )
      const next: Shot = replace || !shot ? {} : structuredClone(manual)
      if (shot) {
        checkShot(g, shot, a)
        if (shot.view) delete next.camera
        const camera = next.camera
        Object.assign(next, structuredClone(shot))
        if (shot.camera) next.camera = { ...camera, ...next.camera }
        checkShot(g, next, a)
      }
      manual = next
      refresh()
    },
    releaseCamera() {
      delete manual.camera
      delete manual.view
      refresh()
    },
    async transport(c: TransportCommand) {
      const { player: p, track } = current()
      if (c.section !== undefined) {
        requireValid(c.phrase === undefined, 'Choose one section')
        c = { ...c, phrase: c.section }
      }
      requireValid(
        !c.action || ['play', 'pause', 'seek', 'stop'].includes(c.action),
        'Unknown transport action',
      )
      requireValid(
        c.action !== 'seek' || c.at !== undefined || c.phrase,
        'Choose a seek position',
      )
      requireValid(
        c.speed === undefined ||
          (Number.isFinite(c.speed) && c.speed >= 0.1 && c.speed <= 3),
        'Invalid speed',
      )
      const phrase = c.phrase && track.phrases.find((x) => x.id === c.phrase)
      if (c.phrase !== undefined) requireValid(phrase, 'Unknown phrase')
      const at =
        c.at !== undefined ? track.time(c.at) : phrase ? phrase.from : undefined
      const loop = Array.isArray(c.loop)
        ? ([track.time(c.loop[0]), track.time(c.loop[1])] as [number, number])
        : phrase && c.loop !== false
          ? ([phrase.from, phrase.to] as [number, number])
          : c.loop
      const before = p.snapshot()
      if (Array.isArray(c.loop))
        requireValid(c.loop.length === 2, 'Supply a loop start and end')
      requireValid(
        loop === undefined ||
          typeof loop === 'boolean' ||
          (Array.isArray(loop) && loop[1] >= loop[0] + 50),
        'Invalid loop',
      )
      if (loop !== undefined || c.speed !== undefined) {
        // Change rate and range together. Starting twice can sound a note twice.
        p.restore({
          ...before,
          loop: loop === true ? [0, p.duration] : (loop ?? before.loop),
          speed: c.speed ?? before.speed,
          time: c.action === 'stop' ? 0 : (at ?? before.time),
        })
        if (c.action === 'play' || (!c.action && before.playing)) await p.play()
      } else if (c.action === 'stop') p.seek(0)
      else if (
        c.action === 'play' ||
        (at !== undefined && !c.action && before.playing)
      )
        await p.play(at)
      else if (at !== undefined) p.seek(at)
      else if (c.action === 'pause') p.pause()
      return p.snapshot()
    },
    async preview(type: 'frame' | 'audio', at?: Anchor, duration = 3000) {
      const { player, track } = current()
      const clock = player.snapshot()
      const ms = at === undefined ? clock.time : track.time(at)
      if (type === 'audio')
        return player.renderAudio(
          ms,
          Math.min(player.duration, ms + Math.min(10000, duration)),
        )
      requireValid(type === 'frame', 'Choose frame or audio')
      if (at === undefined) return g.capture()
      requireValid(
        !clock.playing,
        'Pause before requesting a frame at another time',
      )
      player.seek(ms)
      try {
        return await g.capture()
      } finally {
        if (
          active?.player === player &&
          !player.snapshot().playing &&
          player.snapshot().time === ms
        )
          player.seek(clock.time)
      }
    },
    destroy() {
      serial++
      disposed = true
      for (const entry of cache.values()) entry.player.destroy()
      cache.clear()
      history.length = 0
      active = undefined
    },
  }
}
