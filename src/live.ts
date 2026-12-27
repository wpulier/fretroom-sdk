import {
  arranging,
  resolveMusic,
  musicFailure,
  mapMarkers,
  type MusicIssue,
  type Arrangement,
  type MusicInput,
  type LessonEvent,
  type LessonNote,
  type ResolvedEvent,
} from './authoring.ts'
import {
  scoring,
  type Program,
  type MutableProgram,
  type Score,
} from './score.ts'
import { inTurns } from './turns.ts'
import type { Guitar } from './guitar.ts'
import type { Patch, GuitarState } from './program.ts'
import type { Sound } from './sound.ts'
import type { Kind, Spec } from './music.ts'
import { cachedPluckContacts } from './hands.ts'

export type MusicView = Pick<
  Patch,
  | 'labels'
  | 'octaves'
  | 'hands'
  | 'camera'
  | 'hiddenLayers'
  | 'quality'
  | 'lighting'
  | 'labelStyle'
> & { map?: 'full' | 'current' }
export type ChangeOptions = { when?: 'nextBeat' | 'now'; correct?: boolean }
export type Revision = {
  id: number
  ok: boolean
  at?: number
  beat?: number
  deferred?: boolean
  reason?: string
  issues: MusicIssue[]
}
export type RevisionRequest = Promise<Revision> & {
  readonly id: number
  readonly proposedAt?: number
  readonly proposedBeat?: number
}
export type LessonPlayer = Program & {
  /** Reports the accepted musical boundary, cancellation or rejection. */
  onRevision(handler: (result: Revision) => void): () => void
  readonly arrangement: Arrangement
  /** Return an editable snapshot of the current performance in milliseconds. */
  exportMusic(): MusicInput
  show(options?: MusicView): void
  view(options: MusicView): void
  changeChord(chord: string, options?: ChangeOptions): RevisionRequest
  edit(
    id: string,
    patch: Partial<LessonEvent>,
    options?: ChangeOptions,
  ): RevisionRequest
  destroy(): void
}
export type PrepareResult =
  | { ok: true; player: LessonPlayer; issues: MusicIssue[] }
  | { ok: false; issues: MusicIssue[] }
export type Audition = (
  | { chord: string; stroke?: 'up' | 'down' }
  | ({ note: string | number } & LessonNote)
) & { durationMs?: number }

type Host = {
  guitar: Guitar
  resolve: (
    ...args: Parameters<typeof resolveMusic>
  ) => Promise<ReturnType<typeof resolveMusic>>
  specs: Record<Kind, Spec>
  sound: () => Sound | undefined
  transport: (
    seq: Score,
    decorate: (n: GuitarState) => GuitarState,
  ) => MutableProgram
  owns: (program: Program) => boolean
  guard: () => void
}

function diagnose(e: unknown) {
  return musicFailure(e).issues
}
function invalid(message: string, code = 'EDIT'): MusicIssue[] {
  return [{ code, message, applied: false }]
}
function verify(a: Arrangement, plan: Score) {
  // A dead stroke still produces an attack. Mutes and rests do not.
  const heard = new Set(plan.voices.map((v) => v.s + '@' + v.at))
  for (let i = 0; i < a.events.length; i++) {
    const e = a.events[i],
      next = a.events[i + 1]?.at ?? a.duration
    for (const n of e.notes) {
      if (heard.has(n.string + '@' + e.at)) continue
      if (
        plan.voices.some(
          (v) =>
            v.at >= e.at &&
            v.at < next &&
            v.s === n.string &&
            v.type === 'strum',
        )
      )
        continue
      return {
        issues: [
          {
            code: 'CONTACT',
            eventId: e.id,
            location: n.location,
            original: n,
            message:
              'The picking hand misses string ' +
              n.string +
              '. Change the picking finger or grip.',
            applied: false,
          },
        ],
      }
    }
  }
  return { plan }
}

