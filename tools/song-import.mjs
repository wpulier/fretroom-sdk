// A whole song through the ordinary guest import, with no programmed grips,
// player choices or camera cues. Keep this separate from human comparisons.
import { chromium } from 'playwright'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { songs } from '../examples/songs/songs.js'
import { settled } from './on-page.mjs'

// Strip an existing full arrangement to printed strings and frets. The only
// performance information retained is the original notated meter and tempo.
const song = songs.find((s) => s.id === 'romance')
const events = []
let frets
for (const c of song.cues) {
  // The exercise includes a return to the downbeat for looping.
  if (c.at >= song.duration) break
  if (c.set?.frets) frets = c.set.frets
  if (!c.actions?.length) continue
  const column = Array(6).fill('-')
  for (const action of c.actions) {
    assert.equal(action.type, 'pluck')
    column[action.string - 1] = String(frets[6 - action.string])
  }
  events.push({ at: c.at, column })
}
assert.equal(events.length, 144)
const systems = []
for (let i = 0; i < events.length; i += 18) {
  const bars = events.slice(i, i + 18)
  systems.push(
    [...'eBGDAE']
      .map(
        (name, s) =>
          name +
          '|' +
          bars.map((e) => e.column[s].padEnd(3, '-')).join('') +
          '|',
      )
      .join('\n'),
  )
}
const text = systems.join('\n\n')
const raw = { kind: 'textTab', text }
// An unmeasured fingerstyle import may lean into or hold back an
// offbeat. Derive the expected contact times from the printed drill,
// independently of both the planner and the audio scheduler.
const open = [64, 59, 55, 50, 45, 40]
const pitches = events.map(({ column }) =>
  column.flatMap((fret, s) => (fret === '-' ? [] : [open[s] + Number(fret)])),
)
const estimates = pitches.map(([pitch], i) => {
  const grid = i * 300
  if (
    i % 2 === 0 ||
    i + 1 === pitches.length ||
    pitches.slice(i - 1, i + 2).some((notes) => notes.length !== 1) ||
    (events[i].column.slice(0, 3).every((n) => n === '-') && pitch < 54)
  )
    return grid
  return grid + Math.sign(pitch - pitches[i + 1][0]) * 5.4
})
const timed = {
  ...raw,
  bpm: song.bpm,
  meter: [3, 4],
  subdivision: 1 / 3,
  instrument: song.guitar,
}
const site = await preview({
  configFile: false,
  build: { outDir: resolve(process.argv[2] ?? 'dist') },
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + site.httpServer.address().port
const gl = process.env.RENDERER === 'webgl'
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME
      ? { executablePath: process.env.CHROME }
      : { channel: 'chrome' }),
    args: [
      '--mute-audio',
      ...(process.env.SOFTWARE_GL ? ['--enable-unsafe-swiftshader'] : []),
    ],
  })
  for (const music of [timed, raw]) {
    const plain = music === raw
    const input = plain ? text : JSON.stringify({ title: song.title, music })
    const times = plain ? estimates : events.map((e) => e.at)
    const expected = events.flatMap(({ column }, i) =>
      column.flatMap((n) => (n === '-' ? [] : [times[i]])),
    )
    const page = await browser.newPage({
      viewport: { width: 780, height: 600 },
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      const u = new URL(route.request().url())
      if (u.protocol.startsWith('http') && u.origin !== origin) {
        errors.push('Off-origin request')
        return route.abort()
      }
      return route.continue()
    })
    page.setDefaultTimeout(gl ? 300000 : 90000)
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start
      const render = OfflineAudioContext.prototype.startRendering
      const pending = new WeakMap()
      const rendered = new WeakMap()
      window.attacks = []
      window.outputStarts = []
      // Attribute an offline graph to playback only when its exact buffer
      // reaches a live source. Discard unused previews and warm-ups.
      OfflineAudioContext.prototype.startRendering = async function () {
        const buffer = await render.call(this)
        rendered.set(buffer, pending.get(this) ?? [])
        return buffer
      }
      AudioBufferSourceNode.prototype.start = function (...args) {
        const entry = [args[0], this.context.currentTime]
        const result = start.apply(this, args)
        if (this.context instanceof OfflineAudioContext) {
          if (!pending.has(this.context)) pending.set(this.context, [])
          pending.get(this.context).push(entry)
        } else {
          const score = rendered.get(this.buffer)
          window.outputStarts.push({
            buffered: !!score,
            length: this.buffer.duration,
            loop: this.loop,
            offset: args[1] ?? 0,
            late: entry[0] < entry[1],
          })
          if (score) window.attacks.push(...score)
          else window.attacks.push(entry)
        }
        return result
      }
    })
    await page.goto(origin + '/playground.html?' + (gl ? 'gl=1' : 'flat=1'))
    await settled(page)
    await page.locator('#setFile').setInputFiles({
      name: song.title + (plain ? '.tab' : '.json'),
      mimeType: plain ? 'text/plain' : 'application/json',
      buffer: Buffer.from(input),
    })
    await page.waitForFunction(
      () =>
        player.state.key === 'music' ||
        document.querySelector('#importError').textContent.trim(),
    )
    assert.equal((await page.textContent('#importError')).trim(), '')
    await settled(page)
    const result = await page.evaluate(() => {
      const saved = JSON.parse(
        localStorage.getItem('fretroom.lessons'),
      ).flatMap((l) => l.items)
      return {
        active: player.state.fields.music,
        saved: saved.map((i) => i.music),
        duration: player.duration(),
        style: player.state.style,
        backend: document.querySelector('#version').textContent,
      }
    })
    assert.deepEqual(result.active, music)
    assert.deepEqual(result.saved, [music])
    assert.equal(result.style, 'fingerstyle')
    if (gl) assert.match(result.backend, /WebGL/i)
    const duration = plain ? events.length * 300 : song.duration
    assert.ok(Math.abs(result.duration - duration) < 0.51)
    if (await page.isChecked('#loop')) await page.click('#loop')
    await page.click('#play')
    await page.waitForFunction(() => player.time() > 0)
    await page.waitForFunction(() => player.time() >= player.duration() - 1)
    const { starts, outputs } = await page.evaluate(() => ({
      starts: window.attacks,
      outputs: window.outputStarts,
    }))
    const buffered = outputs.some((entry) => entry.buffered)
    if (buffered) {
      assert.equal(outputs.length, 1)
      assert.equal(outputs[0].offset, 0)
      assert.ok(!outputs[0].loop && !outputs[0].late)
      assert.ok(Math.abs(outputs[0].length * 1000 - duration) < 0.51)
    }
    assert.equal(starts.length, expected.length)
    const slip = Math.max(
      ...starts.map(([when], i) =>
        Math.abs((when - starts[0][0]) * 1000 - expected[i]),
      ),
    )
    const late = starts.filter(([when, now]) => now > when).length
    console.log(
      JSON.stringify({
        plain,
        backend: result.backend,
        columns: events.length,
        attacks: starts.length,
        buffered,
        liveStarts: outputs.length,
        duration,
        slip,
        late,
      }),
    )
    assert.equal(late, 0, 'late Web Audio starts')
    assert.ok(slip <= 0.51, 'scheduled note slipped from its expected attack')
    assert.deepEqual(errors, [])
    await page.reload()
    await settled(page)
    await page.waitForFunction(() => player.state.key === 'music')
    assert.deepEqual(
      await page.evaluate(() => player.state.fields.music),
      music,
    )
    // Inspect the reopened performance only after watching the untouched
    // take. A correctly timed sample can still have the wrong string pose.
    const contact = await page.evaluate(
      ({ columns, times }) => {
        const rows = []
        for (const [i, column] of columns.entries()) {
          player.seek(times[i])
          const strings = player.strings()
          for (const [j, symbol] of column.entries()) {
            if (symbol === '-') continue
            const s = strings.find((r) => r.string === j + 1)
            rows.push({
              column: i + 1,
              string: s.string,
              written: Number(symbol),
              fret: s.fret,
              finger: s.finger,
              contact: s.contact,
              hz: s.hz,
              draw: Math.hypot(...s.pick.map((x, k) => x - s.pickRest[k])),
            })
          }
        }
        return rows
      },
      { columns: events.map((e) => e.column), times },
    )
    assert.equal(contact.length, expected.length)
    for (const row of contact) {
      const id = JSON.stringify(row)
      const midi = open[row.string - 1] + row.written
      assert.equal(row.fret, row.written, id)
      assert.equal(row.contact, row.written ? 'pressed' : 'free', id)
      assert.equal(!!row.finger, !!row.written, id)
      assert.ok(Math.abs(69 + 12 * Math.log2(row.hz / 440) - midi) < 0.001, id)
      assert.ok(row.draw > 0, id)
    }
    console.log('Reopened', plain ? 'plain' : 'timed', 'TAB', {
      pressed: contact.filter((r) => r.finger).length,
      open: contact.filter((r) => !r.finger).length,
      minDrawMm: Math.min(...contact.map((r) => r.draw)),
    })
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser?.close()
  await site.close()
}
