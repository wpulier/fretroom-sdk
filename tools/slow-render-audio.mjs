// No graphics frames arrive while an imported score plays. The audio clock
// must still play the whole take once, including after a hidden-tab seek.
import assert from 'node:assert/strict'
import { specs } from './hand-fixture.mjs'
const { initial, patchState } = await import('../src/program.ts')
const { score, transport } = await import('../src/score.ts')
let tick
globalThis.requestAnimationFrame = (fn) => {
  tick = fn
  return 1
}
globalThis.cancelAnimationFrame = () => {
  tick = undefined
}
let clock = 0,
  finished = 0
const sources = [],
  hits = []
const seq = score(
  patchState(
    initial(),
    { instrument: 'electric', frets: [0, 0, 0, 0, 0, 0] },
    specs,
  ),
  [0, 370, 1000, 20000, 31000]
    .map((at, i) => ({ at, actions: [{ type: 'pluck', string: i + 1 }] }))
    .concat({ at: 36000 }),
  specs,
)
const sound = {
  unlock() {},
  sample(kind, string, fret, velocity, take) {
    return { file: [kind, string, fret, velocity, take].join(':') }
  },
  get now() {
    return clock
  },
  failure() {
    assert.fail('audio failed')
  },
  ctx: {
    state: 'running',
    resume: async () => {},
    createBufferSource() {
      const entry = {
        connect() {},
        stop() {
          this.stopped = true
        },
        disconnect() {},
        start(t, offset) {
          this.t = t
          this.offset = offset
        },
      }
      sources.push(entry)
      return entry
    },
  },
  load: () => assert.fail('unexpected unbuffered sample'),
}
const player = transport(seq, {
  sound,
  progressive: true,
  slowFrames: () => true,
  guard() {},
  claim(cancel) {
    cancel()
  },
  render(state, current, live, struck) {
    hits.push(...struck.map((n) => n.s))
  },
})
player.loopBuffer = async (from, to, rate) => ({
  duration: (to - from) / rate / 1000,
})
player.onEnd(() => finished++)
await player.play(0)
assert.equal(sources.length, 1)
const first = sources[0]
assert.equal(first.loop, false)
// The audio thread can advance a whole device callback between sampling
// currentTime and starting the first source. No attack belongs to that wait.
clock += 512 / 44100
assert.ok(first.t > clock && first.t <= 0.05)
tick()
assert.equal(player.snapshot().time, 0)
assert.deepEqual(hits, [])
clock = first.t
tick()
assert.deepEqual(hits, [1])
clock = first.t + 22
assert.equal(player.snapshot().time, 22000)
assert.equal(finished, 0)
const delayed = tick
clock = first.t + 36
first.onended()
delayed()
assert.equal(finished, 1)
assert.equal(player.snapshot().time, 36000)
assert.equal(player.snapshot().playing, false)
assert.deepEqual(hits, [1, 2, 3, 4, 5])
await player.play(18000)
assert.equal(sources[1].t, clock)
assert.equal(sources[1].offset, 18)
const stale = sources[1].onended
clock += 1
player.pause()
assert.equal(player.snapshot().time, 19000)
assert.ok(sources[1].stopped)
stale()
assert.equal(finished, 1)
player.loop([2000, 6000])
await player.play(2500)
assert.ok(sources[2].loop)
assert.equal(sources[2].t, clock)
clock += 10
assert.equal(player.snapshot().time, 4500)
player.pause()
assert.equal(finished, 1)
console.log(
  'PASS one-shot audio, missed frames, natural finish, stale completion, pause and loop',
)

// A longer passage with more attacks than the short-take budget must
// also stay on the audio clock on a sufficiently large, GPU-bound host.
const whole = {
  ...seq,
  duration: 152000,
  voices: Array.from({ length: 640 }, (_, i) => ({
    ...seq.voices[i % seq.voices.length],
    at: i * 235,
    end: i * 235 + 180,
    f: Math.floor(i / 5) % 10,
  })),
}
const long = transport(whole, {
  sound,
  progressive: true,
  slowFrames: () => true,
  largeBuffer: true,
  guard() {},
  claim(cancel) {
    cancel()
  },
  render() {},
})
long.loopBuffer = player.loopBuffer
await long.play(0)
assert.equal(sources.length, 4)
assert.ok(sources[3].t > clock)
clock = sources[3].t + 110
assert.equal(long.snapshot().time, 110000)
clock += 42
sources[3].onended()
assert.equal(long.snapshot().time, 152000)
assert.equal(long.snapshot().playing, false)

