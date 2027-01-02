// npm run build && node tools/shadow-transition.mjs
// Hold the camera, pose and resolution still. Force only the quality level
// across the shadow map threshold, in both directions, with real WebGL.
import { chromium } from 'playwright'
import { build, preview } from 'vite'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = process.env.SHOTS || 'test-results/shadow-transition'
mkdirSync(dir, { recursive: true })

const result = await build({
  configFile: 'vite.sdk.ts',
  build: { write: false },
  plugins: [
    {
      name: 'shadow-isolation',
      enforce: 'pre',
      transform(src, id) {
        if (id.endsWith('/src/studio.ts'))
          return (
            src +
            `
const arrange = Studio.prototype.arrange
Studio.prototype.arrange = function(rig, options) {
  arrange.call(this, rig, options)
  if (window.hideTrim) {
    const seam = rig.detail?.components.get('back.seam')?.object
    if (seam?.visible) {
      seam.visible = false
      window.hiddenTrim++
    }
  }
}
const later = Studio.prototype.later
Studio.prototype.later = function(o, cam) {
  if (!window.isolateWarmup) return later.call(this, o, cam)
  // Run a single picture-only preparation between two complete frames.
  // Leave the shadow cache, pose, lighting and renderer entirely intact.
  window.settled = () => !this.busy && !this.tidying
  window.prepareMesh = () => {
    const mesh = this.cast().next().value
    const work = { picture: new Set([mesh]), shadow: new Set() }
    return this.ahead.make(work, cam, () => !this.closed).ready
  }
}`
          )
        if (!id.endsWith('/src/pace.ts')) return
        return (
          src +
          `
const actual=Pace.prototype.picture
        Object.defineProperty(Pace.prototype,'scale',{get(){return 1}})
        Pace.prototype.picture=function(now,work,copy,fading){
          actual.call(this,now,work,copy,fading)
          window.blending?.push(fading)
          this.level=window.probeLevel??1
          window.probeDraws=1+(window.probeDraws??0)
        }`
        )
      },
    },
  ],
})
const code = (Array.isArray(result) ? result[0] : result).output.find(
  (c) => c.isEntry,
).code
const server = await preview({
  configFile: false,
  publicDir: false,
  build: { outDir: 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await chromium.launch({
  ...(process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' }),
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const kind of process.env.MODEL
    ? [process.env.MODEL]
    : ['acoustic', 'electric']) {
    const page = await browser.newPage({
      viewport: { width: 576, height: 360 },
    })
    page.on('pageerror', (e) => console.error(e))
    await page.route(url + '/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<body style="margin:0;background:#343639"><div id="stage" style="height:100vh"></div></body>',
      }),
    )
    await page.route('**/sdk/guitar.js', (r) =>
      r.fulfill({ contentType: 'text/javascript', body: code }),
    )
    await page.goto(url)
    const meta = await page.evaluate(
      async ({ kind, view }) => {
        const { createGuitar, version } = await import('/sdk/guitar.js')
        const { build } = await import('/pieces.js')
        const { camera } = await import('/camera.js')
        const params = {
          strings: 'D - D U - U D U',
          frets: '0 2 2 0 0 0',
          bpm: 96,
          kind,
          style: 'pick',
        }
        const { value } = await build('strum', params)
        const shot = camera(
          { width: 576, height: 360 },
          { view, kind, zoom: 1 },
          null,
          0,
        )
        const initial = {
          instrument: kind,
          quality: 'studio',
          hands: 'both',
          lighting: 'player',
          labels: 'none',
          camera: shot,
          rig: { body: { visible: true, follow: 1 } },
        }
        const guitar = await createGuitar(document.querySelector('#stage'), {
          initial,
          adaptive: true,
          renderer: 'webgl2',
          assets: '/sdk/',
        })
        await guitar.prepareQuality()
        Object.assign(value[0].set, initial)
        const clip = guitar.program(value, () => {
          if (!window.orbit) return
          const rear = window.orbit[0] === Math.PI
          return {
            camera: {
              ...shot,
              orbit: window.orbit,
              ...(rear && { target: [0, -60, 610], zoom: 1.6 }),
            },
            ...(rear && { hands: 'off', rig: { body: { visible: false } } }),
          }
        })
        window.angle = () => guitar.snapshot().camera.orbit
        const canvas = document.querySelector('canvas')
        window.pose = async (t) => {
          clip.seek(t)
          await guitar.shown()
          return canvas.toDataURL()
        }
        await window.pose(0)
        return [version, guitar.backend, canvas.width, canvas.height]
      },
      { kind, view: process.env.VIEW || 'front' },
    )
    console.log(kind, meta)
    assert.equal(meta[1], 'WebGL 2')
    const steps = 12
    const levels = [
      1,
      1,
      ...Array(steps).fill(2),
      2,
      ...Array(steps).fill(1),
      1,
    ]
    const measure = (level, at = 120, orbit, hide = false) =>
      page.evaluate(async ({ level, at, orbit, hide }) => {
        window.probeLevel = level
        window.orbit = orbit
        window.hideTrim = hide
        window.hiddenTrim = 0
        const before = window.probeDraws ?? 0
        const png = await window.pose(at)
        const cn = document.querySelector('canvas'),
          c = cn.getContext('2d')
        const { data } = c.getImageData(0, 0, cn.width, cn.height)
        const light = []
        for (let y = 0; y + 8 <= cn.height; y += 8)
          for (let x = 0; x + 8 <= cn.width; x += 8) {
            let sum = 0
            for (let j = y; j < y + 8; j++)
              for (let k = x; k < x + 8; k++) {
                const p = (cn.width * j + k) * 4
                sum +=
                  0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]
              }
            light.push(sum / 64)
          }
        return {
          light, png, draws: window.probeDraws - before,
          angle: window.angle(), hidden: window.hiddenTrim,
        }
      }, { level, at, orbit, hide })
    if (process.env.ORBIT === '1') {
      // Prime the two ends of the sweep before counting frames. A newly
      // visible mesh can cause a draw to be retried after preparation.
      await page.evaluate(() => {
        window.isolateWarmup = true
      })
      await measure(1, 120)
      await page.waitForFunction(() => window.settled?.())
      await orbitCheck(kind, levels, measure)
      await page.close()
      continue
    }
    const series = [],
      pictures = [],
      changes = []
    await page.evaluate(() => {
      window.blending = []
    })
    for (const [i, level] of levels.entries()) {
      const row = await measure(level)
      assert.ok(row.draws >= 1)
      const last = series.at(-1)
      const delta = row.light.map((x, k) => Math.abs(x - (last?.[k] ?? x)))
      const top = Math.max(...delta)
      changes.push(top)

      series.push(row.light)
      pictures.push(row.png)
      writeFileSync(
        dir + '/' + kind + '-' + i + '.png',
        Buffer.from(row.png.split(',')[1], 'base64'),
      )
    }
    // Each timing sample describes the previous frame. Both directions
    // need eleven mixed frames, followed by an eligible settled frame.
    const blending = await page.evaluate(() => window.blending)
    const phases = []
    for (const [i, mixed] of blending.entries()) {
      if (!mixed) continue
      if (!blending[i - 1]) phases.push(0)
      phases[phases.length - 1]++
    }
    assert.deepEqual(
      phases,
      [steps - 1, steps - 1],
      'the controller sampled a blend or skipped a settled shadow mode',
    )
    assert.ok(blending[0] === false && blending.at(-1) === false)
    writeFileSync(
      dir + '/' + kind + '.json',
      JSON.stringify({ levels, series }),
    )
    const diff = (i, j) =>
      Math.max(...series[i].map((x, k) => Math.abs(x - series[j][k])))
    const total = diff(1, steps + 2)
    const peak = Math.max(...changes)
    console.log(kind, { total, peak })
    assert.ok(total > 15, 'test did not exercise the two distinct shadow modes')
    assert.ok(peak <= 12, 'visible flash in a stationary 8 by 8 pixel region')
    assert.ok(
      diff(0, 1) < 1 &&
        diff(steps + 1, steps + 2) < 1 &&
        diff(0, series.length - 1) < 1,
      'the shadow did not settle back to the original lighting',
    )
    // Background preparation shares the real light's shadow map. Exercise a
    // held grip and a partially faded shadow with no other idle jobs to hide
    // a stale map. Use the undisturbed sequence above as the pixel reference.
    await page.evaluate(async () => {
      window.isolateWarmup = true
      await window.pose(120)
    })
    await page.waitForFunction(() => window.settled?.())
    const changed = []
    for (const i of [1, 11]) {
      const [before, after] = await page.evaluate(async (frame) => {
        window.probeLevel = 1
        const before = await window.pose(120)
        if (frame > 1) {
          window.probeLevel = 2
          for (let n = 2; n < frame; n++) await window.pose(120)
        }
        await window.prepareMesh()
        return [before, await window.pose(120)]
      }, i)
      writeFileSync(
        dir + '/' + kind + '-warm-' + i + '.png',
        Buffer.from(after.split(',')[1], 'base64'),
      )
      if (i === 1) assert.ok(before === pictures[1], 'starting frame changed')
      if (after !== pictures[i]) changed.push(i)
    }
    assert.deepEqual(
      changed,
      [],
      kind + ' shadow changed after mesh preparation',
    )
    console.log(kind, 'Shadows matched after background mesh preparation')
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}

// ORBIT=1 repeats a short strum through two fixed lighting modes and a fade.
// Compare the same geometry at the same instant, so a moving hand or camera
// cannot masquerade as a flash.
async function orbitCheck(kind, levels, measure) {
  const frame = (i, level, hide = false) => {
    const t = 75 + (i * 1000) / 60
    return measure(level, t, [(t - 300) * 0.00065, 0.06 + Math.sin(t / 320) * 0.1], hide)
  }
  const capture = (name, row) =>
    writeFileSync(dir + '/' + kind + '-' + name + '.png', Buffer.from(row.png.split(',')[1], 'base64'))
  await frame(levels.length - 1, 1)
  await frame(0, 1)
  const passes = []
  for (const mode of ['map', 'fade', 'grid']) {
    if (mode === 'grid') {
      for (const level of levels) {
        if (level === 2) await frame(0, 2)
      }
    }
    const rows = []
    for (const [i, level] of levels.entries()) {
      const row = await frame(i, mode === 'map' ? 1 : mode === 'grid' ? 2 : level)
      assert.equal(row.draws, 1, `${kind} ${mode} frame ${i} took ${row.draws} draws`)
      if (mode === 'fade') capture('fade-' + i, row)
      rows.push(row)
    }
    assert.ok(rows.at(-1).angle[0] - rows[0].angle[0] > 0.2)
    passes.push(rows)
    console.log(kind, mode, rows.length, 'moving frames')
  }
  const [map, fade, grid] = passes
  let peak = 0, span = 0, over = 0
  for (const [i, row] of fade.entries()) {
    assert.deepEqual(row.angle, map[i].angle)
    assert.deepEqual(row.angle, grid[i].angle)
    for (const [k, v] of row.light.entries()) {
      const m = map[i].light[k], g = grid[i].light[k]
      span = Math.max(span, Math.abs(m - g))
      const delta = Math.max(v - Math.max(m, g), Math.min(m, g) - v)
      peak = Math.max(peak, delta)
      if (delta > 12) over++
    }
  }
  console.log(kind, { peak, span, over, patches: fade.length * fade[0].light.length })
  assert.ok(span > 15, 'the shadow modes did not differ')
  assert.equal(over, 0, 'shadow blend outside both end states')
  if (kind !== 'acoustic') return
  // On a complete, opaque guitar the back seam is entirely occluded
  // from the front. Its narrow bevel used to cut through the picking hand.
  for (const level of levels) {
    if (level === 2) await frame(0, 1)
  }
  for (const i of [16, 19, 21, 24]) {
    const hidden = await frame(i, 1, true)
    assert.ok(hidden.hidden)
    assert.equal(hidden.png === map[i].png, true, 'rear seam visible from front at ' + i)
  }
  const rear = await measure(1, 120, [Math.PI, 0])
  // A second seek to the same pose would reuse the prepared scene.
  await frame(0, 1)
  const plain = await measure(1, 120, [Math.PI, 0], true)
  capture('rear', rear)
  assert.ok(plain.hidden)
  assert.ok(rear.png !== plain.png, 'rear seam missing from back')
}
