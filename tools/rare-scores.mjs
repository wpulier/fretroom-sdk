// Scores that are allowed but rare: very quick changes, strings that sound at the same
// moment, controls at the end of their range, a body that moves while a grip is held, and
// a clock that runs for days. None of them may break a hand or hold up a picture.
import assert from 'node:assert/strict'
import { models, specs, Hands } from './hand-fixture.mjs'
const { initial, patchState, sounding } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
const { stringsAt } = await import('../src/performance.ts')
const { perform } = await import('../src/hands.ts')
const { cage } = await import('../src/hands/flesh.ts')
const { settle } = await import('../src/hands/fretting-hand.ts')

const E = [0, 2, 2, 1, 0, 0]
function play(spec, cues) {
  const seq = score(
    patchState(initial(), { instrument: spec.id, hands: 'both' }, specs),
    cues,
    specs,
  )
  return (time) => {
    const state = seq.sample(time)
    const motions = sounding(state, spec.scale).map((n) => ({
      s: n.s,
      fret: n.actual,
      bend: state.bends[n.s] ?? 0,
      hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
    }))
    const o = { spec, ...state, motions, ...seq.gestures(time) }
    return { o, rows: stringsAt(o) }
  }
}
const whole = (list) => list.every(Number.isFinite)
const sound = (pose) =>
  [pose.fret, pose.right].every((p) => p.bones.every((b) => whole(b.elements)))
// Every picture has whole hands, and the skin is whole after the last.
function intact(name, spec, cues, [from, to, step]) {
  const at = play(spec, cues)
  const hands = new Hands()
  for (let t = from; t <= to; t += step) {
    const { o, rows } = at(t)
    assert(sound(perform(o, rows, 'both')), `${name}: a hand breaks at ${t} ms`)
    hands.update({ ...o, hands: 'both' }, rows)
  }
  for (const hand of [hands.left, hands.right])
    assert(
      whole(hand.geometry.attributes.position.array),
      `${name}: the skin stays broken`,
    )
}
const degrees = (chain, j) => {
  const way = (k) => chain[k + 1].map((v, c) => v - chain[k][c])
  const [a, b] = [way(j - 1), way(j)]
  const dot = a.reduce((sum, v, c) => sum + v * b[c], 0)
  return (
    (180 / Math.PI) *
    Math.acos(Math.min(1, dot / Math.hypot(...a) / Math.hypot(...b)))
  )
}

