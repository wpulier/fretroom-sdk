// The songs page in a browser: its controls, somebody's own cues, a tab that is
// left, fingers on the stage and small screens.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({
  configFile: false,
  logLevel: 'error',
  build: { outDir: 'dist' },
  preview: { port: 0, host: '127.0.0.1' },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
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
  await page.goto(url + '/songs.html?play=' + song)
  await page.waitForFunction(
    () => window.player && document.querySelector('#waiting').hidden,
  )
  return page
}
const settled = (page) =>
  page.waitForFunction(
    () =>
      !document.querySelector('#play').disabled &&
      document.querySelector('#waiting').hidden,
  )
try {
  let page = await open('whiskey')
  const time = () => page.evaluate(() => player.time())

  // Every speed on offer is played at.
  const speeds = await page.$$eval('#speed option', (all) =>
    all.map((o) => o.value),
  )
  for (const speed of speeds) {
    await page.selectOption('#speed', speed)
    await page.evaluate(() => player.play(0))
    await page.waitForFunction(() => player.time() > 20)
    const [from, start] = [await time(), Date.now()]
    await page.waitForTimeout(500)
    const pace = ((await time()) - from) / (Date.now() - start)
    assert(
      Math.abs(pace / speed - 1) < 0.35,
      `${speed} runs at ${pace.toFixed(2)}`,
    )
  }
  await page.evaluate(() => player.pause())
  await page.selectOption('#speed', '1')

  // Cues that nobody has changed play the same song.
  const before = await page.evaluate(() => player.duration())
  await page.evaluate(() =>
    document.querySelector('details').setAttribute('open', ''),
  )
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

  // A song chosen just before the tab is left does not start behind one's back.
  await page.evaluate(() => player.play(0))
  await page.waitForFunction(() => player.time() > 50)
  await page.evaluate(async () => {
    document.querySelector('#pieces button[aria-pressed=false]').click()
    await new Promise((done) => setTimeout(done, 30))
    Object.defineProperty(document, 'hidden', {
      get: () => true,
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(2500)
  assert.equal(await time(), 0, 'plays in a tab that was left')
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
  await touch('touchStart', [300, 200])
  await touch('touchMove', [320, 200])
  let seen = await view()
  assert(Math.abs(seen.turn[1] + 0.12) < 0.01, 'one finger turns ' + seen.turn)
  await touch('touchStart', [320, 200], [420, 200])
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', [320 - 5 * i, 200], [420 + 5 * i, 200])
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

  // Nothing is cut off on the smallest phone, the slider says where it stands, and
  // the TAB keeps its canvas at any scale of the display.
  page = await open('romance', {
    viewport: { width: 320, height: 640 },
    deviceScaleFactor: 1.25,
  })
  const cut = await page.$$eval(
    '.over button, .bar button, .bar select, .bar input',
    (all) =>
      all
        .filter(
          (b) => b.offsetWidth && b.getBoundingClientRect().right > innerWidth,
        )
        .map((b) => b.textContent || b.id),
  )
  assert.deepEqual(cut, [])
  await page.evaluate(() => player.seek(3000))
  await page.waitForFunction(() =>
    /^0:03 /.test(
      document.querySelector('#time').getAttribute('aria-valuetext') ?? '',
    ),
  )
  const rebuilt = await page.evaluate(async () => {
    const tab = document.querySelector('#tab')
    let n = 0
    for (const side of ['width', 'height']) {
      const { get, set } = Object.getOwnPropertyDescriptor(
        HTMLCanvasElement.prototype,
        side,
      )
      Object.defineProperty(tab, side, {
        get,
        set: (v) => (n++, set.call(tab, v)),
      })
    }
    player.play(0)
    await new Promise((done) => setTimeout(done, 1200))
    player.pause()
    return n
  })
  assert(rebuilt <= 2, `the TAB made its canvas anew ${rebuilt} times`)
  assert.deepEqual(errors, [])
  console.log(
    'PASS',
    speeds.length,
    'speeds, own cues, a tab that is left, fingers and small screens; guitar switches',
    switches.join(' and '),
    's',
  )
} finally {
  await browser.close()
  await server.close()
}
