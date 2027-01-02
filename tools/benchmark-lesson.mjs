// Browser playback in the downloaded folder, or on the built website.
// One invocation measures one browser/device/renderer. Run without other jobs.
import { chromium } from 'playwright'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import {
  audioClockOK,
  frameMetrics,
  pictureTime,
  playbackFailures,
  monitorOutput,
} from './lesson-metrics.mjs'
import { settled } from './on-page.mjs'

const dist = resolve(process.argv[2] || 'dist')
const { zip, version } = JSON.parse(readFileSync(join(dist, 'space.json')))
const temp = mkdtempSync(join(tmpdir(), 'fretroom-benchmark-'))
const phone = process.env.PHONE === '1'
const seconds = Number(process.env.SECONDS_TO_PLAY || 60)
assert.ok(Number.isFinite(seconds) && seconds > 0)
const mode = process.env.RENDERER || 'auto'
const model = process.env.MODEL || 'acoustic'
const sweep = process.env.SWEEP === '1'
const target = phone ? 30 : 60
let browser, local, site
try {
  let url
  if (process.env.HOSTED) {
    site = await preview({
      configFile: false,
      plugins: [
        {
          name: 'audio-measurement',
          configurePreviewServer(server) {
            server.middlewares.use('/__qa-meter.js', (_, res) => {
              res.setHeader('Content-Type', 'text/javascript')
              res.end(readFileSync('tools/output-meter.js'))
            })
          },
        },
      ],
      build: { outDir: dist },
      preview: { host: '127.0.0.1', port: 0 },
    })
    url =
      'http://127.0.0.1:' + site.httpServer.address().port + '/playground.html'
  } else {
    execFileSync('python3', ['-m', 'zipfile', '-e', join(dist, zip), temp])
    copyFileSync(
      'tools/output-meter.js',
      join(temp, 'Fretroom-lessons', '__qa-meter.js'),
    )
    local = spawn('python3', ['start.py', '--port', '0'], {
      cwd: join(temp, 'Fretroom-lessons'),
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [said] = await once(local.stdout.setEncoding('utf8'), 'data')
    url = said.match(/http:\/\/\S+/)[0]
  }
  const opening = new URL(url)
  opening.search = new URLSearchParams({
    program: 'motion',
    clip: 'Pattern',
    style: 'strum',
    guitar: model,
    ...(mode === 'audio' && { flat: '1' }),
    ...(mode === 'webgl' && { gl: '1' }),
  })
  browser = await chromium.launch({
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: 'chrome' }),
    args: [
      '--mute-audio',
      ...(process.env.SOFTWARE_GL ? ['--enable-unsafe-swiftshader'] : []),
    ],
  })
  const page = await browser.newPage({
    viewport: phone
      ? { width: 390, height: 844 }
      : { width: 1280, height: 850 },
    hasTouch: phone,
    deviceScaleFactor: Number(process.env.DPR || (phone ? 2 : 1)),
  })
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  // Long runs can end with a browser or device failure. Retain intermediate
  // observations on stderr without mixing them into the final JSON report.
  page.on('console', (msg) => {
    if (msg.type() === 'debug' && msg.text().startsWith('Fretroom sample '))
      console.error(msg.text())
  })
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    if (u.protocol.startsWith('http') && u.origin !== opening.origin) {
      errors.push(u.href)
      return route.abort()
    }
    return route.continue()
  })
  // Studio renders offscreen then copies the completed frame to the stage.
  // Count those copies once per animation frame, as in the homepage benchmark.
  await page.addInitScript(monitorOutput)
  await page.addInitScript({ content: `window.pictureTime = ${pictureTime}` })
  await page.addInitScript(() => {
    window.lastDraw = null
    window.attacks = 0
    const proto = CanvasRenderingContext2D.prototype
    const draw = proto.drawImage
    proto.drawImage = function (...args) {
      const result = draw.apply(this, args)
      if (this.canvas.closest('#stage')) {
        window.lastDraw = performance.now()
        if (window.measuring) {
          const expected = window.pictureDue
          // A missing timestamp invalidates the run, even if later poses
          // catch up. Keep the worst copy, including copies within one rAF.
          const error =
            expected == null ? NaN : Math.abs(window.outputTime() - expected) * 1000
          window.maxPictureErrorMs = Math.max(
            window.maxPictureErrorMs ?? 0,
            error,
          )
        }
      }
      return result
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.attacks++
      if (this.loop && this.context instanceof AudioContext && this.buffer) {
        window.loopClock = {
          origin: Math.max(this.context.currentTime, args[0] ?? 0) - (args[1] ?? 0),
          period: (this.loopEnd || this.buffer.duration) - this.loopStart,
        }
        window.pictureDue = null
      }
      return start.apply(this, args)
    }
  })
  const start = Date.now()
  await page.goto(opening.href)
  await settled(page)
  const ready = Date.now() - start
  const state = await page.evaluate(() => ({
    backend: document.querySelector('#version').textContent,
    key: player.state.key,
    layers: player.layers(),
    guitar: player.state.kind,
    duration: player.duration(),
  }))
  assert.equal(state.key, 'strum')
  assert.equal(state.guitar, model)
  assert.equal(state.duration, 2500)
  if (mode === 'audio')
    assert.ok(!process.env.CHECK, 'audio diagnostics cannot certify rendering')
  else {
    assert.ok(state.layers.player && state.layers.hands && state.layers.guitar)
    assert.doesNotMatch(state.backend, /2D/)
  }
  if (mode === 'webgpu') assert.match(state.backend, /WebGPU/i)
  if (mode === 'webgl') assert.match(state.backend, /WebGL/i)
  await page.evaluate((duration) => {
    // The live cursor can advance while the canvas is still painting an
    // earlier pose. Capture the score timestamp that actually drove the frame.
    const slider = document.querySelector('#time')
    const value = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )
    Object.defineProperty(slider, 'value', {
      ...value,
      set(ms) {
        value.set.call(this, ms)
        window.pictureDue = window.pictureTime(
          window.loopClock,
          duration,
          Number(ms),
          window.outputTime?.(),
        )
      },
    })
    const loop = document.querySelector('#loop')
    if (!loop.checked) loop.click()
  }, state.duration)
  await page.click('#play')
  await page.waitForFunction(() => player.time() > 50)
  const sample = await page.evaluate(
    async ({ seconds, sweep }) => {
      await new Promise((done) => setTimeout(done, player.duration()))
      const times = [],
        stalls = []
      const observer = new PerformanceObserver((list) => {
        stalls.push(...list.getEntries().map((e) => e.duration))
      })
      observer.observe({ type: 'longtask' })
      window.attacks = 0
      await window.measureOutput('reset')
      let hidden = document.hidden
      document.addEventListener('visibilitychange', () => {
        hidden ||= document.hidden
      })
      window.lastDraw = null
      window.measuring = true
      const start = performance.now()
      const contextStart = window.outputTime()
      let elapsed = 0,
        contextSeconds = 0,
        peakDriftMs = 0
      let checkpoint = start + 60000
      let left = Infinity,
        right = -Infinity
      let last = player.time(),
        changed = start,
        longestPause = 0,
        moved = false
      do {
        await new Promise(requestAnimationFrame)
        // rAF's timestamp may predate a multi-second render in this frame.
        // Sample the clocks together, before waiting for a meter reply.
        const t = performance.now()
        elapsed = t - start
        contextSeconds = window.outputTime() - contextStart
        peakDriftMs = Math.max(
          peakDriftMs,
          Math.abs(contextSeconds * 1000 - elapsed),
        )
        if (window.lastDraw !== null) times.push(window.lastDraw)
        window.lastDraw = null
        // Drive the same two angles used by pointer navigation. Confirm
        // the lens actually moved, even if the test score changes in future.
        if (sweep) {
          const phase = (t - start) * 0.001
          player.state.turn = [
            0.25 * Math.sin(phase),
            0.42 * Math.sin(0.7 * phase),
          ]
          const orbit = player.camera().orbit
          if (orbit) {
            left = Math.min(left, orbit[0])
            right = Math.max(right, orbit[0])
          }
        }
        const now = player.time()
        longestPause = Math.max(longestPause, performance.now() - changed)
        if (now !== last) {
          moved = true
          changed = performance.now()
        }
        last = now
        if (
          seconds >= 120 &&
          t >= checkpoint &&
          t + 5000 < start + seconds * 1000
        ) {
          checkpoint = start + (1 + Math.floor((t - start) / 60000)) * 60000
          const progress = {
            elapsed,
            contextSeconds,
            peakDriftMs,
            maxPictureErrorMs: window.maxPictureErrorMs ?? null,
            hidden,
            longestPause,
            frames: times.length,
            attacks: window.attacks,
            longTasks: stalls.length,
            scoreMs: now,
          }
          // Do not block animation while waiting for the audio worklet.
          window.measureOutput('read').then(
            (report) =>
              console.debug(
                'Fretroom sample ' + JSON.stringify({ ...progress, ...report }),
              ),
            (error) => console.debug('Fretroom sample ' + error.message),
          )
        }
      } while (elapsed < seconds * 1000)
      window.measuring = false
      observer.disconnect()
      const playing =
        document.querySelector('#play span').textContent === 'Pause'
      const audio = await window.measureOutput('read')
      player.pause()
      return {
        start,
        hidden,
        orbitRange: sweep ? right - left : 0,
        ...audio,
        times,
        stalls,
        playing,
        elapsed,
        contextSeconds,
        peakDriftMs,
        maxPictureErrorMs: window.maxPictureErrorMs ?? null,
        longestPause,
        moved,
        attacks: window.attacks,
      }
    },
    { seconds, sweep },
  )
  if (sweep) assert.ok(sample.orbitRange > 0.08, 'camera did not turn')
  assert.deepEqual(errors, [])
  const { times, stalls, playing, elapsed, longestPause } = sample
  assert.ok(
    playing && (mode === 'audio' || times.length > 2) && sample.moved,
    JSON.stringify({ playing, frames: times.length, moved: sample.moved }),
  )
  const metrics = frameMetrics(sample, target)
  const { audioSeconds, interruptions, silentMs, hidden } = sample
  console.log(
    JSON.stringify({
      sweep,
      orbitRange: sample.orbitRange,
      version,
      browser: browser.version(),
      hosted: !!site,
      ...state,
      phone,
      ready,
      seconds,
      elapsed,
      longestPause,
      attacks: sample.attacks,
      frames: times.length,
      target,
      ...metrics,
      audioSeconds,
      contextSeconds: sample.contextSeconds,
      meterSpanSeconds: sample.meterSpanSeconds,
      peakDriftMs: sample.peakDriftMs,
      maxPictureErrorMs: sample.maxPictureErrorMs,
      interruptions,
      silentMs,
      hidden,
      longTasks: stalls.length,
      longestTask: stalls.reduce((a, b) => Math.max(a, b), 0),
    }),
  )
  if (mode === 'audio') {
    assert.ok(audioClockOK(sample), 'audio clock')
    assert.equal(interruptions, 0)
  }
  if (process.env.CHECK) {
    assert.deepEqual(playbackFailures({ ...sample, ...metrics }, target), [])
  }
} finally {
  await browser?.close()
  await site?.close()
  local?.kill()
  rmSync(temp, { recursive: true, force: true })
}
