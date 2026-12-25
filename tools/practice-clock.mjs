// Verify the beat grid in pure time, then operate the page with a silent clock.
// The browser never constructs an audio device. Notes are represented by events.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { plan } from '../examples/performance-lab/transport.js'
import { arrange, library } from '../examples/performance-lab/scores.js'
import fs from 'node:fs'
const recordings = JSON.parse(fs.readFileSync('sdk/audio/index.json'))
let cases = 0
for (const bpm of [50, 83, 116, 137, 180])
  for (const speed of [1, 0.75, 0.5, 0.25])
    for (const count of [0, 1, 2])
      for (const loop of [false, true]) {
        const song = arrange({ ...library[2], bpm })
        const start = loop ? song.bars[3].events[0].at : 0
        const notes = song.attacks.filter((a) => !loop || a.bar === 3)
        const t = plan(song, start, loop, speed, count)
        const beat = 60 / bpm / speed,
          size = loop ? 4 : song.bars.length * 4
        const span = (size * 3 + count * 4) * beat
        const all = []
        for (let k = 0; k < span - 0.0001; k += 0.117)
          t.between(k, Math.min(k + 0.117, span - 0.0001), (s, e) =>
            all.push({ ...e, s }),
          )
        const ticks = all.filter((a) => !a.note),
          hits = all.filter((a) => a.note)
        assert.equal(ticks.length, count * 4 + size * 3)
        assert.equal(hits.length, notes.length * 3)
        for (const [i, b] of ticks.entries()) {
          assert.ok(Math.abs(b.s - i * beat) < 1e-8)
          assert.equal(b.click, i % 4)
          assert.equal(t.frame(b.s).beat, i % 4)
          assert.equal(t.frame(b.s).remaining, Math.max(0, count * 4 - i))
        }
        for (const [i, e] of hits.entries()) {
          const a = notes[i % notes.length]
          assert.equal(e.note, a)
          assert.ok(e.s >= count * 4 * beat - 1e-8)
          assert.ok(
            Math.abs(t.frame(e.s).time - a.at) <= 1,
            JSON.stringify({
              bpm,
              speed,
              loop,
              count,
              i,
              a,
              frame: t.frame(e.s),
            }),
          )
        }
        const endBeat = beat * (size * 5000 + count * 4)
        const last = []
        t.between(endBeat - 0.0001, endBeat + 0.0001, (s, e) => last.push(e))
        assert.deepEqual(
          last.map((e) => e.click ?? e.note.s),
          [0, notes[0].s],
        )
        cases++
      }
