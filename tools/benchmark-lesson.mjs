// Browser playback in the downloaded folder, or on the built website.
// One invocation measures one browser/device/renderer. Run without other jobs.
import { chromium } from 'playwright'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { settled } from './on-page.mjs'

const dist = resolve(process.argv[2] || 'dist')
const { zip, version } = JSON.parse(readFileSync(join(dist, 'space.json')))
const temp = mkdtempSync(join(tmpdir(), 'fretroom-benchmark-'))
const phone = process.env.PHONE === '1'
const seconds = Number(process.env.SECONDS_TO_PLAY || 60)
assert.ok(Number.isFinite(seconds) && seconds > 0)
const mode = process.env.RENDERER || 'auto'
const model = process.env.MODEL || 'acoustic'
const target = phone ? 30 : 60
let browser, local, site
try {
  let url
  if (process.env.HOSTED) {
    site = await preview({
      configFile: false,
      build: { outDir: dist },
      preview: { host: '127.0.0.1', port: 0 },
    })
    url = 'http://127.0.0.1:' + site.httpServer.address().port + '/playground.html'
  } else {
    execFileSync('python3', ['-m', 'zipfile', '-e', join(dist, zip), temp])
    local = spawn('python3', ['start.py', '--port', '0'], {
      cwd: join(temp, 'Fretroom-lessons'),
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [said] = await once(local.stdout.setEncoding('utf8'), 'data')
    url = said.match(/http:\/\/\S+/)[0]
  }
  const opening = new URL(url)
  opening.search = new URLSearchParams({
    program: 'motion', clip: 'Pattern', style: 'strum', guitar: model,
    ...(mode === 'webgl' && { gl: '1' }),
  })
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 850 },
    hasTouch: phone,
    deviceScaleFactor: Number(process.env.DPR || (phone ? 2 : 1)),
  })
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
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
  await page.addInitScript(() => {
    window.drew = false
    window.attacks = 0
    const proto = CanvasRenderingContext2D.prototype
    const draw = proto.drawImage
    proto.drawImage = function (...args) {
      if (this.canvas.closest('#stage')) window.drew = true
      return draw.apply(this, args)
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.attacks++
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
  assert.ok(state.layers.player && state.layers.hands && state.layers.guitar)
  assert.doesNotMatch(state.backend, /2D/)
  if (mode === 'webgpu') assert.match(state.backend, /WebGPU/i)
  if (mode === 'webgl') assert.match(state.backend, /WebGL/i)
  await page.evaluate(() => {
    const loop = document.querySelector('#loop')
    if (!loop.checked) loop.click()
  })
  await page.click('#play')
  await page.waitForFunction(() => player.time() > 50)
  const sample = await page.evaluate(async (seconds) => {
    await new Promise((done) => setTimeout(done, player.duration()))
    const times = [], stalls = []
    const observer = new PerformanceObserver((list) => {
      stalls.push(...list.getEntries().map((e) => e.duration))
    })
    observer.observe({ type: 'longtask' })
    window.drew = false
    window.attacks = 0
    const start = performance.now()
    let last = player.time(), changed = start, longestPause = 0, moved = false
    do {
      const t = await new Promise(requestAnimationFrame)
      if (window.drew && t >= start) times.push(t)
      window.drew = false
      const now = player.time()
      longestPause = Math.max(longestPause, performance.now() - changed)
      if (now !== last) {
        moved = true
        changed = performance.now()
      }
      last = now
    } while (performance.now() - start < seconds * 1000)
    observer.disconnect()
    const elapsed = performance.now() - start
    const playing = document.querySelector('#play span').textContent === 'Pause'
    player.pause()
    return { times, stalls, playing, elapsed, longestPause, moved, attacks: window.attacks }
  }, seconds)
  assert.deepEqual(errors, [])
  const { times, stalls, playing, elapsed, longestPause } = sample
  assert.ok(
    playing && times.length > 2 && sample.moved,
    JSON.stringify({ playing, frames: times.length, moved: sample.moved }),
  )
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b)
  const ms = (p) => +gaps[Math.floor((gaps.length - 1) * p)].toFixed(2)
  const fps = 1000 * times.length / elapsed
  console.log(JSON.stringify({
    version, browser: browser.version(), hosted: !!site, ...state, phone,
    ready, seconds, elapsed, longestPause, attacks: sample.attacks, frames: times.length, fps: +fps.toFixed(2), target,
    medianMs: ms(0.5), p95Ms: ms(0.95), worstMs: ms(1),
    longTasks: stalls.length, longestTask: Math.max(0, ...stalls),
  }))
  if (process.env.CHECK) {
    assert.ok(sample.attacks > 0, 'Silent strum')
    assert.ok(longestPause < 500, 'Playback stalled')
    assert.ok(fps >= target * 0.99 && ms(0.95) <= 1050 / target)
  }
} finally {
  await browser?.close()
  await site?.close()
  local?.kill()
  rmSync(temp, { recursive: true, force: true })
}
