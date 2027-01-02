// Fewer pixels help only when the graphics are what keeps a picture waiting. A
// slow processor must never cost the viewer sharpness or shadows.
import assert from 'node:assert/strict'
import { Pace } from '../src/pace.ts'
import { neck, scoreCamera } from '../site/camera.js'

// Seeking and changing playback speed keep the same score. Count actual
// reads so a slow full-score scan can't hide behind noisy browser timings.
{
  let reads = 0
  const cues = Array.from({ length: 512 }, (_, i) => {
    const set = { frets: [null, null, null, null, null, 2 + (i % 5)] }
    if (i === 197) set.slides = { 1: 9 }
    if (i === 250) set.markers = [{ fret: 7 }]
    return {
      get set() {
        reads++
        return set
      },
    }
  })
  const expected = neck(cues)
  assert.deepEqual(expected.range, [1, 10])
  assert.deepEqual(scoreCamera(cues).neck, expected)
  const before = reads
  for (let frame = 0; frame < 300; frame++) {
    assert.equal(scoreCamera(cues).cued, false)
    assert.deepEqual(scoreCamera(cues).neck, expected)
  }
  assert.equal(reads, before)
  // A same-length edit can change both the visible frets and the shot.
  const edit = cues.with(10, {
    set: { camera: { zoom: 1 }, frets: [0, null, null, null, null, 14] },
  })
  assert.equal(scoreCamera(edit).cued, true)
  assert.deepEqual(scoreCamera(edit).neck.range, [0, 15])
  assert.deepEqual(scoreCamera(cues).neck, expected)
  console.log('PASS camera range follows edits without rescanning every frame')
}

// A computer that needs `work` ms on the processor and `graphics` ms for all the
// pixels, and shows a picture at the next refresh once both are done.
function play(
  pace,
  seconds,
  { work, graphics, other = 0, refresh = 1000 / 60 },
  clock = { now: 0 },
) {
  const seen = []
  for (const end = clock.now + 1000 * seconds; clock.now < end; ) {
    const need = Math.max(work + other, graphics * pace.scale ** 2)
    pace.picture(clock.now, work)
    seen.push(pace.level)
    clock.now += refresh * Math.max(1, Math.ceil(need / refresh - 1e-6))
  }
  return seen
}
const last = (list) => list.at(-1)
const share = (list, level) =>
  list.filter((x) => x === level).length / list.length

// The processor is slow, the graphics are not: always the full picture.
for (const work of [18, 25, 40, 70])
  assert.ok(
    play(new Pace(), 60, { work, graphics: 6 }).every((x) => x === 0),
    `${work} ms of work lowered the level`,
  )
// Both are fast.
assert.ok(play(new Pace(), 60, { work: 8, graphics: 9 }).every((x) => x === 0))
// The graphics are slow: down as far as it takes, and it stays there.
assert.equal(last(play(new Pace(), 8, { work: 5, graphics: 24 })), 1)
assert.equal(last(play(new Pace(), 8, { work: 5, graphics: 40 })), 2)
// It tries for more now and then, but ever more rarely.
assert.ok(share(play(new Pace(), 300, { work: 5, graphics: 40 }), 2) > 0.85)
// The page itself is slow around the picture. Fewer pixels are tried once, do
// nothing, and are given up.
const page = play(new Pace(), 300, { work: 5, graphics: 6, other: 34 })
assert.equal(last(page), 0)
assert.ok(share(page, 0) > 0.9, 'pixels went for nothing')
// Something else kept the graphics busy for a while. The full picture returns,
// also when the processor is slow by then.
for (const work of [5, 25]) {
  const pace = new Pace(),
    clock = { now: 0 }
  assert.ok(last(play(pace, 8, { work: 5, graphics: 40 }, clock)) > 0)
  assert.equal(
    last(play(pace, 40, { work, graphics: 6 }, clock)),
    0,
    `still coarse with ${work} ms of work`,
  )
}
// A page that was hidden or stood still says nothing about speed.
const idle = new Pace()
for (let i = 0; i < 500; i++) idle.picture(400 * i, 5)
assert.equal(idle.level, 0)
console.log('PASS fewer pixels only when they help')

const { audioClockOK, frameMetrics, pictureTime, playbackFailures } =
  await import('./lesson-metrics.mjs')
