import type { ResolvedEvent, Intent } from './authoring.ts'
import type { Attack, ClockState } from './score.ts'
import {
  touchAt,
  type GuitarState,
  type Action,
  type Finger,
} from './program.ts'

export type Contact = Readonly<{
  string: number
  /** Physical location, including the capo. Null means omitted. */
  fret: number | null
  display: number | null
  finger?: Finger
  midi?: number
  barre: boolean
  silent: boolean
  held: boolean
  pressure?: string
}>
export type Strike = Readonly<{
  string: number
  at: number
  end: number
  type: string
  intent?: Readonly<Intent>
  player?: Action['player']
  direction?: Action['direction']
  stroke: boolean
  velocity: number
  remaining: number
  missed: boolean
  midi: number
  path: readonly Readonly<{ at: number; fret: number; bend: number }>[]
}>
export type Movement = Readonly<{
  index: number
  id: string
  sourceId: string
  section?: string
  writtenAt?: number
  beat?: number
  beatMs?: number
  chord?: string
  key?: string
  timing: 'written' | 'generated' | 'cue'
  at: number
  instrument: GuitarState['instrument']
  capo: number
  tuning: readonly number[]
  contacts: readonly Contact[]
  released: readonly Contact[]
  strikes: readonly Strike[]
  muted: readonly number[]
  rest: boolean
  caption?: string
}>
export interface PerformanceTimeline {
  readonly version: 1
  readonly duration: number
  readonly actions: readonly Movement[]
  at(
    time: number,
    loop?: ClockState['loop'],
  ): {
    current?: Movement
    next?: Movement
    change?: Movement
    sounding: readonly Strike[]
  }
}

type Key = {
  at: number
  state: GuitarState
  actions: Action[]
  rest?: boolean
  caption?: string
  barre?: { strings: number[]; fret: number }
}

function upper(rows: readonly { at: number }[], time: number, lower = false) {
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (rows[mid].at < time || (!lower && rows[mid].at === time)) lo = mid + 1
    else hi = mid
  }
  return lo
}

