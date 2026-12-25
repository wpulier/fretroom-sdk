import assert from 'node:assert/strict'
import * as T from 'three'
import { Hands, phrase, specs, models } from './hand-fixture.mjs'
import { guitarParts, inspectHand } from './pick-intersections.mjs'
import { pickGap, pickIssue } from '../examples/performance-lab/measure.js'
const { initial, patchState } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
const { anatomy } = await import('../src/hands/bind.ts')
const { pluckContacts } = await import('../src/hands.ts')

const open = { hands: 'both', frets: [0, 0, 0, 0, 0, 0] }
const pluck = (player, string) => ({
  type: 'pluck',
  player,
  string,
  velocity: 0.74,
})
const bass = pluck('thumb', 6)
const free = {
  middle: { curl: [11, 35, 16] },
  ring: { curl: [16, 27, 14] },
  pinky: { curl: [20, 25, 12], spread: 1 },
}
const cases = [
  [
    'reach',
    [bass, pluck('index', 1)],
    {
      // Neutral palm reaches both wires. The lifted version below is a miss.
      fingers: { thumb: { approach: [0.46, -0.56, -0.7], twist: -16 } },
    },
  ],
  [
    'pinch',
    [bass, pluck('index', 3), pluck('middle', 2)],
    { fingers: { thumb: { approach: [0.42, -0.56, -0.72], twist: -9 } } },
  ],
  ['closed', [pluck('pick', 4)], {}],
  ['open', [pluck('pick', 4)], { fingers: free }],
  // Both pads stay on the blade when the palm is moved by hand.
  ['moved', [pluck('pick', 4)], { offset: [2, 3, -3], rotation: [0, 6, 0] }],
  [
    'edge',
    [pluck('pick', 4)],
    {
      fingers: {
        middle: { curl: [17, 85, 45], spread: -1 },
        ring: { curl: [19, 80, 43], spread: -1 },
        pinky: { curl: [24, 69, 38], spread: 1 },
      },
    },
  ],
]
// A shifted blade may catch one fingertip on its rim even when the
// gripping surface is empty. Measure the deformed skin in blade space.
function gripPatch(hand, side) {
  hand.updateMatrixWorld(true)
  const toPick = hand.pick.matrixWorld
    .clone()
    .invert()
    .multiply(hand.right.matrixWorld)
  const { position, digitId } = hand.right.geometry.attributes
  const v = new T.Vector3()
  const bounds = new T.Box3()
  let count = 0
  for (let i = 0; i < position.count; i++) {
    if (digitId.getX(i) !== (side < 0 ? 1 : 2)) continue
    v.fromBufferAttribute(position, i).applyMatrix4(toPick)
    if (v.y < 5 || v.y > 25 || Math.abs(v.x) > Math.min(10, v.y * 0.6)) continue
    const gap = side * v.z - 0.5
    if (Math.abs(gap) > 0.1) continue
    count++
    bounds.expandByPoint(v)
  }
  const size = bounds.getSize(v)
  return count >= 8 && size.x > 1 && size.y > 1
}
const vec = (p) => new T.Vector3(...p)
for (const [instrument, spec] of models.map((s) => [s.id, s])) {
  const base = patchState(initial(), { instrument, ...open }, specs)
  const attack = { ...bass, duration: 800 }
  const setting = (thumb) => ({ rig: { pick: { fingers: { thumb } } } })
  const sequence = (thumb) =>
    score(
      base,
      [
        { at: 0, set: setting(thumb) },
        { at: 120, actions: [attack] },
        { at: 940 },
      ],
      specs,
      pluckContacts,
    )
  const full = sequence({}).voices[0].release.energy
  const light = sequence({ pressure: 0.25 }).voices[0].release.energy
  assert(full > light && light > 0)
  const away = { target: [-12, 42, 484] }
  for (const control of [away, { lift: 7 }, { pressure: 0 }]) {
    const missed = sequence(control)
    assert.equal(missed.voices.length, 0)
    assert(missed.gestures(120).strokes[0].ended)
  }
  const previous = score(
    base,
    [
      { at: 120, actions: [attack] },
      { at: 330, set: setting(away) },
      { at: 500, actions: [attack] },
      { at: 940 },
    ],
    specs,
    pluckContacts,
  )
  assert.deepEqual(
    previous.voices.map((v) => [v.at, v.end]),
    [[120, 920]],
  )
  const hand = new Hands(),
    inspect = inspectHand(hand),
    parts = await guitarParts(instrument)
  let closed
  for (const [name, actions, pick] of cases) {
    const cues = [
      {
        at: 0,
        set: {
          ...open,
          rig: {
            pick,
            ...(name === 'edge' && { plectrum: { rotation: [5, 91, 2] } }),
          },
        },
      },
      { at: 310, actions },
      { at: 1000 },
    ]
    if (name === 'reach') {
      const raised = structuredClone(cues)
      raised[0].set.rig.pick.offset = [-2, 6, 2]
      for (const hands of ['both', 'off']) {
        raised[0].set.hands = hands
        const missed = score(base, raised, specs, pluckContacts)
        assert.equal(missed.voices.length, 0, instrument + ' lifted palm')
        const { o, rows } = phrase(spec, raised)(310)
        hand.update({ ...o, hands: 'pick' }, rows)
        assert.deepEqual(
          inspect([], rows).filter((h) => h.pair.includes('/string.')),
          [],
        )
      }
    }
    const sample = phrase(spec, cues)
    const key = instrument + ' ' + name
    const compiled = score(base, cues, specs, pluckContacts)
    assert.equal(compiled.voices.length, actions.length, key)
    for (const t of [160, 270, 296, 310, 366, 520]) {
      const { o, rows } = sample(t)
      const frame = hand.update({ ...o, hands: 'pick' }, rows)
      const joints = frame.pick.fingers
      const hits = inspect(parts, rows, true).map((h) => h.pair)
      const want = actions
        .filter((a) => a.player !== 'pick')
        .map((a) => a.player + '/string.' + a.string)
      assert.deepEqual(
        hits.filter((h) => !want.includes(h)),
        [],
        key + ' ' + t + ' collision',
      )
      if (t !== 310) continue
      assert.deepEqual(hits.sort(), want.sort(), key)
      for (const [finger, chain] of Object.entries(joints)) {
        if (finger === 'thumb') continue
        const [a, b, c] = chain
          .slice(1)
          .map((p, i) => vec(p).distanceTo(vec(chain[i])))
        // Compare each phalanx to the actual bind. The five rays of
        // the sculpt do not share a uniform middle/distal ratio.
        const rest =
          anatomy().rest[
            ['thumb', 'index', 'middle', 'ring', 'pinky'].indexOf(finger)
          ]
        for (const [i, length] of [a, b, c].entries())
          assert(
            Math.abs(length - rest[i].distanceTo(rest[i + 1])) < 0.001,
            key + ' ' + finger,
          )
      }
      if (frame.plectrum) {
        assert.equal(pickIssue(pickGap(T, hand.pick, rows[2])), null, key)
        const p = hand.pick.position.clone()
        for (const [side, owner] of [
          [1, 'index'],
          [-1, 'thumb'],
        ]) {
          assert(
            gripPatch(hand, side),
            key + ' insufficient contact on ' + owner,
          )
          hand.pick.translateZ(-side)
          assert(!gripPatch(hand, side), key + ' missed gap under ' + owner)
          hand.pick.position.copy(p)
          hand.pick.translateZ(side)
          assert(
            inspect().some((h) => h.pair === 'blade/' + owner),
            key + ' lost ' + owner,
          )
          hand.pick.position.copy(p)
        }
        if (name === 'closed') closed = joints
        if (name === 'open') {
          for (const digit of ['thumb', 'index'])
            assert.deepEqual(joints[digit], closed[digit])
          for (const digit of ['middle', 'ring', 'pinky'])
            assert(vec(joints[digit][3]).distanceTo(vec(closed[digit][3])) > 12)
        }
      }
    }
    console.log(key, 'passed')
  }
  hand.dispose()
}
