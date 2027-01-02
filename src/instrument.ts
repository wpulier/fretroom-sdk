export {
  resolveMusic,
  parseTextTab,
  type MusicInput,
  type Arrangement,
  type MusicResult,
} from './authoring.ts'
import { cachedPluckContacts } from './hands.ts'
import * as T from 'three/webgpu'
import { Studio } from './studio.ts'
import {
  initial,
  patchState,
  sounding,
  checkAddress,
  type Patch,
  type Cue,
  type GuitarState,
} from './program.ts'
import { Sound } from './sound.ts'
import { score, scheduleAudio } from './score.ts'
import {
  smooth,
  type PerformanceFrame,
  type Digit,
  type DigitPose,
} from './performance.ts'
import type { Kind, Spec, Point } from './music.ts'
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
export { softShadow } from './soft-shadow.ts'

export type InstrumentOptions = {
  model: Kind
  assets?: string
  initial?: Patch
  /** Opt in to GPU presentation. Call afterRender after each host render. */
  gpuHands?: boolean
}
export type PerformanceAudio = {
  /** Schedule an immutable score window. Audio time in seconds, score in ms. */
  schedule(when: number, from?: number, to?: number, speed?: number): void
  stop(): void
  destroy(): void
}

export type Instrument = {
  prepareAudio(
    context: AudioContext | OfflineAudioContext,
    destination?: AudioNode,
  ): Promise<PerformanceAudio>
  afterRender(renderer: T.WebGPURenderer): void
  readonly root: T.Group
  readonly duration: number
  readonly time: number
  set(patch: Patch): void
  program(cues: readonly Cue[]): void
  /** Pose one moment. `shutter` is how many milliseconds the picture lasts: a
      ringing string blurs over that time. Leave it out for a sharp still. */
  updateAt(timeMs: number, options?: { shutter?: number }): PerformanceFrame
  snapshot(): GuitarState
  prepareQuality(): Promise<void>
  part(id: string): T.Object3D | undefined
  contact(string: number): T.Object3D
  anchor(string: number, fret: number): T.Vector3
  pose(hand: 'fret' | 'pick', digit: Digit, override: DigitPose): void
  release(hand: 'fret' | 'pick', digit: Digit, durationMs?: number): void
  destroy(): void
}