for (const cfg of library) {
  const song = arrange(cfg)
  for (const a of song.attacks) {
    const heard = []
    plan(song, a.at, false, 1, 0).between(0, 0.001, (s, e) => {
      if (e.note) heard.push(e.note)
    })
    assert.deepEqual(heard, [a])
    for (const model of ['electric', 'acoustic']) {
      const entry = recordings[[model, a.s, Math.min(a.fret, 15)].join(':')]
      assert.ok(entry && fs.existsSync('sdk/audio/' + entry.file))
    }
  }
}
console.log(cases, 'beat grids and 5,000-loop boundaries passed')
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1390, height: 990 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/audio/*.mp3', (r) =>
    r.fulfill({ body: 'dummy', contentType: 'audio/mpeg' }),
  )
  await p.addInitScript(() => {
    window.traces = []
    window.mark = 0
    const param = () => ({
      setValueAtTime() {},
      exponentialRampToValueAtTime() {},
      linearRampToValueAtTime() {},
      setTargetAtTime() {},
    })
    const node = (type) => ({
      frequency: {},
      detune: {},
      gain: param(),
      connect() {},
      disconnect() {},
      start(when) {
        traces.push({
          type,
          when,
          freq: this.frequency.value,
          detune: this.detune.value,
        })
      },
      stop() {},
    })
    window.AudioContext = class {
      get currentTime() {
        return mark
      }
      resume() {
        return Promise.resolve()
      }
      createGain() {
        return node('gain')
      }
      createOscillator() {
        return node('click')
      }
      createBufferSource() {
        return node('note')
      }
      decodeAudioData() {
        return Promise.resolve({})
      }
    }
  })
  await p.goto(process.env.LAB_URL || 'http://127.0.0.1:52746/')
  await p.waitForFunction(() => !!window.lab)
  await p.selectOption('#book', '7')
  await p.click('#check')
  // It checks a whole book, which takes a slow machine longer than the usual wait.
  await p.waitForFunction(
    () => !document.querySelector('#summary').dataset.checking,
    null,
    { timeout: 120000 },
  )
  const summary = await p.locator('#summary').innerText()
  console.log(summary)
  assert.match(summary, /0 flagged. 0 fast shifts/)
  await p.fill('#tempo', '120')
  await p.press('#tempo', 'Enter')
  assert.match(await p.locator('#title').innerText(), /120 BPM/)
  await p.click('#loop')
  await p.locator('.barhead').nth(3).click()
  await p.selectOption('#count', '1')
  await p.click('#click')
  await p.click('#backing')
  assert.equal(await p.evaluate(() => traces.length), 0)
  await p.click('#play')
  await p.waitForFunction(() => traces.length > 0)
  for (let i = 0; i <= 8; i++) {
    if (i === 8) {
      await p.evaluate(() => {
        window.mark = 4.046
      })
      await p.waitForFunction(() => lab.time >= 7975)
      assert.deepEqual(
        await p.evaluate(() =>
          lab.instrument.updateAt(7981).strings.map((r) => r.fret),
        ),
        await p.evaluate(() => lab.song.bars[3].events[0].grip.set.frets),
      )
    }
    await p.evaluate((i) => {
      window.mark = i === 8 ? 4.05 : 0.012 + i * 0.5
    }, i)
    await p.waitForFunction(
      (i) => traces.filter((e) => e.type === 'click').length === i + 1,
      i,
    )
    await p.evaluate((i) => {
      window.mark = 0.067 + i * 0.5
    }, i)
    await p.waitForFunction(
      (i) =>
        document.querySelector('#beats .on')?.innerText === String((i % 4) + 1),
      i,
    )
    if (i < 4) assert.equal(await p.evaluate(() => lab.time), 6000)
    if (i === 4 && process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + '/practice.jpg',
        quality: 90,
      })
  }
  const logs = await p.evaluate(() => traces)
  const clicks = logs.filter((x) => x.type === 'click')
  assert.deepEqual(
    clicks.map((x) => x.freq),
    [1440, 960, 960, 960, 1440, 960, 960, 960, 1440],
  )
  const note = logs.find((x) => x.type === 'note')
  assert.equal(note.when, clicks[4].when)
  assert.ok(Number.isFinite(note.detune))
  await p.click('#play')
  const n = await p.evaluate(() => {
    mark += 4
    return traces.length
  })
  await p.waitForTimeout(120)
  assert.equal(await p.evaluate(() => traces.length), n)
  await p.click('#backing')
  await p.selectOption('#count', '0')
  await p.selectOption('#speed', '.5')
  await p.locator('.barhead').nth(3).click()
  await p.click('#play')
  await p.waitForFunction((n) => traces.length > n, n)
  await p.evaluate(() => {
    mark += 1.06
  })
  await p.waitForTimeout(120)
  assert.ok(
    (await p.evaluate((n) => traces.slice(n), n)).every(
      (x) => x.type === 'click',
    ),
  )
  await p.click('#play')
  await p.setViewportSize({ width: 390, height: 840 })
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390))
  assert.deepEqual(errors, [])
  console.log(
    'Silent test of count-in, optional guitar, accent, click alone, pause, mobile layout and looping passed',
  )
} finally {
  await browser.close()
}
