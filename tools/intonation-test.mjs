// Scan the finished mixer. A sum over harmonics can hide a drifting
// fundamental, particularly near an acoustic body resonance.
import { studio } from './audio-render.mjs'
import assert from 'node:assert/strict'
const pitchError = (pcm, at, hz) => {
  const size = 7680
  const x = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    const k = 2 * (Math.round(at * 48) - size / 2 + i)
    x[i] =
      ((pcm[k] + pcm[k + 1]) * (1 - Math.cos((2 * Math.PI * i) / size))) / 4
  }
  function magnitude(f) {
    const coeff = 2 * Math.cos((2 * Math.PI * f) / 48000)
    let a = 0,
      b = 0
    for (let i = 0; i < size; i++) {
      const c = x[i] + coeff * a - b
      b = a
      a = c
    }
    return Math.sqrt(Math.max(0, a * a + b * b - coeff * a * b))
  }
  let frequency = 0,
    best = 0
  for (let f = Math.floor(hz * 0.92); f <= Math.ceil(hz * 1.08); f++) {
    const p = magnitude(f)
    if (p > best) {
      frequency = f
      best = p
    }
  }
  assert.ok(best > 0.025, 'No measurable root at ' + at)
  const [a, b, c] = [-1, 0, 1].map((k) => Math.log(magnitude(frequency + k)))
  return 1200 * Math.log2((frequency + (0.5 * (a - c)) / (a + c - 2 * b)) / hz)
}
const engine = await studio()
try {
  for (const instrument of ['acoustic', 'electric']) {
    const stops = [0, 3, 4, 7, 10, 14, 17, 20]
    const events = Array.from({ length: 6 }, (_, i) => i + 1).flatMap(
      (string) =>
        stops.map((fret) => ({
          duration: 1.25,
          notes: [{ string, fret, velocity: 0.83, player: 'pick' }],
        })),
    )
    const { data, report } = await engine.render({
      kind: 'tab',
      bpm: 100,
      instrument,
      style: 'pick',
      events,
    })
    const pcm = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
    assert.equal(report.voices.length, events.length)
    assert.ok(pcm.every((y) => Number.isFinite(y) && Math.abs(y) < 1))
    const errors = report.voices
      .flatMap((v, i) => {
        const { string, fret } = events[i].notes[0]
        assert.equal(v.at, i * 750)
        assert.deepEqual([v.s, v.f], [string, fret])
        if (fret > 15)
          assert.ok(
            v.sample.startsWith(instrument + '-' + string + '-' + fret + '-'),
          )
        const midi = [0, 64, 59, 55, 50, 45, 40][string] + fret
        return [155, 310, 475, 600].map((t) => {
          const error = Math.abs(
            pitchError(pcm, v.at + t, 440 * 2 ** ((midi - 69) / 12)),
          )
          if (error > 10) console.log(v.sample, t, error)
          return error
        })
      })
      .sort((a, b) => a - b)
    const percentile = (p) => errors[Math.ceil(p * errors.length) - 1]
    console.log(
      instrument,
      errors.length,
      'root windows, median/p95/worst cents',
      [0.5, 0.95, 1].map((p) => percentile(p).toFixed(2)),
    )
    assert.ok(
      percentile(0.5) <= 5 && percentile(0.95) <= 10 && percentile(1) <= 20,
    )
  }
  // A single long pitch estimate can disguise a very audible pitch wobble
  // when two planes of vibration cancel. Exercise every returning attack
  // on a fresh score clock, through the shared amplifier and room.
  const deviations = []
  const poles = []
  for (let string = 1; string <= 6; string++) {
    const events = Array.from({ length: 69 }, (_, i) => ({
      duration: 1.2,
      notes: [{ string, fret: Math.floor(i / 3), player: 'pick', velocity: 0.83 }],
    }))
    const { data, report } = await engine.render({
      kind: 'tab', instrument: 'electric', bpm: 100, style: 'pick', events,
    })
    const output = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
    assert.equal(report.voices.length, events.length)
    assert.equal(new Set(report.voices.map((v) => v.sample)).size, 69)
    assert.ok(output.every((y) => Number.isFinite(y) && Math.abs(y) < 1))
    const peaks = [], levels = []
    for (const [i, voice] of report.voices.entries()) {
      const fret = Math.floor(i / 3)
      const midi = [0, 64, 59, 55, 50, 45, 40][string] + fret
      assert.equal(voice.sample, 'electric-' + string + '-' + fret + '-' +
        ['pickup', 'middle', 'bridge'][i % 3] + '.mp3')
      assert.ok(Math.abs(voice.at - i * 720) < 0.001)
      // Measure the first third of a second after amplification. Use
      // both channels so a wide room cannot masquerade as a quiet pick.
      const start = Math.round(voice.at * 48) * 2
      let peak = 0, square = 0
      for (const x of output.subarray(start, start + 32000)) {
        peak = Math.max(peak, Math.abs(x))
        square += x * x
      }
      peaks.push(20 * Math.log10(peak))
      levels.push(10 * Math.log10(square / 32000))
      for (const ms of [145, 320, 530]) {
        const error = Math.abs(pitchError(output, voice.at + ms, 440 * 2 ** ((midi - 69) / 12)))
        deviations.push(error)
        assert.ok(error < 12, voice.sample + ' at ' + ms + ' ms drifts ' + error.toFixed(2) + ' cents')
      }
    }
    const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]
    poles.push({ peak: median(peaks), rms: median(levels) })
    assert.ok(peaks.at(-8) - peaks[7] > 3, 'Flattened contacts on string ' + string)
  }
  const peaks = poles.map((p) => p.peak)
  const spread = Math.max(...peaks) - Math.min(...peaks)
  const weight = poles[5].rms - poles[0].rms
  console.log('Electric median peak spread and low E body advantage in dB',
    spread.toFixed(2), weight.toFixed(2))
  assert.ok(spread < 2 && weight > 1 && weight < 5)
  deviations.sort((a, b) => a - b)
  console.log('All electric positions and alternate strikes,', deviations.length,
    'windows, median/p95/worst cents', [0.5, 0.95, 1].map((p) =>
      deviations[Math.ceil(p * deviations.length) - 1].toFixed(2)))
} finally {
  await engine.close()
}
