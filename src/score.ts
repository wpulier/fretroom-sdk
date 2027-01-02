import { practiceClock } from './beat-click.ts'
import type { Timeline } from './beat-map.ts'
import { performanceTimeline, type PerformanceTimeline } from './timeline.ts'
import type { ResolvedEvent } from './authoring.ts'
import {
  loadTime,
  isPlayer,
  type Stroke,
  type Playing,
  smooth,
} from './performance.ts'
import {
  fades,
  fingerDirection,
  minimumJerk,
  sweepAt,
  fingerRelease,
} from './touch.ts'
import {
  sounding,
  touchAt,
  timing,
  type Cue,
  type GuitarState,
} from './program.ts'
import type { Kind, Spec } from './music.ts'
import { planPalm } from './palm-plan.ts'
import type { Sound } from './sound.ts'
import { finish } from './turns.ts'

export type Attack = {
  s: number
  f: number
  at: number
  end: number
  kind: Kind
  velocity: number
  /** Dry recording chosen on the score clock, before transport or seeking. */
  take?: number
  /** Time the pad spends unloading before the next fretted pick, in ms. */
  unload?: number
  remaining?: number
  /** Cycles of the previous displacement at the next point of contact. */
  phase?: number
  missed?: boolean
  release?: Stroke['release']
  room?: number
  crowded?: boolean
  sweep?: Stroke['sweep']
  articulation?: Stroke['articulation']
  type: string
  recording?: number
  speed?: number
  skip: number
  direction?: Stroke['direction']
  hybrid?: boolean
  player?: Stroke['player']
  hold?: Stroke['hold']
}
export type ClockState = {
  time: number
  speed: number
  loop: false | [number, number]
  playing: boolean
  /** True only while a progressive player is waiting for audio. */
  buffering?: boolean
  caption: string
}
export interface Program {
  readonly timeline: PerformanceTimeline
  readonly duration: number
  seek(ms: number): void
  /** Resolves after startup. Use onEnd for a natural finish. */
  play(startMs?: number): Promise<void>
  /** Subscribe to natural, non-looping finishes of this player. Returns an unsubscribe function. */
  onEnd(handler: () => void): () => void
  pause(): void
  speed(value: number): void
  loop(value: boolean | [number, number]): void
  snapshot(): ClockState
  restore(state: ClockState): void
  follow(media: HTMLMediaElement, offsetMs?: number): () => void
}
// All attacks are sorted once. A prefix maximum preserves long notes
// ringing across many shorter attacks, even on a backwards seek.
function after(rows: readonly { at: number }[], at: number, inclusive = false) {
  let lo = 0,
    hi = rows.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1,
      t = rows[mid].at
    if (t < at || (!inclusive && t === at)) lo = mid + 1
    else hi = mid
  }
  return lo
}
const tails = new WeakMap<Attack[], { at: number }[]>()
function overlap(voices: Attack[], from: number, to: number) {
  let ends = tails.get(voices)
  if (!ends) {
    let at = -Infinity
    ends = voices.map((v) => ({ at: (at = Math.max(at, v.end)) }))
    tails.set(voices, ends)
  }
  return voices.slice(after(ends, from), after(voices, to))
}
const order = [6, 5, 4, 3, 2, 1]
const inRange = (x: number, a: number, b: number) =>
  Number.isFinite(x) && x >= a && x <= b
type Probe = (o: Playing, voices: Attack[]) => boolean[]
// A velocity-only revision has the same grips, damping, palm path, attack
// times and neighbours. Remember the last completely successful probe pass.
// A changed shape, technique, timing or rig always forces full verification.
const checkedDynamics = new WeakMap<
  Record<Kind, Spec>,
  {
    key: string
    velocities: number[]
    probe: Probe
  }
>()
/** Works out a take in one go. */
export const score = (...args: Parameters<typeof scoring>) =>
  finish(scoring(...args))
