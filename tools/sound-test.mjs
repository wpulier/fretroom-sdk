// Plays the songs through the real scheduler and mixer, without a loudspeaker, and
// measures what comes out. ROOT=folder checks another version of the source.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { stripTypeScriptTypes } from 'node:module'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'

const root = process.env.ROOT ?? '.'
const three = '/node_modules/three/'
const imports = {
  three: three + 'build/three.module.js',
  'three/webgpu': three + 'build/three.webgpu.js',
  'three/tsl': three + 'build/three.tsl.js',
  'three/addons/': three + 'examples/jsm/',
  'three-mesh-bvh': '/node_modules/three-mesh-bvh/build/index.module.js',
}
const script = (response, text) => {
  response.setHeader('content-type', 'text/javascript')
  response.end(text)
}
const server = createServer((request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0])
  if (path === '/') {
    response.setHeader('content-type', 'text/html')
    return response.end(
      `<script type="importmap">${JSON.stringify({ imports })}</script>`,
    )
  }
  const file = join(path.startsWith('/node_modules/') ? '.' : root, path)
  if (!existsSync(file)) {
    response.statusCode = 404
    return response.end()
  }
  const data = readFileSync(file)
  const imported = request.headers['sec-fetch-dest'] === 'script'
  const type = extname(file)
  if (type === '.ts')
    script(response, stripTypeScriptTypes(data + '', { mode: 'transform' }))
  else if (type === '.js' || type === '.mjs') script(response, data)
  else if (imported && type === '.json')
    script(response, 'export default ' + data)
  else if (imported)
    script(
      response,
      `export default "data:application/octet-stream;base64,${data.toString('base64')}"`,
    )
  else {
    if (type === '.json') response.setHeader('content-type', 'application/json')
    response.end(data)
  }
}).listen(0, '127.0.0.1')
await new Promise((ready) => server.on('listening', ready))

