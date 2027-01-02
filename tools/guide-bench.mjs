// One local score, three layouts, the same audio-thread meter as test:studio.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { frameMetrics, monitorOutput } from './lesson-metrics.mjs'
import { settled } from './on-page.mjs'

const site = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'guide-audio',
      configurePreviewServer(server) {
        server.middlewares.use('/__qa-meter.js', (_, res) => {
          res.setHeader('Content-Type', 'text/javascript')
          res.end(readFileSync('tools/output-meter.js'))
        })
      },
    },
  ],
})
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: ['--mute-audio', '--disable-webgl'],
})
try {
  const music = {
    kind: 'events',
    timebase: 'ms',
    instrument: 'acoustic',
    events: Array.from({ length: 64 }, (_, i) => ({
      at: i * 125,
      duration: 125,
      frets: [0, 2, 2, 1, 0, 0],
      stroke: i % 2 ? 'up' : 'down',
    })),
  }
  for (const layout of ['hidden', 'minimal', 'pinned']) {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 870 },
    })
    await page.addInitScript(monitorOutput)
    await page.goto(
      'http://127.0.0.1:' +
        site.httpServer.address().port +
        '/playground.html?flat=1&play=pattern&style=travis',
    )
    await settled(page)
    await page.evaluate((layout) => {
      for (const el of document.querySelectorAll('#guideModes [data-name]')) {
        const pin =
          layout === 'pinned' ||
          (layout === 'minimal' &&
            ['placement', 'next'].includes(el.dataset.name))
        if (el.value === (pin ? 'pin' : 'hide')) el.click()
      }
      document.getElementById('saveDefaults').click()
      window.started = performance.now()
    }, layout)
    await page
      .locator('#setFile')
      .setInputFiles({
        name: 'dense.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ music })),
      })
    await page.waitForFunction(
      () =>
        player.state.key === 'music' ||
        document.querySelector('#importError').textContent.trim(),
    )
    await settled(page)
    assert.equal((await page.textContent('#importError')).trim(), '')
    if (layout === 'hidden') await page.click('#closeGuide')
    const reading = await page.evaluate(async () => {
      const prepareMs = performance.now() - window.started
      const seeks = []
      for (const at of [4125, 625, 7250, 2250, 5250, 1500, 3250, 0]) {
        const before = performance.now()
        player.seek(at)
        if (player.timeline().at(player.time()).current.at !== at)
          throw Error('wrong position')
        await new Promise(requestAnimationFrame)
        seeks.push(performance.now() - before)
      }
      return {
        prepareMs,
        actions: player.timeline().actions.length,
        seekMedianMs: seeks.sort((a, b) => a - b)[4],
        seekMaxMs: seeks.at(-1),
      }
    })
    assert.equal(reading.actions, 64)
    await page.click('#play')
    await page.waitForFunction(
      () => window.measureOutput && player.time() > 250,
    )
    const sample = await page.evaluate(async () => {
      await measureOutput('reset')
      const start = performance.now(),
        times = []
      while (performance.now() - start < 3000) {
        await new Promise(requestAnimationFrame)
        times.push(performance.now())
      }
      return {
        start,
        times,
        elapsed: performance.now() - start,
        ...(await measureOutput('read')),
      }
    })
    const { fps, stalls, worstMs } = frameMetrics(sample, 60)
    const missed = sample.times
      .slice(1)
      .reduce(
        (n, t, i) =>
          n + Math.max(0, Math.round(((t - sample.times[i]) * 60) / 1000) - 1),
        0,
      )
    console.log(
      layout,
      JSON.stringify(
        {
          ...reading,
          fps,
          missed,
          stalls,
          worstMs,
          interruptions: sample.interruptions,
          audioSeconds: sample.audioSeconds,
        },
        (_, n) => (typeof n === 'number' ? +n.toFixed(2) : n),
      ),
    )
    assert.equal(sample.interruptions, 0)
    assert.ok(sample.audioSeconds > 2.8)
    await page.close()
  }
} finally {
  await browser.close()
  await site.close()
}
