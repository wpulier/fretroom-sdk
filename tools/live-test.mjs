import { strict as assert } from 'node:assert'
import { preview } from 'vite'
import { chromium } from 'playwright'
const server = await preview({
  configFile: false,
  publicDir: false,
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
try {
  const url = 'http://127.0.0.1:' + server.httpServer.address().port
  for (const renderer of ['2d', 'auto', 'webgl2']) {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 740 },
    })
    const errors = [],
      requests = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /WGSL|GPUValidation/.test(m.text()))
        errors.push(m.text().slice(0, 300))
    })
    page.on('request', (r) => requests.push(new URL(r.url()).pathname))
    await page.route(url + '/check', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<div id="mount" style="height:520px"></div><button id="start">Play</button>',
      }),
    )
    await page.goto(url + '/check')
    const details = await page.evaluate(async (renderer) => {
      const { createGuitar } = await import('/sdk/guitar.js')
      window.audio = []
      window.outputTimes = []
      if (window.GPUCommandEncoder) {
        const begin = GPUCommandEncoder.prototype.beginComputePass
        GPUCommandEncoder.prototype.beginComputePass = function (...args) {
          framesRun()
          return begin.apply(this, args)
        }
      }
      function framesRun() {
        window.compute = (window.compute ?? 0) + 1
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (t, ...args) {
        audio.push(t)
        outputTimes.push(
          performance.now() + 1000 * (t - this.context.currentTime),
        )
        return start.call(this, t, ...args)
      }
      const g = (window.g = await createGuitar(
        document.querySelector('#mount'),
        {
          assets: '/sdk/',
          audio: true,
          renderer,
          loading: 'auto',
          initial: { instrument: 'acoustic', hands: 'both' },
        },
      ))
      window.plucks = []
      g.subscribe((e) => {
        if (e.type === 'pluck') plucks.push(e.midi)
        if (e.type === 'error') console.error(e.message)
      })
      const lesson = await g.prepare({
        kind: 'scale',
        root: 'A',
        family: 'minor pentatonic',
        position: 5,
        bpm: 80,
      })
      if (!lesson.ok) throw Error(JSON.stringify(lesson.issues))
      const player = (window.player = lesson.player)
      player.show({ labels: 'interval', map: 'full' })
      document.querySelector('#start').onclick = () => player.play()
      return {
        backend: g.backend,
        first: g.snapshot().frets,
        markers: g.snapshot().markers.length,
        audio: audio.length,
      }
    }, renderer)
    assert.equal(details.audio, 0)
    assert(details.markers > 6)
    assert(
      !requests.some(
        (s) => s.includes('electric.glb') || s.includes('-studio.glb'),
      ),
    )
    await page.click('#start')
    await page.waitForFunction(() => player.snapshot().time > 275)
    if (details.backend === 'WebGPU')
      await page.evaluate(async () => {
        const original = window.fetch
        // A failed optional upgrade leaves the Study renderer and transport usable.
        window.fetch = (input, ...args) =>
          String(input.url ?? input).endsWith('acoustic-studio.glb')
            ? Promise.reject(Error('Fixture unavailable'))
            : original.call(window, input, ...args)
        let rejected = false
        try {
          await g.prepareQuality('acoustic')
        } catch {
          rejected = true
        } finally {
          window.fetch = original
        }
        if (!rejected || !player.snapshot().playing)
          throw Error('Optional detail failure cancelled playback')
        const before = player.snapshot().time
        const loaded = g.prepareQuality('acoustic')
        player.view({ quality: 'studio' })
        await loaded
        if (player.snapshot().time < before || !player.snapshot().playing)
          throw Error('Detail promotion stopped the clock')
      })
    await page.evaluate(() => {
      player.view({ labels: 'none', hands: 'off' })
      if (g.snapshot().markers.length) throw Error('stale map')
      player.view({ hands: 'both', labels: 'note' })
      g.set({ camera: { orbit: [0.1, 0.2], zoom: 1.1 } })
    })
    await page.waitForFunction(() => !player.snapshot().playing)
    const full = await page.evaluate(() => ({
      notes: plucks,
      audio,
      compute: window.compute ?? 0,
      ms: player.snapshot().time,
    }))
    console.log(renderer, details.backend, full)
    assert.deepEqual(full.notes, [57, 60, 62, 64, 67, 69])
    assert.equal(full.audio.length, 6)
    assert.equal(full.ms, 2250)
    for (let i = 1; i < 6; i++)
      assert(Math.abs(full.audio[i] - full.audio[i - 1] - 0.375) < 0.001)
    if (details.backend === 'WebGPU') {
      assert(full.compute > 0)
      const orbit = await page.evaluate(async () => {
        player.seek(500)
        const next = () => new Promise(requestAnimationFrame)
        await next()
        await next()
        const count = window.compute,
          start = g.project(2, 7)
        for (let i = 1; i <= 12; i++) {
          g.set({ camera: { orbit: [i / 40, 0.11], zoom: 1 + i / 100 } })
          await next()
        }
        const end = g.project(2, 7)
        return {
          passes: window.compute - count,
          distance: Math.hypot(start[0] - end[0], start[1] - end[1]),
        }
      })
      console.log('Paused camera', orbit)
      assert(orbit.distance > 1)
      assert.equal(orbit.passes, 0)
    }
    const live = await page.evaluate(async () => {
      player.destroy()
      const p = await g.prepare({
        kind: 'progression',
        chords: ['Am', 'C'],
        beatsPerChord: 4,
        bpm: 120,
      })
      if (!p.ok) throw Error(JSON.stringify(p.issues))
      window.song = p.player
      song.show()
      await song.play()
      const time = song.snapshot().time
      const revisions = []
      const off = song.onRevision((r) => revisions.push(r.id))
      const invalid = await song.changeChord('H13')
      const pending = song.changeChord('F')
      if (!pending.id || pending.proposedBeat === undefined)
        throw Error('Missing request ID or beat')
      const change = await pending
      off()
      if (revisions.join(',') !== [invalid.id, change.id].join(','))
        throw Error('Lost revision')
      return { time, invalid, change }
    })
    console.log(renderer, live)
    assert(!live.invalid.ok)
    assert(live.change.ok)
    assert(live.change.at >= 500)
    await page.waitForFunction(
      (t) => song.snapshot().time >= t + 90,
      live.change.at,
    )
    assert.deepEqual(
      await page.evaluate(() => g.snapshot().frets),
      [1, 3, 3, 2, 1, 1],
    )
    if (renderer === '2d') {
      // Loading a sample after it enters the rolling window must leave the
      // earlier, ready attack in place. Hold the response until buffering.
      let resume
      const gate = new Promise((r) => {
        resume = r
      })
      await page.route('**/acoustic-6-12.mp3', async (route) => {
        await gate
        await route.continue()
      })
      await page.evaluate(async () => {
        song.pause()
        const r = await g.prepare({
          kind: 'events',
          timebase: 'ms',
          events: [
            { at: 0, duration: 300, notes: [{ string: 1, fret: 0 }] },
            { at: 950, duration: 75, notes: [{ string: 2, fret: 5 }] },
            { at: 1100, duration: 450, notes: [{ string: 6, fret: 12 }] },
          ],
        })
        if (!r.ok) throw Error(JSON.stringify(r.issues))
        window.slow = r.player
        plucks.length = audio.length = 0
        await slow.play()
      })
      try {
        await page.waitForFunction(() => slow.snapshot().buffering, null, {
          timeout: 4000,
        })
        assert.deepEqual(await page.evaluate(() => plucks.slice()), [64, 64])
      } finally {
        resume()
      }
      await page.waitForFunction(() => !slow.snapshot().playing)
      assert.deepEqual(
        await page.evaluate(() => [plucks.slice(), audio.length]),
        [[64, 64, 52], 3],
      )
      await page.evaluate(() => slow.destroy())
    }
    const cleanup = await page.evaluate(async () => {
      // A quantized change above may legitimately land at 1000 ms or
      // later. Give each renderer the same 600–1000 ms window to test
      // an immediate edit. Keep the deadline and cancellation checks.
      song.pause()
      await song.play(600)
      const [stale, instant] = await Promise.all([
        song.changeChord('G'),
        song.changeChord('Am', { when: 'now' }),
      ])
      if (
        stale.ok ||
        stale.issues[0]?.code !== 'CANCELLED' ||
        !instant.ok ||
        instant.at >= 1000
      )
        throw Error(JSON.stringify({ stale, instant }))
      await new Promise((r) => setTimeout(r, 140))
      if (g.snapshot().frets.join(',') !== ',0,2,2,1,0')
        throw Error('Immediate change lost')
      song.view({ labels: 'interval', hands: 'fret' })
      song.pause()
      song.seek(0)
      if (g.snapshot().hands !== 'fret') throw Error('Seek lost the view')
      song.speed(0.5)
      song.loop([0, 2000])
      const edit = await song.edit('chord-1-2', {
        notes: [{ string: 1, fret: 1 }],
      })
      if (!edit.ok) throw Error(JSON.stringify(edit))
      const source = JSON.parse(JSON.stringify(song.exportMusic()))
      const reloaded = await g.prepare(source)
      if (!reloaded.ok) throw Error(JSON.stringify(reloaded.issues))
      const summarize = (p) =>
        JSON.stringify(
          p.arrangement.events.map((e) => [
            e.at,
            e.duration,
            e.notes.map((n) => [n.string, n.fret, n.finger]),
          ]),
        )
      if (summarize(reloaded.player) !== summarize(song))
        throw Error('Export changed the arrangement')
      reloaded.player.destroy()
      song.destroy()
      const late = await g.prepare({
        kind: 'progression',
        chords: ['Am', 'G'],
        bpm: 120,
      })
      if (!late.ok) throw Error('Failed to prepare late change')
      await late.player.play(490)
      const response = await late.player.changeChord('F')
      if (
        !response.ok ||
        response.at < 1000 ||
        !response.reason ||
        !response.deferred
      )
        throw Error('Late change broke the beat')
      late.player.destroy()
      if (g.backend === 'WebGPU') {
        const ready = await g.prepare({
          kind: 'note',
          note: { string: 2, fret: 5 },
        })
        if (!ready.ok) throw Error('Could not prepare a ready note')
        const trials = []
        for (let i = 0; i < 30; i++) {
          const t = performance.now(),
            start = audio.length
          await ready.player.play(0)
          if (audio.length !== start + 1)
            throw Error('Expected one scheduled note')
          trials.push(outputTimes[start] - t)
          ready.player.pause()
        }
        window.play95 = trials.sort((a, b) => a - b)[28]
        ready.player.destroy()
        const elapsed = []
        for (let i = 0; i < 31; i++) {
          const from = performance.now()
          const n = audio.length
          const result = g.audition({ note: 'E4', string: 2, fret: 5 })
          if (!result.ok) throw Error(JSON.stringify(result.issues))
          while (n === audio.length) {
            if (performance.now() - from > 2000) throw Error('Audition missed')
            await new Promise(requestAnimationFrame)
          }
          if (i > 0) elapsed.push(outputTimes[n] - from)
        }
        window.audition95 = elapsed.sort((a, b) => a - b)[28]
      }
      const [a, b] = await Promise.all([
        g.switchInstrument('electric'),
        g.switchInstrument('acoustic'),
      ])
      if (a || !b || g.snapshot().instrument !== 'acoustic')
        throw Error('stale guitar switch')
      await g.switchInstrument('electric')
      const s = g.snapshot().instrument
      g.destroy()
      return [s, document.querySelector('#mount').childElementCount]
    })
    if (details.backend === 'WebGPU') {
      const playLatency = await page.evaluate(() => window.play95)
      console.log('30 ready play calls, p95 ms to scheduled onset', playLatency)
      assert(playLatency < 100)
      const latency = await page.evaluate(() => window.audition95)
      console.log('30 ready audition calls, p95 ms to scheduled onset', latency)
      assert(latency < 100)
    }
    assert.deepEqual(cleanup, ['electric', 0])
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
