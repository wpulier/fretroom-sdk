import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three/webgpu'
import { phrase, Hands, models } from './hand-fixture.mjs'
import { measure } from './anatomy-measure.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import {
  handFile,
  inspectHandAsset,
  layout,
  verifyHandAsset,
} from './check-hand-asset.mjs'
const { perform } = await import('../src/hands.ts')
const { clearance } = await import('../src/hands/joints.ts')
const { songs } = await import('../examples/songs/songs.js')
verifyHandAsset()
{
  const good = readFileSync(handFile)
  const swapped = Buffer.from(good)
  const at = layout(good)
  // The same corners the other way round, so the face looks inward.
  const [a, b] = [2, 6].map((k) => good.readUInt16LE(at.quads + k))
  swapped.writeUInt16LE(b, at.quads + 2)
  swapped.writeUInt16LE(a, at.quads + 6)
  assert.notEqual(
    inspectHandAsset(swapped).binary,
    inspectHandAsset(good).binary,
  )
  swapped.writeUInt16LE(65535, at.quads)
  assert.throws(() => inspectHandAsset(swapped), /quad index/)
}
const thumb = (string) => ({ type: 'pluck', string, player: 'thumb' })
const stroke = (string, player) => ({ ...thumb(string), player })
for (const spec of models) {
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
  // Counted: a printed difference of two whole skins would never end.
  const astray = saved.filter((x, i) => x !== position.array[i]).length
  assert.equal(astray, 0, 'the skin remembers an earlier pose')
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
  // The bare thumb swings and lifts from its middle joint, and stays straight. The flesh
  // at its root by the wrist hardly moves. On film the middle joint goes about a sixth as
  // far as the tip. Here it does so in space, and up to a quarter in a flat view from the
  // front. Lifted from the root it is a third or more, so every stroke counts on its own.
  // The end joint hangs a little bent. The string pushes it back past straight, and it
  // springs back. A thumb that is always bent back looks stiff.
  function checkSwing(inject = false) {
    const walk = [6, 5, 4, 3, 4, 5, 6, 4, 6, 3, 6, 5]
    const play = phrase(
      spec,
      walk
        .map((s, i) => ({
          at: 500 * (i + 1),
          ...(i ? {} : { set }),
          actions: [thumb(s)],
        }))
        .concat({ at: 7000 }),
    )
    const bends = [],
      ends = [],
      joint = [],
      tip = []
    for (let t = 0; t < 6900; t += 20) {
      const { o, rows } = play(t)
      const { right, report } = perform({ ...o, hands: 'pick' }, rows, 'pick')
      const palm = right.bones[0].clone().invert()
      const [a, b, c, d] = report.pick.fingers.thumb.map((p) =>
        new Vector3(...p).applyMatrix4(palm),
      )
      if (inject && t === 520) b.y += 12
      bends.push((b.clone().sub(a).angleTo(c.clone().sub(b)) * 180) / Math.PI)
      ends.push(measure(right).thumb.thumbIp)
      joint.push(b)
      tip.push(d)
    }
    const widest = (list) =>
      Math.max(...list.flatMap((p) => list.map((q) => p.distanceTo(q))))
    const bend = Math.max(...bends)
    const share = widest(joint) / widest(tip)
    const single = walk.map((_, i) => {
      const [from, to] = [-160, 200].map((t) => (500 * (i + 1) + t) / 20)
      return widest(joint.slice(from, to)) / widest(tip.slice(from, to))
    })
    const most = Math.max(...single)
    const [pushed, free] = [0, 100].map((after) =>
      walk.map((_, i) => ends[(500 * (i + 1) + after) / 20]),
    )
    const back = Math.max(...pushed)
    const [least, bent] = [Math.min(...free), Math.max(...free)]
    assert(
      back < -2 && Math.min(...ends) > -10 && least > 1 && bent < 12,
      `${spec.id} thumb: the end joint is at ${back} degrees under the string and ${least} to ${bent} after it`,
    )
    const said = `${spec.id} thumb: bends ${bend.toFixed(1)} degrees at most, middle joint goes ${share.toFixed(2)} as far as the tip, ${most.toFixed(2)} in one stroke`
    assert(bend < 22 && share < 0.2 && most < 0.21, said)
    // The same string again and again, where the palm stays: the lowest one asks most.
    for (const string of [6, 5, 4]) {
      const play = phrase(
        spec,
        [1, 2, 3, 4]
          .map((i) => ({
            at: 500 * i,
            ...(i > 1 ? {} : { set }),
            actions: [thumb(string)],
          }))
          .concat({ at: 3000 }),
      )
      const [joint, tip] = [[], []]
      for (let t = 1500; t <= 2000; t += 10) {
        const { o, rows } = play(t)
        const { right, report } = perform({ ...o, hands: 'pick' }, rows, 'pick')
        const palm = right.bones[0].clone().invert()
        const at = (k) =>
          new Vector3(...report.pick.fingers.thumb[k]).applyMatrix4(palm)
        joint.push(at(1))
        tip.push(at(3))
      }
      const part = widest(joint) / widest(tip)
      assert(
        part < 0.19,
        `${spec.id} thumb: over string ${string} the middle joint goes ${part.toFixed(2)} as far as the tip`,
      )
    }
    return said
  }
  // The thumb comes up beside the waiting index after its note and stops against it. The
  // forearm comes in nearly straight behind the hand.
  for (const song of songs.filter((song) => song.style === 'fingerstyle')) {
    const play = phrase(spec, song.cues)
    const notes = song.cues.filter(({ actions = [] }) =>
      actions.some((a) => a.player === 'thumb'),
    )
    for (const { at } of notes)
      for (let t = Math.ceil(at / 10) * 10 + 20; t < at + 120; t += 10) {
        const { o, rows } = play(t)
        const { right, report } = perform({ ...o, hands: 'pick' }, rows, 'pick')
        const { fingers, elbow, wrist } = report.pick
        const arm = new Vector3(...elbow)
          .sub(new Vector3(...wrist))
          .transformDirection(right.bones[0].clone().invert())
        const bent = (Math.asin(arm.y) * 180) / Math.PI
        assert(
          bent < 21,
          `${spec.id} ${song.id} the wrist bends ${bent.toFixed(0)} degrees toward the little finger at ${t}`,
        )
        const [a, b] = [fingers.thumb, fingers.index].map((f) =>
          f.map((p) => new Vector3(...p)),
        )
        const { gap } = clearance(0, a, 1, b, false)
        assert(
          gap > 0,
          `${spec.id} ${song.id} the thumb goes ${-gap} mm into the index at ${t}`,
        )
      }
  }
  console.log(checkSwing())
  assert.throws(() => checkSwing(true), /middle joint/)
  checkFlight()
  assert.throws(() => checkFlight(true), /discontinuity/)
  hands.dispose()
  console.log(
    spec.id,
    'pad loading, release, idle curl, grip reuse, brush and silent stop passed',
  )
}
