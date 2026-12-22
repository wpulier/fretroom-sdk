import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview } from 'vite'
import { chromium } from 'playwright'
const version = JSON.parse(readFileSync('sdk-manifest.json', 'utf8')).version
const root = mkdtempSync(join(tmpdir(), 'fretroom-starter-'))
let server, browser
try {
  // Verify the paths and contents before extraction.
  execFileSync('python3', ['tools/release.py', 'dist'])
  execFileSync('python3', [
    '-m',
    'zipfile',
    '-e',
    'dist/downloads/fretroom-starter-' + version + '.zip',
    root,
  ])
  server = await preview({
    root,
    configFile: false,
    publicDir: false,
    build: { outDir: 'Fretroom' },
    preview: { host: '127.0.0.1', port: 0 },
  })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({
    channel: 'chrome',
    args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
  })
  for (const mode of ['auto', 'webgl', 'flat']) {
    const page = await browser.newPage({
      viewport:
        mode === 'auto'
          ? { width: 1260, height: 825 }
          : { width: 390, height: 844 },
      hasTouch: true,
    })
    const failures = [],
      loaded = new Set()
    page.setDefaultTimeout(15500)
    page.on('pageerror', (err) => failures.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') failures.push(msg.text().slice(0, 128))
    })
    page.on('response', (res) => {
      if (res.status() >= 400) failures.push(res.url())
      if (res.ok()) loaded.add(new URL(res.url()).pathname)
    })
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.protocol.startsWith('http') && url.origin !== origin) {
        failures.push(url.href)
        return route.abort()
      }
      return route.continue()
    })
    await page.addInitScript((mode) => {
      window.plucks = 0
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.plucks++
        return start.apply(this, args)
      }
      if (mode !== 'auto')
        Object.defineProperty(navigator, 'gpu', { value: undefined })
      if (mode === 'flat') {
        const get = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (k, ...args) {
          return /^(webgpu|webgl2?|experimental-webgl)$/.test(k)
            ? null
            : get.call(this, k, ...args)
        }
      }
    }, mode)
    await page.goto(origin)
    await page.waitForFunction(
      () => !document.getElementById('controls').disabled,
    )
    assert.equal(await page.evaluate(() => window.plucks), 0)
    assert.equal(await page.locator('#hands').isVisible(), mode !== 'flat')
    if (mode !== 'flat') {
      await page.waitForFunction(() =>
        performance
          .getEntriesByType('resource')
          .some((e) => e.name.endsWith('acoustic-studio.glb')),
      )
      await page.locator('#hands').click()
      assert.equal(
        await page.locator('#hands').getAttribute('aria-pressed'),
        'false',
      )
      await page.locator('#hands').click()
      await page.locator('#view').click()
    }
    await page.locator('#instrument').selectOption('electric')
    if (mode !== 'flat') {
      await page.waitForFunction(() =>
        performance
          .getEntriesByType('resource')
          .some((e) => e.name.endsWith('electric-studio.glb')),
      )
      await page.waitForTimeout(500)
      if (process.env.CAPTURE)
        await page.screenshot({
          path: process.env.CAPTURE + '-' + mode + '-full.png',
          fullPage: true,
        })
      await page.locator('#view').click()
      for (const kind of ['acoustic', 'electric'])
        for (const suffix of ['.glb', '-studio.glb'])
          assert.ok(loaded.has('/sdk/models/' + kind + suffix))
    }
    await page.locator('#chord').selectOption('m7♭5')
    await page.locator('#strum').tap()
    await page.waitForFunction(() => window.plucks >= 4)
    assert.equal(await page.locator('#name').innerText(), 'Cm7♭5')
    await page.waitForTimeout(300)
    if (process.env.CAPTURE)
      await page.screenshot({
        path: process.env.CAPTURE + '-' + mode + '.png',
        fullPage: true,
      })
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    for (const [example, count] of [
      ['scale', 6],
      ['tab', 4],
    ]) {
      await page.selectOption('#example', example)
      await page.waitForFunction(
        () => !document.getElementById('strum').disabled,
      )
      await page.evaluate(() => {
        window.plucks = 0
      })
      await page.click('#strum')
      await page.selectOption('#labels', 'none')
      await page.waitForFunction(
        () => document.getElementById('strum').textContent === 'Play',
      )
      assert.equal(await page.evaluate(() => window.plucks), count)
    }
    await page.locator('#tab').fill('e|---')
    await page.waitForFunction(() =>
      document.querySelector('#status').value.includes('six strings'),
    )
    assert(await page.locator('#strum').isDisabled())
    await page.selectOption('#example', 'progression')
    await page.click('#strum')
    await page.click('#change')
    await page.waitForFunction(() =>
      document.querySelector('#name').textContent.includes('Dm on beat'),
    )
    assert.equal(await page.locator('#strum').innerText(), 'Pause')
    assert.deepEqual(failures, [])
    console.log(mode, 'passed with all resources served locally')
    await page.close()
  }
} finally {
  await browser?.close()
  await server?.close()
  rmSync(root, { recursive: true, force: true })
}