export async function prepareMusic(
  host: Host,
  input: MusicInput,
): Promise<PrepareResult> {
  const g = host.guitar
  const base = g.snapshot()
  const defaults = {
    instrument: base.instrument,
    tuning: base.tuning,
    capo: base.capo,
  }
  const result = await host.resolve(input, defaults)
  if (!result.ok) return result
  try {
    let current = result.arrangement
    await Promise.all(
      [...new Set(current.events.map((e) => e.instrument))].map((k) =>
        g.prepareInstrument(k),
      ),
    )
    host.guard()
    const first = verify(
      current,
      await inTurns(
        scoring(base, current.cues, host.specs, cachedPluckContacts),
        host.guard,
      ),
    )
    if (!first.plan) return { ok: false, issues: first.issues }
    const plan = first.plan
    const view: MusicView = { map: current.map.length ? 'full' : 'current' }
    let alive = true,
      latest = 0
    function guard() {
      host.guard()
      if (!alive) throw Error('Lesson player destroyed')
    }
    let explicitMap = false
    function overlay() {
      return view.map === 'full' &&
        !(
          (view.hands ?? base.hands) === 'both' &&
          view.camera?.whole !== false &&
          !view.camera?.target &&
          !view.camera?.range &&
          !explicitMap
        )
        ? mapMarkers(current, view.labels ?? base.labels)
        : []
    }
    let markers = overlay()
    function framing(): Patch['camera'] {
      if (
        (view.hands ?? base.hands) === 'both' &&
        view.camera?.whole !== false &&
        !view.camera?.target &&
        !view.camera?.range
      )
        return {
          whole: true,
          horizontal: true,
          zoom: 1.54,
          roll: Math.PI,
          orbit: [0.07, 0.06],
        }
      if (
        view.map !== 'full' ||
        !markers.length ||
        view.camera?.target ||
        view.camera?.range
      )
        return {}
      const frets = markers.map((m) => m.fret || current.events[0].capo || 1)
      const top = host.specs[current.events[0].instrument].frets
      return {
        whole: false,
        zoom: 1,
        roll: Math.PI,
        range: [
          Math.max(0, Math.min(...frets) - 1),
          Math.min(top, Math.max(...frets) + 1),
        ],
        autoFit: false,
        horizontal: true,
      }
    }
    function playerRig(n: GuitarState) {
      if (n.rig.body?.visible !== undefined) return n.rig
      const visible =
        !!(view.camera?.whole ?? framing()?.whole) &&
        (view.hands ?? n.hands) === 'both'
      return { ...n.rig, body: { ...n.rig.body, visible } }
    }
    const raw = host.transport(plan, (n) => ({
      ...n,
      rig: playerRig(n),
      markers,
      quality: view.quality ?? n.quality,
      labels: view.labels ?? n.labels,
      octaves: view.octaves ?? n.octaves,
      hands: view.hands ?? n.hands,
      lighting: view.lighting ?? n.lighting,
      labelStyle: view.labelStyle ?? n.labelStyle,
      hiddenLayers: view.hiddenLayers ?? n.hiddenLayers,
      camera: { ...n.camera, ...framing(), ...view.camera },
    }))
    function update(p: MusicView) {
      guard()
      if (p.map) explicitMap = true
      const camera = { ...view.camera, ...p.camera }
      Object.assign(view, structuredClone(p), { camera })
      markers = overlay()
      const { map, ...options } = view
      if (host.owns(raw))
        g.set({
          ...options,
          markers,
          rig: playerRig(base),
          camera: { ...framing(), ...view.camera },
        })
    }

    async function revise(
      id: string | undefined,
      patch: Partial<LessonEvent>,
      options: ChangeOptions = {},
    ): Promise<Revision> {
      guard()
      const request = ++latest,
        generation = raw.generation
      const reject = (issues: MusicIssue[]): Revision => ({
        id: request,
        ok: false,
        issues,
      })
      const obsolete = () =>
        !alive || latest !== request || raw.generation !== generation
      if (
        patch.at !== undefined ||
        patch.duration !== undefined ||
        patch.id !== undefined
      )
        return reject(
          invalid(
            'Edit note content in place. Prepare a new passage to change its timing or IDs.',
          ),
        )
      // Return control before the planning work so rapid successive edits coalesce.
      await Promise.resolve()
      if (obsolete())
        return reject(
          invalid(
            'Superseded by a newer edit or transport change.',
            'CANCELLED',
          ),
        )
      const start = raw.cursor()
      const now = options.when === 'now'
      if (patch.chord !== undefined && !patch.chord.trim())
        return reject(invalid('Supply a chord symbol.', 'CHORD'))
      const snapshot = raw.snapshot()
      const limit = snapshot.loop ? snapshot.loop[1] : current.duration
      if (id !== undefined && !current.events.some((e) => e.id === id))
        return reject(invalid('Unknown event ID.', 'EVENT_ID'))
      const targets = current.events.filter((e) =>
        id !== undefined
          ? e.id === id
          : e.at >= start && e.at < limit && !e.input.rest && !e.input.mute,
      )
      if (now && !id && snapshot.playing) {
        const previous = current.events.findLast(
          (e) => e.at <= start && e.notes.length > 0,
        )
        if (previous && previous !== targets[0]) targets.unshift(previous)
      }
      try {
        for (const [index, target] of targets.entries()) {
          if (
            snapshot.playing &&
            ((!now && target.at < raw.cursor() + 30 * snapshot.speed) ||
              (now && id !== undefined && target.at + target.duration <= start))
          )
            continue
          const changed = {
            ...target.input,
            ...patch,
            id: target.id,
            at: 0,
            duration: target.duration,
          }
          // Unedited note durations are stored in their source units. This
          // isolated event is resolved in milliseconds.
          if (!patch.notes && changed.notes)
            changed.notes = changed.notes.map((n, i) =>
              typeof n === 'object'
                ? { ...n, duration: target.notes[i]?.duration }
                : n,
            )
          if (patch.frets) {
            delete changed.chord
            delete changed.notes
            delete changed.rest
            delete changed.mute
          }
          if (patch.rest || patch.mute) {
            delete changed.chord
            delete changed.frets
            delete changed.notes
            delete changed.stroke
          }
          if (patch.chord) {
            delete changed.root
            delete changed.notes
            delete changed.frets
            delete changed.rest
            delete changed.mute
          }
          if (patch.notes) {
            delete changed.chord
            delete changed.frets
            delete changed.rest
            delete changed.mute
            if (!patch.stroke) delete changed.stroke
          }
          // Preserve the previous physical position for legato and for
          // ranking neighbouring notes. The full rebuild checks the exit.
          const before = current.events[current.events.indexOf(target) - 1]
          const legato = changed.notes?.some(
            (n) =>
              typeof n === 'object' &&
              (n.technique === 'pull' || n.technique === 'hammer'),
          )
          const context: LessonEvent[] =
            legato &&
            before?.notes.length &&
            before.instrument === target.instrument
              ? [
                  {
                    at: 0,
                    duration: 1,
                    id: target.id + '-context',
                    notes: before.notes.map(({ string, fret }) => ({
                      string,
                      fret,
                    })),
                  },
                ]
              : []
          const next = await host.resolve({
            kind: 'events',
            events: [...context, { ...changed, at: context.length }],
            timebase: 'ms',
            instrument: target.instrument,
            tuning: target.tuning,
            capo: target.capo,
            style: target.style,
            position: target.position,
            root: target.root,
            correct: options.correct ?? target.correct,
          })
          if (!next.ok) return reject(next.issues)
          const ev = next.arrangement.events.at(-1)!
          ev.input.at = changed.at
          const bank = host.sound()
          if (bank?.ctx)
            await Promise.all(
              ev.notes.map((n) =>
                bank.load(
                  ev.instrument,
                  n.string,
                  n.fret ? n.fret + ev.capo : ev.capo,
                ),
              ),
            )
          if (obsolete())
            return reject(
              invalid(
                'Superseded by a newer edit or transport change.',
                'CANCELLED',
              ),
            )
          const sweep =
            target.input.stroke || target.input.chord || target.input.frets
              ? (target.notes.length - 1) *
                (target.input.spreadMs ??
                  Math.min(18, target.duration / (2 * target.notes.length)))
              : 0
          const at =
            now && snapshot.playing
              ? Math.max(
                  raw.cursor() + 65 * snapshot.speed,
                  target.at <= start ? target.at + sweep + 1 : 0,
                )
              : target.at
          if (at >= limit) continue
          const events = structuredClone(current.events)
          const k = events.findIndex((x) => x.id === target.id)
          if (now && snapshot.playing && at > target.at) {
            const end = events[k + 1]?.at ?? limit
            if (at >= end) continue
            ev.id = 'live-' + request
            while (events.some((x) => x.id === ev.id)) ev.id += '-new'
            ev.duration = end - at
            if (ev.duration < 1) continue
            events[k].duration = at - target.at
            for (const n of events[k].notes)
              if (n.duration)
                n.duration = Math.min(n.duration, events[k].duration)
            events.splice(k + 1, 0, ev)
          } else {
            ev.id = target.id
            events[k] = ev
          }
          ev.at = at
          ev.input.id = ev.id
          ev.beatMs = target.beatMs
          ev.beat = target.beat + (at - target.at) / target.beatMs
          ev.section = target.section
          ev.sourceId = target.sourceId
          // Keep all untouched choices fixed. A chord change lasts until the
          // next authored change, while edit(id, ...) changes one event.
          if (!id && target.input.chord) {
            for (let n = events.indexOf(ev) + 1; n < events.length; n++) {
              const old = events[n]
              if (
                old.input.chord !== target.input.chord ||
                old.section !== target.section ||
                old.instrument !== target.instrument
              )
                break
              old.notes = structuredClone(ev.notes)
              old.root = ev.root
              old.input.chord = patch.chord
            }
          }
          // Between the steps the lesson plays on. Whatever becomes too late
          // meanwhile moves on to the next attack.
          const candidate = await inTurns(
            revising(current, events, next.issues),
            guard,
          )
          const checked = verify(
            candidate,
            await inTurns(
              scoring(base, candidate.cues, host.specs, cachedPluckContacts),
              guard,
            ),
          )
          if (!checked.plan) return reject(checked.issues)
          // A sound that is late holds the clock, and the edit waits with it.
          while (raw.held && !obsolete())
            await new Promise((done) => setTimeout(done, 20))
          if (obsolete())
            return reject(
              invalid('Superseded by a newer request.', 'CANCELLED'),
            )
          if (
            snapshot.playing &&
            at - raw.cursor() <
              (now
                ? 3 * snapshot.speed
                : Math.max(40 * snapshot.speed, checked.plan.lead(at)))
          )
            continue
          const prior = current
          current = candidate
          try {
            raw.replace(checked.plan, at)
          } catch (error) {
            current = prior
            throw error
          }
          const deferred = !now && index > 0
          return {
            id: request,
            ok: true,
            at,
            beat: ev.beat,
            deferred,
            reason: deferred
              ? 'Waiting for the grip and samples to be ready.'
              : undefined,
            issues: next.issues,
          }
        }
        return reject(
          invalid(
            'No reachable attack remains in this passage.',
            'NO_FUTURE_ATTACK',
          ),
        )
      } catch (e) {
        return reject(diagnose(e))
      }
    }
    const listeners = new Set<(result: Revision) => void>()
    function request(
      id: string | undefined,
      patch: Partial<LessonEvent>,
      options?: ChangeOptions,
    ): RevisionRequest {
      guard()
      const cursor = raw.cursor()
      const proposed = current.events.find((e) =>
        id !== undefined ? e.id === id : e.notes.length && e.at >= cursor,
      )
      const pending = revise(id, structuredClone(patch), options).then(
        (result) => {
          if (alive)
            for (const handler of [...listeners]) {
              try {
                handler(structuredClone(result))
              } catch (error) {
                console.error(error)
              }
            }
          return result
        },
      )
      return Object.assign(pending, {
        id: latest,
        proposedAt: proposed?.at,
        proposedBeat: proposed?.beat,
      })
    }
    const player: LessonPlayer = {
      onRevision(fn) {
        guard()
        listeners.add(fn)
        return () => {
          listeners.delete(fn)
        }
      },
      get arrangement() {
        return structuredClone(current)
      },
      exportMusic() {
        return structuredClone(exportMusic(current))
      },
      get duration() {
        return raw.duration
      },
      play(ms) {
        guard()
        return raw.play(ms)
      },
      pause() {
        guard()
        raw.pause()
      },
      seek(t) {
        guard()
        raw.seek(t)
      },
      speed(v) {
        guard()
        raw.speed(v)
      },
      follow(media, offset) {
        guard()
        return raw.follow(media, offset)
      },
      restore(v) {
        guard()
        raw.restore(v)
      },
      loop(range) {
        guard()
        raw.loop(range)
      },
      snapshot: raw.snapshot,
      onEnd(fn) {
        guard()
        return raw.onEnd(fn)
      },
      show(p = {}) {
        guard()
        update(p)
        raw.seek(0)
      },
      view: update,
      changeChord(chord, options) {
        return request(undefined, { chord }, options)
      },
      edit(id, patch, options) {
        return request(id, patch, options)
      },
      destroy() {
        if (!alive) return
        alive = false
        latest++
        listeners.clear()
        if (host.owns(raw)) g.stop()
      },
    }
    return { ok: true, player, issues: current.issues }
  } catch (error) {
    return { ok: false, issues: diagnose(error) }
  }
}

