import {
  loadTime,
  isPlayer,
  type Stroke,
  type Playing,
  smooth,
} from './performance.ts'
import {
  fingerDirection,
  minimumJerk,
  sweepAt,
  fingerRelease,
} from './touch.ts'
import {
  sounding,
  touchAt,
  timeline,
  type Cue,
  type GuitarState,
} from './program.ts'
import type { Kind, Spec } from './music.ts'
import type { Sound } from './sound.ts'

export type Attack = {
  s: number
  f: number
  at: number
  end: number
  kind: Kind
  velocity: number
  missed?: boolean
  release?: Stroke['release']
  sweep?: Stroke['sweep']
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
  caption: string
}
export interface Program {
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
const order = [6, 5, 4, 3, 2, 1]
const inRange = (x: number, a: number, b: number) =>
  Number.isFinite(x) && x >= a && x <= b
export function score(
  base: GuitarState,
  cues: readonly Cue[],
  specs: Record<Kind, Spec>,
  probe?: (o: Playing, voices: Attack[]) => boolean[],
) {
  const seq = timeline(base, cues, specs)
  const events: { at: number; s: number; voice?: Attack }[] = []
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
          'pluck',
          'strum',
          'hammer',
          'pull',
          'harmonic',
        ].includes(a.type)
      )
        throw RangeError('Unknown action')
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
      if (a.type === 'mute') stops.push({ at, strings })
      const size = strings.filter((s) => state.frets[6 - s] !== null).length
      const strokeTime = (i: number) =>
        sweepAt(i, size, spread, a.direction === 'up', state.physics)
      // Each string sounds at its own instant. Keep a common wrist clock
      // through the whole sweep, including slow brushes and omitted strings.
      const sweepDuration = size > 1 ? strokeTime(size - 1) : 0
      let count = 0
      for (const s of strings) {
        if (!order.includes(s)) throw RangeError('Invalid action string')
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
        const limit =
          a.type === 'dead'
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
            ? { offset: start - at, duration: sweepDuration, count: size }
            : undefined,
          end: limit,
          velocity,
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
          skip: a.type === 'hammer' ? 0.043 : a.type === 'pull' ? 0.022 : 0,
        }
        events.push({ at: start, s, voice })
      }
    }
    prev = state
  }
  const active = new Map<number, Attack>()
  const ends = new Map<Attack, number>()
  const voices: Attack[] = []
  for (const { s, at, voice } of events.sort((a, b) => a.at - b.at)) {
    const old = active.get(s)
    if (old) old.end = Math.min(old.end, at)
    active.delete(s)
    if (voice) {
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
      const atContact = touchAt(st, s, voice.velocity, voice.type)
      if (atContact.contact === 'hover') voice.recording = st.capo
      voice.end = Math.min(voice.end, duration)
      ends.set(voice, voice.end)
      active.set(s, voice)
      voices.push(voice)
    }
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
  const changes = seq.keys.flatMap((key, i) => {
    const prior = seq.keys[i - 1]?.state
    if (
      !prior ||
      prior.instrument !== key.state.instrument ||
      key.actions.some((a) => a.type === 'hammer' || a.type === 'pull')
    )
      return []
    const moving = key.state.frets.map(
      (f, j) =>
        f !== prior.frets[j] ||
        (f && key.state.fingers[6 - j] !== prior.fingers[6 - j]),
    )
    if (!moving.some(Boolean)) return []
    // Finish the full sweep even if it ends on a common or open string.
    const last = voices.findLast(
      (v) => v.at < key.at && (v.type === 'strum' || moving[6 - v.s]),
    )
    const previousChange = seq.keys
      .slice(0, i)
      .findLast(
        (k, j) =>
          !j ||
          k.state.frets.some(
            (f, x) =>
              f !== seq.keys[j - 1].state.frets[x] ||
              (f &&
                k.state.fingers[6 - x] !==
                  seq.keys[j - 1].state.fingers[6 - x]),
          ),
      )
    // Large shifts need an earlier release than a one-fret chord change.
    // Never borrow time from a required attack on a moving string.
    const spec = specs[key.state.instrument]
    const center = (st: GuitarState) => {
      const z = st.frets.flatMap((f, j) =>
        f ? [spec.frames[6 - j + ':' + f].contact[2]] : [],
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
  // A blade has its own trajectory. Preserve its two neighbours across
  // rests, including when a ringing finger note is the closest event.
  const picked = voices.filter(
    (v) => v.type !== 'hammer' && v.type !== 'pull' && v.end > v.at,
  )
  const blades = picked.filter((v) => !v.player || v.player === 'pick')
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
  const wrap = new Map<Attack, Stroke['following']>()
  for (const v of picked) {
    if (continuations.has(v)) continue
    const first = next.get(v.player)
    if (first)
      wrap.set(v, {
        gap: duration + first.at - v.at,
        string: first.s,
        pinch: counts.get(first.at)! > 1,
        brush: first.type === 'strum',
      })
  }
  const firstNotes = picked.filter(
    (v) => v.at < 400 || v === picked[0] || v === blades[0],
  )
  const lastNotes = picked.filter(
    (v) => v.at > duration - 400 || v === picked.at(-1) || v === blades.at(-1),
  )
  function gestures(
    time: number,
    loop: ClockState['loop'] = false,
  ): Pick<Playing, 'strokes' | 'transition' | 'damping'> {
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
    const lastBlade = blades.findLast((v) => v.at <= time)
    const nextBlade = blades.find((v) => v.at > time)
    const past = picked.findLast((v) => v.at <= time),
      future = picked.find((v) => v.at > time)
    const cycle =
      loop &&
      loop[0] === 0 &&
      loop[1] === duration &&
      duration > 0 &&
      picked[0]?.kind === picked.at(-1)?.kind
    function stroke(v: Attack, age: number, ghost = false) {
      strokes.push({
        string: v.s,
        type: v.type,
        velocity: v.velocity,
        release: v.release,
        sweep: v.sweep,
        speed: v.speed,
        age,
        player: v.player,
        following: continuations.get(v) ?? (cycle ? wrap.get(v) : undefined),
        hybrid: v.hybrid,
        direction: v.direction,
        hold: v.hold,
        ended: v.missed || (ghost && age >= 0) || (!ghost && time >= v.end),
        cycles:
          !ghost && age >= 0 && time < v.end && age < 6000
            ? cycles(v, age)
            : undefined,
      })
    }
    if (cycle)
      for (const v of lastNotes) {
        const age = time + duration - v.at
        if (
          v.at < duration &&
          v.end > v.at &&
          (age < 400 ||
            (!past && v === picked.at(-1)) ||
            (!lastBlade && v === blades.at(-1)))
        )
          stroke(v, age, true)
      }
    for (const v of voices) {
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
      for (const v of firstNotes) {
        const age = time - duration - v.at
        if (
          age < 0 &&
          v.end > v.at &&
          (age > -400 ||
            (!future && v === picked[0]) ||
            (!nextBlade && v === blades[0]))
        )
          stroke(v, age, true)
      }
    const move = changes.find((c) => time >= c.start && time < c.key.at)
    if (!move) return { strokes, damping }
    const alt = move.key.state
    const t = Math.min(1, (time - move.start) / (move.land - move.start))
    // Ramp into constant-speed travel, then brake before the new attack.
    const ramp = move.fast ? 0.12 : 0.2
    const speedRamp = (u: number) => (u * u) / (2 * ramp * (1 - ramp))
    const glide =
      t < ramp
        ? speedRamp(t)
        : t > 1 - ramp
          ? 1 - speedRamp(1 - t)
          : (t - ramp / 2) / (1 - ramp)
    const motions = sounding(alt).map((n) => ({
      s: n.s,
      fret: n.actual,
      bend: alt.bends[n.s] ?? 0,
    }))
    return {
      strokes,
      damping,
      transition: {
        motions,
        fingers: alt.fingers,
        previous: false,
        amount:
          move.glide || move.fast
            ? glide
            : 0.45 * smooth(t) + 0.2 * minimumJerk(t) + 0.35 * glide,
        duration: move.land - move.start,
      },
    }
  }
  // Check the approach against the resting wire and the loaded pad
  // against the deflected wire. Group simultaneous fingers in one pose.
  // Use the authored clock even when the display drops a frame.
  if (probe) {
    const groups = new Map<number, Attack[]>()
    for (const v of picked) {
      if (
        v.type !== 'pluck' ||
        !v.player ||
        v.player === 'pick' ||
        v.hybrid ||
        v.missed
      )
        continue
      const group = groups.get(v.at) ?? []
      group.push(v)
      groups.set(v.at, group)
    }
    for (const [at, group] of groups) {
      const state = seq.sample(at)
      if (state.hands !== 'both' && state.hands !== 'pick') continue
      const check = (t: number, hits: Attack[]) => {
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
          if (!contacts[i]) v.missed = true
        })
      }
      // A first note at t=0 can have its approach before playback begins.
      const bass = group.filter((v) => v.player === 'thumb')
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
        touchAt(seq.sample(t), v.s, v.velocity, v.type).contact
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
  // On a repeated picking pattern the final stroke can still be ringing
  // as the thumb prepares the first one. Only carry unbounded plucks on
  // a single unchanged grip. Mutes, explicit lengths and edits win.
  const tail = cues.every(
    (cue, i) =>
      (!i || !cue.set) &&
      (cue.actions ?? []).every(
        (a) => a.type === 'pluck' && a.duration === undefined,
      ),
  )
    ? Math.min(400, voices.find((v) => !v.missed)?.at ?? 0)
    : 0
  const captions = seq.keys.filter((k) => k.caption !== undefined)
  const caption = (ms: number) =>
    captions.findLast((k) => k.at <= ms)?.caption ?? ''
  return {
    sample: seq.sample,
    gestures,
    tail,
    releaseAt(s: number, from: number, to: number) {
      const move = changes.find(
        (c) => c.key.at > from && c.start < to && c.moving[6 - s],
      )
      const release = move && move.start + (move.land - move.start) * 0.18
      return release === undefined ? undefined : Math.max(from, release)
    },
    duration,
    voices: voices.filter((v) => v.end > v.at && !v.missed),
    caption,
  }
}
type Score = ReturnType<typeof score>
// Schedule voices against the audio clock. The animation loop only reads time.
export function scheduleAudio(
  bank: Sound,
  seq: Score,
  from: number,
  to: number,
  when: number,
  speed: number,
  loop: ClockState['loop'] = false,
) {
  for (const v of seq.voices) {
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
      v.type,
      v.direction,
      v.player,
      v.speed,
      v.hybrid,
    )
    const pitchAt = (at: number) =>
      v.recording !== undefined
        ? 100 * (startState.tuning[6 - v.s] - [40, 45, 50, 55, 59, 64][6 - v.s])
        : (sounding(seq.sample(at)).find((n) => n.s === v.s)?.detune ?? 0)
    const lifted =
      touch.contact === 'pressed' ? seq.releaseAt(v.s, v.at, end) : undefined
    if (lifted !== undefined && lifted <= start) continue
    const n = bank.note(
      v.kind,
      v.s,
      v.recording ?? v.f,
      -2,
      time,
      v.skip + ((start - v.at) / (1000 * speed)) * 2 ** (pitchAt(start) / 1200),
      pitchAt(start),
      intensity,
      true,
      v.type,
      duration,
      touch,
    )
    if (!n) continue
    const steps = Math.min(8192, Math.max(2, Math.ceil((end - start) / 8) + 1))
    const curve = Float32Array.from(
      { length: steps },
      (_, i) =>
        n.bias + pitchAt(start + ((end - start - 0.00001) * i) / (steps - 1)),
    )
    if (curve.some((x) => x !== curve[0]))
      n.node.detune.setValueCurveAtTime(curve, time, duration)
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
    if (off < time + duration) n.gain.gain.cancelScheduledValues(off)
    n.gain.gain.setTargetAtTime(0, off, 0.007)
    n.node.stop(time + duration + carry + 0.04)
  }
}
export function transport(
  seq: Score,
  host: {
    sound?: Sound
    claim(cancel: () => void): void
    guard(): void
    render(
      state: GuitarState,
      clock: ClockState,
      playing: Attack[],
      hits: Attack[],
    ): void
  },
): Program {
  const { duration } = seq
  let time = 0,
    speed = 1,
    loop: ClockState['loop'] = false,
    playing = false,
    frame = 0,
    generation = 0
  const ends = new Set<() => void>()
  let unfollow: (() => void) | undefined
  const snapshot = (): ClockState => ({
    time,
    speed,
    loop: loop ? [...loop] : false,
    playing,
    caption: seq.caption(time),
  })
  function cancel() {
    ++generation
    playing = false
    cancelAnimationFrame(frame)
    unfollow?.()
  }
  function draw(ms: number, prior = ms) {
    time = Math.min(duration, Math.max(0, ms))
    const live = seq.voices.filter((v) => v.at <= time && v.end > time)
    host.render(
      seq.sample(time),
      snapshot(),
      live,
      seq.voices.filter((v) => playing && v.at > prior && v.at <= time),
    )
  }
  function seek(ms: number) {
    host.guard()
    if (!inRange(ms, 0, Number.MAX_VALUE)) throw RangeError('Invalid cursor')
    host.claim(cancel)
    draw(ms)
  }
  async function play(ms = time >= duration ? 0 : time) {
    if (loop && (ms >= loop[1] || ms < loop[0])) ms = loop[0]
    seek(ms)
    if (time >= duration) return
    const token = generation
    const sound = seq.voices.length ? host.sound : undefined
    playing = true
    if (sound) {
      try {
        sound.unlock()
        await Promise.all([
          sound.ctx.resume(),
          ...seq.voices.map((v) => sound.load(v.kind, v.s, v.recording ?? v.f)),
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
      origin = now() + (sound ? 0.045 : 0),
      last = begin - 0.0001,
      queued = false
    const end = loop ? loop[1] : duration
    if (sound) {
      try {
        scheduleAudio(sound, seq, begin, end, origin, speed, loop)
      } catch (e) {
        playing = false
        sound.stop()
        throw e
      }
    }
    function tick() {
      if (token !== generation) return
      const stopAt = origin + (end - begin) / (speed * 1000)
      if (now() < origin) {
        frame = requestAnimationFrame(tick)
        return
      }
      let cursor = begin + Math.max(0, now() - origin) * speed * 1000
      if (loop && sound && !queued && stopAt - now() < 0.18) {
        scheduleAudio(sound, seq, loop[0], end, stopAt, speed, loop)
        queued = true
      }
      if (cursor >= end) {
        if (!loop) {
          playing = false
          draw(end)
          if (token !== generation) return
          for (const fn of [...ends]) {
            try {
              fn()
            } catch (error) {
              console.error(error)
            }
          }
          return
        }
        const len = end - loop[0]
        cursor = loop[0] + ((cursor - end) % len)
        begin = loop[0]
        origin =
          stopAt +
          (Math.floor(((now() - stopAt) * speed * 1000) / len) * len) /
            (speed * 1000)
        last = begin - 0.0001
        queued = false
      }
      draw(cursor, last)
      last = cursor
      if (token === generation) frame = requestAnimationFrame(tick)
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
    if (!inRange(value, 0.25, 3))
      throw RangeError('Speed must be between 0.25 and 3')
    speed = value
  }
  return {
    duration,
    seek,
    snapshot,
    play,
    onEnd(fn) {
      host.guard()
      ends.add(fn)
      return () => {
        ends.delete(fn)
      }
    },
    pause() {
      if (playing) seek(time)
    },
    loop(v) {
      setLoop(v)
      if (playing) void play(time)
    },
    speed(v) {
      setSpeed(v)
      if (playing) void play(time)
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
        if (playing) frame = requestAnimationFrame(sync)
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
}