/** Units are local millimetres. The host owns the scene, camera and time. */
export async function createInstrument({
  model,
  assets,
  initial: patch = {},
  gpuHands = false,
}: InstrumentOptions): Promise<Instrument> {
  if (model !== 'acoustic' && model !== 'electric')
    throw RangeError('Unknown guitar')
  const url = new URL(
    assets ?? '.',
    assets ? document.baseURI : import.meta.url,
  ).href.replace(/\/$/, '')
  const res = await fetch(url + '/models/' + model + '.json')
  if (!res.ok) throw Error('Missing instrument specification')
  const spec: Spec = await res.json()
  const specs = { acoustic: spec, electric: spec }
  const studio = new Studio(url)
  studio.compute = gpuHands
  const { root } = studio
  root.name = model
  const contacts = spec.paths.map(({ string }) => {
    const node = new T.Group()
    node.name = 'contact.' + string
    root.add(node)
    return node
  })
  const assertModel = (p: Patch) => {
    if (p.instrument && p.instrument !== model)
      throw RangeError('Each instance has a fixed instrument')
  }
  assertModel(patch)
  let base = patchState(initial(), { instrument: model, ...patch }, specs)
  let current = base,
    sequence: ReturnType<typeof score> | undefined,
    time = 0,
    destroyed = false
  const tracks = new Set<PerformanceAudio>()
  const overrides = new Map<
    string,
    {
      side: 'fret' | 'pick'
      digit: Digit
      pose: DigitPose
      end?: number
      span?: number
    }
  >()
  const guard = () => {
    if (destroyed) throw Error('Instrument destroyed')
  }
  function stateAt(ms: number, commit = false) {
    let state = sequence?.sample(ms) ?? base
    for (const [key, edit] of overrides) {
      const { side, digit, pose, end, span } = edit
      if (end !== undefined && ms >= end) {
        if (commit) overrides.delete(key)
        continue
      }
      const rig = structuredClone(state.rig),
        hand = (rig[side] ??= {})
      const fingers = (hand.fingers ??= {})
      const value = { ...fingers[digit], ...pose }
      if (end !== undefined && span) {
        const k = smooth((end - ms) / span)
        for (const name of ['lift', 'twist', 'spread', 'pressure'] as const)
          if (pose[name] !== undefined) {
            const original =
              fingers[digit]?.[name] ?? (name === 'pressure' ? 1 : 0)
            value[name] = original + (pose[name]! - original) * k
          }
        if (pose.offset)
          value.offset = pose.offset.map(
            (n, i) => n * k + (1 - k) * (fingers[digit]?.offset?.[i] ?? 0),
          ) as Point
      }
      fingers[digit] = value
      state = patchState(state, { rig }, specs)
    }
    return state
  }
  // Active live edits need a fresh contact decision. Never remove an
  // override while probing a future release for the audio scheduler.
  const contactsAt = new Map<string, boolean>()
  function reaches(at: number, s: number, player?: Digit | 'pick') {
    if (
      !player ||
      player === 'pick' ||
      !sequence ||
      !overrides.has('pick' + player)
    )
      return true
    const key = at + '/' + s + '/' + player
    const cached = contactsAt.get(key)
    if (cached !== undefined) return cached
    const st = stateAt(at)
    const motions = sounding(st, spec.scale).map((n) => ({
      s: n.s,
      fret: n.actual,
      bend: st.bends[n.s] ?? 0,
      hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
    }))
    const ok =
      st.rig.pick?.fingers?.[player]?.pressure !== 0 &&
      cachedPluckContacts({ ...st, spec, motions, ...sequence.gestures(at) }, [
        { s, player },
      ])[0]
    contactsAt.set(key, ok)
    return ok
  }
  function updateAt(ms: number, { shutter = 0 }: { shutter?: number } = {}) {
    guard()
    if (!Number.isFinite(ms) || ms < 0)
      throw RangeError('Invalid instrument time')
    if (!Number.isFinite(shutter) || shutter < 0)
      throw RangeError('Invalid shutter time')
    time = ms
    const state = stateAt(ms, true)
    current = state
    const gestures = sequence?.gestures(ms)
    if (overrides.size)
      for (const h of gestures?.strokes ?? []) {
        if (
          h.type === 'pluck' &&
          !h.hybrid &&
          !reaches(ms - h.age, h.string, h.player)
        )
          h.ended = true
      }
    const notes = sounding(state, spec.scale)
    const frame = studio.setPose({
      spec,
      view: 0,
      range: [1, 5],
      horizontal: false,
      relative: false,
      notes,
      motions: notes.map((n) => ({
        s: n.s,
        fret: n.actual,
        bend: state.bends[n.s] ?? 0,
        hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
      })),
      ...gestures,
      shutter,
      hands: state.hands,
      rig: state.rig,
      physics: state.physics,
      fingers: state.fingers,
      tuning: state.tuning,
      capo: state.capo,
      edits: state.parts,
      solo: state.solo ?? undefined,
      detailed: state.quality === 'studio',
    })
    for (const s of frame.strings)
      contacts[6 - s.string].position.fromArray(s.pad)
    root.updateWorldMatrix(true, true)
    return frame
  }
  try {
    await studio.loadModels([spec])
    updateAt(0)
  } catch (err) {
    studio.dispose()
    throw err
  }
  return {
    root,
    afterRender(renderer) {
      guard()
      studio.afterRender(renderer)
    },
    get duration() {
      return sequence?.duration ?? 0
    },
    get time() {
      return time
    },
    set(p) {
      guard()
      assertModel(p)
      base = patchState(sequence?.sample(time) ?? base, p, specs)
      sequence = undefined
      for (const track of tracks) track.destroy()
      updateAt(time)
    },
    program(cues) {
      guard()
      for (const cue of cues) assertModel(cue.set ?? {})
      sequence = score(base, cues, specs, cachedPluckContacts)
      contactsAt.clear()
      for (const track of tracks) track.destroy()
      updateAt(0)
    },
    updateAt,
    snapshot: () => structuredClone(current),
    async prepareAudio(context, destination = context.destination) {
      guard()
      const seq = sequence
      if (!seq) throw Error('Program the instrument before preparing its audio')
      const res = await fetch(url + '/audio/index.json')
      if (!res.ok) throw Error('Missing recording index')
      guard()
      const sound = new Sound(await res.json(), () => {}, url)
      sound.attach(context, destination)
      try {
        await Promise.all(
          seq.voices.map((v) =>
            sound.load(
              model,
              v.s,
              v.recording ?? v.f,
              context,
              v.release?.intensity ?? v.velocity,
              v.take,
            ),
          ),
        )
        guard()
        if (sequence !== seq)
          throw Error('The program changed while preparing audio')
      } catch (error) {
        sound.output?.disconnect()
        throw error
      }
      const track: PerformanceAudio = {
        schedule(when, from = 0, to = seq.duration, speed = 1) {
          guard()
          if (!tracks.has(track) || sequence !== seq)
            throw Error('Prepare audio for the current program')
          if (
            ![when, from, to, speed].every(Number.isFinite) ||
            when < 0 ||
            from < 0 ||
            from >= to ||
            to > seq.duration ||
            speed < 0.05 ||
            speed > 4
          )
            throw RangeError('Invalid performance window')
          const voices = overrides.size
            ? seq.voices.filter(
                (v) =>
                  v.type !== 'pluck' ||
                  v.hybrid ||
                  v.at >= to ||
                  v.end <= from ||
                  reaches(v.at, v.s, v.player),
              )
            : seq.voices
          scheduleAudio(sound, { ...seq, voices }, from, to, when, speed)
        },
        stop: () => sound.stop(),
        destroy() {
          if (!tracks.delete(track)) return
          sound.stop()
          sound.output?.disconnect()
          sound.bank.clear()
        },
      }
      tracks.add(track)
      return track
    },
    async prepareQuality() {
      guard()
      await studio.loadGallery(model)
      if (!destroyed) updateAt(time)
    },
    part(id) {
      guard()
      const r = studio.active!
      return (
        (r.detail?.group.visible && r.detail.components.get(id)?.object) ||
        r.components.get(id)?.object
      )
    },
    contact(string) {
      guard()
      checkAddress({ string, fret: 0 }, spec)
      return contacts[6 - string]
    },
    anchor(string, fret) {
      guard()
      checkAddress({ string, fret }, spec)
      return new T.Vector3(...spec.frames[string + ':' + fret].contact)
    },
    pose(side, digit, pose) {
      guard()
      patchState(
        current,
        { rig: { [side]: { fingers: { [digit]: pose } } } },
        specs,
      )
      contactsAt.clear()
      overrides.set(side + digit, { side, digit, pose: structuredClone(pose) })
      updateAt(time)
    },
    release(side, digit, span = 120) {
      guard()
      if (!Number.isFinite(span) || span < 0)
        throw RangeError('Invalid release duration')
      const edit = overrides.get(side + digit)
      if (edit) {
        contactsAt.clear()
        edit.end = time + span
        edit.span = span
        updateAt(time)
      }
    },
    destroy() {
      if (!destroyed) {
        destroyed = true
        for (const track of tracks) track.destroy()
        overrides.clear()
        studio.dispose()
      }
    },
  }
}
