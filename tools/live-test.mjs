import { strict as assert } from 'node:assert'
import { preview } from 'vite'
import { chromium } from 'playwright'
const server = await preview({
  configFile: false,
  publicDir: false,
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : "chrome",
  args: process.env.SOFTWARE_GL ? ["--mute-audio","--enable-unsafe-swiftshader","--disable-features=WebGPU"] : ["--mute-audio", '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
// Notes every long stretch of work, less the time the browser itself takes to open
// the sound output. That blocks an empty page just as long.
function watch() {
  const tasks = [],
    sound = []
  new PerformanceObserver((list) => {
    for (const { startTime, duration } of list.getEntries())
      tasks.push([startTime, startTime + duration])
  }).observe({ type: 'longtask', buffered: true })
  const Context = window.AudioContext
  window.AudioContext = class extends Context {
    constructor(...args) {
      const from = performance.now()
      super(...args)
      sound.push([from, performance.now()])
    }
  }
  window.longest = () =>
    Math.max(
      0,
      ...tasks.map(([a, b]) =>
        sound.reduce(
          (left, [c, d]) => left - Math.max(0, Math.min(b, d) - Math.max(a, c)),
          b - a,
        ),
      ),
    )
}
// A page with nothing but a guitar and a lesson.
const bare = `<div id="mount" style="height:520px"></div><script type="module">
  import { createGuitar } from '/sdk/guitar.js'
  const g = await createGuitar(document.querySelector('#mount'), {
    assets: '/sdk/',
    audio: true,
    renderer: location.search.slice(1),
    loading: 'auto',
    initial: { instrument: 'acoustic', hands: 'both' },
  })
  const { player } = await g.prepare({ kind: 'scale', root: 'A', family: 'minor pentatonic', position: 5, bpm: 80 })
  player.show({ labels: 'interval', map: 'full' })
  await g.shown()
  window.settled = true
</script>`
// A busy or older machine takes longer over the same sums.
const slowness = () => {
  const times = Array.from({ length: 9 }, () => {
    const from = performance.now()
    for (let i = 0, x = 0.5; i < 2e6; i++) x = Math.sin(x) + 1e-7 * i
    return performance.now() - from
  })
  return Math.max(1, times.sort((a, b) => a - b)[4] / 75)
}
// The longest a first visit to a page holds it up. The very first one on a machine
// also waits for the browser's own files, so the best of three counts.
async function hold(address, ready, limit) {
  let least = Infinity
  for (let k = 0; k < 3 && least >= limit; k++) {
    const context = await browser.newContext({
      viewport: { width: 1100, height: 740 },
    })
    const page = await context.newPage()
    await page.addInitScript(watch)
    await page.route('**/bare?*', (r) =>
      r.fulfill({ contentType: 'text/html', body: bare }),
    )
    await page.goto(address)
    await page.waitForFunction(ready, null, { timeout: 90000 })
    least = Math.min(least, await page.evaluate(() => Math.round(longest())))
    await context.close()
  }
  return least
}
try {
  const url = 'http://127.0.0.1:' + server.httpServer.address().port
  for (const renderer of ['2d', 'auto', 'webgl2']) {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 740 },
    })
    if (process.env.SOFTWARE_GL) page.setDefaultTimeout(180_000)
    const errors = [],
      requests = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || /WGSL|GPUValidation/.test(m.text()))
        errors.push(m.text().slice(0, 300))
    })
    page.on('request', (r) => requests.push(new URL(r.url()).pathname))
    await page.addInitScript(watch)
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
    // From an empty page to a playing guitar, the page stays free to respond.
    let blocked = await page.evaluate(() => Math.round(longest()))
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
        const { time: before, playing: on } = player.snapshot()
        // On a slow machine the short lesson can be over by now, which is no cancelling.
        if (!rejected || (!on && before < 2250))
          throw Error(
            'Optional detail failure cancelled playback at ' +
              before +
              ', ' +
              rejected,
          )
        const loaded = g.prepareQuality('acoustic')
        player.view({ quality: 'studio' })
        await loaded
        // On a slow machine the short lesson can reach its end meanwhile.
        const { time, playing } = player.snapshot()
        if (time < before || (!playing && time < 2250))
          throw Error('Detail promotion stopped the clock')
      })
    const slower = await page.evaluate(slowness)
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
      // Read the clock and the frets in one frame: the next written chord soon
      // takes over again, and a second call from outside can come too late.
      while (song.snapshot().time < change.at + 90)
        await new Promise(requestAnimationFrame)
      const seen = { time: song.snapshot().time, frets: g.snapshot().frets }
      return { time, invalid, change, seen }
    })
    console.log(renderer, live)
    assert(!live.invalid.ok)
    assert(live.change.ok)
    assert(live.change.at >= 500)
    const chord = 2000
    assert(
      live.seen.time < (Math.floor(live.change.at / chord) + 1) * chord,
      'No frame was drawn while the new chord was to be seen',
    )
    assert.deepEqual(live.seen.frets, [1, 3, 3, 2, 1, 1])
    if (renderer === '2d') {
      // Loading a sample after it enters the rolling window must leave the
      // earlier, ready attack in place. Hold the response until buffering.
      let resume
      const gate = new Promise((r) => {
        resume = r
      })
      await page.route('**/acoustic-6-12*.mp3', async (route) => {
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
      // Check both the accepted attack and the first displayed frame
      // that reaches it. A timeout can fire before a software WebGL paint.
      const grip = song.timeline.at(instant.at).current.contacts.map((c) => c.display)
      if (grip.join(',') !== ',0,2,2,1,0') throw Error('Wrong immediate grip: ' + grip)
      const deadline = performance.now() + 4000
      while (song.snapshot().time < instant.at && performance.now() < deadline)
        await new Promise(requestAnimationFrame)
      const seen = song.snapshot().time
      if (seen < instant.at || seen >= 2000 || g.snapshot().frets.join(',') !== grip.join(','))
        throw Error('Immediate change lost at ' + seen + ' ms: ' + g.snapshot().frets)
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
      if (!(await g.switchInstrument('electric')))
        throw Error('A finished switch says that it was overtaken')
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
    const limit = 350 * slower
    if (blocked >= limit)
      blocked = Math.min(
        blocked,
        await hold(url + '/bare?' + renderer, () => window.settled, limit),
      )
    console.log(
      renderer,
      'longest block',
      blocked,
      'ms, machine',
      slower.toFixed(2),
      'times slower',
    )
    assert(blocked < limit, renderer + ' holds up the page for too long')
    if (renderer !== '2d') {
      // The whole Playground, from an empty tab until its first song can play.
      const song =
        '/playground.html?style=pick&play=whiskey' +
        (renderer === 'webgl2' ? '&gl' : '')
      const held = await hold(
        url + song,
        () =>
          window.player &&
          !document.querySelector('#play').disabled &&
          document.querySelector('#waiting').hidden,
        1.5 * limit,
      )
      console.log(renderer, 'Playground, longest block', held, 'ms')
      assert(
        held < 1.5 * limit,
        renderer + ' holds up the Playground for too long',
      )
    }
  }
  // On a first visit the label stays until guitar and hands are in the picture,
  // and a song started before that waits for them.
  for (const gl of ['', '&gl']) {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 660 },
    })
    await page.addInitScript(() => {
      // How much of the picture is not the empty room.
      const filled = () => {
        const canvas = document.querySelector('#stage canvas')
        const { width, height } = canvas
        const d = canvas.getContext('2d').getImageData(0, 0, width, height).data
        let n = 0
        for (let i = 0; i < d.length; i += 64)
          n +=
            Math.max(d[i], d[i + 1], d[i + 2]) -
              Math.min(d[i], d[i + 1], d[i + 2]) >
            30
        return n
      }
      window.filled = filled
      const look = () => {
        const label = document.querySelector('#waiting'),
          play = document.querySelector('#play')
        if (play && !play.disabled && window.player && !window.pressed) {
          window.pressed = true
          play.click()
        }
        if (label?.hidden && window.pressed && window.unveiled === undefined)
          window.unveiled = filled()
        if (window.player?.time() > 0 && window.sounded === undefined)
          window.sounded = filled()
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await page.goto(
      url + '/playground.html?style=fingerstyle&play=romance' + gl,
    )
    await page.waitForFunction(
      () => window.sounded !== undefined && window.unveiled !== undefined,
    )
    await page.waitForTimeout(1500)
    const { whole, ...seen } = await page.evaluate(() => {
      player.pause()
      return { whole: filled(), unveiled, sounded }
    })
    for (const [when, part] of Object.entries(seen)) {
      console.log(
        gl ? 'webgl2' : 'auto',
        when,
        'with',
        Math.round((100 * part) / whole),
        '% of the picture',
      )
      assert(part > 0.9 * whole, when + ' before guitar and hands were there')
    }
    await page.close()
  }
  // The finer parts can take their time. Until they are there the guitar shows,
  // plays and changes with the plain ones.
  {
    const page = await browser.newPage()
    await page.route(url + '/check', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<div id="mount" style="height:400px"></div>',
      }),
    )
    let arrive
    const line = new Promise((done) => (arrive = done))
    await page.route('**/models/*-studio.*', async (r) => {
      await line
      await r.continue().catch(() => {})
    })
    await page.goto(url + '/check')
    const steps = await Promise.race([
      page.evaluate(async () => {
        const { createGuitar } = await import('/sdk/guitar.js')
        const steps = (window.steps = [])
        const g = (window.g = await createGuitar(
          document.querySelector('#mount'),
          {
            assets: '/sdk/',
            loading: 'auto',
            initial: {
              instrument: 'acoustic',
              hands: 'both',
              camera: { zoom: 1.5 },
            },
          },
        ))
        steps.push('created')
        await g
          .program([
            {
              at: 0,
              set: { frets: [null, 3, 2, 0, 1, 0] },
              actions: [{ type: 'pluck', string: 5 }],
            },
            { at: 400 },
          ])
          .play()
        steps.push('played')
        if (await g.switchInstrument('electric')) steps.push('changed')
        return steps
      }),
      page.waitForTimeout(20000).then(() => page.evaluate(() => window.steps)),
    ])
    console.log('With the finer parts on their way:', steps.join(', '))
    assert.deepEqual(steps, ['created', 'played', 'changed'])
    // Whoever asks for the whole picture waits for them.
    const shown = await page.evaluate(() => {
      window.whole = false
      void g.shown().then(() => (window.whole = true))
      return new Promise((done) => setTimeout(() => done(window.whole), 500))
    })
    assert.equal(shown, false)
    arrive()
    await page.waitForFunction(() => window.whole)
    await page.close()
  }
  // A chord changed in a long lesson is worked out bit by bit while it plays.
  {
    const page = await browser.newPage()
    await page.addInitScript(watch)
    await page.route(url + '/check', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<div id="mount" style="height:400px"></div><button id="start">Play</button>',
      }),
    )
    await page.goto(url + '/check')
    await page.evaluate(async () => {
      const { createGuitar } = await import('/sdk/guitar.js')
      const g = await createGuitar(document.querySelector('#mount'), {
        assets: '/sdk/',
        audio: true,
        loading: 'auto',
        initial: { instrument: 'acoustic', hands: 'both' },
      })
      const names = 'Am F C G Dm E7 Bb Gm D A Em B7 Cmaj7 Fmaj7 Dm7 G7'
      const { player } = await g.prepare({
        kind: 'progression',
        chords: names.split(' '),
        beatsPerChord: 4,
        bpm: 120,
      })
      window.player = player
      document.querySelector('#start').onclick = () => player.play()
    })
    await page.click('#start')
    await page.waitForFunction(() => player.snapshot().time > 2600)
    const { ok, held } = await page.evaluate(async () => {
      const held = []
      const see = new PerformanceObserver((list) =>
        list.getEntries().forEach((e) => held.push(Math.round(e.duration))),
      )
      see.observe({ entryTypes: ['longtask'] })
      const { ok } = await player.changeChord('F#m', { when: 'nextBeat' })
      await new Promise((done) => setTimeout(done, 100))
      see.disconnect()
      return { ok, held: Math.max(0, ...held) }
    })
    console.log(
      'A chord changed among sixteen holds up the page for',
      held,
      'ms',
    )
    assert(ok)
    assert(
      held < 500 * (await page.evaluate(slowness)),
      'a new chord holds up the page',
    )
    await page.close()
  }
  // A lesson can stand further down on somebody else's page. The browser gives
  // it no pictures there, though the page counts as visible.
  {
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    const guest = url.replace('127.0.0.1', 'localhost')
    await page.route(url + '/check', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: `<div style="height:3000px"></div><iframe src="${guest}/guest" style="width:700px;height:400px"></iframe>`,
      }),
    )
    await page.route(guest + '/guest', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: `<div id="mount" style="height:380px"></div><script type="module">
          import { createGuitar } from '/sdk/guitar.js'
          const g = await createGuitar(document.querySelector('#mount'), { assets: '/sdk/', loading: 'auto', initial: { hands: 'both' } })
          document.title = 'ready'
          await g.shown()
          document.title = 'shown'
        </script>`,
      }),
    )
    await page.goto(url + '/check')
    const frame = page.frames().find((f) => f.url() === guest + '/guest')
    const until = (title) =>
      frame.waitForFunction((title) => document.title === title, title, {
        polling: 200,
        timeout: 20000,
      })
    await until('ready')
    await page.waitForTimeout(1500)
    assert.equal(await frame.evaluate(() => document.title), 'ready')
    await page.evaluate(() => scrollTo(0, 3000))
    await until('shown')
    console.log('PASS a guitar that nobody can see yet is ready all the same')
    await page.close()
  }
  // A phone on a weak signal drops a file now and then. The guitar asks once
  // more before it settles for the simpler model.
  for (const file of [
    'electric.glb',
    'electric-studio.glb',
    'electric-studio.json',
    'electric-contact.png',
  ]) {
    const page = await browser.newPage()
    await page.route(url + '/check', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: '<div id="mount" style="height:400px"></div>',
      }),
    )
    let asked = 0
    await page.route('**/models/' + file, (r) =>
      asked++ ? r.continue() : r.abort('connectionreset'),
    )
    await page.goto(url + '/check')
    const problems = await page.evaluate(async () => {
      const { createGuitar } = await import('/sdk/guitar.js')
      const said = []
      const g = await createGuitar(document.querySelector('#mount'), {
        assets: '/sdk/',
        renderer: 'auto',
      })
      g.subscribe((e) => e.type === 'error' && said.push(e.message))
      await g.prepareQuality('electric').catch((e) => said.push(e.message))
      g.destroy()
      return said
    })
    assert.equal(asked, 2, file)
    assert.deepEqual(problems, [], file)
    await page.close()
  }
  console.log('PASS a dropped file is asked for again')
} finally {
  await browser.close()
  await server.close()
}
