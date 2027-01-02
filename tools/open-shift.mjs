import assert from 'node:assert/strict'
import { handPath } from '../site/camera.js'
import { phrase, models } from './hand-fixture.mjs'
import { faults, measure } from './anatomy-measure.mjs'
import { wristUse } from './posture-lib.mjs'
const { perform } = await import('../src/hands.ts')
// Two independent stops release into a passage on open bass strings.
// The elbow and palm cross while the right hand plays on. Sample in
// both directions and then seek back to verify the endpoints.
const errors = []
const check = (ok, message) => {
  if (!ok) errors.push(message)
}
for (const spec of models) {
  for (const [from, to] of [
    [2, 9],
    [11, 3],
    [8, 1],
    [1, 12],
  ]) {
    const where = spec.id + ' ' + from + ' to ' + to
    const grip = (fret) => ({
      frets: [null, null, null, fret, fret + 1, null],
      fingers: { 3: 1, 2: 2 },
    })
    const ring = { frets: [0, null, null, null, null, null], fingers: {} }
    const pluck = (string) => ({ type: 'pluck', string })
    const sample = phrase(spec, [
      { at: 0, set: grip(from), actions: [pluck(2)] },
      { at: 500, actions: [pluck(3)] },
      { at: 900, set: ring, actions: [pluck(6)] },
      { at: 1550, actions: [pluck(6)] },
      { at: 2250, set: grip(to), actions: [pluck(3)] },
      { at: 2600 },
    ])
    function at(t) {
      const { o, rows } = sample(t)
      const { fingers, wrist, elbow } = perform(o, rows, 'fret').fret.report
      return { center: fingers.middle[0][2], wrist, elbow, rows }
    }
    const start = at(500),
      end = at(2250)
    const progress = (t) =>
      (at(t).center - start.center) / (end.center - start.center)
    let peak = 0,
      previous
    for (let t = 500; t <= 2250; t += 25) {
      const state = at(t)
      if (previous)
        for (const part of ['wrist', 'elbow']) {
          const speed =
            Math.hypot(...state[part].map((x, i) => x - previous[part][i])) / 25
          peak = Math.max(peak, speed)
        }
      previous = state
    }
    check(progress(980) > 0.88, where + ' waited after releasing a full grip')
    check(progress(1250) > 0.65, where + ' waited for the next grip')
    check(progress(1500) > 0.88, where + ' should arrive during the open notes')
    check(Math.abs(progress(600)) < 0.05, where + ' premature departure')
    check(peak < 1.25, where + ' excessive speed')
    check(
      at(1550).rows.every((r) => !r.finger),
      where + ' clamped the open passage',
    )
    for (const [frame, fret] of [
      [start, from],
      [end, to],
    ]) {
      check(
        frame.rows[3].finger === 'index' && frame.rows[3].fret === fret,
        where + ' lost target',
      )
    }
    assert.deepEqual(at(500).wrist, start.wrist)
    assert.deepEqual(at(2250).wrist, end.wrist)
  }
}

const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const stop = (at, string, fret, finger) => ({
  at,
  set: {
    frets: Array.from({ length: 6 }, (_, i) =>
      i === 6 - string ? fret : null,
    ),
    fingers: finger ? { [string]: finger } : {},
  },
  actions: [{ type: 'pluck', string }],
})

