// Exercise a generated private listening page without sending media over HTTP.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: ['--mute-audio'],
})
try {
  const root = process.argv[2]
  const html = readFileSync(join(root, 'Listen.html'), 'utf8')
  const page = await browser.newPage({ viewport: { width: 1150, height: 940 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (r.url().startsWith('http')) errors.push('Unexpected external request')
  })
  await page.setContent(html)
  await page.waitForSelector('#tracks button')
  assert.equal(await page.textContent('#play'), 'Play')
  await page.click('#play')
  await page.waitForFunction(
    () => document.querySelector('#seek').valueAsNumber > 0.05,
  )
  await page.click('#tracks button')
  assert.ok(
    await page.evaluate(
      () => document.querySelector('#seek').valueAsNumber > 0,
    ),
  )
  await page.click('#play')
  await page.click('#inspect button')
  assert.equal(await page.getAttribute('#loop', 'aria-pressed'), 'true')
  await page.click('#clear')
  assert.equal(await page.getAttribute('#loop', 'aria-pressed'), 'false')
  await page.screenshot({ path: join(root, 'Player.png'), fullPage: true })
  await page.click('#blind')
  await page.waitForSelector('#ratings input')
  assert.equal(await page.locator('#choice option').count(), 4)
  assert.equal(await page.locator('#analysis').isVisible(), false)
  assert.ok(!(await page.locator('body').innerText()).includes('Hybrid'))
  await page.click('#export')
  assert.match(await page.textContent('#status'), /Complete every rating/)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS local decoding, switching, loop, blinded protocol and mobile layout',
  )
} finally {
  await browser.close()
}
