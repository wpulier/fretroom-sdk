// Every piece of the Playground can be taken apart, down to nothing, and put together
// again, and the camera stays where it is. And whatever somebody does while
// a piece is on its way, or in what order, the page says what is on the stage.
// SITE=address checks a site that is running. ONLY=text picks checks by name.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import * as on from './on-page.mjs'

const server =
  !process.env.SITE &&
  (await preview({
    configFile: false,
    logLevel: 'error',
    build: { outDir: 'dist' },
    preview: { port: 0, host: '127.0.0.1' },
  }))
const url =
  process.env.SITE ??
  'http://127.0.0.1:' + server.httpServer.address().port + '/'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: process.env.SOFTWARE_GL ? ['--mute-audio', '--enable-unsafe-swiftshader', '--disable-features=WebGPU'] : ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const names = ['strings', 'frets', 'labels', 'guitar', 'hands', 'player']
async function open(query, { init, ...options } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1380, height: 900 },
    // The camera is there at once, unless a check is about its way.
    reducedMotion: 'reduce',
    ...options,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(process.env.SOFTWARE_GL ? 180_000 : 20_000)
  if (init) await page.addInitScript(init)
  page.on('pageerror', (e) => page.errors.push(e.message))
  page.errors = []
  const go = async (query) => {
    await page.goto(
      new URL(query.includes('.html') ? query : 'playground.html?' + query, url)
        .href,
    )
    await page.waitForFunction(() => window.player)
    await settled()
  }
  const settled = () => on.settled(page)
  const layers = () => page.evaluate(() => player.layers())
  const view = () => page.evaluate(() => player.state.view)
  const layer = async (name) => {
    if (await page.isHidden('#layers')) await page.click('#showLayers')
    await page.click(`[data-layer=${name}]`)
    await settled()
  }
  const choose = (piece) => on.choose(page, piece)
  const cues = async () => JSON.parse(await page.inputValue('#cues'))
  const write = async (text) => {
    await page.fill('#cues', JSON.stringify(text))
    await page.click('#apply')
    await page.waitForFunction(() =>
      /^Playing|^$/.test(document.querySelector('#note').textContent),
    )
    await settled()
  }
  // The notes on the guitar come with its next picture.
  const labels = async () => {
    const all = page.locator('#stage svg [data-midi]')
    await page.waitForTimeout(250)
    return all.count()
  }
  // How much of the picture is not background.
  const drawn = async () => {
    await page.evaluate(() => player.shown())
    return page.evaluate(() => {
      // Take the guitar pixels alone. A locator screenshot includes
      // the taller camera thumbnails placed over the canvas.
      const image = document.querySelector('#stage canvas')
      const width = image.clientWidth, height = image.clientHeight
      const paper = new OffscreenCanvas(width, height).getContext('2d')
      paper.drawImage(image, 0, 0, width, height)
      const { data } = paper.getImageData(0, 0, width, height)
      let edges = 0
      // The background changes slowly. Whatever has an edge is something else.
      for (let y = 60; y < height - 60; y++)
        for (let x = 12; x < width; x++) {
          const i = 4 * (y * width + x)
          if (
            Math.abs(data[i] - data[i - 4]) +
              Math.abs(data[i + 1] - data[i - 3]) +
              Math.abs(data[i + 2] - data[i - 2]) >
            14
          )
            edges++
        }
      return edges
    })
  }
  await go(query)
  return Object.assign(page, {
    go,
    settled,
    on: layers,
    view,
    layer,
    choose,
    cues,
    write,
    labels,
    drawn,
  })
}
const only = (...some) =>
  Object.fromEntries(names.map((name) => [name, some.includes(name)]))

