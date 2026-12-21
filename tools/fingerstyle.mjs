// Check the skinned surface in instrument millimetres, including the release
// of a simultaneous pinch. A target joint alone can be several mm off the pad.
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Hands, specs, phrase } from './hand-fixture.mjs'
import { guitarParts, inspectHand } from './pick-intersections.mjs'
import { planPicking, excitation } from '../src/touch.ts'
const { perform } = await import('../src/hands.ts')
const { score } = await import('../src/score.ts')
const { initial, patchState } = await import('../src/program.ts')
const strings = [6, 5, 4, 3, 2, 1]
const all = Array.from({ length: 63 }, (_, mask) =>
  strings.filter((s) => ((mask + 1) >> (s - 1)) & 1),
)
const [pinch, ...repeats] = planPicking([[2, 6, 1, 3], [3], [3], [3], [], [3]])
assert.deepEqual(
  pinch.map((a) => a.player),
  ['thumb', 'index', 'middle', 'ring'],
)
assert.deepEqual(
  repeats.map((a) => a[0]?.player),
  ['index', 'middle', 'index', undefined, 'index'],
)
assert.deepEqual(
  planPicking(
    [[6], [5], [4], { strings: [5, 1, 2], direction: 'up' }],
    'pick',
  ).map((a) => a[0].direction),
  ['down', 'up', 'down', 'up'],
)
for (const bad of [
  [0],
  [7],
  [1, 1],
  [2.5],
  { strings: [2], velocity: 2 },
  { strings: [3], spread: 0 },
])
  assert.throws(() => planPicking([bad]), RangeError)
const set = { frets: strings.map(() => 0) }
const patterns = planPicking([
  ...all,
  { strings, direction: 'up' },
  { strings, direction: 'down' },
  [1],
  [1],
  [2],
  [2],
  [3],
  [3],
])
const cues = patterns.map((actions, i) => ({
  at: i * 700,
  actions,
  ...(!i ? { set } : {}),
}))
cues.push({ at: cues.length * 700 })
const h = new Hands(),
  inspect = inspectHand(h)
const vec = (p) => new Vector3(...p)
for (const spec of Object.values(specs)) {
  const parts = await guitarParts(spec.id)
  const sample = phrase(spec, cues)
  let total = 0
  for (const { at, actions = [] } of cues) {
    const strum = actions[0]?.type === 'strum' ? actions[0] : null
    const frames = strum
      ? strum.strings.map((s, i) => [
          at + i * strum.spread,
          [strum.player + '/string.' + s],
        ])
      : [[at, actions.map((a) => a.player + '/string.' + a.string)]]
    for (const [time, expected] of frames) {
      const { o, rows } = sample(time)
      h.update({ ...o, hands: 'pick' }, rows)
      assert.deepEqual(
        inspect(parts, rows)
          .map((x) => x.pair)
          .sort(),
        expected.sort(),
        spec.id + ' at ' + time,
      )
      total += expected.length
    }
  }
  // A brush skipping the fifth string must lift off it, on both sides
  // of the midpoint. Sweep timing includes the authored gravity curve.
  const brush = phrase(spec, [
    {
      at: 0,
      set: { ...set, physics: { gravity: 1, sweep: 0.85 } },
      actions: planPicking([{ strings: [6, 4, 3, 2, 1], spread: 28 }])[0],
    },
    { at: 600 },
  ])
  for (let t = 0; t <= 45; t++) {
    const { o, rows } = brush(t)
    h.update({ ...o, hands: 'pick' }, rows)
    assert.ok(
      !inspect([], rows).some((x) => x.pair.endsWith('/string.5')),
      spec.id + ' at ' + t,
    )
  }
  // A rapid repeated melody note can bring the next finger into the
  // releasing pad even though the two individual contacts are correct.
  const repeat = phrase(spec, [
    { at: 0, set, actions: pinch },
    ...planPicking([[1], [1], [1], [2], [1]]).map((actions, i) => ({
      at: [270, 330, 470, 610, 710][i],
      actions,
    })),
    { at: 950 },
  ])
  for (let t = 230; t <= 410; t += 3) {
    const { o, rows } = repeat(t)
    h.update({ ...o, hands: 'pick' }, rows)
    assert.ok(
      !inspect().some((x) => x.pair === 'ring/middle'),
      spec.id + ' repeat at ' + t,
    )
  }
  const arpeggio = planPicking([
    [5],
    [3],
    [2],
    [1],
    [2],
    [3],
    [6],
    [3],
    [2],
    [1],
  ])
  const play = phrase(spec, [
    ...arpeggio.map((actions, i) => ({
      at: 140 * i,
      actions,
      ...(i ? {} : { set }),
    })),
    { at: 1700 },
  ])
  const read = (t) => {
    const { o, rows } = play(t)
    return perform(o, rows, 'pick').report.pick
  }
  const saved = read(160)
  const origin = vec(read(0).origin)
  let peak = 0,
    bend = 0,
    previous = read(0)
  for (let t = 2; t <= 1560; t += 2) {
    const pose = read(t)
    const arm = vec(pose.wrist).sub(vec(pose.elbow)),
      hand = vec(pose.origin).sub(vec(pose.wrist))
    bend = Math.max(bend, (arm.angleTo(hand) * 180) / Math.PI)
    assert.ok(vec(pose.origin).distanceTo(origin) < 2)
    for (const [name, chain] of Object.entries(pose.fingers)) {
      for (const [j, point] of chain.entries())
        peak = Math.max(
          peak,
          vec(point).distanceTo(vec(previous.fingers[name][j])) / 2,
        )
    }
    previous = pose
  }
  assert.deepEqual(read(160), saved)
  assert.ok(bend < 25)
  assert.ok(peak < 1.5, 'unexpected finger jump ' + peak)
  const base = patchState(
    initial(),
    { instrument: spec.id, hands: 'both' },
    specs,
  )
  const dead = score(
    base,
    [
      { at: 0, set, actions: [{ type: 'dead', player: 'index', string: 3 }] },
      { at: 500 },
    ],
    specs,
  )
  assert.equal(dead.voices[0].end, 75)
  assert.equal(dead.voices[0].direction, 'up')
  const tone = {
    kind: spec.id,
    player: 'thumb',
    string: 5,
    velocity: 0.8,
    hz: 110,
    fret: 0,
  }
  assert.ok(
    excitation(tone).cutoff < excitation({ ...tone, player: 'index' }).cutoff,
  )
  console.log(spec.id, {
    groups: all.length,
    contacts: total,
    maxWristDegrees: bend,
    peakMmPerMs: peak,
  })
}
h.dispose()