// Cancel inside the lead. Neither an old render callback nor an ended
// event from the stopped source may report a strike or finish the score.
const priorHits = hits.length
player.loop(false)
await player.play(0)
const canceled = sources.at(-1)
const pending = tick
const ended = canceled.onended
clock += 0.01
player.pause()
assert.ok(canceled.stopped)
clock += 0.1
pending()
ended()
assert.equal(hits.length, priorHits)
assert.equal(finished, 1)
assert.equal(player.snapshot().time, 0)

// Unknown memory, slow practice, normal graphics and large scores must stay
// on the streaming path. Allocation failure must recover before any attack.
for (const options of [
  { largeBuffer: false },
  { speed: 0.5 },
  { slow: false },
  { length: 220000 },
  { refuse: true },
]) {
  let attempted = 0,
    streamed = 0
  const normal = transport(
    { ...whole, duration: options.length ?? whole.duration },
    {
      sound: {
        ...sound,
        bank: new Map([['sample', true]]),
        sample: () => ({ file: 'sample' }),
        load: async () => {
          streamed++
        },
        note() {},
        stop() {},
      },
      progressive: true,
      slowFrames: () => options.slow ?? true,
      largeBuffer: options.largeBuffer ?? true,
      guard() {},
      claim(cancel) {
        cancel()
      },
      render() {},
    },
  )
  normal.loopBuffer = async () => {
    attempted++
    throw Error('no buffer')
  }
  normal.speed(options.speed ?? 1)
  await normal.play(0)
  assert.equal(attempted, Number(!!options.refuse))
  assert.ok(streamed > 0 && normal.snapshot().playing)
  normal.pause()
}
console.log(
  'PASS long one-shot budget, small memory, practice speed and streaming recovery',
)

// The GPU can stall for longer than the streaming lookahead. Three
// returns to each of 32 positions fit a short take, but the same samples
// together with a long stereo render would exceed the combined budget.
for (const [duration, count, expected] of [
  [36000, 96, true],
  [36000, 97, false],
  [152000, 96, false],
]) {
  const voices = Array.from({ length: count }, (_, i) => ({
    ...seq.voices[0],
    s: 1 + Math.floor(i / 33),
    f: Math.floor(i / 3) % 11,
    velocity: [0.5, 0.8, 1][i % 3],
    at: i * 300,
    end: i * 300 + 250,
  }))
  let mixed = false
  const bank = new Map()
  const test = transport({ ...seq, duration, voices }, {
    sound: {
      ...sound, bank,
      async load(k, s, f, decoder, v, take) {
        bank.set(sound.sample(k, s, f, v, take).file, true)
      },
      note() {}, stop() {},
    },
    progressive: true,
    largeBuffer: true,
    slowFrames: () => true,
    guard() {}, render() {}, claim: (cancel) => cancel(),
  })
  test.loopBuffer = async () => {
    mixed = true
    return { duration: duration / 1000 }
  }
  await test.play(0)
  assert.equal(mixed, expected)
  test.pause()
}
console.log('PASS dense short takes and decoded velocity layer limits')

