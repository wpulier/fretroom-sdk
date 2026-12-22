// Follow the pick between written attacks. Reconstruct the blade frame from
// the public tip and normal and test each vibrating polyline in blade space.
import { generatedSong, Hands, specs, phrase } from './hand-fixture.mjs'
import { library, arrange, vary } from '../examples/performance-lab/scores.js'
import * as T from 'three/webgpu'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const { perform } = await import('../src/hands.ts')
// Measure how tightly the resting fingers follow one another. This is a
// diagnostic for rigid-looking gestures, not a hard anatomy threshold.
function correlation(u, v) {
  const mean = (a) => a.reduce((sum, n) => sum + n, 0) / a.length
  const du = mean(u),
    dv = mean(v)
  let uu = 0,
    uv = 0,
    vv = 0
  for (let i = 0; i < u.length; i++) {
    uu += (u[i] - du) ** 2
    vv += (v[i] - dv) ** 2
    uv += (u[i] - du) * (v[i] - dv)
  }
  return uu && vv ? +(uv / Math.sqrt(uu * vv)).toFixed(4) : null
}
const hand = new Hands()
const geometry = hand.pick.geometry
geometry.computeBoundingBox()
const vertices = geometry.attributes.position
const triangles = []
for (let n = 0; n < vertices.count; n += 3) {
  const tri = new T.Triangle().setFromAttributeAndIndices(
    vertices,
    n,
    n + 1,
    n + 2,
  )
  triangles.push({
    tri,
    bounds: new T.Box3().setFromPoints([tri.a, tri.b, tri.c]),
  })
}
const ray = new T.Ray(),
  a = new T.Vector3(),
  b = a.clone(),
  out = a.clone(),
  hit = a.clone(),
  box = new T.Box3()
function touches(p, q, radius) {
  box.setFromPoints([p, q]).expandByScalar(radius)
  if (!box.intersectsBox(geometry.boundingBox)) return false
  const len = p.distanceTo(q),
    rr = radius * radius
  if (!len) return false
  ray.origin.copy(p)
  ray.direction.subVectors(q, p).normalize()
  for (const { tri, bounds } of triangles) {
    if (!box.intersectsBox(bounds)) continue
    if (
      ray.intersectTriangle(tri.a, tri.b, tri.c, false, out) &&
      p.distanceTo(out) <= len
    )
      return true
    if (
      tri.closestPointToPoint(p, out).distanceToSquared(p) <= rr ||
      tri.closestPointToPoint(q, out).distanceToSquared(q) <= rr
    )
      return true
    for (const [u, v] of [
      [tri.a, tri.b],
      [tri.b, tri.c],
      [tri.c, tri.a],
    ]) {
      if (ray.distanceSqToSegment(u, v, hit) <= rr && p.distanceTo(hit) <= len)
        return true
    }
  }
  return false
}
assert.ok(touches(a.set(0, 1, -5), b.set(0, 1, 5), 0.1))
assert.ok(!touches(a.set(0, -2, -5), b.set(0, -2, 5), 0.1))
const tip = new T.Vector3(),
  x = a.clone(),
  y = a.clone(),
  z = a.clone(),
  transform = new T.Matrix4()
function bladeFrame({ plectrum, blade }) {
  tip.fromArray(plectrum)
  z.fromArray(blade.normal)
  y.fromArray(blade.tipDirection).negate()
  x.crossVectors(y, z)
  transform.makeBasis(x, y, z).setPosition(tip).invert()
}
function clips({ points, radius }) {
  for (let i = 1; i < points.length; i++) {
    const u = points[i - 1],
      v = points[i]
    if (v[2] < tip.z - 32) continue
    if (u[2] > tip.z + 32) break
    a.fromArray(u).applyMatrix4(transform)
    b.fromArray(v).applyMatrix4(transform)
    if (touches(a, b, radius)) return true
  }
  return false
}
const takes = [
  ...library,
  ...[2, 3].map((i) => ({ ...vary(library[i], 315 + i * 193), bpm: 180 })),
]
const reports = []
for (const spec of Object.values(specs)) {
  for (const sheet of takes) {
    const song = generatedSong(arrange(sheet), spec),
      sample = phrase(spec, song.cues, [0, song.duration])
    const check = (at) => {
      const { o, rows } = sample(at)
      return perform(o, rows, 'pick').report
    }
    const flags = [],
      angles = { middle: [], ring: [], pinky: [] }
    for (const attack of song.attacks) {
      const expected = song.events[attack.event].direction === 'down' ? 1 : -1
      const dx =
        check(attack.at + 2).plectrum[0] -
        check(Math.max(0, attack.at - 2)).plectrum[0]
      if (dx * expected <= 0)
        flags.push({ type: 'reversed', at: attack.at, string: attack.s, dx })
    }
    const first = check(0),
      wrap = check(song.duration - 0.001)
    const wrapError = Math.max(
      ...Object.keys(first.pick.fingers).map((d) =>
        new T.Vector3(...first.pick.fingers[d][3]).distanceTo(
          new T.Vector3(...wrap.pick.fingers[d][3]),
        ),
      ),
    )
    let frames = 0
    const step = 5
    const attacks = [...song.attacks, { ...song.attacks[0], at: song.duration }]
    for (let ms = 0; ms < song.duration; ms += step) {
      const frame = check(ms)
      frames++
      bladeFrame(frame)
      for (const r of frame.strings) {
        if (attacks.some((a) => a.s === r.string && Math.abs(ms - a.at) <= 10))
          continue
        if (clips(r))
          flags.push({ type: 'unscheduled', at: ms, string: r.string })
      }
      for (const d of Object.keys(angles)) {
        const [m, p, i] = frame.pick.fingers[d]
        a.fromArray(p).sub(out.fromArray(m))
        b.fromArray(i).sub(out.fromArray(p))
        angles[d].push(T.MathUtils.radToDeg(a.angleTo(b)))
      }
    }
    const curl = {}
    for (const [d, v] of Object.entries(angles))
      curl[d] = [Math.min(...v), Math.max(...v)].map((x) => +x.toFixed(2))
    const coupling = {
      middleRing: correlation(angles.middle, angles.ring),
      ringPinky: correlation(angles.ring, angles.pinky),
    }
    console.log(
      spec.id,
      sheet.style,
      sheet.bpm,
      frames,
      flags.length,
      JSON.stringify(coupling),
      wrapError.toFixed(4),
    )
    reports.push({
      model: spec.id,
      sheet,
      frames,
      attacks: song.attacks.length,
      curl,
      coupling,
      wrapError,
      flags,
    })
    if (process.env.PICKING)
      fs.writeFileSync(process.env.PICKING, JSON.stringify(reports))
  }
}
hand.dispose()
for (const report of reports) {
  assert.ok(report.wrapError < 0.01, 'Popping free fingertips at loop boundary')
  if (report.sheet.style === 'thirds') {
    // This particular sequence alternates string skips with wrist reversals.
    // Catch a regression to driving all three fingers with the same curve.
    for (const pair of Object.values(report.coupling))
      assert.ok(
        pair !== null && Math.abs(pair) < 0.95,
        'Free fingers lost their independent motion',
      )
  }
}
assert.equal(reports.flatMap((r) => r.flags).length, 0)
