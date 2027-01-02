// Fresh profile, fixed chat examples with no connector, then a second browser process.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { preview } from 'vite'
import {
  instructions,
  invitation,
  readReply,
  starterFile,
} from '../site/handoff.js'
import { settled } from './on-page.mjs'
const profile = mkdtempSync(join(tmpdir(), 'fretroom-profile-'))
const site = await preview({
  configFile: false,
  preview: { port: 0, host: '127.0.0.1' },
})
const studio =
  'http://127.0.0.1:' + site.httpServer.address().port + '/playground.html'
let browser, page
const errors = []
const boot = async (width = process.env.SOFTWARE_GL ? 820 : 1220) => {
  browser = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME,
    channel: process.env.CHROME ? undefined : 'chrome',
    args: [
      '--mute-audio',
      '--disable-features=WebGPU',
      process.env.FLAT ? '--disable-webgl' : '--enable-unsafe-swiftshader',
    ],
    viewport: { width, height: width === 820 ? 665 : 830 },
    permissions: ['clipboard-write', 'clipboard-read'],
  })
  page = browser.pages()[0]
  // Measure the signal sent to the audio output, even on a muted CI machine.
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect
    window.outputs = []
    AudioNode.prototype.connect = function (destination, ...args) {
      const result = connect.call(this, destination, ...args)
      if (destination === this.context.destination) {
        const tap = this.context.createAnalyser()
        connect.call(this, tap)
        window.outputs.push(tap)
      }
      return result
    }
  })
  page.on('pageerror', (error) => {
    console.error(error)
    errors.push(error.message)
  })
  page.on('request', (r) => {
    if (
      r.url().startsWith('http') &&
      new URL(r.url()).origin !== new URL(studio).origin
    )
      errors.push(r.url())
  })
  page.setDefaultTimeout(process.env.FLAT ? 30000 : 180000)
}
const shot = async (label) => {
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + '-' + label + '.png' })
}
const music = async () =>
  page.evaluate(() => JSON.parse(localStorage.getItem('fretroom.lessons')))
