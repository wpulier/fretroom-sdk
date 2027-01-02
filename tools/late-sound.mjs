// A sound that arrives late holds the clock. The string is struck when it sounds:
// once, and not while the player still waits, however much the page stutters.
import assert from 'node:assert/strict'
import { specs } from './hand-fixture.mjs'
const { initial, patchState } = await import('../src/program.ts')
const { score, transport } = await import('../src/score.ts')

let now = 0,
  next
globalThis.requestAnimationFrame = (f) => {
  next = f
  return 1
}
globalThis.cancelAnimationFrame = () => (next = undefined)
const settle = () => new Promise((r) => setTimeout(r, 0))

/** Plays three notes. The recording of the last one takes until `arrive`. The
 * page draws only at `frames`, in milliseconds. */
async function play(
  frames,
  late,
  arrive,
  audio = [],
  rest = 0,
  duration = 0,
  slow = false,
) {
  now = 0
  next = undefined
  const pluck = (at, string) => ({ at, actions: [{ type: 'pluck', string }] })
  const seq = score(
    patchState(
      initial(),
      { instrument: 'acoustic', frets: [0, 0, 0, 0, 0, 0] },
      specs,
    ),
    [
      pluck(0, 1),
      pluck(rest + 950, 2),
      pluck(rest + 1100, 6),
      { at: duration || rest + 1700 },
    ],
    specs,
  )
  const bank = new Map()
  let open
  const gate = new Promise((r) => (open = r))
  const hits = [],
    waited = []
  const song = transport(seq, {
    progressive: true,
    slowFrames: () => slow,
    sound: {
      bank,
      get now() {
        return now / 1000
      },
      ctx: { resume: async () => {} },
      live: [],
      unlock() {},
      stop() {},
      failure: () => assert.fail('the sound failed'),
      sample: (kind, s) => ({ file: 'string ' + s }),
      async load(kind, s) {
        if (s === late) await gate
        bank.set('string ' + s, true)
      },
      note(kind, s, fret, view, when, offset) {
        if (offset === 0) audio.push({ s, when, called: now / 1000 })
      },
    },
    claim: (cancel) => cancel(),
    guard() {},
    render(state, clock, playing, struck) {
      for (const v of struck) {
        hits.push(v.s)
        if (clock.buffering) waited.push(v.s)
      }
    },
  })
  await song.play(0)
  for (const at of frames) {
    if (at >= arrive) open()
    now = at
    await settle()
    const draw = next
    next = undefined
    draw?.()
    await settle()
  }
  return { hits, waited }
}
const every = (from, to, step) =>
  Array.from(
    { length: Math.ceil((to - from) / step) },
    (_, i) => from + i * step,
  )
const smooth = every(0, 5000, 16)
assert.deepEqual((await play(smooth, undefined, 0)).hits, [1, 2, 6])
assert.deepEqual(await play(smooth, 6, 2000), { hits: [1, 2, 6], waited: [] })
// The page stands still from just before the late note to well past it.
for (const [from, to] of [
  [1000, 1400],
  [900, 1300],
  [1030, 1145],
]) {
  const stutter = [...every(0, from, 16), ...every(to, 5000, 16)]
  const { hits, waited } = await play(stutter, 6, 2000)
  assert.deepEqual(hits, [1, 2, 6], `still from ${from} to ${to} ms`)
  assert.ok(!waited.includes(6), 'struck before it could sound')
}
// A slow frame crosses both a ready attack outside the scheduled horizon
// and a later sample still decoding. A visible hit must also reach Web Audio.
for (const late of [6, undefined]) {
  const audio = []
  const stalled = [...every(0, 400, 16), ...every(2500, 5000, 16)]
  const { hits, waited } = await play(stalled, late, 3000, audio, 1000)
  assert.deepEqual(hits, [1, 2, 6])
  assert.deepEqual(waited, [])
  assert.deepEqual(
    audio.map((n) => n.s),
    hits,
  )
  assert.ok(
    audio.every((n) => n.when >= n.called),
    'scheduled a pluck in the past',
  )
  assert.ok(
    audio[2].when - audio[1].when >= 0.1499,
    'collapsed two plucks together',
  )
}
console.log(
  'PASS a late sound holds its string and preserves intervening attacks',
)
// After several seconds at normal cadence the main thread can miss a frame
// while editing. Decoded notes must retain their absolute position in time.
{
  const audio = []
  const blocked = [...every(0, 4000, 16), ...every(4560, 6200, 16)]
  const { hits } = await play(blocked, undefined, 0, audio, 3400)
  assert.deepEqual(hits, [1, 2, 6])
  assert.deepEqual(
    audio.map((n) => Math.round(1000 * (n.when - audio[0].when))),
    [0, 4350, 4500],
    'a blocked frame shifted the remaining score',
  )
}

// Long imports still need protection after the renderer has warmed up.
// In a software renderer several seconds can pass between foreground draws.
for (const slow of [false, true]) {
  const audio = []
  const frames = slow
    ? [3500, 7000, 10500]
    : [...every(0, 4000, 16), ...every(4560, 6200, 16)]
  const { hits } = await play(frames, undefined, 0, audio, 3400, 90000, slow)
  assert.deepEqual(hits, [1, 2, 6])
  assert.deepEqual(
    audio.map((n) => Math.round(1000 * (n.when - audio[0].when))),
    [0, 4350, 4500],
    'a slow draw stretched a long score',
  )
}