const browser = await chromium.launch({
  ...(process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' }),
  args: ['--mute-audio'],
})
const failures = []
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${server.address().port}/`)
  await page.evaluate(async () => {
    const [
      { Sound },
      { score, scheduleAudio },
      { initial, patchState },
      { planFingerings },
      { planPicking },
      { songs },
      { line, scales },
    ] = await Promise.all(
      [
        'src/sound.ts',
        'src/score.ts',
        'src/program.ts',
        'src/fingering.ts',
        'src/touch.ts',
        'examples/songs/songs.js',
        'examples/songs/practice.js',
      ].map((file) => import('/' + file)),
    )
    const read = async (file) => (await fetch('/public/' + file)).json()
    const specs = {
      acoustic: await read('models/acoustic.json'),
      electric: await read('models/electric.json'),
    }
    const index = await read('audio/index.json')
    const rate = 48000
    const lead = 0.05
    window.pieces = [...songs.map((s) => s.id), 'scale']
    window.index = index
    // A warmed recording can be decoded on a different context. Starting
    // the electric room after the clock starts can swallow the first stroke.
    window.roomSetup = async (kind, warm) => {
      const ctx = new OfflineAudioContext(1, 1, rate)
      const sound = new Sound(index, () => {}, '/public')
      let rooms = 0
      const create = ctx.createConvolver.bind(ctx)
      ctx.createConvolver = () => {
        rooms++
        return create()
      }
      if (warm)
        await sound.load(kind, 3, 0, new OfflineAudioContext(1, 1, rate))
      sound.attach(ctx, ctx.destination)
      await sound.load(kind, 3, 0)
      const before = rooms
      await sound.load(kind, 3, 0)
      sound.note(kind, 3, 0, -2, lead)
      return [before, rooms]
    }
    /** The level around a moment, in decibels. */
    window.level = (x, at, width = 0.02) => {
      const from = Math.max(0, Math.round((at - width / 2) * rate))
      const part = x.subarray(from, from + Math.round(width * rate))
      return (
        10 *
        Math.log10(part.reduce((a, v) => a + v * v, 0) / part.length + 1e-12)
      )
    }
    window.play = async (kind, cues, seconds) => {
      const base = patchState(
        initial(),
        { instrument: kind, hands: 'both' },
        specs,
      )
      const seq = score(base, cues, specs)
      const to = Math.min(seq.duration, seconds * 1000)
      const context = new OfflineAudioContext(
        1,
        Math.ceil((to / 1000 + 2) * rate),
        rate,
      )
      const failed = () => {
        throw Error('A recording is missing')
      }
      const sound = new Sound(index, failed, '/public')
      sound.attach(context, context.destination)
      await Promise.all(
        seq.voices.map((v) =>
          sound.load(
            kind,
            v.s,
            v.recording ?? v.f,
            undefined,
            v.release?.intensity ?? v.velocity,
            v.take,
          ),
        ),
      )
      scheduleAudio(sound, seq, 0, to, lead, 1)
      const x = (await context.startRendering()).getChannelData(0)
      return { x, seq, to, lead }
    }
    window.song = (kind, id) => {
      if (id !== 'scale') return songs.find((s) => s.id === id).cues
      const sdk = { planFingerings, planPicking }
      const steps = scales.major
      return line(sdk, { root: 'A', steps, style: 'pick', instrument: kind })
        .cues
    }
  })

  for (const warm of [false, true]) {
    assert.deepEqual(
      await page.evaluate((w) => roomSetup('electric', w), warm),
      [1, 1],
      'prepare the electric room once before scheduling the first voice',
    )
    assert.deepEqual(
      await page.evaluate((w) => roomSetup('acoustic', w), warm),
      [0, 0],
    )
  }

  // Measure the previous voice before the next onset. A finger loading
  // another string must leave this one alone.
  for (const kind of ['acoustic', 'electric']) {
    const levels = await page.evaluate(async (kind) => {
      const pluck = (string) => ({
        type: 'pluck',
        player: 'index',
        string,
        velocity: 0.85,
      })
      const test = async (string, miss = false) => {
        const { x, lead } = await play(
          kind,
          [
            { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] }, actions: [pluck(3)] },
            {
              at: 500,
              ...(miss && {
                set: { rig: { pick: { fingers: { index: { lift: 7 } } } } },
              }),
              actions: string ? [pluck(string)] : [],
            },
            { at: 1000 },
          ],
          1,
        )
        return [0.45, 0.495, 0.535].map((t) => level(x, lead + t, 0.006))
      }
      return Promise.all([test(0), test(2), test(3), test(3, true)])
    }, kind)
    const [single, other, repeat, miss] = levels
    // Independent resonator returns sum in float32 in browser graph order.
    assert.ok(
      miss.every((db, i) => Math.abs(db - single[i]) < 1e-5),
      'a miss must leave the ringing voice alone',
    )
    console.log(
      kind,
      'pre-attack dB',
      levels.map((a) => a[1].toFixed(1)),
    )
    assert.ok(Math.abs(single[0] - repeat[0]) < 0.05)
    assert.ok(Math.abs(single[1] - other[1]) < 0.05)
    assert.ok(single[1] - repeat[1] > 6 && repeat[2] > repeat[1])
  }

  // 1. A note that is written to last until the next one is heard until then.
  const pieces = await page.evaluate(() => pieces)
  const heard = await Promise.all(
    ['electric', 'acoustic'].flatMap((kind) =>
      pieces.map((id) =>
        page.evaluate(
          async ([kind, id]) => {
            const { x, seq, to, lead } = await play(kind, song(kind, id), 20)
            const starts = [...new Set(seq.voices.map((v) => v.at))]
              .sort((a, b) => a - b)
              .filter((at) => at < to)
            const holes = []
            let notes = 0
            for (const [i, at] of starts.entries()) {
              const next = starts[i + 1]
              if (!(next - at > 100)) continue
              const lasts = seq.voices.some(
                (v) => v.at <= at && v.end >= next - 1 && v.type !== 'dead',
              )
              if (!lasts) continue
              notes++
              let top = -Infinity
              let low = Infinity
              for (let t = at; t < next - 12; t += 4) {
                const db = level(x, lead + t / 1000)
                if (t < at + 100) top = Math.max(top, db)
                else low = Math.min(low, db)
              }
              if (top - low > 25)
                holes.push([Math.round(at), Math.round(top - low)])
            }
            return { kind, id, notes, holes }
          },
          [kind, id],
        ),
      ),
    ),
  )
  for (const { kind, id, notes, holes } of heard) {
    console.log(kind, id, notes, 'notes,', holes.length, 'fall silent')
    if (holes.length)
      failures.push(`${kind} ${id} falls silent at ${holes.slice(0, 4)}`)
  }

  // 2. A note dies away. It isn't switched off, and it doesn't hang on either.
  // 3. A note held for long only ever gets softer.
  const ends = await page.evaluate(async () => {
    const out = []
    for (const kind of ['electric', 'acoustic'])
      for (const string of [6, 3, 1]) {
        const frets = [6, 5, 4, 3, 2, 1].map((s) => (s === string ? 5 : null))
        const pluck = { type: 'pluck', string }
        const short = [
          { at: 0, set: { frets }, actions: [{ ...pluck, duration: 500 }] },
          { at: 2500 },
        ]
        const a = await play(kind, short, 2.5)
        const before = level(a.x, a.lead + 0.48)
        const after = (ms) => level(a.x, a.lead + 0.5 + ms / 1000) - before
        const b = await play(
          kind,
          [{ at: 0, set: { frets }, actions: [pluck] }, { at: 9000 }],
          9,
        )
        let swell = 0
        let low = Infinity
        for (let t = 0.5; t < 8.8; t += 0.05) {
          const db = level(b.x, b.lead + t, 0.12)
          low = Math.min(low, db)
          if (db > -75) swell = Math.max(swell, db - low)
        }
        out.push({ kind, string, soon: after(25), late: after(900), swell })
      }
    return out
  })
  for (const { kind, string, soon, late, swell } of ends) {
    const name = `${kind} string ${string}`
    console.log(
      `${name}: 25 ms after its end ${soon.toFixed(0)} dB, after 900 ms ${late.toFixed(0)} dB, held it swells ${swell.toFixed(1)} dB`,
    )
    if (soon < -20) failures.push(name + ' is switched off')
    if (late > -38) failures.push(name + ' hangs on')
    if (swell > 3) failures.push(name + ' swells while it is held')
  }

  // 4. Measure onset and intonation in both banks, including every velocity layer.
  const recordings = await page.evaluate(async () => {
    const rate = 24000
    const out = []
    const samples = Object.entries(index).flatMap(([key, entry]) => [
      [key, entry],
      ...Object.entries(entry.layers ?? {}).map(([layer, v]) => [
        key + ':' + layer,
        v,
      ]),
    ])
    const window = Float64Array.from(
      { length: rate / 2 },
      (_, i) => 0.5 - 0.5 * Math.cos((4 * Math.PI * i) / rate),
    )
    for (const [key, entry] of samples) {
      const electric = key.startsWith('electric')
      const context = new OfflineAudioContext(1, 1, rate)
      const bytes = await (
        await fetch('/public/audio/' + entry.file)
      ).arrayBuffer()
      const x = (await context.decodeAudioData(bytes)).getChannelData(0)
      const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
      const start =
        (x.findIndex((v) => Math.abs(v) > 0.1 * peak) / rate -
          (entry.lead ?? 0)) *
        1000
      // Strength of one frequency over half a second, after the pick has gone.
      const at = (hz) => {
        // Goertzel recurrence for the same Hann-weighted DFT bin.
        const c = 2 * Math.cos((2 * Math.PI * hz) / rate)
        let a = 0, b = 0
        for (let i = 0; i < window.length; i++) {
          const y = window[i] * x[i + 1200] + c * a - b
          b = a
          a = y
        }
        return Math.sqrt(Math.max(0, a * a + b * b - c * a * b))
      }
      // The pitch the player corrects to. Two overtones agree on it or it is wrong.
      const hz = 440 * 2 ** ((entry.sourceMidi + entry.cents / 100 - 69) / 12)
      // A correct tuning estimate can hide a dying fundamental. Compare
      // the first six partials of the same recording in three 100 ms windows.
      const partials = (ms) => {
        const count = rate / 10
        return Array.from({ length: 6 }, (_, n) => {
          let a = 0, b = 0
          const omega = (2 * Math.PI * hz * (n + 1)) / rate
          for (let i = 0; i < count; i++) {
            const value = x[i + ms * (rate / 1000)] *
              (1 - Math.cos((2 * Math.PI * i) / (count - 1)))
            a += value * Math.sin(i * omega)
            b += value * Math.cos(i * omega)
          }
          return Math.hypot(a, b)
        })
      }
      let sustain
      if (/-(pickup|middle|bridge)\.mp3$/.test(entry.file)) {
        const first = partials(35), mid = partials(300), late = partials(830)
        const loss = (y) => 20 * Math.log10(Math.hypot(...first) / Math.hypot(...y))
        const weak = (y) => y[0] < Math.max(...y.slice(1))
        sustain = { position: entry.file.split('-').at(-1), mid: loss(mid), late: loss(late), weak: weak(mid), faded: weak(late) }
      }
      let best = 0
      let off = 0
      for (let c = -60; c <= 60; c += 4) {
        const f = hz * 2 ** (c / 1200)
        const strength = at(f) + at(2 * f) + at(3 * f)
        if (strength > best) [best, off] = [strength, c]
      }
      if (!Number.isFinite(best) || best <= 0) throw Error('No measurable pitch for ' + key)
      if (!electric) {
        out.push({ key, start, off })
        continue
      }
      let all = 0
      let high = 0
      for (let n = 1; n * hz < 4000; n++) {
        const power = at(n * hz * Math.sqrt(1 + 6e-5 * n * n)) ** 2
        all += power
        if (n * hz > 1000) high += power
      }
      out.push({ key, start, off, high: 10 * Math.log10(high / all + 1e-9), sustain })
    }
    return out
  })
  assert.equal(recordings.length, 888)
  assert.equal(recordings.filter(r => r.key.startsWith('acoustic:')).length, 378)
  assert.ok(recordings.every(r => Number.isFinite(r.off)))
  for (const position of ['pickup.mp3', 'middle.mp3', 'bridge.mp3']) {
    const pickup = recordings.flatMap((r) => r.sustain?.position === position ? [r.sustain] : [])
    assert.equal(pickup.length, 138)
    const percentile = (key, p) =>
      pickup.map((r) => r[key]).sort((a, b) => a - b)[Math.floor(p * pickup.length)]
    const weak = pickup.filter((r) => r.weak).length
    const faded = pickup.filter((r) => r.faded).length
    console.log(position, 'Pickup bank, median decay at 300 and 830 ms in dB, weak fundamentals',
      percentile('mid', 0.5), percentile('late', 0.5), weak, faded)
    assert.ok(pickup.every((r) => Number.isFinite(r.mid) && Number.isFinite(r.late)))
    assert.ok(percentile('mid', 0.5) < 2.5 && percentile('late', 0.95) < 8)
    assert.ok(percentile('late', 0.05) > 1, 'sustain must still decay')
    assert.ok(weak <= 3 && faded <= 7, 'an overtone took over the held note')
  }
  const late = recordings.filter((r) => !(r.start < 10))
  const sour = recordings.filter((r) => Math.abs(r.off) > 12)
  const strat = recordings.filter((r) => r.high !== undefined)
  const mean = strat.reduce((a, r) => a + r.high, 0) / strat.length
  console.log(
    `888 recordings: ${late.length} start late, ${sour.length} out of tune, overtones above 1 kHz at ${mean.toFixed(0)} dB`,
  )
  if (late.length) failures.push('late: ' + late.map((r) => r.key).slice(0, 5))
  if (sour.length)
    failures.push(
      'out of tune: ' + sour.map((r) => r.key + ' ' + r.off).slice(0, 5),
    )
  if (mean < -33) failures.push('the electric guitar is dull')
} finally {
  await browser.close()
  server.close()
}
for (const failure of failures) console.log('FAIL', failure)
assert.equal(failures.length, 0, failures.length + ' faults in the sound')
console.log('PASS notes last, die away and start in time')