const click = async (id) => page.click('#' + id)
// Replays of the scores returned by an isolated Codex conversation.
const { first, answer, harder, sections, lesson, simpler } = JSON.parse(
  readFileSync(new URL('./chat-replies.json', import.meta.url), 'utf8'),
)
async function pasteReply(hash) {
  await page.focus('#choose')
  await page.evaluate(async (link) => {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob(['Open in Fretroom\nPress Play.'], {
          type: 'text/plain',
        }),
        'text/html': new Blob(
          [
            '<a href="' +
              link +
              '">Open in Fretroom</a><p>Press Play.</p><img src="https://example.invalid/a.png">',
          ],
          { type: 'text/html' },
        ),
      }),
    ])
  }, studio + hash)
  await page.keyboard.press('Control+v')
  await page.locator('#musicDialog[open]').waitFor()
  assert.equal(await page.inputValue('#reply'), studio + hash)
  await click('readMusic')
}
try {
  await boot()
  // Even a stalled renderer must not gate the handoff.
  let resume,
    stalled = false
  const blocked = new Promise((resolve) => {
    resume = resolve
  })
  await page.route('**/overview.js*', async (route) => {
    stalled = true
    await blocked
    await route.continue()
  })
  await page.goto(new URL('./', studio).href, { waitUntil: 'commit' })
  await page.waitForFunction(
    () => !!document.getElementById('copyAgent')?.onclick,
  )
  await click('copyAgent')
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(prompt, invitation({ url: studio }))
  assert.ok(prompt.endsWith('/SKILL.md') && !prompt.includes('\n'))
  assert.ok(!(await page.isVisible('#agentDialog')))
  const guide = await page.request.get(new URL('SKILL.md', studio).href)
  assert.equal(guide.status(), 200)
  assert.equal(await guide.text(), starterFile())
  await click('copyFull')
  const full = instructions({ url: studio })
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), full)
  assert.ok(!(await page.isVisible('#agentDialog')))
  await click('copyAgent')
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    prompt,
  )
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error('blocked')
    }
  })
  await click('copyAgent')
  await page.locator('#agentDialog[open]').waitFor()
  assert.equal(await page.inputValue('#prompt'), prompt)
  assert.ok(
    await page.evaluate(
      () =>
        document.getElementById('prompt').selectionEnd ===
        document.getElementById('prompt').value.length,
    ),
  )
  await click('copyFullInside')
  assert.equal(await page.inputValue('#prompt'), full)
  assert.ok(
    await page
      .locator('#prompt')
      .evaluate(
        (box) =>
          box.selectionStart === 0 && box.selectionEnd === box.value.length,
      ),
  )
  await page.keyboard.press('Escape')
  await click('showPrompt')
  assert.equal(await page.inputValue('#prompt'), prompt)
  await page.keyboard.press('Escape')
  assert.equal(stalled, true)
  resume()
  await page.goto(studio)
  await settled(page)
  await shot('empty')
  assert.equal(await page.innerText('#title'), 'Untitled')
  assert.ok(await page.isVisible('#emptyTab'))
  assert.equal(await music(), null)
  assert.equal(await page.getByText('Copy for AI', { exact: true }).count(), 0)
  assert.equal(await page.innerText('#connect'), 'Browser')
  assert.ok(await page.isVisible('#kinds'))
  // The library and editor can leave a narrow stage on a wide desktop.
  // Measure the real controls without making the renderer resize its canvas.
  const covered = await page.evaluate(() => {
    const scene = document.createElement('div')
    scene.className = 'scene'
    scene.style.cssText = 'position:fixed;visibility:hidden;top:0;left:0'
    const over = document.querySelector('.scene .over').cloneNode(true)
    const views = over.querySelector('#views')
    views.hidden = false
    scene.append(over)
    document.body.append(scene)
    try {
      return [500, 540, 580, 620, 660, 700].filter((width) => {
        scene.style.width = width + 'px'
        const kind = over.querySelector('#kinds').getBoundingClientRect()
        const camera = views.getBoundingClientRect()
        return camera.top !== kind.top || camera.height > kind.height ||
          camera.right > scene.getBoundingClientRect().right
      })
    } finally {
      scene.remove()
    }
  })
  assert.deepEqual(covered, [], 'camera controls cover the hands')
  const guitar = async (kind) => {
    // State can switch instruments before WebGL presents even one frame
    // of the new guitar. A cached score must still report that it is loading.
    const changed = await page.evaluate((next) => {
      if (player.instrument() === next || document.querySelector('#views').hidden)
        return false
      const ctx = document.querySelector('#stage canvas').getContext('2d')
      const draw = ctx.drawImage
      window.presented = false
      ctx.drawImage = function (...args) {
        const result = draw.apply(this, args)
        if (player.instrument() === next) {
          window.presented = true
          delete this.drawImage
        }
        return result
      }
      return true
    }, kind)
    await page.click('[data-kind="' + kind + '"]')
    await page.waitForFunction((kind) => player.instrument() === kind, kind)
    await settled(page)
    if (changed)
      assert.ok(await page.evaluate(() => window.presented), 'Still showing the previous guitar')
  }
  await guitar('electric')
  if (!process.env.FLAT) {
    await page.click('[data-view="pick"]')
    await settled(page)
    assert.equal(await page.getAttribute('#views', 'data-active'), 'pick')
  }
  await page.evaluate(
    (message) => navigator.clipboard.writeText(message),
    prompt,
  )
  await page.keyboard.press('Control+v')
  await page.locator('#musicDialog[open]').waitFor()
  await click('readMusic')
  await page.locator('#importError:not(:empty)').waitFor()
  assert.match(await page.innerText('#importError'), /instructions for your AI/)
  assert.equal(await page.isVisible('#repairMusic'), false)
  await page.keyboard.press('Escape')
  await page.evaluate(
    (link) => navigator.clipboard.writeText(link),
    studio + first,
  )
  await page.keyboard.press('Control+v')
  await page.locator('#musicDialog[open]').waitFor()
  assert.equal(await page.inputValue('#reply'), studio + first)
  assert.equal(await music(), null)
  await page.keyboard.press('Escape')
  await page.goto('about:blank')
  await page.goto(studio + first)
  await page.waitForFunction(
    () => document.querySelector('#title').innerText === 'Gentle Morning',
  )
  await settled(page)
  assert.ok(!page.url().includes('#'))
  assert.equal((await music())[0].items.length, 1)
  assert.equal(await page.locator('#mode').count(), 0)
  assert.equal(await page.evaluate(() => player.instrument()), 'electric')
  const initial = (await music())[0].items[0]
  // A long TAB can contain thousands of SVG elements. Ticking the fine
  // counter must not replace its children and invalidate the score.
  const counter = await page.evaluateHandle(
    () => document.querySelector('#millis').firstChild,
  )
  await page.evaluate(() => player.seek(2000))
  assert.equal(await page.textContent('#millis'), '2000 ms')
  assert.ok(
    await counter.evaluate(
      (text) => text === document.querySelector('#millis').firstChild,
    ),
  )
  await counter.dispose()
  await guitar('acoustic')
  assert.ok(Math.abs((await page.evaluate(() => player.time())) - 2000) < 2)
  assert.deepEqual((await music())[0].items, [initial])
  await page.evaluate(() => player.seek(0))
  assert.equal(await page.evaluate(() => player.duration()), 16000)
  await click('play')
  await page.waitForFunction(() => player.time() > 100)
  await page.waitForFunction(
    () =>
      outputs.some((tap) => {
        const data = new Float32Array(tap.fftSize)
        tap.getFloatTimeDomainData(data)
        return data.some((value) => Math.abs(value) > 0.001)
      }),
    null,
    { polling: 50 },
  )
  if (process.env.FLAT) {
    // Dragging the playhead retains the user's playback intent. A paused
    // seek also paints the progress track without waiting for Play.
    const timeline = page.getByRole('slider', { name: 'Position' })
    const { x, y, width, height } = await timeline.boundingBox()
    const drag = async (from, to) => {
      await page.mouse.move(x + width * from, y + height / 2)
      await page.mouse.down()
      await page.mouse.move(x + width * to, y + height / 2, { steps: 4 })
      await page.mouse.up()
    }
    await drag(0.2, 0.5)
    await page.waitForFunction(() => player.time() > 8100)
    assert.equal(await page.innerText('#play'), 'Pause')
    await click('play')
    await drag(0.5, 0.25)
    assert.equal(await page.innerText('#play'), 'Play')
    const progress = await timeline.evaluate((el) =>
      parseFloat(el.style.getPropertyValue('--played')),
    )
    assert.ok(Math.abs(progress - 25) < 5, 'Progress follows the thumb')
  } else await click('play')
  await page.evaluate(() => player.seek(0))
  await pasteReply(first)
  await page.locator('#musicDialog').waitFor({ state: 'hidden' })
  await settled(page)
  assert.equal((await music())[0].items.length, 1)
  await pasteReply(answer)
  await page.locator('#editChoice').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('#editChoice').waitFor({ state: 'hidden' })
  assert.deepEqual((await music())[0].items, [initial])
  await click('readMusic')
  await click('replaceMusic')
  await page.locator('#musicDialog').waitFor({ state: 'hidden' })
  await settled(page)
  const simplified = (await music())[0].items[0]
  assert.equal(simplified.id, initial.id)
  assert.deepEqual(
    simplified.music.events.slice(0, 16),
    initial.music.events.slice(0, 16),
  )
  assert.ok(
    simplified.music.events
      .slice(16)
      .every((e) => e.notes.length === 1 && e.notes[0].fret === 0),
  )
  if (!process.env.FLAT) {
    const front = await page.evaluate(() => player.camera())
    await page.click('[data-view="fret"]')
    await settled(page)
    assert.ok((await page.evaluate(() => player.camera().zoom)) > front.zoom)
    assert.equal(await page.isVisible('#resumeCamera'), false)
  }
  // The practice choices are visible and usable with the keyboard.
  assert.equal(
    await page.locator(':is(.bar, #practiceRow, #rangePanel, #fine) select, .room > .layers, #percent').count(),
    0,
  )
  assert.equal(await page.locator('#practiceRow #tools').innerText(), '')
  assert.equal(await page.innerText('#savedWhere'), '')
  const show = page.getByRole('button', { name: 'Guitar layers', exact: true })
  assert.equal((await show.innerText()).trim(), 'Guitar layers')
  assert.ok(await show.locator('svg:first-child').isVisible())
  await show.press('ArrowDown')
  const layerGroup = page.getByRole('group', { name: 'Guitar layers', exact: true })
  assert.ok(await layerGroup.isVisible())
  const switches = layerGroup.locator('button:visible .layerSwitch')
  assert.equal(await switches.count(), process.env.FLAT ? 3 : 6)
  assert.equal(await page.evaluate(() => document.activeElement.dataset.layer), 'strings')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement.dataset.layer), 'frets')
  await page.keyboard.press('Escape')
  assert.ok(await page.isHidden('#layers'))
  assert.equal(await page.evaluate(() => document.activeElement.id), 'showLayers')
  const labels = page.locator('.bar').getByRole('radiogroup', { name: 'Label with' })
  await labels.getByRole('radio', { name: 'Notes' }).check()
  assert.ok(await page.isVisible('#octaves'))
  // With the sidebar open both rows must still leave room for the guitar.
  // A second line in each used to cost the stage 84 px on a small laptop.
  const viewport = page.viewportSize()
  await page.setViewportSize({ width: 1024, height: 768 })
  for (const selector of ['#practiceRow', '.room > .bar']) {
    const row = page.locator(selector)
    assert.ok((await row.boundingBox()).height <= 56, selector + ' wrapped')
    assert.ok(await row.evaluate((el) => el.scrollWidth <= el.clientWidth))
  }
  await page.setViewportSize(viewport)
  await labels.getByRole('radio', { name: 'Notes' }).press('ArrowRight')
  assert.ok(await labels.getByRole('radio', { name: 'Intervals' }).isChecked())
  assert.ok(await page.isHidden('#octaves'))
  const none = labels.getByRole('radio', { name: 'None' })
  const labelLayer = page.locator('[data-layer=labels]')
  await none.check()
  assert.ok(await none.isVisible())
  assert.equal(await page.evaluate(() => player.layers().labels), false)
  assert.equal(await labelLayer.getAttribute('aria-pressed'), 'false')
  await show.click()
  await labelLayer.locator('.layerSwitch').click()
  assert.equal(await labelLayer.getAttribute('aria-pressed'), 'true')
  assert.ok(await layerGroup.isVisible())
  assert.ok(await labels.getByRole('radio', { name: 'Intervals' }).isChecked())
  await labelLayer.click()
  assert.ok(await none.isChecked())
  await page.keyboard.press('Escape')
  await labels.getByRole('radio', { name: 'Intervals' }).check()
  assert.equal(await page.evaluate(() => player.layers().labels), true)
  assert.equal(await labelLayer.getAttribute('aria-pressed'), 'true')
  // The only playback rate field is BPM. Sheet zoom stays independent.
  const tempo = page.getByRole('spinbutton', { name: 'Tempo in BPM' })
  const setBpm = async (value) => {
    await tempo.fill(String(value))
    await tempo.press('Enter')
  }
  const atSpeed = async (bpm, percent) => {
    assert.equal(await tempo.inputValue(), String(bpm))
    assert.equal(await page.evaluate(() => Math.round(player.state.pace * 10) / 10), percent)
  }
  await atSpeed(60, 100)
  await click('larger')
  await atSpeed(60, 100)
  await click('usual')
  await setBpm(30)
  await atSpeed(30, 50)
  assert.equal(await page.textContent('#clock'), '0:00 / 0:32')
  await setBpm(60)
  await atSpeed(60, 100)
  await click('faster')
  await atSpeed(61, 101.7)
  await click('slower')
  await atSpeed(60, 100)
  await tempo.fill('72')
  await tempo.press('Tab')
  await atSpeed(72, 120)
  await tempo.fill('99')
  await tempo.press('Escape')
  await atSpeed(72, 120)
  await tempo.fill('')
  await tempo.press('Enter')
  await atSpeed(72, 120)
  await tempo.fill('999')
  await tempo.press('Enter')
  await atSpeed(180, 300)
  assert.ok(await page.isDisabled('#faster'))
  assert.match(await page.innerText('#toast'), /6–180 BPM/)
  await setBpm(60)
  const playback = page.getByRole('group', { name: 'Playback', exact: true })
  assert.equal(
    await playback.evaluate((bar) => getComputedStyle(bar).backgroundColor),
    await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
  )
  for (const name of ['Loop', 'Count in', 'Metronome']) {
    const toggle = page.getByRole('checkbox', { name, exact: true })
    const checked = await toggle.isChecked()
    assert.ok(await toggle.locator('+ svg').isVisible(), name)
    await toggle.press('Space')
    assert.equal(await toggle.isChecked(), !checked)
    await toggle.click()
    assert.equal(await toggle.isChecked(), checked)
  }
  assert.equal(await page.getAttribute('#whole', 'aria-pressed'), 'true')
  await page.getByRole('button', { name: 'Set range' }).click()
  await page.fill('#firstBar', '3')
  await page.fill('#lastBar', '4')
  await click('loopBars')
  assert.equal(await page.getAttribute('#whole', 'aria-pressed'), 'false')
  await tempo.fill('45')
  await tempo.press('Enter')
  await atSpeed(45, 75)
  assert.equal(await page.textContent('#points'), '10.67s – 21.33s')
  await setBpm(36)
  await atSpeed(36, 60)
  assert.equal(await page.textContent('#points'), '13.33s – 26.67s')
  await shot('play')
  await click('startSearch')
  await page.getByRole('button', { name: 'All music', exact: true }).click()
  await page.getByLabel('Favorite Gentle Morning', { exact: true }).click()
  page.once('dialog', (d) => d.accept('Warmups'))
  await page.getByLabel('Manage Gentle Morning', { exact: true }).selectOption('create')
  await page.keyboard.press('Escape')
  await click('endSearch')
  assert.ok(await page.isHidden('#shelf'))
  assert.deepEqual(await page.locator('#list .folder .label').allTextContents(), [
    'Warmups',
    'Favorites',
  ])
  for (const name of ['Favorites', 'Warmups']) {
    const folder = page.getByRole('button', { name, exact: true })
    await folder.click()
    assert.equal(await folder.getAttribute('aria-expanded'), 'true')
    assert.equal(await page.locator('.folderBody .piece').innerText(), 'Gentle Morning')
    assert.ok(await page.isHidden('#shelf'))
  }
  await page.evaluate(() => { location.hash = 'paste' })
  await page.fill(
    '#reply',
    '```json\n{"kind":"note","note":{"string":7,"fret":99}}\n```',
  )
  await click('readMusic')
  await page.locator('#repairMusic').waitFor()
  assert.ok((await page.inputValue('#reply')).includes('99'))
  assert.equal((await music())[0].items.length, 1)
  await page.selectOption('#destination', 'replace')
  const raw = (await music())[0].items[0]
  raw.music = readReply(harder).music
  await page.fill(
    '#reply',
    'Here it is\n```json\n' + JSON.stringify(raw) + '\n```',
  )
  await click('readMusic')
  await page.locator('#musicDialog').waitFor({ state: 'hidden' })
  await settled(page)
  const variation = (await music())[0].items[0]
  assert.equal(variation.id, initial.id)
  assert.deepEqual(
    variation.music.events.slice(0, 16),
    initial.music.events.slice(0, 16),
  )
  assert.equal(
    variation.music.events.filter((e) => e.notes.length === 2).length,
    4,
  )
  assert.equal(await page.textContent('#range'), 'Bars 3–4')
  assert.equal(await page.inputValue('#labels :checked'), 'interval')
  // The entire slowed loop outlasts the old 12-second Undo notification.
  await page.locator('#toast').waitFor({ state: 'hidden' })
  await shot('variation')
  await click('undoMusic')
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem('fretroom.lessons'))[0].items[0].music
        .events[16].notes.length === 1,
  )
  await settled(page)
  assert.deepEqual((await music())[0].items, [simplified])
  await page.evaluate(() => player.seek(9360))
  await page.goto('about:blank')
  await browser.close()
  await boot(390)
  await page.goto(studio)
  await settled(page)
  await shot('mobile-empty')
  assert.equal(await page.innerText('#title'), 'Gentle Morning')
  await shot('restored')
  for (const id of ['play', 'time', 'sound', 'bpm', 'labels', 'showLayers', 'tools']) {
    const box = await page.locator('#' + id).boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 390, id + ' fits on the phone')
  }
  assert.equal(await page.evaluate(() => player.instrument()), 'acoustic')
  assert.equal(await page.inputValue('#bpm'), '36')
  assert.equal(await page.evaluate(() => player.state.pace), 60)
  assert.equal(await page.inputValue('#labels :checked'), 'interval')
  if (!process.env.FLAT)
    assert.equal(await page.getAttribute('#views', 'data-active'), 'fret')
  assert.equal(await page.textContent('#range'), 'Bars 3–4')
  assert.deepEqual((await music())[0].items, [simplified])
  assert.ok(Math.abs((await page.evaluate(() => player.time())) - 9360) < 2)
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  )
  // A named loop and the layer picker must remain separate tap targets.
  if (process.env.FLAT) {
    for (const width of [320, 350, 393]) {
      await page.setViewportSize({ width, height: 830 })
      const picker = page.getByRole('button', { name: 'Guitar layers', exact: true })
      const range = await page.locator('#range').boundingBox()
      const button = await picker.boundingBox()
      assert.ok(range.x + range.width < button.x && button.x + button.width <= width)
      await picker.click()
      const panel = await page.locator('#layers').boundingBox()
      assert.ok(panel.x >= 0 && panel.x + panel.width <= width)
      await page.keyboard.press('Escape')
    }
    await page.setViewportSize({ width: 390, height: 830 })
  }
  await click('choose')
  await page.getByRole('menuitem', { name: 'History', exact: true }).click()
  await page.getByText('Restore', { exact: true }).first().waitFor()
  await page.keyboard.press('Escape')
  await page.goto(studio + answer)
  await settled(page)
  await page.waitForFunction(
    () => document.querySelector('#title').innerText === 'Gentle Morning',
  )
  assert.equal((await music())[0].items.length, 1)
  // An ordinary follow-up link may update the score only with consent.
  const revised = harder
  const prior = (await music())[0].items[0]
  await page.goto(studio + revised)
  await page.locator('#editChoice').waitFor()
  assert.equal((await music())[0].items[0].music.events[0].notes[0].fret, 3)
  await click('replaceMusic')
  await settled(page)
  const after = (await music())[0].items
  assert.equal(after.length, 1)
  assert.equal(after[0].id, prior.id)
  assert.deepEqual(after[0].music, variation.music)
  assert.equal(await page.textContent('#range'), 'Bars 3–4')
  await click('range')
  await page.fill('#lastBar', '3')
  await click('loopBars')
  assert.equal(await page.textContent('#range'), 'Bar 3')
  if (process.env.FLAT) {
    // Clicking a follow-up reply often opens a new tab. The original loop
    // should keep going until the other player actually takes over.
    await click('play')
    await page.waitForFunction(() =>
      document.querySelector('#play').innerText.includes('Pause'),
    )
    const other = await browser.newPage()
    await other.goto(studio + answer)
    await other.locator('#editChoice[open]').waitFor()
    assert.match(await page.innerText('#play'), /Pause/)
    await other.click('#replaceMusic')
    await settled(other)
    assert.match(await page.innerText('#play'), /Pause/)
    assert.equal(await other.inputValue('#bpm'), '36')
    assert.equal(await other.evaluate(() => player.state.pace), 60)
    await other.click('#play')
    await page.waitForFunction(() =>
      document.querySelector('#play').innerText.includes('Play'),
    )
    assert.match(await other.innerText('#play'), /Pause/)
    await other.close()
    await page.bringToFront()
  }
  await page.goto(studio + '?lesson=missing&item=none')
  await settled(page)
  assert.match(await page.textContent('#toast'), /isn’t saved here/)
  await page.getByRole('button', { name: 'Open backup' }).click()
  assert.ok(await page.isVisible('#browseMusic'))
  await page.keyboard.press('Escape')
  if (process.env.FLAT) {
    // The same conversation supplied a song and a lesson when links were blocked.
    const openScore = async (score) => {
      await page.evaluate(() => { location.hash = 'paste' })
      await page.fill(
        '#reply',
        '[Open music](' +
          studio +
          '#paste)\n```json\n' +
          JSON.stringify(score) +
          '\n```\nPress Play.',
      )
      await click('readMusic')
      await page.locator('#musicDialog').waitFor({ state: 'hidden' })
      await settled(page)
    }
    await openScore(sections)
    assert.equal(await page.innerText('#title'), 'Warmup · Challenge')
    assert.equal(await page.evaluate(() => player.duration()), 32000)
    await click('range')
    await page.getByRole('button', { name: 'Challenge', exact: true }).click()
    assert.equal(await page.evaluate(() => player.time()), 16000)
    assert.equal(await page.textContent('#range'), 'Challenge')
    assert.ok(await page.isChecked('#loop'))
    await click('rangeDone')
    assert.ok(await page.isHidden('#rangePanel'))
    await page.keyboard.press('Enter')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Challenge')
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(() => document.activeElement.id), 'range')
    await click('whole')
    assert.equal(await page.textContent('#range'), 'Set range')
    assert.equal(await page.getAttribute('#whole', 'aria-pressed'), 'true')
    assert.equal(await page.locator('#phrase [aria-pressed=true]').count(), 0)
    // Tempo changes within a piece keep their proportions while practicing.
    const varied = structuredClone(sections)
    varied.sections[1].name = 'Faster'
    varied.sections[1].music.bpm = 90
    await openScore(varied)
    await page.fill('#bpm', '48')
    await page.press('#bpm', 'Enter')
    await page.evaluate(() => player.seek(17000))
    assert.equal(await page.inputValue('#bpm'), '72')
    assert.equal(await page.evaluate(() => player.state.pace), 80)
    await openScore(lesson)
    const original = (await music()).find((set) => set.name === 'First Shapes')
    assert.deepEqual(
      original.items.map((x) => x.title),
      lesson.items.map((x) => x.title),
    )
    await page.goto(studio + simpler)
    await page.locator('#editChoice[open]').waitFor()
    assert.match(
      await page.innerText('#changeName'),
      /Morning Arpeggio.*First Shapes/,
    )
    await click('replaceMusic')
    await settled(page)
    const library = await music()
    const updated = library.find((set) => set.id === original.id)
    assert.deepEqual(updated.items.slice(0, 2), original.items.slice(0, 2))
    assert.equal(updated.items[2].id, original.items[2].id)
    assert.deepEqual(updated.items[2].music, readReply(simpler).music)
    assert.equal(
      library
        .flatMap((s) => s.items)
        .filter((i) => i.title === 'Morning Arpeggio').length,
      1,
    )
    await page.addInitScript(() =>
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage blocked', 'SecurityError')
        },
      }),
    )
    await page.goto('about:blank')
    await page.goto(studio + answer)
    await settled(page)
    assert.match(await page.innerText('#savedWhere'), /Temporary/)
    await click('play')
    await page.waitForFunction(() => player.time() > 50)
    await click('play')
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS studio handoff, collection, loop, correction, Undo, cold resume, missing bookmark and local-only traffic',
  )
} catch (e) {
  if (page && !page.isClosed()) {
    console.log(
      await page
        .locator('body')
        .innerText({ timeout: 1500 })
        .then((x) => x.slice(-500)),
    )
    await shot('failure')
  }
  throw e
} finally {
  await browser?.close()
  await site.close()
  rmSync(profile, { recursive: true, force: true })
}
