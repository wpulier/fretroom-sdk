// The finger that pulls away must still touch the wire as the note starts.
// Check the deformed skin against the vibrating string after the release.
import assert from 'node:assert/strict'
import { Box3, DoubleSide, Line3, Ray, Vector3 } from 'three/webgpu'
import { MeshBVH } from 'three-mesh-bvh'
import { models, phrase } from './hand-fixture.mjs'
const { fretProbe } = await import('../src/hands.ts')
const { digits } = await import('../src/performance.ts')
const skin = fretProbe()
const tree = new MeshBVH(skin.geometry, { indirect: true })
const edge = new Line3(),
  bounds = new Box3()
function gap(row) {
  const { wire, points, radius } = row
  const start = wire[2] + 3
  let nearest = 1
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1],
      b = points[j]
    if (b[2] <= start || b[2] <= a[2]) continue
    edge.start.fromArray(a)
    edge.end.fromArray(b)
    if (a[2] < start) edge.start.lerp(edge.end, (start - a[2]) / (b[2] - a[2]))
    bounds.setFromPoints([edge.start, edge.end]).expandByScalar(radius + 1)
    tree.shapecast({
      intersectsBounds: (box) => box.intersectsBox(bounds),
      intersectsTriangle: (tri) => {
        nearest = Math.min(nearest, tri.closestPointToSegment(edge) - radius)
        return false
      },
    })
  }
  return nearest
}
let checks = 0
for (const spec of models)
  for (let string = 1; string <= 6; string++) {
    const hold = (f, d) => ({
      frets: [6, 5, 4, 3, 2, 1].map((s) => (s === string ? f : null)),
      fingers: d ? { [string]: d } : {},
    })
    for (const [top, high, base, low, interval] of [
      [3, 2, 0, 0, 143],
      [5, 4, 2, 1, 212],
      [10, 3, 8, 2, 386],
      [8, 4, 7, 3, 180],
    ]) {
      const name = [spec.id, string, top, base].join(' ')
      const sample = phrase(spec, [
        {
          at: 0,
          set: hold(top, high),
          actions: [
            { type: 'pluck', string, player: 'pick', direction: 'down' },
          ],
        },
        {
          at: interval,
          set: hold(base, low),
          actions: [{ type: 'pull', string }],
        },
        { at: interval + 250 },
      ])
      let before
      for (const dt of [-0.001, 0, 5, 20]) {
        const { o, rows } = sample(interval + dt)
        const report = skin.pose(o, rows)
        if (dt < 0) {
          before = report.fingers
          continue
        }
        const row = rows[6 - string]
        assert.equal(row.fret, base, name)
        assert.ok(
          !row.stop || row.stop[2] <= row.wire[2],
          name + ' still stopped by the upper finger',
        )
        tree.refit()
        const clearance = gap(row)
        if (dt === 0) {
          const finger = digits[high]
          const leap = Math.hypot(
            ...report.fingers[finger][3].map(
              (x, i) => x - before[finger][3][i],
            ),
          )
          assert.ok(leap < 1, name + ' release jump ' + leap + ' mm')
          assert.ok(
            Math.abs(clearance) < 0.2,
            name + ' misses the release by ' + clearance + ' mm',
          )
        } else assert.ok(clearance >= 0, name + ' obstructed at +' + dt + ' ms')
      }
      checks++
    }
  }
console.log('PASS', checks, 'pull-off releases')

// A slow and a rapid trill have two distinct release instants. Compare
// the whole hand on either side, including fingers holding the lower fret.
const { perform } = await import('../src/hands.ts')
for (const spec of models)
  for (let string = 1; string <= 6; string++)
    for (const interval of [60, 220]) {
      const step = (i, fret, finger, type) => ({
        at: i * interval,
        set: {
          frets: [6, 5, 4, 3, 2, 1].map((s) => (s === string ? fret : null)),
          fingers: { [string]: finger },
        },
        actions: [{ type, string }],
      })
      const at = phrase(spec, [
        step(0, 5, 1, 'pluck'),
        step(1, 7, 3, 'hammer'),
        step(2, 5, 1, 'pull'),
        step(3, 7, 3, 'hammer'),
        step(4, 5, 1, 'pull'),
        { at: interval * 6 },
      ])
      for (const t of [2 * interval, 4 * interval]) {
        const poses = [t - 0.001, t].map((ms) => {
          const { o, rows } = at(ms)
          return perform(o, rows, 'fret').fret.report.fingers
        })
        for (const name of digits) {
          const distance = Math.hypot(
            ...poses[1][name][3].map((x, i) => x - poses[0][name][3][i]),
          )
          assert.ok(
            distance < 1,
            [spec.id, string, interval, name, distance].join(' '),
          )
        }
      }
    }
