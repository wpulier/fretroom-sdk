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
    'Playground',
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
  // One page for the songs, the techniques and the fretboard. An old link opens the same
  // piece in it.
  const settled = () =>
    p.waitForFunction(
      () =>
        window.player &&
        document.querySelector('#waiting').hidden &&
        ![...document.querySelectorAll('.bar button')].some((b) => b.disabled),
    )
  const choose = async (piece) => {
    await p.locator(`[data-piece="${piece}"]`).click()
    await settled()
  }
  const file = async (button) => {
    const download = p.waitForEvent('download')
    await p.click(button)
    return JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  }
  await get('editor.html?program=lesson')
  await settled()
  await snap('playground')
  const node = await p.locator('#stage canvas').first().elementHandle()
  await p.click('#tools')
  const lesson = await file('#export')
  assert.equal(lesson.version, 2)
  assert.ok(lesson.steps[0].cues.length)
  await choose('technique.Bend')
  assert.match(await p.textContent('#caption'), /Set the ring finger/)
  const at = () => p.evaluate(() => player.time())
  await p.click('#next')
  assert.equal(await at(), 10)
  await p.click('#back')
  assert.equal(await at(), 0)
  await p.click('[data-view=own]')
  await p.click('[data-view=fret]')
  await p.click('#hands')
  await p.fill('#lift', '4.5')
  await p.click('#code')
  assert.match(await p.textContent('#readout'), /lift: 4.5/)
  const exported = await file('#export')
  assert.equal(exported.steps[0].cues[0].set.rig.fret.fingers.ring.lift, 4.5)
  await p.click('#hands')
  await p.click('#play')
  await p.waitForFunction(() => player.time() > 100)
  await p.click('#play')
  await choose('board.lesson')
  await choose('technique.Bend')
  assert.equal(await p.inputValue('#lift'), '4.5')
  await p.click('#clearHands')
  await snap('technique')
  await p.click('#json')
  const raw = await p.inputValue('#cues')
  await p.fill('#cues', '[]')
  await p.click('#apply')
  await p.locator('#note.error').waitFor()
  await p.fill('#cues', raw.replace('Set the ring finger', 'Test caption'))
  await p.click('#apply')
  await p.waitForFunction(
    () => document.querySelector('#caption').textContent === 'Test caption',
  )
  // What somebody has made of a piece is there when they come back.
  await choose('board.lesson')
  assert.ok(await p.locator('#mine').isHidden())
  await choose('technique.Bend')
  assert.match(await p.inputValue('#cues'), /Test caption/)
  await p.click('#revert')
  await p.waitForFunction(
    (raw) => document.querySelector('#cues').value === raw,
    raw,
  )
  await p.click('#code')
  // Everything in the list opens, and its code runs in a page of its own.
  const code = {}
  const read = async (name) => {
    assert.equal(await p.locator('#note.error').count(), 0, name)
    assert.ok(
      await node.evaluate((el) => el.isConnected),
      name + ' replaced the renderer',
    )
    // The code is written with the next picture.
    await p.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    )
    code[name] = await p.textContent('#readout')
    assert.match(code[name], /createGuitar/)
    if (name === 'board.midi') assert.match(code[name], /createMidiInput/)
  }
  const pieces = () =>
    p
      .locator('#list [data-piece]')
      .evaluateAll((all) => all.map((b) => b.dataset.piece))
  for (const style of ['pick', 'hybrid', 'fingerstyle']) {
    await p.click(`[data-style=${style}]`)
    await settled()
    for (const song of (await pieces()).slice(0, 3)) {
      await choose(song)
      await read(song)
    }
  }
  const others = (await pieces()).slice(3)
  assert.equal(others.length, 4 + 6 + 9)
  for (const piece of others) {
    await choose(piece)
    await read(piece)
    if (piece !== 'pattern') continue
    for (const style of await p
      .locator('#pattern option')
      .evaluateAll((all) => all.map((o) => o.value))) {
      await p.selectOption('#pattern', style)
      await settled()
      await read('pattern ' + style)
    }
  }
  const text = () =>
    p
      .locator('#stage svg [data-text]')
      .evaluateAll((all) => all.map((e) => e.dataset.text))
  // The labels of the guitar come with its next picture.
  const reads = async (...want) => {
    let now
    for (let i = 0; i < 40; i++) {
      now = (await text()).sort()
      if (String(now) === String(want)) return
      await p.waitForTimeout(50)
    }
    assert.deepEqual(now, want)
  }
  await choose('board.midi')
  await p.click('[data-midi="66"]')
  await p.getByText('Note 66, string 2').waitFor()
  await choose('board.chord')
  await p.selectOption('#root', 'A')
  await settled()
  await p.selectOption('#quality', 'm7')
  await settled()
  assert.equal(await p.textContent('#title'), 'Am7')
  await reads('1', '5', '♭3', '♭7')
  await p.selectOption('#labels', 'note')
  await reads('A2', 'C4', 'E4', 'G3')
  // A tap on the fretboard adds a note, and the pose somebody has made is written down.
  await choose('board.free')
  await p.click('#json')
  await reads('C3', 'C4', 'E3', 'E4', 'G3')
  const neck = await p.locator('#stage').boundingBox()
  await p.mouse.click(neck.x + neck.width * 0.62, neck.y + neck.height * 0.5)
  await p.locator('#mine').waitFor()
  assert.doesNotMatch(await p.inputValue('#cues'), /\[null, 3, 2, 0, 1, 0\]/)
  await p.click('#clear')
  await settled()
  await reads()
  await p.click('#revert')
  await settled()
  await reads('C3', 'C4', 'E3', 'E4', 'G3')
  const names = Object.keys(code)
  let ran = 0
  const run = async () => {
    for (let name; (name = names.shift()); ran++) {
      // In a window of its own, because a tab in the background draws too slowly.
      const page = await browser.newPage()
      page.setDefaultTimeout(60000)
      page.on('pageerror', (e) => errors.push(name + ': ' + e.message))
      await page.route('**/copied.html', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><div id="guitar" style="height:420px"></div>
            <button id="play">Play</button>
            <script type="module">${code[name]}
            window.made = typeof player === 'undefined' ? {} : player</script>`,
        }),
      )
      await page.addInitScript(() => {
        window.keyboard = {}
        navigator.requestMIDIAccess = async () => ({
          inputs: new Map([['keyboard', keyboard]]),
        })
      })
      await page.goto(new URL('copied.html', root).href)
      await page
        .waitForFunction(() => window.made)
        .catch(() => {
          throw Error('The code of ' + name + ' does not run')
        })
      await page.click('#play')
      if (code[name].includes('player.play()'))
        await page.waitForFunction(() => made.snapshot().time > 200)
      if (name === 'board.midi') {
        const plays = () =>
          keyboard.onmidimessage({ data: new Uint8Array([0x90, 66, 96]) })
        assert.ok(await page.evaluate(plays), 'A note of the keyboard is lost')
      }
      await page.close()
    }
  }
  await Promise.all([run(), run(), run()])
  console.log(
    `One renderer and ${ran} pieces: timing, edits, hand export, session drafts and the code of each.`,
  )
  for (const [old, title] of [
    ['motion.html?clip=Slide', 'Slide up two frets'],
    ['playing/', 'Travis picking'],
    ['playing/editor.html?clip=Legato', 'Hammer-on and pull-off'],
    ['editor.html?program=chord&instrument=electric', 'Cmaj7'],
    ['songs.html?style=hybrid&play=twang', 'Redwood Twang'],
    ['examples.html', 'Porch Light'],
    ['?program=motion&clip=Bend', 'Whole-step bend'],
  ]) {
    await get(old)
    await p.waitForURL('**/playground.html?*')
    await settled()
    if ((await p.textContent('#title')) !== title)
      errors.push(`${old} opens ${await p.textContent('#title')}`)
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await snap('phone-playground')
  assert.ok(await fits())
  // On a phone the list stands under the guitar, which comes back into sight.
  await p.locator('[data-piece="technique.Slide"]').click()
  await p.waitForFunction(() => scrollY < 100)
  await settled()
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
    'MIDI, manual copy, mobile layout, lesson export, old links and Docs passed.',
  )
} finally {
  await browser.close()
}
