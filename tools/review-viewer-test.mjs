import { reviewRoom } from './review-realism.mjs'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { monitorOutput } from './lesson-metrics.mjs'
import { once } from 'node:events'
import { sameWrittenMusic } from './review-score.mjs'

const original = {
  duration: 1000 / 3,
  events: [
    {
      at: 0,
      duration: 1000 / 3,
      notes: [{ string: 2, fret: 5, midi: 64 }],
      input: { notes: [{ finger: 2 }] },
      root: 'C',
    },
  ],
}
const updated = structuredClone(original)
Object.assign(updated.events[0], {
  duration: 1000 - 2000 / 3,
  declaredRoot: 'C',
  generated: false,
  sectionId: '0',
  occurrence: 0,
})
assert.ok(sameWrittenMusic(original, updated))
for (const change of [
  (e) => (e.duration += 0.001),
  (e) => (e.at += 0.001),
  (e) => e.notes[0].fret++,
  (e) => e.input.notes[0].finger++,
  (e) => (e.notes[0].technique = 'dead'),
]) {
  const changed = structuredClone(updated)
  change(changed.events[0])
  assert.ok(!sameWrittenMusic(original, changed))
}
const server = reviewRoom().listen(0, '127.0.0.1')
await once(server, 'listening')
const url = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch(
  process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' },
)
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 180))
  })
  page.on('request', (r) => {
    if (
      !r.url().startsWith(url) &&
      !r.url().startsWith('blob:') &&
      !r.url().startsWith('data:')
    )
      errors.push('External request')
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  await page.goto(url + '/?flat')
  const load = async () => {
    await page.click('#load')
    await page.waitForFunction(
      () => !document.querySelector('#load').disabled,
      null,
      { timeout: 90000 },
    )
    console.log(await page.textContent('#status'), errors)
    assert.ok(await page.isEnabled('#play'))
  }
  await load()
  await page.click('#step')
  const time = async () => Number(await page.inputValue('#timeline'))
  assert.ok(Math.abs((await time()) - 1000 / 30) < 0.01)
  await page.click('#back')
  assert.equal(await time(), 0)
  await page.selectOption('#view', 'pick')
  await page.click('#play')
  await page.waitForFunction(
    () => +document.querySelector('#timeline').value > 50,
  )
  await page.click('#play')
  await page.selectOption('#baseline', 'original')
  // Unmarked TAB with a pinch and two single notes. The old SDK swaps
  // between fingers and a pick. Never impose either solution on the other.
  await page.setInputFiles('#tab', {
    name: 'pinch.tab',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      [
        'e|0---2-|',
        'B|--1---|',
        'G|------|',
        'D|------|',
        'A|------|',
        'E|0-----|',
      ].join('\n'),
    ),
  })
  await load()
  assert.match(await page.textContent('#status'), /Estimated rhythm/)
  assert.match(await page.textContent('#status'), /different finger choices/)
  await page.selectOption('#focus', 'changed')
  await page.click('#nextNote')
  assert.equal(await time(), 300)
  assert.match(await page.textContent('#baseNotes'), /pick/)
  assert.doesNotMatch(await page.textContent('#nextNotes'), /pick/)
  await page.selectOption('#focus', 'repeated')
  assert.equal(await page.textContent('#matches'), '0 matching')
  assert.ok(await page.isDisabled('#prevNote'))
  assert.ok(await page.isDisabled('#nextNote'))
  await page.selectOption('#focus', 'all')
  await page.click('#prevNote')
  assert.equal(await time(), 0)
  assert.ok(await page.isDisabled('#prevNote'))
  // The bass note can keep the two treble strings planted even though
  // only the bass sounds. Inspect the attack before and after as well.
  const pair = [
    { string: 1, fret: 2 },
    { string: 2, fret: 2 },
  ]
  const bass = { string: 6, fret: 2 }
  const third = { string: 3, fret: 4 }
  const grips = [
    [...pair, bass, third],
    [...pair, third],
    [bass],
    [...pair, { string: 3, fret: 3 }],
    [{ string: 1, fret: 0 }],
  ]
  await page.setInputFiles('#tab', {
    name: 'moving-bass.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        kind: 'events',
        instrument: 'acoustic',
        style: 'fingerstyle',
        timebase: 'ms',
        events: grips.map((notes, i) => ({
          at: i * 290,
          duration: 290,
          notes,
        })),
      }),
    ),
  })
  await load()
  assert.match(await page.textContent('#nextNotes'), /barre at fret 2/)
  await page.selectOption('#focus', 'support')
  assert.equal(await page.textContent('#matches'), '3 matching')
  await page.click('#nextNote')
  assert.equal(await time(), 290)
  await page.click('#nextNote')
  assert.equal(await time(), 580)
  assert.match(await page.textContent('#nextNotes'), /silent index on 2, 1/)
  assert.doesNotMatch(await page.textContent('#baseNotes'), /silent index/)
  await page.selectOption('#focus', 'changed')
  await page.click('#nextNote')
  assert.equal(await time(), 870)
  await page.selectOption('#focus', 'all')
  await page.click('#nextNote')
  assert.equal(await time(), 1160)
  await page.selectOption('#focus', 'repeated')
  assert.ok(await page.isDisabled('#nextNote'))
  await page.click('#prevNote')
  assert.equal(await time(), 870)
  await page.setInputFiles('#tab', {
    name: 'separate.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        kind: 'tab',
        instrument: 'acoustic',
        events: [
          {
            notes: [
              { string: 1, fret: 2, finger: 2 },
              { string: 2, fret: 2, finger: 1 },
              { string: 3, fret: 4, finger: 4 },
            ],
          },
        ],
      }),
    ),
  })
  await load()
  assert.equal(await page.textContent('#matches'), '1 matching')
  for (const id of ['baseNotes', 'nextNotes'])
    assert.match(await page.textContent('#' + id), /separate fingers at fret 2/)
  await page.selectOption('#focus', 'changed')
  assert.equal(await page.textContent('#matches'), '0 matching')
  await page.selectOption('#focus', 'all')
  await page.setInputFiles('#tab', {
    name: 'exercise.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        kind: 'tab',
        instrument: 'electric',
        events: [{ notes: [{ string: 2, fret: 0, player: 'middle' }] }],
      }),
    ),
  })
  await load()
  assert.match(await page.textContent('#baseName'), /original 3.15.5/)
  assert.equal(await page.inputValue('#kind'), 'electric')
  // A silent calibration clip with a known frame rate. The clock test
  // does not use a guitarist or count toward the four performances.
  const clip = execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=160x90:rate=30:duration=2',
    '-c:v',
    'libvpx',
    '-threads',
    '1',
    '-f',
    'webm',
    'pipe:1',
  ])
  await page.setInputFiles('#film', {
    name: 'clock.webm',
    mimeType: 'video/webm',
    buffer: clip,
  })
  await page.waitForFunction(
    () => document.querySelector('video').readyState >= 2,
  )
  await page.fill('#offset', '250')
  await page.click('#step')
  const videoTime = await page.evaluate(
    () => document.querySelector('video').currentTime * 1000,
  )
  assert.ok(Math.abs(videoTime - (await time()) - 250) < 1)
  await page.selectOption('#listen', 'video')
  await page.click('#play')
  await page.waitForFunction(
    () => +document.querySelector('#timeline').value > 100,
  )
  await page.evaluate(monitorOutput)
  const sample = await page.evaluate(async () => {
    const audio = new AudioContext()
    const master = audio.createGain()
    master.gain.value = 0
    master.connect(audio.destination)
    const input = audio.createConstantSource()
    input.connect(master)
    input.start()
    await audio.resume()
    await window.measureOutput('reset')
    await new Promise((resolve) => setTimeout(resolve, 150))
    const [meter, again] = await Promise.all([
      window.measureOutput('read'),
      window.measureOutput('read'),
    ])
    if (!(again.audioSeconds >= meter.audioSeconds && window.outputTime() > 0))
      throw Error('Overlapping output samples returned out of order')
    await audio.close()
    return meter
  })
  assert.equal(sample.interruptions, 1)
  assert.ok(sample.silentMs >= 20)
  assert.ok(sample.meterSpanSeconds >= 0.02)
  console.log('PASS video offset, clock and silent-output detection', sample)
  assert.equal((await fetch(url + '/package.json')).status, 404)
  assert.deepEqual(errors, [])
  console.log(
    'PASS local comparison, stepping, generated sound and alternate baseline',
  )
} finally {
  await browser.close()
  server.close()
}
