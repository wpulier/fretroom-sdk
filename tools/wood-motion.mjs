// Re-render a fixed scene through the packaged WebGL path. The lens, zoom,
// hands and lighting must be identical on the two visits to each instant.
import { flash, timber } from './wood-flash.mjs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = process.env.SHOTS || 'test-results/wood'
mkdirSync(dir, { recursive: true })
const server = await preview({
  configFile: false,
  publicDir: false,
  build: { outDir: process.argv[2] || 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await chromium.launch({
  ...(process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const kind of process.env.MODEL
    ? [process.env.MODEL]
    : ['acoustic', 'electric']) {
    const page = await browser.newPage({
      viewport: { width: 576, height: 360 },
    })
    page.on('pageerror', (e) => console.error(e))
    await page.route(url + '/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<body style="margin:0;background:#343639"><div id="stage" style="height:100vh"></div></body>',
      }),
    )
    await page.goto(url)
    const meta = await page.evaluate(
      async ({ kind, view }) => {
        const { createGuitar, version } = await import('/sdk/guitar.js')
        const { build } = await import('/pieces.js')
        const { camera } = await import('/camera.js')
        const params = {
          strings: 'D - D U - U D U',
          frets: '0 2 2 0 0 0',
          bpm: 96,
          kind,
          style: 'pick',
        }
        const { value } = await build('strum', params)
        const shot = camera(
          { width: 576, height: 360 },
          { view, kind, zoom: 1 },
          null,
          0,
        )
        const initial = {
          instrument: kind,
          quality: 'studio',
          hands: 'both',
          lighting: 'player',
          labels: 'none',
          camera: shot,
          rig: { body: { visible: true, follow: 1 } },
        }
        const guitar = await createGuitar(document.querySelector('#stage'), {
          initial,
          adaptive: false,
          renderer: 'webgl2',
          assets: '/sdk/',
        })
        await guitar.prepareQuality()
        Object.assign(value[0].set, initial)
        const clip = guitar.program(value)
        const canvas = document.querySelector('canvas')
        window.pose = async (t) => {
          clip.seek(t)
          await guitar.shown()
          return canvas.toDataURL()
        }
        await window.pose(0)
        return [version, guitar.backend, canvas.width, canvas.height]
      },
      { kind, view: process.env.VIEW || 'front' },
    )
    console.log(kind, meta)
    const times = Array.from(
      { length: Number(process.env.FRAMES || 17) },
      (_, i) =>
        Number(process.env.FROM || 0) + i * Number(process.env.STEP || 8),
    )
    assert.equal(meta[1], 'WebGL 2')
    const keep = new Map()
    const series = []
    let largest = 0
    for (const t of [
      ...times,
      ...[...times].reverse().filter((_, i) => i % 4 === 0),
    ]) {
      const png = await page.evaluate((t) => window.pose(t), t)
      if (keep.has(t)) {
        assert.equal(
          png === keep.get(t),
          true,
          'frame changed on seek ' + kind + ' ' + t,
        )
      } else {
        if (!process.env.VIEW) {
          assert.deepEqual(meta.slice(2), [720, 450])
          series.push(await page.evaluate(timber))
          if (series.length >= 3) {
            const event = flash(...series.slice(-3))
            largest = Math.max(largest, event.largest)
            if (event.largest > 12)
              console.error(kind, 'flash at', times[series.length - 2], event)
          }
        }
        keep.set(t, png)
        writeFileSync(
          dir + '/' + kind + '-' + t + '.png',
          Buffer.from(png.split(',')[1], 'base64'),
        )
      }
    }
    console.log(
      'Reversed seeks matched',
      kind,
      'largest isolated luma change',
      largest,
    )
    assert.ok(largest <= 12, kind + ' wood flash')
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
