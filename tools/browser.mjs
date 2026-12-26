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
  p.setDefaultTimeout(30000)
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
  const repo = 'https://github.com/wpulier/fretroom-sdk'
  const github = p.getByRole('link', { name: 'View on GitHub', exact: true })
  assert.equal(await github.getAttribute('href'), repo)
  assert.equal(await p.locator('.intro [download]').count(), 0)
  const branding = p.locator('.intro img')
  assert.equal(await branding.count(), 4)
  assert.ok(
    await branding.evaluateAll((images) =>
      images.every(
        (img) =>
          img.naturalWidth > 0 && new URL(img.src).origin === location.origin,
      ),
    ),
  )
  await p.locator('#showPrompt').click()
  await p.locator('#agentDialog[open]').waitFor()
  await p.keyboard.press('Escape')
  const copyButton = p.locator('#copyAgent')
  const idleLabel = 'Copy for your agent'
  assert.equal((await copyButton.textContent()).trim(), idleLabel)
  const copyWidth = (await copyButton.boundingBox()).width
  await p
    .getByRole('button', { name: 'Copy for your agent', exact: true })
    .click()
  await p.getByText('Copied ✓', { exact: true }).waitFor()
  assert.equal((await copyButton.textContent()).trim(), 'Copied ✓')
  assert.equal((await copyButton.boundingBox()).width, copyWidth)
  assert.ok(await p.locator('#agentDialog').isHidden())
  const prompt = await p.locator('#prompt').inputValue()
  assert.ok(prompt.includes(repo))
  assert.ok(
    await p.evaluate(
      async (s) => s === (await navigator.clipboard.readText()),
      prompt,
    ),
  )
  await p
    .getByRole('button', { name: idleLabel, exact: true })
    .waitFor({ timeout: 4500 })
  assert.equal((await copyButton.textContent()).trim(), idleLabel)
  assert.equal((await copyButton.boundingBox()).width, copyWidth)
  const url = await p.locator('#sdkDownload').evaluate((a) => a.href)
  assert.ok(
    url.startsWith(root + 'downloads/') &&
      prompt.includes(url) &&
      prompt.includes(root + 'guide.html'),
  )
  const digest = readFileSync('dist/downloads/SHA256SUMS', 'utf8').split(' ')[0]
  assert.ok(prompt.includes(digest))
  const [, starterName] = readFileSync(
    'dist/downloads/SHA256SUMS',
    'utf8',
  ).match(/(fretroom-starter-[\d.]+\.zip)/)
  const starter = new URL('downloads/' + starterName, root).href
  assert.ok(prompt.includes(starter))
  const response = await p.request.get(url, { timeout: 90000 })
  assert.equal(response.status(), 200)
  assert.deepEqual(
    await response.body(),
    readFileSync('dist/downloads/' + url.split('/').pop()),
  )
  await p.waitForFunction(() => document.querySelector('#waiting').hidden)
  const fits = () =>
    p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  assert.deepEqual(await p.locator('fretroom-nav nav a').allTextContents(), [
    'Songs',
    'Playground',
    'Examples',
    'Docs',
  ])
  assert.equal(await p.locator('fretroom-nav img').count(), 0)
  await p.locator('#copyCode').click()
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    await p.locator('#snippet').textContent(),
  )
  await snap('home')
  // The light model has a body of a few flat sides. It is for close views of the frets
  // and has no place where all of the guitar can be seen.
  assert.ok(
    await p.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some((e) => e.name.endsWith('/electric-studio.glb')),
    ),
    'The home page shows the light guitar',
  )
  await p.evaluate(() => scrollTo(0, 0))
  const box = await p.locator('#demoGuitar').boundingBox()
  const drag = async (x, y) => {
    const from = [box.x + box.width / 2, box.y + box.height / 2]
    await p.mouse.move(...from)
    await p.mouse.down()
    await p.mouse.move(from[0] + x, from[1] + y, { steps: 6 })
    // Held still, so that the guitar does not run on.
    await p.waitForTimeout(120)
    await p.mouse.move(from[0] + x, from[1] + y)
    await p.mouse.up()
    await p.waitForTimeout(700)
    return p.evaluate(() => player.camera().orbit[1])
  }
  // It turns as far one way as the other, and one drag after another counts.
  const along = [await drag(75, 0), await drag(75, 0)]
  await p.locator('#resetView').click()
  await p.waitForTimeout(700)
  along.push(await drag(-75, 0), await drag(-75, 0))
  assert.ok(along[0] > 0.3 && along[1] > along[0] + 0.3, String(along))
  assert.ok(along[2] < -0.2 && along[3] < along[2] - 0.3, String(along))
  await p.locator('#resetView').click()
  await p.locator('#resetView').waitFor({ state: 'hidden' })
  // The page scrolls on when the pointer happens to be over the guitar.
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.wheel(0, 200)
  await p.waitForFunction(() => scrollY > 100)
  await p.evaluate(() => scrollTo(0, 0))
  const ready = () => p.locator('#go:enabled').waitFor()
  for (const clip of ['Scale', 'TAB', 'Bend', 'Chords']) {
    await p.locator('[data-clip=' + clip + ']').click()
    await ready()
    assert.match(await p.locator('#code').textContent(), /player\.play\(\)$/)
    assert.ok(await p.locator('#waiting').isHidden(), clip)
    const hidden = await p.evaluate(() => {
      const code = document.querySelector('.script pre')
      return [
        code.scrollWidth - code.clientWidth,
        code.scrollHeight - code.clientHeight,
      ]
    })
    assert.deepEqual(hidden, [0, 0], clip + ' has code out of sight')
    if (clip !== 'Scale') continue
    // The labels lie over the whole picture, whatever the page does to its own icons.
    await p.waitForFunction(() => {
      const stage = document.querySelector('#demoGuitar')
      const layer = stage.querySelector('svg')
      return (
        layer.childElementCount > 10 && layer.clientWidth === stage.clientWidth
      )
    })
  }
  await p.locator('[data-kind=acoustic]').click()
  await p.waitForTimeout(100)
  await ready()
  await p.locator('[data-clip=Bend]').click()
  await ready()
  await p.locator('#audio[aria-pressed=true]').waitFor()
  await p.locator('#audio').click()
  await p.locator('#audio[aria-pressed=false]').waitFor()
  await p.locator('#go').click()
  await p.waitForFunction(
    () => document.querySelector('#timeline').valueAsNumber > 950,
  )
  console.log('Clipboard matched and download verified', url)
  await p.locator('[data-clip="MIDI"]').click()
  await p.locator('#keys').waitFor()
  await p.locator('[data-note="67"]').click()
  assert.match(await p.locator('#midiLabel').innerText(), /67/)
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
  await p.locator('#copyAgent img.codex').click()
  await p.locator('#agentDialog[open]').waitFor()
  assert.equal(await p.locator('#prompt').inputValue(), prompt)
  assert.equal((await copyButton.textContent()).trim(), idleLabel)
  await p.setViewportSize({ width: 1380, height: 920 })
  // The code of the quick start, run as somebody would who copies it.
  const quick = await p.locator('#snippet').textContent()
  await p.route('**/quick-start.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><div id="guitar" style="height:420px"></div>
        <button id="play">Play</button>
        <script type="module">${quick}
        window.lesson = player</script>`,
    }),
  )
  await get('quick-start.html')
  await p.waitForFunction(() => window.lesson)
  await p.locator('#play').click()
  await p.waitForFunction(() => lesson.snapshot().time > 700)
  await get('editor.html?program=lesson')
  await p.locator('#tools:enabled').waitFor()
  await snap('editor')
  await p.click('#tools')
  const download = p.waitForEvent('download')
  await p.locator('#preview').click()
  const lesson = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  assert.equal(lesson.version, 2)
  assert.ok(lesson.steps[0].cues.length)
  const node = await p.locator('#neck canvas').first().elementHandle()
  const assertReady = async () => {
    assert.equal(
      await p.locator('.error').count(),
      0,
      await p.locator('#result').innerText(),
    )
    assert.ok(
      await node.evaluate((el) => el.isConnected),
      'Changing examples replaced the renderer',
    )
  }
  await p.locator('#kind').selectOption('electric')
  await p.selectOption('#preset', 'Bend')
  await assertReady()
  assert.equal(await p.inputValue('#kind'), 'electric')
  assert.equal(await p.inputValue('#preset'), 'Bend')
  const time = +(await p.inputValue('#progress'))
  await p.click('#next')
  assert.equal(+(await p.inputValue('#progress')), time + 10)
  await p.click('#back')
  assert.equal(+(await p.inputValue('#progress')), time)
  await p.selectOption('#views', 'wide')
  await p.selectOption('#views', 'fret')
  await p.fill('#lift', '4.5')
  await p.click('#code')
  assert.match(await p.innerText('#readout'), /"lift": 4.5/)
  const exportMotion = p.waitForEvent('download')
  await p.click('#preview')
  const exported = JSON.parse(
    readFileSync(await (await exportMotion).path(), 'utf8'),
  )
  assert.equal(exported.steps[0].cues[0].set.rig.fret.fingers.ring.lift, 4.5)
  await p.click('#hands')
  await p.click('#animate')
  await p.waitForFunction(
    (t) => document.getElementById('progress').valueAsNumber > t,
    time,
  )
  await p.click('#animate')
  await p.selectOption('#preset', 'lesson')
  await p.selectOption('#preset', 'Bend')
  assert.equal(await p.inputValue('#lift'), '4.5')
  await p.click('#clearHands')
  await snap('motion')
  await p.click('#json')
  const raw = await p.inputValue('textarea')
  await p.fill('textarea', '[]')
  await p.click('#apply')
  await p.locator('#result.error').waitFor()
  await p.fill('textarea', raw.replace('Set the ring finger', 'Test caption'))
  await p.click('#apply')
  await assertReady()
  assert.equal(await p.textContent('#status'), 'Test caption')
  await p.selectOption('#preset', 'lesson')
  assert.equal(await p.inputValue('#preset'), 'lesson')
  await p.selectOption('#preset', 'Bend')
  assert.match(await p.inputValue('textarea'), /Test caption/)
  await p.click('#json')
  await p.click('#reset')
  assert.equal(await p.inputValue('textarea'), raw)
  for (const [group, count] of [
    ['Picking patterns', 5],
    ['Techniques', 6],
    ['Guitar', 9],
  ]) {
    const options = await p
      .locator('#preset optgroup[label="' + group + '"] option')
      .evaluateAll((els) => els.map((el) => el.value))
    assert.equal(options.length, count)
    for (const key of options) {
      await p.selectOption('#preset', key)
      await assertReady()
      await p.click('#code')
      assert.match(await p.textContent('#readout'), /createGuitar/)
      if (key === 'midi') {
        await p.click('[data-midi="66"]')
        assert.match(await p.innerText('#status'), /MIDI 66/)
      }
    }
  }
  console.log(
    'One renderer, all 20 presets, timing, edits, hand export and session drafts passed.',
  )
  await get('motion.html?clip=Slide')
  await p.locator('#tools:enabled').waitFor()
  assert.equal(await p.inputValue('#preset'), 'Slide')
  assert.match(p.url(), /editor\.html\?program=motion&clip=Slide/)
  await p.setViewportSize({ width: 390, height: 844 })
  await snap('phone-motion')
  assert.ok(await fits())
  await p.click('fretroom-nav a[href="examples.html"]')
  await p.locator('#motion a').first().waitFor()
  assert.equal(await p.locator('main section a').count(), 16)
  assert.ok(await fits())
  await p.locator('#motion a').last().click()
  await p.locator('#tools:enabled').waitFor()
  assert.equal(await p.inputValue('#preset'), 'Fingerstyle')
  await p.click('fretroom-nav a[href="guide.html"]')
  await p.locator('#start').waitFor()
  await p.selectOption('#section-menu', { label: 'MIDI input' })
  await p.waitForURL('**/guide.html#midi')
  assert.ok(await fits())
  await p.setViewportSize({ width: 1380, height: 920 })
  await p.locator('a[href="#changelog"]').click()
  await p.locator('[aria-current=location][href="#changelog"]').waitFor()
  await snap('guide')
  assert.deepEqual(errors, [])
  console.log(
    'MIDI, manual copy, mobile layout, lesson export, old links, Examples and Docs passed.',
  )
} finally {
  await browser.close()
}
