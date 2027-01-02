import { studio } from './audio-render.mjs'
import assert from 'node:assert/strict'
const engine = await studio()
const afloat = ({ data }) =>
  new Float32Array(data.buffer, data.byteOffset, data.length / 4)
function db(v) {
  return 20 * Math.log10(Math.max(1e-12, v))
}
function norm(x) {
  return Math.sqrt(x.reduce((sum, v) => sum + v * v, 0))
}
function bass(x, ms) {
  let a = 0,
    b = 0
  for (let i = 0; i < 4800; i++) {
    const p = (2 * Math.PI * i) / 48000
    const y = x[2 * (ms * 48 + i)] * (1 - Math.cos(10 * p))
    a += y * Math.cos(82.407 * p)
    b += y * Math.sin(82.407 * p)
  }
  return Math.hypot(a, b)
}
const loss = (x) => db(bass(x, 350) / bass(x, 600))
const example = (instrument, duration) => ({
  kind: 'tab',
  bpm: 120,
  style: 'fingerstyle',
  instrument,
  events: [
    { duration: 1, notes: [{ string: 6, fret: 0, duration }] },
    { duration: 1, notes: [{ string: 1, fret: 0 }] },
  ],
})
try {
  for (const kind of ['acoustic', 'electric']) {
    const exercise = example(kind)
    const results = {}
    for (const trial of ['A', 'B', 'C', 'D', 'Samples', 'Physical']) {
      const x = afloat(await engine.render(exercise, trial))
      const hold = afloat(await engine.render(example(kind, 2), trial))
      assert.ok(
        x.every((y) => Number.isFinite(y) && Math.abs(y) < 1) && norm(x) > 1,
      )
      const error = Math.abs(loss(x) - loss(hold))
      results[trial] = [loss(x), error].map((v) => +v.toFixed(2))
      assert.ok(
        trial === 'A' || trial === 'B' ? error > 8 : error <= 3,
        JSON.stringify(results),
      )
    }
    console.log(
      kind,
      '[bass loss dB, difference from written hold dB]',
      results,
    )
  }
  const chord = {
    kind: 'tab',
    instrument: 'electric',
    bpm: 120,
    style: 'fingerstyle',
    events: [
      {
        duration: 1,
        notes: [
          { string: 6, fret: 0, velocity: 0.9 },
          { string: 2, fret: 0, velocity: 0.9 },
        ],
      },
    ],
  }
  for (const trial of ['A', 'D']) {
    const mix = afloat(await engine.render(chord, trial))
    const attackMs = mix.findIndex((v) => Math.abs(v) > 1e-6) / 96
    assert.ok(
      attackMs >= 0 && attackMs < 2,
      trial + ' delayed electric attack ' + attackMs + ' ms',
    )
    const bass = afloat(await engine.render(chord, trial, { string: 6 }))
    const lead = afloat(await engine.render(chord, trial, { string: 2 }))
    const delta = db(norm(mix.map((v, i) => v - bass[i] - lead[i])) / norm(mix))
    console.log(trial, 'electric interaction dB', delta.toFixed(1))
    assert.ok(trial === 'A' ? delta < -90 : delta > -60)
  }
  const raw = example('acoustic')
  const capture = await engine.render(raw, 'D', { live: true })
  assert.equal(capture.report.live.gaps, 0)
  assert.equal(
    capture.report.live.scheduled.length,
    capture.report.voices.length,
  )
  assert.ok(
    capture.report.live.scheduled.every(
      (v) => v.leadMs > 0 && Math.abs(v.errorMs) < 0.1,
    ),
  )
  const live = afloat(capture)
  const offline = afloat(await engine.render(raw))
  const ratio = db(norm(live) / norm(offline))
  console.log(
    'live vs offline dB',
    ratio.toFixed(2),
    'bass',
    loss(live).toFixed(2),
  )
  assert.ok(Math.abs(ratio) < 0.5 && Math.abs(loss(live) - loss(offline)) < 0.5)
  const { report } = await engine.render({
    ...raw,
    events: [0.34, 0.8, 1].map((velocity) => ({
      duration: 1,
      notes: [{ string: 2, fret: 0, velocity, player: 'pick' }],
    })),
    style: 'pick',
  })
  assert.equal(new Set(report.voices.map((n) => n.sample)).size, 3)
  // A cached index and a partial offline bank must still produce a note.
  await engine.page.route('**/acoustic-2-0-hard.mp3', (route) => route.abort())
  const fallback = await engine.render({
    ...raw,
    style: 'pick',
    events: [
      {
        duration: 1,
        notes: [{ string: 2, fret: 0, velocity: 1, player: 'pick' }],
      },
    ],
  })
  assert.equal(fallback.report.voices[0].sample, 'acoustic-2-0.mp3')
  assert.ok(norm(afloat(fallback)) > 1)
  // Equal written velocities and two upstrokes in each group. The first
  // turns at a melodic high point, the second is a passing note. Test what
  // comes out of the amp, including unloading before a shift and the final
  // hold. A fixed down/up accent or an identical gate on every note fails.
  for (const base of [3, 7, 12]) {
    const run = await engine.render({
      kind: 'tab', instrument: 'electric', style: 'pick', bpm: 120,
      events: [0, 3, 2, 1, 0, 3, 2, 1, 0].map((offset, i) => ({
        duration: i === 8 ? 1 : 0.42,
        notes: [{ string: 2, fret: base + offset, player: 'pick', velocity: 0.82 }],
      })),
    })
    const x = afloat(run)
    const notes = run.report.voices
    assert.equal(notes.length, 9)
    const level = (i, ms) => {
      const first = 96 * (Math.round(notes[i].at) + ms)
      return db(norm(x.subarray(first, first + 96 * 25)))
    }
    for (const i of [1, 5]) {
      assert.equal(notes[i].direction, 'up')
      assert.equal(notes[i + 2].direction, 'up')
      assert.ok(level(i, 8) > level(i + 2, 8) + 3)
      assert.ok(level(i, 8) > level(i, 185) + 6)
    }
    assert.ok(level(8, 185) > level(8, 8) - 6)
  }
  console.log('PASS picked turns, passing notes and held landings across three registers')
  const drill = {
    kind: 'tab', instrument: 'electric', style: 'pick', bpm: 128,
    events: Array.from({ length: 4 }, () => ({
      duration: 1, notes: [{ string: 1, fret: 8, velocity: 0.82 }],
    })),
  }
  const repeated = await engine.render(drill)
  const names = repeated.report.voices.map((v) => v.sample)
  assert.equal(new Set(names).size, 3)
  assert.equal(names[0], names[3])
  // Check the finished waveform as well as the recording index. A player
  // that preloaded all three and always struck the first file must fail.
  function contact(render, index) {
    const at = Math.round(render.report.voices[index].at * 48)
    return afloat(render).slice(2 * at, 2 * (at + 4800))
  }
  const first = contact(repeated, 0)
  for (const i of [1, 2]) {
    const next = contact(repeated, i)
    const dot = first.reduce((s, x, j) => s + x * next[j], 0)
    assert.ok(Math.abs(dot) / (norm(first) * norm(next)) < 0.97)
  }
  await engine.page.route('**/electric-1-8-middle.mp3', (r) => r.abort())
  const partial = await engine.render(drill)
  assert.deepEqual(partial.report.voices.map((v) => v.sample),
    [names[0], names[0], names[2], names[0]])
  for (let i = 0; i < 4; ++i) assert.ok(norm(contact(partial, i)) > 0.1)
  console.log('PASS sample switching, shared clock and offline fallback')
} finally {
  await engine.close()
}
