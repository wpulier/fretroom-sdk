// No browser, speakers or rendering device. Compare fixed contact targets,
// actual limb lengths and analytic response at arbitrary scrub positions.
import assert from 'node:assert/strict'
import { specs, phrase } from './hand-fixture.mjs'
const { planFingerings } = await import('../src/fingering.ts')
const { score } = await import('../src/score.ts')
const { initial, patchState } = await import('../src/program.ts')
import { sweepAt, excitation, padLoad } from '../src/touch.ts'
import { stringsAt } from '../src/performance.ts'
const { perform } = await import('../src/hands.ts')
const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))
const mixed = [
  [null, 3, 2, 0, 1, 0],
  [null, null, null, 3, null, null],
  [0, 0, 0, 0, 0, 0],
  [null, 0, 2, 2, 1, 0],
  [null, null, null, null, 1, null],
  [1, 3, 3, 2, 1, 1],
  [null, null, null, 0, null, null],
  [null, null, null, 7, null, null],
  [null, 3, 2, 0, 1, 0],
].map((frets, i) => ({
  at: 650 * i,
  set: { frets },
  actions: [{ type: 'strum', spread: 21 }],
}))
for (const n of [0, 0.1, 0.5, 1])
  for (const g of [0, 0.5, 1, 2])
    for (const up of [true, false]) {
      const t = Array.from({ length: 6 }, (_, i) =>
        sweepAt(i, 6, 24, up, { gravity: g, sweep: n }),
      )
      assert.equal(t[0], 0)
      assert.equal(t[5], 120)
      for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1])
      if (g * n) assert.equal(t[2] > 48, !up)
      else assert.equal(t[2], 48)
    }
assert.throws(() => planFingerings([{ frets: [1, 2, 3, 4, 5, 6] }]))
assert.throws(() =>
  planFingerings([{ frets: [1, 3, 3, 0, 1, 1], fingers: { 6: 1, 1: 1 } }]),
)
assert.throws(() => planFingerings([{ frets: [0, 1, 2, 3, 4, 3.5] }]))
assert.deepEqual(planFingerings([{ frets: [1, 3, 3, 2, 1, 1] }])[0], {
  6: 1,
  5: 3,
  4: 4,
  3: 2,
  2: 1,
  1: 1,
})
const progression = [
  [null, 3, 2, 0, 1, 0],
  [null, 0, 2, 2, 1, 0],
].map((frets) => ({ frets }))
const ca = planFingerings(progression)
assert.equal(ca[0][2], ca[1][2])
assert.equal(ca[0][4], ca[1][4])
const scale = [5, 7, 8, 7, 5].map((fret) => ({
  frets: [null, null, null, fret, null, null],
}))
const ids = planFingerings(scale).map((x) => x[3])
assert.ok(
  ids[0] < ids[1] && ids[1] < ids[2] && ids[2] > ids[3] && ids[3] > ids[4],
)
const touch = { kind: 'acoustic', string: 3, hz: 220, velocity: 0.9, fret: 2 }
assert.ok(
  excitation(touch).cutoff > excitation({ ...touch, player: 'thumb' }).cutoff,
)
assert.ok(
  excitation(touch).amplitude >
    excitation({ ...touch, velocity: 0.5 }).amplitude,
)
assert.ok(excitation({ ...touch, damping: 30 }).decay < excitation(touch).decay)
for (const gravity of [-0.1, NaN, 3])
  assert.throws(() => patchState(initial(), { physics: { gravity } }, specs))
for (const support of [-1, Infinity, 1.01])
  assert.throws(() =>
    patchState(initial(), { rig: { body: { support } } }, specs),
  )
