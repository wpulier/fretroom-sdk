// A string or a fret thinner than a pixel must stay one even line, also while
// the view moves. Reads the light along each one from pictures of the page.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = process.env.LAB_URL
  ? null
  : await preview({
      configFile: false,
      publicDir: false,
      preview: { host: '127.0.0.1', port: 0 },
    })
const url =
  process.env.LAB_URL ??
  'http://127.0.0.1:' + server.httpServer.address().port + '/'
// How uneven a line may be over a few pixels, and how much of that may change
// from one step of a slow turn to the next. Shares of its own brightness.
const uneven = { string: 0.04, fret: 0.15 },
  crawl = { string: 0.03, fret: 0.015 }
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const bad = []
try {
  for (const renderer of (process.env.RENDERERS ?? 'auto,webgl2').split(','))
    for (const [width, height, scale] of [
      [1100, 520, 1],
      [1100, 520, 1.5],
      [1100, 520, 2],
      [390, 300, 1],
      [390, 300, 2],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: scale,
      })
      await page.route('**/thin', (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: `<style>body{margin:0}</style><div id="mount" style="height:${height}px"></div>`,
        }),
      )
      await page.goto(url + 'thin')
      await page.evaluate(
        async ([renderer, assets]) => {
          const { createGuitar } = await import(assets + 'guitar.js')
          window.g = await createGuitar(document.querySelector('#mount'), {
            assets,
            renderer,
          })
        },
        [renderer, new URL('sdk/', url).pathname],
      )
      const rows = []
      for (let step = 0; step < 5; step++) {
        const lines = await page.evaluate(async (step) => {
          await g.set({
            camera: {
              horizontal: true,
              orbit: [0.35, 0.1 + step * 0.0013],
              range: [1, 12],
            },
          })
          await g.shown?.()
          await new Promise((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(done)),
            ),
          )
          const at = (id, x, z) => g.projectPart(id, [x, 0, z])
          return {
            // Only between the frets, where nothing else passes behind.
            string: [1, 2, 6].flatMap((s) =>
              [5, 6, 7].map((f) => {
                const p = g.project(s, f),
                  q = g.project(s, f + 1)
                const to = (k) => p.map((v, i) => v + k * (q[i] - v))
                return [to(-0.3), to(0.3)]
              }),
            ),
            fret: [5, 6, 8].map((f) => [
              at('fret.0' + f, -14, 0),
              at('fret.0' + f, 14, 0),
            ]),
          }
        }, step)
        // What a new view needs may still be on its way.
        let shot, was
        for (let same = 0; same < (step ? 1 : 3);) {
          was = shot
          await page.waitForTimeout(step ? 60 : 400)
          shot = (await page.screenshot()).toString('base64')
          const { drawn } = await page.evaluate(read, [shot, {}, scale])
          same = drawn && shot === was ? same + 1 : 0
        }
        rows.push(await page.evaluate(read, [shot, lines, scale]))
      }
      for (const kind of ['string', 'fret']) {
        const each = rows[0][kind].map((_, i) => rows.map((r) => r[kind][i]))
        const rough = Math.max(...each.flat().map((l) => l.rough))
        const moved = Math.max(
          ...each.map((l) =>
            Math.max(
              ...l.slice(1).map((now, i) => {
                const was = l[i]
                const d = now.fine.flatMap((v, k) =>
                  k < was.fine.length ? [v - was.fine[k]] : [],
                )
                return Math.hypot(...d) / Math.sqrt(d.length)
              }),
            ),
          ),
        )
        const name = `${renderer} ${width}x${height} at ${scale}: ${kind}s`
        console.log(
          `${name} uneven ${rough.toFixed(3)}, crawling ${moved.toFixed(3)}`,
        )
        if (rough > uneven[kind] || moved > crawl[kind]) bad.push(name)
      }
      await page.close()
    }
} finally {
  await browser.close()
  server?.httpServer.close()
}
assert.deepEqual(bad, [], 'Lines that come apart or crawl')

async function read([shot, lines, scale]) {
  const image = new Image()
  image.src = 'data:image/png;base64,' + shot
  await image.decode()
  const canvas = new OffscreenCanvas(image.width, image.height)
  const c = canvas.getContext('2d')
  c.drawImage(image, 0, 0)
  const { data } = c.getImageData(0, 0, image.width, image.height)
  const light = (x, y) => {
    const u = x - 0.5,
      v = y - 0.5,
      i = Math.floor(u),
      j = Math.floor(v)
    let sum = 0
    for (const [a, b, w] of [
      [0, 0, (1 - u + i) * (1 - v + j)],
      [1, 0, (u - i) * (1 - v + j)],
      [0, 1, (1 - u + i) * (v - j)],
      [1, 1, (u - i) * (v - j)],
    ]) {
      const k = 4 * ((j + b) * image.width + i + a)
      sum += w * (0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2])
    }
    return sum
  }
  const follow = ([p, q], reach) => {
    const [ax, ay, bx, by] = [...p, ...q].map((v) => v * scale)
    const n = Math.hypot(bx - ax, by - ay),
      dx = (bx - ax) / n,
      dy = (by - ay) / n
    // Everything a line adds across its width, step by step along it.
    const all = []
    for (let s = 0; s <= n; s++) {
      let sum = 0
      for (let r = -reach; r <= reach; r += 0.5)
        sum += light(ax + dx * s - dy * r, ay + dy * s + dx * r) / 2
      all.push(sum)
    }
    return all
  }
  const even = (all) => {
    const half = 6
    const fine = [],
      mean = all.reduce((a, b) => a + b) / all.length
    for (let i = half; i < all.length - half; i++) {
      const near = all.slice(i - half, i + half + 1)
      fine.push((all[i] - near.reduce((a, b) => a + b) / near.length) / mean)
    }
    return { rough: Math.hypot(...fine) / Math.sqrt(fine.length), fine }
  }
  return {
    // The page is white until the guitar is there.
    drawn: light(image.width / 2, image.height / 2) < 220,
    ...Object.fromEntries(
      Object.entries(lines).map(([kind, list]) => [
        kind,
        list.map((l) => even(follow(l, kind === 'fret' ? 2 : 1.5))),
      ]),
    ),
  }
}
