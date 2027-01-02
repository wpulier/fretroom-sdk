// A sustained barre and middle finger while the little finger reaches out
// and returns. Moving the grip toward the nut increases the physical span.
import assert from 'node:assert/strict'
import { Vector3 } from 'three/webgpu'
import { models, phrase } from './hand-fixture.mjs'
const { perform } = await import('../src/hands.ts')
const { gripIssue } = await import('../src/grip-fit.ts')
const mm = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))
for (const spec of models)
  for (const fret of [5, 7, 9])
    for (const tempo of [72, 120]) {
      const beat = 60000 / tempo
      const chord = (stretch) => ({
        frets: [fret, null, null, fret + 1, fret, fret + (stretch ? 4 : 0)],
        fingers: { 1: stretch ? 4 : 1, 2: 1, 3: 2, 6: 1 },
      })
      const cues = [false, true, false].map((stretch, i) => ({
        at: i * beat,
        set: chord(stretch),
      }))
      const sample = phrase(spec, [...cues, { at: beat * 3 }])
      const check = (t) => {
        const { o, rows } = sample(t)
        const {
          fret: { report },
        } = perform(o, rows, 'fret')
        const kept = rows.filter(
          (r) => [2, 3, 6].includes(r.string) && r.contact === 'pressed',
        )
        assert.equal(kept.length, 3, 'a held note lifted at ' + t)
        return { wrist: report.wrist, thumb: report.fingers.thumb[3] }
      }
      const times = Array.from(
        { length: 51 },
        (_, i) => beat * (0.2 + i * 0.05),
      )
      const poses = times.map(check)
      const travel = (part) =>
        Math.max(...poses.map((p) => mm(poses[0][part], p[part])))
      const wrist = travel('wrist'),
        thumb = travel('thumb')
      console.log(
        spec.id,
        fret,
        tempo,
        'wrist',
        wrist.toFixed(2),
        'thumb',
        thumb.toFixed(2),
      )
      assert.ok(wrist <= 6 && thumb <= 12, 'held fingers lost their support')
      // A fresh seek cannot depend on the order in which poses were visited.
      const revisit = phrase(spec, [...cues, { at: beat * 3 }])
      for (const i of [46, 19, 4]) {
        const { o, rows } = revisit(times[i])
        const {
          fret: { report },
        } = perform(o, rows, 'fret')
        assert.ok(mm(poses[i].wrist, report.wrist) < 1e-5)
        assert.ok(mm(poses[i].thumb, report.fingers.thumb[3]) < 1e-5)
      }
    }