/** The same in steps. A song has hundreds of hands to pose, each a few milliseconds. */
export function* scoring(
  base: GuitarState,
  cues: readonly Cue[],
  specs: Record<Kind, Spec>,
  probe?: Probe,
  reuseDynamics = false,
  sourceEvents?: readonly ResolvedEvent[],
) {
  const seq = yield* timing(base, cues, specs)
  const events: { at: number; s: number; voice?: Attack }[] = []
  const groups = new Map<number, Attack[]>()
  const stops: { at: number; strings: number[] }[] = []
  let prev = base
  let duration = seq.duration
  for (const { at, state, actions } of seq.keys) {
    for (const s of order)
      if (
        state.instrument !== prev.instrument ||
        state.frets[6 - s] !== prev.frets[6 - s] ||
        state.capo !== prev.capo ||
        state.tuning[6 - s] !== prev.tuning[6 - s]
      )
        events.push({ at, s })
    for (const a of actions) {
      if (
        ![
          'mute',
          'dead',
          'palmMute',
          'pluck',
          'strum',
          'hammer',
          'pull',
          'harmonic',
        ].includes(a.type)
      )
        throw RangeError('Unknown action')
      if (
        a.type === 'palmMute' &&
        ((a.player ?? state.rig.plectrum?.player ?? 'pick') !== 'pick' ||
          state.rig.plectrum?.hybrid ||
          a.hybrid)
      )
        throw RangeError('A palm mute uses the flatpick alone')
      const velocity = a.velocity ?? 0.85
      const spread = a.type === 'strum' ? (a.spread ?? 22) : 0
      if (
        !inRange(velocity, 0, 1) ||
        !inRange(spread, 0, 1000) ||
        (a.duration !== undefined && !inRange(a.duration, 1, 120000))
      )
        throw RangeError('Invalid dynamics or duration')
      if (
        (a.player !== undefined && !isPlayer(a.player)) ||
        (a.hybrid !== undefined && typeof a.hybrid !== 'boolean') ||
        (a.direction !== undefined && !['up', 'down'].includes(a.direction))
      )
        throw RangeError('Invalid strum')
      const strings =
        a.type === 'strum'
          ? (a.strings ?? (a.direction === 'up' ? [...order].reverse() : order))
          : a.type === 'mute' && a.string === undefined
            ? order
            : [a.string!]
      if (
        !Array.isArray(strings) ||
        !strings.length ||
        new Set(strings).size !== strings.length
      )
        throw RangeError('Invalid string pattern')
      for (const s of strings)
        if (!order.includes(s)) throw RangeError('Invalid action string')
      if (a.type === 'strum' && a.articulations !== undefined) {
        const map = a.articulations
        if (
          !map ||
          typeof map !== 'object' ||
          Array.isArray(map) ||
          Object.entries(map).some(
            ([s, value]) =>
              !/^[1-6]$/.test(s) ||
              !strings.includes(+s) ||
              (value !== 'dead' && value !== 'harmonic'),
          )
        )
          throw RangeError('Invalid strum articulation')
      }
      if (a.type === 'strum') {
        for (const [field, map] of [
          ['velocity', a.velocities],
          ['stop', a.stops],
        ] as const) {
          if (
            map !== undefined &&
            (!map ||
              typeof map !== 'object' ||
              Array.isArray(map) ||
              Object.entries(map).some(
                ([s, v]) =>
                  !/^[1-6]$/.test(s) ||
                  !strings.includes(+s) ||
                  !Number.isFinite(v) ||
                  (field === 'velocity' ? v < 0 || v > 1 : v < 1 || v > 120000),
              ))
          )
            throw RangeError('Invalid strum ' + field)
        }
      }
      if (a.type === 'mute') stops.push({ at, strings })
      const soundingStrings = strings.filter((s) => state.frets[6 - s] !== null)
      const size = soundingStrings.length
      const span =
        size > 1
          ? Math.max(...soundingStrings) - Math.min(...soundingStrings)
          : 0
      const strokeTime = (i: number) =>
        sweepAt(i, size, spread, a.direction === 'up', state.physics)
      // Each string sounds at its own instant. Keep a common wrist clock
      // through the whole sweep, including slow brushes and omitted strings.
      const sweepDuration = size > 1 ? strokeTime(size - 1) : 0
      let count = 0
      for (const s of strings) {
        if (a.type === 'mute') {
          events.push({ at, s })
          continue
        }
        const f = state.frets[6 - s]
        if (f === null) {
          if (a.type === 'strum') continue
          throw RangeError('Attack on a muted string')
        }
        if (a.type === 'hammer' || a.type === 'pull') {
          const old = prev.frets[6 - s]
          if (old === null || (a.type === 'hammer' ? old >= f : old <= f))
            throw RangeError('Invalid legato direction')
        }
        const start = at + strokeTime(count)
        const interval =
          size < 2
            ? 0
            : count === 0
              ? strokeTime(1)
              : strokeTime(count) - strokeTime(count - 1)
        const speed = interval ? Math.sqrt(22 / Math.max(6, interval)) : 1
        count++
        const articulation =
          a.type === 'strum' ? a.articulations?.[s] : undefined
        const stop = a.type === 'strum' ? a.stops?.[s] : undefined
        if (stop !== undefined && at + stop <= start)
          throw RangeError('String released before its attack')
        const limit =
          stop !== undefined
            ? Math.min(
                at + stop,
                articulation === 'dead' ? start + 120 : Infinity,
              )
            : (articulation ?? a.type) === 'dead'
              ? start + Math.min(a.duration ?? 75, 120)
              : a.duration
                ? start + a.duration
                : Infinity
        duration = Math.max(
          duration,
          Number.isFinite(limit)
            ? limit
            : start >= seq.duration
              ? start + 1200
              : seq.duration,
        )
        const voice = {
          s,
          f: f || state.capo,
          kind: state.instrument,
          at: start,
          sweep: sweepDuration
            ? { offset: start - at, duration: sweepDuration, count: size, span }
            : undefined,
          end: limit,
          velocity:
            a.type === 'strum' ? (a.velocities?.[s] ?? velocity) : velocity,
          speed,
          player: a.player ?? state.rig.plectrum?.player,
          hybrid: state.rig.plectrum?.hybrid ?? a.hybrid,
          direction:
            a.direction ??
            (a.type !== 'strum' && (a.player ?? state.rig.plectrum?.player)
              ? fingerDirection(a.player ?? state.rig.plectrum?.player)
              : undefined),
          hold:
            a.type === 'hammer' && prev.frets[6 - s]
              ? { finger: prev.fingers[s] ?? 1, fret: prev.frets[6 - s]! }
              : undefined,
          type: a.type,
          articulation,
          skip: a.type === 'hammer' ? 0.043 : a.type === 'pull' ? 0.022 : 0,
        }
        if (!groups.has(at)) groups.set(at, [])
        groups.get(at)!.push(voice)
        events.push({ at: start, s, voice })
      }
    }
    prev = state
  }
  const active = new Map<number, Attack>()
  let lastAttack: Attack | undefined
  const ends = new Map<Attack, number>()
  const voices: Attack[] = []
  for (const { s, at, voice } of events.sort((a, b) => a.at - b.at)) {
    const old = active.get(s)
    if (old) old.end = Math.min(old.end, at)
    active.delete(s)
    if (voice) {
      // Two independent attacks cannot occupy the blade at the same time.
      // Compare the actual onsets, including offsets inside a swept chord.
      if (
        lastAttack?.at === at &&
        (lastAttack.type === 'palmMute' || voice.type === 'palmMute')
      )
        throw RangeError('A palm mute needs a separate attack')
      lastAttack = voice
      if (voice.type === 'palmMute') {
        voice.player = 'pick'
        voice.hybrid = false
      }
      const st = seq.sample(at)
      if (
        st.instrument !== voice.kind ||
        st.frets[6 - s] === null ||
        (st.frets[6 - s] || st.capo) !== voice.f
      )
        throw RangeError('Strum crosses a chord change')
      if (voice.type === 'pluck' && voice.player && voice.player !== 'pick') {
        voice.release = fingerRelease(
          voice.kind,
          specs[voice.kind].scale,
          voice.f,
          voice.velocity,
          st.rig,
          voice.player,
        )
        voice.missed = voice.release.energy === 0
      }
      const atContact = touchAt(
        st,
        s,
        voice.velocity,
        voice.articulation ?? voice.type,
      )
      if (atContact.contact === 'hover') voice.recording = st.capo
      voice.end = Math.min(voice.end, duration)
      ends.set(voice, voice.end)
      active.set(s, voice)
      voices.push(voice)
    }
  }
  const simultaneous = new Map<number, Attack[]>()
  for (const v of voices) {
    const row = simultaneous.get(v.at) ?? []
    row.push(v)
    simultaneous.set(v.at, row)
  }
  // Thumb and finger in a pinch pull two neighbouring strings toward each other.
  for (const v of voices) {
    const next = v.s + (v.direction === 'up' ? 1 : -1)
    const pinched = simultaneous
      .get(v.at)!
      .some(
        (w) =>
          w.at === v.at &&
          w.s === next &&
          w.release &&
          w.direction !== v.direction,
      )
    if (v.release && pinched) v.room = 0.65
  }
  // Cache the integral of frequency, not the last displayed frame. A seek,
  // a dropped frame and reverse scrubbing all yield the same string phase.
  const phase = new WeakMap<Attack, number[]>()
  function cycles(v: Attack, age: number) {
    let c = phase.get(v)
    if (!c) phase.set(v, (c = [0]))
    const dt = 8,
      step = Math.floor(age / dt)
    for (let i = c.length - 1; i <= step; i++) {
      const at = Math.min(v.end - 0.00001, v.at + (i + 0.5) * dt)
      const state = seq.sample(at)
      if (v.recording !== undefined) {
        c.push(
          c[i] +
            dt * 0.44 * 2 ** ((state.tuning[6 - v.s] + v.recording - 69) / 12),
        )
        continue
      }
      const n = sounding(state, specs[v.kind].scale).find((n) => n.s === v.s)
      c.push(
        c[i] +
          dt *
            0.44 *
            2 ** (((n?.midi ?? 69) + (n?.cents ?? 0) / 100 - 69) / 12),
      )
    }
    return c[step] + (c[step + 1] - c[step]) * (age / dt - step)
  }
  // Prepare a grip before its first attack. Bound the lead-in by the previous
  // grip and last affected stroke, so short phrases never reverse direction.
  // A slide leaves its finger on the fret where it ends. If that is the note the next
  // grip has there, nothing changes and the finger stays down.
  const changed = (a: GuitarState, b: GuitarState, j: number) => {
    const f = b.frets[j],
      s = 6 - j
    return (
      (f !== a.frets[j] && (!f || f !== a.slides[s])) ||
      (f && b.fingers[s] !== a.fingers[s])
    )
  }
  // Only pose planning sees the extra pressure points. Keep the written
  // frets unchanged for TAB, labels, note endings and the audio scheduler.
  const held = seq.keys.some((k) => k.barre)
  const keys = held
    ? seq.keys.map((key) => {
        if (!key.barre) return key
        const frets = key.state.frets.slice(),
          fingers = { ...key.state.fingers }
        for (const s of key.barre.strings) {
          frets[6 - s] = key.barre.fret
          fingers[s] = 1
        }
        return { ...key, state: { ...key.state, frets, fingers } }
      })
    : seq.keys
  const changes = keys.flatMap((key, i) => {
    const prior = keys[i - 1]?.state
    if (
      !prior ||
      prior.instrument !== key.state.instrument ||
      key.actions.some((a) => a.type === 'hammer' || a.type === 'pull')
    )
      return []
    const moving = key.state.frets.map((_, j) => changed(prior, key.state, j))
    if (!moving.some(Boolean)) return []
    // Finish the full sweep even if it ends on a common or open string.
    let last: Attack | undefined
    for (let j = after(voices, key.at, true) - 1; j >= 0; j--) {
      const v = voices[j]
      if (v.type === 'strum' || moving[6 - v.s]) {
        last = v
        break
      }
    }
    const previousChange = keys
      .slice(0, i)
      .findLast(
        (k, j) =>
          !j ||
          k.state.frets.some((_, x) => changed(keys[j - 1].state, k.state, x)),
      )
    // Large shifts need an earlier release than a one-fret chord change.
    // Never borrow time from a required attack on a moving string.
    const spec = specs[key.state.instrument]
    const center = (st: GuitarState) => {
      const z = st.frets.flatMap((f, j) =>
        f
          ? [
              spec.frames[6 - j + ':' + Math.round(st.slides[6 - j] ?? f)]
                .contact[2],
            ]
          : [],
      )
      return z.length ? z.reduce((x, y) => x + y, 0) / z.length : undefined
    }
    const a = center(prior),
      b = center(key.state)
    const travel = Math.abs((a ?? spec.scale * 0.28) - (b ?? spec.scale * 0.28))
    const count = (st: GuitarState) => st.frets.filter((f) => f !== null).length
    const mixed = (count(prior) === 1) !== (count(key.state) === 1)
    const lead = Math.min(
      420,
      Math.max(182, travel * 1.55 + 40) *
        (mixed || a === undefined || b === undefined ? 1.14 : 1),
    )
    const start = Math.max(
      key.at - lead,
      previousChange?.at ?? 0,
      last?.at ?? 0,
    )
    const barred = (st: GuitarState) => {
      const index = st.frets.flatMap((f, i) =>
        f && st.fingers[6 - i] === 1 ? [i] : [],
      )
      const last = index[index.length - 1]
      return (
        index.length > 1 &&
        last - index[0] >= 2 &&
        st.frets[index[0]] === st.frets[last]
      )
    }
    const glide = barred(prior) && barred(key.state)
    // A long shift between tightly spaced attacks cannot spend a quarter
    // of the window stationary. Use a shorter braking phase and preserve
    // both contact deadlines, even if the authored leap remains difficult.
    const fast = travel / Math.max(1, key.at - start) > 0.68
    return [
      {
        key,
        moving,
        fast,
        start,
        glide,
        land:
          key.at -
          (fast
            ? Math.min(5, (key.at - start) * 0.035)
            : glide
              ? Math.min(14, (key.at - start) * 0.055)
              : Math.min(27, (key.at - start) * 0.14)),
      },
    ]
  })
  function travelled(move: (typeof changes)[number], time: number) {
    const t = Math.min(
      1,
      Math.max(0, (time - move.start) / (move.land - move.start)),
    )
    // Ramp into constant-speed travel, then brake before the new attack.
    const ramp = move.fast ? 0.12 : 0.2
    const speedRamp = (u: number) => (u * u) / (2 * ramp * (1 - ramp))
    const glide =
      t < ramp
        ? speedRamp(t)
        : t > 1 - ramp
          ? 1 - speedRamp(1 - t)
          : (t - ramp / 2) / (1 - ramp)
    return move.glide || move.fast
      ? glide
      : 0.45 * smooth(t) + 0.2 * minimumJerk(t) + 0.35 * glide
  }
  const moves = new Map(changes.map((c) => [c.key, c]))
  const palmAt = planPalm({ ...seq, keys }, specs, (key) => {
    const move = moves.get(key)
    return move && { ...move, amount: (t: number) => travelled(move, t) }
  })
  // A blade has its own trajectory. Preserve its two neighbours across
  // rests, including when a ringing finger note is the closest event.
  const picked = voices.filter(
    (v) => v.type !== 'hammer' && v.type !== 'pull' && v.end > v.at,
  )
  const blades = picked.filter((v) => !v.player || v.player === 'pick')
  // A single pick has to get back across the string. In a quick run
  // the wrist shortens its backstroke, then opens up again at a landing.
  // Use the same speed for string displacement, blade and audio. Leave the
  // authored velocities, contacts, sweeping strokes and pinches intact.
  for (let i = 1; i < blades.length; i++) {
    const prev = blades[i - 1], v = blades[i], next = blades[i + 1]
    const gap = v.at - prev.at
    if (
      v.type !== 'pluck' || prev.type !== 'pluck' ||
      v.kind !== prev.kind || v.player !== 'pick' ||
      v.hybrid || simultaneous.get(v.at)!.length > 1 ||
      gap <= 0
    ) continue
    const single = v.kind === 'electric' && !v.articulation &&
      prev.player === 'pick' && !prev.hybrid && !prev.articulation &&
      simultaneous.get(prev.at)!.length === 1 &&
      Math.abs(prev.end - v.at) < 0.001
    const changing = single && (prev.s !== v.s || prev.f !== v.f)
    const window = changing ? 350 : 245
    if (gap >= window) continue
    const recovery = Math.min(1, (window - gap) / 160)
    const rebound = v.direction === 'up' && prev.direction === 'down'
    const space = next && next.kind === v.kind ? next.at - v.at : Infinity
    const length = Math.min(v.end - v.at, space)
    if (single) {
      // Let the returning pick skim a passing note. A longer destination
      // earns a full stroke, even on the way back. The direction of a
      // string crossing decides whether the wrist can follow through.
      const across = Math.sign(prev.s - v.s) * (v.direction === 'up' ? -1 : 1)
      const arrival = Math.min(1, Math.max(0, (length / gap - 1) * 1.7))
      // A turn at the top of a line can land on either side of the
      // blade. Read the interval on the tuned instrument, including
      // drop tunings. Don't infer a destination across a gap or chord.
      let crest = 0
      if (next && next.type === 'pluck' && next.kind === v.kind &&
          v.end === next.at && space < window && simultaneous.get(next.at)!.length === 1) {
        const tuning = seq.sample(v.at).tuning
        const pitch = (a: Attack) => tuning[6 - a.s] + a.f
        const rise = pitch(v) - pitch(prev)
        const fall = pitch(v) - pitch(next)
        if (rise > 0 && fall > 0)
          crest = Math.min(0.92, rise / 4) * Math.min(1, length / gap)
      }
      const settle = Math.max(arrival, crest)
      const lift = Math.min(1, Math.max(0, 1 - length / gap))
      const effort = (rebound ? -0.42 : -0.14) + 0.16 * across - 0.36 * lift
      v.speed = Math.max(0.5, 1 + recovery * ((1 - settle) * effort + settle * 0.15))
      continue
    }
    const landing = length >= 215
    const load = landing ? 0.12 : rebound ? -0.46 : v.s === prev.s ? -0.24 : -0.10
    v.speed = 1 + load * recovery
  }
  const outer = (v: Attack) =>
    v.player === 'middle' || v.player === 'ring' || v.player === 'pinky'
  const grips = (v: Attack) => v.player === 'thumb' || v.player === 'index'
  const mixed = blades.length > 0 && picked.some(outer) && !picked.some(grips)
  const pinches = new Set(blades.map((v) => v.at))
  const together = new Set(
    picked.filter((v) => outer(v) && pinches.has(v.at)).map((v) => v.at),
  )
  for (const v of picked) {
    if (grips(v) && (v.hybrid || pinches.has(v.at)))
      throw RangeError('Thumb and index cannot pluck while holding a pick')
    if (together.has(v.at) && v.hybrid === false)
      throw RangeError(
        'Simultaneous pick and finger attacks require hybrid picking',
      )
    if (mixed || together.has(v.at)) v.hybrid ??= true
  }
  // Two free fingers of a hybrid grip on neighbouring strings.
  for (const v of voices)
    if (
      v.hybrid &&
      v.player !== 'pick' &&
      simultaneous
        .get(v.at)!
        .some(
          (w) =>
            w.at === v.at && w.s === v.s + 1 && w.hybrid && w.player !== 'pick',
        )
    )
      v.crowded = true
  // Keep the same continuation when the next note falls outside the
  // display window. A pinch and a returning bass need different exits.
  const continuations = new Map<Attack, Stroke['following']>()
  const counts = new Map<number, number>()
  for (const v of picked) counts.set(v.at, (counts.get(v.at) ?? 0) + 1)
  const next = new Map<Stroke['player'], Attack>()
  for (let i = picked.length - 1; i >= 0; i--) {
    const v = picked[i],
      n = next.get(v.player)
    if (n)
      continuations.set(v, {
        gap: n.at - v.at,
        string: n.s,
        pinch: counts.get(n.at)! > 1,
        brush: n.type === 'strum',
      })
    next.set(v.player, v)
  }
  // Fit stops to the notes actually ringing before the cut. Keep a
  // deliberate second stop after a dead note as a silent touch.
  const plants = stops.flatMap(({ at, strings }) => {
    const prior = picked.findLast((v) => v.at < at)
    if (!prior?.player || prior.player === 'pick' || prior.hybrid) return []
    const active = strings.filter((s) =>
      voices.some((v) => !v.missed && v.s === s && v.at < at && v.end >= at),
    )
    if (!active.length && strings.includes(prior.s)) active.push(prior.s)
    const landing = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
    const last = picked.findLast((v) => v.at < at),
      upcoming = picked.find((v) => v.at >= at)
    const lead = Math.min(200, at - (last?.at ?? 0)),
      release = Math.min(300, (upcoming?.at ?? Infinity) - at)
    if (lead < 1 || release < 1) return []
    let previous = -1
    return active
      .sort((a, b) => b - a)
      .slice(0, 5)
      .map((string, i) => {
        const preferred = string >= 4 ? 0 : 4 - string
        const available = 5 - Math.min(5, active.length) + i
        previous = Math.min(available, Math.max(previous + 1, preferred))
        return {
          string,
          at,
          lead,
          release,
          player: landing[previous],
        }
      })
  })
  // Rehearse the end of a loop into its beginning. These extra gestures
  // never enter the voice list or trigger a second attack.
  function rehearsal(start: number, end: number) {
    const notes = picked.filter((v) => v.at >= start && v.at < end)
    const picks = notes.filter((v) => !v.player || v.player === 'pick')
    const span = end - start
    const links = new Map<Attack, Stroke['following']>()
    const first = new Map<Stroke['player'], Attack>()
    for (const v of notes) if (!first.has(v.player)) first.set(v.player, v)
    for (const v of notes) {
      const following = continuations.get(v)
      const n = first.get(v.player)!
      links.set(
        v,
        following && v.at + following.gap < end - 1e-6
          ? following
          : {
              gap: span + n.at - v.at,
              string: n.s,
              pinch: counts.get(n.at)! > 1,
              brush: n.type === 'strum',
            },
      )
    }
    return {
      start,
      end,
      span,
      notes,
      picks,
      links,
      early: notes.filter(
        (v) => v.at < start + 400 || v === notes[0] || v === picks[0],
      ),
      late: notes.filter(
        (v) => v.at > end - 400 || v === notes.at(-1) || v === picks.at(-1),
      ),
    }
  }
  let cycleData: ReturnType<typeof rehearsal> | undefined
  function gestures(
    time: number,
    loop: ClockState['loop'] = false,
  ): Pick<
    Playing,
    | 'strokes'
    | 'transition'
    | 'damping'
    | 'palm'
    | 'arm'
    | 'legato'
    | 'places'
    | 'barre'
  > {
    const plan = palmAt(time)
    const barre = held ? keys[after(keys, time) - 1]?.barre : undefined
    const damping = plants.flatMap(({ at, string, player, lead, release }) => {
      const age = time - at
      if (age <= -lead || age >= release) return []
      const u =
        age < 0
          ? 1 + age / lead
          : 1 - Math.max(0, (age / release - 0.28) / 0.72)
      return [{ string, player, age, type: 'mute', velocity: minimumJerk(u) }]
    })
    const strokes: Stroke[] = []
    if (loop && (cycleData?.start !== loop[0] || cycleData?.end !== loop[1]))
      cycleData = rehearsal(...loop)
    const cycle = loop && cycleData
    const picks = cycle ? cycle.picks : blades
    const notes = cycle ? cycle.notes : picked
    const pickAt = after(picks, time),
      noteAt = after(notes, time)
    const lastBlade = picks[pickAt - 1],
      nextBlade = picks[pickAt]
    const past = notes[noteAt - 1],
      future = notes[noteAt]
    function stroke(v: Attack, age: number, ghost = false) {
      strokes.push({
        string: v.s,
        type: v.type,
        articulation: v.articulation,
        velocity: v.velocity,
        release: v.release,
        sweep: v.sweep,
        speed: v.speed,
        age,
        player: v.player,
        following: cycle ? cycle.links.get(v) : continuations.get(v),
        hybrid: v.hybrid,
        direction: v.direction,
        hold: v.hold,
        room: v.room,
        crowded: v.crowded,
        ended: v.missed || (ghost && age >= 0) || (!ghost && time >= v.end),
        ...(v.missed && { missed: true }),
        cycles:
          !ghost && age >= 0 && time < v.end && age < 6000
            ? cycles(v, age)
            : undefined,
      })
    }
    // A short loop can fit several times inside the arm's 400 ms window.
    // Rehearse in score order on both sides without creating extra voices.
    // Only the immediately adjacent copy supplies a distant nearest note.
    const copies = cycle ? Math.ceil(400 / Math.max(50, cycle.span)) : 0
    if (cycle)
      for (let n = copies; n >= 1; n--)
        for (const v of cycle.late) {
          const age = time + n * cycle.span - v.at
          if (
            v.at < cycle.end &&
            v.end > v.at &&
            (age < 400 ||
              (n === 1 && !past && v === notes.at(-1)) ||
              (n === 1 && !lastBlade && v === picks.at(-1)))
          )
            stroke(v, age, true)
        }
    for (const v of voices) {
      if (cycle && (v.at < cycle.start || v.at >= cycle.end)) continue
      const age = time - v.at
      if (
        v.end <= v.at ||
        (past !== v &&
          future !== v &&
          lastBlade !== v &&
          nextBlade !== v &&
          (age < -400 || (time >= v.end && age > 400)))
      )
        continue
      stroke(v, age)
    }
    if (cycle)
      for (let n = 1; n <= copies; n++)
        for (const v of cycle.early) {
          const age = time - n * cycle.span - v.at
          if (
            age <= 0 &&
            v.end > v.at &&
            (age > -400 ||
              (n === 1 && !future && v === notes[0]) ||
              (n === 1 && !nextBlade && v === picks[0]))
          )
            stroke(v, age, true)
        }
    const move = changes.find((c) => time >= c.start && time < c.key.at)
    if (!move) return { strokes, damping, barre, ...plan }
    const alt = move.key.state
    const motions = sounding(alt).map((n) => ({
      s: n.s,
      fret: n.actual,
      bend: alt.bends[n.s] ?? 0,
    }))
    return {
      strokes,
      damping,
      barre,
      ...plan,
      transition: {
        motions,
        fingers: alt.fingers,
        previous: false,
        amount: travelled(move, time),
        duration: move.land - move.start,
      },
    }
  }
  // Check the approach against the resting wire and the loaded pad
  // against the deflected wire. Group simultaneous fingers in one pose.
  // Use the authored clock even when the display drops a frame.
  if (probe) {
    const key =
      reuseDynamics && !voices.some((v) => v.missed)
        ? JSON.stringify([
            base,
            cues.map(({ actions, ...cue }) => [
              cue,
              actions?.map(({ velocity, ...action }) => action),
            ]),
          ])
        : undefined
    const previous = key && checkedDynamics.get(specs)
    const changed =
      previous && previous.probe === probe && key === previous.key
        ? voices.filter((v, i) => v.velocity !== previous.velocities[i])
        : undefined
    let clean = true
    function needsProbe(t: number) {
      if (!changed || !clean) return true
      const n = after(picked, t),
        p = after(blades, t)
      // Same neighbours and active strokes as gestures(t) without a loop.
      return changed.some(
        (v) =>
          v === picked[n - 1] ||
          v === picked[n] ||
          v === blades[p - 1] ||
          v === blades[p] ||
          (v.at <= t + 400 && (t < v.end || v.at >= t - 400)),
      )
    }
    const groups = new Map<number, Attack[]>()
    for (const v of picked) {
      if (v.missed) continue
      const group = groups.get(v.at) ?? []
      group.push(v)
      groups.set(v.at, group)
    }
    for (const [at, group] of groups) {
      yield
      const check = (t: number, hits: Attack[]) => {
        if (!needsProbe(t)) return
        const st = seq.sample(Math.max(0, t))
        const spec = specs[st.instrument]
        const motions = sounding(st, spec.scale).map((n) => ({
          s: n.s,
          fret: n.actual,
          bend: st.bends[n.s] ?? 0,
          hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
        }))
        const contacts = probe({ spec, ...st, motions, ...gestures(t) }, hits)
        hits.forEach((v, i) => {
          if (!contacts[i]) {
            v.missed = true
            clean = false
          }
        })
      }
      // A first note at t=0 can have its approach before playback begins.
      const bass = group.filter(
        (v) => v.player === 'thumb' && v.type === 'pluck' && !v.hybrid,
      )
      if (bass.length)
        check(
          at -
            loadTime({
              string: bass[0].s,
              age: 0,
              player: 'thumb',
              type: 'pluck',
            }),
          bass,
        )
      check(at, group)
    }
    if (clean && key)
      checkedDynamics.set(specs, {
        key,
        probe,
        velocities: voices.map((v) => v.velocity),
      })
  }
  // A missed stroke still moves the hand but carries no wave, creates
  // no voice and cannot cut off the previous note on the same string.
  if (voices.some((v) => v.missed)) {
    active.clear()
    for (const { s, at, voice } of events) {
      if (voice?.missed) continue
      const previous = active.get(s)
      if (previous) previous.end = Math.min(previous.end, at)
      active.delete(s)
      if (voice) {
        voice.end = ends.get(voice)!
        active.set(s, voice)
      }
    }
  }
  const pressureTrack = seq.keys.some((k) =>
    Object.values(k.state.rig.fret?.fingers ?? {}).some(
      (d) => d.lift !== undefined || d.pressure !== undefined,
    ),
  )
  // Resolve pressure changes once on the authored timeline. The lifted
  // string keeps its open pitch until first touch. A damped voice must not
  // restart if playback resumes after the finger has pressed down again.
  if (pressureTrack)
    for (const v of voices) {
      const contactAt = (t: number) =>
        touchAt(seq.sample(t), v.s, v.velocity, v.articulation ?? v.type)
          .contact
      const initial = contactAt(v.at)
      if (initial !== 'pressed' && initial !== 'hover') continue
      let left = v.at
      for (const key of seq.keys) {
        if (key.at <= left) continue
        const right = Math.min(v.end, key.at)
        // A voice can end partway through an interpolation. Include both
        // the midpoint and the last instant before each key for step writes.
        for (const time of [(left + right) / 2, right - 0.001, right]) {
          if (time <= left || time >= v.end) continue
          if (contactAt(time) !== initial) {
            let hi = time
            while (hi - left > 0.25) {
              const mid = (left + hi) / 2
              if (contactAt(mid) === initial) left = mid
              else hi = mid
            }
            v.end = hi
            break
          }
          left = time
        }
        if (key.at >= v.end) break
      }
    }
  // Estimate residual energy after anatomical misses and changes of pressure
  // have been resolved. Hammer-ons and pulls change the fret at contact,
  // which has already removed the old voice from the grip's active map.
  active.clear()
  const explicitStops = new Set(
    stops.flatMap(({ at, strings }) => strings.map((s) => at + '/' + s)),
  )
  // The returning blade meets the string with a different contact. Select
  // another real attack on each visit to this position. A seek, an edit to
  // dynamics or an independent render must play the same performance.
  const visits = new Map<number, number>()
  for (const voice of voices) {
    if (voice.missed) continue
    if (
      voice.kind === 'electric' &&
      (voice.type === 'pluck' || voice.type === 'strum') &&
      (voice.articulation ?? voice.type) !== 'harmonic'
    ) {
      const position = voice.s * 128 + (voice.recording ?? voice.f)
      const take = visits.get(position) ?? 0
      voice.take = take
      visits.set(position, (take + 1) % 3)
    }
    const old = active.get(voice.s)
    active.set(voice.s, voice)
    if (
      !old ||
      old.end !== voice.at ||
      old.at >= voice.at ||
      old.kind !== voice.kind ||
      (old.articulation ?? old.type) === 'dead' ||
      explicitStops.has(voice.at + '/' + voice.s)
    )
      continue
    if (old.f !== voice.f && voice.type !== 'hammer' && voice.type !== 'pull')
      continue
    const decay =
      old.type === 'palmMute' ? 65 : old.kind === 'electric' ? 1450 : 920
    // The visible string and the audio share the same integral over bends
    // and slides. Do not accumulate unbounded phase for inaudible tails.
    if (voice.at - old.at < 5 * decay)
      voice.phase = cycles(old, voice.at - old.at) % 1
    voice.remaining =
      (old.release?.intensity ?? old.velocity) *
      Math.exp((old.at - voice.at) / decay)
  }
  // A repeated pattern can begin between beats. Let its final stroke
  // ring up to the first attack on the next pass. Only carry unbounded
  // strokes on one grip. Mutes, articulations and explicit lengths win.
  const tail = cues.every(
    (cue, i) =>
      (!i || !cue.set) &&
      (cue.actions ?? []).every(
        (a) =>
          (a.type === 'pluck' ||
            (a.type === 'strum' && !a.articulations && !a.stops)) &&
          a.duration === undefined,
      ),
  )
    ? Math.min(400, voices.find((v) => !v.missed)?.at ?? 0)
    : 0
  // A pressed note can outlive the physical release for up to 200 ms.
  // Index changes by string for both the audio scheduler and the timeline.
  const releases = Array.from({ length: 6 }, (_, i) =>
    changes.flatMap((move) => {
      if (!move.moving[i]) return []
      const leaves = move.start + (move.land - move.start) * 0.18
      return [
        {
          at: move.key.at,
          start: move.start,
          stop: Math.min(move.key.at, leaves + 200),
        },
      ]
    }),
  )
  function releaseAt(s: number, from: number, to: number) {
    const line = releases[6 - s]
    const move = line[after(line, from)]
    if (move && move.start < to) return Math.max(from, move.stop)
  }
  // Use the actual time the fretting pad spends leaving the wire. On a
  // picked run the loss of pressure damps the tail before the new contact.
  // Exclude slurs, overlapping voices, missed contacts and ringing basses.
  for (let i = 1; i < voices.length; i++) {
    const a = voices[i - 1], b = voices[i]
    if (
      a.kind !== 'electric' || a.kind !== b.kind ||
      a.type !== 'pluck' || b.type !== 'pluck' ||
      a.player !== 'pick' || b.player !== 'pick' ||
      a.articulation || b.articulation || a.hybrid || b.hybrid ||
      a.missed || b.missed || a.end !== b.at || a.end - a.at > 420 ||
      simultaneous.get(a.at)!.length !== 1 || simultaneous.get(b.at)!.length !== 1 ||
      explicitStops.has(b.at + '/' + a.s)
    ) continue
    const line = releases[6 - a.s]
    const change = line[after(line, a.at)]
    if (change?.at !== b.at) continue
    const reach = change.at - change.start
    const travel = Math.min(4, Math.abs(a.f - b.f))
    const lead = 36 + travel * 7 + (a.s === b.s ? 0 : 9)
    a.unload = Math.min((a.end - a.at) * 0.38, lead, reach * 0.72)
  }
  let index: PerformanceTimeline | undefined
  const captions = seq.keys.filter((k) => k.caption !== undefined)
  const caption = (ms: number) =>
    captions[after(captions, ms) - 1]?.caption ?? ''
  return {
    sample: seq.sample,
    travel(v: Attack, at: number) {
      const key = [40, 45, 50, 55, 59, 64][6-v.s] + (v.recording ?? v.f)
      const hz = 440 * 2 ** ((key - 69) / 12)
      return at <= v.at ? 0 : cycles(v, at - v.at) / hz
    },
    lead(at: number) {
      const change = changes.find((c) => c.key.at === at)
      return change ? at - change.start : 0
    },
    gestures,
    tail,
    releaseAt,
    timeline: () =>
      (index ??= performanceTimeline(
        seq.keys,
        groups,
        duration,
        releaseAt,
        sourceEvents,
      )),
    duration,
    voices: voices.filter((v) => v.end > v.at && !v.missed),
    caption,
  }
}
export type Score = ReturnType<typeof score>
export interface MutableProgram extends Program {
  practiceClicks(t: Timeline | undefined, on: boolean, count?: (beat: number) => void): void
  // For a fixed short practice loop the audio thread can repeat the complete
  // performance even if the GPU delivers no animation frames for several beats.
  redraw(): void
  resumeLoop(from: number, to: number, at: number, rate: number): Promise<void>
  resumeTake(at: number, rate: number): Promise<void>
  handoffTime(): number
  loopBuffer?: (
    from: number,
    to: number,
    speed: number,
    repeat?: boolean,
  ) => Promise<AudioBuffer>
  replace(next: Score, boundary: number): void
  cursor(): number
  /** Counts the changes of transport that call off an edit. */
  readonly generation: number
  /** The clock stands until a late sound is there. */
  readonly held: boolean
}
// Schedule voices against the audio clock. The animation loop only reads time.
export function scheduleAudio(
  bank: Sound,
  seq: Score,
  from: number,
  to: number,
  when: number,
  speed: number,
  loop: ClockState['loop'] = false,
  windowStart = -Infinity,
  windowEnd = Infinity,
) {
  for (const v of overlap(seq.voices, from, Math.min(to, windowEnd))) {
    if (v.at < windowStart || v.at >= windowEnd) continue
    const start = Math.max(from, v.at),
      end = Math.min(v.end, to)
    if (end <= start) continue
    const time = when + (start - from) / (speed * 1000),
      duration = (end - start) / (speed * 1000)
    const startState = seq.sample(start)
    const intensity = v.release?.intensity ?? v.velocity
    const touch = touchAt(
      start > v.at ? seq.sample(v.at) : startState,
      v.s,
      intensity,
      v.articulation ?? v.type,
      v.direction,
      v.player,
      v.speed,
      v.hybrid,
    )
    const lifted =
      touch.contact === 'pressed' ? seq.releaseAt(v.s, v.at, end) : undefined
    if (lifted !== undefined && lifted <= start) continue
    const steps = Math.min(8192, Math.max(2, Math.ceil((end - start) / 8) + 1))
    const fret = new Float32Array(steps)
    const cents = Float32Array.from({ length: steps }, (_, i) => {
      if (v.recording !== undefined)
        return 100 * (startState.tuning[6 - v.s] - [40, 45, 50, 55, 59, 64][6 - v.s])
      const t = start + ((end - start - 0.00001) * i) / (steps - 1)
      const pitch = sounding(i === 0 ? startState : seq.sample(t)).find((n) => n.s === v.s)
      fret[i] = pitch?.actual ?? v.f
      return pitch?.detune ?? 0
    })
    if (cents.some((x) => x !== cents[0]) || fret.some((x) => x !== fret[0]))
      touch.motion = {
        cents, fret, duration,
        root: 440 * 2 ** (([40, 45, 50, 55, 59, 64][6 - v.s] + v.f - 69) / 12),
      }
    const n = bank.note(
      v.kind,
      v.s,
      v.recording ?? v.f,
      -2,
      time,
      v.skip + seq.travel(v, start) / speed,
      cents[0],
      intensity,
      true,
      v.articulation ?? v.type,
      duration,
      { ...touch, take: v.take, remaining: v.remaining, phase: v.phase, age: (start-v.at)/(1000*speed) },
    )
    if (!n) continue
    if (touch.motion) {
      const curve = Float32Array.from(cents, (x) => n.bias + x)
      // A buffer source starts on the first sample at or after its onset.
      // Chromium can discard a k-rate curve starting in the preceding
      // render quantum, even a fraction of a sample before that boundary.
      // Match the first sample, ignoring sub-microframe arithmetic noise.
      // Keep the original attack, release and musical clock untouched.
      const rate = n.node.context.sampleRate
      const first = Math.ceil(time * rate - 1e-6) / rate
      n.node.detune.setValueCurveAtTime(curve, first, duration)
    }
    // A pressure release absorbs the string energy. Never re-open the
    // same voice on the next grip. Leave explicitly sustained open basses.
    const carry =
      loop &&
      loop[0] === 0 &&
      loop[1] === seq.duration &&
      end === seq.duration &&
      lifted === undefined
        ? seq.tail / (1000 * speed)
        : 0
    const off =
      time + (Math.min(end, lifted ?? end) - start) / (1000 * speed) + carry
    // Only an actual restrike can pre-damp a ringing string. Look at the
    // verified voices, not rehearsal strokes or the last displayed pose.
    // An attack beyond this playback range may not be heard at all.
    let next: Attack | undefined
    if ((lifted ?? end) === v.end && end < to) {
      for (let i = after(seq.voices, end, true); i < seq.voices.length; i++) {
        const w = seq.voices[i]
        if (w.at !== end) break
        if (w.s === v.s) {
          next = w
          break
        }
      }
    }
    // A pad absorbs the old vibration while loading. Leave time for the
    // attack of a very short note, including after seeking into its tail.
    const unloading = v.unload && touch.contact === 'pressed' &&
      !touch.motion && (lifted ?? end) === v.end && end === v.end &&
      !carry && end < to
      ? Math.min(v.unload / (1000 * speed), Math.max(0, (off - time - 0.018) * 0.55))
      : 0
    const plant =
      next?.release && next.type === 'pluck' && lifted === undefined
        ? Math.min(
            loadTime({
              string: v.s,
              age: 0,
              type: next.type,
              player: next.player,
              hybrid: next.hybrid,
            }) /
              (speed * 1000),
            Math.max(0, (off - time - 0.016) * 0.4),
          )
        : unloading
    const ends = !loop && end === seq.duration && lifted === undefined
    bank.damp(
      n,
      off - plant,
      unloading
        ? Math.max(fades.struck, unloading / 1.86)
        : next
        ? Math.max(fades.struck, plant / 3)
        : ends
          ? fades.last
          : v.f > startState.capo
            ? fades.lifted
            : fades.laid,
    )
  }
}
export function transport(
  seq: Score,
  host: {
    sound?: Sound
    progressive?: boolean
    slowFrames?(): boolean
    /** Give slow initial draws time to settle before the first refill. */
    warmupMs?(): number
    requestFrame?(advance: () => void): number
    largeBuffer?: boolean
    owns?(): boolean
    claim(cancel: () => void): void
    guard(): void
    /** Settles when the picture is whole. Playing waits for it. */
    ready?(): Promise<void> | undefined
    render(
      state: GuitarState,
      clock: ClockState,
      playing: Attack[],
      hits: Attack[],
    ): void
  },
): MutableProgram {
  const { duration } = seq
  // Schedule a fresh start ahead of the audio device's next callback.
  const audioLead = 0.045
  const click = practiceClock()
  const animate = (advance: () => void) =>
    host.requestFrame?.(advance) ?? requestAnimationFrame(advance)
  let revise: ((next: Score, boundary: number) => void) | undefined
  let cursor = () => time
  let time = 0,
    speed = 1,
    loop: ClockState['loop'] = false,
    playing = false,
    buffering = false,
    frame = 0,
    generation = 0,
    // Going on by itself after a late sound is not a change of transport.
    resumed = 0,
    resuming = false
  const ends = new Set<() => void>()
  let unfollow: (() => void) | undefined
  let clip: AudioBufferSourceNode | undefined
  // A hidden tab can stop delivering frames even while the audio context runs.
  // Buffered loops run in Web Audio. Longer streams still need their scheduler.
  const hidden = () => typeof document !== 'undefined' && document.hidden
  let background: ReturnType<typeof setTimeout> | undefined
  let stopWatching: (() => void) | undefined
  const position = () => (clip || (playing && hidden()) ? cursor() : time)
  let transfer = position
  const snapshot = (): ClockState => ({
    time: position(),
    speed,
    loop: loop ? [...loop] : false,
    playing,
    ...(buffering ? { buffering: true } : {}),
    caption: seq.caption(position()),
  })
  function cancel() {
    ++generation
    click.stop()
    clip?.stop()
    clip?.disconnect()
    clip = undefined
    buffering = false
    revise = undefined
    cursor = () => time
    transfer = position
    playing = false
    cancelAnimationFrame(frame)
    clearTimeout(background)
    stopWatching?.()
    stopWatching = undefined
    unfollow?.()
  }
  function draw(ms: number, prior = ms, drain = false) {
    time = Math.min(duration, Math.max(0, ms))
    const live = overlap(seq.voices, time, time).filter((v) => v.end > time)
    host.render(
      seq.sample(time),
      snapshot(),
      live,
      seq.voices
        .slice(after(seq.voices, prior), after(seq.voices, time))
        .filter(
          (v) =>
            (playing || drain) &&
            v.at > prior &&
            // While a sound is on its way the clock stands on its note, which is
            // struck once playing goes on.
            (buffering ? v.at < time : v.at <= time) &&
            (!loop || v.at < loop[1]),
        ),
    )
  }
  function seek(ms: number) {
    host.guard()
    if (!inRange(ms, 0, Number.MAX_VALUE)) throw RangeError('Invalid cursor')
    host.claim(cancel)
    draw(ms)
  }
  async function play(
    ms = time >= duration ? 0 : time,
    again = false,
    handoff = false,
  ) {
    if (loop && (ms >= loop[1] || ms < loop[0])) ms = loop[0]
    if (again) ++resumed
    resuming = again
    // A primed player can assume ownership and start its audio before
    // drawing. Sending a paused seek frame here stalls the handoff on a
    // busy GPU and briefly shows the Play button in the middle of a loop.
    if (handoff) {
      host.claim(cancel)
      time = ms
    } else seek(ms)
    if (time >= duration) return
    const token = generation
    const count = click.takeLead()
    const sound = seq.voices.length ? host.sound : undefined
    playing = true
    function finish(last: number) {
      click.stop()
      stopWatching?.()
      playing = false
      draw(duration, last, true)
      if (token !== generation) return
      for (const fn of [...ends]) {
        try {
          fn()
        } catch (error) {
          console.error(error)
        }
      }
    }
    // A severely delayed renderer cannot reliably feed the streaming
    // scheduler. Bound the output at 48 kHz stereo float, the number
    // of attacks and the number of decoded recordings independently.
    // Keep the small budget for loops and unknown memory capacity.
    const slow = !!host.slowFrames?.()
    const large = !loop && host.largeBuffer
    const bytes = 8 * Math.ceil((48 * duration) / speed)
    const mib = 1024 ** 2
    const fits = large
      ? bytes <= 64 * mib && seq.voices.length <= 1024
      : duration / speed <= 45000 && seq.voices.length <= 512
    // A short performance can use more positions than a long one. Share
    // the budget between the render and decoded source files, reserving a
    // MiB per mono strike (up to 4.8 s at 48 kHz). Count velocity layers
    // as well as returning attacks, but only once per actual recording.
    const capacity = large ? Math.min(96, Math.floor((120 * mib - bytes) / mib)) : 24
    const bufferedTake =
      sound && api.loopBuffer &&
      slow &&
      fits &&
      new Set(
        seq.voices.map((v) => sound.sample(
          v.kind, v.s, v.recording ?? v.f, v.release?.intensity ?? v.velocity, v.take,
        ).file),
      ).size <= capacity
    if (
      sound &&
      api.loopBuffer &&
      (bufferedTake || (loop && (loop[1] - loop[0]) / speed <= 30000))
    ) {
      const repeat = !!loop
      const [from, to] = loop || [0, duration]
      const span = to - from
      buffering = true
      try {
        sound.unlock()
        const [buffer] = await Promise.all([
          api.loopBuffer(from, to, speed, repeat),
          sound.ctx.state === 'running' ? undefined : sound.ctx.resume(),
          host.ready?.(),
        ])
        if (token !== generation) return
        const source = sound.ctx.createBufferSource()
        source.buffer = buffer
        source.loop = repeat
        source.connect(sound.output!)
        // A pickup can start after beat zero. Play the initial rest once.
        // On later passes the previous grip rings into that interval. Only
        // the loop region counts toward the score period, to the sample.
        let period = buffer.duration
        if (repeat && seq.tail && from === 0 && to === duration) {
          const extra = Math.floor(
            (seq.tail * buffer.sampleRate) / (1000 * speed),
          )
          source.loopStart = extra / buffer.sampleRate
          period = (buffer.length - extra) / buffer.sampleRate
        }
        const offset = ((ms - from) / span) * period
        // A one-shot take needs the same lead as the streaming scheduler
        // at score zero. Keep seeks, replacements and loop handoffs immediate.
        const origin = click.begin(sound, sound.now + (count || (!repeat && ms === 0) ? audioLead : 0),
          ms, to, span / period, repeat ? from : false, count)
        source.start(origin, offset)
        clip = source
        buffering = false
        // Follow the exact buffer duration (including sample rounding).
        const elapsed = () => sound.now - origin
        const phase = () => (Math.max(0, elapsed()) + offset) / period
        cursor = () =>
          from + (repeat ? phase() % 1 : Math.min(1, phase())) * span
        let pass = 0,
          last = ms - 0.0001
        function complete() {
          if (token !== generation || clip !== source) return
          cancelAnimationFrame(frame)
          source.onended = null
          source.disconnect()
          clip = undefined
          cursor = () => time
          finish(last)
        }
        if (!repeat) source.onended = complete
        function followLoop() {
          if (token !== generation || clip !== source) return
          if (hidden()) return
          // The cursor is clamped to zero during the lead. Deliver the
          // first attack only when the buffer starts, even after a stall.
          if (elapsed() < 0) {
            frame = animate(followLoop)
            return
          }
          const lap = Math.floor(phase())
          if (!repeat && lap >= 1) return complete()
          if (lap !== pass) {
            last = from - 0.0001
            pass = lap
          }
          const at = cursor()
          draw(at, last)
          last = at
          if (token === generation) frame = animate(followLoop)
        }
        if (typeof document !== 'undefined') {
          const changed = () => {
            cancelAnimationFrame(frame)
            if (!hidden()) followLoop()
          }
          document.addEventListener('visibilitychange', changed)
          stopWatching = () =>
            document.removeEventListener('visibilitychange', changed)
        }
        followLoop()
        return
      } catch (error) {
        if (token !== generation) return
        if (!large || clip) {
          cancel()
          throw error
        }
        // A browser may refuse a large allocation despite the device hint.
        // Nothing has played yet. Fall through to the streaming scheduler.
        buffering = false
      }
    }
    const ready = host.ready?.()
    if (ready && !sound) {
      await ready
      if (token !== generation) return
    }
    // A slow renderer may block the first animation callback for seconds.
    // Decode the entire first scheduling window before starting the clock.
    const minimum = slow ? 6000 : (host.warmupMs?.() ?? 1000)
    if (sound) {
      try {
        sound.unlock()
        await Promise.all([
          ready,
          handoff && sound.ctx.state === 'running'
            ? undefined
            : sound.ctx.resume(),
          ...seq.voices
            .filter(
              (v) =>
                !host.progressive ||
                (v.at < time + minimum * speed && v.end > time) ||
                (loop && v.at < loop[0] + minimum * speed && v.end > loop[0]),
            )
            .map((v) =>
              sound.load(
                v.kind,
                v.s,
                v.recording ?? v.f,
                undefined,
                v.release?.intensity ?? v.velocity,
                v.take,
              ),
            ),
        ])
      } catch (e) {
        if (generation === token) {
          playing = false
          sound.failure()
        }
        return
      }
      if (token !== generation) return
    }
    const now = () => (sound ? sound.now : performance.now() / 1000)
    let begin = time,
      // The existing clock is already running during a handoff. Adding
      // the fresh-start lead here would lose time on every change of hand.
      origin = now() + (sound && !handoff ? audioLead : 0),
      last = begin - 0.0001,
      queued = false
    const end = loop ? loop[1] : duration
    if (sound) origin = click.begin(sound, origin, begin, end, speed * 1000, loop && loop[0], count)
    // Schedule attacks once. A note may ring across several windows.
    let scheduled = -Infinity,
      nextScheduled = -Infinity,
      loading = false
    // Keep the first part of the score on the audio thread while the renderer
    // warms up. Later edits can still cancel future voices at their boundary.
    let ahead = minimum
    const windowMs = () =>
      host.progressive
        ? Math.max((hidden() ? Math.max(2000, ahead) : ahead) * speed, 100)
        : Infinity
    function fill(at: number) {
      if (!sound || loading || scheduled >= end) return true
      let until = Math.min(end, at + windowMs())
      if (until <= scheduled) return true
      if (host.progressive) {
        const preload = Math.min(
          end,
          at + Math.max(hidden() ? 5000 : 2200, 2 * ahead) * speed,
        )
        const upcoming = seq.voices
          .slice(
            after(seq.voices, scheduled, true),
            after(seq.voices, preload, true),
          )
          .filter((v) => v.end > begin && v.at >= scheduled && v.at < preload)
        const missing = upcoming.filter(
          (v) =>
            !sound.bank.has(
              sound.sample(
                v.kind,
                v.s,
                v.recording ?? v.f,
                v.release?.intensity ?? v.velocity,
                v.take,
              ).file,
            ),
        )
        for (const v of missing)
          void sound
            .load(
              v.kind,
              v.s,
              v.recording ?? v.f,
              undefined,
              v.release?.intensity ?? v.velocity,
              v.take,
            )
            .catch(() => {})
        const imminent = missing.filter((v) => v.at < until)
        if (imminent.length) {
          // Preserve the cursor at a sample underrun, then re-anchor to the audio clock.
          const first = imminent.reduce((a, b) => (a.at < b.at ? a : b))
          if (first.at - at < 65 * speed) {
            loading = true
            const resume = Math.min(at, first.at)
            click.stop()
            sound.stop()
            buffering = true
            draw(resume, last)
            Promise.all(
              imminent.map((v) =>
                sound.load(
                  v.kind,
                  v.s,
                  v.recording ?? v.f,
                  undefined,
                  v.release?.intensity ?? v.velocity,
                  v.take,
                ),
              ),
            )
              .then(() => {
                if (token === generation) void play(resume, true)
              })
              .catch(() => {
                if (token === generation) {
                  cancel()
                  sound.failure()
                }
              })
            return false
          }
          // Already decoded attacks before the missing sample are still on time.
          until = first.at
          if (until <= scheduled) return true
        }
      }
      scheduleAudio(
        sound,
        seq,
        begin,
        end,
        origin,
        speed,
        loop,
        scheduled,
        until,
      )
      scheduled = until
      return true
    }
    cursor = () =>
      playing && !buffering
        ? Math.min(end, begin + Math.max(0, now() - origin) * speed * 1000)
        : time
    // A switch can arrive between frames. Follow sounds already on the
    // audio thread, but never skip the first attack still waiting to be
    // scheduled, even if a draw lasted longer than the scheduling window.
    transfer = () => {
      const at = cursor()
      if (queued && loop && at >= end) {
        const over = begin + (now() - origin) * speed * 1000 - end
        return Math.min(loop[0] + over, nextScheduled)
      }
      if (!sound || scheduled >= at) return at
      const next = seq.voices[after(seq.voices, scheduled, true)]
      return next ? Math.min(at, next.at) : at
    }
    resuming = false
    revise = (next, boundary) => {
      if (loading) throw Error('Waiting for samples')
      const when = origin + (boundary - begin) / (speed * 1000)
      if (sound) {
        // Drop obsolete future attacks and shorten only notes whose new
        // release precedes the scheduled one. Keep auditions independent.
        for (const voice of [...sound.live]) {
          if (voice.view !== -2) continue
          if (voice.onset >= when - 1e-6) {
            sound.cut(voice)
            continue
          }
          const t = begin + (voice.onset - origin) * speed * 1000
          const previous = seq.voices.find(
            (v) => v.s === voice.s && v.at <= t + 1e-3 && v.end > boundary,
          )
          if (
            previous &&
            !next.voices.some(
              (v) =>
                v.s === voice.s && v.at === previous.at && v.end > boundary,
            )
          ) {
            sound.damp(voice, when, fades.lifted)
          }
        }
      }
      Object.assign(seq, next)
      scheduled = Math.min(scheduled, boundary)
      queued = false
      fill(cursor())
    }
    if (sound) {
      try {
        if (!fill(begin)) return
      } catch (e) {
        playing = false
        sound.stop()
        throw e
      }
    }
    function tick() {
      if (token !== generation) return
      const clock = now()
      if (clock < origin) {
        scheduleTick()
        return
      }
      let cursor = begin + (clock - origin) * speed * 1000
      if (sound && host.progressive && !queued && scheduled < end) {
        // A frame can arrive after the entire scheduled window. Starting
        // overdue sources in the past bunches them together. Waiting at the
        // first *missing sample* instead would silently drop decoded attacks
        // before it. Resume on the first unscheduled attack, keeping its chord
        // and all subsequent intervals intact. Written rests can pass freely.
        const frameMs = (cursor - last) / speed
        const next =
          scheduled < cursor
            ? seq.voices[after(seq.voices, scheduled, true)]
            : undefined
        if (next && next.at < end && next.at < cursor) {
          origin = clock + audioLead - (next.at - begin) / (speed * 1000)
          click.begin(sound, clock + audioLead, next.at, end, speed * 1000, loop && loop[0])
          cursor = Math.max(begin, last, next.at - 45 * speed)
        }
        // Retain a second of decoded attacks on the audio thread even
        // late in a long performance. Grow the window on slow displays.
        ahead = Math.min(
          slow || host.slowFrames?.() ? 12000 : Math.max(2000, minimum),
          Math.max(minimum, 3 * frameMs, ahead * 0.99),
        )
      }
      const stopAt = origin + (end - begin) / (speed * 1000)
      if (!fill(cursor)) return
      if (
        loop &&
        sound &&
        !queued &&
        stopAt - now() < (hidden() ? 1.5 : 0.18)
      ) {
        nextScheduled = Math.min(end, loop[0] + windowMs())
        scheduleAudio(
          sound,
          seq,
          loop[0],
          end,
          stopAt,
          speed,
          loop,
          -Infinity,
          nextScheduled,
        )
        queued = true
      }
      if (cursor >= end) {
        if (!loop) {
          return finish(last)
        }
        // Deliver the end of the last interval even if the display was
        // suspended over a release. Loop ranges are half-open.
        if (!hidden() && seq.voices.some((v) => v.at > last && v.at < end)) {
          draw(end, last, true)
          if (token !== generation) return
        }
        const len = end - loop[0]
        cursor = loop[0] + ((cursor - end) % len)
        begin = loop[0]
        origin =
          stopAt +
          (Math.floor(((now() - stopAt) * speed * 1000) / len) * len) /
            (speed * 1000)
        last = begin - 0.0001
        scheduled = queued ? nextScheduled : -Infinity
        queued = false
        if (!fill(cursor)) return
      }
      if (hidden()) time = cursor
      else draw(cursor, last)
      last = cursor
      if (token === generation) scheduleTick()
    }
    function scheduleTick() {
      if (hidden()) background = setTimeout(tick, 120)
      else frame = animate(tick)
    }
    if (sound && typeof document !== 'undefined') {
      const changed = () => {
        cancelAnimationFrame(frame)
        clearTimeout(background)
        if (token === generation && playing && !loading) tick()
      }
      document.addEventListener('visibilitychange', changed)
      stopWatching = () =>
        document.removeEventListener('visibilitychange', changed)
    }
    tick()
  }
  function setLoop(value: boolean | [number, number]) {
    const range = value === true ? ([0, duration] as [number, number]) : value
    if (
      range !== false &&
      (!Array.isArray(range) ||
        range.length !== 2 ||
        !inRange(range[0], 0, duration) ||
        !inRange(range[1], range[0] + 50, duration))
    )
      throw RangeError('Invalid loop')
    loop = range ? [...range] : false
  }
  function setSpeed(value: number) {
    if (!inRange(value, 0.1, 3))
      throw RangeError('Speed must be between 0.1 and 3')
    speed = value
  }
  const api: MutableProgram = {
    practiceClicks: click.toggle,
    get timeline() {
      return seq.timeline()
    },
    duration,
    redraw() {
      host.guard()
      if (host.owns?.() !== false) draw(position())
    },
    resumeLoop(from, to, at, rate) {
      host.guard()
      setLoop([from, to])
      setSpeed(rate)
      return play(at, false, true)
    },
    resumeTake(at, rate) {
      host.guard()
      if (!inRange(at, 0, duration)) throw RangeError('Invalid cursor')
      setSpeed(rate)
      setLoop(false)
      return play(at, false, true)
    },
    get generation() {
      return generation - resumed
    },
    get held() {
      return playing && (buffering || resuming)
    },
    cursor: () => cursor(),
    handoffTime: () => transfer(),
    replace(next, boundary) {
      host.guard()
      if (next.duration !== duration)
        throw RangeError('Live edits must keep the passage length.')
      if (clip) {
        const at = cursor()
        Object.assign(seq, next)
        void play(at).catch(() => host.sound?.failure())
      } else if (playing && revise) revise(next, boundary)
      else if (playing && !unfollow) throw Error('Playback is starting')
      else {
        Object.assign(seq, next)
        if (host.owns?.() !== false) draw(time)
      }
    },
    seek,
    snapshot,
    play: (ms) => play(ms),
    onEnd(fn) {
      host.guard()
      ends.add(fn)
      return () => {
        ends.delete(fn)
      }
    },
    pause() {
      if (playing) seek(position())
    },
    loop(v) {
      const at = position()
      setLoop(v)
      if (playing) void play(at)
    },
    speed(v) {
      const at = position()
      setSpeed(v)
      if (playing) void play(at)
    },
    restore(v) {
      setSpeed(v.speed)
      setLoop(v.loop)
      seek(v.time)
    },
    follow(media, offset = 0) {
      if (!Number.isFinite(offset)) throw RangeError('Invalid media offset')
      seek(0)
      const sync = () => {
        cancelAnimationFrame(frame)
        playing = !media.paused && !media.ended
        draw(media.currentTime * 1000 - offset)
        if (playing) frame = animate(sync)
      }
      const events = [
        'playing',
        'pause',
        'seeked',
        'timeupdate',
        'ended',
        'ratechange',
      ]
      for (const e of events) media.addEventListener(e, sync)
      const release = () => {
        if (unfollow !== release) return
        for (const e of events) media.removeEventListener(e, sync)
        cancelAnimationFrame(frame)
        playing = false
        unfollow = undefined
      }
      unfollow = release
      sync()
      return release
    },
  }
  return api
}
