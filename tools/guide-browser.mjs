import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright'
import { settled, tapFret } from './on-page.mjs'
import { readFile } from 'node:fs/promises'

const server = await preview({
  configFile: false,
  publicDir: false,
  preview: { host: '127.0.0.1', port: 0 },
})
const url =
  'http://127.0.0.1:' +
  server.httpServer.address().port +
  '/playground.html?flat=1'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: ['--mute-audio', '--disable-webgl'],
})
const errors = []
try {
  const p = await browser.newPage({
    viewport: { width: 1366, height: 870 },
    hasTouch: true,
  })
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  p.setDefaultTimeout(15000)
  const open = async (query) => {
    await p.goto(url + query)
    await settled(p)
  }
  const anchor = '&program=motion&clip=Anchor&way=fingerstyle'
  const clock = () => p.evaluate(() => player.clock())
  const click = (selector) => p.locator(selector).click()
  const option = (label) =>
    p.locator('#studyOptions').getByText(label, { exact: true }).click()
  const mode = (name) => click('#studyModes [value="' + name + '"]')
  const step = (n) => p.locator('[data-step="' + n + '"]')
  const full = () => p.getAttribute('#fullNeck', 'aria-pressed')
  const noCards = async () =>
    assert.equal(
      await p.locator('#guideCues, #guideNow, #guideNext').count(),
      0,
    )
  const exportLesson = async () => {
    const file = p.waitForEvent('download')
    await click('#guideDownload')
    return JSON.parse(await readFile(await (await file).path(), 'utf8'))
      .items[0]
  }
  // Fretboard shares the fretting path with the player, independently of
  // the full-neck diagram. Seeks must land on the same frame in any order.
  const moving = '&play=twang&view=neck'
  const shot = (ms) => p.evaluate((t) => {
    player.seek(t)
    const { target, orbit, roll, zoom, horizontal } = player.camera()
    return { target, orbit, roll, zoom, horizontal }
  }, ms)
  await open(moving)
  const early = await shot(500)
  const higher = await shot(3000)
  assert.ok(higher.target?.[2] > early.target?.[2] + 20, 'Fretboard follows the shift')
  assert.deepEqual(higher.target.slice(0, 2), [0, 0])
  assert.deepEqual([higher.orbit, higher.roll, higher.horizontal], [null, 0, true])
  assert.deepEqual(await shot(500), early)
  const track = p.getByRole('checkbox', { name: 'Track hand' })
  assert.ok(await track.isChecked())
  await track.uncheck()
  assert.equal((await clock()).time, 500)
  assert.equal(await full(), 'true')
  const fixed = await shot(500)
  assert.equal(fixed.target, null)
  assert.deepEqual(await shot(3000), fixed)
  await open(moving)
  assert.equal(await track.isChecked(), false)
  assert.deepEqual(await shot(3000), fixed)
  await track.press('Space')
  assert.deepEqual(await p.evaluate(() => player.camera().target), higher.target)
  assert.equal((await clock()).time, 3000)
  await open('&program=free&view=neck')
  assert.ok(await p.isHidden('#trackHand'))
  assert.equal(await p.evaluate(() => player.camera().target), null)

  // A playable extension is validated off the main thread and must never
  // appear as another attack, even if it arrives after a seek.
  const shapes = p.waitForEvent('worker', (w) =>
    w.url().includes('guide-shapes.js'),
  )
  await open(anchor)
  await shapes
  await step(2).press('Enter')
  const before = await clock()
  assert.equal(before.time, 750)
  assert.match(await p.innerText('#guideMove'), /Beat 3.*Index/)
  await noCards()
  assert.equal(await full(), 'true')
  const end = p.locator('#guideBoard svg > text').filter({ hasText: /^22$/ })
  assert.equal(await end.count(), 1)
  assert.match(await step(2).getAttribute('aria-label'), /Ring 1.*fret 3/i)
  assert.match(await step(3).getAttribute('aria-label'), /Middle 2.*fret 3/i)
  await click('#fullNeck')
  assert.equal(await full(), 'false')
  assert.equal(await end.count(), 0)
  assert.equal(
    await p.locator('#guideBoard .attack[data-cell="1-3"] .hold').count(),
    1,
  )
  await p.locator('#guideBoard .ghost').first().waitFor()
  assert.equal(await p.locator('#guideBoard .ghost[data-action]').count(), 0)
  assert.equal((await clock()).time, 750)
  await click('#foldSheet')
  assert.ok(await p.isHidden('#paper'))
  assert.equal((await clock()).time, 750)
  await click('#foldSheet')
  assert.ok(await p.isVisible('#paper'))
  await click('#expandGuide')
  await p.selectOption('#guideLabel', 'notes')
  assert.equal(await p.textContent('#guideBoard .attack text'), 'G')
  await click('#expandGuide')
  await click('#learn')
  await option('Next step')
  assert.equal((await clock()).time, 750)
  await mode('explain')
  assert.match(await p.innerText('#studyNote'), /5 of C/)
  await mode('practice')
  await option('Half speed')
  assert.deepEqual((await clock()).loop, [375, 1875])
  assert.equal((await clock()).speed, 0.5)
  await option('No hints')
  assert.ok(await p.isHidden('#guideContent'))
  await option('Next landing')
  await noCards()
  assert.ok(await p.isVisible('#guideMove'))
  assert.ok(await p.isVisible('#guideBoard .target'))
  assert.equal(await p.locator('#guideBoard .attack').count(), 0)
  await option('Full guide')
  await mode('explore')
  await option('+2 frets')
  await p.waitForFunction(() =>
    document
      .querySelector('#studyNote')
      .textContent.includes('Temporary preview'),
  )
  assert.equal(
    await p.evaluate(
      () => player.timeline().at(750).current.contacts[5].display,
    ),
    5,
  )
  assert.equal(
    await p.textContent('#previewTab [data-at="750"]'),
    '5\n─\n─\n─\n─\n─',
  )
  assert.ok(await p.isHidden('#onPaper'))
  await click('#endStudy')
  assert.ok(await p.isHidden('#previewTab'))
  assert.deepEqual(await clock(), before)
  assert.equal(
    await p.evaluate(
      () => player.timeline().at(750).current.contacts[5].display,
    ),
    3,
  )
  await click('#guideSettings')
  const pin = '[data-name="chord"][value="pin"]'
  await click(pin)
  assert.equal((await exportLesson()).guides, undefined)
  await p.check('#includeGuides')
  assert.equal((await exportLesson()).guides.chord, 'pin')
  await p.keyboard.press('Escape')
  await open('&play=pattern&style=travis')
  await p.evaluate(() => player.seek(1467))
  await noCards()
  assert.equal(await full(), 'true')
  assert.match(
    await p.getAttribute('#guideSteps [aria-current="true"]', 'aria-label'),
    /Thumb 6.*Middle 2/i,
  )
  assert.equal(await p.locator('#guideBoard .attack').count(), 2)
  await click('#guideSettings')
  assert.equal(await p.getAttribute(pin, 'aria-pressed'), 'false')
  await p.keyboard.press('Escape')
  await open(anchor)
  assert.equal(await full(), 'false')
  await click('#fullNeck')
  assert.equal(await full(), 'true')
  await click('#guideSettings')
  assert.equal(await p.getAttribute(pin, 'aria-pressed'), 'true')
  await p.keyboard.press('Escape')
  for (const width of [1114, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 844 })
    await p.evaluate(() => window.scrollTo(0, 0))
    assert.ok(
      await p.evaluate(
        () =>
          document.getElementById('play').getBoundingClientRect().bottom <=
          innerHeight + 1,
      ),
    )
    await step(4).tap()
    assert.equal((await clock()).time, 1500)
    assert.equal(
      await p.locator('#guideBoard .attack[data-cell="3-5"]').count(),
      1,
    )
    assert.ok(
      await p.evaluate(() => {
        const bounds = (id) =>
          document.getElementById(id).getBoundingClientRect()
        return (
          bounds('guideBoard').right <= innerWidth + 1 &&
          bounds('guideMove').right <= innerWidth + 1 &&
          bounds('coach').bottom <= bounds('practiceRow').top + 1
        )
      }),
      'Phone layout at ' + width,
    )
    await click('#closeGuide')
    await click('#openGuide')
    assert.equal((await clock()).time, 1500)
  }
  await p.setViewportSize({ width: 1366, height: 870 })
  await open('')
  const music = {
    kind: 'tab',
    bpm: 80,
    events: [2, 3, 4, 5].map((fret) => ({ notes: [{ string: 1, fret }] })),
  }
  await p.locator('#setFile').setInputFiles({
    name: 'unmarked.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ music })),
  })
  await p.waitForFunction(() => player.state.key === 'music')
  await settled(p)
  await step(2).click()
  assert.equal((await clock()).time, 750)
  await p.selectOption('#each', 'quarter')
  await settled(p)
  assert.equal((await clock()).time, 1500)
  assert.equal(
    await p.evaluate(
      () => player.timeline().at(player.time()).current.contacts[5].display,
    ),
    4,
  )
  await click('#learn')
  await mode('explore')
  await option('+2 frets')
  await p.waitForFunction(() =>
    document
      .querySelector('#studyNote')
      .textContent.includes('Temporary preview'),
  )
  await p.selectOption('#each', 'eighth')
  await settled(p)
  assert.ok(await p.isHidden('#study'))
  assert.ok(await p.isHidden('#previewTab'))
  assert.equal(
    await p.evaluate(
      () => player.timeline().at(750).current.contacts[5].display,
    ),
    4,
  )
  await p.setViewportSize({ width: 1380, height: 920 })
  await open('&program=free&view=neck')
  await click('#tools')
  await click('#json')
  await tapFret(p, 3, 2)
  assert.equal(await p.locator('#guideBoard [data-cell="3-2"]').count(), 1)
  assert.equal(JSON.parse(await p.inputValue('#cues')).frets[3], 2)
  // Wide diagrams must keep the active note visible even on a narrow phone.
  await open('')
  await p.setViewportSize({ width: 320, height: 844 })
  const high = {
    kind: 'tab',
    bpm: 60,
    instrument: 'acoustic',
    events: [17, 18, 19, 2, 3, 2].map((fret) => ({ notes: [{ string: 1, fret }] })),
  }
  await p.locator('#setFile').setInputFiles({
    name: 'high.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ music: high })),
  })
  const dot = p.locator('#guideBoard .attack[data-cell="1-17"]')
  await dot.waitFor()
  await settled(p)
  assert.equal(await full(), 'true')
  assert.ok(
    await dot.evaluate((el) => {
      const note = el.getBoundingClientRect()
      const board = el.closest('#guideBoard').getBoundingClientRect()
      return note.left >= board.left && note.right <= board.right
    }),
  )
  await noCards()
  // Imported music uses the performance session rather than the example
  // player. A change on the phone must not reset its transport.
  assert.ok(await track.isChecked())
  const upper = await shot(500)
  const lower = await shot(2000)
  assert.ok(upper.target[2] > lower.target[2] + 100)
  await track.tap()
  assert.equal((await clock()).time, 2000)
  assert.deepEqual(await shot(2000), await shot(500))
  assert.equal(await full(), 'true')
  assert.deepEqual(errors, [])
  console.log(
    'PASS guide, phone and keyboard, lessons, restoration, layout privacy and practice rhythm',
  )
} finally {
  await browser.close()
  await server.close()
}
