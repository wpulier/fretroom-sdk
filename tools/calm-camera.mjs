// The continuous camera used by SDK clients that watches the fretting hand. It stands still for as
// long as the hand has room in the picture, so somebody who has zoomed out far enough to
// see all of a piece sees a guitar at rest. Where the hand would leave the picture, the
// camera drifts, no further than it must and never in a jerk.
// The hand is the one that is drawn, through the lens that draws it.
// SHOW=1 prints every piece, ONLY=text picks pieces by name.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { phrase, specs } from './hand-fixture.mjs'
import { handPath, songs } from '../examples/songs/songs.js'
import {
  arpeggios,
  chords,
  line,
  progressions,
  scales,
} from '../examples/songs/practice.js'
import { steadyHand, angles, camera, neck, onTheWay, reach, trackedNeck } from '../site/camera.js'
// The angled Fretting hand view cuts only when a grip leaves the frame.
for (const spec of Object.values(specs)) {
  const cues = [3, 12, 12].map((fret, i) => ({
    at: 1000 * i, set: { frets: [null, null, fret, null, null, null] },
  }))
  const path = steadyHand(cues, 3000, spec.scale)
  for (const room of [150, 40, 150, 40]) {
    const frames = Array.from({ length: 300 }, (_, i) => path(i * 10, room))
    assert.equal(frames.filter((z, i) => i && z !== frames[i - 1]).length, room > 100 ? 0 : 1)
    for (const i of [110, 5, 200, 98]) assert.equal(path(i * 10, room), frames[i])
    for (const [i, f] of [[0, 3], [100, 12]])
      assert.ok(Math.abs(frames[i] - (spec.scale * (1 - 2 ** (-f / 12)) - 18)) <= room)
  }
}
const { perform } = await import('../src/hands.ts')
const { planFingerings } = await import('../src/fingering.ts')
const { planPicking } = await import('../src/touch.ts')
// The studio is written for a bundler, so let one load it.
const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { frame, project } = await vite.ssrLoadModule('/src/studio.ts')
await vite.close()

// The overhead camera glides between positions and is repeatable even when
// a seek, resize or zoom changes the order in which frames are drawn.
for (const spec of Object.values(specs)) {
  const duration = 9000
  const cues = [
    { at: 0, set: { frets: [3, 2, 0, 0, 0, 3] } },
    { at: 3000, set: { frets: [null, null, null, 8, 9, null] } },
    { at: 6000, set: { frets: [null, null, null, null, null, spec.frets] } },
  ]
  const view = { ...neck(cues), orbit: null }
  const path = handPath(cues, duration, spec.scale, { overhead: true })
  assert.equal(view.range[1], spec.frets)
  for (const [width, height] of [[740, 480], [390, 154]]) {
    const lens = (t, zoom = 1) =>
      trackedNeck({ width, height }, { ...view, zoom }, spec.scale, path, t)
    assert.deepEqual(lens(0), lens(duration))
    const start = lens(1000)
    assert.ok(lens(4000).target[2] > start.target[2] + 50)
    for (let t = 20; t <= duration; t += 20) {
      const prev = lens(t - 20), next = lens(t)
      assert.ok(Math.abs(next.target[2] - prev.target[2]) < 18, 'pan jumped')
      assert.ok(Math.abs(next.zoom - prev.zoom) < 0.05, 'zoom jumped')
    }
    for (const { at, set } of cues) {
      const cam = frame({ ...lens(at + 1000), spec }, width, height)
      for (const fret of set.frets) {
        if (fret === null) continue
        const [x] = project(cam, spec.frames['1:' + fret].label, width, height)
        assert.ok(x >= 12 && x <= width - 12, 'cropped fret ' + fret)
      }
    }
    assert.deepEqual(lens(0, 0.5), lens(7000, 0.5))
    assert.deepEqual(lens(1000), start)
  }
}
console.log('PASS smooth overhead tracking, open chords, high frets and loop seam')

