// The folder that somebody downloads: unpacked, started and used as they would.
import { strict as assert } from 'node:assert'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { invitation } from '../site/ask.js'
import { instructions, starterFile } from '../site/handoff.js'
import { choose, settled } from './on-page.mjs'
const version = JSON.parse(readFileSync('sdk-manifest.json', 'utf8')).version
const root = mkdtempSync(join(tmpdir(), 'fretroom-lessons-'))
const home = join(root, 'Fretroom-lessons')
const zip = `downloads/fretroom-lessons-${version}.zip`
const archive = join(root, 'lessons.zip')
const modes = ['auto', 'webgl', 'flat']
const selected = process.env.STARTER_MODE
if (selected) assert.ok(modes.includes(selected), 'Unknown STARTER_MODE')
const unpack = () =>
  execFileSync('python3', ['-m', 'zipfile', '-e', archive, root])
let server, browser
try {
  // Verify the paths and contents before extraction.
  execFileSync('python3', ['tools/release.py', 'dist'])
  const offer = JSON.parse(readFileSync('dist/space.json', 'utf8'))
  assert.deepEqual(offer, {
    ...{ files: false, version, zip },
    sha256: createHash('sha256')
      .update(readFileSync('dist/' + zip))
      .digest('hex'),
  })
  browser = await chromium.launch({
    channel: process.env.CHROME ? undefined : 'chrome',
    executablePath: process.env.CHROME,
    args: selected === 'flat'
      ? ['--mute-audio', '--disable-webgl', '--disable-features=WebGPU']
      : process.env.SOFTWARE_GL
      ? ['--mute-audio', '--enable-unsafe-swiftshader', '--disable-features=WebGPU']
      : ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
  })
  // Start with the exact bytes offered to an agent by the built homepage.
  const site = await preview({
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
  })
  try {
    const url = 'http://127.0.0.1:' + site.httpServer.address().port + '/'
    const page = await browser.newPage({
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    await page.goto(url)
    await page.click('#copyAgent')
    await page.getByText('Copied ✓', { exact: true }).waitFor()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.equal(text, invitation({ url: url + 'playground.html' }))
    assert.equal(await page.inputValue('#prompt'), text)
    assert.equal(
      await page
        .locator('#savePrompt')
        .evaluate(async (link) => (await fetch(link.href)).text()),
      instructions({ url: url + 'playground.html' }),
    )
    assert.equal(await (await page.request.get(url + 'SKILL.md')).text(), starterFile())
    const response = await page.request.get(url + zip)
    assert.equal(response.status(), 200)
    const bytes = await response.body()
    assert.equal(createHash('sha256').update(bytes).digest('hex'), offer.sha256)
    writeFileSync(archive, bytes)
    await page.close()
    console.log('Verified the clipboard and downloaded lesson archive', version)
  } finally {
    await site.close()
  }
  unpack()
  // Everything that the page needs, and nothing that only the website has.
  for (const name of ['start.py', 'control.py', 'check.py', 'README.md', 'lessons/README.md'])
    assert.ok(existsSync(join(home, name)), name)
  for (const name of [
    ...['space.json', 'agent.js', 'overview.js', 'playground.html'],
    ...['guide.html', 'downloads', 'home-preview.jpg'],
  ])
    assert.ok(!existsSync(join(home, name)), name)
  assert.deepEqual(readdirSync(join(home, 'lessons')), ['README.md'])
  const python = (...asked) =>
    execFileSync('python3', ['start.py', ...asked], {
      ...{ cwd: home, encoding: 'utf8' },
    }).trim()
  assert.equal(python('version'), version)
  // Exercise a genuine upgrade too if a verified earlier build is available.
  const old = process.env.PREVIOUS_DIST
  if (old) {
    // Each release's validator compares the ZIP to its own starter sources.
    execFileSync('python3', ['tools/release.py', resolve(old)], {
      cwd: process.env.PREVIOUS_SOURCE || process.cwd(),
    })
    const offer = JSON.parse(readFileSync(join(old, 'space.json')))
    assert.notEqual(offer.version, version)
    const prior = join(root, 'prior')
    const extract = (file) =>
      execFileSync('python3', ['-m', 'zipfile', '-e', file, prior])
    extract(join(old, offer.zip))
    const cwd = join(prior, 'Fretroom-lessons')
    const installed = () =>
      execFileSync('python3', ['start.py', 'version'], {
        cwd,
        encoding: 'utf8',
      }).trim()
    assert.equal(installed(), offer.version)
    const lesson = join(cwd, 'lessons', 'keep.json')
    const data = JSON.stringify({
      name: 'Keep',
      items: [{ play: 'strum', strings: 'D U', frets: '0 2 2 0 0 0', bpm: 96 }],
    })
    writeFileSync(lesson, data)
    extract(archive)
    assert.equal(installed(), version)
    assert.equal(readFileSync(lesson, 'utf8'), data)
    execFileSync('python3', ['start.py', 'check', 'keep'], { cwd })
    console.log('Upgrade kept the lesson from', offer.version)
  }
  server = spawn('python3', ['start.py', '--port', '0'], {
    ...{ cwd: home, stdio: ['ignore', 'pipe', 'inherit'] },
  })
  const [said] = await once(server.stdout.setEncoding('utf8'), 'data')
  const { origin, pathname } = new URL(said.match(/http:\/\/\S+/)[0])
  assert.equal(pathname, '/')
  for (const mode of selected ? [selected] : modes) {
    const page = await browser.newPage({
      viewport:
        mode === 'auto'
          ? { width: 1260, height: 825 }
          : { width: 390, height: 844 },
      hasTouch: true,
    })
    const failures = [],
      loaded = new Set()
    page.setDefaultTimeout(Number(process.env.STARTER_TIMEOUT_MS || 15500))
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
    await lessons(page, mode, origin)
    assert.deepEqual(failures, [], mode + ' of the lesson space')

    await page.goto(origin + '/example/')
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
  server?.kill()
  rmSync(root, { recursive: true, force: true })
}

/** An example, a lesson of one's own, and one that an agent has written. */
async function lessons(page, mode, origin) {
  await page.goto(origin)
  await settled(page)
  assert.equal(await page.innerText('#connect'), 'Local')
  assert.equal(await page.locator('#account button').count(), 0)
  assert.equal(await page.isVisible('#connection'), false)
  await choose(page, 'technique.Bend')
  await page.evaluate(() => (window.plucks = 0))
  await page.click('#play')
  await page.waitForFunction(() => window.plucks > 0)
  await page.click('#play')
  assert.equal(
    await page.getAttribute('.docs', 'href'),
    'https://wpulier.github.io/fretroom-sdk/guide.html',
  )
  await page.goto(origin + '/?program=barre')
  await settled(page)
  assert.equal(
    await page.getAttribute('#help', 'href'),
    'https://wpulier.github.io/fretroom-sdk/guide.html#shape',
  )

  const folder = join(home, 'lessons')
  const files = () => readdirSync(folder).filter((x) => x.endsWith('.json'))
  const before = files().length
  await page.getByRole('button', { name: 'Back to workspace' }).click()
  await page.click('#newPiece')
  await page.keyboard.type('Mine ' + mode)
  await page.keyboard.press('Enter')
  for (let i = 0; files().length === before; i++) {
    assert.ok(i < 40, 'There is no file for the new lesson')
    await page.waitForTimeout(50)
  }
  const text = JSON.stringify({
    name: 'By an agent ' + mode,
    items: [
      { title: 'A scale', play: 'scale', root: 'A', type: 'minor' },
      {
        title: 'A strum',
        play: 'strum',
        strings: 'D - D U - U D U',
        frets: '0 2 2 0 0 0',
        bpm: 96,
        guitar: mode === 'webgl' ? 'electric' : 'acoustic',
        way: 'pick',
      },
    ],
  })
  const file = join(folder, `agent-${mode}.json`)
  writeFileSync(file, text)
  const tab = page.locator('#pieceRows .label', { hasText: 'By an agent ' + mode })
  await tab.waitFor({ timeout: Number(process.env.STARTER_TIMEOUT_MS || 3500) })
  await tab.click()
  await settled(page)
  const titles = page.locator('#list .piece > span')
  assert.deepEqual(await titles.allInnerTexts(), ['A scale', 'A strum'])
  await titles.last().click()
  await settled(page)
  assert.equal(await page.evaluate(() => player.duration()), 2500)
  if (mode !== 'flat') {
    const on = await page.evaluate(() => player.layers())
    assert.ok(on.player && on.guitar && on.hands)
  }
  await page.evaluate(() => (window.plucks = 0))
  await page.click('#play')
  await page.waitForFunction(() => window.plucks >= 6 && player.time() > 180)
  await page.click('#play')
  await page.evaluate(() => player.seek(200))
  assert.ok(Math.abs((await page.evaluate(() => player.time())) - 200) < 1)

  // A newer version is unpacked over the old one. The lessons stay.
  const kept = readFileSync(file, 'utf8')
  unpack()
  assert.equal(readFileSync(file, 'utf8'), kept)
  assert.match(
    execFileSync('python3', ['start.py', 'check', `agent-${mode}`], {
      ...{ cwd: home, encoding: 'utf8' },
    }),
    /^1 lesson, 2 pieces\. All fine\./,
  )
}
