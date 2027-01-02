// Play a continuous practice loop through the same prepared cues as the studio.
// Block the UI across a seam and measure actual output on the audio thread.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'
import { monitorOutput } from './lesson-metrics.mjs'

const site = await preview({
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
  build: { outDir: resolve(process.argv[2] || 'dist') },
  preview: { host: '127.0.0.1', port: 0 },
})
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: 'chrome' }),
    args: ['--mute-audio'],
  })
  const origin = 'http://127.0.0.1:' + site.httpServer.address().port
  for (const guitar of ['acoustic', 'electric']) {
    const page = await browser.newPage()
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url())
      if (u.origin !== origin && u.protocol.startsWith('http'))
        return route.abort()
      return route.continue()
    })
    await page.addInitScript(monitorOutput)
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.context instanceof AudioContext) {
          window.outputClock = this.context
          if (this.loop) window.repeating = this
        }
        return start.apply(this, args)
      }
    })
    await page.goto(
      origin +
        '/playground.html?program=motion&clip=Pattern&style=strum&flat=1&guitar=' +
        guitar,
    )
    await settled(page)
    await page.check('#loop')
    await page.click('#play')
    // The first downstroke is 156 ms into the pattern. Check that opening
    // silence separately from the continuous ringing on subsequent passes.
    await page.waitForFunction(() => window.outputClock && player.time() > 300)
    const reading = await page.evaluate(async () => {
      await window.measureOutput('reset')
      const until = performance.now() + 20000
      while (player.time() < 1750 || player.time() > 2150) {
        if (performance.now() >= until) throw Error('Could not reach loop seam')
        await new Promise(requestAnimationFrame)
      }
      const start = outputClock.currentTime
      // A render blocks the main thread after the last scheduled beat.
      while (outputClock.currentTime - start < 1.6) {
        if (performance.now() >= until) throw Error('Audio clock stopped')
      }
      const sample = await window.measureOutput('read')
      const loop = window.repeating
      const pcm = loop?.buffer.getChannelData(0)
      return {
        ...sample,
        duration: player.duration(),
        period: loop && loop.buffer.duration - loop.loopStart,
        first:
          pcm &&
          pcm.findIndex((v) => Math.abs(v) > 1e-6) / loop.buffer.sampleRate,
      }
    })
    console.log(guitar, reading)
    assert.equal(reading.duration, 2500)
    assert.ok(reading.audioSeconds >= 1.55)
    assert.equal(reading.interruptions, 0)
    assert.ok(Math.abs(reading.period - 2.5) < 1e-6)
    assert.ok(Math.abs(reading.first - 0.156) < 0.002)
    await page.close()
  }
} finally {
  await browser?.close()
  await site.close()
}
