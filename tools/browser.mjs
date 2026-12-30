import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { preview } from 'vite'
import { catalog, ways } from '../dist/pieces.js'
import { invitation } from '../dist/ask.js'
import * as on from './on-page.mjs'
// SITE=address checks a site that is running.
const server =
  !process.env.SITE &&
  (await preview({
    configFile: false,
    logLevel: 'error',
    build: { outDir: 'dist' },
    preview: { port: 0, host: '127.0.0.1' },
  }))
const root =
  process.env.SITE ||
  'http://127.0.0.1:' + server.httpServer.address().port + '/'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: process.env.SOFTWARE_GL ? ['--mute-audio', '--enable-unsafe-swiftshader', '--disable-features=WebGPU'] : ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
const errors = []
async function open() {
  const p = await browser.newPage({
    viewport: { width: 1380, height: 920 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  p.setDefaultTimeout(process.env.SOFTWARE_GL ? 180_000 : 30_000)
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
  const fits = () =>
    p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  return { p, get, snap, fits }
}

// The home page, everything that can be copied there, and the Docs.
async function home() {
  const { p, get, snap, fits } = await open()
  await get('./')
  const repo = 'https://github.com/wpulier/fretroom-sdk'
  const github = p.getByRole('link', { name: 'View on GitHub', exact: true })
  assert.equal(await github.getAttribute('href'), repo)
  assert.equal(await p.locator('.intro [download]').count(), 0)
  const branding = p.locator('.intro img')
  assert.equal(await branding.count(), 1)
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
  const idleLabel = 'Copy guitar guide'
  assert.equal((await copyButton.textContent()).trim(), idleLabel)
  const copyWidth = (await copyButton.boundingBox()).width
  await p
    .getByRole('button', { name: 'Copy guitar guide', exact: true })
    .click()
  await p.getByText('Copied ✓', { exact: true }).waitFor()
  assert.equal((await copyButton.textContent()).trim(), 'Copied ✓')
  assert.equal((await copyButton.boundingBox()).width, copyWidth)
  assert.ok(await p.locator('#agentDialog').isHidden())
  assert.equal(
    await p.locator('#copied').textContent(),
    'Paste into ChatGPT, Claude or Codex. Ask for a lesson, then open the Fretroom link.',
  )
  // Verify the chat prompt and the separate optional connection download.
  const prompt = await p.locator('#prompt').inputValue()
  const { version, zip, sha256 } = await (
    await p.request.get(root + 'space.json')
  ).json()
  const offer = { version, sha256, zip: root + zip, url: root + 'playground.html' }
  assert.equal(prompt, invitation(offer))
  const folder = await p.request.get(offer.zip, { timeout: 90000 })
  assert.equal(folder.status(), 200)
  assert.equal(
    createHash('sha256')
      .update(await folder.body())
      .digest('hex'),
    sha256,
  )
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
  assert.ok(url.startsWith(root + 'downloads/'))
  const response = await p.request.get(url, { timeout: 90000 })
  assert.equal(response.status(), 200)
  assert.deepEqual(
    await response.body(),
    readFileSync('dist/downloads/' + url.split('/').pop()),
  )
  await p.waitForFunction(() => document.querySelector('#waiting').hidden)
  assert.deepEqual(await p.locator('fretroom-nav nav a').allTextContents(), [
    'Playground',
    'Docs',
    'Practice offline',
  ])
  assert.equal(await p.locator('fretroom-nav .signIn').getAttribute('href'),
    'https://fretroom-b4428cdf.firebaseapp.com/playground.html#my-music')
  assert.equal(await p.locator('fretroom-nav img').count(), 0)
  assert.equal(await p.getByRole('heading', { name: 'What it does' }).count(), 0)
  assert.ok(await p.getByRole('heading', { name: 'Redwood Twang' }).isVisible())
  assert.ok(await p.locator('[data-clip=Song][aria-pressed=true]').isVisible())
  await snap('home')
  const ready = () => p.locator('#go:enabled').waitFor()
  const checkChord = async (kind, expected) => {
    assert.equal(
      await p
        .locator('[data-kind][aria-pressed=true]')
        .getAttribute('data-kind'),
      kind,
    )
    const url = new URL(await p.locator('#openDemo').getAttribute('href'))
    assert.equal(url.searchParams.get('guitar'), kind)
    assert.equal(url.searchParams.get('labels'), 'note')
    assert.equal(url.searchParams.get('through'), '1')
    await p.waitForFunction(
      (count) => document.querySelectorAll('#demoGuitar [data-text]:not([data-fret="0"])').length === count,
      expected.length,
    )
    assert.deepEqual(
      await p.locator('#demoGuitar [data-text]').evaluateAll((notes) =>
        notes
          .filter((n) => +n.dataset.fret > 0)
          .map((n) => n.dataset.text)
          .sort(),
      ),
      expected,
    )
  }
  await checkChord('acoustic', ['B', 'G', 'G'])
  // Keep the playhead on the seventh and eighth frets through a technique change.
  await p.locator('#timeline').evaluate((slider) => {
    slider.value = 3850
    slider.dispatchEvent(new Event('input'))
  })
  assert.equal(
    await p.locator('[data-style=fingerstyle]').getAttribute('aria-pressed'),
    'true',
  )
  for (const style of ['pick', 'fingerstyle']) {
    const button = p.locator('[data-style=' + style + ']')
    await button.click()
    await ready()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    const link = new URL(await p.locator('#openDemo').getAttribute('href'))
    assert.equal(link.searchParams.get('play'), 'twang')
    assert.equal(link.searchParams.get('style'), style)
    assert.equal(await p.inputValue('#timeline'), '3850')
    await p.locator('#demoGuitar [data-fret="7"]').waitFor({ state: 'attached' })
    await p.locator('#demoGuitar [data-fret="8"]').waitFor({ state: 'attached' })
  }
  // The light model has a body of a few flat sides. It is for close views of the frets
  // and has no place where all of the guitar can be seen.
  assert.ok(
    await p.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some((e) => e.name.endsWith('/acoustic-studio.glb')),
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
  await p.waitForFunction(() => scrollY > 0)
  await p.evaluate(() => scrollTo(0, 0))
  for (const clip of ['Song', 'Scale', 'TAB', 'Bend', 'Chords']) {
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
  await p.locator('[data-kind=electric]').click()
  await ready()
  await p.locator('#demoGuitar[aria-busy]').waitFor({ state: 'detached' })
  await checkChord('electric', ['A', 'C', 'E'])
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
  assert.ok(await fits())
  await p.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error('Blocked')
    }
  })
  await copyButton.click()
  await p.locator('#agentDialog[open]').waitFor()
  assert.ok((await p.locator('#prompt').inputValue()).includes('I selected this example'))
  assert.equal((await copyButton.textContent()).trim(), idleLabel)
  await p.setViewportSize({ width: 1380, height: 920 })
  await p.keyboard.press('Escape')
  await p.locator('a[href="guide.html#quick"]').click()
  await p.locator('#quick').waitFor()
  assert.equal(await p.locator('#overview + p + dl dt').count(), 6)
  await p.locator('#copyCode').click()
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    await p.locator('#snippet').textContent(),
  )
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
  await p.setViewportSize({ width: 390, height: 844 })
  await get('guide.html')
  await p.locator('#start').waitFor()
  await p.selectOption('#section-menu', { label: 'MIDI input' })
  await p.waitForURL('**/guide.html#midi')
  assert.ok(await fits())
  await p.setViewportSize({ width: 1380, height: 920 })
  await p.locator('a[href="#changelog"]').click()
  await p.locator('[aria-current=location][href="#changelog"]').waitFor()
  await snap('guide')
}

// One page for the songs, the techniques and the fretboard. An old link opens the same piece
// in it.
async function playground() {
  const { p, get, snap, fits } = await open()
  const settled = () => on.settled(p)
  const choose = (id, how) => on.choose(p, id, how)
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
  await choose('shape')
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
  await choose('shape')
  assert.ok(await p.locator('#revert').isHidden())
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
    // The code is written with the next picture.
    await p.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    )
    code[name] = await p.textContent('#readout')
    assert.match(code[name], /createGuitar/)
    if (name === 'midi') assert.match(code[name], /createMidiInput/)
  }
  // Everything is there in three ways. The code of each piece is read in one of them.
  const entries = catalog.flatMap((c) => c.items)
  for (const [i, { id }] of entries.entries()) {
    await choose(id)
    for (const way of Object.keys(ways)) {
      await choose(id, { way })
      assert.equal(await p.locator('#note.error').count(), 0, id + ' ' + way)
      assert.equal(await p.evaluate(() => player.state.style), way)
      if (way === Object.keys(ways)[i % 3]) await read(id + ' ' + way)
    }
  }
  assert.ok(
    await node.evaluate((el) => el.isConnected),
    'Another example replaced the renderer',
  )
  await choose('pattern')
  for (const pattern of await p
    .locator('#pattern option')
    .evaluateAll((all) => all.map((o) => o.value))) {
    await p.selectOption('#pattern', pattern)
    await settled()
    await read('pattern ' + pattern)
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
  await choose('shape')
  await p.selectOption('#chord', 'A')
  await settled()
  await p.selectOption('#quality', 'm7')
  await settled()
  assert.equal(await p.textContent('#title'), 'Am7')
  await p.check('#labels [value=interval]')
  await reads('1', '5', '♭3', '♭7')
  await p.check('#labels [value=note]')
  await reads('A', 'C', 'E', 'G')
  await p.check('#octaves')
  await reads('A2', 'C4', 'E4', 'G3')
  await p.uncheck('#octaves')
  // What shows developers one part of the SDK each has a link of its own.
  const readDemo = async (link, name) => {
    await on.demo(p, link)
    await p.click('#tools')
    await p.click('#code')
    await read(name)
  }
  for (const name of [
    ...['barre', 'scale', 'free', 'midi'],
    ...['parts', 'bend', 'studio', 'lesson'],
  ])
    await readDemo('program=' + name, name)
  await readDemo('program=motion&clip=Fingerstyle', 'fingerstyle')
  await on.demo(p, 'program=midi')
  await p.click('[data-midi="66"]')
  await p.getByText('Note 66, string 2').waitFor()
  // A tap on the fretboard adds a note, and the pose somebody has made is written down.
  await on.demo(p, 'program=free')
  await p.click('#tools')
  await p.click('#json')
  await reads('C', 'C', 'E', 'E', 'G')
  const neck = await p.locator('#stage').boundingBox()
  const before = await p.inputValue('#cues')
  assert.match(before, /\[null, 3, 2, 0, 1, 0\]/)
  await p.mouse.click(neck.x + neck.width * 0.62, neck.y + neck.height * 0.5)
  await p.waitForFunction(
    (before) => document.querySelector('#cues').value !== before,
    before,
  )
  assert.doesNotMatch(await p.inputValue('#cues'), /\[null, 3, 2, 0, 1, 0\]/)
  await p.click('#clear')
  await settled()
  await reads()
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
      if (name === 'midi') {
        const plays = () =>
          keyboard.onmidimessage({ data: new Uint8Array([0x90, 66, 96]) })
        assert.ok(await page.evaluate(plays), 'A note of the keyboard is lost')
      }
      await page.close()
    }
  }
  await Promise.all(Array.from({ length: +process.env.JOBS || 3 }, run))
  console.log(
    `One renderer and ${ran} pieces: timing, edits, hand export, session drafts and the code of each.`,
  )
  for (const [old, title] of [
    ['motion.html?clip=Slide', 'Slide'],
    ['playing/', 'Travis picking'],
    ['playing/editor.html?clip=Legato', 'Hammer-on and pull-off'],
    ['editor.html?program=chord&instrument=electric', 'Cmaj7'],
    ['songs.html?style=hybrid&play=twang', 'Redwood Twang'],
    ['examples.html', 'Paper Moonrise'],
    ['?program=motion&clip=Bend', 'Bend'],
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
  // On a phone the shelf folds once something is chosen, and the guitar is in sight.
  await choose('technique.Slide')
  assert.equal(await p.textContent('#title'), 'Slide')
  assert.equal(await p.locator('#list [data-row]').count(), 0)
  await p.waitForFunction(() => {
    const { top, bottom } = document
      .querySelector('#stage')
      .getBoundingClientRect()
    return top >= 0 && bottom <= innerHeight
  })
  await p.locator('a[href="guide.html"]').first().click()
  await p.locator('#start').waitFor()
  assert.ok(await fits())
}

try {
  await Promise.all([home(), playground()])
  assert.deepEqual(errors, [])
  console.log(
    'MIDI, manual copy, mobile layout, lesson export, old links and Docs passed.',
  )
} finally {
  await browser.close()
  await server?.close?.()
}