// A line with a retained fingertip cannot leave as early as a chord.
for (const spec of models) {
  for (const [from, to, s] of [
    [9, 1, 4],
    [8, 2, 5],
  ]) {
    const where = spec.id + ' retained note from ' + from
    const sample = phrase(spec, [
      stop(0, s + 1, from + 1, 3),
      stop(155, s, from - 1, 1),
      stop(300, s - 1, from, 2),
      stop(800, 2, 0),
      {
        at: 1720,
        set: {
          frets: [null, null, null, to + 2, to, 0],
          fingers: { 3: 4, 2: 1 },
        },
        actions: [2, 3].map((string) => ({ type: 'pluck', string })),
      },
      { at: 2450 },
    ])
    let peak = 0,
      drift = 0,
      previous,
      held,
      kept = false
    for (let t = 550; t <= 1100; t += 10) {
      const { o, rows } = sample(t)
      const { wrist, fingers } = perform(o, rows, 'fret').fret.report
      if (previous) peak = Math.max(peak, distance(wrist, previous) / 10)
      previous = wrist
      if (o.legato?.some((x) => x.kept)) kept = true
      if (rows.some((r) => r.finger === 'middle' && r.pressure > 0.98)) {
        const tip = fingers.middle.at(-1)
        held ??= tip
        drift = Math.max(drift, distance(tip, held))
      }
    }
    check(held && kept, where + ' lost a held finger')
    check(peak < 1.25, where + ' snapped the wrist')
    check(drift < 0.12, where + ' dragged a loaded pad')
  }
}
// The spare fingers wait over the board while the index plays alone.
// Measure its lean in the plane of the strings. Follow the same hand
// through a change that needs the thumb back behind the neck.
for (const spec of models) {
  for (const [fret, s] of [
    [1, 4],
    [2, 2],
    [2, 3],
    [3, 5],
    [5, 4],
  ]) {
    const f = fret + 3
    const barre = s % 2 === 0
    const next = barre
      ? {
          frets: [f, f + 2, f + 2, f + 1, f, f],
          fingers: { 6: 1, 5: 3, 4: 4, 3: 2, 2: 1, 1: 1 },
        }
      : { frets: [null, null, f + 3, null, f, 0], fingers: { 4: 4, 2: 1 } }
    const sample = phrase(spec, [
      {
        at: 0,
        set: {
          frets: [null, null, 10, 11, null, null],
          fingers: { 4: 1, 3: 2 },
        },
        actions: [{ type: 'pluck', string: 3 }],
      },
      stop(860, 6, 0),
      stop(1950, s, fret, 1),
      stop(2270, 6, 0),
      stop(2440, s, fret, 1),
      stop(2880, 6, 0),
      stop(3170, s + 1, fret, 1),
      stop(3470, 6, 0),
      { at: 4050, set: next, actions: [{ type: 'pluck', string: 2 }] },
      { at: 4600 },
    ])
    const where = spec.id + ' index on ' + s + ' at fret ' + fret
    let peak = 0,
      worst = 0,
      errorsInPose = 0,
      shoulderSpeed = 0,
      settled,
      previous
    for (let t = 750; t <= 4050; t += 10) {
      const { o, rows } = sample(t)
      const pose = perform(o, rows, 'fret').fret
      const { wrist, elbow, fingers, shoulder } = pose.report
      const thumb = fingers.thumb.at(-1)
      const arm = [wrist, elbow, thumb, shoulder]
      if (previous) {
        shoulderSpeed = Math.max(
          shoulderSpeed,
          distance(shoulder, previous[3]) / 10,
        )
        for (const [i, point] of arm.entries())
          peak = Math.max(peak, distance(point, previous[i]) / 10)
      }
      previous = arm
      worst = Math.max(worst, wristUse(pose))
      errorsInPose += faults(measure(pose)).length
      if (t === 1510 || t === 1950) {
        const [, p, , q] = fingers.index
        const lean = Math.abs(Math.atan2(q[2] - p[2], p[0] - q[0]))
        const waiting = t === 1510
        if (!waiting) settled = arm
        // On a sustained reach towards the nut, the forearm comes
        // from behind the neck. The elbow is near wrist height.
        if (fret <= 2)
          check(
            Math.abs(elbow[0] - wrist[0]) < 48 && elbow[1] < wrist[1] - 175,
            where + ' forearm below the hand at ' + t,
          )
        check(
          lean < (waiting ? 0.48 : 0.6),
          where + ' index too oblique at ' + t,
        )
        check(
          thumb[0] < -20 && thumb[0] > -37,
          where + ' thumb support at ' + t,
        )
        check(wrist[0] < 90 && wrist[1] < -30, where + ' low wrist at ' + t)
        check(
          waiting
            ? rows.every((r) => !r.finger)
            : rows[6 - s].finger === 'index' && rows[6 - s].pressure > 0.98,
          where + ' contact at ' + t,
        )
      }
      if (t === 4050) {
        check(
          shoulder[0] > -165,
          where + ' shoulder still raised for next grip',
        )
        check(thumb[0] > -12, where + ' failed to release the thumb')
        check(
          rows.filter((r) => r.finger === 'index' && r.pressure > 0.98)
            .length === (barre ? 3 : 1),
          where + ' missed next grip',
        )
      }
    }
    const { o, rows } = sample(1950)
    const { wrist, elbow, fingers, shoulder } = perform(o, rows, 'fret').fret
      .report
    assert.deepEqual(
      [wrist, elbow, fingers.thumb.at(-1), shoulder],
      settled,
      where + ' on seek',
    )
    check(
      shoulderSpeed < 0.58,
      where + ' shoulder speed ' + shoulderSpeed.toFixed(3),
    )
    check(peak < 1.5, where + ' arm or thumb jump ' + peak.toFixed(2))
    check(worst < 1 && !errorsInPose, where + ' joint limit')
  }
}
assert.deepEqual(errors, [])
console.log('PASS fret changes across open strings')

