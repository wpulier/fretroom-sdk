import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { hostCheck } from './host-check.mjs'
const dest =
  (process.env.REVIEW || 'test-results') +
  '/after' +
  (process.env.GL ? '-gl' : '')
mkdirSync(dest, { recursive: true })
const errors = []
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
const page = await browser.newPage({ viewport: { width: 1340, height: 920 } })
let count = 0
page.on('pageerror', (e) => errors.push(e.stack?.slice(0, 1000)))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  if (count++ < 12) console.log(m.type(), m.text().slice(0, 430))
})
await page.route('**/audio/**', (r) => r.abort())
await page.addInitScript(() => {
  window.AudioContext = class {
    constructor() {
      throw Error('audio prohibited')
    }
  }
})
try {
  await page.goto(
    (process.env.REVIEW_URL || 'http://127.0.0.1:52741/') +
      (process.env.GL ? '?gl' : ''),
  )
  await page.waitForFunction(() => !!window.study, null, { timeout: 25000 })
  console.log(await page.locator('#backend').innerText())
  await page.screenshot({ path: dest + '/page.png' })
  for (const m of process.argv.slice(2)) {
    const [model, shot, ms] = m.split('-')
    const pose = await page.evaluate(
      async ([model, shot, ms]) => {
        const s = window.study
        await s.choose(model)
        s.shot(shot)
        const r = s.frame(+ms)
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        )
        return r
      },
      [model, shot, ms],
    )
    await page.locator('#stage').screenshot({ path: dest + '/' + m + '.png' })
    writeFileSync(dest + '/' + m + '.json', JSON.stringify(pose))
  }
  if (process.env.VERIFY) {
    const check = await page.evaluate(hostCheck)
    console.log(check)
    writeFileSync(dest + '/scene.json', JSON.stringify(check, null, 2))
    await page.locator('#jump button[value="0"]').click()
    await page.locator('#speed button[value=".25"]').click()
    await page.locator('#play').click()
    await page.waitForFunction(() => study.instrument.time >= 100)
    await page.locator('#play').click()
    await page.locator('#lift').click()
    await page.getByText('Release finger').click()
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('#view button[value="edge"]').click()
    await page.screenshot({ path: dest + '/mobile-layout.png', fullPage: true })
    if (!(await page.evaluate(() => document.body.scrollWidth <= innerWidth)))
      throw Error('Overflow on narrow screen')
  }
  if (errors.length) throw Error(errors.join('\n'))
} finally {
  await browser.close()
}
