// Offline checks of the deformed right hand, including the time between
// attacks. Reproduce a bad frame with the logged seed, model and cue time.
import assert from 'node:assert/strict'
import * as T from 'three'
import { phrase, Hands, models, shard } from './hand-fixture.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { planPicking } from '../src/touch.ts'
import { studies } from '../examples/performance-lab/takes.js'
import {
  pickGap,
  pickIssue,
  distance,
} from '../examples/performance-lab/measure.js'
const { perform } = await import('../src/hands.ts')
const seed = Number(process.env.PICKING_SEED || 2371)
assert.ok(Number.isInteger(seed) && seed > 0 && seed < 2147483647)
const subsets = (values) =>
  Array.from({ length: 2 ** values.length - 1 }, (_, n) =>
    values.filter((_, i) => ((n + 1) >> i) & 1),
  )
const strings = subsets([1, 2, 3, 4, 5, 6]).map((group) => group.reverse())
const set = { frets: [0, 0, 0, 0, 0, 0] }
const hand = new Hands(),
  inspect = inspectHand(hand)
const faults = []
const [pinch, rest, brush] = planPicking(
  [[2, 1, 6], [], [2, 1, 6, 4]],
  'hybrid',
)
assert.deepEqual(
  pinch.map((a) => [a.player, a.string]),
  [
    ['pick', 6],
    ['middle', 2],
    ['ring', 1],
  ],
)
assert.deepEqual(rest, [])
assert.equal(brush[0].type, 'strum')
assert.ok([...pinch, ...brush].every((a) => a.hybrid))

function patterns(style) {
  // Every order-preserving assignment, including less common finger pairs
  // that the planner would not normally choose for these strings.
  const hybrid = style === 'hybrid'
  const digits = subsets(
    hybrid ? ['pick', 'middle', 'ring'] : ['thumb', 'index', 'middle', 'ring'],
  )
  const manual = strings.flatMap((group) =>
    digits
      .filter((d) => d.length === group.length)
      .map((d) =>
        d.map((player, i) => ({
          player,
          type: 'pluck',
          string: group[i],
          hybrid,
        })),
      ),
  )
  let random = seed
  const rand = () => (random = (random * 16807) % 2147483647) / 2147483647
  const rapid = planPicking(
    Array.from(
      { length: 90 },
      () => strings[Math.floor(rand() * strings.length)],
    ),
    style,
  )
  const timed = (notes, fast = false) => {
    let at = 300
    const cues = notes.map((actions, i) => {
      const cue = { at, actions, ...(i ? {} : { set }) }
      at += fast ? 108 + Math.round(rand() * 120) : 720
      return cue
    })
    return [...cues, { at: at + 200 }]
  }
  return [
    ['assigned', timed(manual), 0],
    ['planned', timed(planPicking(strings, style)), 0],
    ['crossings', timed(rapid, true), 23],
    ['study', studies()[hybrid ? 6 : 7].cues, 17],
  ]
}

