import { Studio, frame, project as projectPoint } from './studio.ts'
import { Sound } from './sound.ts'
import type { FrameOptions } from './board-types.ts'
import type { Kind, Spec, Point, Exercise, Spot } from './music.ts'
import type { Configuration } from './guitar.ts'

export type { FrameOptions, Edits } from './board-types.ts'
export type { Spec, Exercise, Spot } from './music.ts'
export type BoardConfig = Pick<Configuration, 'renderer' | 'assets'> & {
  onGraphicsError?: (error: unknown) => void
  onAudioError?: () => void
  /** Use temporal antialiasing on live 3D draws. Cached stills use supersampling. */
  temporal?: boolean
  /** @deprecated Reserved. Packaged model textures are selected automatically. */
  compressed?: boolean
}
export interface Projection {
  project(point: Point, width: number, height: number): number[]
  pick(x: number, y: number): string | undefined
}
function projection(
  camera: ReturnType<typeof frame>,
  studio?: Studio,
): Projection {
  return {
    project: (point, width, height) =>
      projectPoint(camera, point, width, height),
    pick: (x, y) => studio?.pick(x, y, camera),
  }
}

/** Compute a camera without rendering, for custom HTML or SVG overlays. */
export function boardFrame(
  options: FrameOptions,
  width: number,
  height: number,
): Projection {
  return projection(frame(options, width, height))
}
export function project(
  view: Projection,
  point: Point,
  width: number,
  height: number,
) {
  return view.project(point, width, height)
}

/** Many canvases share one graphics context, instrument library and audio clock.
 * Note scheduling uses audio-clock seconds. Stroke ages are milliseconds. */
export async function createBoards(config: BoardConfig = {}) {
  const url = new URL(
    config.assets ?? '.',
    config.assets ? document.baseURI : import.meta.url,
  ).href.replace(/\/$/, '')
  const read = async (name: string) => {
    const r = await fetch(url + '/' + name + '.json')
    if (!r.ok) throw Error('Could not load ' + name)
    return r.json()
  }
  const [acoustic, electric, samples] = await Promise.all([
    read('models/acoustic'),
    read('models/electric'),
    read('audio/index'),
  ])
  const specs: Record<Kind, Spec> = { acoustic, electric }
  const flags = new URLSearchParams()
  if (config.renderer === '2d') flags.set('flat', '')
  if (config.renderer === 'webgl2') flags.set('gl', '')
  if (config.temporal) flags.set('traa', '')
  const studio = new Studio(url, flags)
  const sound = new Sound(samples, config.onAudioError ?? (() => {}), url)
  let disposed = false
  function fallback(error?: unknown) {
    if (disposed) return
    studio.dispose()
    studio.backend = '2D'
    config.onGraphicsError?.(error)
  }
  studio.failure = () => {
    if (!disposed) config.onGraphicsError?.(Error('Graphics device lost'))
  }
  try {
    await studio.init([acoustic, electric])
  } catch (error) {
    fallback(error)
  }
  const audio = {
    get enabled() {
      return !!sound.ctx && sound.ctx.state !== 'closed'
    },
    get now() {
      return sound.now
    },
    get log() {
      return sound.log.map((n) => ({ ...n }))
    },
    get live() {
      return sound.live.map(({ s, f, view, start }) => ({ s, f, view, start }))
    },
    prepare: (k: Kind, notes: Spot[]) => sound.prepare(k, notes),
    load: (k: Kind, s: number, f: number) =>
      sound.prepare(k, [{ s, f, role: '' }]),
    swap: (kind: Kind) => sound.swap(kind),
    stop: () => sound.stop(),
    mute: (s: number) => sound.mute(s),
    cancelPending() {
      sound.invalid++
    },
    strokes: (view: number) => sound.strokes(view),
    technique: (kind: Kind, exercise: Exercise, time: number) =>
      sound.technique(kind, exercise, time),
    pluck: (kind: Kind, s: number, f: number, view: number, cents = 0) =>
      sound.pluck(kind, s, f, view, cents),
    note(
      kind: Kind,
      s: number,
      f: number,
      view: number,
      when = sound.now,
      offset = 0,
      cents = 0,
    ) {
      sound.note(kind, s, f, view, when, offset, cents)
    },
    retune(view: number, cents: (string: number) => number) {
      for (const v of sound.live)
        if (v.view === view)
          v.node.detune.setTargetAtTime(v.bias + cents(v.s), sound.now, 0.018)
    },
  }
  return {
    get backend() {
      return studio.backend
    },
    specs: structuredClone(specs),
    audio,
    prepareQuality: (kind: Kind) => studio.loadGallery(kind),
    draw(canvas: HTMLCanvasElement, options: FrameOptions, cache = false) {
      if (disposed) throw Error('Board collection has been destroyed')
      const cam = studio.draw(
        canvas,
        { ...options, spec: specs[options.spec.id] },
        cache,
      )
      return cam ? projection(cam, studio) : undefined
    },
    visibleParts: () =>
      Array.from(studio.active?.components ?? [])
        .filter(([, v]) => v.object.visible)
        .map(([id]) => id),
    fallback,
    destroy() {
      if (disposed) return
      disposed = true
      sound.stop()
      if (sound.ctx && 'close' in sound.ctx) void sound.ctx.close()
      studio.dispose()
    },
  }
}
export type Boards = Awaited<ReturnType<typeof createBoards>>
