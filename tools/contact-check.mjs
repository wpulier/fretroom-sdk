import { Hands, specs, phrase, models } from './hand-fixture.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { generate, requests } from '../examples/hand-review/phrases.js'
import * as T from 'three/webgpu'
const { initial, patchState } = await import('../src/program.ts')
import { stringsAt } from '../src/performance.ts'
const { perform } = await import('../src/hands.ts')
const { anatomy } = await import('../src/hands/bind.ts')
const hands = new Hands()
function clearance(mesh, point, radius, finger) {
  mesh.geometry.boundingSphere = null
  const [x, y, z] = point
  const ray = new T.Raycaster(
    new T.Vector3(x, y - 12, z),
    new T.Vector3(0, 1, 0),
  )
  const hit = ray.intersectObject(mesh)[0]
  if (!hit) return null
  const target =
    4 + 3 * ['thumb', 'index', 'middle', 'ring', 'pinky'].indexOf(finger)
  if (![hit.face.a, hit.face.b, hit.face.c].some((i) => dominant(i) === target))
    return null
  return hit.point.y - y - radius
}
const count = anatomy().p.length / 3
const dominant = (i) => anatomy().id[i * 4]
// Compare the deformed finger pads to the finite grip area in blade space.
// Checking skeleton targets alone would miss a floating or inverted mesh.
function inspect(hands, pose, spec) {
  let backGap = Infinity,
    pinkyHeight = Infinity
  const left = hands.left.geometry.attributes.position
  const heel = spec.scale * (1 - 2 ** (-spec.joint / 12)) + 10
  for (let i = 0; i < count; i++) {
    const bone = dominant(i)
    if (bone !== 3 && bone !== 4 && bone !== 16) continue
    const x = left.getX(i),
      y = left.getY(i),
      z = left.getZ(i)
    const half =
      spec.width[0] / 2 + ((spec.width[1] - spec.width[0]) * z) / spec.scale
    if (Math.abs(x) > half || z < 0 || z > heel) continue
    if (bone === 16) pinkyHeight = Math.min(pinkyHeight, y)
    else
      backGap = Math.min(
        backGap,
        -5.9 - (15 + (3 * z) / heel) * Math.sqrt(1 - (x / half) ** 2) - y,
      )
  }
  const mat = hands.pick.matrixWorld
    .clone()
    .invert()
    .multiply(hands.right.matrixWorld)
  const pos = hands.right.geometry.attributes.position
  const pt = new T.Vector3()
  const depth = [Infinity, Infinity],
    vertices = [0, 0]
  let freeClearance = Infinity
  const wireTop = Math.max(...pose.strings.map((r) => r.pickRest[1] + r.radius))
  // The picking hand uses an independent mesh and bone table.
  const right = anatomy()
  assert.equal(pos.count, right.n)
  for (let i = 0; i < pos.count; i++) {
    const b = right.id[4 * i]
    if (b === 10 || b === 13 || b === 16)
      freeClearance = Math.min(freeClearance, pos.getY(i) - wireTop)
    if (b !== 4 && b !== 7) continue
    pt.fromBufferAttribute(pos, i).applyMatrix4(mat)
    if (pt.y < 7 || pt.y > 21 || Math.abs(pt.x) > Math.min(6, 0.63 * pt.y))
      continue
    const k = b === 4 ? 0 : 1,
      d = k ? pt.z : -pt.z
    depth[k] = Math.min(depth[k], d)
    if (d >= 0.33 && d <= 0.6) vertices[k]++
  }
  const v = (p) => new T.Vector3(...p)
  const turns = Object.fromEntries(
    ['index', 'middle', 'ring', 'pinky'].map((name) => {
      const pts = pose.pick.fingers[name].map(v)
      const seg = pts.slice(1).map((p, i) => p.clone().sub(pts[i]))
      return [
        name,
        seg.slice(1).map((s, i) => T.MathUtils.radToDeg(s.angleTo(seg[i]))),
      ]
    }),
  )
  const arms = [pose.fret, pose.pick].map((h) => ({
    upper: v(h.elbow).distanceTo(v(h.shoulder)),
    lower: v(h.elbow).distanceTo(v(h.wrist)),
    error: h.reachError,
    elbow: h.elbow,
  }))
  const width = v(pose.pick.shoulder).distanceTo(v(pose.fret.shoulder))
  return {
    depth,
    vertices,
    freeClearance,
    backGap,
    pinkyHeight,
    turns,
    arms,
    width,
    normal: pose.blade.normal,
    direction: pose.blade.tipDirection,
  }
}
// Projected angles in the Player camera. Only the reference performance
// uses these thresholds. Controllers can intentionally pose outside them.
function motionCheck(spec, sample) {
  const camera = new T.PerspectiveCamera(24, 2, 0.5, 7000)
  const target = new T.Vector3(-177, -65, 396)
  camera.position
    .copy(target)
    .addScaledVector(
      new T.Vector3(-0.04, 1, -0.11).normalize(),
      925 / (2 * Math.tan((12 * Math.PI) / 180)),
    )
  camera.up.set(-1, 0, -0.14).normalize()
  camera.lookAt(target)
  camera.updateMatrixWorld()
  const v = (a) => new T.Vector3(...a)
  function slope(h) {
    const d = v(h.wrist).project(camera).sub(v(h.elbow).project(camera))
    return (Math.atan2(-d.y, 2 * Math.abs(d.x)) * 180) / Math.PI
  }
  const poses = []
  for (let time = 0; time <= 3000; time += 2) {
    const { o, rows } = sample(time)
    poses.push(perform(o, rows, 'both').report)
  }
  for (const side of ['pick', 'fret']) {
    const frames = poses.map((p) => p[side])
    for (const key of ['elbow', 'wrist', 'shoulder']) {
      assert.ok(
        v(frames[0][key]).distanceTo(v(frames.at(-1)[key])) < 0.001,
        'Pose jump at loop boundary',
      )
    }
    const angles = frames.map(slope).sort((a, b) => a - b)
    const median = angles[750]
    if (side === 'pick') {
      assert.ok(
        median > 29 && median < 41 && angles[1350] - angles[150] > 8,
        'Rigid or misdirected forearm',
      )
      const anglesBetweenTips = frames.map((h) => {
        const [a, b, c] = h.fingers.pinky.map(v)
        return (a.sub(b).angleTo(c.sub(b)) * 180) / Math.PI
      })
      assert.ok(
        Math.max(...anglesBetweenTips) - Math.min(...anglesBetweenTips) > 6,
        'Frozen little finger',
      )
    } else {
      assert.ok(
        median < -18 && median > -30,
        'Fretting forearm too flat or steep',
      )
      for (const h of frames) {
        const turn = v(h.wrist)
          .sub(v(h.elbow))
          .angleTo(v(h.origin).sub(v(h.wrist)))
        assert.ok(turn < Math.PI / 4, 'Wrist folds back toward elbow')
      }
    }
    // A vibrating wire must not shake the wrist. Bound the second
    // difference at 2 ms intervals, including between rendered frames.
    for (let i = 1; i < frames.length - 1; i++) {
      const dd = v(frames[i + 1].wrist)
        .add(v(frames[i - 1].wrist))
        .addScaledVector(v(frames[i].wrist), -2)
      assert.ok(
        dd.length() < 0.55,
        JSON.stringify({ model: spec.id, side, ms: 2 * i, dd: dd.length() }),
      )
    }
  }
  // Every authored strike, including the return sweep, must hit the
  // displaced string even when the previous string is vibrating.
  for (const beat of [0, 1000, 2000]) {
    for (const [offset, spread, order] of [
      [0, 22, [5, 4, 3, 2, 1]],
      [510, 19, [1, 2, 3, 4]],
    ]) {
      for (const [i, s] of order.entries()) {
        const { o, rows } = sample(beat + offset + spread * i)
        const { plectrum } = hands.update(o, rows)
        const row = rows[6 - s]
        const point = v(row.pick)
        assert.ok(
          Math.abs(plectrum[0] - point.x) < 0.001 &&
            Math.abs(plectrum[2] - point.z) < 0.001,
          'Off target on string ' + s,
        )
        // Check the actual bevel against the wire at release. A projected
        // tip can appear aligned while floating above the contact in 3D.
        hands.pick.worldToLocal(point)
        const pos = hands.pick.geometry.attributes.position
        const face = new T.Triangle(),
          nearest = new T.Vector3()
        let gap = Infinity
        for (let j = 0; j < pos.count; j += 3) {
          face.setFromAttributeAndIndices(pos, j, j + 1, j + 2)
          const dist = face
            .closestPointToPoint(point, nearest)
            .distanceTo(point)
          gap = Math.min(gap, dist - row.radius)
        }
        assert.ok(
          gap <= 0 && gap >= -0.12,
          JSON.stringify({ model: spec.id, string: s, beat, gap }),
        )
      }
    }
  }
}
const results = []
for (const spec of models) {
  const sample = phrase(spec)
  motionCheck(spec, sample)
  for (const time of [
    ...Array.from({ length: 180 }, (_, i) => (i * 1000) / 60),
    0,
    500,
    ...Array.from({ length: 28 }, (_, i) => 800 + i * 10),
    975,
    1044,
    1100,
    1200,
    1510,
    ...Array.from({ length: 24 }, (_, i) => 1800 + i * 10),
    1975,
    2200,
    1044,
  ]) {
    const { o, rows } = sample(time)
    const pose = hands.update(o, rows)
    hands.updateMatrixWorld()
    const ring = pose.fret.fingers.ring[3]
    const contacts = rows
      .filter((r) => r.finger && r.fret)
      .map((row) => ({
        finger: row.finger,
        string: row.string,
        mm: clearance(hands.left, row.pad, row.radius, row.finger),
      }))
    const check = inspect(hands, pose, spec)
    const details = () => JSON.stringify({ model: spec.id, time, ...check })
    assert.ok(
      check.backGap >= -0.05 && check.backGap < 0.25 && check.pinkyHeight > 2,
      details(),
    )
    assert.ok(
      check.depth.every((d) => Math.abs(d - 0.5) < 0.05) &&
        check.vertices.every((n) => n >= 8),
      details(),
    )
    assert.ok(
      // In the opposed grip the blade leans toward the index. The
      // bevel-to-wire check above verifies the actual release surface.
      check.normal[0] > 0.75 &&
        check.normal[2] > 0.25 &&
        check.direction[1] < -0.9 &&
        // The pick can pass vertical briefly on the return stroke.
        check.direction[2] > -0.3 &&
        check.direction[2] < 0.07 &&
        Math.abs(
          new T.Vector3(...check.normal).dot(new T.Vector3(...check.direction)),
        ) < 1e-5 &&
        check.freeClearance > 2,
      details(),
    )
    assert.ok(
      // The index wraps around the pick. The three free fingers form a
      // loose fist, each successively more open toward the little finger.
      // These are angles between the posed links, in degrees.
      Object.entries(check.turns).every(([digit, [pip, dip]]) => {
        const [low, high, minEnd, maxEnd] = {
          index: [88, 95, 44, 55],
          middle: [83, 100, 37, 41],
          ring: [72, 97, 35, 41],
          pinky: [58, 73, 30, 37],
        }[digit]
        return pip >= low && pip <= high && dip >= minEnd && dip <= maxEnd
      }) &&
        check.turns.middle[0] > check.turns.ring[0] + 3 &&
        check.turns.ring[0] > check.turns.pinky[0] + 10,
      details(),
    )
    assert.ok(
      // With follow enabled the shoulders move independently. In this
      // first-position phrase the fretting shoulder leans toward the nut.
      check.width > 420 &&
        check.width < 422 &&
        check.arms.every(
          (a) =>
            a.error < 0.001 &&
            Math.abs(a.upper - 308) < 0.001 &&
            Math.abs(a.lower - 254) < 0.001,
        ),
      details(),
    )
    const pinky = pose.fret.fingers.pinky
    assert.ok(pinky[3][1] < pinky[2][1], details())
    results.push({ model: spec.id, time, ring, contacts, check })
    for (const c of contacts) {
      const transit = time % 1000 > 815 && time % 1000 < 975
      if (transit && c.finger === 'ring') continue
      assert.ok(
        c.mm !== null && c.mm >= -0.18 && c.mm < 0.055,
        JSON.stringify({ model: spec.id, time, ...c }),
      )
    }
    if (time === 1044) {
      const row = rows[3]
      assert.equal(row.string, 3)
      assert.equal(row.finger, 'ring')
      assert.equal(row.pressure, 1)
      assert.ok(Math.abs(pose.plectrum[0] - row.pick[0]) < 0.001)
    }
  }
  const frames = results.filter((r) => r.model === spec.id)
  for (let i = 1; i < 180; i++)
    for (const side of [0, 1]) {
      const prev = frames[i - 1].check.arms[side].elbow
      const now = frames[i].check.arms[side].elbow
      assert.ok(
        Math.hypot(...now.map((x, k) => x - prev[k])) < 10,
        'Elbow discontinuity at ' + frames[i].time,
      )
    }
  const onset = frames.find((r) => r.time === 1044)
  assert.deepEqual(frames.at(-1), onset, 'Non-deterministic seek')
  for (const t of [975, 1000, 1200]) {
    const delta = onset.ring.map(
      (x, i) => x - frames.find((r) => r.time === t).ring[i],
    )
    assert.ok(Math.hypot(...delta) < 0.15, 'Late arrival')
  }
}
// The body is optional. Hiding the guide must not change the performance.
const custom = {
  origin: [-225, -218, 455],
  upperArm: 315,
  forearm: 248,
  shoulderWidth: 408,
}
const configure = (body) => {
  const o = { spec: specs.electric, hands: 'both', rig: { body } }
  return hands.update(o, stringsAt(o))
}
// Each guitar has its own player. One of them is seen at most.
const seen = () =>
  hands.children.filter((c) => c.name === 'posture' && c.visible).length