// The screen is still at zero while Web Audio has already played 320 ms.
// A hand change uses the latter and never runs ahead of an unscheduled note.
{
  let now = 0, resumes = 0
  const starts = [], draws = []
  const step = () => transport(seq, {
    progressive: true,
    sound: {
      ...sound,
      ctx: { ...sound.ctx, resume: async () => { resumes++ } },
      get now() { return now },
      bank: new Map([['sample', true]]),
      sample: () => ({ file: 'sample' }),
      load: async () => {},
      note(kind, string, fret, view, when, offset) {
        if (!offset) starts.push([string, Math.round(when * 1000)])
      },
    },
    guard() {},
    claim(cancel) { cancel() },
    render(state, clock) { draws.push(clock.playing) },
  })
  const a = step(), b = step()
  await a.play(0)
  const origin = starts[0][1]
  now = (origin + 320) / 1000
  assert.equal(a.snapshot().time, 0)
  assert.equal(Math.round(a.handoffTime()), 320)
  // Outside the initial one-second scheduling window the next attack
  // is still due, even if the browser did not ask for another frame.
  now = (origin + 1500) / 1000
  assert.equal(a.handoffTime(), 1000)
  b.loop([100, 1000])
  starts.length = draws.length = 0
  const before = resumes
  await b.resumeTake(a.handoffTime(), 0.8)
  assert.equal(resumes, before, 'An active audio context needs no wake-up')
  assert.equal(b.snapshot().loop, false)
  assert.equal(b.snapshot().speed, 0.8)
  assert.deepEqual(draws, [true])
  assert.deepEqual(starts, [[3, origin + 1500]])
  b.pause()
  a.pause()
}
console.log('PASS streaming changes follow played audio and preserve pending attacks')

// A newly loaded instrument may still be assembling when the offline
// mix is ready. A canceled play must never start when its picture arrives.
for (const abort of [false, true]) {
  let release
  const visible = new Promise((resolve) => {
    release = resolve
  })
  const incoming = transport(whole, {
    sound,
    progressive: true,
    largeBuffer: true,
    slowFrames: () => true,
    ready: () => visible,
    guard() {},
    claim(cancel) {
      cancel()
    },
    render() {},
  })
  incoming.loopBuffer = player.loopBuffer
  const count = sources.length
  const starting = incoming.play(0)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(
    sources.length,
    count,
    'sounded before the instrument was visible',
  )
  if (abort) incoming.pause()
  release()
  await starting
  assert.equal(sources.length, count + Number(!abort))
  incoming.pause()
}
console.log('PASS late instrument and cancellation during mix preparation')

// Off-beat patterns begin with an approach. The first approach is silent.
// Subsequent ones share the ring of the final attack without adding a beat.
for (const kind of ['electric', 'acoustic']) {
  const setup = patchState(
    initial(),
    { instrument: kind, frets: [0, 0, 0, 0, 0, 0] },
    specs,
  )
  const strum = { type: 'strum', strings: [6, 5, 4] }
  const strokes = (a, last = { at: 1850 }) =>
    score(
      setup,
      [{ at: 137, actions: [strum] }, { at: 1460, actions: [a] }, last],
      specs,
    )
  assert.equal(strokes({ ...strum, duration: 100 }).tail, 0)
  assert.equal(strokes({ ...strum, articulations: { 5: 'dead' } }).tail, 0)
  assert.equal(strokes({ type: 'mute' }).tail, 0)
  assert.equal(strokes(strum, { at: 1850, set: { capo: 1 } }).tail, 0)
  const pattern = strokes(strum)
  assert.equal(pattern.tail, 137)
  const take = transport(pattern, {
    sound,
    guard() {},
    claim: (cancel) => cancel(),
    render() {},
  })
  take.loop(true)
  take.speed(0.73)
  const sampleRate = 48000
  const frames = Math.ceil((1850 * 48) / 0.73)
  const extra = Math.floor((137 * 48) / 0.73)
  take.loopBuffer = async (from, to, speed, repeat) => {
    assert.deepEqual([from, to, speed, repeat], [0, 1850, 0.73, true])
    const length = frames + extra
    return { length, sampleRate, duration: length / sampleRate }
  }
  await take.play(925)
  const source = sources.at(-1)
  assert.equal(source.loopStart, extra / sampleRate)
  assert.equal(source.offset, frames / sampleRate / 2)
  clock += (5000 * frames) / sampleRate
  assert.ok(Math.abs(take.snapshot().time - 925) < 1e-5)
  take.pause()
  assert.ok(source.stopped)
}
console.log(
  'PASS a ringing pickup, 5,000 fractional-speed laps and written stops',
)