console.log('PASS repeated hammer and pull continuity')

// A roll must press the first string right up to the pull and the second
// one immediately after it. Intersect the pad itself, including its creases.
const ray = new Ray(new Vector3(), new Vector3(0, 1, 0))
function checkPad(row, message) {
  ray.origin.fromArray(row.pad)
  ray.origin.y -= 10
  const hit = tree.raycastFirst(ray, DoubleSide)
  assert.ok(hit, message + ' missed the wire')
  const triangle = skin.geometry.index.array
  const owner = skin.geometry.attributes.digitId.array
  const touched = triangle.subarray(hit.faceIndex * 3, hit.faceIndex * 3 + 3)
  assert.ok(
    touched.some((i) => digits[owner[i] - 1] === row.finger),
    message + ' wrong finger',
  )
  const height = hit.distance - 10 - row.radius
  assert.ok(
    height >= -0.3 && height <= 0.2,
    message + ' pad gap ' + height + ' mm',
  )
}
for (const spec of models)
  for (const step of [-1, 1])
    for (let string = 1; string <= 6; string++) {
      const adjacent = string + step
      if (adjacent < 1 || adjacent > 6) continue
      const name = [spec.id, adjacent, 'to', string].join(' ')
      const at = phrase(spec, [
        {
          at: 0,
          set: {
            frets: [6, 5, 4, 3, 2, 1].map((s) =>
              s === string ? 7 : s === adjacent ? 5 : null,
            ),
            fingers: { [string]: 3, [adjacent]: 1 },
          },
          actions: [
            {
              type: 'strum',
              strings: [string, adjacent],
              spread: 12,
              direction: 'down',
            },
          ],
        },
        {
          at: 180,
          set: {
            frets: [6, 5, 4, 3, 2, 1].map((s) => (s === string ? 5 : null)),
            fingers: { [string]: 1 },
          },
          actions: [{ type: 'pull', string }],
        },
        { at: 420 },
      ])
      let before
      for (const dt of [-32, -0.001, 0, 20]) {
        const { o, rows } = at(180 + dt)
        const tip = skin.pose(o, rows).fingers.index[3]
        tree.refit()
        checkPad(rows[6 - (dt < 0 ? adjacent : string)], name)
        if (dt === 0)
          assert.ok(
            Math.hypot(...tip.map((x, i) => x - before[i])) < 1,
            name + ' jump',
          )
        before = tip
      }
    }
console.log('PASS adjacent string rolls in both directions')

// Import an editable chord at several neck positions. The index supports
// two neighbours as the little finger approaches. Keep every chord tone
// fretted right up to the hammer, even when the hand is near the body.
const { resolveMusic } = await import('../src/authoring.ts')
for (const spec of models)
  for (const string of [1, 2, 3])
    for (const fret of [4, 11]) {
      const interval = 100 + string * 35
      const notes = [fret, fret, fret + 2, fret].map((f, i) => ({
        string: string + i,
        fret: f,
      }))
      const plan = resolveMusic({
        kind: 'tab',
        timebase: 'ms',
        instrument: spec.id,
        events: [
          { at: 0, duration: interval, notes },
          {
            at: interval,
            duration: 280,
            notes: [{ string, fret: fret + 2, technique: 'hammer' }],
          },
        ],
      })
      assert.ok(plan.ok, JSON.stringify(plan.issues))
      const at = phrase(spec, plan.arrangement.cues)
      let before
      for (const dt of [-interval, -20, -0.001, 0]) {
        const { o, rows } = at(interval + dt)
        const fingers = skin.pose(o, rows).fingers
        tree.refit()
        for (const { string: s } of dt < 0 ? notes : [{ string }]) {
          const row = rows[6 - s]
          assert.equal(row.contact, 'pressed')
          checkPad(row, [spec.id, fret, s, dt].join(' '))
        }
        if (dt === 0)
          for (const digit of digits) {
            const step = Math.hypot(
              ...fingers[digit][3].map((x, i) => x - before[digit][3][i]),
            )
            assert.ok(step < 2, [spec.id, string, fret, digit, step].join(' '))
          }
        before = fingers
      }
    }
console.log('PASS automatic hammer support through four-note chords')