const from = (h, key) => new T.Vector3(...h[key])
// Without follow, the rig must preserve both default and custom widths.
for (const body of [{}, custom]) {
  const { pick, fret } = configure(body)
  const width = from(pick, 'shoulder').distanceTo(from(fret, 'shoulder'))
  assert.ok(Math.abs(width - (body.shoulderWidth ?? 418)) < 0.001)
}
const shown = configure({ ...custom, visible: true })
assert.equal(seen(), 1)
assert.deepEqual(configure(custom), shown)
assert.equal(seen(), 0)
assert.ok(
  Math.abs(
    from(shown.pick, 'elbow').distanceTo(from(shown.pick, 'wrist')) - 248,
  ) < 0.001,
)
assert.ok(configure({ origin: [1000, 1000, 1000] }).pick.reachError > 500)
assert.throws(() =>
  patchState(initial(), { rig: { body: { follow: 1.5 } } }, specs),
)
assert.throws(() =>
  patchState(initial(), { rig: { body: { upperArm: -50 } } }, specs),
)
// Feed the same text-driven examples as the browser through the public
// score format. Check active pads on the posed surface at the actual beat.
let played = 0
for (const spec of models) {
  // Vary string, support and reach independently of the generated phrase.
  // An adjacent tap shares a fret crown with the lower hold.
  const pairs = [[1, 2], [4, 11], [13, 14], [7, spec.frets]]
  for (let s = 1; s <= 6; s++) {
    for (const [lower, fret] of pairs) {
      const hit = { type: 'hammer', player: 'middle', age: 18, string: s }
      const state = {
        spec,
        motions: [{ s, fret, bend: 0 }],
        rig: { pick: { fingers: { middle: { target: [0, 0, 0] } } } },
        shutter: 16,
      }
      const hold = { fret: lower, finger: 2 }
      const sample = (stroke) =>
        stringsAt({ ...state, strokes: [stroke] })[6 - s]
      const base = sample(hit)
      const tapped = sample({ ...hit, hold })
      const held = stringsAt({
        spec,
        motions: [{ s, fret: lower, bend: 0 }],
        fingers: { [s]: hold.finger },
      })[6 - s]
      const index = base.points.findIndex((p) => p[2] === base.pad[2])
      assert.ok(index > 0)
      assert.deepEqual(tapped.points.slice(index), base.points.slice(index))
      assert.deepEqual(tapped.pick, base.pick)
      assert.deepEqual(tapped.swing, base.swing)
      assert.equal(tapped.hz, base.hz)
      for (const point of [held.pad, held.wire])
        assert.ok(tapped.points.some((p) => p.every((n, i) => n === point[i])))
    }
  }
  const piece = (text) =>
    generate(text, (s, f) => spec.frames[s + ':' + f].contact)
  for (const text of requests) {
    const { cues } = piece(text)
    const sample = phrase(spec, [...cues, { at: 3100 }])
    const v = (p) => new T.Vector3(...p)
    let last
    for (let ms = 0; ms <= 3000; ms += 5) {
      const { o, rows } = sample(ms)
      const pose = perform(o, rows, 'both').report
      for (const key of ['fret', 'pick']) {
        const h = pose[key]
        assert.ok(
          h.reachError < 0.01,
          JSON.stringify({ text, ms, key, reach: h.reachError }),
        )
        if (!last) continue
        for (const d of Object.keys(h.fingers)) {
          const gap = v(h.fingers[d][3]).distanceTo(v(last[key].fingers[d][3]))
          assert.ok(gap < 6, JSON.stringify({ text, ms, key, d, gap }))
        }
      }
      last = pose
    }
    for (const { at, actions } of cues) {
      const attack = actions?.[0]
      if (!attack || !['pluck', 'hammer'].includes(attack.type) || at === 3000)
        continue
      const { o, rows } = sample(at),
        row = rows[6 - attack.string]
      const p = hands.update(o, rows)
      hands.updateMatrixWorld()
      const tap = attack.type === 'hammer'
      const mesh = attack.player ? hands.right : hands.left
      const center = attack.player && !tap ? row.pick : row.pad
      const digit = attack.player ?? row.finger
      const gap = clearance(mesh, center, row.radius, digit)
      const diagnostic = JSON.stringify({
        model: spec.id,
        text,
        at,
        string: row.string,
        digit,
        gap,
      })
      assert.ok(gap !== null && gap >= -0.2 && gap < 0.07, diagnostic)
      if (tap) {
        // The second hand taps high while the first holds fret five.
        // Test the skin against the held string, not the tip bone's Z.
        const held = sample(0).rows[6 - attack.string]
        assert.equal(held.fret, 5)
        // The tapped fret changes the speaking length. The lower finger
        // must still press the wire at its own setback on the same frame.
        const seat = clearance(hands.left, held.pad, held.radius, 'index')
        assert.ok(
          seat !== null && seat >= -0.18 && seat < 0.055,
          JSON.stringify({ model: spec.id, text, at, seat }),
        )
        assert.ok(
          row.points.some((point) => v(point).distanceTo(v(held.pad)) < 1e-5),
          JSON.stringify({ model: spec.id, text, at, missing: held.pad }),
        )
        assert.equal(row.points.length, held.points.length)
        assert.ok(row.points.slice(1).every((p, i) => p[2] > row.points[i][2]))
        const [x, y] = held.pad
        const z = spec.frames[held.string + ':' + held.fret].contact[2] - 5
        const heldGap = clearance(hands.left, [x, y, z], held.radius, 'index')
        assert.ok(
          heldGap !== null && heldGap >= -0.18 && heldGap < 0.055,
          JSON.stringify({ model: spec.id, text, at, heldGap }),
        )
      }
      if (attack.player) assert.equal(p.plectrum, undefined)
      else {
        assert.ok(Math.abs(p.plectrum[0] - row.pick[0]) < 0.001, diagnostic)
        // Check both sides of the grip at scale attacks as well as strums.
        // An accurate pick tip alone can hide a floating thumb.
        const { depth, vertices, freeClearance } = inspect(hands, p, spec)
        assert.ok(
          depth.every((d) => Math.abs(d - 0.5) < 0.05) &&
            vertices.every((n) => n >= 8) &&
            freeClearance > 2,
          JSON.stringify({ diagnostic, depth, vertices, freeClearance }),
        )
      }
      played++
    }
  }
}
for (const [root, note] of 'C C# D D# E F F# G G# A A# B'
  .split(' ')
  .entries()) {
  for (const [family, offsets] of [
    ['minor', [0, 2, 3, 5, 7, 8, 10, 12]],
    ['major', [0, 2, 4, 5, 7, 9, 11, 12]],
    ['minor pentatonic', [0, 3, 5, 7, 10, 12]],
    ['major pentatonic', [0, 2, 4, 7, 9, 12]],
  ]) {
    const { cues } = generate('Play a quick ' + note + ' ' + family + ' scale')
    const pitches = cues.map((c) => {
      const string = c.actions[0].string
      return [40, 45, 50, 55, 59, 64][6 - string] + c.set.frets[6 - string]
    })
    assert.equal(pitches[0] % 12, root)
    assert.deepEqual(
      pitches.slice(0, offsets.length).map((p) => p - pitches[0]),
      offsets,
    )
    assert.equal(pitches[0], pitches.at(-1))
  }
}
assert.throws(() => generate('unrecognized request'))
console.log('Checked 48 transpositions and', played, 'generated attacks')
hands.dispose()
if (process.env.REVIEW)
  fs.writeFileSync(
    process.env.REVIEW + '/after/contact.json',
    JSON.stringify(results),
  )
console.log(
  'Passed',
  results.length,
  'skin contact samples across both guitars',
)