const checks = {
  async 'the light and the room stay when somebody leaves'() {
    const p = await open('program=chord')
    // Sample the same length of exposed neck in every layout. The first
    // fifth of a narrower canvas can include the player's hand and sleeve.
    const look = async () => {
      await p.evaluate(() => player.shown())
      return p.evaluate(() => {
        const c = document.querySelector('#stage canvas')
        const points = [1, 6].flatMap(s => [8, 16].map(f => player.fretPoint(s, f)))
        const xs = points.map(([x]) => x * c.width / c.clientWidth)
        const ys = points.map(([, y]) => y * c.height / c.clientHeight)
        const x = Math.floor(Math.min(...xs)), y = Math.floor(Math.min(...ys))
        const paper = new OffscreenCanvas(Math.max(...xs) - x, Math.max(...ys) - y)
        const ctx = paper.getContext('2d')
        ctx.drawImage(c, -x, -y)
        const { data } = ctx.getImageData(0, 0, paper.width, paper.height)
        const { background } = getComputedStyle(
          document.querySelector('#stage').parentElement,
        )
        return { data: [...data], background, x, y }
      })
    }
    const before = await look()
    await p.layer('player')
    const without = await look()
    await p.layer('hands')
    const alone = await look()
    for (const now of [without, alone]) {
      assert.equal(now.background, before.background)
      assert.deepEqual([now.x, now.y, now.data.length], [before.x, before.y, before.data.length])
      let sum = 0,
        wood = 0
      now.data.forEach((v, i) => {
        const alpha = i - (i % 4) + 3
        if (now.data[alpha] < 255 || before.data[alpha] < 255) return
        sum += Math.abs(v - before.data[i])
        wood++
      })
      assert.ok(wood > 4000, 'there is no neck to look at')
      assert.ok(sum / wood < 4, 'the light changed by ' + sum / wood)
    }
    return p
  },
  async 'who comes back is there at once, and comes in softly'() {
    // Counts the programs the graphics card is asked for.
    const init = () => {
      window.made = 0
      const count = (type, name) => {
        const plain = type?.prototype[name]
        if (plain)
          type.prototype[name] = function (...args) {
            window.made++
            return plain.apply(this, args)
          }
      }
      count(globalThis.GPUDevice, 'createShaderModule')
      count(WebGL2RenderingContext, 'linkProgram')
    }
    const p = await open('play=romance', { init })
    assert.ok((await p.evaluate(() => made)) > 10, 'no program was counted')
    // Everybody has been here once.
    for (const name of ['player', 'player', 'hands', 'player'])
      await p.layer(name)
    await p.evaluate(() => player.shown())
    // The other guitar is made in the meantime.
    for (let known = -1; ;) {
      const now = await p.evaluate(() => made)
      if (now === known) break
      known = now
      await p.waitForTimeout(2000)
    }
    const change = (name) =>
      p.evaluate(async (name) => {
        const c = document.querySelector('#stage canvas')
        const ctx = new OffscreenCanvas(64, 40).getContext('2d', {
          willReadFrequently: true,
        })
        const look = () => {
          ctx.fillStyle = '#c8c4be'
          ctx.fillRect(0, 0, 64, 40)
          ctx.drawImage(c, 0, 0, 64, 40)
          return ctx.getImageData(0, 0, 64, 40).data
        }
        const far = (a, b) =>
          a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0)
        const first = look(),
          known = made,
          since = performance.now(),
          seen = []
        document.querySelector(`[data-layer=${name}]`).click()
        // Capture the transition through the final frame, including on a
        // software renderer that can take longer than 900 ms to start it.
        let finished = false
        player.shown().then(() => { finished = true })
        while (!finished || performance.now() - since < 900) {
          if (performance.now() - since > 15000) throw Error('Layer did not settle')
          await new Promise(requestAnimationFrame)
          seen.push(look())
        }
        const last = seen.at(-1),
          all = far(first, last)
        return {
          made: made - known,
          between: seen.filter((now) => {
            const share = far(first, now) / all
            return share > 0.08 && share < 0.92
          }).length,
        }
      }, name)
    for (const name of ['player', 'player', 'hands', 'hands', 'player']) {
      const { made, between } = await change(name)
      assert.equal(made, 0, `${name} had ${made} programs made again`)
      assert.ok(
        between > 1,
        `${name} came or went from one picture to the next`,
      )
    }
    return p
  },
  async 'labels lie on the neck, and fingers let them through or cover them'() {
    const p = await open('program=scale&through=1')
    const picture = () =>
      p.evaluate(() => {
        const c = document.querySelector('#stage canvas')
        window.shots ??= []
        const ctx = new OffscreenCanvas(c.width, c.height).getContext('2d')
        ctx.drawImage(c, 0, 0)
        shots.push(ctx.getImageData(0, 0, c.width, c.height))
      })
    // How much of the place of every label two pictures have in common, and how large
    // everything is that they do not.
    const compare = (a, b) =>
      p.evaluate(
        ([a, b]) => {
          const c = document
            .querySelector('#stage canvas')
            .getBoundingClientRect()
          const [one, two] = [shots.at(a), shots.at(b)],
            scale = one.width / c.width
          const other = (x, y) => {
            const i = 4 * (Math.round(y) * one.width + Math.round(x))
            return [0, 1, 2].some(
              (k) => Math.abs(one.data[i + k] - two.data[i + k]) > 24,
            )
          }
          const spots = [
            ...document.querySelectorAll('#stage svg [data-string] circle'),
          ].map((e) => {
            const r = e.getBoundingClientRect(),
              n = 12
            let count = 0
            for (let i = 0; i < n * n; i++) {
              const at = [i % n, Math.floor(i / n)].map(
                (k) => 0.3 + (0.4 * k) / (n - 1),
              )
              const x = r.x + at[0] * r.width - c.x,
                y = r.y + at[1] * r.height - c.y
              if (other(x * scale, y * scale)) count++
            }
            return count / n / n
          })
          let area = 0
          for (let y = 0; y < one.height; y++)
            for (let x = 0; x < one.width; x++) if (other(x, y)) area++
          return { spots, area: area / scale ** 2 }
        },
        [a, b],
      )
    const look = async () => {
      await p.evaluate(() => player.shown())
      await picture()
    }
    // Without labels, with labels that shine through, and with covered ones.
    await p.layer('labels')
    await look()
    await p.layer('labels')
    await look()
    const through = await compare(0, 1)
    assert.equal(through.spots.length, 12)
    assert.ok(
      through.spots.every((share) => share > 0.5),
      'a label cannot be seen: ' + through.spots,
    )
    assert.equal(await p.locator('#stage svg text').count(), 0)
    await p.getByRole('checkbox', { name: 'Keep labels visible' }).uncheck()
    await look()
    const covered = (await compare(0, 2)).spots
    assert.ok(
      covered.filter((share) => share < 0.1).length > 3,
      'no finger covers a label: ' + covered,
    )
    assert.ok(
      covered.some((share) => share > 0.5),
      'nothing is left of the labels: ' + covered,
    )
    await p.click('#through')
    await look()
    assert.ok(
      (await compare(1, 3)).spots.every((share) => share < 0.1),
      'the labels did not come back as they were',
    )
    // The next piece and the address keep it.
    await p.choose('shape')
    assert.ok(await p.isChecked('#through'))
    assert.match(p.url(), /through=1/)
    await p.go(new URL(p.url()).search.slice(1))
    assert.ok(await p.isChecked('#through'))
    await p.click('#through')
    assert.doesNotMatch(p.url(), /through/)
    // Fingers cover labels until somebody asks for more.
    await p.go('program=scale')
    assert.ok(!(await p.isChecked('#through')))
    // Nothing covers anything where there are no hands.
    await p.layer('hands')
    assert.ok(await p.isHidden('#shine'))
    // From far away a label is a dot, however much there would be to say.
    await p.go('play=chords&view=front&labels=all')
    await p.evaluate(() => (window.shots = []))
    if (!(await p.on()).labels) await p.layer('labels')
    await look()
    await p.layer('labels')
    await look()
    await p.layer('labels')
    await p.evaluate(() => player.shown())
    const far = await compare(0, 1)
    assert.ok(far.spots.length > 2)
    const size = far.area / far.spots.length
    assert.ok(size > 60 && size < 500, 'a label takes up ' + size)
    return p
  },
  async 'a diagram from its player down to nothing'() {
    const p = await open('program=chord')
    const bare = ['strings', 'frets', 'labels']
    assert.deepEqual(await p.on(), only(...names))
    assert.equal(await p.view(), 'front')
    const fingers = await p.evaluate(() =>
      player.strings().map((s) => s.contact),
    )
    assert.equal(fingers.filter((c) => c === 'pressed').length, 4)
    // Hands that go take their player along, and a player has hands.
    await p.layer('hands')
    assert.deepEqual(await p.on(), only(...bare, 'guitar'))
    await p.layer('player')
    assert.deepEqual(await p.on(), only(...names))
    await p.layer('hands')
    await p.layer('guitar')
    assert.deepEqual(await p.on(), only(...bare))
    assert.equal(await p.labels(), 4)
    const strings = await p.drawn()
    assert.ok(strings > 2000, 'strings and frets are not drawn')
    // Nothing is left of a picture without layers.
    await p.layer('strings')
    const less = await p.drawn()
    assert.ok(less < strings && less > 200, 'the frets stand alone ' + less)
    await p.layer('labels')
    await p.layer('frets')
    assert.equal(await p.labels(), 0)
    assert.equal(await p.drawn(), 0, 'something is left')
    for (const name of ['strings', 'frets', 'guitar', 'hands'])
      await p.layer(name)
    // Another chord is seen and played in the same way, and so is a link to it.
    await p.selectOption('#chord', 'E')
    await p.settled()
    await p.reload()
    await p.waitForFunction(() => window.player)
    await p.settled()
    assert.deepEqual(await p.on(), only('strings', 'frets', 'guitar', 'hands'))
    assert.equal(await p.view(), 'front')
    return p
  },
  async 'a camera that stays where it is'() {
    const p = await open('program=chord')
    const stands = () => p.evaluate(() => [player.state.view, player.camera()])
    for (const piece of [
      ...['shape', 'romance', 'technique.Bend'],
      ...['program=free', 'program=parts', 'program=bend'],
    ]) {
      await (piece.includes('=') ? p.go(piece) : p.choose(piece))
      const on = await p.on()
      assert.ok(on.hands && on.player, piece + ' has no player')
      const before = await stands()
      // Off and on again, in every order that makes a difference.
      for (const name of ['player', 'hands', 'guitar', 'player', 'guitar']) {
        await p.layer(name)
        assert.deepEqual(await stands(), before, `${name} moves ${piece}`)
      }
      assert.deepEqual(await p.on(), on)
    }
    return p
  },
  async 'a song down to its strings'() {
    const p = await open('play=romance')
    assert.deepEqual(await p.on(), only(...names))
    await p.evaluate(() => player.play(2000))
    await p.waitForFunction(() => player.time() > 2100)
    // The music goes on.
    await p.click('#showLayers')
    for (const name of ['player', 'hands', 'guitar']) {
      const before = await p.evaluate(() => player.time())
      await p.click(`[data-layer=${name}]`)
      await p.waitForFunction((t) => player.time() > t + 150, before)
    }
    assert.deepEqual(await p.on(), only('strings', 'frets', 'labels'))
    assert.equal(await p.view(), 'front')
    await p.waitForFunction(
      () => document.querySelector('#stage svg [data-midi]') !== null,
    )
    // A link opens what is on, and so does the next example.
    const link = p.url().split('?')[1]
    await p.go(link)
    assert.deepEqual(await p.on(), only('strings', 'frets', 'labels'))
    // It has fingers as soon as somebody wants to see them.
    await p.layer('player')
    assert.equal(await p.view(), 'front')
    await p.evaluate(() => player.seek(600))
    assert.ok(
      await p.evaluate(() =>
        player.strings().some((s) => s.contact === 'pressed'),
      ),
      'nobody holds the notes',
    )
    for (const piece of ['shape', 'romance']) {
      await p.choose(piece)
      assert.deepEqual(
        await p.on(),
        only('strings', 'frets', 'labels', 'hands', 'player'),
      )
    }
    return p
  },
  async 'the way of the camera'() {
    const p = await open('play=romance', { reducedMotion: 'no-preference' })
    const watch = (sel) =>
      p.evaluate(async (sel) => {
        const seen = []
        const el = document.querySelector(sel)
        if (el.tagName === 'SELECT') {
          el.value = 'Eb'
          el.dispatchEvent(new Event('change'))
        } else el.click()
        const until = performance.now() + 6000
        do {
          await new Promise(requestAnimationFrame)
          const { target, zoom, roll } = player.camera()
          seen.push([...(target ?? [0, 0, 0]), zoom, roll])
        } while (
          performance.now() < until &&
          (player.moving() || seen.length < 5)
        )
        return seen
      }, sel)
    for (const sel of ['[data-view=neck]', '[data-view=fret]']) {
      const seen = await watch(sel)
      const moved = new Set(seen.map(String)).size
      assert.equal(moved, 1, `${sel} must cut immediately`)
      assert.equal(await p.isVisible('#trackHand'), sel === '[data-view=neck]')
    }
    await p.click('[data-view=neck]')
    await p.focus('#stage')
    await p.keyboard.press('+')
    const { orbit, roll, horizontal, target } = await p.evaluate(() => player.camera())
    assert.deepEqual([orbit, roll, horizontal, target.slice(0, 2)], [null, 0, true, [0, 0]])
    await p.evaluate(() => player.seek(9000))
    const tracked = await p.evaluate(() => player.camera())
    assert.notEqual(tracked.target[2], target[2])
    await p.uncheck('#trackHand')
    const fixed = await p.evaluate(() => player.camera())
    assert.equal(fixed.target, null)
    await p.evaluate(() => player.seek(0))
    assert.deepEqual(await p.evaluate(() => player.camera()), fixed)
    await p.check('#trackHand')
    assert.deepEqual(await p.evaluate(() => player.camera().target), target)
    await p.choose('shape')
    assert.ok(await p.isHidden('#trackHand'))
    const seen = await watch('#chord')
    assert.ok(
      new Set(seen.map(String)).size === 1,
      'from one diagram to the next is a cut',
    )
    return p
  },
  async 'a scale shows where it goes'() {
    const p = await open('play=scale')
    const all = await p.labels()
    assert.ok(all > 12, all + ' places')
    // One of them sounds, and is not there twice.
    await p.evaluate(() => player.seek(700))
    await p.waitForTimeout(200)
    assert.equal(await p.labels(), all)
    await p.check('#labels [value=note]')
    await p.click('#tools')
    assert.equal((await p.cues())[0].set?.markers, undefined)
    await p.click('#code')
    await p.waitForFunction(() =>
      /labels: 'note'/.test(document.querySelector('#readout').textContent),
    )
    await p.go('program=scale')
    assert.ok((await p.labels()) >= 12)
    await p.layer('hands')
    await p.layer('player')
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 500)
    return p
  },
  async 'the player of a cue that sets up the hands anew'() {
    const p = await open('program=motion&clip=Fret')
    for (const ms of [0, 1500, 2500]) {
      await p.evaluate((ms) => player.seek(ms), ms)
      assert.ok((await p.on()).player, 'gone after ' + ms)
    }
    return p
  },
  async 'cues that say what is on'() {
    const p = await open('program=chord')
    await p.click('#tools')
    await p.check('#labels [value=note]')
    const list = [await p.cues()].flat()
    const first = list[0].set ?? list[0]
    first.labels = 'interval'
    await p.write((await p.cues()).length ? list : list[0])
    assert.equal(await p.inputValue('#labels :checked'), 'interval')
    // What they do not say stays as it was switched.
    await p.layer('guitar')
    first.labels = 'none'
    await p.write((await p.cues()).length ? list : list[0])
    assert.deepEqual(await p.on(), only('strings', 'frets', 'hands', 'player'))
    return p
  },
  async 'a choice while a song is on its way'() {
    const p = await open('play=porch-light')
    // One task, so that nothing can be ready in between.
    const quick = async (...clicks) => {
      await p.evaluate(
        (clicks) =>
          clicks.forEach((sel) => document.querySelector(sel).click()),
        clicks,
      )
      await p.settled()
    }
    await p.click('#tools')
    const own = [
      { at: 0, set: { frets: [3, 2, 0, 0, 0, 3] } },
      { at: 1957, actions: [{ type: 'pluck', string: 6 }] },
      { at: 3000 },
    ]
    await p.choose('romance')
    await p.write(own)
    await p.evaluate(() => player.pause())
    await p.choose('greensleeves')
    await quick('[data-row=romance]', '#kinds [aria-pressed=false]')
    assert.equal(await p.evaluate(() => player.duration()), 3000, 'own cues')
    assert.equal(await p.evaluate(() => player.time()), 0)
    // The view goes with the song that is on its way.
    await quick('[data-row=greensleeves]', '[data-view=pick]')
    assert.equal(await p.view(), 'pick')
    assert.match(await p.textContent('#title'), /Greensleeves/)
    // Their cues are not played on another piece.
    await quick('[data-row=romance]', '#apply')
    assert.equal(await p.evaluate(() => player.duration()), 3000)
    await quick('[data-row=greensleeves]', '#apply')
    assert.notEqual(await p.evaluate(() => player.duration()), 3000)
    return p
  },
  async 'a guitar that does not come'() {
    const p = await open('play=romance')
    await p.route(/electric.*\.glb/, (route) => route.abort())
    const kind = () =>
      p.locator('#kinds [aria-pressed=true]').getAttribute('data-kind')
    // One that is there already cannot fail.
    await p.click('#kinds [data-kind=electric]')
    await p.waitForFunction(
      () => !document.querySelector('#play').disabled,
      null,
    )
    const shown = await p.evaluate(() => player.state.kind)
    assert.equal(await kind(), shown)
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 100)
    p.errors.length = 0
    return p
  },
  async 'a sound that comes when nobody waits for it any more'() {
    const p = await open('play=romance')
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 300)
    let late = 0
    await p.route(/audio\//, async (route) => {
      late++
      await new Promise((done) => setTimeout(done, 1500))
      await route.continue().catch(() => {})
    })
    // The next song is there and its notes are not, when somebody goes back.
    await p.evaluate(async () => {
      const play = document.querySelector('#play')
      for (const song of ['greensleeves', 'romance']) {
        document.querySelector(`[data-row=${song}]`).click()
        while (play.disabled) await new Promise(requestAnimationFrame)
      }
    })
    assert.ok(late, 'every note was there already')
    await p.waitForFunction(() => player.time() > 700)
    assert.ok(await p.isHidden('#waiting'), 'it says that it still waits')
    return p
  },
  async 'the cues of a diagram follow it'() {
    const p = await open('program=free')
    await p.click('#tools')
    const tap = async (fret) => {
      const before = await p.inputValue('#cues')
      await on.tapFret(p, 3, fret)
      await p.waitForFunction(
        (before) => document.querySelector('#cues').value !== before,
        before,
      )
    }
    await tap(2)
    await p.click('[data-view="neck"]')
    await p.settled()
    await p.click('#kinds [aria-pressed=false]')
    await p.settled()
    await tap(0)
    await tap(2)
    return p
  },
  async 'the guitar and camera selectors above the practice controls'() {
    const p = await open('playground.html#v1=scale/60/C/major/Major-scale', {
      viewport: { width: 1024, height: 768 },
    })
    await p.check('#labels [value=note]')
    await p.evaluate(() => player.seek(2250))
    const stage = await p.locator('#stage').boundingBox()
    assert.ok(stage.height >= 387, 'the practice controls crowded the guitar')
    const cameras = new Set()
    for (const view of ['neck', 'own', 'fret', 'pick', 'front']) {
      await p.click(`#views [data-view="${view}"]`)
      await p.settled()
      assert.equal(await p.view(), view)
      assert.equal(await p.getAttribute('#views [aria-pressed=true]', 'data-view'), view)
      cameras.add(await p.evaluate(() => JSON.stringify(player.camera())))
      const kind = view === 'fret' ? 'electric' : view === 'pick' ? 'acoustic' : null
      if (kind) {
        await p.click(`#kinds [data-kind="${kind}"]`)
        await p.settled()
        assert.equal(await p.evaluate(() => player.instrument()), kind)
        assert.equal(await p.getAttribute('#kinds [aria-pressed=true]', 'data-kind'), kind)
        assert.equal(await p.view(), view)
        assert.equal(await p.evaluate(() => player.time()), 2250)
      }
      assert.deepEqual(await p.locator('#stage').boundingBox(), stage)
    }
    assert.equal(cameras.size, 5)
    return p
  },
  async 'far away and turned'() {
    const p = await open('play=romance')
    const box = await p.locator('#stage').boundingBox()
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    for (const name of ['neck', 'front', 'own', 'fret', 'pick']) {
      await p.click(`[data-view=${name}]`)
      await p.mouse.move(x, y)
      for (let i = 0; i < 8; i++) await p.mouse.wheel(0, 500)
      await p.mouse.down()
      await p.mouse.move(x + 700, y - 200, { steps: 5 })
      await p.mouse.up()
      await p.waitForTimeout(600)
      assert.ok(await p.isHidden('#waiting'), name)
      await p.click('#reset')
      await p.waitForFunction(() => player.state.zoom === 1)
    }
    // The keyboard does it too.
    await p.focus('#stage')
    await p.keyboard.press('+')
    await p.waitForFunction(() => player.state.zoom > 1.1)
    await p.keyboard.press('-')
    await p.waitForFunction(() => Math.abs(player.state.zoom - 1) < 0.02)
    return p
  },
  async 'what somebody has set stays'() {
    const p = await open('play=pattern')
    const most = () => p.getAttribute('#bpm', 'max')
    assert.equal(await most(), '220')
    const tempo = async (n) => {
      await p.$eval(
        '#bpm',
        (b, n) => {
          b.value = n
          b.dispatchEvent(new Event('input', { bubbles: true }))
          b.dispatchEvent(new Event('change', { bubbles: true }))
        },
        n,
      )
      await p.settled()
    }
    const mine = '6 3 2 1 5 3 2 1'
    await p.fill('#strings', mine)
    await p.press('#strings', 'Enter')
    await p.settled()
    await tempo(61)
    await p.click('#tools')
    await p.uncheck('#loop')
    await tempo(63)
    assert.equal(await p.isChecked('#loop'), false, 'it loops again')
    await p.choose('scale.major')
    assert.equal(await most(), '160')
    assert.notEqual(await p.inputValue('#bpm'), '63')
    await tempo(120)
    await p.choose('pattern')
    assert.equal(await p.inputValue('#bpm'), '63')
    assert.equal(await p.inputValue('#strings'), mine)
    // A hand that somebody has moved belongs to its piece.
    await p.click('#hands')
    await p.fill('#lift', '5')
    await p.choose('technique.Bend')
    assert.notEqual(await p.inputValue('#lift'), '5')
    await p.choose('pattern')
    assert.equal(await p.inputValue('#lift'), '5')
    return p
  },
  async 'the sound'() {
    const p = await open('program=chord')
    const soundButton = p.getByRole('button', { name: 'Sound', exact: true })
    const pressed = () => soundButton.getAttribute('aria-pressed')
    assert.equal(await soundButton.innerText(), '')
    await p.layer('labels')
    await p.click('#sound')
    await p.waitForFunction(() => !document.querySelector('#sound').disabled)
    assert.equal(await pressed(), 'false')
    assert.ok(await p.isVisible('#sound .muted'))
    // The second click of the two finds a button that is busy.
    await p.dblclick('#sound')
    await p.waitForFunction(() => !document.querySelector('#sound').disabled)
    assert.equal(await pressed(), 'true')
    assert.ok(await p.isVisible('#sound .waves'))
    assert.equal(await p.labels(), 0, 'the labels are back')
    await p.layer('labels')
    // A song keeps its layers, whether it plays or not.
    await p.choose('romance')
    for (const play of [false, true]) {
      if (play) await p.click('#play')
      await p.click('#showLayers')
      await p.click('[data-layer=strings]')
      await p.click('#sound')
      await p.waitForFunction(() => !document.querySelector('#sound').disabled)
      await p.waitForTimeout(200)
      const pressed = await p.getAttribute(
        '[data-layer=strings]',
        'aria-pressed',
      )
      assert.equal(String((await p.on()).strings), pressed)
      if (!play) await p.evaluate(() => player.seek(3000))
      assert.equal(String((await p.on()).strings), pressed)
    }
    await p.choose('shape')
    // Space on a note plays the note.
    await p.locator('#stage svg [data-midi]').first().focus()
    const sound = await pressed()
    await p.keyboard.press('Space')
    await p.waitForTimeout(300)
    assert.equal(await pressed(), sound)
    return p
  },
  async 'a lesson with steps'() {
    const p = await open('program=lesson')
    // One step leaves nothing to choose.
    assert.ok(await p.isHidden('#step'))
    await p.click('#tools')
    const lesson = await p.cues()
    const [first] = lesson.steps
    const cues = [{ at: 0, set: { frets: [3, 2, 0, 0, 0, 3] } }, { at: 1957 }]
    lesson.steps.push({ ...first, id: 'then', title: 'A chord', cues })
    await p.choose('shape')
    assert.ok(await p.isHidden('#step'))
    await p.write(lesson)
    assert.ok(await p.isVisible('#step'), 'only its first step can be seen')
    await p.selectOption('#step', 'then')
    await p.settled()
    assert.equal(await p.evaluate(() => player.duration()), 1957)
    return p
  },
  async 'old links'() {
    const p = await open('editor.html')
    assert.equal(await p.textContent('#title'), 'Cmaj7')
    const kind = () => p.evaluate(() => player.state.kind)
    assert.equal(await kind(), 'acoustic')
    await p.go('editor.html?program=nothing')
    assert.equal(await p.textContent('#title'), 'Cmaj7')
    await p.go('playground.html?program=motion&clip=Bend')
    assert.equal(await kind(), 'electric')
    return p
  },
  async 'on a phone'() {
    const p = await open('program=chord', {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    })
    const place = () => p.locator('[data-layer=player]').boundingBox()
    await p.click('#showLayers')
    const before = await place()
    const covered = await p.evaluate(() => {
      const menu = document.querySelector('#views').getBoundingClientRect()
      return [...document.querySelectorAll('#stage svg [data-midi]')].filter(
        (dot) => dot.getBoundingClientRect().top < menu.bottom,
      ).length
    })
    assert.equal(covered, 0, 'notes under the menu')
    // Nothing moves away under a finger that switches one layer after another.
    for (const name of ['hands', 'player', 'guitar', 'player', 'hands', 'labels', 'labels']) {
      await p.layer(name)
      assert.deepEqual(await place(), before, name)
    }
    await p.choose('romance')
    await p.check('#numbered')
    await p.click('#fingers')
    // Reaching the TAB controls can scroll the guitar partly offscreen.
    const stage = p.locator('#stage')
    await stage.scrollIntoViewIfNeeded()
    const box = await stage.boundingBox()
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 3)
    await p.mouse.wheel(0, 300)
    await p.waitForSelector('#reset:not([hidden])')
    const clear = await p.evaluate(() => {
      const [reset, ...all] = ['#reset', '#views', '#kinds', '#finger'].map(
        (s) => document.querySelector(s).getBoundingClientRect(),
      )
      return all.every(
        (b) =>
          b.right <= reset.left ||
          b.left >= reset.right ||
          b.bottom <= reset.top ||
          b.top >= reset.bottom,
      )
    })
    assert.ok(clear, 'Reset view covers something')
    return p
  },
  async 'without a graphics card'() {
    const p = await open('program=chord', {})
    const flat = await p.context().newPage()
    flat.on('pageerror', (e) => p.errors.push(e.message))
    await flat.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', { value: undefined })
      const { getContext } = HTMLCanvasElement.prototype
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return kind.startsWith('webgl')
          ? null
          : getContext.call(this, kind, ...rest)
      }
    })
    await flat.goto(new URL('playground.html?program=chord', url).href)
    await flat.waitForFunction(() => window.player)
    assert.ok(await flat.isVisible('#fallback'))
    await flat.click('#showLayers')
    assert.ok(await flat.isHidden('[data-layer=hands]'))
    for (const name of ['labels', 'strings', 'frets'])
      await flat.click(`[data-layer=${name}]`)
    assert.deepEqual(
      await flat.evaluate(() => player.layers()),
      only('guitar', 'hands', 'player'),
    )
    return p
  },
  async 'a graphics card that goes away'() {
    const context = await browser.newContext()
    const p = await context.newPage()
    p.errors = []
    p.on('pageerror', (e) => p.errors.push(e.message))
    await p.addInitScript(() => {
      window.cards = []
      for (const Canvas of [HTMLCanvasElement, OffscreenCanvas]) {
        const { getContext } = Canvas.prototype
        Canvas.prototype.getContext = function (kind, ...rest) {
          const made = getContext.call(this, kind, ...rest)
          if (kind === 'webgl2' && made) cards.push(made)
          return made
        }
      }
    })
    await p.goto(new URL('playground.html?play=romance&gl', url).href)
    await p.waitForFunction(
      () => window.player && document.querySelector('#waiting').hidden,
    )
    assert.ok(await p.isHidden('#fallback'))
    await p.evaluate(() =>
      cards.forEach((gl) =>
        gl.getExtension('WEBGL_lose_context').loseContext(),
      ),
    )
    await p.waitForSelector('#fallback:not([hidden])')
    assert.ok(await p.isHidden('[data-layer=hands]'))
    await p.waitForFunction(() => player.camera().horizontal)
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 200)
    await p.click('#again')
    await p.waitForSelector('#fallback', { state: 'hidden' })
    return p
  },
}
const left = Object.entries(checks).filter(([name]) =>
  (process.env.ONLY ?? '').split('|').some((part) => name.includes(part)),
)
const all = left.length,
  faults = []
const run = async () => {
  for (let next; (next = left.shift());) {
    const [name, check] = next,
      since = Date.now()
    try {
      const page = await check()
      assert.deepEqual(page.errors, [])
      // A dozen guitars at once are more than a busy computer can draw.
      await page.context().close()
    } catch (e) {
      faults.push(`${name}: ${e.stack.split('\n').slice(0, 14).join('\n')}`)
    }
    if (process.env.SHOW) console.log(name, Date.now() - since, 'ms')
  }
}
try {
  // Four pages at once, or fewer on a busy computer.
  await Promise.all(Array.from({ length: +process.env.JOBS || 4 }, run))
  if (faults.length) throw Error(faults.join('\n\n'))
  console.log(`PASS ${all} checks of the layers, the camera and the page`)
} finally {
  await browser.close()
  await server?.close?.()
}
