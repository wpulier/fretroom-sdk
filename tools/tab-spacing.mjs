// Compare the numbers drawn on the TAB with the real transport. A very
// short hammer must leave the preceding fret visible and independently tappable.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'
const site = await preview({
  configFile: false,
  build: { outDir: resolve(process.argv[2] || 'dist') },
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + site.httpServer.address().port
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: 'chrome' }),
    args: ['--mute-audio'],
  })
  for (const technique of ['dead', 'palmMute']) await checkSpacing(technique)
} finally {
  await browser?.close()
  await site.close()
}

async function checkSpacing(technique) {
  const page = await browser.newPage()
  page.setDefaultTimeout(90000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url())
    return u.protocol.startsWith('http') && u.origin !== origin
      ? route.abort()
      : route.continue()
  })
  await page.goto(origin + '/playground.html?flat=1')
  await settled(page)
  let time = 0
  const note = (fret, technique, duration) => {
    const at = time
    time += duration
    return { at, duration, notes: [{ string: 4, fret, technique }] }
  }
  const events = Array.from({ length: 4 }, () => [
    note(9, technique, 180),
    note(9, technique, 180),
    note(9, 'pluck', 55),
    note(11, 'hammer', 60),
    note(9, 'pull', 960),
  ]).flat()
  const music = {
    kind: 'tab',
    instrument: 'electric',
    style: 'pick',
    timebase: 'ms',
    events,
  }
  await page
    .locator('#setFile')
    .setInputFiles({
      name: 'techniques.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ music })),
    })
  await page.waitForFunction(
    () =>
      player.state.key === 'music' ||
      document.querySelector('#importError')?.textContent.trim(),
  )
  assert.equal((await page.textContent('#importError')).trim(), '')
  await settled(page)
  for (const width of [390, 1114, 768]) {
    await page.setViewportSize({ width, height: 874 })
    await page.evaluate(async () => {
      for (let i = 0; i < 4; i++)
        await new Promise((resolve) => requestAnimationFrame(resolve))
    })
    const view = await page.evaluate(() => {
      const svg = document.getElementById('tab')
      const bounds = (e) => {
        const { x, y, width, height } = e.getBBox()
        return { x, y, right: x + width, bottom: y + height }
      }
      const cells = [...svg.querySelectorAll('g:not([class]) > rect')].map(
        bounds,
      )
      return {
        cells,
        muted: svg.querySelectorAll('[data-palm-mute]').length,
        brackets: svg.querySelectorAll('.palmMute').length,
        marked: [...svg.querySelectorAll('g:not([class]) > text')].filter(
          (label) => label.textContent === 'x',
        ).length,
        width: svg.viewBox.baseVal.width,
        total: player.duration(),
      }
    })
    assert.equal(view.total, time)
    assert.equal(view.cells.length, events.length)
    for (const [i, cell] of view.cells.entries()) {
      const prev = view.cells[i - 1]
      if (prev && cell.y === prev.y)
        assert(cell.x >= prev.right, 'TAB numbers overlap at ' + events[i].at)
      assert(cell.x >= -1 && cell.right <= view.width, 'clipped TAB')
    }
    assert.equal(view.marked, technique === 'dead' ? 8 : 0)
    assert.equal(view.muted, technique === 'palmMute' ? 8 : 0)
    if (technique === 'palmMute') assert(view.brackets >= 4)
    else assert.equal(view.brackets, 0)
    const chips = page.locator('#tab g:not([class]) > rect')
    for (const i of [1, 3, 2, 4]) {
      await chips.nth(i).click({ force: true })
      assert.equal(await page.evaluate(() => player.time()), events[i].at)
    }
  }
  assert.deepEqual(errors, [])
  await page.close()
  console.log('PASS', technique, 'spacing and seeking on desktop, tablet and phone layouts')
}
