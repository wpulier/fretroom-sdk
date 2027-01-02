// Measure the finished waveform through the same sampler and mixer as the
// studio. No score pitch, sample metadata or scheduled detune enters the meter.
import assert from 'node:assert/strict'
import { studio } from './audio-render.mjs'

function pitch(data, ms, window = 60) {
  const n = 48 * window
  const start = 48 * ms - n / 2
  const frames = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
  const signal = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const j = 2 * (start + i)
    signal[i] = (frames[j] + frames[j + 1]) * (1 - Math.cos(2 * Math.PI * i / n)) / 4
  }
  // Find the strongest partial in a wide band first. These deliberately
  // chosen positions have a strong fundamental. An octave error must fail.
  const power = (hz) => {
    const c = 2 * Math.cos(2 * Math.PI * hz / 48000)
    let a = 0, b = 0
    for (let i = 0; i < n; i++) {
      const y = signal[i] + c * a - b
      b = a
      a = y
    }
    return a * a + b * b - c * a * b
  }
  let peak = 0, best = 0
  for (let hz = 64; hz <= 1200; hz += 2) {
    const p = power(hz)
    if (p > best) {
      best = p
      peak = hz
    }
  }
  assert.ok(best > (n * 0.00005) ** 2, 'Missing signal at ' + ms)
  const left = Math.log(power(peak - 1)), right = Math.log(power(peak + 1))
  return peak + (left - right) / (2 * (left + right - 2 * Math.log(best)))
}

function cents(data, ms, midi, window) {
  const hz = pitch(data, ms, window)
  return 1200 * Math.log2(hz / 440) - (midi - 69) * 100
}

function settled(data, times, midi, tolerance, window) {
  const errors = times.map(t => cents(data, t, midi, window))
  const worst = Math.max(...errors.map(Math.abs))
  assert.ok(worst <= tolerance,
    'MIDI ' + midi + ' deviates by ' + worst.toFixed(1) + ' cents at ' +
    times[errors.findIndex(e => Math.abs(e) === worst)] + ' ms')
  return worst.toFixed(1)
}

const lab = await studio()
try {
  const render = async (note, duration, instrument = 'electric', capo = 0) => {
    const { report, data } = await lab.render({
      kind: 'tab', instrument, style: 'pick', bpm: 120, capo,
      events: [{ duration, notes: [{ string: 2, fret: 5, ...note }] }],
    })
    assert.equal(report.voices.length, 1)
    assert.equal(report.durationMs, duration * 500)
    return data
  }
  // Check the finished sound. A wound string's second partial can carry
  // more energy than the note itself, even with perfect sample tuning.
  const relative = (data, ms, midi, multiple) => {
    const x = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
    const hz = 440 * 2 ** ((midi - 69) / 12)
    const amplitude = (factor) => {
      const step = 2 * Math.PI * hz * factor / 48000
      let a = 0, b = 0
      for (let i = 0; i < 4800; i++) {
        const j = (ms * 48 + i - 2400) * 2
        const y = (x[j] + x[j + 1]) * (1 - Math.cos(i * 2 * Math.PI / 4800))
        a += Math.cos(step * i) * y
        b += Math.sin(step * i) * y
      }
      return Math.hypot(a, b)
    }
    return 20 * Math.log10(amplitude(multiple) / amplitude(1))
  }
  for (const [string, fret, slideTo, target] of [
    [4, 4, 6, 56], [4, 2, 7, 57], [5, 3, 5, 50],
  ]) {
    const data = await render({ string, fret, slideTo, velocity: 0.8 }, 4)
    const times = [550, 730, 850, 1040, 1230]
    settled(data, times, target, 12, 110)
    const levels = times.map(t => relative(data, t, target, 2))
    console.log('Wound slide, string', string, 'octave dB', levels.map(v => v.toFixed(1)))
    assert.ok(Math.max(...levels) < -3 && Math.min(...levels) > -35)
  }
  // Keep a clear attack on the plain strings while the strongest
  // high partial yields to the sustain. Inspect several positions.
  for (const [string, fret, midi] of [[1, 9, 73], [2, 14, 73], [1, 5, 69]]) {
    const data = await render({ string, fret, velocity: 0.88 }, 3)
    const levels = [80, 350, 600].map(t => relative(data, t, midi, 3))
    console.log('Plain string', string, 'third partial dB', levels.map(v => v.toFixed(1)))
    assert.ok(levels[0] > -36 && Math.max(...levels.slice(1)) < -11)
  }
  const slide = await render({ slideTo: 9 }, 4)
  settled(slide, [65], 64, 10)
  assert.ok(cents(slide, 210, 64) > 70 && cents(slide, 210, 64) < 330)
  const slideError = settled(slide, [350, 460, 710, 1100, 1500], 68, 7)
  // Check both a subtle scale error and a wrong octave.
  for (const wrong of [67.8, 56])
    assert.throws(() => settled(slide, [710], wrong, 7), /deviates/)
  assert.throws(() => pitch(Buffer.alloc(slide.length), 710), /Missing signal/)
  // A computed onset just before a render quantum can round up to
  // the next sample. Exercise both a rounding error and a fractional
  // sample offset. A lost detune curve leaves the pluck four frets low.
  const starts = [319.99999999999994, 1599.99]
  const edge = await lab.render({
    kind: 'events', instrument: 'electric', style: 'pick', timebase: 'ms',
    events: starts.map(at => ({
      at, duration: 1000, notes: [{ string: 2, fret: 5, slideTo: 9 }],
    })),
  })
  assert.deepEqual(edge.report.voices.map(v => v.at), starts)
  settled(edge.data, [810, 1010, 2090, 2290], 68, 8)
  console.log('Slides at fractional sample boundaries passed')
  const down = await render({ slideTo: 1 }, 1, 'electric', 2)
  settled(down, [335, 410], 62, 9)
  console.log('Slide arrival and hold, maximum deviation', slideError, 'cents')
  for (const bend of [1, 2]) {
    const data = await render({ bend, vibrato: true }, 2)
    settled(data, [65], 64, 10)
    const held = Array.from({ length: 48 }, (_, i) => cents(data, 490 + 10 * i, 64 + bend))
    const low = Math.min(...held), high = Math.max(...held)
    console.log('Bent vibrato range relative to target', low.toFixed(1), high.toFixed(1), 'cents')
    assert.ok(low > -24 && low < -7 && high >= -5 && high < 6 && high - low >= 9)
    assert.ok(held.filter(x => Math.abs(x) < 6).length >= 22)
  }
  // The same pitch on two different strings must agree even when the
  // score requests a different tuning. No retuning of the recording bank.
  const { data: retuned } = await lab.render({
    kind: 'tab', instrument: 'electric', style: 'pick', bpm: 120,
    tuning: [39, 44, 49, 54, 58, 63],
    events: [
      { duration: 2, notes: [{ string: 1, fret: 0 }] },
      { duration: 2, notes: [{ string: 2, fret: 5 }] },
    ],
  })
  settled(retuned, [290, 610, 1290, 1610], 63, 7, 140)
  console.log('Retuned open and fretted unison passed')
  const steel = await render({ string: 6, fret: 14, velocity: 0.75 }, 3, 'acoustic')
  const steelError = settled(steel, [150, 300, 600, 900], 54, 8, 240)
  console.log('Steel string 6 fret 14, maximum deviation', steelError, 'cents')
} finally {
  await lab.close()
}
