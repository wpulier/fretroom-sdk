// Check the actual browser mix against one uninterrupted offline graph.
// A ringing note, a new attack on the join and the amplifier tail must survive.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
const site = await preview({
  configFile: false,
  publicDir: false,
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({
  ...(process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' }),
  args: ['--mute-audio'],
})
try {
  const page = await browser.newPage()
  const url = 'http://127.0.0.1:' + site.httpServer.address().port
  await page.route(url + '/', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<div id="stage" style="width:480px;height:240px"></div>',
    }),
  )
  await page.goto(url)
  for (const instrument of ['acoustic', 'electric']) {
    const result = await page.evaluate(async (instrument) => {
      const { createGuitar } = await import('/sdk/guitar.js')
      const g = await createGuitar(document.getElementById('stage'), {
        renderer: '2d',
        assets: '/sdk/',
        audio: true,
        initial: { instrument },
      })
      const prepared = await g.prepare({
        kind: 'tab',
        instrument,
        style: 'pick',
        timebase: 'ms',
        events: [0, 400, 4600, 4900, 5200, 9120, 9400, 10000].map((at, i) => ({
          at,
          duration: [400, 4200, 300, 300, 3920, 280, 600, 900][i],
          notes: [{ string: 6 - (i % 5), fret: 0 }],
        })),
      })
      if (!prepared.ok) throw Error(JSON.stringify(prepared.issues))
      const player = prepared.player
      const proto = OfflineAudioContext.prototype
      const suspend = proto.suspend
      const stops = []
      try {
        proto.suspend = function (when) {
          stops.push(when)
          return suspend.call(this, when)
        }
        const actual = await player.renderAudio(400, 10900, 0.75)
        proto.suspend = undefined
        const reference = await player.renderAudio(400, 10900, 0.75)
        let peak = 0,
          delta = 0
        for (let i = 0; i < 2; i++) {
          const a = actual.getChannelData(i),
            b = reference.getChannelData(i)
          for (let j = 0; j < a.length; j++) {
            peak = Math.max(peak, Math.abs(a[j]))
            delta = Math.max(delta, Math.abs(a[j] - b[j]))
          }
        }
        return { stops, length: actual.length, peak, delta }
      } finally {
        proto.suspend = suspend
        player.destroy()
        g.destroy()
      }
    }, instrument)
    console.log(instrument, result)
    assert.equal(result.length, 14 * 48000)
    assert.equal(result.stops.length, 2)
    assert.ok(result.peak > 0.001 && result.delta < 1e-5)
  }
} finally {
  await browser.close()
  await site.close()
}