// The written frets alone cannot distinguish open strings from a
// percussive rake. Keep the hand near the old position for the mute.
for (const spec of models) {
  const held = (fret) => ({
    frets: [null, null, fret, fret + 1, null, null],
    fingers: { 4: 1, 3: 2 },
  })
  const strings = [4, 3, 2, 1]
  for (const actions of [
    strings.map((string) => ({ type: 'dead', string })),
    [
      {
        type: 'strum',
        strings,
        articulations: { 1: 'dead', 2: 'dead', 3: 'dead', 4: 'dead' },
      },
    ],
  ]) {
    const sample = phrase(spec, [
      { at: 0, set: held(3) },
      {
        at: 700,
        set: { frets: [null, null, 0, 0, 0, 0], fingers: {} },
        actions,
      },
      { at: 930, actions },
      {
        at: 1230,
        set: { frets: [0, null, null, null, null, null] },
        actions: [{ type: 'pluck', string: 6 }],
      },
      { at: 2060, set: held(12) },
      { at: 2500 },
    ])
    const center = (t) => {
      const { o, rows } = sample(t)
      return perform(o, rows, 'fret').fret.report.fingers.middle[0][2]
    }
    const start = center(300),
      end = center(2060)
    assert.ok(
      Math.abs(center(930) - start) < 0.15 * Math.abs(end - start),
      'left during muted strokes',
    )
    assert.ok(
      Math.abs(center(2040) - end) < 0.05 * Math.abs(end - start),
      'missed the landing',
    )
  }
}
console.log('PASS muted strokes before a long shift')

// The camera follows the same departure on a seek. Check a passage long
// enough that the old attack-based camera would still be at the first grip.
for (const { scale } of models) {
  const stop = (fret) => ({
    frets: [null, null, null, fret, null, null],
    fingers: fret ? { 3: 1 } : {},
  })
  const passage = (type) =>
    handPath(
      [
        { at: 0, set: stop(10) },
        { at: 725, set: stop(0), actions: [{ type, string: 3 }] },
        { at: 2460, set: stop(2) },
      ],
      4500,
      scale,
    )
  const open = passage('pluck')
  const dead = passage('dead')
  assert.ok(Math.abs(open(1450, 24) - open(2600, 24)) < 24)
  assert.ok(Math.abs(dead(1450, 24) - dead(500, 24)) < 24)
  assert.ok(dead(1450, 24) - open(1450, 24) > 100)
  const afterSlide = (reset) =>
    handPath(
      [
        { at: 0, set: stop(2) },
        { at: 250, set: { slides: { 3: 5 } } },
        { at: 1010, set: { ...stop(13), ...reset } },
      ],
      3200,
      scale,
    )
  const implicit = afterSlide({}),
    explicit = afterSlide({ slides: {} })
  for (const t of [1600, 100, 500, 2000, 3100])
    assert.equal(implicit(t), explicit(t), 'a slide survived the next grip')
}
console.log('PASS fretting close-up follows releases and ends slides')