// Only read accepted keys and probed attacks. No re-fingering or sound
// scheduling, and no mutable reference back into a live performance.
export function performanceTimeline(
  keys: Key[],
  groups: Map<number, Attack[]>,
  duration: number,
  release: (s: number, from: number, to: number) => number | undefined,
  events: readonly ResolvedEvent[] = [],
): PerformanceTimeline {
  const written = new Map(events.map((e) => [e.performedAt ?? e.at, e]))
  const actions: Movement[] = []
  const voices: Strike[][] = Array.from({ length: 6 }, () => [])
  const grips: string[] = []
  type Point = { at: number; fret: number; bend: number }
  const paths = new Map<number, Point[]>()
  for (const { at, state: st, actions: raw, barre, caption, rest } of keys) {
    if (at >= duration && (duration || at)) break
    const event = written.get(at)
    const prev = actions.at(-1)
    const contacts = st.frets.map((value, i): Contact => {
      const string = 6 - i
      const support = barre?.strings.includes(string)
      const fret = support
        ? barre!.fret
        : value === null
          ? null
          : value || st.capo
      const finger = support ? 1 : value ? st.fingers[string] : undefined
      const pressure = value
        ? touchAt(st, string, 1, 'pluck').contact
        : undefined
      const old = prev?.contacts[i]
      return Object.freeze({
        string,
        fret,
        display: fret === null ? null : fret - st.capo,
        finger,
        pressure,
        silent: value === null,
        midi:
          fret === null
            ? undefined
            : st.tuning[i] + (pressure === 'hover' ? st.capo : fret),
        barre:
          !!support ||
          (!!finger &&
            Object.values(st.fingers).filter((f) => f === finger).length > 1),
        held:
          !!finger &&
          old?.finger === finger &&
          old.fret === fret &&
          old.pressure === pressure,
      })
    })
    const grip = contacts
      .map((c) => (c.display ? [c.fret, c.finger, c.pressure].join('/') : ''))
      .join(',')
    const muted = raw.flatMap((a) =>
      a.type !== 'mute' ? [] : a.string ? [a.string] : [6, 5, 4, 3, 2, 1],
    )
    for (const s of muted) paths.delete(s)
    for (const [s, path] of paths) {
      if (st.frets[6 - s] !== prev?.contacts[6 - s].fret) {
        paths.delete(s)
        continue
      }
      const fret = st.slides[s] ?? contacts[6 - s].fret!
      const bend = st.bends[s] ?? 0
      if (fret !== path.at(-1)?.fret || bend !== path.at(-1)?.bend)
        path.push(Object.freeze({ at, fret, bend }))
    }
    // Slide/bend keyframes and visual-only writes aren't new attacks.
    if (
      prev &&
      !raw.length &&
      !rest &&
      !event &&
      grip === grips.at(-1) &&
      contacts.every((c, i) => c.fret === prev.contacts[i].fret)
    )
      continue
    const strikes = (groups.get(at) ?? []).map((v): Strike => {
      const path = [
        Object.freeze({
          at: v.at,
          fret: st.slides[v.s] ?? v.f,
          bend: st.bends[v.s] ?? 0,
        }),
      ]
      const type = v.articulation ?? v.type
      const stop =
        contacts[6 - v.s].pressure === 'pressed'
          ? release(v.s, v.at, v.end)
          : undefined
      const strike = Object.freeze({
        at: v.at,
        string: v.s,
        end: Math.min(v.end, stop ?? duration),
        stroke: v.type === 'strum',
        velocity: v.velocity,
        remaining: v.remaining ?? 0,
        ...(event?.performance?.strings[v.s] && {
          intent: Object.freeze({...event.performance.strings[v.s]}),
        }),
        missed: !!v.missed,
        type,
        path,
        midi: st.tuning[6 - v.s] + (v.recording ?? v.f),
        player: ['hammer', 'pull'].includes(type)
          ? undefined
          : (v.player ?? 'pick'),
        direction: v.direction ?? (v.type === 'strum' ? 'down' : undefined),
      })
      if (!v.missed) {
        paths.set(v.s, path)
        voices[6 - v.s].push(strike)
      }
      return strike
    })
    const id = event?.id ?? 'cue-' + actions.length
    grips.push(grip)
    actions.push(
      Object.freeze({
        id,
        index: actions.length,
        at,
        sourceId: event?.sourceId ?? id,
        writtenAt: event?.writtenAt ?? event?.at,
        beat: event?.beat,
        beatMs: event?.beatMs,
        section: event?.section,
        timing: event ? (event.generated || event.estimated ? 'generated' : 'written') : 'cue',
        chord: event?.input.chord,
        key: event?.input.root ?? event?.declaredRoot,
        instrument: st.instrument,
        tuning: Object.freeze([...st.tuning]),
        capo: st.capo,
        rest: !!rest || !!event?.input.rest,
        caption,
        contacts: Object.freeze(contacts),
        released: Object.freeze(
          prev?.contacts.filter((c, i) => c.finger && !contacts[i].held) ?? [],
        ),
        strikes: Object.freeze(strikes),
        muted: Object.freeze(muted),
      }),
    )
  }
  const changes: number[] = []
  for (let i = actions.length - 1; i >= 0; --i) {
    changes[i] = grips[i] === grips[i + 1] ? changes[i + 1] : i + 1
    for (const s of actions[i].strikes) Object.freeze(s.path)
  }
  for (const line of voices) line.sort((a, b) => a.at - b.at)
  return Object.freeze({
    version: 1 as const,
    duration,
    actions: Object.freeze(actions),
    at(time: number, loop: ClockState['loop'] = false) {
      const [from, to] =
        loop && time >= loop[0] && time < loop[1] ? loop : [0, duration]
      const i = upper(actions, time) - 1
      const wraps = !!loop && time >= loop[0] && time < loop[1]
      const first = wraps ? upper(actions, from, true) : actions.length
      const inside = (index: number) =>
        actions[index]?.at < to ? actions[index] : undefined
      const current = actions[i]
      const next = inside(i + 1) ?? inside(first)
      const change =
        inside(changes[i]) ??
        inside(grips[first] === grips[i] ? changes[first] : first)
      const sounding = voices.flatMap((line) => {
        const note = line[upper(line, time) - 1]
        if (!note || note.at < from || time >= note.end || time >= to) return []
        return [note.end > to ? Object.freeze({ ...note, end: to }) : note]
      })
      return { current, next, change, sounding }
    },
  })
}
