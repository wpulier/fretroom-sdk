// Paired test of the built demo. The demo exposes its public object only inside this local server.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { statSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve, extname, join } from 'node:path'
import assert from 'node:assert/strict'
const results = (record) =>
  console.log(
    JSON.stringify({
      chrome: b.version?.(),
      dpr: viewport.deviceScaleFactor,
      ...record,
    }),
  )
const formats = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
}
const network = process.env.TEST === 'network'
const cores = process.argv.slice(2)
if (!cores.length) cores.push('dist')
const studio = process.env.STUDIO === '1' && !network
const options = {
  channel: 'chrome',
  args: [
    '--mute-audio',
    '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
  ],
}
const viewport = {
  viewport: { width: 1280, height: 850 },
  deviceScaleFactor: Number(process.env.DPR || 1),
}
const b = process.env.DISK
  ? await chromium.launchPersistentContext('', { ...options, ...viewport })
  : await chromium.launch(options)
async function run(root, gl) {
  const files = new Map(),
    errors = []
  const server = createServer((req, res) => {
    let f = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname)
    if (f === root) f = join(f, 'index.html')
    if (
      !f.startsWith(root + '/') ||
      !statSync(f, { throwIfNoEntry: false })?.isFile()
    ) {
      res.writeHead(404)
      return res.end()
    }
    if (!files.has(f)) {
      let data = readFileSync(f)
      if (f.endsWith('/overview.js'))
        data = Buffer.from(
          data
            .toString()
            // Loading is measured as the page is. The drawing alone can also be
            // measured with the light guitar, as in the tables of earlier releases.
            .replaceAll(
              "quality: 'studio'",
              studio || network ? "quality: 'studio'" : "quality: 'study'",
            )
            .replace(
              "flat = g.backend === '2D'",
              "window.g = g; flat = g.backend === '2D'",
            )
            .replace(
              "input: 'select',",
              "renderer: '" + (gl ? 'webgl2' : 'auto') + "', input:'select',",
            ),
        )
      const compress = network && /\.(html|js|css|svg|json)$/.test(f)
      if (compress) data = gzipSync(data, { level: 6 })
      const headers = {
        'content-type': formats[extname(f)] || 'application/octet-stream',
        'cache-control': 'max-age=3600',
        'content-length': data.length,
      }
      if (compress) headers['content-encoding'] = 'gzip'
      files.set(f, { headers, data })
    }
    const { data, headers } = files.get(f)
    res.writeHead(200, headers)
    res.end(data)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const page = await b.newPage(viewport)
  try {
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
    })
    page.on('console', (m) => {
      if (m.type() === 'error') {
        console.error(m.text().slice(0, 500))
        errors.push(m.text().slice(0, 130))
      }
    })
    if (network) {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 40,
        downloadThroughput: 3125000,
        uploadThroughput: 1250000,
      })
    }
    await page.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window)
      const s = (window.stat = { draws: [], play: [], ready: 0, audio: 0 })
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        s.audio++
        return start.call(this, ...args)
      }
      const orig = CanvasRenderingContext2D.prototype.drawImage
      let active = null
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.closest('#demoGuitar') && active) active.render = true
        return orig.apply(this, args)
      }
      window.requestAnimationFrame = (f) =>
        raf((stamp) => {
          const token = (active = {
            stamp,
            render: false,
            start: performance.now(),
          })
          try {
            f(stamp)
          } finally {
            const end = performance.now()
            if (token.render)
              s.draws.push({
                start: token.start,
                end,
                work: end - token.start,
                stamp,
                time: Number(document.getElementById('timeline').value),
              })
            active = null
          }
        })
      window.next = () => new Promise((r) => raf(r))
      window.meter = (ds) => {
        const p = (a, q = 0.5) =>
          +(
            a.slice().sort((x, y) => x - y)[Math.floor((a.length - 1) * q)] || 0
          ).toFixed(2)
        const time = ds.map((x) => x.work)
        const gaps = ds.slice(1).map((x, i) => x.end - ds[i].end)
        const span = ds.at(-1).end - ds[0].end
        return {
          frames: ds.length,
          draw50: p(time),
          draw95: p(time, 0.95),
          gap50: p(gaps),
          gap95: p(gaps, 0.95),
          fps: +((1000 * (ds.length - 1)) / span).toFixed(1),
          over20: gaps.filter((t) => t > 20).length,
        }
      }
      new MutationObserver((l, obs) => {
        if (
          window.g &&
          !document.getElementById('previewFrame') &&
          document.getElementById('waiting')?.hidden &&
          s.draws.length
        ) {
          obs.disconnect()
          s.ready = performance.now()
        }
      }).observe(document, { childList: true, subtree: true, attributes: true })
    })
    const host = 'http://127.0.0.1:' + server.address().port + '/'
    const trial = root.split('/').at(-1)
    const load = async (warm) => {
      if (warm) await page.goto('about:blank')
      await page.goto(host, { waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => stat.ready > 0, null, { timeout: 40000 })
      const metric = await page.evaluate(() => ({
        backend: g.backend,
        readyMs: Math.round(stat.ready),
        bytes: performance
          .getEntriesByType('resource')
          .reduce((s, r) => s + r.transferSize, 0),
        model: g.snapshot().instrument,
        details: g.snapshot().quality,
        draws: stat.draws.length,
        large: performance
          .getEntriesByType('resource')
          .filter((r) => r.transferSize > 100000)
          .map((r) => [
            new URL(r.name).pathname.split('/').at(-1),
            r.transferSize,
            Math.round(r.startTime),
            Math.round(r.responseEnd),
          ]),
      }))
      results({
        trial,
        phase: warm ? 'warm' : 'cold',
        ...metric,
        ...(process.env.DISK ? { persistent: true } : {}),
      })
      assert.equal(metric.backend, gl ? 'WebGL 2' : 'WebGPU')
      return metric.backend
    }
    const backend = await load(false)
    if (network) {
      const result = await page.evaluate(async () => {
        const count = () =>
          performance
            .getEntriesByType('resource')
            .reduce((s, r) => s + r.transferSize, 0)
        const t = performance.now(),
          bytes = count()
        if (g.snapshot().quality !== 'studio') {
          await g.prepareQuality('acoustic')
          g.set({ quality: 'studio' })
          await next()
          await next()
          if (
            g.snapshot().quality !== 'studio' ||
            g.snapshot().hands !== 'both'
          )
            throw Error('Studio unavailable')
        }
        return {
          extraBytes: count() - bytes,
          addedMs: Math.round(performance.now() - t),
          readyMs: Math.round(performance.now()),
          details: g.snapshot().quality,
        }
      })
      results({ trial, phase: 'full-acoustic', ...result })
      await load(true)
    } else
      for (const model of ['acoustic', 'electric']) {
        const out = await page.evaluate(
          async ({ model, studio }) => {
            const button = document.querySelector('[data-kind=' + model + ']')
            if (g.snapshot().instrument !== model) {
              button.click()
              const until = performance.now() + 30000
              while (g.snapshot().instrument !== model) {
                if (performance.now() > until)
                  throw Error('Guitar switch timed out')
                await next()
              }
            }
            const bend = document.querySelector('[data-clip=Bend]')
            bend.click()
            const until = performance.now() + 30000
            do {
              if (performance.now() > until) throw Error('No example')
              await next()
            } while (document.getElementById('go').disabled)
            const slider = document.getElementById('timeline')
            slider.value = 0
            slider.dispatchEvent(new Event('input'))
            await next()
            await next()
            if (studio) {
              await g.prepareQuality(model)
              g.set({ quality: 'studio' })
              await next()
              await next()
            }
            await g.shown()
            const start = g.snapshot()
            if (
              start.instrument !== model ||
              start.hands !== 'both' ||
              !(studio ? ['studio'] : ['study', 'studio']).includes(
                start.quality,
              )
            )
              throw Error('Wrong demo state')
            const base = start.camera,
              rows = []
            for (const action of ['orbit', 'zoom']) {
              const set = [],
                startDraw = stat.draws.length
              const read = () => g.project(2, 7)
              const a = read()
              let shift = 0
              for (let i = 0; i < 36; i++) {
                const u = Math.sin((2 * Math.PI * (i + 1)) / 36)
                const t = performance.now()
                g.set({
                  camera:
                    action === 'orbit'
                      ? {
                          orbit: [
                            base.orbit[0] + 0.23 * u,
                            base.orbit[1] + 0.175 * u,
                          ],
                        }
                      : { zoom: base.zoom * (1 + 0.22 * u) },
                })
                set.push(performance.now() - t)
                await next()
                if (i === 8) {
                  const b = read()
                  shift = Math.hypot(a[0] - b[0], a[1] - b[1])
                }
              }
              if (shift < 1) throw Error('Stationary projection')
              const ds = stat.draws.slice(-32)
              if (stat.draws.length - startDraw < 32 || ds.length !== 32)
                throw Error('Missed draw')
              rows.push({
                phase: action,
                details: start.quality,
                ...meter(ds),
                setMedian: set.sort((a, b) => a - b)[17],
                shift: +shift.toFixed(1),
              })
              g.set({ camera: base })
              await next()
              await next()
            }
            return rows
          },
          { model, studio },
        )
        for (const row of out) results({ trial, backend, model, ...row })
        for (const clip of ['Bend', 'TAB', 'Chords']) {
          await page.evaluate(async (clip) => {
            const btn = document.querySelector('[data-clip=' + clip + ']')
            const a = performance.now()
            btn.click()
            do await next()
            while (document.getElementById('go').disabled)
            stat.clipMs = performance.now() - a
            await next()
            await next()
            stat.audio = 0
            stat.draws = []
            document
              .getElementById('go')
              .addEventListener(
                'click',
                () => (stat.clicked = performance.now()),
                { once: true, capture: true },
              )
          }, clip)
          await page.locator('#go').click()
          const r = await page.evaluate(async (moving) => {
            const t = performance.now()
            const base = g.snapshot().camera,
              u0 = g.project(2, 7)
            let movingShift = 0

            while ((stat.draws.at(-1)?.time ?? 0) < 1710) {
              if (moving) {
                const z = Math.sin((performance.now() - t) / 180)
                g.set({
                  camera: {
                    orbit: [base.orbit[0] + 0.23 * z, base.orbit[1] + 0.16 * z],
                    zoom: base.zoom * (1 + 0.16 * z),
                  },
                })
                const u = g.project(2, 7)
                movingShift = Math.max(
                  movingShift,
                  Math.hypot(u[0] - u0[0], u[1] - u0[1]),
                )
              }
              if (performance.now() - t > 12000)
                throw Error(
                  'Playback stalled ' + JSON.stringify(stat.draws.slice(-3)),
                )
              await next()
            }
            document.getElementById('go').click()
            const ds = stat.draws.filter((x) => x.time > 120 && x.time <= 1700)
            if (ds.length < 5 || stat.audio === 0)
              throw Error('No playback or audio')
            if (moving && movingShift < 1) throw Error('Static view')
            if (moving) g.set({ camera: base })
            return {
              phase: moving ? 'moving' : 'playing',
              movingShift: moving ? +movingShift.toFixed(1) : undefined,
              ...meter(ds),
              clipSetupMs: Math.round(stat.clipMs),
              playToAdvanceMs: Math.round(
                stat.draws.find((x) => x.time > 0).end - stat.clicked,
              ),
              sources: stat.audio,
            }
          }, process.env.TEST === 'moving')
          results({ trial, backend, model, clip, ...r })
        }
      }
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
    server.close()
  }
}
try {
  for (const gl of network
    ? [false]
    : process.env.GL
      ? [true]
      : process.env.AUTO
        ? [false]
        : [false, true]) {
    for (const root of gl ? [...cores].reverse() : cores)
      await run(resolve(root), gl)
  }
} finally {
  await b.close()
}