// The hand can already be over the first grip during an open lead-in.
// At the loop boundary the same view must also fit the outgoing fingers.
// Check both directions and the move between them with the actual rig.
for (const spec of Object.values(specs)) {
  const grip = (fret) => ({
    frets: [null, null, null, fret, fret + 1, null],
    fingers: { 3: 1, 2: 2 },
  })
  const bass = { frets: [0, null, null, null, null, null], fingers: {} }
  const pluck = (at, set, string) => ({
    at,
    set,
    actions: [{ type: 'pluck', string }],
  })
  for (const [from, to, lead, gap] of [
    [2, 10, 0, 1150],
    [12, 3, 240, 1470],
    [3, 14, 220, 1030],
    [16, 1, 180, 1720],
    [9, 1, 0, 920],
    [5, 6, 0, 1050],
  ]) {
    const duration = 6050 + gap
    const cues = [
      ...(lead ? [pluck(0, bass, 6)] : []),
      pluck(lead, grip(from), 2),
      pluck(770, bass, 6),
      pluck(770 + gap, grip(to), 3),
      { at: duration },
    ]
    const path = handPath(cues, duration, spec.scale)
    const sample = phrase(spec, cues)
    const moments = [duration - 1, duration - 80]
    for (let t = 0; t < 1350; t += 50) moments.push(t)
    const poses = moments.map((t) => {
      const { o, rows } = sample(t)
      return [
        t,
        Object.values(perform(o, rows, 'fret').fret.report.fingers).flat(),
      ]
    })
    for (const [width, height] of [
      [375, 420],
      [735, 600],
      [1200, 520],
    ]) {
      const at = (t, way = path) =>
        camera(
          { width, height },
          { view: 'fret', kind: spec.id, zoom: 1 },
          way,
          t,
        )
      const name = [spec.id, from, to, width].join(' / ')
      for (const [t, points] of poses) {
        const lens = frame({ ...at(t), spec }, width, height)
        for (const p of points) {
          const [x] = project(lens, p, width, height)
          assert.ok(x >= 0 && x <= width, name + ' clipped at ' + t)
        }
      }
      const normal = at(0, null).zoom
      assert.equal(at(duration - 2500).zoom, normal, name + ' stayed wide')
      assert.deepEqual(at(0), at(duration), name + ' jumped on repeat')
      // An overlapping pair of reaches must not snap the zoom back.
      let last = at(-40).zoom,
        speed = (last - at(-80).zoom) / 0.04
      for (let t = 0; t < duration; t += 40) {
        const zoom = at(t).zoom
        if (to === from + 1) assert.equal(zoom, normal, name + ' local zoom')
        const next = (zoom - last) / 0.04
        assert.ok(Math.abs(next - speed) < 0.12, name + ' zoom jerk at ' + t)
        speed = next
        last = zoom
      }
    }
  }
}
console.log(
  'PASS hand framing across open lead-ins, shifts and loop boundaries',
)

// Home and the Playground let somebody turn the guitar by hand. Whichever way they pull, the
// floor stays as level as it was, the lens goes where it is pulled, and it never gets
// behind the player.
for (const view of Object.keys(angles)) {
  const size = { width: 702, height: 490 }
  const start = { view, turn: [0, 0], zoom: 1, kind: 'acoustic' }
  const shot = camera(size, start, () => 200, 0)
  const lens = (turn) => {
    const now = camera(size, { ...start, turn }, () => 200, 0)
    const o = { ...now, spec: specs.acoustic }
    const { matrixWorld, position } = frame(o, size.width, size.height)
    const [ax, ay, az, , ux, uy, uz] = matrixWorld.elements
    const at = position.toArray().map((x, i) => x - now.target[i])
    const away = Math.hypot(...at)
    return {
      right: [ax, ay, az],
      up: [ux, uy, uz],
      at: at.map((x) => x / away),
    }
  }
  const before = lens([0, 0])
  const moved = (turn, way) =>
    lens(turn).at.reduce(
      (d, x, i) => d + (x - before.at[i]) * before[way][i],
      0,
    )
  assert.ok(moved([0.02, 0], 'up') > 0.015, view + ' does not go up')
  assert.ok(moved([0, 0.02], 'right') > 0.012, view + ' does not go right')
  for (let higher = -2; higher <= 2; higher += 0.25)
    for (let right = -2; right <= 2; right += 0.25) {
      const now = lens(reach(shot, [higher, right]))
      const name = `${view} turned by ${higher}, ${right}`
      assert.ok(Math.abs(now.right[0] - before.right[0]) < 1e-6, name + ' tips')
      assert.ok(now.at[1] > 0.1, name + ' is behind the player')
    }
}

// Whatever somebody has turned and zoomed to, the camera knows where to stand.
for (const size of [
  { width: 1652, height: 726 },
  { width: 320, height: 330 },
  { width: 844, height: 180 },
])
  for (const zoom of [0.5, 1, 2, 5])
    for (let higher = -2; higher <= 2; higher += 0.25)
      for (let right = -2; right <= 2; right += 0.25) {
        const state = { view: 'fret', zoom, kind: 'acoustic' }
        const turn = reach(camera(size, state), [higher, right])
        let room
        const shot = camera(size, { ...state, turn }, (_, r) => (room = r), 0)
        assert.ok(
          room >= 16 && [room, shot.zoom, ...shot.orbit].every(Number.isFinite),
          `no place for the camera at ${turn}, ${zoom} times as close`,
        )
      }

