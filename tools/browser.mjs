import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const root = process.env.SITE || 'http://127.0.0.1:5193/'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
try {
  const p = await browser.newPage({
    viewport: { width: 1380, height: 920 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  p.setDefaultTimeout(17000)
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
  })
  p.on('console', (message) => {
    if (message.text().startsWith('Policy violation'))
      errors.push(message.text())
  })
  await p.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(
        'Policy violation',
        e.effectiveDirective,
        e.blockedURI.slice(0, 75),
      ),
    ),
  )
  const snap = async (name) => {
    if (process.env.CAPTURE)
      await p.screenshot({
        path: process.env.CAPTURE + '-' + name + '.png',
        fullPage: true,
      })
  }
  const get = async (path) => {
    const res = await p.goto(new URL(path, root).href, { timeout: 60000 })
    assert.equal(res.status(), 200)
    await p.evaluate(() => document.fonts.ready)
  }
  await get('./')
  await p
    .getByRole('button', { name: 'Copy for your agent', exact: true })
    .click()
  await p.getByText('Copied ✓', { exact: true }).waitFor()
  const prompt = await p.locator('#prompt').inputValue()
  assert.ok(
    await p.evaluate(
      async (s) => s === (await navigator.clipboard.readText()),
      prompt,
    ),
  )
  const url = await p.locator('#sdkDownload').evaluate((a) => a.href)
  assert.ok(
    url.startsWith(root + 'downloads/') &&
      prompt.includes(url) &&
      prompt.includes(root + 'guide.html'),
  )
  const digest = readFileSync('dist/downloads/SHA256SUMS', 'utf8').split(' ')[0]
  assert.ok(prompt.includes(digest))
  const starter = await p.locator('#starterDownload').evaluate((a) => a.href)
  assert.ok(prompt.includes(starter))
  const response = await p.request.get(url, { timeout: 90000 })
  assert.equal(response.status(), 200)
  assert.deepEqual(
    await response.body(),
    readFileSync('dist/downloads/' + url.split('/').pop()),
  )
  await p.waitForFunction(() => document.querySelector('#waiting').hidden)
  await snap('home')
  console.log('Clipboard matched and download verified', url)
  await p.locator('[data-clip="MIDI"]').click()
  await p.locator('[data-note="66"]').click()
  assert.match(await p.locator('#midiLabel').innerText(), /66/)
  await p.setViewportSize({ width: 390, height: 844 })
  await p.waitForTimeout(350)
  await snap('phone')
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  )
  await p.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error('Blocked')
    }
  })
  await p.locator('#copyAgent').click()
  await p.locator('#agentDialog[open]').waitFor()
  assert.equal(await p.locator('#prompt').inputValue(), prompt)
  await p.setViewportSize({ width: 1380, height: 920 })
  await get('editor.html?program=lesson')
  await p.locator('#preview:enabled').waitFor()
  await snap('editor')
  const download = p.waitForEvent('download')
  await p.locator('#preview').click()
  const lesson = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  assert.equal(lesson.version, 2)
  assert.ok(lesson.steps[0].cues.length)
  await get('motion.html')
  await p.waitForFunction(() => document.querySelector('#stage canvas'))
  await p.waitForTimeout(900)
  await snap('motion')
  await get('guide.html')
  await snap('guide')
  assert.deepEqual(errors, [])
  console.log(
    'MIDI, manual copy, phone width, lesson export, motion and guide passed.',
  )
} finally {
  await browser.close()
}
