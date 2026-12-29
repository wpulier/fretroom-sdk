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
const parts = () =>
  page
    .locator('#pieceRows [data-active=true] :is(.label, .partName)')
    .allTextContents()
const selected = page.locator('#pieceRows [aria-current=true]')
const search = page.locator('#searchPieces')
try {
  await go()
  await shot('empty')
  assert.ok(await page.isVisible('#emptyCatalog'))
  assert.equal(await page.isVisible('#importSet'), false)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await page.getByRole('button', { name: 'paste the reply' }).click()
  assert.ok(await page.isVisible('#musicDialog'))
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('header #library, header #newPiece, #tabs').count(), 0)
  assert.ok(await page.isVisible('header #examples + .docs'))
  assert.ok(await page.isVisible('#list #newPiece'))
  assert.ok(await search.isHidden())
  for (const width of [320, 375, 430, 720, 1280]) {
    await page.setViewportSize({ width, height: 740 })
    assert.ok(
      await page.evaluate(() => {
        const examples = document.querySelector('#examples')
        const docs = document.querySelector('.docs')
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          examples.getBoundingClientRect().right <= docs.getBoundingClientRect().left &&
          getComputedStyle(examples).color === getComputedStyle(docs).color &&
          getComputedStyle(examples).fontSize === getComputedStyle(docs).fontSize
        )
      }),
    )
    await page.click('#newPiece')
    const menu = await page.locator('#newMenu').boundingBox()
    assert.ok(menu.x >= 0 && menu.x + menu.width <= width)
    await page.locator('#newLesson').click({ trial: true })
    await page.keyboard.press('Escape')
    assert.ok(await page.isHidden('#newMenu'))
    if (width === 375) await shot('phone')
  }
  await go('#v1=scale/60/C/major/First')
  await title('First')
  const original = page.url()
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.click('#tools')
  assert.ok(await page.isHidden('#list'))
  await page.click('#examples')
  assert.ok(await page.isVisible('#list'))
  assert.equal(await page.locator('#pieceRows .category').count(), 5)
  await page.click('#library')
  assert.equal(page.url(), original)
  await page.setViewportSize({ width: 1280, height: 800 })
  assert.ok(await page.isVisible('#startSearch'))
  assert.deepEqual(await names(), ['First'])
  await selected.hover()
  await page.getByRole('button', { name: 'Rename First' }).click()
  await saveName('Morning warmup')
  await title('Morning warmup')
  await go('#v1=scale/60/D/major/Second')
  await title('Second')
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
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Original',
    'Slower ending',
  ])
  assert.equal(await selected.innerText(), 'Slower ending')
  await page.locator('#pieceRows .partName').first().click()
  await title('Morning warmup')
  await page.goto(studio + '#v1=scale/60/G/major/Morning-warmup')
  await page.click('#variationMusic')
  await title('Morning warmup · Variation 1')
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Original',
    'Slower ending',
    'Variation 1',
  ])
  assert.equal(
    await selected.getAttribute('title'),
    'Morning warmup · Variation 1',
  )
  assert.deepEqual(await names(), ['Morning warmup', 'Second'])
  await shot('variations')
  await page.click('#play')
  await page.waitForFunction(() => player.time() > 50)
  const playing = page.url()
  await page
    .getByRole('button', { name: 'Hide 2 variations for Morning warmup' })
    .click()
  assert.deepEqual(await parts(), ['Morning warmup'])
  await page.keyboard.press('Enter')
  assert.equal(await selected.innerText(), 'Variation 1')
  await page.click('#startSearch')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await search.fill('  SLOWER ')
  assert.deepEqual(await names(), ['Morning warmup'])
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Original',
    'Slower ending',
  ])
  await search.fill('nonexistent')
  assert.ok(await page.getByText('No matches').isVisible())
  await page.getByRole('button', { name: 'Clear search' }).click()
  assert.equal(await selected.innerText(), 'Variation 1')
  assert.equal(page.url(), playing)
  await page.click('#endSearch')
  await page.click('#fold')
  await page.click('#examples')
  assert.ok(await page.isVisible('#list[data-mode=examples] #library'))
  await page.click('#library')
  const clock = await page.evaluate(() => player.time())
  await page.waitForFunction((time) => player.time() > time, clock)
  await page.click('#play')
  await page.click('#newPiece')
  await page.click('#newLesson')
  await saveName('Fingerstyle studies')
  await page.click('#library')
  assert.deepEqual(await page.locator('.sectionTitle h3').allTextContents(), ['Pieces', 'Sets'])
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
  await page.setViewportSize({ width: 320, height: 740 })
  await page.click('#startSearch')
  await search.fill('Second')
  assert.deepEqual(await names(), ['Second'])
  await search.press('Escape')
  assert.equal(await search.inputValue(), '')
  assert.ok(await page.isVisible('#newPiece'))
  await page
    .getByRole('button', { name: 'Show 2 variations for Morning warmup' })
    .click()
  assert.equal(page.url(), studio)
  await page.locator('.partName', { hasText: 'Slower ending' }).click()
  await title('Slower ending')
  assert.equal(page.url(), alternative)
  assert.ok(
    await page.evaluate(() => {
      const list = document.querySelector('#list')
      return (
        list.scrollWidth <= list.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth
      )
    }),
  )
  await shot('mobile-library')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.click('#newPiece')
  await page.getByRole('menuitem', { name: 'Write TAB' }).click()
  await page.waitForFunction((url) => location.href !== url, alternative)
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
  await selected.waitFor()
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
