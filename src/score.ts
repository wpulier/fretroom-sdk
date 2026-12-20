import { isPlayer, type Stroke, type Playing, smooth } from './performance.ts'
import { sounding, timeline, type Cue, type GuitarState } from './program.ts'
import type { Kind, Spec } from './music.ts'
import type { Sound } from './sound.ts'

export type Attack = {
  s: number
  f: number
  at: number
  end: number
  kind: Kind
  velocity: number
  type: string
  skip: number
  direction?: Stroke['direction']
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
) {
  const seq = timeline(base, cues, specs)
  const events: { at: number; s: number; voice?: Attack }[] = []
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
        !['mute', 'pluck', 'strum', 'hammer', 'pull', 'harmonic'].includes(
          a.type,
        )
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
        const start = at + count++ * spread
        const limit = a.duration ? start + a.duration : Infinity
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
          end: limit,
          velocity,
          player: a.player,
          direction: a.direction,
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
      voice.end = Math.min(voice.end, duration)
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
      const n = sounding(seq.sample(at), specs[v.kind].scale).find(
        (n) => n.s === v.s,
      )
      c.push(
        c[i] +
          dt *
            0.44 *
            2 ** (((n?.midi ?? 69) + (n?.cents ?? 0) / 100 - 69) / 12),
      )
    }
    return c[step] + (c[step + 1] - c[step]) * (age / dt - step)
  }
  const changes = seq.keys.filter(
    (k, i) => i && k.state.frets !== seq.keys[i - 1].state.frets,
  )
  function gestures(time: number): Pick<Playing, 'strokes' | 'transition'> {
    const strokes: Stroke[] = []
    const picked = voices.filter(
      (v) => v.type !== 'hammer' && v.type !== 'pull',
    )
    const past = picked.findLast((v) => v.at <= time),
      future = picked.find((v) => v.at > time)
    for (const v of voices) {
      const age = time - v.at
      if (
        v.end <= v.at ||
        (past !== v &&
          future !== v &&
          (age < -400 || (time >= v.end && age > 400)))
      )
        continue
      strokes.push({
        string: v.s,
        type: v.type,
        velocity: v.velocity,
        age,
        player: v.player,
        direction: v.direction,
        hold: v.hold,
        ended: time >= v.end,
        cycles:
          age >= 0 && time < v.end && age < 6000 ? cycles(v, age) : undefined,
      })
    }
    const change = changes
      .filter((k) => Math.abs(k.at - time) < 140)
      .sort((a, b) => Math.abs(a.at - time) - Math.abs(b.at - time))[0]
    if (!change) return { strokes }
    const previous = time >= change.at
    const alt = seq.sample(previous ? change.at - 0.00001 : change.at)
    if (alt.instrument !== seq.sample(time).instrument) return { strokes }
    const motions = sounding(alt).map((n) => ({
      s: n.s,
      fret: n.actual,
      bend: alt.bends[n.s] ?? 0,
    }))
    return {
      strokes,
      transition: {
        motions,
        fingers: alt.fingers,
        previous,
        amount: smooth(1 - Math.abs(change.at - time) / 140),
      },
    }
  }
  const captions = seq.keys.filter((k) => k.caption !== undefined)
  const caption = (ms: number) =>
    captions.findLast((k) => k.at <= ms)?.caption ?? ''
  return {
    sample: seq.sample,
    gestures,
    duration,
    voices: voices.filter((v) => v.end > v.at),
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
) {
  for (const v of seq.voices) {
    const start = Math.max(from, v.at),
      end = Math.min(v.end, to)
    if (end <= start) continue
    const time = when + (start - from) / (speed * 1000),
      duration = (end - start) / (speed * 1000)
    const pitchAt = (at: number) =>
      sounding(seq.sample(at)).find((n) => n.s === v.s)?.detune ?? 0
    const n = bank.note(
      v.kind,
      v.s,
      v.f,
      -2,
      time,
      v.skip + ((start - v.at) / (1000 * speed)) * 2 ** (pitchAt(start) / 1200),
      pitchAt(start),
      v.velocity,
      true,
      v.type,
      duration,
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
    n.gain.gain.setTargetAtTime(0, time + duration, 0.007)
    n.node.stop(time + duration + 0.04)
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
          ...seq.voices.map((v) => sound.load(v.kind, v.s, v.f)),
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
        scheduleAudio(sound, seq, begin, end, origin, speed)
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
        scheduleAudio(sound, seq, loop[0], end, stopAt, speed)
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