for (const target of [30, 60]) {
  const sample = {
    start: 0,
    elapsed: 60000,
    longestPause: 1000 / target,
    audioSeconds: 60,
    contextSeconds: 60,
    meterSpanSeconds: 60,
    maxPictureErrorMs: 1000 / target,
    interruptions: 0,
  }
  const run = (times) => frameMetrics({ ...sample, times }, target)
  const normal = Array.from(
    { length: 60 * target },
    (_, i) => (i * 1000) / target,
  )
  const ok = run(normal)
  const test = (overrides) =>
    playbackFailures({ ...sample, ...ok, ...overrides }, target)
  assert.deepEqual(test({}), [])
  // Even 60 evenly spaced pictures can be 200 ms behind the sound.
  for (const value of [200, -1, null, undefined, '20', NaN, Infinity])
    assert.deepEqual(test({ maxPictureErrorMs: value }), ['picture timing'])
  assert.deepEqual(test({ maxPictureErrorMs: 3000 / target }), [])
  assert.deepEqual(test({ maxPictureErrorMs: 3000 / target + 0.001 }), [
    'picture timing',
  ])
  for (const start of [0, 10000, 59800]) {
    const freeze = run(normal.filter((t) => t <= start || t >= start + 200))
    assert.equal(freeze.p99Ms, ok.p99Ms)
    assert.deepEqual(test(freeze), ['foreground stall'])
  }
  assert.deepEqual(test({ interruptions: 1 }), ['silent output'])
  assert.deepEqual(test({ audioSeconds: 0 }), ['audio clock'])
  // The worklet is read asynchronously. It can count extra audio while the
  // main thread is blocked at the edges of a run, concealing a slow clock.
  assert.deepEqual(test({ contextSeconds: 55 }), ['audio clock'])
  assert.deepEqual(test({ contextSeconds: 65 }), ['audio clock'])
  assert.deepEqual(test({ contextSeconds: undefined }), ['audio clock'])
  assert.deepEqual(test({ contextSeconds: '60' }), ['audio clock'])
  assert.deepEqual(test({ audioSeconds: Infinity }), ['audio clock'])
  assert.deepEqual(test({ meterSpanSeconds: 65 }), ['audio clock'])
  assert.deepEqual(test({ audioSeconds: 65, meterSpanSeconds: 65 }), [])
  assert.deepEqual(test({ meterSpanSeconds: 0 }), ['audio clock'])
  assert.deepEqual(test({ worstMs: 3000 / target + 0.001 }), [
    'foreground stall',
  ])
}
console.log('PASS single 200 ms freeze, missing output and threshold controls')

// Resolve the loop on submission. A slow canvas copy can take a full lap.
{
  const loop = { origin: 10, period: 2.5 }
  assert.equal(pictureTime(loop, 2500, 2490, 12.501), 12.49)
  assert.equal(pictureTime(loop, 2500, 10, 12.499), 12.51)
  const pose = pictureTime(loop, 2500, 500, 13.001)
  assert.equal(pose, 13)
  assert.equal((15.5 - pose) * 1000, 2500)
  // Mid-loop start at an offset. Audio buffer rounding accumulates over
  // many repetitions, even if the nominal score length stays the same.
  const period = 2.50001
  const origin = 7 - 0.75
  const actual = origin + 2800.5 * period
  assert.equal(
    pictureTime({ origin, period }, 2500, 1250, actual + 0.01),
    actual,
  )
  assert.equal(pictureTime(undefined, 2500, 0, 0), null)
  assert.equal(pictureTime(loop, 2500, 500, undefined), null)
  assert.equal(pictureTime(loop, 2500, 2600, 13), null)
  assert.equal(pictureTime({ origin, period: 0 }, 2500, 0, 13), null)
}
console.log('PASS picture timing across loop boundaries and delayed copies')

// A blocked WebGL frame delayed the reset reply in a real benchmark. The
// worklet counted 99.5% of elapsed time but the context advanced only 94.3%.
assert.equal(
  audioClockOK({
    elapsed: 61703.5,
    audioSeconds: 61.41968,
    meterSpanSeconds: 61.41968,
    contextSeconds: 58.18921,
  }),
  false,
)
console.log('PASS delayed meter response cannot conceal clock drift')

// A costly readback on a software GPU used to look just like an idle page.
// Simulate the measured copy separately from pose work and idle time.
{
  const pace = new Pace()
  let t = 0
  for (let i = 0; i < 64; i++) {
    const copy = 1600 * pace.scale ** 2
    t += copy + 20
    pace.picture(t, copy + 15, copy)
  }
  assert.equal(pace.level, 2, 'persistent expensive GPU copies ignored')
  assert.equal(last(play(pace, 50, { work: 5, graphics: 7 }, { now: t })), 0)
  const sporadic = new Pace()
  for (let i = 0; i < 80; i++) {
    const copy = i % 4 === 0 ? 500 : 6
    sporadic.picture(600 * i, copy + 12, copy)
  }
  assert.equal(sporadic.level, 0, 'isolated slow copy lowered quality')
}

