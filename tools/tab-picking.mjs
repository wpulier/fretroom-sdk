// Test ordinary file imports. Neither the title nor a catalog entry is needed.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'

// Collect the positions at the start of each canvas paint and at the
// last timeline update in the same browser frame. A separate rAF observer
// can run ahead of both and silently compare the previous pair instead.
async function framePositions() {
  const slider = document.querySelector('#time')
  const canvas = document.querySelector('#stage canvas')
  const context = canvas.getContext('2d')
  const clear = context.clearRect
  const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  const samples = new Map()
  function frame() {
    const t = document.timeline.currentTime
    if (!samples.has(t)) samples.set(t, { draws: [] })
    return samples.get(t)
  }
  try {
    // Reading geometry between a timeline write and painting can force
    // layout of the whole sheet. Observe the order without a timing cutoff.
    for (const name of ['clientWidth', 'clientHeight']) {
      const { get } = Object.getOwnPropertyDescriptor(Element.prototype, name)
      Object.defineProperty(canvas, name, {
        configurable: true,
        get() {
          const sample = frame()
          if (sample.tab !== undefined && !sample.draws.length) sample.lateRead = name
          return get.call(this)
        },
      })
    }
    Object.defineProperty(slider, 'value', {
      ...value,
      set(ms) {
        value.set.call(this, ms)
        frame().tab = this.valueAsNumber
      },
    })
    context.clearRect = function (...args) {
      frame().draws.push(slider.valueAsNumber)
      return clear.apply(this, args)
    }
    for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame)
  } finally {
    delete canvas.clientWidth
    delete canvas.clientHeight
    delete slider.value
    delete context.clearRect
  }
  return [...samples.values()].slice(1, -1).filter((s) => s.tab !== undefined)
}

// Changing one guitar overlay must not re-evaluate every number on the TAB.
// Compare the same operation with the same stage size and an enlarged sheet.
function overlayCost() {
  const stage = document.querySelector('#stage canvas')
  const overlay = document.querySelector('#stage svg')
  const tab = document.querySelector('#tab')
  const extra = document.createElementNS(tab.namespaceURI, 'g')
  const marker = document.createElementNS(tab.namespaceURI, 'g')
  for (let i = 0; i < 2000; i++) {
    const note = document.createElementNS(tab.namespaceURI, 'text')
    note.textContent = '0'
    extra.append(note)
  }
  const measure = () => {
    const width = stage.clientWidth
    const samples = []
    for (let i = 0; i < 31; i++) {
      const start = performance.now()
      overlay.append(marker)
      marker.remove()
      if (stage.clientWidth !== width) throw Error('Overlay changed stage size')
      samples.push(performance.now() - start)
    }
    return samples.sort((a, b) => a - b)[15]
  }
  const small = measure()
  tab.append(extra)
  try {
    return { small, large: measure() }
  } finally {
    extra.remove()
  }
}