// From one view to another the camera sets off where it was and arrives where it is going,
// and it never jumps on the way.
for (const kind of ['acoustic', 'electric'])
  for (const [width, height] of [
    [1172, 518],
    [390, 406],
  ]) {
    const size = { width, height }
    const views = Object.keys(angles).map((view) =>
      camera(size, { view, turn: [0, 0], zoom: 1, kind }, () => 200, 0),
    )
    views.push(neck([{ set: { frets: [3, 2, 0, 0, 0, 3] } }]))
    views.push({ ...neck([]), range: [7, 12], horizontal: false, roll: 0.2 })
    const { scale } = specs[kind]
    const lens = (now) =>
      frame({ ...now, spec: specs[kind] }, width, height)
        .projectionMatrix.clone()
        .multiply(
          frame({ ...now, spec: specs[kind] }, width, height)
            .matrixWorldInverse,
        ).elements
    const apart = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))
    for (const from of views)
      for (const to of views) {
        const at = (t) => lens(onTheWay(size, from, to, t, scale))
        const [start, end] = [lens(from), lens(to)]
        assert.ok(apart(at(0), start) < 1e-3 * Math.hypot(...start), 'sets off')
        assert.ok(apart(at(1), end) < 1e-3 * Math.hypot(...end), 'arrives')
        if (from === to) continue
        for (let t = 0; t < 1; t += 0.05) {
          const step = onTheWay(size, from, to, t, scale)
          assert.ok(
            step.zoom >= 0.08 && step.zoom <= 6 && at(t).every(Number.isFinite),
            'gets lost on the way',
          )
          const next = onTheWay(size, from, to, t + 0.05, scale)
          assert.ok(Math.abs(next.roll - step.roll) < 0.17, 'spins')
        }
      }
  }

// The stage in a window of 1440 × 900, 1920 × 1080, 1000 × 760, on an upright tablet
// and on a phone.
const stages = {
  laptop: [1172, 518],
  desktop: [1652, 698],
  window: [732, 378],
  tablet: [820, 661],
  phone: [390, 406],
}
const looks = {
  'as it opens': { zoom: 1, turn: [0, 0] },
  'a little closer': { zoom: 1.3, turn: [0, 0] },
  'zoomed out': { zoom: 0.7, turn: [0, 0] },
  'far out': { zoom: 0.5, turn: [0, 0] },
  'turned along the neck': { zoom: 1, turn: [0.2, -0.4] },
  'turned the other way': { zoom: 1, turn: [-0.3, 0.7] },
  'seen from the end': { zoom: 1, turn: [0, -0.75] },
}
const limits = {
  // Each first for larger screens, then for a phone or for somebody who has gone closer.
  // From the middle of the picture to its edge. While fingers hold notes the joints of the
  // whole hand are in the picture. On a phone the outermost may slip out right before a
  // long jump, and in the jump itself anywhere.
  holding: [1, 1.2],
  shifting: [1.12, 1.3],
  // Widths of the picture in a second, and how quickly that may change in another.
  speed: [0.5, 1.1],
  push: [3, 7],
  // In widths, where the piece starts again and for a hundredth more zoom.
  seam: 0.002,
  nudge: 0.012,
}
const sdk = { planFingerings, planPicking }
const drill = (name, made) => ({ name, guitar: 'acoustic', ...made })
const pieces = [
  ...songs.map((s) => ({ ...s, name: s.id })),
  ...['C', 'G', 'Bb'].flatMap((root) => [
    drill(
      root + ' major scale',
      line(sdk, { root, steps: scales.major, style: 'pick' }),
    ),
    ...['7', 'm7'].map((kind) =>
      drill(
        `${root} ${kind} arpeggio`,
        line(sdk, { root, steps: arpeggios[kind], style: 'pick' }),
      ),
    ),
  ]),
  ...progressions.map((names) =>
    drill(names, chords(sdk, { names, style: 'fingerstyle' })),
  ),
].filter((p) => p.name.includes(process.env.ONLY ?? ''))