// drawImage can wait for the GPU. Its measured duration is already part of
// work. A CPU-limited frame with the same total must keep its full detail.
{
  const period = 1000 / 60
  function synchronous(cpu, wait, seconds = 12, warmup = 0) {
    const pace = new Pace()
    const levels = []
    let t = 0
    for (let i = 0; i < warmup; i++) {
      t += period
      pace.picture(t, 6, 2)
    }
    const end = t + seconds * 1000
    while (t < end) {
      const copy = wait(pace.scale, levels.length)
      const work = cpu + copy
      t += Math.ceil(work / period) * period
      pace.picture(t, work, copy)
      levels.push(pace.level)
    }
    return { pace, levels, now: t }
  }
  // 40, 24 and 14 ms of waiting plus 6 ms of CPU work take three,
  // two and two refresh intervals. Only the first reduction helps.
  assert.equal(synchronous(6, (scale) => 40 * scale ** 2).pace.level, 1)
  for (const delay of [50, 100, 245, 270]) {
    const { pace, now } = synchronous(6, (scale) => delay * scale ** 2)
    assert.equal(pace.level, 2, `ignored repeated ${delay} ms GPU waits`)
    assert.equal(last(play(pace, 60, { work: 6, graphics: 7 }, { now })), 0)
    const cpu = synchronous(delay, () => 6)
    assert.ok(cpu.levels.every((level) => level === 0))
    for (const warmup of [30, 80]) {
      const busy = synchronous(6, (scale) => delay * scale ** 2, 12, warmup)
      assert.equal(busy.pace.level, 2, 'fast startup skewed the comparison')
    }
  }
  const mild = synchronous(5, (scale) => 18 * scale ** 2)
  assert.equal(mild.pace.level, 1, 'reduced detail after recovering 60 Hz')
  const fixed = synchronous(6, () => 65, 100)
  assert.ok(share(fixed.levels, 0) > 0.9, 'kept a futile reduction')
  const burst = synchronous(6, (_, i) => (i % 45 < 2 ? 90 : 3), 40)
  assert.ok(burst.levels.every((level) => level === 0))
  console.log('PASS sustained GPU waits, CPU work, short bursts and recovery')
}

// The mapped shadows still cost a render pass throughout the fade to the
// projected grid. Judging the new level six pictures into the transition
// used to restore the old level before the cheaper path ran even once.
for (const settled of [950, 1350]) {
  const pace = new Pace()
  let now = 0
  const frames = (count, cost, fading = false) => {
    for (let i = 0; i < count; i++) {
      now += cost
      pace.picture(now, cost - 5, cost - 20, fading)
    }
  }
  frames(1, 2000)
  assert.equal(pace.level, 0, 'one shader compilation cost a quality level')
  frames(1, 2000)
  assert.equal(pace.level, 1)
  frames(2, 1350)
  assert.equal(pace.level, 2)
  frames(11, 1300, true)
  assert.equal(pace.level, 2, 'reversed the fade before the new lighting ran')
  frames(6, settled)
  assert.equal(pace.level, settled === 950 ? 2 : 1)
}
console.log('PASS compare settled shadow modes after the full transition')

// Replaying the same card after a background pause can produce an expensive
// first copy. Neither the idle interval nor a single outlier should set the
// baseline for the next quality trial.
{
  const pace = new Pace()
  let t = 0
  for (const [gap, copy] of [
    [5000, 12], [4000, 3980], [45, 30], [45, 30],
    [1200, 950], [6000, 1200], [1400, 1290],
  ]) {
    pace.picture(t += gap, copy + 10, copy)
    assert.equal(pace.level, 0)
  }
  pace.picture(t += 1350, 1320, 1220)
  assert.equal(pace.level, 1)
  console.log('PASS sustained multi-second waits without lowering on one stall or idle time')
}

// A fixed cost should not leave the hands pixelated. Give the renderer
// time to test both lower levels, then return to the original resolution.
{
  const pace = new Pace()
  for (let i = 1; i <= 6; i++) pace.picture(i * 1400, 1380, 1200)
  assert.equal(pace.level, 0)
}
