// Play a continuous practice loop through the same prepared cues as the studio.
// Block the UI across a seam and measure actual output on the audio thread.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'
import { audioClockOK, monitorOutput } from './lesson-metrics.mjs'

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
  const sync = process.argv.includes('--sync')
  for (const guitar of sync ? ['acoustic'] : ['acoustic', 'electric']) {
    const page = await browser.newPage()
    if (sync) page.on('console', msg => {
      if (msg.text().startsWith('Sync sample')) console.log(msg.text())
    })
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
          if (this.loop) {
            window.repeating = this
            window.loopStartTime = args[0] - (args[1] ?? 0)
          }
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
    if (sync) {
      const input = { kind:'events', bpm:120, meter:[3,4], events:
        Array.from({length:6}, (_,i) => ({notes:[{string:i+1, fret:0}],duration:.5})) }
      await page.locator('#setFile').setInputFiles({
        name:'Sync.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(input)),
      })
      await page.waitForFunction(() => player.state.key === 'music' && player.duration() === 1500)
      await settled(page)
    }
    await page.check('#loop')
    await page.click('#play')
    // The first downstroke is 156 ms into the pattern. Check that opening
    // silence separately from the continuous ringing on subsequent passes.
    await page.waitForFunction(() => window.outputClock && player.time() > 300)
    if (sync) {
      const stats = await page.evaluate(async () => {
        await measureOutput('reset')
        const start = performance.now(), audio = outputClock.currentTime
        let error = 0, frames = 0, reportAt = 60000
        const period = repeating.buffer.duration - repeating.loopStart
        while (performance.now() - start < 600000 || outputClock.currentTime - audio < 600) {
          if (performance.now() - start > 620000) throw Error('Audio failed to keep up for ten minutes')
          await new Promise(requestAnimationFrame)
          const t = (outputClock.currentTime - loopStartTime) / period
          const phase = player.time() / player.duration()
          const delta = t - phase
          error = Math.max(error, Math.abs(delta - Math.round(delta)) * period * 1000)
          frames++
          if (performance.now() - start >= reportAt) {
            console.log('Sync sample', Math.round((performance.now()-start)/1000),
              (outputClock.currentTime-audio).toFixed(3), error.toFixed(3))
            reportAt += 60000
          }
        }
        return { ...await measureOutput('read'), frames, error, period,
          elapsed: (performance.now()-start)/1000, clock: outputClock.currentTime-audio }
      })
      console.log('Ten-minute audio clock and score cursor', stats)
      assert.equal(stats.interruptions,0)
      assert.ok(stats.audioSeconds >= 599 && stats.frames >= 600)
      assert.ok(audioClockOK({ ...stats, elapsed:stats.elapsed*1000, contextSeconds:stats.clock }))
      assert.ok(Math.abs(stats.clock - stats.audioSeconds) < .1)
      assert.ok(Math.abs(stats.period - 1.5) < 1e-6)
      assert.ok(stats.error < 50)
      await page.close()
      continue
    }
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