const step = 20
const faults = []
const table = []
for (const { name, guitar, cues, duration } of pieces) {
  const spec = specs[guitar]
  const way = handPath(cues, duration, spec.scale)
  const sample = phrase(spec, cues)
  const hand = []
  for (let t = 0; t < duration; t += 2 * step) {
    const { o, rows } = sample(t)
    const { fingers } = perform(o, rows, 'fret').fret.report
    const points = Object.values(fingers).flat()
    const holding =
      !o.transition && rows.some((r) => r.contact === 'pressed') ? points : []
    hand.push({ t, holding, points })
  }
  for (const [stage, [width, height]] of Object.entries(stages))
    for (const [look, held] of Object.entries(looks)) {
      const state = { view: 'fret', kind: guitar, ...held }
      const shot = (t, zoom = held.zoom) =>
        camera({ width, height }, { ...state, zoom }, way, t)
      const lens = (t) => frame({ ...shot(t), spec }, width, height)
      const along = (t, zoom) => shot(t, zoom).target[2]
      // How many millimetres of the neck one width of the picture shows.
      const near = lens(0),
        z = along(0)
      const [[a], [b]] = [z - 5, z + 5].map((at) =>
        project(near, [11, 14, at], width, height),
      )
      const wide = (10 * width) / Math.abs(b - a)
      const seen = {
        holding: 0,
        shifting: 0,
        speed: 0,
        push: 0,
        way: 0,
        nudge: 0,
      }
      const most = (key, value, t) => {
        if (value > seen[key])
          Object.assign(seen, { [key]: value, [key + 'At']: t })
      }
      for (const { t, holding, points } of hand) {
        const cam = lens(t)
        const side = (p) => {
          const [x, y] = project(cam, p, width, height)
          return Math.max(
            Math.abs((2 * x) / width - 1),
            // A close view cuts the hand off above the neck. A turned one must not.
            held.turn.some(Boolean) ? Math.abs((2 * y) / height - 1) : 0,
          )
        }
        most('holding', Math.max(0, ...holding.map(side)), t)
        most('shifting', Math.max(...points.map(side)), t)
      }
      for (let t = 0; t < duration; t += step) {
        const [p, q, r] = [t, t + step, t + 2 * step].map((t) =>
          along(t % duration),
        )
        const crosses = t + 2 * step >= duration
        seen.way += Math.abs(q - p) / wide
        if (crosses) continue
        most('speed', (Math.abs(q - p) / wide / step) * 1000, t)
        most('push', (Math.abs(r - 2 * q + p) / wide / step ** 2) * 1e6, t)
        most('nudge', Math.abs(along(t, held.zoom * 1.01) - p) / wide, t)
      }
      const seam = Math.abs(along(duration - 0.001) - along(0)) / wide
      const close = +(stage === 'phone' || held.zoom > 1)
      const where = `${name}, ${stage}, ${look}`
      const fault = (what) => faults.push(`${where}: ${what}`)
      if (held.zoom <= 1)
        for (const when of ['holding', 'shifting'])
          if (seen[when] > limits[when][close])
            fault(
              `${when}, a finger is at ${(100 * seen[when]).toFixed(0)} % of the way to the edge at ${seen[when + 'At']} ms`,
            )
      if (seen.speed > limits.speed[close])
        fault(
          `the picture races by at ${seen.speed.toFixed(2)} widths a second at ${seen.speedAt} ms`,
        )
      if (seen.push > limits.push[close])
        fault(
          `the camera jerks by ${seen.push.toFixed(1)} at ${seen.pushAt} ms`,
        )
      if (seen.nudge > limits.nudge)
        fault(`a little zoom moves the picture by ${seen.nudge.toFixed(3)}`)
      if (seam > limits.seam) fault(`it jumps by ${seam.toFixed(3)} at the end`)
      if (look === 'far out' && seen.way > 0.001)
        fault(
          `the whole piece is in sight, and yet the camera travels ${seen.way.toFixed(2)} widths`,
        )
      table.push({ name, stage, look, wide, ...seen })
    }
}
if (process.env.SHOW)
  for (const {
    name,
    stage,
    look,
    wide,
    holding,
    shifting,
    speed,
    push,
    way,
    nudge,
  } of table)
    if (way > 0.001 || shifting > 1)
      console.log(
        `${name} | ${stage} | ${look} | sees ${wide.toFixed(0)} mm | holding to ${(100 * holding).toFixed(0)} %, shifting to ${(100 * shifting).toFixed(0)} % | way ${way.toFixed(2)} | speed ${speed.toFixed(2)} | push ${push.toFixed(1)} | nudge ${nudge.toFixed(3)}`,
      )
for (const fault of faults.slice(0, process.env.SHOW ? Infinity : 12))
  console.log('✗ ' + fault)
console.log(
  `${pieces.length} pieces, ${table.length} pictures: ${faults.length} faults`,
)
assert.equal(faults.length, 0, faults.length + ' faults of the camera')
