import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'
import { bare, mxl, multiple, gp } from './reader-samples.mjs'
const site = await preview({
  configFile: false,
  preview: { port: 0, host: '127.0.0.1' },
})
const origin = 'http://127.0.0.1:' + site.httpServer.address().port
const browser = await chromium.launch(
  process.env.CHROME
    ? { executablePath: process.env.CHROME }
    : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const remote = [],
    errors = [],
    downloads = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (req) => {
    const u = new URL(req.url())
    if (u.protocol.startsWith('http') && u.origin !== origin)
      remote.push(u.origin)
    if (/reader\.js/.test(u.pathname)) downloads.push(u.pathname)
  })
  await page.goto(origin + '/playground.html?flat=1')
  await settled(page)
  assert.equal(downloads.length, 0)
  const pieces = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem('fretroom.lessons') || '[]').flatMap(
        (s) => s.items,
      ),
    )
  const file = async (name, source) => {
    await page.locator('#setFile').setInputFiles({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(source),
    })
    await page.waitForFunction(
      () =>
        !document.querySelector('#musicDialog').open ||
        document.querySelector('#importError').textContent ||
        !document.querySelector('#choosePart').hidden,
    )
  }
  const originalCount = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('fretroom.originals', 1)
          req.onerror = () => reject(req.error)
          req.onsuccess = () => {
            const db = req.result
            const count = db.transaction('files').objectStore('files').count()
            count.onsuccess = () => resolve(count.result)
            count.onerror = () => reject(count.error)
            db.close()
          }
        }),
    )
  for (const [name, source, format] of [
    ['Position.musicxml', bare, 'MusicXML'],
    ['Packed.mxl', mxl, 'MusicXML'],
    ['Tracks.mid', multiple, 'MIDI'],
    ['Position.gp', gp, 'Guitar Pro'],
    ['Legacy.gp5', readFileSync('tools/fixtures/test.gp5'), 'Guitar Pro'],
  ]) {
    const before = await pieces()
    await file(name, source)
    assert.equal(await page.textContent('#importError'), '')
    if (format === 'MIDI') {
      assert.deepEqual(await pieces(), before)
      assert.equal(await page.inputValue('#scorePart'), '1')
      await page.click('#openPart')
    }
    await page.locator('#musicDialog').waitFor({ state: 'hidden' })
    await settled(page)
    const piece = (await pieces()).find(
      (x) =>
        !before.some(
          (y) => y.importInfo?.sourceKey === x.importInfo?.sourceKey,
        ),
    )
    assert.equal(piece.importInfo.format, format)
    assert.equal(piece.music.events.length, 2)
    assert.equal(piece.music.bpm, name.endsWith('.gp5') ? 90 : 80)
    if (format === 'MIDI') {
      assert.match(await page.textContent('#estimate'), /positions inferred/)
      await page.click('#adjustMusic')
      const download = page.waitForEvent('download')
      await page.click('#originalFile')
      assert.deepEqual(
        readFileSync(await (await download).path()),
        Buffer.from(source),
      )
      await page.keyboard.press('Escape')
    } else {
      assert.deepEqual(
        piece.music.events.map((e) => [e.notes[0].string, e.notes[0].fret]),
        [
          [2, 5],
          [1, 0],
        ],
      )
      if (!name.endsWith('.gp5'))
        assert.equal(piece.music.events[0].notes[0].finger, 2)
    }
    assert.equal(downloads.includes('/gp-reader.js'), format === 'Guitar Pro')
    await page.evaluate(() => player.pause())
    await page.click('#play')
    await page.waitForFunction(() => player.time() > 300)
    await page.evaluate(() => player.pause())
    await page.reload()
    await settled(page)
    assert.deepEqual(
      await page.evaluate(() => player.state.fields.music),
      piece.music,
    )
    console.log('PASS local import, play and reopen', name)
  }
  // Different comments don't change the notes. Keep both source documents.
  // Reopening the second must match it even when it isn't the first match.
  const count = await originalCount()
  const second = bare.replace(
    '</score-partwise>',
    '<!-- Another edition --></score-partwise>',
  )
  for (const text of [second, second, bare]) {
    await file('Position.musicxml', text)
    await page.locator('#musicDialog').waitFor({ state: 'hidden' })
    await settled(page)
    assert.equal(await originalCount(), count + 1)
  }
  const before = await pieces()
  await file(
    'unsafe.xml',
    '<!DOCTYPE score-partwise [<!ENTITY e "test">]><score-partwise/>',
  )
  assert.match(await page.textContent('#importError'), /entities/)
  assert.deepEqual(await pieces(), before)
  await page.keyboard.press('Escape')
  await file('tracks.mid', multiple)
  await page.keyboard.press('Escape')
  assert.deepEqual(await pieces(), before)
  // Cancel while the worker is still importing the reader code.
  let unblock
  const blocked = new Promise((resolve) => {
    unblock = resolve
  })
  const requested = page.waitForRequest(/\/score-reader\.js/)
  await page.route('**/score-reader.js*', async (route) => {
    await blocked
    await route.abort().catch(() => {})
  })
  await page.locator('#setFile').setInputFiles({
    name: 'Cancel.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(bare),
  })
  await requested
  await page.keyboard.press('Escape')
  unblock()
  await page.locator('#musicDialog').waitFor({ state: 'hidden' })
  await page.unrouteAll({ behavior: 'wait' })
  assert.equal(await originalCount(), count + 1)
  assert.deepEqual(await pieces(), before)
  assert.deepEqual(remote, [])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await site.close()
}
