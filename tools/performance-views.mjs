// Run against the extracted public package in an isolated, silent browser.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const base = process.env.LAB_URL || 'http://127.0.0.1:52746/'
const out = process.env.VIEWS
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
const collected = []
try {
  for (const mode of ['', '?gl']) {
    const p = await browser.newPage({ viewport: { width: 1340, height: 970 } })
    const errors = []
    p.setDefaultTimeout(45000)
    p.on('pageerror', (e) => errors.push(String(e)))
    await p.route('**/audio/**', (r) => r.abort())
    await p.addInitScript(() => {
      window.AudioContext = class {
        constructor() {
          throw Error('no sound')
        }
      }
    })
    await p.goto(base + mode)
    await p.waitForFunction(() => !!window.lab)
    const backend = await p.locator('#backend').innerText()
    if (mode) assert.match(backend, /WebGL 2/)
    console.log(backend)
    const tests = await p.evaluate(async () => {
      const { Vector3 } = await import('three/webgpu')
      const results = []
      for (const model of ['electric', 'acoustic']) {
        await lab.choose(model)
        for (const [song, config] of lab.library.entries()) {
          lab.program(config)
          const entries = lab.song.attacks
          for (const shot of [
            'wide',
            'both',
            'fretting',
            'front',
            'contact',
            'wire',
            'picking',
            'edge',
          ]) {
            lab.shot(shot)
            for (const k of [
              0,
              Math.floor(entries.length * 0.52),
              entries.length - 1,
            ]) {
              const a = entries[k]
              const pose = lab.seek(a.at)
              const measured = lab.measure(pose, a)
              const row = pose.strings[6 - a.s]
              const grip = lab.song.events[a.event].grip
              const fretted = pose.strings.filter((r) => r.finger)
              const which =
                shot === 'wide' || shot === 'both'
                  ? [...fretted.map((r) => r.pad), pose.plectrum]
                  : shot === 'picking' || shot === 'edge'
                    ? [pose.plectrum]
                    : fretted.map((r) => r.pad)
              const points = which.map((v) =>
                new Vector3(...v)
                  .applyMatrix4(lab.instrument.root.matrixWorld)
                  .project(lab.camera),
              )
              const inside = points.every(
                (v) =>
                  Math.abs(v.x) < 0.99 &&
                  Math.abs(v.y) < 0.99 &&
                  Math.abs(v.z) <= 1,
              )
              results.push({
                model,
                song,
                shot,
                at: a.at,
                label: grip.label,
                inside,
                pressed: row.fret === a.fret,
                issues: measured.faults,
                pick: measured.pick,
                gaps: measured.gaps,
              })
            }
          }
        }
      }
      return results
    })
    collected.push({ backend, tests })
    if (out) fs.writeFileSync(out, JSON.stringify(collected))
    console.log(
      tests.length,
      'rendered checks',
      tests.filter((t) => !t.inside).length,
      'clipped',
    )
    const bad = tests.filter((t) => !t.pressed || t.issues.length || !t.inside)
    assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 3)))
    // Camera changes must not change the hand-to-string measurements.
    const perSong = (await p.locator('#views button').count()) * 3
    assert.equal(tests.length, perSong * 14)
    for (let i = 0; i < tests.length; i += perSong)
      for (let j = 3; j < perSong; j++) {
        const a = tests[i + j],
          b = tests[i + (j % 3)]
        assert.deepEqual(a.gaps, b.gaps)
        assert.equal(a.pick, b.pick)
      }
    await p.selectOption('#book', '8')
    await p.click('#check')
    await p.waitForFunction(
      () => !document.querySelector('#summary').dataset.checking,
    )
    await p.locator('#issues button').first().click()
    assert.ok(await p.evaluate(() => lab.time > 0))
    const written = await p.evaluate(() => JSON.stringify(lab.song.cues))
    await p.click('#keepPositions')
    assert.match(await p.locator('#summary').innerText(), /0 fast shifts/)
    assert.equal(await p.evaluate(() => JSON.stringify(lab.song.cues)), written)
    await p.selectOption('#speed', '1')
    assert.ok(await p.locator('#keepPositions').isVisible())
    await p.selectOption('#book', '2')
    await p.locator('#sheet .bar').nth(3).locator('button.barhead').click()
    assert.match(await p.locator('#where').innerText(), /Bar 4 /)
    await p.click('#next')
    const at = await p.evaluate(() => lab.time)
    await p.keyboard.press('ArrowRight')
    assert.ok(
      Math.abs((await p.evaluate(() => lab.time)) - at - 1000 / 60) < 1e-6,
    )
    await p.keyboard.press('Shift+ArrowLeft')
    assert.equal(await p.evaluate(() => lab.time), at)
    await p.click('#play')
    await p.waitForFunction((t) => lab.time > t + 80, at)
    await p.click('#play')
    await p.click('#variation')
    await p.click('#edit')
    await p.fill('#prompt', 'Ebm Gb Abm Bb')
    await p.fill('#bpm', '156')
    await p.check('#compact')
    await p.click('#generate')
    assert.equal(await p.locator('.bar').count(), 4)
    await p.fill('#prompt', 'C Z')
    await p.click('#generate')
    assert.match(await p.locator('#hint').innerText(), /Unknown/)
    assert.equal(await p.locator('.bar').count(), 4)
    await p.selectOption('#style', 'scale')
    await p.fill('#prompt', 'Bb major scale')
    await p.click('#generate')
    assert.equal(await p.evaluate(() => lab.song.attacks.length), 32)
    await p.click('#check')
    await p.waitForFunction(() =>
      document.getElementById('summary').textContent.includes('0 flagged'),
    )
    const fault = await p.evaluate(() => {
      lab.program(lab.library[0])
      const inst = lab.instrument
      inst.pose('fret', 'index', { lift: 10 })
      const issues = lab.measure(lab.seek(0), lab.song.attacks[0]).faults
      inst.release('fret', 'index', 0)
      return issues
    })
    assert.ok(fault.some((f) => f.part === 'index'))
    await p.setViewportSize({ width: 390, height: 844 })
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    console.log(
      'Playback, custom score, interrupted edit, artificial miss and narrow view checked',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
