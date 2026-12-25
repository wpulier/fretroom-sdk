// A pad can sit on its string while a joint buckles sideways. Check the
// public 3D joint positions separately from the rendered pads and strings.
// Limits are regression guards for the default rig, not anatomical limits.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three/webgpu'
import { generatedSong, Hands, phrase, models } from './hand-fixture.mjs'
import { defaultChords } from './chords.mjs'
import { generate, requests } from '../examples/hand-review/phrases.js'
import {
  arrange,
  library,
  names,
  roots,
  families,
  qualities,
  vary,
  voicing,
} from '../examples/performance-lab/scores.js'
import {
  padProbe,
  padIssue,
  obstruction,
} from '../examples/performance-lab/measure.js'
const { lastBarre } = await import('../src/over-body.ts')
const { perform } = await import('../src/hands.ts')
const vec = (p) => new T.Vector3(...p)
const rad = T.MathUtils.radToDeg
assert.ok(
  !(process.env.MOTION_ONLY && process.env.HOLDS_ONLY),
  'Select a single pass or leave both options unset',
)
const rig = new Hands()
const failures = []
const stats = { poses: 0, pads: 0, strings: 0, frames: 0, digits: 0 }
const peak = {}
// When the entire finger lies along the board, a sideways kink can be
// coplanar too. Compare bearings directly, independent of camera roll.
function acrossBoard([base, hinge, distal, tip]) {
  const links = [hinge, distal, tip].map((p, i) =>
    vec(p)
      .sub(vec([base, hinge, distal][i]))
      .normalize(),
  )
  if (links.some((v) => v.x > -0.75 || Math.abs(v.y) > 0.16)) return 0
  const [a, b, c] = links.map((v) => Math.atan2(v.z, -v.x))
  return rad(Math.max(Math.abs(a - b), Math.abs(b - c)))
}
assert.ok(
  acrossBoard([
    [43, 9, 111],
    [22, 7, 98],
    [-1, 6, 98],
    [-24, 5, 98],
  ]) > 30,
)
function angles(points) {
  const [a, b, c] = points
    .slice(1)
    .map((v, i) => vec(v).sub(vec(points[i])).normalize())
  const n = new T.Vector3().crossVectors(a, b),
    m = new T.Vector3().crossVectors(b, c)
  // The smaller projected angle stays well conditioned if either joint
  // straightens. A second test catches an S bend within the same plane.
  const pip = rad(a.angleTo(b)),
    dip = rad(b.angleTo(c))
  const lateral = rad(
    Math.asin(
      Math.min(1, Math.abs(n.dot(c)) / Math.max(n.length(), m.length(), 1e-8)),
    ),
  )
  const reverse =
    Math.min(pip, dip) * Math.max(0, -n.normalize().dot(m.normalize()))
  return { pip, dip, lateral, reverse }
}
const oldF = [
  [41, 2, 38],
  [34, 27, 39],
  [29, 6, 31],
  [6, 4, 31],
]
assert.ok(angles(oldF).reverse > 45)
assert.ok(
  angles([
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [1, 1, 1],
  ]).lateral > 80,
)
function inspect(pose, label) {
  for (const side of ['fret', 'pick'])
    for (const finger of names) {
      const points = pose[side].fingers[finger]
      const measures = angles(points)
      const thumb = finger === 'thumb'
      const limits = {
        pip: 116,
        dip: 86,
        lateral: thumb ? 13 : 8,
        reverse: 15,
        acrossBoard: 8,
      }
      if (!thumb && side === 'fret') measures.acrossBoard = acrossBoard(points)
      for (const [key, angle] of Object.entries(measures)) {
        const id = side + (thumb ? '.thumb.' : '.fingers.') + key
        if (!peak[id] || peak[id].angle < angle)
          peak[id] = { angle, label, finger }
        if (!Number.isFinite(angle) || angle > limits[key])
          failures.push([label, side, finger, key, angle])
      }
      stats.digits++
    }
}
// Minimum distance between finite bone segments, including end caps.
function closest(a, b) {
  let best = Infinity
  const A = a.map(vec),
    B = b.map(vec)
  for (let i = 0; i < 3; i++) {
    const axis = A[i + 1].clone().sub(A[i])
    const length = axis.length(),
      ray = new T.Ray(A[i], axis.normalize())
    for (let j = 0; j < 3; j++) {
      const point = new T.Vector3()
      let d = ray.distanceSqToSegment(B[j], B[j + 1], point)
      if (point.distanceTo(A[i]) > length) {
        new T.Line3(B[j], B[j + 1]).closestPointToPoint(A[i + 1], true, point)
        d = point.distanceToSquared(A[i + 1])
      }
      best = Math.min(best, d)
    }
  }
  return Math.sqrt(best)
}
function stationary(spec, set, name) {
  const label = spec.id + ' ' + name
  const { o, rows } = phrase(spec, [{ at: 0, set }, { at: 500 }])(0)
  const pose = rig.update(o, rows)
  inspect(pose, label)
  stats.poses++
  const fingers = pose.fret.fingers
  for (let i = 1; i <= 3; i++)
    for (let j = i + 1; j <= 4; j++) {
      const distance = closest(fingers[names[i]], fingers[names[j]])
      if (distance < 7)
        failures.push([label, 'crossed bones', names[i], names[j], distance])
    }
  const ids = rig.left.geometry.attributes.digitId.array
  for (const row of rows) {
    if (set.frets[6 - row.string] === null) continue
    if (row.finger) {
      const { gap, other } = padProbe(
        rig.left,
        row,
        (i) => names[ids[i] - 1] === row.finger,
      )
      if (padIssue(gap))
        failures.push([label, row.string, row.finger, padIssue(gap), gap])
      if (other !== null && other < -0.35)
        failures.push([label, 'wrong finger', row.string, other])
      stats.pads++
    }
    const block = obstruction(T, rig.left, row)
    if (block) failures.push([label, 'obstruction', row.string, block])
    stats.strings++
  }
}
function shapes(spec) {
  const test = (set, name) =>
    stationary(
      spec,
      process.env.GENERATED &&
        !name.startsWith('string ') &&
        !name.startsWith('barre ')
        ? { frets: set.frets }
        : set,
      name,
    )
  for (const chord of 'C Dm D E Em Am A G G7 F A7 D7 E7'.split(' '))
    test(voicing(chord, 'open').set, 'open ' + chord)
  for (const root of roots)
    for (const bass of [4, 5, 6]) {
      for (const q of qualities)
        test(voicing(root + q, 'seventh', bass).set, root + q + '/' + bass)
      if (bass !== 4)
        for (const q of ['', 'm'])
          test(voicing(root + q, 'barre', bass).set, root + q + '/' + bass)
    }
  // Exercise automatic assignment too. The chart uses root frets 2 to 13.
  const chart = defaultChords()
  for (const [i, row] of chart.offsets.entries())
    for (const [j, c] of row.entries())
      for (let fret = 2; fret <= 13; fret++) {
        const frets = c.map((x) => (x === null ? null : x + fret))
        test(
          { frets },
          'auto ' + chart.columns[j] + '/' + chart.rows[i] + ' fret ' + fret,
        )
      }
  for (let fret = 1; fret <= spec.frets; fret++) {
    for (let low = 1; low <= 6; low++) {
      for (let d = 1; d <= 4; d++) {
        const frets = Array(6).fill(null)
        frets[6 - low] = fret
        test(
          { frets, fingers: { [low]: d } },
          'string ' + low + ' fret ' + fret + ' ' + names[d],
        )
      }
      const frets = Array(6).fill(null),
        fingers = {}
      for (let high = low; high >= 1; high--) {
        frets[6 - high] = fret
        fingers[high] = 1
        // Past the last barre the planner refuses it. See automatic-fingering.
        if (high !== low && fret <= lastBarre[spec.id])
          test(
            { frets, fingers },
            'barre ' + low + '-' + high + ' fret ' + fret,
          )
      }
    }
  }
}
function movement(spec, cues, title, end, step) {
  const run = phrase(spec, cues)
  const times = new Set(cues.map((c) => c.at).filter((t) => t <= end))
  for (let t = 0; t <= end; t += step) times.add(t)
  let prev
  for (const ms of [...times].sort((a, b) => a - b)) {
    const { o, rows } = run(ms),
      p = perform(o, rows, 'both').report
    const label = spec.id + ' ' + title + ' ' + ms + 'ms'
    inspect(p, label)
    // The partial barre used to lose its blend during pad fitting and
    // jump nearly 9 mm within a millisecond.
    if (prev && step === 1) {
      const distance = vec(p.fret.fingers.index[3]).distanceTo(
        vec(prev.p.fret.fingers.index[3]),
      )
      if (distance / (ms - prev.ms) > 1.5)
        failures.push([label, 'index jump', distance])
    }
    prev = { p, ms }
    stats.frames++
  }
}
const techniques = JSON.parse(fs.readFileSync('public/lessons/movement.json'))
for (const spec of models) {
  if (!process.env.MOTION_ONLY) shapes(spec)
  console.log(
    spec.id,
    'through holds',
    stats.poses,
    failures.length,
    failures.slice(0, 3),
  )
  if (process.env.HOLDS_ONLY) continue
  for (const config of [
    ...library,
    { ...vary(library[2], 701), compact: true, bpm: 180 },
  ]) {
    const song = generatedSong(arrange(config), spec)
    movement(
      spec,
      song.cues,
      config.title,
      song.duration,
      config.style === 'open' ? 1 : 5,
    )
  }
  for (const root of roots)
    for (const family of Object.keys(families)) {
      const prompt = root + ' ' + family + ' scale'
      const song = generatedSong(
        arrange({ ...library[5], prompt, bpm: 180 }),
        spec,
      )
      movement(spec, song.cues, prompt, song.duration, 16)
    }
  for (const text of requests) {
    const { title, cues } = generate(
      text,
      (s, f) => spec.frames[s + ':' + f].contact,
    )
    movement(spec, cues, title, 3000, 5)
  }
  for (const { title, cues } of techniques)
    movement(spec, cues, title, cues.at(-1).at, 5)
  console.log(
    spec.id,
    'through motion',
    stats.frames,
    failures.length,
    failures.slice(-3),
  )
}
rig.dispose()
console.log(stats, peak)
if (process.env.POSES)
  fs.writeFileSync(
    process.env.POSES,
    JSON.stringify({ stats, peak, failures }, null, 2),
  )
assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 4)))
