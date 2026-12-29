// Exercise the packed release, including pointer and keyboard input. No audio device.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { checkContact, checkPlayback } from './review-check.mjs'
import { chromium } from 'playwright'

const { version } = JSON.parse(readFileSync('sdk-manifest.json', 'utf8'))
const dir = mkdtempSync(join(tmpdir(), 'fretroom-regression-'))
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: process.env.SOFTWARE_GL ? ['--mute-audio', '--enable-unsafe-swiftshader', '--disable-features=WebGPU'] : ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
try {
  execFileSync('tar', [
    '-xzf',
    'dist/downloads/fretroom-guitar-' + version + '.tgz',
    '--strip-components=1',
    '-C',
    dir,
  ])
  for (const renderer of process.argv.length > 2
    ? process.argv.slice(2)
    : ['2d', 'webgl2', 'auto']) {
    const page = await browser.newPage({
      hasTouch: true,
      viewport: { width: 800, height: 700 },
    })
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 600))
    })
    await page.addInitScript(() => {
      const fail = () => {
        throw Error('Sound disabled for regression checks')
      }
      window.AudioContext = class {
        constructor() {
          fail()
        }
      }
      HTMLMediaElement.prototype.play = fail
      // From the moment `late` is set, the driver takes its time over programs,
      // as it does on a slow machine.
      const nap = () => new Promise((r) => setTimeout(r, window.late ?? 0))
      const gpu = window.GPUDevice?.prototype
      const make = gpu?.createRenderPipelineAsync
      if (make)
        gpu.createRenderPipelineAsync = async function (...args) {
          const made = make.apply(this, args)
          await nap()
          return made
        }
      const gl = WebGL2RenderingContext.prototype
      const ask = gl.getProgramParameter,
        since = new WeakMap()
      gl.getProgramParameter = function (program, name) {
        if (name !== 0x91b1) return ask.call(this, program, name)
        if (!since.has(program)) since.set(program, performance.now())
        return (
          performance.now() - since.get(program) >= (window.late ?? 0) &&
          ask.call(this, program, name)
        )
      }
    })
    const origin = 'http://127.0.0.1:59896'
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><link rel="icon" href="data:,"><style>body{margin:0}#neck,#diagram{width:600px;height:300px}</style><div id="neck"></div><canvas id="diagram"></canvas>',
        })
      const path = resolve(dir, '.' + url.pathname)
      if (
        !path.startsWith(dir + sep) ||
        /audio\/(?!index.json)/.test(url.pathname) ||
        !statSync(path, { throwIfNoEntry: false })?.isFile()
      )
        return route.abort()
      return route.fulfill({ path })
    })
    await page.goto(origin)
    await page.addScriptTag({
      content: String(checkContact) + '\n' + String(checkPlayback),
    })
    const mount = await page.evaluate(async (renderer) => {
      const api = await import('/guitar.js')
      const host = document.getElementById('neck')
      const g = await api.createGuitar(host, {
        renderer,
        input: 'select',
        audio: false,
      })
      const next = () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        )
      const events = []
      window.late = 400
      window.test = { api, g, host, next, events, mode: renderer }
      g.subscribe((e) => {
        if (['position', 'marker'].includes(e.type)) events.push(e)
      })
      const shape = { root: 'C', frets: [null, 3, 2, 0, 1, 0] }
      g.set(shape)
      await next()
      const visible = host.querySelectorAll('circle').length
      g.set({ camera: { range: [3, 7] } })
      g.set(shape)
      const crop = g.snapshot().camera.range
      g.set({ camera: { autoFit: true } })
      const fit = g.snapshot().camera.range
      const doc = await fetch('/lessons/phrase.json').then((r) => r.json())
      test.session = api.createLesson(g, doc)
      test.session.open('slide')
      test.session.player.seek(1950)
      await next()
      return { visible, crop, fit, backend: g.backend, version: api.version }
    }, renderer)
    console.log(renderer, mount)
    assert.equal(mount.version, version)
    assert.equal(mount.visible, 5)
    assert.deepEqual(mount.crop, [3, 7])
    assert.equal(mount.fit[0], 0)
    if (renderer === 'webgl2') assert.equal(mount.backend, 'WebGL 2')
    if (renderer === '2d') assert.equal(mount.backend, '2D')
    const badge = page.locator('#neck [data-string="2"]')
    await page.waitForFunction(() => /fret 7$/.test(document.querySelector('#neck [data-string="2"]')?.getAttribute('aria-label')))
    assert.match(await badge.getAttribute('aria-label'), /fret 7$/)
    await badge.tap()
    await badge.click()
    await badge.press('Enter')
    const scores = await page.evaluate(() =>
      test.events.map((e) => [
        e.type,
        e.fret,
        e.midi,
        test.session.submit(e).ok,
      ]),
    )
    assert.deepEqual(scores, Array(3).fill(['position', 7, 66, true]))
    await page.evaluate(async () => {
      test.g.set({
        labels: 'none',
        markers: [{ string: 2, fret: 5, follow: true, text: 'land' }],
      })
      await test.next()
    })
    await badge.tap()
    assert.deepEqual(await page.evaluate(() => test.events.at(-1)), {
      type: 'marker',
      string: 2,
      fret: 7,
      midi: 66,
      text: 'land',
    })
    await page.evaluate(async () => {
      test.g.set({ slides: { 2: 6.6 }, bends: { 2: 1 } })
      await test.next()
    })
    await badge.press('Space')
    assert.deepEqual(await page.evaluate(() => test.events.at(-1)), {
      type: 'marker',
      string: 2,
      fret: 7,
      midi: 67,
      text: 'land',
    })

    const restored = await page.evaluate(async () => {
      const { api, g, host } = test
      g.set({
        instrument: 'electric',
        frets: [null, null, null, null, null, null],
        tuning: [38, 45, 50, 55, 59, 64],
        capo: 2,
        markers: [],
        labels: 'note',
      })
      const session = api.createLesson(g, {
        version: 2,
        id: 'solo',
        title: 'Solo',
        steps: [
          {
            id: 'high',
            title: 'High',
            cues: [
              {
                at: 0,
                set: {
                  frets: [null, null, null, null, 21, null],
                  camera: { range: [19, 22] },
                },
              },
              { at: 600, set: { bends: { 2: 1 } } },
            ],
            question: {
              prompt: 'Which fret?',
              answers: [[{ string: 2, fret: 21 }]],
              correct: 'Yes',
              retry: 'Try again',
            },
          },
          {
            id: 'again',
            title: 'Again',
            cues: [
              { at: 0, set: { frets: [null, null, null, null, 20, null] } },
            ],
          },
        ],
      })
      session.open('high')
      session.player.seek(300)
      session.submit({ string: 2, fret: 21 })
      const saved = JSON.parse(
        JSON.stringify([session.definition(), session.snapshot()]),
      )
      const prior = g.snapshot()
      g.destroy()
      const fresh = await api.createGuitar(host, {
        renderer: '2d',
        audio: false,
      })
      const lesson = api.createLesson(fresh, saved[0])
      lesson.restore(saved[1])
      const current = fresh.snapshot()
      const progress = lesson.snapshot()
      lesson.open('again')
      const second = fresh.snapshot().instrument
      const standard = fresh.chart.chord('C', 'maj7', 6)
      fresh.show(standard)
      const lowString = () =>
        api.sounding(fresh.snapshot()).find((n) => n.s === 6)
      const physical = lowString()
      fresh.show(api.adaptCell(standard, fresh.snapshot().tuning, 2))
      const concert = lowString()
      fresh.destroy()
      const probe = await api.createGuitar(host, {
        renderer: window.test.mode,
        audio: false,
      })
      try {
        checkContact(probe)
        await checkPlayback(probe, api.createMidiInput)
      } finally {
        probe.destroy()
      }
      return {
        prior,
        current,
        progress,
        expected: saved[1],
        second,
        physical,
        concert,
      }
    })
    assert.deepEqual(restored.current, restored.prior)
    assert.deepEqual(restored.progress, restored.expected)
    assert.equal(restored.second, 'electric')
    assert.equal(restored.physical.role, '♭7')
    assert.equal(restored.physical.note, 'B♭2')
    assert.equal(restored.concert.role, '1')
    assert.equal(restored.concert.note, 'C3')
    // A picture is made of layers. Each of them can go, and without any there is nothing.
    await page.evaluate(async () => {
      const { api, host, mode } = test
      host.style.background = 'white'
      test.g = await api.createGuitar(host, {
        renderer: mode,
        audio: false,
        initial: { instrument: 'electric', labels: 'none' },
      })
    })
    const layers = ['strings', 'frets', 'guitar']
    const inked = async (hiddenLayers, set = {}) => {
      await page.evaluate(
        async (set) => {
          test.g.set(set)
          await test.g.shown()
          await test.next()
        },
        { hiddenLayers, ...set },
      )
      const png = (await page.locator('#neck').screenshot()).toString('base64')
      return page.evaluate(
        async ([png, looks]) => {
          const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
          const image = await createImageBitmap(new Blob([bytes]))
          const paper = new OffscreenCanvas(image.width, image.height)
          const context = paper.getContext('2d')
          context.drawImage(image, 0, 0)
          const { data } = context.getImageData(0, 0, image.width, image.height)
          let n = 0,
            blue = 0
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] + data[i + 1] + data[i + 2] < 740) n++
            if (data[i + 2] > data[i] + 24) blue++
          }
          const size = image.width * image.height
          return looks ? blue / size : n / size
        },
        [png, !!set.parts],
      )
    }
    const ink = {
      all: await inked([]),
      strings: await inked(['frets', 'guitar']),
      frets: await inked(['strings', 'guitar']),
      none: await inked(layers),
      again: await inked([]),
    }
    console.log(renderer, 'ink', ink)
    assert.equal(ink.none, 0)
    assert.ok(ink.strings > 0.002 && ink.strings < 0.8 * ink.all)
    assert.ok(ink.frets > 0.002 && ink.frets < 0.8 * ink.all)
    assert.ok(Math.abs(ink.again - ink.all) < 0.002)
    // A fret that is lit or has a color of its own keeps it beside a hand, which brings
    // another lamp.
    if (renderer !== '2d')
      for (const look of [{ lit: true }, { tint: '#2040ff' }]) {
        const some = (style) => ({
          hands: 'fret',
          parts: { 'fret.02': style, 'fret.03': style },
        })
        const [plain, own] = [
          await inked(['strings', 'guitar'], some({})),
          await inked(['strings', 'guitar'], some(look)),
        ]
        console.log(renderer, look, plain, own)
        assert.ok(own > plain + 0.0005, 'a fret has lost its look')
      }
    await page.evaluate(() => test.g.destroy())
    const output = await page.evaluate(async (renderer) => {
      const { api, next } = test
      const b = await api.createBoards({ renderer, temporal: true })
      const canvas = document.querySelector('#diagram')
      const spec = b.specs.acoustic
      const c = api
        .compileSheet(await fetch('/chords.json').then((r) => r.json()))
        .chord('C', 'maj7', 6)
      const args = {
        spec,
        view: 0,
        notes: c.notes,
        range: c.range,
        horizontal: true,
        relative: true,
      }
      function draw(extra = {}, cache = false) {
        const view = b.draw(canvas, { ...args, ...extra }, cache)
        const point = view.project(spec.frames['6:8'].label, 600, 300)
        return { point, pixels: canvas.toDataURL() }
      }
      const first = draw({}, true),
        zoom = draw({ zoom: 1.5 }, true),
        again = draw({}, true)
      const results = {
        backend: b.backend,
        zoom: first.pixels !== zoom.pixels,
        original: again.pixels === first.pixels,
      }
      if (b.backend !== '2D') {
        const edit = draw({ edits: { board: { hidden: true } } }, true)
        results.edit = edit.pixels !== first.pixels
        const frames = []
        for (let i = 0; i < 4; i++) {
          frames.push(draw())
          await next()
        }
        results.history = new Set(frames.map((f) => f.pixels)).size
        results.projected = new Set(
          frames.map((f) => JSON.stringify(f.point)),
        ).size
        const gallery = draw({
          view: 1,
          gallery: { span: 500, roll: 0 },
          orbit: [0.1, 0.1],
        })
        results.gallery = gallery.point.every(Number.isFinite)
        results.returned = draw().pixels !== gallery.pixels
      }
      b.destroy()
      return results
    }, renderer)
    console.log(output)
    assert.equal(output.backend, mount.backend)
    assert(output.zoom && output.original)
    if (output.backend !== '2D') {
      assert(output.edit && output.gallery && output.returned)
      assert.equal(
        output.projected,
        1,
        'camera jitter must stay out of the overlay',
      )
      assert(
        output.history > 1,
        'temporal sampling never changed between frames',
      )
    }
    await page.waitForTimeout(200)
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
}
