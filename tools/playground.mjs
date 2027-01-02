// The Playground in a browser: its controls, somebody's own cues, a tab that is
// left, fingers on the stage and small screens.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { choose, settled } from './on-page.mjs'

const server = await preview({
  configFile: false,
  logLevel: 'error',
  build: { outDir: 'dist' },
  preview: { port: 0, host: '127.0.0.1' },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: process.env.SOFTWARE_GL ? ['--mute-audio', '--enable-unsafe-swiftshader', '--disable-features=WebGPU'] : ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const errors = []
async function open(song, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1000, height: 760 },
    ...options,
  })
  const page = await context.newPage()
  // A machine without a graphics card of its own takes long to draw a new guitar.
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url + '/playground.html?play=' + song)
  await page.waitForFunction(
    () => window.player && document.querySelector('#waiting').hidden,
  )
  return page
}
try {
  let page = await open('whiskey')
  const time = () => page.evaluate(() => player.time())

  // Every speed of slow motion is played at. It is put away with the code.
  await page.click('#tools')
  const speeds = await page.$$eval('#speed input', (all) =>
    all.map((o) => o.value),
  )
  for (const speed of speeds) {
    await page.check(`#speed [value="${speed}"]`)
    await page.evaluate(() => player.play(0))
    await page.waitForFunction(() => player.time() > 20)
    // Timestamp the actual playhead updates. Timing two protocol replies
    // includes the duration of unrelated WebGL paints on the way back.
    const pace = await page.evaluate(async () => {
      const slider = document.querySelector('#time')
      const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
      const samples = []
      Object.defineProperty(slider, 'value', {
        ...value,
        set(ms) {
          value.set.call(this, ms)
          samples.push({ time: Number(ms), at: performance.now() })
        },
      })
      try {
        const deadline = performance.now() + 8000
        while (performance.now() < deadline) {
          await new Promise(requestAnimationFrame)
          if (samples.length < 3) continue
          const first = samples[0], last = samples.at(-1)
          if (last.at - first.at >= 500)
            return (last.time - first.time) / (last.at - first.at)
        }
        throw Error('Playback did not advance through three frames')
      } finally {
        delete slider.value
      }
    })
    assert(
      Math.abs(pace / speed - 1) < 0.35,
      `${speed} runs at ${pace.toFixed(2)}`,
    )
  }
  await page.evaluate(() => player.pause())
  await page.click('#tools')
  assert.equal(await page.inputValue('#speed :checked'), '1')

  // Cues that nobody has changed play the same song.
  const before = await page.evaluate(() => player.duration())
  await page.click('#tools')
  const played = () =>
    page.waitForFunction(() =>
      document.querySelector('#note').textContent.startsWith('Playing'),
    )
  await page.click('#apply')
  await played()
  assert.equal(await page.evaluate(() => player.duration()), before)

  // Cues that cannot be played leave the page as it was.
  const face = () =>
    page.evaluate(() => [
      player.duration(),
      document.querySelector('#time').max,
      document.querySelector('#clock').textContent.split('/')[1],
    ])
  await page.evaluate(() => player.pause())
  const was = await face()
  const text = await page.inputValue('#cues')
  await page.fill(
    '#cues',
    JSON.stringify([
      {
        at: 0,
        set: { frets: [3, 2, 0, 0, 0, 3] },
        actions: [{ type: 'pluck', string: 9 }],
      },
      { at: 1957 },
    ]),
  )
  await page.click('#apply')
  await page.waitForFunction(() =>
    /string/.test(document.querySelector('#note').textContent),
  )
  await page.evaluate(() => player.seek(400))
  await page.waitForTimeout(100)
  assert.deepEqual(await face(), was)

  const switches = []
  const change = async () => {
    const start = Date.now()
    await page.click('#kinds button[aria-pressed=false]')
    await settled(page)
    switches.push(((Date.now() - start) / 1000).toFixed(1))
  }

  // Somebody's own cues stay theirs on the other guitar.
  const own = JSON.stringify([
    {
      at: 0,
      set: { frets: [3, 2, 0, 0, 0, 3] },
      actions: [{ type: 'pluck', string: 6 }],
    },
    { at: 1957 },
  ])
  await page.fill('#cues', own)
  await page.click('#apply')
  await played()
  await change()
  assert.equal(await page.inputValue('#cues'), own)
  assert.equal(await page.evaluate(() => player.duration()), 1957)
  // So does what they have not played yet, even half written.
  await page.fill('#cues', '[{')
  await change()
  assert.equal(await page.inputValue('#cues'), '[{')
  assert.equal(await page.evaluate(() => player.duration()), 1957)
  await page.fill('#cues', text)

  // Moving to chat leaves an actively playing track audible even without frames.
  await page.evaluate(() => player.play(0))
  await page.waitForFunction(() => player.time() > 50)
  await page.evaluate(async () => {
    Object.defineProperty(document, 'hidden', {
      get: () => true,
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const leftAt = await time()
  await page.waitForTimeout(500)
  assert.notEqual(await time(), leftAt, 'audio stops when switching to chat')
  await page.context().close()

  // Finer parts of a guitar that never come keep nobody from playing it.
  page = await open('rising-sun')
  await page.route(/-studio\.glb/, () => {})
  await page.evaluate(() => player.play(0))
  await page.waitForFunction(() => player.time() > 50)
  await page.click('#kinds button[aria-pressed=false]')
  await page.waitForFunction(
    () => !document.querySelector('#play').disabled,
    null,
    {
      timeout: 60_000,
    },
  )
  const says = (word) =>
    page.waitForFunction(
      (word) =>
        document.querySelector('#play').textContent.trim() === word &&
        document.querySelector('#waiting').hidden,
      word,
    )
  await says('Pause')
  await page.click('#play')
  await says('Play')
  await page.context().close()

  // One finger turns the guitar and two bring it closer.
  page = await open('romance', { hasTouch: true })
  const cdp = await page.context().newCDPSession(page)
  const box = await page.locator('#stage').boundingBox()
  const at = (...points) =>
    points.map(([x, y], id) => ({ id, x: box.x + x, y: box.y + y }))
  const touch = (type, ...points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at(...points) })
  const view = () =>
    page.evaluate(() => ({
      turn: [...player.state.turn],
      zoom: player.state.zoom,
    }))
  // Keep the whole gesture inside the neck at both the stacked and
  // side-by-side guide sizes. The displacement stays exactly 20 px.
  const left = box.width / 2 - 50, mid = box.height / 2
  await touch('touchStart', [left - 20, mid])
  await touch('touchMove', [left, mid])
  await page.waitForFunction(() => Math.abs(player.state.turn[1] + 0.12) < 0.01)
  let seen = await view()
  assert(Math.abs(seen.turn[1] + 0.12) < 0.01, 'one finger turns ' + seen.turn)
  await touch('touchStart', [left, mid], [left + 100, mid])
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [left - 5 * i, mid], [left + 100 + 5 * i, mid])
    const { turn } = await view()
    assert(
      Math.hypot(turn[0] - seen.turn[0], turn[1] - seen.turn[1]) < 0.01,
      'two fingers turn it',
    )
  }
  const { zoom } = await view()
  assert(zoom > 1.8 && zoom < 2.05, 'two fingers zoom ' + zoom)
  await touch('touchEnd')
  await page.context().close()

  // However far a view is turned, it is one that the guitar can show.
  page = await open('scale')
  const middle = await page.locator('#stage').boundingBox()
  const y = middle.y + middle.height / 2
  for (const name of ['front', 'own', 'fret', 'pick'])
    for (const way of [-1, 1]) {
      await page.click(`[data-view=${name}]`)
      const x = middle.x + middle.width / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + way * 900, y, { steps: 6 })
      await page.mouse.up()
      await page.waitForTimeout(150)
      const said = await page.evaluate(() => {
        const waiting = document.querySelector('#waiting')
        return waiting.hidden ? '' : waiting.textContent
      })
      assert.equal(said, '', name + ' turned as far as it goes')
    }
  await page.context().close()

  // A short, wide stage fits the whole shift. On a taller stage the
  // camera must cut, then hold again when the player zooms out.
  page = await open('twang&view=fret')
  const looks = async () => {
    const seen = []
    for (const ms of [500, 3000, 6100, 7600]) {
      await page.evaluate((t) => player.seek(t), ms)
      seen.push(await page.evaluate(() => player.camera().target[2]))
    }
    return Math.max(...seen) - Math.min(...seen)
  }
  assert.equal(await looks(), 0, 'wide shot stays fixed when both grips fit')
  await page.setViewportSize({ width: 1380, height: 900 })
  const close = await page.locator('#stage').boundingBox()
  assert((await looks()) > 20, 'the hand crosses a cut in close-up')
  await page.mouse.move(close.x + close.width / 2, close.y + close.height / 2)
  await page.mouse.wheel(0, 400)
  await page.waitForFunction(() => player.state.zoom < 0.6)
  assert.equal(await looks(), 0, 'zoomed out the camera stands still')
  await page.context().close()

  // The numbers under the TAB are the fingers. One that is clicked can be changed.
  page = await open('scale')
  assert.equal(await page.locator('#tab [data-mark]').count(), 0)
  await page.check('#numbered')
  const cues = async () => JSON.parse(await page.inputValue('#cues'))
  const begun = await cues()
  const sevens = (list) => list.filter((c) => c.set?.frets[2] === 7)
  const late = sevens(begun)[1].at
  // The number under the line that shows where the music is.
  const pick = async (at) => {
    await page.evaluate((at) => player.seek(at), at)
    const mark = await page.evaluate(() => {
      const [x, top] = document
        .querySelector('#tab .cursor')
        .getAttribute('transform')
        .match(/[\d.]+/g)
        .map(Number)
      const at = (el, name) => +el.querySelector('text').getAttribute(name)
      return [...document.querySelectorAll('#tab [data-mark]')].find(
        (el) =>
          Math.abs(at(el, 'x') - x) < 1 &&
          at(el, 'y') > top &&
          at(el, 'y') < top + 90,
      ).dataset.mark
    })
    await page.click(`#tab [data-mark="${mark}"]`)
    await page.waitForSelector('#finger:not([hidden])')
  }
  const finger = () =>
    page.$eval('#digits [aria-pressed=true]', (b) => +b.dataset.finger)
  const becomes = async (n) => {
    await page.waitForFunction(
      (n) =>
        document.querySelector('#digits [aria-pressed=true]').dataset.finger ===
        String(n),
      n,
    )
    await settled(page)
  }
  await pick(late)
  assert.equal(await page.textContent('#which'), 'String 4, fret 7')
  assert.equal(await finger(), 4)
  await page.click('#digits [data-finger="3"]')
  await becomes(3)
  assert.equal(await time(), late, 'the song moves on')
  assert.deepEqual(
    sevens(await cues()).map((c) => c.set.fingers),
    [{ 4: 3 }, { 4: 3 }],
  )
  const row = () =>
    page.evaluate(() => player.strings().find((s) => s.string === 4))
  const { finger: down, contact } = await row()
  assert.deepEqual([down, contact], ['ring', 'pressed'])
  await page.uncheck('#everywhere')
  await page.click('#digits [data-finger="2"]')
  await becomes(2)
  assert.deepEqual(
    sevens(await cues()).map((c) => c.set.fingers),
    [{ 4: 3 }, { 4: 2 }],
  )

  // Another tempo and another guitar keep them.
  await page.$eval('#bpm', (b) => {
    b.value = 120
    b.dispatchEvent(new Event('change'))
  })
  await page.waitForFunction(() => player.duration() < 8000)
  await settled(page)
  await change()
  const kept = await cues()
  assert.deepEqual(
    sevens(kept).map((c) => c.set.fingers),
    [{ 4: 3 }, { 4: 2 }],
  )
  await pick(sevens(kept)[0].at)
  assert.equal(await page.textContent('#which'), 'String 4, fret 7')
  assert.equal(await finger(), 3)

  await page.click('#original')
  await page.waitForSelector('#original', { state: 'hidden' })
  await settled(page)
  assert.deepEqual(
    (await cues()).map((c) => c.set?.fingers),
    begun.map((c) => c.set?.fingers),
  )

  // A note of the TAB is where to go. Scroll it into view first if the
  // finger editor and the stacked practice guide have pushed it down.
  await page.locator('#tab g:not([data-mark])').nth(3).click()
  assert.equal(await time(), (await cues()).filter((c) => c.actions)[3].at)
  await pick(sevens(kept)[0].at)

  // What somebody is still writing is not taken from them.
  await page.evaluate(() => (document.querySelector('#cues').value = '[{'))
  await page.click('#digits [data-finger="2"]')
  await becomes(2)
  await page.click('#original')
  await page.waitForSelector('#original', { state: 'hidden' })
  await settled(page)
  assert.equal(await finger(), 4)
  assert.equal(await page.inputValue('#cues'), '[{')

  // It all works from the keyboard. Nothing moves away under a click on Play.
  await page.keyboard.press('Escape')
  assert.equal(await page.isVisible('#finger'), false)
  await page.evaluate(() => player.seek(0))
  await page.focus('#fingers')
  await page.keyboard.press('Enter')
  assert.equal(await page.textContent('#which'), 'String 6, fret 5')
  await page.keyboard.press('ArrowRight')
  assert.equal(await page.textContent('#which'), 'String 6, fret 7')
  await page.keyboard.press('3')
  await becomes(3)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await finger(), 2)
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'fingers')
  await page.keyboard.press('Enter')
  // A sticky bar's computed position can include a fractional scroll
  // offset. Check all four painted edges in device pixels.
  const playBox = () => page.$eval('#play', (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return [left, top, right, bottom].map((v) => Math.round(v * devicePixelRatio))
  })
  const place = await playBox()
  await page.click('#play')
  await page.waitForFunction(() => player.time() > 50)
  assert.equal(await page.isVisible('#finger'), false)
  assert.deepEqual(await playBox(), place)

  // A finger that cannot do it says so before anybody tries.
  await page.evaluate(() => player.pause())
  await choose(page, 'changes')
  await page.fill('#chords', 'F C')
  await page.press('#chords', 'Enter')
  await page.waitForFunction(
    () => document.querySelector('#title').textContent === 'F C',
  )
  await settled(page)
  await page.click('#parts [data-part=tab]')
  await pick(0)
  await page.waitForSelector('#digits [data-finger="2"]:disabled')
  assert.match(await page.textContent('#advice'), /dimmed/)
  await page.context().close()

  // Nothing is cut off on the smallest phone, the slider says where it stands, and
  // the TAB is written once for as long as nothing changes it.
  page = await open('romance', {
    viewport: { width: 320, height: 640 },
    deviceScaleFactor: 1.25,
  })
  await page.check('#numbered')
  await page.click('#fingers')
  await page.click('#tools')
  const cut = await page.$$eval(
    'button, select, input, #finger *, #fine *',
    (all) =>
      all
        .filter((b) => {
          if (!b.offsetWidth) return false
          // The example categories and pattern steps have horizontal
          // scrolling. Every item must fit after scrolling its own row.
          const row = b.closest('#pieceRows, #guideSteps')
          const bounds = row?.getBoundingClientRect()
          const scroll = row?.scrollLeft
          if (row && ['auto', 'scroll'].includes(getComputedStyle(row).overflowX))
            row.scrollLeft += b.getBoundingClientRect().left - bounds.left
          const { left, right } = b.getBoundingClientRect()
          if (row) row.scrollLeft = scroll
          return right > innerWidth || left < 0 ||
            (row && (left < bounds.left - 0.5 || right > bounds.right + 0.5))
        })
        .map((b) => b.textContent || b.id),
  )
  assert.deepEqual(cut, [])
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 320),
    'the page is wider than the phone',
  )
  await page.evaluate(() => player.seek(3000))
  await page.waitForFunction(() =>
    /^0:03 /.test(
      document.querySelector('#time').getAttribute('aria-valuetext') ?? '',
    ),
  )
  const rewritten = await page.evaluate(async () => {
    let n = 0
    new MutationObserver((all) => (n += all.length)).observe(
      document.querySelector('#tab'),
      { childList: true },
    )
    player.play(0)
    await new Promise((done) => setTimeout(done, 1200))
    player.pause()
    return n
  })
  assert.equal(rewritten, 0, 'the TAB is written again while it plays')
  assert.deepEqual(errors, [])
  console.log(
    'PASS',
    speeds.length,
    'speeds, own cues, own fingers, a tab that is left, touch and small screens; guitar switches',
    switches.join(' and '),
    's',
  )
} finally {
  await browser.close()
  await server.close()
}
