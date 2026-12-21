import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { phrase, Hands, specs } from './hand-fixture.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { verifyHandAsset, checkCorrectives } from './check-hand-asset.mjs'
const { perform } = await import('../src/hands.ts')
verifyHandAsset()
const bind = readFileSync('src/hand.bin'),
  data = JSON.parse(readFileSync('src/opposition.json'))
const swapped = Buffer.from(bind)
// Keep both counts intact so the negative control tests correspondence.
const corner = 260 + 24 * data.vertices
swapped.writeUInt16LE(
  (swapped.readUInt16LE(corner) + 1) % data.vertices,
  corner,
)
assert.throws(() => checkCorrectives(data, swapped), /match hand/)
assert(data.sides.pick.Oppose.length && data.sides.pick.Flex.length)
assert.deepEqual(data.sides.fret, { Oppose: [], Flex: [] })
data.sides.pick.Flex.pop()
assert.throws(() => checkCorrectives(data, bind), /Incomplete/)
const thumb = (string) => ({ type: 'pluck', string, player: 'thumb' })
const stroke = (string, player) => ({ ...thumb(string), player })
for (const spec of Object.values(specs)) {
  const hands = new Hands(),
    test = inspectHand(hands),
    hardware = await guitarParts(spec.id)
  const set = { frets: [0, 0, 0, 0, 0, 0] }
  const passage = (to) =>
    phrase(spec, [
      { at: 0, set, actions: [{ ...thumb(6), duration: 510 }] },
      { at: 625, actions: [{ ...thumb(to), duration: 510 }] },
      {
        at: 1460,
        actions: [
          {
            type: 'strum',
            strings: [5, 4, 3, 2, 1],
            spread: 32,
            player: 'thumb',
          },
        ],
      },
      { at: 2160, actions: [thumb(5), stroke(2, 'middle')] },
      { at: 2470, actions: [{ type: 'mute' }] },
      { at: 2910 },
    ])
  const repeated = passage(6),
    skip = passage(4)
  function pose(fn, t) {
    const { o, rows } = fn(t)
    const frame = hands.update({ ...o, hands: 'pick' }, rows)
    return {
      thumb: frame.pick.fingers.thumb,
      pairs: test(hardware, rows).map((x) => x.pair),
      o,
    }
  }
  assert.deepEqual(pose(repeated, 0).thumb, pose(skip, 0).thumb)
  const a = pose(repeated, 108).thumb
  assert.notDeepEqual(a, pose(skip, 108).thumb)
  assert.deepEqual(a, pose(repeated, 108).thumb)
  // Check the entire loaded portion of a free stroke. Checking only the
  // release frame would also pass a wire moving in advance of the skin.
  for (const [fn, string] of [
    [repeated, 6],
    [skip, 4],
    [passage(5), 5],
  ]) {
    const pair = 'thumb/string.' + string
    let previous = 0,
      pad
    for (let dt = -52; dt <= 55; dt += 2) {
      const { o, rows } = fn(625 + dt)
      const frame = hands.update({ ...o, hands: 'pick' }, rows)
      const touches = test(hardware, rows).map((h) => h.pair)
      const row = rows[6 - string]
      const pull = row.pick[0] - row.pickRest[0]
      const where = spec.id + ' string ' + string + ' at ' + dt + ' ms'
      if (dt >= -40 && dt <= 0) {
        assert.deepEqual(touches, [pair], where)
        assert(pull >= previous - 1e-6, where + ' reversed the load')
        previous = pull
        if (dt === -40) pad = frame.pick.fingers.thumb[3][0]
        const displacement = frame.pick.fingers.thumb[3][0] - pad
        assert(
          Math.abs(displacement - pull) < 0.4,
          where + ' slipped before release',
        )
        if (!dt) assert(pull > 1, where + ' failed to draw the wire')
      }
      if (dt >= 6 || dt <= -46) assert.deepEqual(touches, [], where)
    }
    // A deliberate lift should fail the same surface test.
    const { o, rows } = fn(625)
    hands.update(
      {
        ...o,
        hands: 'pick',
        rig: { ...o.rig, pick: { fingers: { thumb: { lift: 7 } } } },
      },
      rows,
    )
    assert(!test(hardware, rows).some((h) => h.pair === pair))
  }
  // Idle and sustained poses must survive arbitrary seeking and overrides.
  const held = skip(290)
  const draw = (rig) =>
    hands.update({ ...held.o, hands: 'both', rig }, held.rows)
  const rest = draw(held.o.rig).pick.fingers
  const position = hands.left.geometry.attributes.position
  const version = position.version
  draw(held.o.rig)
  assert.equal(position.version, version)
  const saved = position.array.slice()
  draw({ ...held.o.rig, opacity: 0.55, skin: '#d8a882' })
  assert.equal(hands.left.material.opacity, 0.55)
  assert.equal(hands.left.material.color.getHex(), 0xd8a882)
  draw({ ...held.o.rig, fret: { fingers: { index: { lift: 8 } } } })
  assert.notDeepEqual(position.array, saved)
  draw(held.o.rig)
  assert.deepEqual(position.array, saved)
  assert.equal(hands.left.material.opacity, 1)
  const [base, , , tip] = rest.pinky
  const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))
  const length = rest.pinky
    .slice(1)
    .reduce((sum, j, i) => sum + distance(rest.pinky[i], j), 0)
  assert(distance(base, tip) < 0.88 * length, 'idle pinky locked straight')
  assert(
    tip[1] > rest.ring[3][1],
    'shorter idle finger should clear the strings',
  )
  const plant = pose(skip, 2470)
  assert.deepEqual(plant.pairs, [
    'thumb/string.5',
    'index/string.4',
    'middle/string.3',
    'ring/string.2',
    'pinky/string.1',
  ])
  assert(plant.o.strokes.every((h) => h.age > 0 && h.ended))
  for (let t = 1450; t < 1810; t += 8) {
    const { pairs, o } = pose(skip, t)
    for (const hit of pairs)
      assert(
        o.strokes.some(
          (h) =>
            h.player + '/string.' + h.string === hit && Math.abs(h.age) < 46,
        ),
        spec.id + ' ' + t + ' ' + hit,
      )
  }
  assert.deepEqual(pose(skip, 2900).pairs, [])
  // Do not let a missed ray or a straightened thumb reverse its joint
  // direction between video frames. This regression compares successive
  // millisecond displacements, in millimetres, on the same score clock.
  function checkFlight(inject = false) {
    let previous, delta
    for (let t = 1430; t <= 1890; t++) {
      const { o, rows } = skip(t)
      const points = perform(o, rows, 'pick').report.pick.fingers.thumb.flat()
      if (inject && t === 1630) points[10] += 4
      if (previous) {
        const step = points.map((v, k) => v - previous[k])
        if (delta)
          for (let k = 0; k < 12; k += 3) {
            const difference = Math.hypot(
              ...[k, k + 1, k + 2].map((j) => step[j] - delta[j]),
            )
            assert(
              difference < 1.1,
              spec.id +
                ' discontinuity at ' +
                t +
                ' ms, joint ' +
                k / 3 +
                ' (' +
                difference +
                ')',
            )
          }
        delta = step
      }
      previous = points
    }
  }
  checkFlight()
  assert.throws(() => checkFlight(true), /discontinuity/)
  hands.dispose()
  console.log(
    spec.id,
    'pad loading, release, idle curl, grip reuse, brush and silent stop passed',
  )
}