const tests = {
  'a pull-off right after a change of grip'(spec) {
    const pairs = [
      [[0, 0, 10, 10, 10, null], [12, 0, 10, 0, 12, null], 3],
      [[null, null, null, 8, 5, null], [null, null, null, 5, 5, null], 3],
    ]
    for (const gap of [15, 25, 33])
      for (const [first, then, string] of pairs)
        intact(
          `${gap} ms`,
          spec,
          [
            { at: 0, set: { frets: first } },
            {
              at: gap,
              set: { frets: then },
              actions: [{ type: 'pull', string }],
            },
            { at: 900 },
          ],
          [0, 600, 5],
        )
  },
  'a brush over all strings at once'(spec) {
    for (const player of ['thumb', 'index'])
      for (const spread of [0, 0.5, 1, 5]) {
        const cues = [
          { at: 0, set: { frets: E } },
          {
            at: 500,
            actions: [{ type: 'strum', direction: 'down', spread, player }],
          },
          { at: 1000 },
        ]
        intact(`${player}, ${spread} ms`, spec, cues, [0, 700, 10])
        const at = play(spec, cues)
        for (let t = 300; t <= 540; t += 4) {
          const { o, rows } = at(t)
          const [x] = perform(o, rows, 'both').right.report.fingers[player][3]
          assert(
            Math.abs(x) < 60,
            `${player}, ${spread} ms: ${x.toFixed()} mm off at ${t} ms`,
          )
        }
      }
  },
  'a pick that does not travel'(spec) {
    for (const hybrid of [false, true])
      intact(
        hybrid ? 'hybrid' : 'pick',
        spec,
        [
          {
            at: 0,
            set: { frets: E, rig: { plectrum: { travel: 0, hybrid } } },
            actions: [{ type: 'pluck', string: 3 }],
          },
          { at: 500, actions: [{ type: 'pluck', string: 4 }] },
          { at: 1000 },
        ],
        [0, 1000, 20],
      )
  },
  'skin after a pose that was no pose'() {
    const phi = new Float64Array(400)
    const whole = cage(phi).slice()
    cage(phi.map((_, i) => (i % 7 ? 0 : NaN)))
    assert.deepEqual(cage(phi), whole)
  },
  'a body, an arm and gravity that change while a grip is held'(spec) {
    const ways = {
      origin: [
        { rig: { body: { origin: [-120, 260, 420] } } },
        { rig: { body: { origin: [-100, 270, 440] } } },
      ],
      support: [
        { rig: { body: { support: 0 } } },
        { rig: { body: { support: 1 } } },
      ],
      arm: [
        { rig: { fret: { arm: [-150, -200, 100] } } },
        { rig: { fret: { arm: [-160, -210, 110] } } },
      ],
      gravity: [{ physics: { gravity: 0.5 } }, { physics: { gravity: 1.5 } }],
    }
    for (const [name, [first, then]] of Object.entries(ways)) {
      const at = play(spec, [
        { at: 0, set: { frets: E, ...first } },
        { at: 800, set: then },
        { at: 1600 },
      ])
      const ready = ({ o }) => o.palm.every((hold) => settle(o, hold))
      for (let n = 0; !ready(at(0)); n++)
        assert(n < 400, `${name}: never ready`)
      for (let t = 100; t <= 1500; t += 100)
        assert(
          ready(at(t)),
          `${name}: the same grip is worked out again at ${t} ms`,
        )
    }
  },
  'a curl that is written down'(spec) {
    for (const curl of [
      [11, 35, 16],
      [20, 45, 20],
      [40, 60, 30],
      [80, 80, 40],
    ])
      for (const finger of ['middle', 'ring', 'pinky']) {
        const { o, rows } = play(spec, [
          {
            at: 0,
            set: {
              frets: E,
              rig: { pick: { fingers: { [finger]: { curl } } } },
            },
            actions: [{ type: 'pluck', string: 3 }],
          },
          { at: 3000 },
        ])(2000)
        const chain = perform(o, rows, 'both').right.report.fingers[finger]
        for (const j of [1, 2])
          assert(
            Math.abs(degrees(chain, j) - curl[j]) < 1,
            `${finger} ${curl}: joint ${j} at ${degrees(chain, j).toFixed()}°`,
          )
      }
    for (const curl of [
      [11, 35, 16],
      [40, 60, 30],
    ]) {
      const { o, rows } = play(spec, [
        {
          at: 0,
          set: { frets: E, rig: { fret: { fingers: { thumb: { curl } } } } },
        },
        { at: 3000 },
      ])(2000)
      const chain = perform(o, rows, 'both').fret.report.fingers.thumb
      for (const j of [1, 2])
        assert(
          Math.abs(degrees(chain, j) - curl[j]) < 4,
          `thumb ${curl}: joint ${j} at ${degrees(chain, j).toFixed()}°`,
        )
    }
  },
  'a clock that runs for a month'(spec) {
    const at = play(spec, [
      { at: 0, set: { frets: E }, actions: [{ type: 'pluck', string: 3 }] },
      { at: 1000 },
    ])
    const month = 30 * 864e5
    at(month)
    const began = performance.now()
    for (let n = 1; n <= 5; n++) at(month + 16 * n)
    const each = (performance.now() - began) / 5
    assert(each < 60, `a picture takes ${each.toFixed()} ms`)
    const { o, rows } = at(month)
    assert(sound(perform(o, rows, 'both')))
  },
}
let failed = 0
for (const spec of models)
  for (const [name, test] of Object.entries(tests)) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue
    try {
      test(spec)
      console.log(`PASS ${spec.id}: ${name}`)
    } catch (e) {
      failed++
      console.log(`FAIL ${spec.id}: ${name}: ${e.message.split('\n')[0]}`)
    }
  }
if (failed) process.exit(1)