for (const spec of Object.values(specs)) {
  const base = patchState(
    initial(),
    { instrument: spec.id, hands: 'both' },
    specs,
  )
  const touchCue = (at, lift, pressure, pluck = false) => ({
    at,
    set: {
      rig: { fret: { fingers: { index: { lift, pressure } } } },
      ...(!at
        ? { frets: [null, null, null, 5, null, null], fingers: { 3: 1 } }
        : {}),
    },
    actions: pluck ? [{ type: 'pluck', string: 3 }] : [],
  })
  const pressure = score(
    base,
    [
      touchCue(0, 10, 0, true),
      touchCue(200, 0, 0),
      touchCue(300, 0, 1, true),
      touchCue(410, 0, 1),
      touchCue(510, 0, 0),
      touchCue(680, 0, 1),
      { at: 800 },
    ],
    specs,
  )
  assert.equal(pressure.voices[0].recording, 0)
  assert.ok(Math.abs(pressure.voices[0].end - 198) < 0.3)
  assert.ok(Math.abs(pressure.voices[1].end - 438) < 0.3)
  assert.ok(pressure.gestures(700).strokes.every((s) => s.ended))
  const onset = score(
    base,
    [
      {
        at: 0,
        set: { frets: [1, 3, 3, 2, 1, 1], physics: { sweep: 1 } },
        actions: [{ type: 'strum', spread: 24 }],
      },
      { at: 800 },
    ],
    specs,
  )
  const load = phrase(spec, [
    {
      at: 0,
      set: { frets: [1, 3, 3, 2, 1, 1], physics: { sweep: 1 } },
      actions: [{ type: 'strum', spread: 24 }],
    },
    { at: 800 },
  ])
  for (const [i, v] of onset.voices.entries()) {
    assert.equal(v.at, sweepAt(i, 6, 24, false, { sweep: 1 }))
    const { o, rows } = load(v.at)
    const p = perform(o, rows, 'both').report
    assert.ok(Math.abs(p.plectrum[0] - rows[6 - v.s].pick[0]) < 0.001)
  }
  const sample = load(47)
  const get = (gravity, inertia, mass = 1) => {
    const o = {
      ...sample.o,
      physics: { gravity, inertia, sweep: 1 },
      rig: { body: { mass } },
    }
    return perform(o, stringsAt(o), 'both').report
  }
  const a = get(1, 1),
    b = get(0, 0),
    c = get(1, 0),
    heavy = get(1, 1, 1.6)
  assert.deepEqual(a, get(1, 1))
  assert.equal(b.fret.supportTorque, 0)
  assert.ok(
    a.pick.supportTorque > 0 && heavy.pick.supportTorque > a.pick.supportTorque,
  )
  assert.deepEqual(a.plectrum, c.plectrum)
  assert.ok(dist(a.plectrum, b.plectrum) > 0.03)
  assert.ok(dist(a.pick.elbow, c.pick.elbow) > 0.3)
  assert.ok(dist(b.pick.elbow, c.pick.elbow) > 1)
  for (const report of [a, b, c, heavy])
    for (const h of [report.pick, report.fret]) {
      assert.ok(Math.abs(dist(h.elbow, h.wrist) - 254) < 0.001)
      assert.ok(Math.abs(dist(h.shoulder, h.elbow) - 308) < 0.001)
    }
  let prev,
    peak = 0
  const take = phrase(spec, mixed)
  for (let ms = 0; ms <= 5200; ms += 2) {
    const { o, rows } = take(ms)
    const f = perform(o, rows, 'both').report
    const points = [f.fret, f.pick].flatMap((h) => [
      h.elbow,
      h.wrist,
      ...Object.values(h.fingers).map((d) => d[3]),
    ])
    if (prev)
      for (let i = 0; i < points.length; i++)
        peak = Math.max(peak, dist(prev[i], points[i]) / 2)
    prev = points
  }
  console.log(
    spec.id,
    'mixed chord, open, single note and barre transitions',
    peak.toFixed(3),
    'm/s peak',
  )
  assert.ok(peak < 1.5)
}
const control = (pressure) =>
  padLoad('ring', { fret: { fingers: { ring: { pressure } } } })
assert.equal(control(0).contact, 'touch')
assert.equal(control(1).contact, 'pressed')
assert.ok(control(0.5).compression > control(1).compression * 0.5)
console.log(
  'Fingering paths, gravity, speed, pressure, support, contact and deterministic scrubbing passed',
)