const site = await preview({
  configFile: false,
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + site.httpServer.address().port
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME,
    channel: process.env.CHROME ? undefined : 'chrome',
    args: ['--mute-audio', '--disable-webgl'],
  })
  const errors = []
  // The bass repeats under a pinch. The automatic mix of flatpick and thumb
  // misses the second bass, although one consistent hand can play both.
  const bare = {
    kind: 'tab', instrument: 'acoustic', timebase: 'ms',
    events: [[6], [6, 2]].map((strings, i) => ({
      at: i * 160, duration: 160,
      notes: strings.map(string => ({ string, fret: 0 })),
    })),
  }
  for (const worker of [true, false]) {
    const page = await browser.newPage()
    page.on('pageerror', e => errors.push(e.message))
    if (!worker) await page.addInitScript(() => { delete window.Worker })
    await page.goto(origin + '/playground.html?flat=1')
    await settled(page)
    // A preview is only a placeholder. A deliberately named draft owns
    // its title when the same file is used to fill it.
    if (!worker) {
      await page.click('#newPiece')
      await page.fill('#pieceRows .rename', 'Bass practice')
      await page.keyboard.press('Enter')
      await settled(page)
    }
    await page.locator('#setFile').setInputFiles({
      name: 'exercise.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(bare)),
    })
    await page.waitForFunction(() => player.state.key === 'music' || document.querySelector('#importError').textContent.trim())
    assert.equal((await page.textContent('#importError')).trim(), '')
    await settled(page)
    assert.equal(await page.innerText('#title'), worker ? 'exercise' : 'Bass practice')
    assert.equal(await page.evaluate(() => player.state.style), 'fingerstyle')
    for (const mode of ['pick', 'hybrid', 'fingerstyle']) {
      await page.click('#ways [data-way=' + mode + ']')
      await settled(page)
      const state = await page.evaluate(() => ({
        style: player.state.style, score: player.state.fields.music,
      }))
      assert.equal(state.style, mode)
      for (const event of state.score.events) delete event.id
      assert.deepEqual(state.score, bare)
    }
    await page.close()
  }
  console.log('PASS unmarked TAB with a repeated bass and a pinch')
  const tab = {
    kind: 'tab', instrument: 'electric', style: 'fingerstyle', bpm: 88,
    events: Array.from({ length: 10 }, () => [
      { notes: [{ string: 2, fret: 1, player: 'middle' }] },
      { notes: [{ string: 5, fret: 0 }, { string: 2, fret: 3, technique: 'hammer' }] },
      { notes: [{ string: 5, fret: 0 }, { string: 2, fret: 1, technique: 'pull' }] },
      { notes: [{ string: 4, fret: 0 }, { string: 2, fret: 1 }] },
    ]).flat(),
  }
  const text = {
    kind: 'textTab',
    text: ['e|0---2---0---2-|', 'B|--3---3---3---|', 'G|--------------|',
      'D|0-------0-----|', 'A|--------------|', 'E|--------------|'].join('\n'),
    bpm: 82,
  }
  const song = { kind: 'song', sections: [
    { name: 'First', music: tab }, { name: 'Next', music: text },
  ] }
  for (const music of [tab, text, song]) {
    const page = await browser.newPage({ viewport: { width: 1160, height: 820 } })
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(origin + '/playground.html?flat=1')
    await settled(page)
    await page.locator('#setFile').setInputFiles({
      name: 'practice.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ music })),
    })
    await page.waitForFunction(() => player.state.key === 'music' || document.querySelector('#importError').textContent.trim())
    assert.equal((await page.textContent('#importError')).trim(), '')
    await settled(page)
    if (music === tab) {
      const { small, large } = await page.evaluate(overlayCost)
      assert.ok(
        large <= 1 + 2 * small,
        `Overlay update grew from ${small} to ${large} ms`,
      )
    }
    const selected = () => page.getAttribute('#ways [aria-pressed=true]', 'data-way')
    assert.equal(await selected(), 'fingerstyle')
    const inspect = () => page.evaluate(() => ({
      music: player.state.fields.music, duration: player.duration(),
      guitar: player.instrument(), time: player.time(), speed: player.state.pace,
      range: player.camera().range,
      saved: JSON.parse(localStorage.getItem('fretroom.lessons'))[0].items[0].music,
    }))
    await page.evaluate(() => player.seek(850))
    const original = await inspect()
    // Two choices may arrive before the first arrangement is ready. The
    // second can even be the style still shown on the active button.
    const chooseQuickly = (...styles) => page.evaluate((choices) => {
      for (const style of choices)
        document.querySelector('#ways [data-way=' + style + ']').click()
    }, styles)
    await chooseQuickly('pick', 'hybrid')
    await settled(page)
    assert.equal(await selected(), 'hybrid', 'dropped the second choice')
    assert.deepEqual(await inspect(), original)
    // Compare actual contact positions at a simultaneous bass and treble
    // attack to a deliberate switch, independent of the button's label.
    const contact = () => page.evaluate(() => {
      const before = player.time()
      player.seek(3 * player.duration() / 40)
      const places = player.strings().filter(s => [2, 5].includes(s.string))
        .map(s => s.pickRatio)
      player.seek(before)
      return places
    })
    const quick = music === tab && await contact()
    await chooseQuickly('fingerstyle', 'pick', 'hybrid')
    await settled(page)
    assert.equal(await selected(), 'hybrid', 'failed to return to the current style')
    assert.deepEqual(await inspect(), original)
    for (const [style, width] of [['pick', 1160], ['hybrid', 390], ['fingerstyle', 760]]) {
      await page.setViewportSize({width, height:840})
      const button = page.locator('#ways [data-way=' + style + ']')
      assert.ok(await button.isVisible())
      await button.click()
      await settled(page)
      assert.equal(await selected(), style)
      assert.deepEqual(await inspect(), original)
      if (music === tab) {
        const places = await contact()
        if (style === 'hybrid') assert.deepEqual(places, quick)
        else assert.notDeepEqual(places, quick)
      }
    }
    await page.setViewportSize({width:1160, height:820})
    // Exercise the audio-thread loop and the streaming scheduler.
    if (music === tab) await page.uncheck('#loop')
    if (music === text) await page.check('#loop')
    await page.click('#play')
    await page.waitForFunction(() => player.time() > 900)
    if (music !== song) {
      const samples = await page.evaluate(framePositions)
      assert.ok(new Set(samples.map((s) => s.tab)).size > 3, 'Timeline did not move')
      for (const { draws, tab, lateRead } of samples) {
        assert.equal(lateRead, undefined, 'Measure the canvas before updating the timeline')
        assert.deepEqual(draws, [tab], 'Draw the current TAB position once per frame')
      }
    }
    if (music === tab) {
      // Re-read dimensions during playback even when the camera is stationary.
      const stage = page.locator('#stage canvas')
      const scale = await stage.evaluate(c => c.width / c.clientWidth)
      for (const width of [390, 1160]) {
        const previous = await stage.evaluate(c => c.width)
        await page.setViewportSize({ width, height: 820 })
        await page.waitForFunction(({ previous, scale }) => {
          const c = document.querySelector('#stage canvas')
          return c.width !== previous && c.clientWidth > 0 && c.clientHeight > 0 &&
            Math.abs(c.width - c.clientWidth * scale) <= 1 &&
            Math.abs(c.height - c.clientHeight * scale) <= 1
        }, { previous, scale })
      }
    }
    const watch = await page.evaluateHandle(() => {
      const button = document.querySelector('#play span')
      const changes = []
      const observer = new MutationObserver(() => changes.push(button.textContent))
      observer.observe(button, { childList: true })
      return () => {
        observer.disconnect()
        return changes
      }
    })
    await chooseQuickly('pick', 'hybrid')
    await settled(page)
    assert.equal(await selected(), 'hybrid')
    assert.equal(await page.innerText('#play'), 'Pause')
    const after = await page.evaluate(() => player.time())
    await page.waitForFunction((t) => player.time() !== t, after)
    assert.deepEqual(await watch.evaluate(stop => stop()), [], 'Play button flickered')
    await watch.dispose()
    await page.click('#play')
    assert.equal(await page.innerText('#play'), 'Play')
    const paused = await inspect()
    await page.evaluate(async () => {
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    })
    assert.equal(await page.evaluate(() => player.time()), paused.time)
    assert.deepEqual(paused.saved, original.saved)
    console.log(music.kind, 'unchanged score and transport through all three picking styles')
    if (music === tab) {
      // A change to how the music is played is not a new saved revision.
      const simpler = structuredClone(original.saved)
      simpler.events[3].notes.pop()
      await page.evaluate(() => { location.hash = 'paste' })
      await page.fill('#reply', JSON.stringify({ music: simpler }))
      await page.selectOption('#destination', 'replace')
      await page.click('#readMusic')
      await page.locator('#musicDialog').waitFor({ state: 'hidden' })
      await settled(page)
      assert.deepEqual((await inspect()).saved, simpler)
      assert.ok(await page.isVisible('#undoMusic'))
      await chooseQuickly('fingerstyle', 'pick')
      await settled(page)
      assert.equal(await selected(), 'pick')
      assert.ok(await page.isVisible('#undoMusic'), 'changing technique hid Undo')
      await page.click('#undoMusic')
      await page.waitForFunction(() => player.state.fields.music.events[3].notes.length === 2)
      await settled(page)
      assert.deepEqual((await inspect()).saved, original.saved)
      assert.ok(await page.isHidden('#undoMusic'), 'Undo survived a revision change')
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await site.close()
}
