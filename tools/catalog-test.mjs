// Exercise the actual sidebar on a fresh origin, including links from a chat.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'
const site = await preview({
  configFile: false,
  preview: { port: 0, host: '127.0.0.1' },
})
const studio =
  'http://127.0.0.1:' + site.httpServer.address().port + '/playground.html'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: [
    '--mute-audio',
    '--disable-features=WebGPU',
    process.env.FLAT ? '--disable-webgl' : '--enable-unsafe-swiftshader',
  ],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.setDefaultTimeout(process.env.FLAT ? 12000 : 90000)
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
const shot = async (name) => {
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + '-' + name + '.png' })
}
const go = async (suffix = '') => {
  await page.goto(studio + suffix)
  await settled(page)
}
const title = async (text) => {
  await page.waitForFunction(
    (text) => document.querySelector('#title').textContent === text,
    text,
  )
  await settled(page)
}
const saveName = async (text) => {
  await page.fill('#pieceRows .rename', text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    (name) =>
      JSON.parse(localStorage.getItem('fretroom.lessons')).some(
        (l) => l.name === name || l.items.some((x) => x.title === name),
      ),
    text,
  )
}
const names = async () => page.locator('#pieceRows .label').allTextContents()
const back = () => page.click('#pieceRows .back')
const parts = () => page.locator('#pieceRows .partName').allTextContents()
try {
  await go()
  await shot('empty')
  assert.ok(await page.isVisible('#emptyCatalog'))
  assert.equal(await page.isVisible('#importSet'), false)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.deepEqual(await page.locator('#tabs button').allTextContents(), [
    'My Pieces',
    'Examples',
  ])
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 740 })
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.getElementById('tabs').scrollWidth <=
            document.getElementById('tabs').clientWidth,
      ),
    )
    await page.click('#newPiece')
    assert.ok((await page.locator('#newMenu').boundingBox()).x >= 0)
    await page.keyboard.press('Escape')
    if (width === 375) await shot('phone')
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.click('#examples')
  assert.equal(await page.locator('#pieceRows .category').count(), 5)
  await page.click('#library')
  await go('#v1=scale/60/C/major/First')
  await title('First')
  const original = page.url()
  await back()
  assert.deepEqual(await names(), ['First'])
  await page.click('#pieceRows .editName')
  await saveName('Morning warmup')
  await title('Morning warmup')
  await go('#v1=scale/60/D/major/Second')
  await title('Second')
  await back()
  assert.deepEqual(await names(), ['Morning warmup', 'Second'])
  await page.locator('#pieceRows .musicName').first().click()
  await title('Morning warmup')
  assert.equal(page.url(), original)
  await page.click('#addVariation')
  await saveName('Slower ending')
  await title('Slower ending')
  const alternative = page.url()
  assert.notEqual(alternative, original)
  await page.reload()
  await title('Slower ending')
  assert.deepEqual(await parts(), ['Morning warmup', 'Slower ending'])
  await page.locator('#pieceRows .partName').first().click()
  await title('Morning warmup')
  await page.goto(studio + '#v1=scale/60/G/major/Morning-warmup')
  await page.click('#variationMusic')
  await title('Morning warmup · Variation 1')
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Slower ending',
    'Morning warmup · Variation 1',
  ])
  await shot('variations')
  await page.click('#play')
  await page.waitForFunction(() => player.time() > 50)
  await back()
  await page.click('#examples')
  await page.click('#library')
  const clock = await page.evaluate(() => player.time())
  await page.waitForFunction((time) => player.time() > time, clock)
  await page.click('#play')
  await page.click('#newPiece')
  await page.click('#newLesson')
  await saveName('Fingerstyle studies')
  await back()
  assert.deepEqual(await names(), [
    'Morning warmup',
    'Second',
    'Fingerstyle studies',
  ])
  await go()
  assert.ok(await page.isVisible('#continue'))
  assert.deepEqual(await names(), [
    'Morning warmup',
    'Second',
    'Fingerstyle studies',
  ])
  await shot('catalog')
  await page.locator('#pieceRows .musicName').first().click()
  await title('Morning warmup')
  await page.locator('#pieceRows .partName').nth(1).click()
  await title('Slower ending')
  assert.equal(page.url(), alternative)
  await page.click('#newPiece')
  await page.getByRole('menuitem', { name: 'Write TAB' }).click()
  await page.waitForFunction((url) => location.href !== url, alternative)
  await back()
  assert.equal((await names()).length, 4)
  await page.click('#organize')
  await page
    .getByLabel('Manage Second', { exact: true })
    .selectOption('archive')
  await page.keyboard.press('Escape')
  assert.ok(!(await names()).includes('Second'))
  await page.click('#organize')
  await page.selectOption('#filterMusic', 'archived')
  await page
    .getByLabel('Manage Second', { exact: true })
    .selectOption({ label: 'Restore' })
  await page.keyboard.press('Escape')
  assert.ok((await names()).includes('Second'))
  await page.click('#newPiece')
  await page.click('#fromExample')
  await page.click('[data-category=scales] .category')
  await page.click('#pieceRows [data-row="scale.minor"]')
  await settled(page)
  await page.click('#keep')
  await page.locator('#lessons').getByText('My Pieces', { exact: true }).click()
  await page.locator('#pieceRows .partName').waitFor()
  await back()
  assert.equal((await names()).length, 5)
  assert.deepEqual(errors, [])
  console.log(
    'PASS fresh catalog, mobile navigation, linked scores, renaming, nested variations, playback, set and TAB creation, reload and bookmarks',
  )
} catch (e) {
  console.log(
    page.url(),
    await page.locator('#list').innerText(),
    await page.locator('#toast').allTextContents(),
  )
  await shot('failure')
  throw e
} finally {
  await browser.close()
  await site.close()
}
