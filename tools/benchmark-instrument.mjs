// CPU cost of the whole public instrument in Chromium, before rendering.
// Compare the bundles inside two actual lesson ZIPs on identical score times.
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { build } from '../dist/pieces.js'

const previous = process.env.PREVIOUS_DIST
assert.ok(previous, 'Provide PREVIOUS_DIST pointing to an earlier built site')
const temp = mkdtempSync(join(tmpdir(), 'fretroom-instrument-'))
let browser
try {
  const versions = [previous, 'dist'].map((dist, i) => {
    const { version, zip, sha256 } = JSON.parse(
      readFileSync(join(dist, 'space.json')),
    )
    const file = join(dist, zip)
    assert.equal(
      createHash('sha256').update(readFileSync(file)).digest('hex'),
      sha256,
    )
    execFileSync('python3', [
      '-m',
      'zipfile',
      '-e',
      file,
      join(temp, String(i)),
    ])
    return version
  })
  assert.notEqual(...versions)
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const session = await page.context().newCDPSession(page)
  await session.send('Performance.enable', { timeDomain: 'threadTicks' })
  const cpu = async () => {
    const { metrics } = await session.send('Performance.getMetrics')
    return metrics.find((m) => m.name === 'ThreadTime').value
  }
  // An isolated document with the same Three installation for both packages.
  const base = 'http://127.0.0.1/'
  await page.route('**/*', (route) => {
    const { pathname, origin } = new URL(route.request().url())
    assert.equal(origin + '/', base)
    if (pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<script type="importmap">' +
          JSON.stringify({
            imports: {
              three: './three/build/three.webgpu.js',
              'three/webgpu': './three/build/three.webgpu.js',
              'three/tsl': './three/build/three.tsl.js',
              'three/addons/': './three/examples/jsm/',
            },
          }) +
          '</script>',
      })
    if (pathname.startsWith('/three/'))
      return route.fulfill({ path: join('node_modules', pathname) })
    assert.match(pathname, /^\/[01]\/sdk\//)
    return route.fulfill({
      path: join(temp, pathname[1], 'Fretroom-lessons', pathname.slice(3)),
    })
  })
  await page.goto(base)
  const checks = []
  for (const model of ['electric', 'acoustic']) {
    const { value, duration } = await build('strum', {
      strings: 'D - D U - U D U',
      frets: '0 2 2 0 0 0',
      bpm: 96,
      kind: model,
      style: 'pick',
    })
    assert.equal(duration, 2500)
    value[0].set.rig.body = { visible: true, follow: 1 }
    await page.evaluate(
      async ({ model, value }) => {
        window.takes = []
        for (const i of [0, 1]) {
          const { createInstrument } = await import(
            '/' + i + '/sdk/instrument.js'
          )
          const instrument = await createInstrument({
            model,
            assets: '/' + i + '/sdk/',
            gpuHands: false,
            initial: { hands: 'both' },
          })
          instrument.program(structuredClone(value))
          window.takes.push(instrument)
        }
      },
      { model, value },
    )
    const times = [0, 0]
    const batch = 15,
      bars = 5,
      frames = 150
    // Sample batches to amortize the timing calls. Alternate which runs first.
    for (let bar = 0; bar <= bars; bar++) {
      for (let start = 0; start < frames; start += batch) {
        for (const i of (bar + start / batch) % 2 ? [1, 0] : [0, 1]) {
          const before = await cpu()
          await page.evaluate(
            ({ i, start, batch }) => {
              const g = window.takes[i],
                shutter = 1000 / 60
              for (let f = start; f < start + batch; f++) {
                const report = g.updateAt(f * shutter, { shutter })
                if (!report.pick || !report.fret || !report.plectrum)
                  throw Error('Incomplete pose')
              }
            },
            { i, start, batch },
          )
          const elapsed = (await cpu()) - before
          if (bar) times[i] += elapsed
        }
      }
    }
    await page.evaluate(() => window.takes.forEach((g) => g.destroy()))
    assert.ok(
      times.every((t) => t > 0),
      'Chromium thread timing unavailable',
    )
    const saved = 100 * (1 - times[1] / times[0])
    console.log(
      JSON.stringify({
        model,
        versions,
        browser: browser.version(),
        frames: bars * frames,
        threadMean: times.map(
          (t) => +((1000 * t) / (bars * frames)).toFixed(3),
        ),
        cpuSavedPercent: +saved.toFixed(2),
      }),
    )
    if (process.env.CHECK && saved < 20) checks.push(model)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(checks, [], 'Instrument CPU target missed')
} finally {
  await browser?.close()
  rmSync(temp, { recursive: true, force: true })
}
