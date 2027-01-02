import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'

const site = await preview({
  configFile: false,
  preview: { port: 0, host: '127.0.0.1' },
})
const url =
  'http://127.0.0.1:' +
  site.httpServer.address().port +
  '/playground.html?flat=1'
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: 'chrome' }),
  })
  const page = await browser.newPage({ viewport: { width: 390, height: 840 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    window.clicks = []
    const begin = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (at) {
      window.clicks.push([this.frequency.value, at])
      return begin.call(this, at)
    }
    const start = AudioBufferSourceNode.prototype.start
    window.attacks = []
    AudioBufferSourceNode.prototype.start = function (at, ...args) {
      if (this.context instanceof AudioContext) window.attacks.push(at)
      return start.call(this, at, ...args)
    }
  })
  const items = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('fretroom.lessons')) ?? []).flatMap(
        (d) => d.items,
      ),
    )
  async function upload(name, text) {
    await page.locator('#setFile').setInputFiles({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(text),
    })
    await page.waitForFunction(
      () =>
        !document.querySelector('#musicDialog').open ||
        document.querySelector('#importError').textContent,
    )
  }
  async function opened() {
    assert.equal(await page.textContent('#importError'), '')
    await page.locator('#musicDialog').waitFor({ state: 'hidden' })
    await settled(page)
  }
  await page.goto(url)
  await settled(page)
  const collision = {
    title: 'Two notes',
    music: {
      kind: 'events',
      correct: true,
      events: [
        {
          notes: [
            { pitch: 'E4', string: 1, fret: 0 },
            { pitch: 'G4', string: 1, fret: 3 },
          ],
        },
      ],
    },
    importInfo: { acceptedAt: 1 },
  }
  await upload('conflict.json', JSON.stringify(collision))
  assert.match(
    await page.textContent('#importError'),
    /string 1, fret 0 → string 2, fret 5/,
  )
  assert.deepEqual(await items(), [])
  await page.keyboard.press('Escape')
  assert.deepEqual(await items(), [])
  await upload('conflict.json', JSON.stringify(collision))
  await page.click('#approvePosition')
  await page.locator('#musicDialog').waitFor({ state: 'hidden' })
  await settled(page)
  const [pair] = await items()
  assert.equal(pair.music.correct, undefined)
  assert.equal(pair.music.events[0].notes[0].string, 2)
  assert.equal(pair.importInfo.decisions.length, 1)
  assert.ok(pair.importInfo.acceptedAt > 1)
  assert.ok(await page.isHidden('#interpretation'))
  const raw =
    'Title: Pulse\r\nBPM: 120\r\nMeter: 3/4\r\n' +
    [...'eBGDAE']
      .map((s, i) => s + '|' + (i ? '--------' : '0--2--3-') + '|')
      .join('\r\n') +
    '\r\n'
  await upload('test.tab', raw)
  await opened()
  assert.match(
    await page.textContent('#estimate'),
    /Rhythm estimated · 120 BPM/,
  )
  assert.equal(await page.evaluate(() => player.duration()), 1500)
  await page.click('#adjustMusic')
  assert.ok(
    await page
      .locator('#musicAdjust')
      .evaluate((d) => d.scrollWidth <= d.clientWidth),
  )
  const download = page.waitForEvent('download')
  await page.click('#originalFile')
  assert.equal(readFileSync(await (await download).path(), 'utf8'), raw)
  await page.fill('#adjustBpm', '150')
  await page.selectOption('#adjustRhythm', 'quarter')
  await page.click('#saveInterpretation')
  await page.locator('#musicAdjust').waitFor({ state: 'hidden' })
  await settled(page)
  assert.ok(await page.isHidden('#interpretation'))
  await page.reload()
  await settled(page)
  assert.deepEqual(
    (await items()).find((p) => p.id === pair.id).importInfo,
    pair.importInfo,
  )
  assert.equal(await page.evaluate(() => player.duration()), 1200)
  assert.equal((await items()).find((p) => p.title === 'Pulse').music.bpm, 150)
  await page.evaluate(() => {
    for (const id of ['clickBeat', 'countIn']) {
      const el = document.getElementById(id)
      if (!el.checked) el.click()
    }
    if (document.querySelector('#loop').checked)
      document.querySelector('#loop').click()
    window.clicks = []
    window.attacks = []
  })
  await page.click('#play')
  await page.waitForFunction(() => clicks.length >= 6 && attacks.length > 0)
  const { clicks, attacks } = await page.evaluate(() => ({ clicks, attacks }))
  assert.deepEqual(
    clicks.slice(0, 6).map((c) => c[0]),
    [1150, 780, 780, 1150, 780, 780],
  )
  for (const [i, c] of clicks.slice(0, 6).entries())
    assert.ok(Math.abs(c[1] - clicks[0][1] - i * 0.4) < 0.0005)
  assert.ok(
    attacks.some((t) => Math.abs(t - clicks[3][1]) < 0.01),
    JSON.stringify({ attacks, clicks }),
  )
  const sheet =
    'Title: Practice\nBPM: 90\n[Verse]\nC G Am F\n[Chorus]\nDm | G | C'
  await page.evaluate((text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    document.body.dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, sheet)
  assert.equal(await page.inputValue('#reply'), sheet)
  await page.click('#readMusic')
  await opened()
  assert.equal(
    (await items()).find((p) => p.title === 'Practice').music.sections.length,
    2,
  )
  await page.click('#adjustMusic')
  assert.equal(await page.inputValue('#adjustLengths'), '4 4 4 4')
  await page.fill('#adjustLengths', '2 2 2 2')
  await page.click('#saveInterpretation')
  await page.locator('#musicAdjust').waitFor({ state: 'hidden' })
  await settled(page)
  await page.click('#adjustMusic')
  assert.equal(await page.inputValue('#adjustSection'), '1')
  assert.equal(await page.inputValue('#adjustLengths'), '4 4 4')
  await page.fill('#adjustLengths', '1 1 2')
  await page.click('#saveInterpretation')
  await page.locator('#musicAdjust').waitFor({ state: 'hidden' })
  await settled(page)
  assert.ok(await page.isHidden('#interpretation'))
  assert.ok(
    Math.abs((await page.evaluate(() => player.duration())) - 8000) < 1e-6,
  )
  // Identical labels must not merge the passages. Loop just the 6/8 bar
  // after changing speed, then compare the count, first downbeat and wrap.
  const measure = (meter, bpm, string) => ({
    name: 'Verse',
    music: {
      kind: 'events',
      meter,
      beatUnit: 4,
      bpm,
      events: [{ notes: [{ string, fret: 0 }], duration: 3 }],
    },
  })
  await upload(
    'Meters.json',
    JSON.stringify({
      kind: 'song',
      sections: [measure([3, 4], 90, 6), measure([6, 8], 120, 5)],
    }),
  )
  await opened()
  await page.evaluate(() => player.pause())
  assert.equal(await page.getAttribute('#lastBar', 'max'), '2')
  await page.click('#range')
  await page.fill('#firstBar', '2')
  await page.fill('#lastBar', '2')
  await page.click('#loopBars')
  await page.locator('#bpm').fill('72')
  await page.locator('#bpm').press('Enter')
  await page.waitForFunction(() => player.state.pace === 60)
  await page.evaluate(() => {
    for (const id of ['countIn', 'clickBeat']) {
      const e = document.getElementById(id)
      if (!e.checked) e.click()
    }
    window.clicks = []
    window.attacks = []
  })
  await page.click('#play')
  await page.waitForFunction(() => clicks.length >= 13)
  const compound = await page.evaluate(() => ({ clicks, attacks }))
  for (const [i, [pitch, at]] of compound.clicks.slice(0, 13).entries()) {
    assert.equal(pitch, i % 6 ? 780 : 1150)
    assert.ok(Math.abs(at - compound.clicks[0][1] - (i * 2.5) / 6) < 0.0005)
  }
  assert.ok(
    compound.attacks.some((t) => Math.abs(t - compound.clicks[6][1]) < 0.01),
  )
  await page.evaluate(() => player.pause())
  assert.deepEqual(errors, [])
  console.log(
    'PASS correction approval and cancellation, source bytes, estimates, adjustments, reload, 3/4, 6/8 at 60%, clicks and chords',
  )
} finally {
  await browser?.close()
  await site.close()
}
