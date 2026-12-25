// A digit that lies on top of a wire touches it without a gap, and still only
// slides off. A pluck has to get behind the wire, near the tip, pull it aside far
// enough to see, let go at once, and leave a string that swings.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { phrase, Hands, models } from './hand-fixture.mjs'
const { anatomy } = await import('../src/hands/bind.ts')
const { loadTime } = await import('../src/performance.ts')
const { stringBlur } = await import('../src/string-blur.ts')
const { id, index } = anatomy()
const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
const degrees = 180 / Math.PI

// Every triangle of the last link, against the wire as it is drawn. Returns the
// smallest gap, how far round the wire the skin that is on it reaches toward
// `side`, and the middle of that patch.
function contact(skin, digit, { points, radius, pick }, side = 1) {
  const wire = points.map(([x, y, z]) => new T.Vector3(x, y, -z))
  const line = new T.Line3(),
    face = new T.Triangle(),
    on = new T.Vector3(),
    near = new T.Vector3(),
    middle = new T.Vector3()
  const all = []
  let low = Infinity
  for (let i = 0; i < index.length; i += 3) {
    if (id[4 * index[i]] !== 4 + 3 * digit) continue
    face.a.fromArray(skin, 3 * index[i])
    face.b.fromArray(skin, 3 * index[i + 1])
    face.c.fromArray(skin, 3 * index[i + 2])
    face.getMidpoint(middle)
    low = Math.min(low, middle.y)
    let j = wire.findIndex((p) => p.z < middle.z)
    if (j < 1) j = wire.length - 1
    line.set(wire[j - 1], wire[j])
    line.closestPointToPoint(middle, true, on)
    if (on.distanceTo(middle) > 5) continue
    face.closestPointToPoint(on, near)
    const gap = on.distanceTo(near) - radius
    const angle = Math.atan2(side * (near.x - on.x), near.y - on.y) * degrees
    all.push({ gap, angle, area: face.getArea(), at: near.clone() })
  }
  const gap = Math.min(...all.map((p) => p.gap))
  const patch = all.filter((p) => p.gap < gap + 0.12)
  const area = patch.reduce((n, p) => n + p.area, 0)
  const at = new T.Vector3()
  for (const p of patch) at.addScaledVector(p.at, p.area / area)
  // How far the digit goes in between the strings, past the middle of the wire.
  const depth = pick[1] - low
  return { gap, behind: Math.max(...patch.map((p) => p.angle)), depth, at }
}

const cases = {
  thumb: [6, 5, 4, 3],
  index: [4, 3, 2],
  middle: [3, 2, 1],
  ring: [2, 1],
  pinky: [1],
}
const rows = []
for (const spec of models) {
  const hand = new Hands()
  for (const hybrid of [false, true])
    for (const [player, strings] of Object.entries(cases)) {
      if (hybrid && (player === 'thumb' || player === 'index')) continue
      const digit = digits.indexOf(player)
      for (const string of strings) {
        const sample = phrase(spec, [
          {
            at: 0,
            set: {
              frets: [0, 0, 0, 0, 0, 0],
              ...(hybrid && { rig: { plectrum: { hybrid: true } } }),
            },
          },
          {
            at: 800,
            actions: [
              { type: 'pluck', player, string, ...(hybrid && { hybrid }) },
            ],
          },
          { at: 2600 },
        ])
        // The thumb pushes toward the treble strings, the fingers toward the bass.
        const push = player === 'thumb' ? -1 : 1
        const load = loadTime({ player, type: 'pluck', hybrid })
        const look = (dt) => {
          const { o, rows } = sample(800 + dt)
          const { pick } = hand.update({ ...o, hands: 'pick' }, rows)
          const skin = hand.right.geometry.attributes.position.array
          const row = rows[6 - string]
          return {
            ...contact(skin, digit, row, push),
            tip: pick.fingers[player],
            draw: Math.abs(row.pick[0] - row.pickRest[0]),
            others: Math.min(
              ...rows
                .filter((r) => r.string !== string)
                .map((r) => contact(skin, digit, r).gap),
            ),
          }
        }
        const where = [
          spec.id,
          hybrid ? 'hybrid' : 'fingerstyle',
          player,
          string,
        ].join(' ')
        const now = look(0)
        const { behind } = now
        // The end of the bone is inside the tip. The wire is held about there, not
        // along the length of the pad.
        const [from, end] = [2, 3].map((n) => {
          const [x, y, z] = now.tip[n]
          return new T.Vector3(x, y, -z)
        })
        const link = end.clone().sub(from)
        const past = now.at.clone().sub(end).dot(link.normalize())
        rows.push({
          where,
          gap: now.gap,
          behind,
          depth: now.depth,
          past,
          draw: now.draw,
          others: now.others,
        })
        assert.ok(
          now.gap < 0.03 && now.gap > -0.3,
          where + ' is not on the wire: ' + now.gap,
        )
        assert.ok(
          now.depth > 0.6,
          where + ' only skims the wire: ' + now.depth.toFixed(1),
        )
        assert.ok(
          behind > 25,
          where + ' lies on top of the wire: ' + behind.toFixed(0) + '°',
        )
        assert.ok(
          past > -1.5,
          where + ' plays with the flat of the pad: ' + past.toFixed(1),
        )
        assert.ok(
          now.draw > (player === 'thumb' ? 2.8 : 2.6),
          where + ' hardly draws: ' + now.draw,
        )
        assert.ok(
          now.others > 0.25,
          where + ' rubs the next string: ' + now.others,
        )
        // It arrives through the air, and lets go at once.
        assert.ok(look(-load - 16).gap > 0.5, where + ' creeps onto the wire')
        assert.ok(look(-load).gap < 0, where + ' draws before it is there')
        assert.ok(look(8).gap > 0.5, where + ' stays on the wire')
        // The eye sees a string that swings, and a sharp one in a still picture.
        const { o } = sample(840)
        const still = sample(840).rows[6 - string]
        assert.equal(still.swing, undefined)
        const { stringsAt } = await import('../src/performance.ts')
        const ringing = stringsAt({ ...o, shutter: 1000 / 60 })[6 - string]
        const wide = Math.max(...ringing.swing.map(([a, b]) => b - a))
        assert.ok(wide > 1 && wide < 13, where + ' swings ' + wide)
        assert.deepEqual(ringing.points, still.points)
      }
    }
  hand.dispose()
}
const worst = (k, pick) =>
  rows.reduce((a, b) => (pick(a[k], b[k]) === a[k] ? a : b))
