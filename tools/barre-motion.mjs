// A barre can touch all of its strings while bending sideways at the PIP.
// Measure the phalanges in the plane of the fretboard, independent of view.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { generatedSong, Hands, phrase, models } from './hand-fixture.mjs'
import {
  roots,
  voicing,
  library,
  vary,
  arrange,
  names,
} from '../examples/performance-lab/scores.js'
import { wristUse } from './posture-lib.mjs'
import { faults, measure } from './anatomy-measure.mjs'
import { obstruction, distance } from '../examples/performance-lab/measure.js'
const { perform } = await import('../src/hands.ts')
const hands = new Hands()
const bearing = (p, q) => Math.atan2(q[2] - p[2], q[0] - p[0])
function kink([base, hinge, distal, end]) {
  const a = bearing(hinge, base),
    b = bearing(distal, hinge),
    c = bearing(end, distal)
  return (Math.max(Math.abs(a - b), Math.abs(b - c)) * 180) / Math.PI
}
assert.ok(
  kink([
    [43, 9, 111],
    [22, 7, 98],
    [-1, 6, 98],
    [-24, 5, 98],
  ]) > 30,
)
for (const spec of models) {
  let count = 0,
    worst = 0
  for (const root of roots)
    for (const kind of ['', 'm'])
      for (const bass of [5, 6]) {
        const grip = voicing(root + kind, 'barre', bass)
        const { o, rows } = phrase(spec, [
          {
            at: 0,
            set: process.env.GENERATED ? { frets: grip.set.frets } : grip.set,
          },
          { at: 500 },
        ])(0)
        const pose = hands.update(o, rows)
        const angle = kink(pose.fret.fingers.index)
        assert.ok(angle < 8, JSON.stringify({ root, kind, bass, angle }))
        for (const r of rows.filter((r) => r.finger)) {
          const blocked = obstruction(T, hands.left, r)
          assert.ok(
            !blocked,
            JSON.stringify({ root, kind, bass, string: r.string, blocked }),
          )
        }
        count++
        worst = Math.max(worst, angle)
      }
  console.log(
    spec.id,
    count,
    'barres, maximum lateral deflection',
    worst.toFixed(2),
    'degrees',
  )
  const song = generatedSong(
    arrange({ ...vary(library[2], 701), compact: true, bpm: 180 }),
    spec,
  )
  const take = phrase(spec, song.cues)
  for (const [i, b] of song.bars.entries()) {
    const end = b.events[0].at || song.duration
    const start = song.attacks.findLast((a) => a.at < end).at
    let prev,
      peak = 0,
      nearest = Infinity
    for (let ms = start; ms <= end; ms++) {
      const { o, rows } = take(ms)
      const h = perform(o, rows, 'fret').report.fret
      const points = [...names.map((d) => h.fingers[d][3]), h.wrist, h.elbow]
      if (prev)
        points.forEach((p, j) => {
          peak = Math.max(peak, distance(p, prev[j]))
        })
      for (let a = 1; a < 4; a++)
        for (let c = a + 1; c <= 4; c++)
          nearest = Math.min(nearest, distance(points[a], points[c]))
      prev = points
    }
    console.log(
      spec.id,
      'bar',
      i + 1,
      'peak m/s',
      peak.toFixed(3),
      'closest tips mm',
      nearest.toFixed(2),
    )
    assert.ok(peak < 1.5 && nearest >= 6)
  }
}
hands.dispose()

// A correction applied only after the fingers land can make the wrist
// lurch even if each held pose looks plausible. Approach from below,
// then reverse direction. Include the two bass positions and a long shift.
for (const spec of models) {
  if (spec.id !== 'acoustic') continue
  for (const [bass, from, to] of [
    [6, 'Eb', 'E'],
    [6, 'Dm', 'Em'],
    [5, 'Abm', 'Am'],
    [5, 'Gm', 'Am'],
    [6, 'G', 'Em'],
  ]) {
    const at = phrase(spec, [
      ...[from, to, from].map((chord, i) => ({
        at: i * 520,
        set: voicing(chord, 'barre', bass).set,
      })),
      { at: 1560 },
    ])
    let previous
    for (let t = 180; t <= 1100; t += 4) {
      const { o, rows } = at(t)
      const { fret } = perform(o, rows, 'fret')
      const key = from + ' to ' + to + ' at ' + t + ' ms'
      assert(wristUse(fret) <= 1, key)
      assert.deepEqual(faults(measure(fret)), [], key)
      const { wrist } = fret.report
      // A millimetre per millisecond is a metre per second.
      if (previous) assert(distance(wrist, previous) <= 4, key + ' wrist')
      previous = wrist
    }
  }
  console.log('PASS approach and release at the body')
}
