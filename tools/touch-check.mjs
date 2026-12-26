// Study the packaged SDK, including its Web Audio path, without connecting
// a live audio destination. Serve tools/performance-lab.sh output on LAB_URL.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { writeFileSync } from 'node:fs'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
const data = []
try {
  for (const mode of ['', '?gl']) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 890 },
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(-140))
    })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (url) => {
            window.copied = url
          },
        },
      })
      window.AudioContext = class {
        constructor() {
          throw Error('No live speakers')
        }
      }
    })
    await page.goto(
      (process.env.LAB_URL || 'http://127.0.0.1:52746/') + 'touch.html' + mode,
    )
    await page.waitForFunction(() => !!window.study)
    const backend = await page.locator('#device').innerText()
    if (mode) assert.match(backend, /WebGL 2/i)
    for (const model of ['electric', 'acoustic']) {
      await page.selectOption('#model', model)
      await page.waitForFunction(
        (m) =>
          study.guitar.snapshot().instrument === m &&
          !document.querySelector('#status').textContent,
        model,
      )
      const check = await page.evaluate(
        async ({ offline, model }) => {
          const { padProbe, padIssue, pickGap, pickIssue, obstruction } =
            await import('./measure.js')
          const T = await import('three/webgpu')
          const { sweepAt } = await import('@fretroom/guitar/three')
          const g = study.guitar
          let poses = 0,
            attacks = 0,
            outside = 0
          const errors = [],
            audio = []
          let contacts = []
          const count = document.querySelectorAll('#studies button').length
          if (count < 9) throw Error('Missing picking studies')
          for (let i = 0; i < count; i++) {
            study.setup(i)
            const take = study.take
            const read = (t) => study.seek(t)
            const target = read(640)
            read(590)
            if (JSON.stringify(target) !== JSON.stringify(read(640)))
              errors.push('history-dependent pose')
            const skin = g.root.getObjectByName('fret.skin'),
              blade = g.root.getObjectByName('pick.blade')
            const id = skin.geometry.getAttribute('digitId')
            const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
            for (let t = 0; t < take.duration; t += 132) {
              const f = g.updateAt(t)
              poses++
              for (const h of [f.fret, f.pick]) {
                if (h.reachError > 0.05 || !Number.isFinite(h.supportTorque))
                  errors.push([i, t, 'reach', h.reachError])
              }
              const side = take.view === 'pick' ? f.pick : f.fret
              const important = Object.values(side.fingers).map((p) => p[3])
              for (const point of important) {
                const p = new T.Vector3(...point)
                  .applyMatrix4(g.root.matrixWorld)
                  .project(study.camera)
                if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1)
                  outside++
              }
            }
            const onsets = []
            for (const c of take.cues) {
              if (c.at >= take.duration) continue
              for (const a of c.actions ?? []) {
                g.updateAt(c.at)
                const strings =
                  a.type === 'strum'
                    ? (
                        a.strings ??
                        (a.direction === 'up'
                          ? [1, 2, 3, 4, 5, 6]
                          : [6, 5, 4, 3, 2, 1])
                      ).filter((s) => g.snapshot().frets[6 - s] !== null)
                    : [a.string]
                for (const [j, s] of strings.entries()) {
                  const t =
                    c.at +
                    sweepAt(
                      j,
                      strings.length,
                      a.spread ?? 0,
                      a.direction === 'up',
                      g.snapshot().physics,
                    )
                  const f = g.updateAt(t),
                    r = f.strings[6 - s]
                  onsets.push(t)
                  attacks++
                  if (i === 0) contacts.push([r.contact, r.hz, r.compression])
                  if (i === 6 && !f.plectrum) errors.push([i, t, 'lost pick'])
                  if (f.plectrum && (!a.player || a.player === 'pick')) {
                    const gap = pickGap(T, blade, r)
                    if (pickIssue(gap)) errors.push([i, t, 'blade', s, gap])
                  }
                  if (r.contact === 'pressed') {
                    const gap = padProbe(
                      skin,
                      r,
                      (v) => id.array[v] === digits.indexOf(r.finger) + 1,
                    ).gap
                    if (padIssue(gap)) errors.push([i, t, 'pad', s, gap])
                  }
                  const conflict = obstruction(T, skin, r)
                  if (conflict)
                    errors.push([
                      i,
                      t,
                      'blocked',
                      s,
                      conflict.digit,
                      conflict.beyondWire,
                    ])
                }
              }
            }
            if (!offline) continue
            const rate = 48000
            const ctx = new OfflineAudioContext(
              1,
              Math.ceil(((take.duration + 200) * rate) / 1000),
              rate,
            )
            // Observe the time passed to every real Web Audio source, including
            // the interior strings of weighted sweeps. Leave playback untouched.
            function observe(context) {
              const starts = []
              const source = context.createBufferSource.bind(context)
              context.createBufferSource = () => {
                const node = source()
                const fire = node.start.bind(node)
                node.start = (when, ...args) => {
                  starts.push(when)
                  fire(when, ...args)
                }
                return node
              }
              return starts
            }
            const starts = observe(ctx)
            const track = await g.prepareAudio(ctx)
            track.schedule(0.05, 0, take.duration)
            const buffer = await ctx.startRendering()
            const checkTimes = (times, speed) => {
              const drift = Math.max(
                ...times.map((t, j) =>
                  Math.abs((t - 0.05) * 1000 - onsets[j] / speed),
                ),
              )
              if (times.length !== onsets.length || !(drift < 1000 / rate))
                errors.push([
                  i,
                  'clock',
                  speed,
                  drift,
                  times.length,
                  onsets.length,
                ])
              return drift
            }
            const offset = checkTimes(starts, 1)
            if (i === 1) {
              const slow = new OfflineAudioContext(
                1,
                (take.duration * 4 + 200) * 48,
                rate,
              )
              const triggers = observe(slow)
              const half = await g.prepareAudio(slow)
              half.schedule(0.05, 0, take.duration, 0.25)
              const bounce = await slow.startRendering()
              if (!bounce.getChannelData(0).some((x) => Math.abs(x) > 0.01))
                errors.push('silent quarter speed')
              checkTimes(triggers, 0.25)
              half.destroy()
            }
            // Estimate fundamental frequency from the first autocorrelation
            // maximum near the expected period, interpolating the lag in samples.
            const pitch = (ms, hz) => {
              const start = Math.round((ms + 50) * 48)
              const err = (lag) => {
                let e = 0
                for (let j = start; j < start + 4800; j++)
                  e += (x[j] - x[j + lag]) ** 2
                return e
              }
              let best = Infinity,
                k = 0
              for (
                let n = Math.floor((0.94 * rate) / hz);
                n < (1.06 * rate) / hz;
                n++
              ) {
                const score = err(n)
                if (score < best) {
                  best = score
                  k = n
                }
              }
              const lo = err(k - 1),
                hi = err(k + 1)
              return rate / (k + (0.5 * (lo - hi)) / (lo - 2 * best + hi))
            }
            const x = buffer.getChannelData(0)
            const rms = (a, b) => {
              const start = (a + 50) * 48,
                end = (b + 50) * 48
              let sum = 0
              for (let j = start; j < end; j++) sum += x[j] ** 2
              return Math.sqrt(sum / (end - start))
            }
            let peak = 0
            for (const y of x) peak = Math.max(peak, Math.abs(y))
            const ms =
              x.findIndex((y) => Math.abs(y) > 0.0005) / 48 - 50 - onsets[0]
            const record = {
              take: take.title,
              peak,
              scheduled: starts.length,
              offset,
              rms: rms(0, take.duration),
              ms,
            }
            if (i === 0) {
              record.levels = [260, 1680, 3060].map((t) => rms(t + 60, t + 260))
              record.damped = rms(4480, 4700)
              record.rest = rms(1530, 1650)
              const silent = new OfflineAudioContext(1, 48000, rate)
              const review = await g.prepareAudio(silent)
              review.schedule(0, 1510, 1660)
              review.schedule(0.2, 4480, 4810)
              const resumed = await silent.startRendering()
              if (resumed.getChannelData(0).some((x) => Math.abs(x) > 1e-5))
                errors.push('released note restarted on seek')
              review.destroy()
              record.pitches = [pitch(352, 196), pitch(3180, 293.66)]
            }
            if (i === 2)
              record.pitches = [
                pitch(220, 392),
                pitch(1210, 440),
                pitch(4670, 392),
              ]
            audio.push(record)
            track.destroy()
          }
          return { model, poses, attacks, outside, contacts, audio, errors }
        },
        { offline: !mode && !process.env.VISUAL_ONLY, model },
      )
      console.log(
        backend,
        model,
        JSON.stringify({ ...check, errors: check.errors.slice(0, 10) }),
      )
      data.push({ backend, ...check })
    }
    await page.getByRole('button', { name: 'Hybrid picking' }).click()
    await page.selectOption('#view', 'wire')
    await page.click('#forward')
    assert.ok(
      await page.evaluate(() => Math.abs(study.time - 1000 / 60) < 1e-5),
    )
    await page.click('#back')
    assert.equal(await page.evaluate(() => study.time), 0)
    // Replay an off-axis, zoomed pose through the ordinary UI.
    await page.selectOption('#speed', '0.5')
    await page.locator('#support').fill('0.54')
    await page.locator('#seek').fill('765')
    await page.locator('canvas').hover()
    const dist = await page.evaluate(() => study.camera.position.toArray())
    await page.mouse.wheel(0, -144)
    await page.waitForFunction(
      (v) => study.camera.position.toArray().some((x, i) => x !== v[i]),
      dist,
    )
    await page.click('#copy-pose')
    const saved = await page.evaluate(() => ({
      url: window.copied,
      eye: study.camera.position.toArray(),
      wrist: study.frame.pick.wrist,
    }))
    await page.goto(saved.url)
    await page.waitForFunction(() => !!window.study)
    const restored = await page.evaluate(() => ({
      time: study.time,
      eye: study.camera.position.toArray(),
      wrist: study.frame.pick.wrist,
    }))
    assert.equal(restored.time, 765)
    assert.equal(await page.inputValue('#speed'), '0.5')
    assert.equal(await page.inputValue('#support'), '0.54')
    assert.deepEqual(restored.wrist, saved.wrist)
    assert.ok(restored.eye.every((x, i) => Math.abs(x - saved.eye[i]) < 0.001))
    for (const rate of ['0.25', '1']) {
      await page.selectOption('#speed', rate)
      await page.locator('#studies button').nth(1).click()
      await page.click('#play')
      await page.waitForFunction(() => study.time > 85)
      await page.click('#play')
      assert.ok(await page.evaluate(() => study.time > 85))
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    assert.deepEqual(errors, [])
    await page.close()
  }
  if (process.env.TOUCH_REPORT)
    writeFileSync(process.env.TOUCH_REPORT, JSON.stringify(data, null, 2))
  for (const r of data) {
    assert.deepEqual(
      r.contacts.map((c) => c[0]),
      ['hover', 'touch', 'pressed'],
    )
    assert.equal(r.errors.length, 0, JSON.stringify(r.errors.slice(0, 4)))
    assert.equal(r.outside, 0)
    for (const a of r.audio) {
      assert.ok(
        a.peak < 1 && a.rms > 0.0005 && a.ms >= 0 && a.ms < 25,
        JSON.stringify(a),
      )
      if (a.pitches) {
        const ref = a.levels ? [196, 293.66] : [392, 440, 392]
        for (const [i, hz] of a.pitches.entries())
          assert.ok(Math.abs(hz / ref[i] - 1) < 0.02, JSON.stringify(a))
      }
      if (a.levels) {
        // The small room behind the electric still answers for a moment.
        const quiet = r.model === 'electric' ? 0.04 : 0.01
        assert.ok(
          a.levels[2] > a.levels[1] * 4 &&
            a.damped < a.levels[2] * quiet &&
            a.rest < a.levels[0] * quiet,
          JSON.stringify(a),
        )
      }
    }
  }
} finally {
  await browser.close()
}