for (const [k, pick] of [
  ['depth', Math.min],
  ['behind', Math.min],
  ['past', Math.min],
  ['draw', Math.min],
  ['others', Math.min],
  ['gap', Math.max],
])
  console.log(k.padEnd(7), worst(k, pick)[k].toFixed(2), worst(k, pick).where)

// A pick goes in past its wire and slides out along it. It may not skim the top,
// or bend a string that it has not reached. The hand does not twitch with it.
{
  const strokes = []
  const corner = new T.Vector3()
  // The drawn blade against the whole wire. The two cross at an angle.
  const blade = (hand, row) => {
    const { position } = hand.pick.geometry.attributes
    const on = (z) => {
      const j = Math.max(
        1,
        row.points.findIndex((p) => p[2] > z),
      )
      const [a, b] = [row.points[j - 1], row.points[j]]
      const t = (z - a[2]) / (b[2] - a[2])
      return [0, 1].map((k) => a[k] + (b[k] - a[k]) * t)
    }
    const corners = Array.from({ length: position.count }, (_, i) =>
      corner
        .fromBufferAttribute(position, i)
        .applyQuaternion(hand.pick.quaternion)
        .add(hand.pick.position)
        .toArray(),
    )
    let gap = Infinity
    for (let i = 0; i < corners.length; i += 3)
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const [p, q] = [corners[i + a], corners[i + b]]
        const [x, y] = on((p[2] + q[2]) / 2)
        const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
        const t = ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1)
        const u = Math.min(1, Math.max(0, t))
        gap = Math.min(gap, Math.hypot(p[0] + u * dx - x, p[1] + u * dy - y))
      }
    const low = Math.min(...corners.map((p) => p[1]))
    return { gap: gap - row.radius, past: row.pick[1] - low }
  }
  for (const spec of models) {
    const hand = new Hands()
    for (const hybrid of [false, true])
      for (const direction of ['down', 'up'])
        for (const string of hybrid ? [6, 5, 4, 3] : [6, 5, 4, 3, 2, 1]) {
          const sample = phrase(spec, [
            {
              at: 0,
              set: {
                frets: [0, 0, 0, 0, 0, 0],
                ...(hybrid && { rig: { plectrum: { hybrid: true } } }),
              },
            },
            {
              at: 800,
              actions: [{ type: 'pluck', player: 'pick', string, direction }],
            },
            { at: 2000 },
          ])
          const where = [
            spec.id,
            hybrid ? 'hybrid' : 'pick',
            direction,
            string,
          ].join(' ')
          const look = (dt) => {
            const { o, rows } = sample(800 + dt)
            const { pick } = hand.update({ ...o, hands: 'pick' }, rows)
            return { ...blade(hand, rows[6 - string]), wrist: pick.wrist }
          }
          const load = loadTime({ player: 'pick', type: 'pluck' })
          const depth = look(-load).past
          assert.ok(
            depth > 0.8,
            where + ' only skims the wire: ' + depth.toFixed(2),
          )
          let last
          for (let dt = -load; dt < 0.01; dt += load / 9) {
            const now = look(dt)
            assert.ok(
              now.gap < 0.15 && now.gap > -0.35,
              `${where} is ${now.gap.toFixed(2)} mm from the wire at ${dt.toFixed(1)}`,
            )
            if (last) {
              const step = Math.hypot(...now.wrist.map((v, i) => v - last[i]))
              const speed = step / (load / 9)
              assert.ok(
                speed < 0.6,
                `${where} the hand twitches: ${speed.toFixed(2)}`,
              )
            }
            last = now.wrist
          }
          assert.ok(look(8).gap > 0.5, where + ' stays on the wire')
          strokes.push(depth)
        }
    hand.dispose()
  }
  console.log(
    strokes.length,
    'picks go',
    Math.min(...strokes).toFixed(2),
    'mm past the wire',
  )
}