// Export the resolved choices, including pinning the chosen voicings. Split on
// instrument or setup changes so the same definition works away from this guitar.
function exportMusic(a: Arrangement): MusicInput {
  const sections: Extract<MusicInput, { kind: 'song' }>['sections'] = []
  const groups = new Map(a.cues.map((c) => [c.at, c]))
  let key = '',
    offset = 0,
    end = 0,
    events: LessonEvent[] = []
  for (const e of a.events) {
    const group = JSON.stringify([
      e.section,
      e.instrument,
      e.tuning,
      e.capo,
      e.beatMs,
      e.style,
    ])
    if (group !== key) {
      key = group
      offset = end
      events = []
      sections.push({
        name: e.section ?? '',
        music: {
          kind: 'events',
          timebase: 'ms',
          events,
          instrument: e.instrument,
          tuning: e.tuning,
          capo: e.capo,
          bpm: 60000 / e.beatMs,
          style: e.style,
        },
      })
    }
    const { mute, rest, spreadMs, velocity } = e.input
    const strum = groups.get(e.at)?.actions?.find((a) => a.type === 'strum')
    const stroke = strum?.direction
    events.push({
      id: e.id,
      at: e.at - offset,
      duration: e.duration,
      root: e.root,
      mute,
      rest,
      spreadMs,
      velocity,
      stroke,
      notes: e.notes.map(({ midi, ...n }) => ({ ...n, pitch: midi })),
    })
    end = Math.max(
      end,
      e.at + e.duration,
      ...e.notes.map((n) => e.at + (n.duration ?? 0)),
    )
  }
  return sections.length === 1 ? sections[0].music : { kind: 'song', sections }
}

// Save edits as ordinary timed events. Preserve per-section tuning and stable
// occurrence IDs in the resolved arrangement. The author still owns the input.
const revising = (
  current: Arrangement,
  events: ResolvedEvent[],
  issues: MusicIssue[],
) =>
  arranging({
    ...current,
    events,
    issues: [...current.issues, ...issues],
  })
