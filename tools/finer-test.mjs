// A page shows a guitar with both hands on it, and later its finer parts, whose
// programs the driver has to make first. The hands must stay in the settled picture,
// the picture must follow the lens meanwhile, and take the finer parts once all of
// them are there.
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
  for (const renderer of ['auto', 'webgl2'])
    for (const instrument of ['acoustic', 'electric']) {
      // A new context has no programs from an earlier visit.
      const context = await browser.newContext({
        viewport: { width: 1100, height: 740 },
      })
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.route(url + '/check', (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: '<div id="mount" style="height:520px"></div>',
        }),
      )
      // The hands are worked out while the models load, in tasks that wait until the
      // page has nothing better to do. Any of them can come after the first picture,
      // so hold back the last one, the last two and so on until it is there.
      let load, loading
      await page.route('**/*.glb', async (r) => {
        await loading
        await r.continue()
      })
      const visit = async (most) => {
        loading = new Promise((done) => (load = done))
        await page.goto(url + '/check')
        await page.evaluate(
          async ({ renderer, instrument, most }) => {
            const post = scheduler.postTask.bind(scheduler),
              late = []
            window.tasks = 0
            scheduler.postTask = (job, o) => {
              if (o?.priority !== 'background' || window.settled)
                return post(job, o)
              if (++tasks <= most) return post(job, o)
              return new Promise((done) => late.push(() => done(post(job, o))))
            }
            const { createGuitar } = await import('/sdk/guitar.js')
            window.made = createGuitar(document.querySelector('#mount'), {
              assets: '/sdk/',
              renderer,
              initial: { instrument, hands: 'both', quality: 'study' },
            }).then(async (g) => {
              window.g = g
              await g.shown()
              window.settled = true
              for (const go of late) go()
              await new Promise((r) => setTimeout(r, 700))
            })
          },
          { renderer, instrument, most },
        )
        // Until nothing more happens without the models.
        let before = -1
        while (before !== (before = await page.evaluate(() => tasks)))
          await page.waitForTimeout(700)
        load()
        await page.evaluate(() => made)
        return before
      }
      const tasks = await visit(Infinity),
        visits = 4
      let hands = 0
      for (let k = 1; k <= visits; k++) {
        await visit(tasks - k)
        // The view turns, and nothing else changes. At the bottom right there is only
        // the fretting hand.
        hands += await page.evaluate(async () => {
          g.set({ camera: { light: 0.01 } })
          await g.shown()
          const canvas = document.querySelector('#mount canvas'),
            { width, height } = canvas
          const copy = new OffscreenCanvas(width, height).getContext('2d')
          copy.drawImage(canvas, 0, 0)
          const from = Math.round(0.62 * width)
          const { data } = copy.getImageData(from, 0, width - from, height)
          let skin = 0
          for (let i = 3; i < data.length; i += 4) if (data[i] > 200) skin++
          return skin > 0.002 * width * height ? 1 : 0
        })
      }
      const seen = await page.evaluate(async () => {
        const [a, b] = [0.5, 0.6]
        g.set({ camera: { orbit: [a, b] } })
        await g.shown()
        // What lies outside the picture is made once the page rests.
        await new Promise((r) => setTimeout(r, 2500))
        await g.prepareQuality()
        let drawn = 0
        const draw = CanvasRenderingContext2D.prototype.drawImage
        CanvasRenderingContext2D.prototype.drawImage = function (...args) {
          if (this.canvas.isConnected) drawn++
          return draw.apply(this, args)
        }
        const { zoom } = g.snapshot().camera
        g.set({ quality: 'studio' })
        let whole = 0
        const from = performance.now()
        void g.shown().then(() => (whole = performance.now() - from))
        let pictures = 0,
          missed = 0
        for (let i = 0; i < 90 || (!whole && i < 2000); i++) {
          const u = Math.sin(i / 9)
          g.set({
            camera: {
              orbit: [a + 0.2 * u, b + 0.1 * u],
              zoom: zoom * (1 + 0.2 * u),
            },
          })
          const before = drawn
          await new Promise((r) => requestAnimationFrame(r))
          await new Promise((r) => setTimeout(r))
          pictures++
          if (drawn === before) missed++
        }
        const { quality } = g.snapshot()
        g.destroy()
        return { pictures, missed, whole: Math.round(whole), quality }
      })
      const said = `${renderer} ${instrument}: hands on ${hands} of ${visits} visits, ${seen.missed} of ${seen.pictures} pictures stood still, whole after ${seen.whole} ms`
      console.log(said)
      assert.deepEqual(errors, [])
      assert.equal(hands, visits, said)
      assert.equal(seen.quality, 'studio')
      assert.ok(seen.whole > 0, said)
      assert.ok(seen.missed <= 2, said)
      await context.close()
    }
  console.log('PASS hands and finer parts come in')
} finally {
  await browser.close()
  await new Promise((done) => server.httpServer.close(done))
}
