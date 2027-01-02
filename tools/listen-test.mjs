// Exercise a generated private listening page without sending media over HTTP.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ballot } from './audio-ballots.mjs'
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
  const report = JSON.parse(readFileSync(join(root, 'analysis.json')))
  const tracks = page.locator('#tracks button')
  const trials = ['Samples', 'Physical', 'Learned'].filter(
    (key) => report.takes[key],
  )
  const count =
    2 +
    Number(!!report.takes.Commercial) +
    Number(!!report.takes.Programmed) +
    trials.length
  assert.equal(await tracks.count(), count)
  assert.equal(report.anchor, 'Reference')
  assert.ok(report.comparisons.D)
  assert.equal(report.comparisons.Live, undefined)
  assert.match(await tracks.first().innerText(), /^Recording/)
  assert.equal(await tracks.first().getAttribute('aria-pressed'), 'true')
  assert.match(await tracks.nth(1).innerText(), /^Fretroom/)
  await page.click('#play')
  await page.waitForFunction(
    () => document.querySelector('#seek').valueAsNumber > 0.05,
  )
  await tracks.nth(1).click()
  assert.equal(await tracks.nth(1).getAttribute('aria-pressed'), 'true')
  assert.ok(
    await page.evaluate(
      () => document.querySelector('#seek').valueAsNumber > 0,
    ),
  )
  for (let i = 2; i < count; i++) {
    await tracks.nth(i).click()
    assert.equal(await tracks.nth(i).getAttribute('aria-pressed'), 'true')
  }
  await page.click('#play')
  if (report.comparisons.D.timing.length) {
    await page.click('#timing button')
    assert.equal(await page.getAttribute('#loop', 'aria-pressed'), 'true')
    await page.click('#clear')
  }
  await page.click('#inspect button')
  assert.equal(await page.getAttribute('#loop', 'aria-pressed'), 'true')
  await page.click('#clear')
  assert.equal(await page.getAttribute('#loop', 'aria-pressed'), 'false')
  await page.screenshot({ path: join(root, 'Player.png'), fullPage: true })
  await page.click('#blind')
  await page.waitForSelector('#ratings input')
  assert.equal(await page.locator('#choice option').count(), 4)
  assert.equal(await page.locator('#analysis').isVisible(), false)
  for (const text of await tracks.allInnerTexts()) assert.match(text, /^Take \d+$/)
  assert.equal(await tracks.count(), count + 1)
  await page.click('#export')
  assert.match(await page.textContent('#status'), /Complete every rating/)
  // Intercept an in-memory dummy ballot. Never persist a test vote in
  // the reviewer's folder or add it to an evidence file.
  const mock = await page.evaluate(() => {
    let paper
    const save = URL.createObjectURL
    URL.createObjectURL = (blob) => {
      paper = blob.text()
      return save.call(URL, blob)
    }
    HTMLAnchorElement.prototype.click = () => {}
    document.querySelector('#reviewer').value = 'simulation'
    document.querySelector('#choice').selectedIndex = 1
    for (const track of document.querySelectorAll('#tracks button')) {
      track.click()
      for (const rating of document.querySelectorAll('#ratings input')) {
        rating.value = '5'
        rating.dispatchEvent(new Event('input'))
      }
    }
    document.querySelector('#export').click()
    return paper
  })
  if (trials.length) {
    // Exploratory auditions cannot be submitted as release evidence.
    const { order, ratings } = JSON.parse(mock)
    for (const key of trials) {
      assert.equal(order.filter((k) => k === key).length, 1)
      assert.equal(ratings[order.indexOf(key)].Tone, 5)
    }
    assert.throws(() => ballot(mock, report), /Missing comparison/)
  } else {
    const result = ballot(mock, report)
    assert.ok(['candidate', 'human'].includes(result.preference))
    assert.equal(result.human.tone, 5)
    assert.equal(result.repeat.tone, 5)
  }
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