// The engine only sounds a string that was really touched. A quick repeat lands on
// a wire that still swings, and has to stop it first.
{
  const { score } = await import('../src/score.ts')
  const { initial, patchState } = await import('../src/program.ts')
  const { pluckContacts } = await import('../src/hands/contacts.ts')
  const specs = Object.fromEntries(models.map((m) => [m.id, m]))
  const pluck = (string, player) => ({ type: 'pluck', string, player })
  const patterns = {
    'thumb repeats': () => [pluck(3, 'thumb')],
    'alternating bass': (i) => [pluck(i % 2 ? 4 : 6, 'thumb')],
    'index and middle': (i) => [pluck(1, i % 2 ? 'middle' : 'index')],
    tremolo: (i) => [
      i % 4
        ? pluck(1, ['ring', 'middle', 'index'][(i % 4) - 1])
        : pluck(5, 'thumb'),
    ],
    pinches: () => [pluck(5, 'thumb'), pluck(2, 'middle')],
    travis: (i) => [
      pluck([6, 3, 4, 2][i % 4], ['thumb', 'index', 'thumb', 'middle'][i % 4]),
    ],
  }
  for (const spec of models)
    for (const [name, play] of Object.entries(patterns))
      for (const step of [90, 160, 300]) {
        const base = patchState(
          initial(),
          { instrument: spec.id, hands: 'both' },
          specs,
        )
        const cues = Array.from({ length: 9 }, (_, i) => ({
          at: 600 + i * step,
          actions: play(i),
          ...(!i && { set: { frets: [0, 0, 0, 0, 0, 0] } }),
        }))
        const { voices } = score(
          base,
          [...cues, { at: 4200 }],
          specs,
          pluckContacts,
        )
        const missed = voices.filter((v) => v.missed).map((v) => v.at)
        assert.deepEqual(missed, [], [spec.id, name, step, 'ms'].join(' '))
      }
}

// The band hardly makes a string heavier: spread over its swing, there is about as
// much of it as there was wire. A wide band shows a little more, because it glints.
{
  const { rows } = phrase(models[0], [
    { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] } },
    { at: 9 },
  ])(0)
  const row = rows[0]
  const wire = new T.Mesh(
    new T.PlaneGeometry(1, 1, 20, 80),
    new T.MeshStandardNodeMaterial(),
  )
  const { mesh, update } = stringBlur(wire)
  update(row, row.radius)
  assert.equal(mesh.visible, false)
  for (const [half, most] of [
    [0.8, 1.7],
    [1.5, 2.1],
    [3, 2.7],
  ]) {
    update({ ...row, swing: row.points.map(() => [-half, half]) }, row.radius)
    assert.equal(mesh.visible, true)
    const { position, cover } = mesh.geometry.attributes
    let shade = 0
    for (let k = 40 * 21; k < 40 * 21 + 10; k++)
      shade +=
        ((cover.getX(k) + cover.getX(k + 1)) / 2) *
        1000 *
        Math.hypot(
          position.getX(k) - position.getX(k + 1),
          0.23 * (position.getX(k) - position.getX(k + 1)),
        )
    const share = shade / (2 * row.radius)
    assert.ok(share > 0.75 && share < most, half + ' mm: ' + share)
    // Right after the release the string is still in sight.
    const middle = cover.getX(40 * 21 + 5)
    assert.ok(middle > 0.28, half + ' mm leaves only ' + middle)
  }
}
// A ringing string is drawn as a soft band that narrows evenly, however slowly the
// music plays. Its width never depends on where in its swing a picture finds it.
{
  const { stringsAt } = await import('../src/performance.ts')
  for (const spec of models)
    for (const [player, string] of [
      ['thumb', 6],
      ['thumb', 5],
      ['index', 3],
      ['ring', 1],
    ])
      for (const shutter of [6, 9, 1000 / 60]) {
        const sample = phrase(spec, [
          { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] } },
          { at: 800, actions: [{ type: 'pluck', player, string }] },
          { at: 2600 },
        ])
        let last
        for (let age = 15; age < 420; age += 9) {
          const [from, to] = stringsAt({ ...sample(800 + age).o, shutter })[
            6 - string
          ].swing[55]
          const wide = to - from
          if (last)
            assert.ok(
              wide < last * 1.12 && wide > last * 0.75,
              `${spec.id} string ${string} flickers: ${last.toFixed(1)} to ${wide.toFixed(1)} mm`,
            )
          last = wide
        }
      }
}
console.log(rows.length, 'plucks get behind their string and let it ring')