// Summed weights in a run of full bends can overshoot one by a single
// floating point step. The thumb must stay finite in either direction.
const { candidates, tryGrip } = await import('../src/fingering.ts')
for (const spec of models) {
  if (spec.id === 'electric') {
    const sample = phrase(spec, [
      {
        at: 0,
        set: { frets: [null, null, null, 9, null, null], fingers: { 3: 3 } },
        actions: [{ type: 'pluck', string: 3, player: 'pick' }],
      },
      { at: 400, set: { bends: { 3: 2 } } },
      { at: 760, set: { bends: {} } },
      { at: 1000 },
    ])
    const { o, rows } = sample(410)
    const thumb = () =>
      perform(o, rows, 'fret').report.fret.fingers.thumb.flat()
    const expected = thumb()
    const grip = o.palm.find((h) => h.weight > 0)
    const weight = grip.weight
    for (const sign of [-1, 1]) {
      grip.weight = weight + sign * Number.EPSILON
      assert.ok(
        mm(thumb(), expected) < 1e-5,
        'thumb discontinuity in a full bend',
      )
    }
  }

  // Check the actual skin on an extended reach, including the reverse
  // stretch. A finger on the next string must leave the open wire free.
  for (const [low, high, string, reverse] of [
    [1, 4, 3, false],
    [3, 6, 4, false],
    [4, 7, 2, false],
    [1, 4, 5, true],
  ]) {
    const frets = Array(6).fill(null)
    frets[5 - string] = reverse ? low : high
    frets[6 - string] = reverse ? high : low
    frets[7 - string] = 0
    const step = { instrument: spec.id, frets }
    const grip = candidates(step, spec).find(({ pads }) =>
      pads.every((p) => p.d === (p.fret === low ? 1 : 4)),
    )
    assert.equal(tryGrip(step, grip, spec), '', spec.id + ' ' + frets)
  }

  // The next fretted position can be several notes away. The open
  // string in between needs clearance as soon as it is struck.
  for (const [s, open, fret, beat] of [
    [2, 1, 1, 138],
    [2, 3, 2, 216],
    [3, 1, 2, 216],
    [4, 3, 3, 479],
  ]) {
    const note = (i, string, f, finger) => {
      const frets = Array(6).fill(null)
      frets[6 - string] = f
      return {
        at: i * beat,
        set: { frets, fingers: finger ? { [string]: finger } : {} },
        actions: [{ type: 'pluck', string }],
      }
    }
    const sample = phrase(spec, [
      note(0, s, fret + 2, 3),
      note(1, s, fret, 1),
      note(2, open, 0),
      note(3, fret === 1 ? s : s - 1, fret + 1, 2),
      { at: 4 * beat },
    ])
    for (const t of [2 * beat, 2 * beat + 27, 3 * beat])
      assert.equal(
        gripIssue(sample(t).o),
        '',
        `${spec.id} string ${s} to open ${open} at ${t} ms`,
      )
  }

  // Ascend and descend with each fretting finger over an open bass.
  // Check the string under the pad as well as the one being stopped.
  for (const [s, beat] of [
    [1, 145],
    [2, 345],
  ]) {
    const cues = [1, 2, 3, 4, 3, 2, 1].map((finger, i) => {
      const frets = Array(6).fill(null)
      frets[5 - s] = 0
      frets[6 - s] = 3 + finger
      return {
        at: i * beat,
        set: { frets, fingers: { [s]: finger } },
        actions: [
          { type: 'pluck', string: s, player: 'index' },
          { type: 'pluck', string: s + 1, player: 'thumb' },
        ],
      }
    })
    const sample = phrase(spec, [...cues, { at: cues.length * beat }])
    for (const { at } of cues)
      assert.equal(
        gripIssue(sample(at).o),
        '',
        `${spec.id} open bass ${s + 1} at ${at} ms`,
      )
  }

  // A clean isolated grip can still go wrong when sharing a position.
  // Hold the index next to an open string and alternate two other fingers.
  // Check the silhouette in the plane of the fretboard. A fingertip can
  // reach the right wire with the wrist folded almost sideways.
  for (const [string, low, stretch] of [
    [2, 1, 3],
    [3, 1, 3],
    [2, 2, 3],
    [2, 3, 3],
    [3, 3, 3],
    [4, 1, 3],
    [4, 4, 3],
    [2, 5, 3],
    [2, 1, 2],
  ])
    for (const reverse of [false, true]) {
      const beat = reverse ? 460 : 260
      const high = low + stretch
      const reach = reverse ? [0, low + 1, high] : [high, low + 1, 0]
      const cues = reach.map((fret, i) => {
        const frets = Array(6).fill(null)
        frets[5 - string] = fret
        frets[6 - string] = low
        frets[7 - string] = 0
        return {
          at: i * beat,
          set: {
            frets,
            fingers: {
              [string]: 1,
              ...(fret && { [string + 1]: fret === high ? 4 : 2 }),
            },
          },
        }
      })
      const sample = phrase(spec, [...cues, { at: beat * 3 }])
      const wrist = []
      for (const { at, set } of cues) {
        const { o, rows } = sample(at)
        const where = [spec.id, string, low, stretch, reverse, at].join(' ')
        assert.equal(gripIssue(o), '', where)
        const { report } = perform(o, rows, 'fret').fret
        wrist.push(report.wrist)
        if (set.frets[5 - string] !== high) continue
        const [a, b, c, tip] = report.fingers.pinky.map(
          (v) => new Vector3(...v),
        )
        const fold = b.clone().sub(a).angleTo(c.sub(b))
        assert.ok(fold > Math.PI / 12, 'locked little finger ' + where)
        const lean = Math.atan2(Math.abs(a.z - tip.z), a.x - tip.x)
        assert.ok(lean < Math.PI / 6, 'little finger reaches sideways ' + where)
      }
      assert.ok(mm(wrist[0], wrist[2]) < 40, 'wrist swings under the neck')
    }
}

// A ring finger bends the high E and releases it over the same thumb.
// Measure the entire excursion. Endpoints alone miss a sliding brace.
for (const spec of models)
  for (const fret of [10, 11, 14]) {
    const name = spec.id + ' bend at fret ' + fret
    const note = (at, finger) => ({
      at,
      set: {
        frets: [null, null, null, null, null, fret + finger - 3],
        fingers: { 1: finger },
        bends: {},
      },
      actions: [{ type: 'pluck', string: 1, player: 'pick' }],
    })
    const sample = phrase(spec, [
      note(0, 1),
      note(450, 3),
      { at: 820, set: { bends: { 1: 2 } } },
      { at: 1120, set: { bends: {} } },
      note(1280, 1),
      { at: 1700 },
    ])
    const positions = []
    let travel = 0
    for (let t = 570; t <= 1100; t += 5) {
      const { o, rows } = sample(t)
      const row = rows.find((r) => r.string === 1)
      assert.equal(row.contact, 'pressed', name + ' lost contact at ' + t)
      if (t === 820) assert.ok(Math.abs(row.offset) > 1, name + ' missing bend')
      const tip = perform(o, rows, 'fret').fret.report.fingers.thumb[3]
      for (const prior of positions) travel = Math.max(travel, mm(prior, tip))
      positions.push(tip)
    }
    assert.ok(travel < 2, name + ' thumb moved ' + travel.toFixed(2) + ' mm')
  }
