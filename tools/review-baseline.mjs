import { chromium } from 'playwright'
import { checkContact, checkPlayback } from './review-check.mjs'
import { resolve, sep } from 'node:path'
const root = resolve(process.argv[2] || 'sdk')
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
const page = await browser.newPage({ viewport: { width: 920, height: 560 } })
page.on('pageerror', (e) => console.error(e))
await page.route('**/*', (r) => {
  const path = new URL(r.request().url()).pathname
  if (path === '/')
    return r.fulfill({
      contentType: 'text/html',
      body: '<style>body{margin:0}#g{height:100vh}</style><div id="g"></div>',
    })
  const file = resolve(root, '.' + path)
  if (!file.startsWith(root + sep) || path.includes('/audio/')) return r.abort()
  return r.fulfill({ path: file })
})
try {
  await page.goto('http://127.0.0.1:59896/')
  await page.addScriptTag({
    content: String(checkContact) + '\n' + String(checkPlayback),
  })
  const result = await page.evaluate(async () => {
    const api = await import('/guitar.js'),
      errors = []
    for (const instrument of ['electric', 'acoustic']) {
      const g = await api.createGuitar(document.querySelector('#g'), {
        audio: false,
        initial: { instrument },
        renderer: 'webgl2',
      })
      for (const test of [
        () => checkContact(g),
        () => checkPlayback(g, api.createMidiInput, 7),
        () => checkPlayback(g, api.createMidiInput, 5),
      ]) {
        try {
          await test()
        } catch (e) {
          errors.push([instrument, e.message])
        }
      }
      g.destroy()
    }
    return { version: api.version, errors }
  })
  console.log(JSON.stringify(result))
  if (result.errors.length) process.exitCode = 1
} finally {
  await browser.close()
}
