// Compare the public player against the score solver. A silent plant has no
// attack, so a transport that forwards only strokes loses these fingers.
import { chromium } from 'playwright'
import { preview } from 'vite'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { phrase, specs } from './hand-fixture.mjs'
const { perform } = await import('../src/hands.ts')
const site = await preview({
  configFile: false,
  build: { outDir: resolve(process.argv[2] || 'dist') },
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + site.httpServer.address().port
const browser = await chromium.launch({
  ...(process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' }),
  args: ['--mute-audio'],
})
const page = await browser.newPage()
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))
try {
  await page.route(origin + '/', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<div id="stage" style="width:360px;height:180px"></div>',
    }),
  )
  await page.goto(origin + '/')
  const times = [445, 500, 550, 729, 260, 500]
  let poses = 0
  for (const spec of Object.values(specs)) {
    const cues = [
      { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] } },
      {
        at: 150,
        actions: [
          { type: 'pluck', string: 6, player: 'thumb' },
          { type: 'pluck', string: 2, player: 'middle' },
        ],
      },
      {
        at: 500,
        actions: [
          { type: 'mute', string: 6 },
          { type: 'mute', string: 2 },
        ],
      },
      { at: 870 },
    ]
    const at = phrase(spec, cues)
    const actual = await page.evaluate(
      async ({ kind, cues, times }) => {
        const { createGuitar } = await import('/sdk/guitar.js')
        const g = await createGuitar(document.getElementById('stage'), {
          assets: '/sdk/',
          renderer: '2d',
          audio: false,
          initial: {
            instrument: kind,
            hands: 'both',
            rig: { body: { visible: true, follow: 1 } },
          },
        })
        const p = g.program(cues)
        const res = times.map((time) => {
          p.seek(time)
          return g.performance().pick.fingers
        })
        g.destroy()
        return res
      },
      { kind: spec.id, cues, times },
    )
    for (const [j, t] of times.entries()) {
      const { o, rows } = at(t)
      const expected = perform(o, rows, 'both').report.pick.fingers
      const missed = perform({ ...o, damping: [] }, rows, 'both').report.pick
        .fingers
      const digits = Object.keys(expected)
      const err = (calc) =>
        Math.max(...digits.map((d) => distance(calc[d][3], actual[j][d][3])))
      const label = spec.id + ' at ' + t + ' ms'
      assert(
        err(expected) < 0.02,
        label + ' deviated from the planned damping gesture',
      )
      if (t === 500) {
        assert.equal(o.damping.length, 2)
        assert(
          err(missed) > 4,
          label + ' showed no change from a ringing string',
        )
      }
      if (t === 260) assert.equal(o.damping.length, 0)
      poses++
    }
  }
  console.log(
    'PASS browser damping before, during and after a two-string stop, including reverse seeks',
    poses,
  )
} finally {
  await browser.close()
  await site.close()
}