for (const spec of models) {
  const parts = await guitarParts(spec.id)
  // Neither the order of simultaneous notes nor a backward seek can
  // select a different grip. Exercise inference without a style flag.
  const unmarked = pinch.map(({ hybrid, ...action }) => action)
  const play = (actions) =>
    phrase(spec, [
      { at: 0, set, actions },
      { at: 640, actions: [{ type: 'pluck', player: 'ring', string: 1 }] },
      { at: 2400, actions },
      { at: 2900 },
    ])
  assert.throws(
    () => play([{ type: 'pluck', player: 'thumb', string: 6, hybrid: true }]),
    RangeError,
  )
  assert.throws(
    () => play([{ type: 'pluck', player: 'pick', string: 6, hybrid: 1 }]),
    RangeError,
  )
  const pose = (seq, t) => {
    const { o, rows } = seq(t)
    return perform(o, rows, 'pick').report
  }
  const held = phrase(spec, [
    {
      at: 0,
      set: { ...set, rig: { plectrum: { hybrid: true } } },
      actions: [{ type: 'pluck', string: 2, player: 'middle' }],
    },
    { at: 1700 },
  ])
  assert.ok(pose(held, 0).plectrum && pose(held, 1500).plectrum)
  const forward = play(unmarked),
    reverse = play([...unmarked].reverse())
  for (const t of [0, 18, 235, 640, 1050, 1770, 2390, 2400, 0]) {
    const a = pose(forward, t),
      b = pose(reverse, t)
    assert.ok(a.plectrum)
    assert.deepEqual(a.plectrum, b.plectrum)
    for (const digit of Object.keys(a.pick.fingers))
      for (let j = 0; j < 4; j++)
        assert.ok(
          distance(a.pick.fingers[digit][j], b.pick.fingers[digit][j]) < 1e-6,
        )
  }
  // A last-writer-wins hand used to jump 48 mm in a single millisecond
  // between these grips. Check every joint and the full elbow trajectory.
  const mixed = studies()[8]
  const switchGrip = phrase(spec, mixed.cues)
  let last,
    peak = 0
  for (let t = 0; t <= mixed.duration; t++) {
    const { o, rows } = switchGrip(t)
    const frame = perform(o, rows, 'pick').report
    const points = [
      frame.pick.elbow,
      frame.pick.wrist,
      ...Object.values(frame.pick.fingers).flat(),
    ]
    if (last)
      points.forEach((p, i) => {
        peak = Math.max(peak, distance(p, last[i]))
      })
    last = points
    if (t % 12) continue
    hand.update({ ...o, hands: 'pick' }, rows)
    const touches = inspect(parts, rows).map((x) => x.pair)
    for (const hit of touches)
      assert.ok(
        o.strokes.some(
          (h) =>
            Math.abs(h.age) < 46 && hit === h.player + '/string.' + h.string,
        ),
        spec.id + ' at ' + t + ' ' + hit,
      )
    for (const h of o.strokes.filter((h) => h.age === 0)) {
      if (h.player === 'pick') {
        assert.ok(frame.plectrum)
        assert.equal(pickIssue(pickGap(T, hand.pick, rows[6 - h.string])), null)
      } else assert.ok(touches.includes(h.player + '/string.' + h.string))
    }
  }
  console.log(spec.id, 'grip changes', { peak, frames: mixed.duration + 1 })
  assert.ok(peak < 1.5)
  for (const style of ['hybrid', 'fingerstyle'].filter(
    (s) => !process.env.STYLE || s === process.env.STYLE,
  )) {
    for (const [name, cues, step] of shard(patterns(style))) {
      const sample = phrase(spec, cues)
      const times = new Set()
      let attacks = 0
      for (let i = 0; i < cues.length - 1; i++) {
        const { at } = cues[i]
        // Query the score for individual releases, including gravity
        // acceleration inside brushes and strings skipped by a rake.
        const interval = cues[i + 1].at - at
        for (const h of sample(at).o.strokes)
          if (h.age <= 0 && -h.age < interval) times.add(at - h.age)
        if (step) for (let dt = 0; dt < interval; dt += step) times.add(at + dt)
      }
      const lengths = new Map()
      let prev
      for (const time of [...times].sort((a, b) => a - b)) {
        const { o, rows } = sample(time)
        const report = hand.update({ ...o, hands: 'pick' }, rows)
        const actual = inspect(parts, rows).map((x) => x.pair)
        const hit = (h) => h.player + '/string.' + h.string
        const fail = (reason) =>
          faults.push({ model: spec.id, style, name, seed, time, reason })
        if (!!report.plectrum !== (style === 'hybrid')) fail('grip changed')
        for (const pair of actual)
          if (!o.strokes.some((h) => Math.abs(h.age) <= 46 && hit(h) === pair))
            fail('unexpected ' + pair)
        for (const h of o.strokes) {
          if (Math.abs(h.age) > 1e-6) continue
          attacks++
          if (h.player === 'pick') {
            const error = pickIssue(pickGap(T, hand.pick, rows[6 - h.string]))
            if (error) fail(error + ' string ' + h.string)
          } else if (!actual.includes(hit(h))) fail('missed ' + hit(h))
        }
        for (const [digit, joints] of Object.entries(report.pick.fingers)) {
          for (let i = 1; i < 4; i++) {
            const length = distance(joints[i], joints[i - 1])
            const id = digit + i
            if (!lengths.has(id)) lengths.set(id, length)
            if (
              !Number.isFinite(length) ||
              Math.abs(lengths.get(id) - length) > 0.1
            )
              fail(id + ' stretched')
            if (
              prev &&
              name === 'study' &&
              distance(joints[i], prev.fingers[digit][i]) >
                1.7 * (time - prev.time) + 0.01
            )
              fail(id + ' jumps between frames')
          }
        }
        prev = { time, fingers: report.pick.fingers }
      }
      console.log(spec.id, style, name, {
        seed,
        frames: times.size,
        attacks,
        faults: faults.length,
      })
    }
  }
}
hand.dispose()
assert.equal(faults.length, 0, JSON.stringify(faults.slice(0, 18)))
