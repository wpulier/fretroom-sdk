// Exercise the default downloadable player, including the edit and save path.
// All TABs are generated drills. No benchmark recording enters this test.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'

const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: ['--mute-audio', '--disable-webgl'],
})
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== 'http://127.0.0.1') return route.abort()
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<div style="width:720px;height:360px" id="guitar"></div>',
      })
    if (!url.pathname.startsWith('/sdk/')) return route.abort()
    return route.fulfill({ path: resolve('dist', url.pathname.slice(1)) })
  })
  await page.goto('http://127.0.0.1/')
  const play = await page.evaluate(async () => {
    const { createGuitar } = await import('/sdk/guitar.js')
    const g = await createGuitar(document.querySelector('#guitar'), {
      audio: true,
      renderer: '2d',
      assets: '/sdk/',
      loading: 'auto',
    })
    const prepare = async (music) => {
      const out = await g.prepare(music)
      if (!out.ok) throw Error(JSON.stringify(out.issues))
      return out.player
    }
    const attacks = (song) =>
      song.timeline.actions.flatMap((row) =>
        row.strikes.map((s) => [
          s.string,
          s.at,
          s.end,
          s.type,
          s.midi,
          s.velocity,
        ]),
      )
    const measures = []
    for (const bpm of [120, 200]) {
      const music = {
        kind: 'textTab',
        bpm,
        instrument: 'electric',
        style: 'pick',
        text: [
          'e|-5-7-5-8-5-|',
          ...['B', 'G', 'D', 'A', 'E'].map((s) => s + '|-----------|'),
        ].join('\n'),
      }
      const song = await prepare(music)
      const first = attacks(song)
      const copy = await prepare(song.exportMusic())
      const saved = attacks(copy)
      song.show({ hands: 'fret', labels: 'interval' })
      song.loop([0, song.duration])
      song.speed(0.6)
      const pcm = await song.renderAudio(0, song.duration, 0.6)
      const e = song.arrangement.events[3]
      const revision = await song.edit(e.id, { velocity: 0.38 })
      const edited = attacks(song)
      measures.push({
        bpm,
        first,
        saved,
        edited,
        revision,
        peak: pcm
          .getChannelData(0)
          .reduce((a, b) => Math.max(a, Math.abs(b)), 0),
      })
    }
    g.destroy()
    return measures
  })
  for (const { bpm, first, saved, edited, revision, peak } of play) {
    assert.equal(first.length, 5)
    assert.ok(first[1][1] > 30000 / bpm)
    assert.equal(first[1][3], bpm === 200 ? 'hammer' : 'pluck')
    assert.ok(peak > 0.002 && peak < 1)
    assert.ok(revision.ok, JSON.stringify(revision))
    assert.deepEqual(first, saved)
    assert.deepEqual(
      edited.map((a) => a[1]),
      first.map((a) => a[1]),
    )
    assert.equal(edited[3][5], 0.38)
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS packaged first play, expressive timing, saved TAB, 60% rendering and live velocity edit',
  )
} finally {
  await browser.close()
}
