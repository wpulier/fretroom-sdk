// The Playground as somebody uses it to practise: what is on when it opens, the sheet under
// the guitar, and lessons of their own.
// ONLY='text|text' picks checks by name, SHOW=1 says how long each of them takes.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { catalog, ways } from '../dist/pieces.js'
import { songs } from '../dist/songs.js'
import { invitation } from '../site/ask.js'
import * as on from './on-page.mjs'

const server = await preview({
  configFile: false,
  logLevel: 'error',
  build: { outDir: 'dist' },
  preview: { port: 0, host: '127.0.0.1' },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/'
const browser = await chromium.launch({
  channel: process.env.CHROME ? undefined : 'chrome', executablePath: process.env.CHROME,
  args: process.env.FLAT ? ['--mute-audio','--disable-webgl','--disable-features=WebGPU'] : process.env.SOFTWARE_GL ? ['--mute-audio','--enable-unsafe-swiftshader','--disable-features=WebGPU'] : ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
// The local server with lessons in a folder of its own.
async function serve(lessons) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fretroom-')))
  const path = (id) => join(folder, id + '.json')
  const local = {
    read: (id) => JSON.parse(readFileSync(path(id), 'utf8')),
    has: (id) => existsSync(path(id)),
    write: (id, lesson) => writeFileSync(path(id), JSON.stringify(lesson)),
  }
  for (const [id, lesson] of Object.entries(lessons)) local.write(id, lesson)
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  probe.close()
  const at = `http://127.0.0.1:${port}/`
  let process
  async function start() {
    const ours = ['--page', 'dist', '--lessons', folder, '--port', port]
    process = spawn('python3', ['starter/start.py', ...ours], {
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [said] = await once(process.stdout.setEncoding('utf8'), 'data')
    assert.ok(said.includes(at + 'playground.html'), said)
  }
  await start()
  return {
    ...local,
    url: at,
    folder,
    start,
    async stop() {
      process.kill()
      await once(process, 'exit')
    },
    // As much of a file as an agent has written by now.
    part: (id, text) => writeFileSync(path(id), text),
    close() {
      process.kill()
      // It may be writing a last file.
      rmSync(folder, { recursive: true, maxRetries: 5 })
    },
  }
}
// A lick in three speeds, to tell apart what became of it.
const lick = (id, bpm, more) => ({
  ...{ id, title: 'Lick ' + id.toUpperCase(), play: 'tab', way: 'pick', bpm },
  ...{ guitar: 'acoustic', ...more },
  tab: [...'eBGDAE'].map((s) => `${s}|${s === 'B' ? '5-6-8-' : '------'}|`),
})
const licks = (...bpm) => ({
  name: 'Licks',
  created: 1,
  items: bpm.flatMap((n, i) => (n ? [lick('abcd'[i], n)] : [])),
})
const speeds = (lesson) =>
  lesson.items.map((x) => x.id + ' ' + x.bpm).join(', ')
async function open(
  query = 'play=moonrise',
  { width = 1440, height = 860, at = url, hasTouch = false } = {},
) {
  const context = await browser.newContext({
    ...{ viewport: { width, height }, hasTouch, isMobile: hasTouch },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(process.env.SOFTWARE_GL ? 180_000 : 20_000)
  page.errors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  await page.goto(at + 'playground.html?' + query)
  await on.settled(page)
  // The panel that asks what to add. In an empty lesson it is there already.
  const more = async (what) => {
    if (await page.isHidden('#adder')) {
      if (await page.isVisible('#fillLesson')) {
        await page.click('#choose')
        await page.getByText('Write TAB or pick an example', { exact: true }).click()
      } else await page.click('#list .more')
    }
    if (what) await page.click(`#adder [data-add=${what}]`)
  }
  return Object.assign(page, {
    openAdder: more,
    settled: () => on.settled(page),
    choose: (id, how) => on.choose(page, id, how),
    title: () => page.textContent('#title'),
    box: (selector) => page.locator(selector).boundingBox(),
    kept: () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem('fretroom.lessons') ?? '[]'),
      ),
    // A lesson as an agent has written it.
    keep: (items) =>
      page.evaluate(
        (items) =>
          localStorage.setItem(
            'fretroom.lessons',
            JSON.stringify([
              { id: 'l', name: 'Written', created: 1, rev: '1', items },
            ]),
          ),
        items,
      ),
    async lessonAt(id) {
      await page.goto(url + 'playground.html?lesson=l&item=' + id)
      await on.settled(page)
    },
    folderNames: () => page.locator('#pieceRows .folderHeading .label').allTextContents(),
    async expandFolder(id) {
      if (await page.isVisible('#library')) await page.click('#library')
      const head = page.locator('.folderHeading .category' + (id ? '[data-file="' + id + '"]' : '')).first()
      if (await head.getAttribute('aria-expanded') !== 'true') await head.click()
    },
    async openFolder(id) {
      await this.expandFolder(id)
      await page.locator('.folderBody .piece').first().click()
    },
    async deleteFolder() {
      page.once('dialog', (d) => d.accept())
      await page.selectOption('.folderActions', 'delete')
    },
    rows: () => page.locator('#list .piece > span').allTextContents(),
    // What `Copy` in a lesson puts on the clipboard.
    async copied(words) {
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text) => (window.copied = text)
      })
      const repair = await page.isVisible('#list .agent')
      if (!repair) await more('agent')
      if (words) await page.fill('#adder textarea', words)
      await page.click(repair ? '#list .agent button' : '#adder .agent button')
      const copied = await page.evaluate(() => window.copied)
      if (!repair) await page.click('#adder .back')
      if (await page.isVisible('#list .more'))
        await page.keyboard.press('Escape')
      return copied
    },
    // The numbers that stand on the strings while somebody writes, from the left.
    written: () =>
      page.$$eval('#written [data-note]', (all) =>
        all
          .map((g) => [
            ...[g.getBoundingClientRect(), g.textContent].map((x) => x.x ?? x),
          ])
          .sort((a, b) => a[0] - b[0])
          .map(([, text]) => text)
          .join(' '),
      ),
    // Where a string is at a time, in ticks of 480 to a quarter note.
    async spot(at, string) {
      const [x, y] = await page.evaluate(
        ([at, string]) => {
          const middle = (selector) => {
            const b = document.querySelector(selector).getBoundingClientRect()
            return [b.x + b.width / 2, b.y + b.height / 2]
          }
          return [
            middle(`#written [data-count="${at}"]`)[0],
            middle(`#written [data-string="${string}"]`)[1],
          ]
        },
        [at, string],
      )
      return [x, y]
    },
    // What is written down reaches the shelf a moment later.
    async until(test, why) {
      for (let i = 0; i < 100; i++) {
        if (await test()) return
        await page.waitForTimeout(50)
      }
      assert.fail(typeof why === 'function' ? await why() : why)
    },
    // Existing multi-lesson folders still support adding, sorting and editing.
    async savedFolder(name) {
      await page.evaluate((name) => localStorage.setItem('fretroom.lessons', JSON.stringify([{
        id: 'l', name, created: 1, rev: '1',
        items: [{ id: 'a', title: 'Lesson 1', play: 'notes', draft: true, frets: Array(6).fill(null) }],
      }])), name)
      await this.lessonAt('a')
    },
    async lesson(name) {
      if (await page.isVisible('#library')) await page.click('#library')
      await page.click('#newPiece')
      await page.keyboard.type(name)
      await page.keyboard.press('Enter')
      await on.settled(page)
    },
    async add(shelf, title) {
      await more(title ? 'examples' : shelf)
      if (title)
        await page
          .locator(`#adder [data-category=${shelf}] button`, { hasText: title })
          .first()
          .click()
      await on.settled(page)
    },
  })
}
// What the sheet can show, and which one it is: `TAB! Chords`.
const views = (p) =>
  p.$$eval('#parts [data-part]:not([hidden])', (all) =>
    all
      .map((b) => b.textContent + (b.ariaPressed === 'true' ? '!' : ''))
      .join(' '),
  )

const neckLabels = (p, words) =>
  p.waitForFunction(
    (words) =>
      [...document.querySelectorAll('#stage svg [data-string][data-text]')]
        .sort((a, b) => b.dataset.string - a.dataset.string)
        .map((el) => el.dataset.text)
        .join(' ') === words,
    words,
  )
const checks = {
  async 'the intervals on the neck follow the chord over the TAB'() {
    const p = await open('play=moonrise&labels=interval&through=1&view=neck', {
      width: 1000,
      height: 680,
    })
    const labels = (words) => neckLabels(p, words)
    assert.deepEqual(
      (await p.locator('#tab .over').allTextContents()).slice(0, 4),
      ['G', 'Cadd9', 'Em7', 'D'],
    )
    await labels('1 3 5 1 5 1')
    await p.evaluate(() => player.seek(3000))
    await labels('1 3 5 9 5')
    await p.check('#labels [value=note]')
    await labels('C E G D G')
    await p.evaluate(() => player.seek(8100))
    await labels('D A D F♯')
    await p.check('#labels [value=interval]')
    await labels('1 5 1 3')
    await p.check('#labels [value=none]')
    await labels('')
    assert.ok(await p.isHidden('#through'))
    assert.equal(await p.getAttribute('[data-layer=labels]', 'aria-pressed'), 'false')
    await p.reload()
    await p.settled()
    assert.ok(await p.isChecked('#labels [value=none]'))
    await labels('')
    await p.check('#labels [value=interval]')
    await p.evaluate(() => player.seek(0))
    await labels('1 3 5 1 5 1')
    return p
  },
  async 'tapping away the bass changes the grip from Em7 to G/B'() {
    const p = await open()
    await p.keep([
      { id: 'grip', play: 'notes', labels: 'interval', frets: [0, 2, 0, 0, 3, 3] },
    ])
    await p.lessonAt('grip')
    await neckLabels(p, '1 5 ♭7 ♭3 ♭7 ♭3')
    await p.click('#stage svg [data-string="6"]')
    await neckLabels(p, '3 5 1 5 1')
    return p
  },
  ...Object.fromEntries(
    Object.keys(ways).map((way) => [
      `every example plays with ${way}`,
      async () => {
        const p = await open()
        for (const { id } of catalog.flatMap((c) => c.items)) {
          await p.choose(id, { way })
          if (await p.isHidden('#play')) {
            await p.click('#strum')
            continue
          }
          await p.click('#play')
          await p.waitForFunction(() => player.time() > 40)
          await p.click('#play')
        }
        return p
      },
    ]),
  ),
  async 'how it opens'() {
    const p = await open()
    assert.equal(await p.title(), 'Paper Moonrise')
    const layers = await p.evaluate(() => player.layers())
    assert.ok(Object.values(layers).every(Boolean), JSON.stringify(layers))
    assert.equal(await p.isChecked('#through'), false)
    assert.equal(await p.textContent('#usual'), '100%')
    return p
  },
  async 'under the guitar is the TAB or the chords'() {
    const p = await open('play=moonrise')
    const on = async () =>
      Promise.all(['#onTab', '#onChords'].map((id) => p.isVisible(id)))
    assert.equal(await views(p), 'TAB! Chords')
    assert.deepEqual(await on(), [true, false])
    await p.click('#parts [data-part=chords]')
    assert.equal(await views(p), 'TAB Chords!')
    assert.deepEqual(await on(), [false, true])
    // A second click on what is on changes nothing, but it opens a sheet that is folded.
    await p.click('#parts [data-part=chords]')
    assert.deepEqual(await on(), [false, true])
    await p.focus('#paperEdge')
    await p.keyboard.press('Enter')
    assert.deepEqual(await on(), [false, false])
    await p.click('#parts [data-part=chords]')
    assert.deepEqual(await on(), [false, true])
    // The numbers of the fingers are a matter of the TAB.
    assert.ok(await p.isHidden('#numbered'))
    await p.click('#parts [data-part=tab]')
    assert.deepEqual(await on(), [true, false])
    assert.equal(await p.isChecked('#numbered'), false)
    assert.ok(await p.isHidden('#fingers'))
    assert.equal(await p.locator('#tab [data-mark]').count(), 0)
    await p.check('#numbered')
    assert.ok((await p.locator('#tab [data-mark]').count()) > 0)
    assert.ok(await p.isVisible('#fingers'))
    await p.uncheck('#numbered')
    // Nothing is offered that a piece does not have, and one thing is no choice.
    const look = () =>
      p.$eval('#parts', (el) => getComputedStyle(el).borderTopStyle)
    assert.equal(await look(), 'solid')
    for (const [id, all] of Object.entries({
      ...{ whiskey: 'TAB!', 'technique.Bend': 'TAB!' },
      ...{ 'scale.major': 'TAB! Scale', 'arpeggio.maj7': 'TAB! Arpeggio' },
      shape: 'Chord!',
    })) {
      await p.choose(id)
      assert.equal(await views(p), all, id)
      assert.equal(await look(), all.includes(' ') ? 'solid' : 'none', id)
    }
    return p
  },
  async 'chords are what a piece of chords opens with'() {
    const p = await open()
    await p.choose('changes')
    assert.equal(await views(p), 'TAB Chords!')
    // The page that somebody has turned to stays for the next example.
    await p.click('#parts [data-part=tab]')
    await p.choose('moonrise')
    await p.click('#parts [data-part=chords]')
    await p.choose('whiskey')
    assert.ok(await p.isVisible('#onTab'), 'nothing to read')
    await p.choose('scale.major')
    assert.equal(await views(p), 'TAB Scale!')
    return p
  },
  async 'TAB, chords or notes, and never two of them'() {
    const p = await open()
    const tab = ['0', '1', '0', '2', '3', '-'].map(
      (fret, i) => `${'eBGDAE'[i]}|${fret}---|`,
    )
    const piece = (id, more) => ({ id, title: id, play: 'tab', tab, ...more })
    await p.keep([
      piece('a', { notes: 'Slowly.' }),
      piece('b', { notes: 'Slowly.', show: ['tab', 'notes'] }),
      piece('c', { notes: 'Slowly.', show: ['notes'] }),
      piece('d'),
    ])
    const on = () =>
      p.$$eval('#onPaper section', (all) =>
        all
          .filter((el) => el.offsetHeight)
          .map((el) => el.id)
          .join(),
      )
    await p.lessonAt('a')
    for (const [part, all, id] of [
      ['tab', 'TAB! Chord Notes', 'onTab'],
      ['notes', 'TAB Chord Notes!', 'onNotes'],
      ['chords', 'TAB Chord! Notes', 'onChords'],
      ['tab', 'TAB! Chord Notes', 'onTab'],
    ]) {
      await p.click(`#parts [data-part=${part}]`)
      assert.equal(await views(p), all)
      assert.equal(await on(), id)
      assert.equal(await p.isVisible('#numbered'), part === 'tab', part)
    }
    await p.click('#parts [data-part=notes]')
    assert.equal(await p.textContent('#onNotes .words'), 'Slowly.')
    await p.until(
      async () => String((await p.kept())[0].items[0].show) === 'notes',
      'The choice is not kept',
    )
    // A file from the time when both could be on starts with the music.
    await p.lessonAt('b')
    assert.equal(await on(), 'onTab')
    await p.lessonAt('c')
    assert.equal(await on(), 'onNotes')
    // Whoever has none can write some, and take them out again.
    await p.lessonAt('d')
    assert.equal(await views(p), 'TAB! Chord')
    await p.click('#addNote')
    assert.equal(await views(p), 'TAB Chord Notes!')
    await p.keyboard.type('Mind the thumb')
    await p.click('#addNote')
    assert.equal(await p.textContent('#onNotes .words'), 'Mind the thumb')
    // Going on to something else keeps them just as well.
    await p.click('#onNotes .words')
    await p.keyboard.press('End')
    await p.keyboard.type('!')
    await p.click('#parts [data-part=tab]')
    assert.equal(await on(), 'onTab')
    await p.click('#parts [data-part=notes]')
    assert.equal(await p.textContent('#onNotes .words'), 'Mind the thumb!')
    await p.click('#addNote')
    await p.fill('#onNotes textarea', '')
    await p.click('#addNote')
    assert.equal(await views(p), 'TAB! Chord')
    assert.equal(await on(), 'onTab')
    // An example has nothing to write on.
    await p.choose('moonrise')
    await p.settled()
    assert.ok(await p.isHidden('#addNote'))
    return p
  },
  async 'what can be written has its button over the sheet'() {
    const p = await open()
    await p.keep([
      {
        ...{ id: 'a', title: 'a', play: 'tab', each: 'quarter' },
        tab: ['e|0---|', 'B|1---|', 'G|0---|', 'D|2---|', 'A|3---|', 'E|----|'],
      },
      { id: 'b', title: 'b', play: 'chords', chords: 'G C' },
    ])
    const buttons = () =>
      p.$$eval('.strip .tools button', (all) =>
        all
          .filter((b) => b.offsetWidth && !b.closest('#zoom'))
          .map((b) => b.innerText)
          .join(', '),
      )
    await p.lessonAt('a')
    assert.equal(await buttons(), 'Edit TAB, + Notes')
    await p.click('#editTab')
    assert.ok(await p.isVisible('#written'))
    assert.equal(await buttons(), 'Done')
    await p.click('#editTab')
    await p.lessonAt('b')
    assert.equal(await buttons(), '+ Lyrics, + Notes')
    await p.click('#editSheet')
    await p.keyboard.type('[G]Oh [C]my [G]song')
    assert.equal(await buttons(), 'Done')
    await p.click('#editSheet')
    assert.equal(await buttons(), 'Edit lyrics, + Notes')
    await p.click('#addNote')
    await p.keyboard.type('Slowly')
    assert.equal(await buttons(), 'Done')
    await p.click('#addNote')
    // Only what is on can be changed.
    assert.equal(await buttons(), 'Edit notes')
    await p.click('#parts [data-part=chords]')
    assert.equal(await buttons(), 'Edit lyrics')
    assert.deepEqual(
      await p.$$eval('#onSheet .name', (all) => all.map((b) => b.textContent)),
      ['G', 'C', 'G'],
    )
    await p.until(
      async () =>
        (await p.kept())[0].items[1].sheet?.[0] === '[G]Oh [C]my [G]song',
      'The words are not kept',
    )
    return p
  },
  async 'the guitar has the room'() {
    const p = await open()
    for (const id of ['moonrise', 'whiskey', 'motor', 'shape', 'scale.major']) {
      await p.choose(id)
      const { y, height } = await p.box('#stage')
      const added = (await p.box('#practiceRow'))?.height ?? 0
      const fallback = (await p.box('#fallback'))?.height ?? 0
      assert.ok(height + added + fallback >= 0.55 * 860, `${id}: ${height} of 860 pixels`)
      const [top, head] = [await p.box('header'), await p.box('.head')]
      assert.ok(head.height < 60, `${id} has more than one row over it`)
      assert.ok(Math.abs(y - top.height - head.height - fallback) < 2, id)
    }
    return p
  },
  async 'a short scale uses the sheet and wraps evenly on a phone'() {
    const p = await open('#v1=scale/60/C/major/Major-scale')
    const lines = p.locator('#tab .string')
    await lines.first().waitFor()
    const sheet = await p.box('#tab')
    assert.ok((await lines.first().boundingBox()).width > sheet.width * 0.95)
    await p.setViewportSize({ width: 320, height: 800 })
    await p.click('#larger')
    await p.waitForFunction(() => document.querySelectorAll('#tab .string').length === 2)
    const notes = p.locator('#tab g > text')
    assert.equal(await notes.count(), 8)
    for (let i = 0; i < 8; i++) {
      const line = await lines.nth(Math.floor(i / 4)).boundingBox()
      const note = await notes.nth(i).boundingBox()
      const y = note.y + note.height / 2
      assert.ok(y >= line.y - 3 && y <= line.y + line.height + 3)
    }
    await notes.nth(5).click()
    assert.equal(await p.evaluate(() => player.time()), 5000)
    return p
  },
  async 'more of the sheet, and larger'() {
    const p = await open('play=whiskey')
    const line = () =>
      p.evaluate(() => {
        const all = [...document.querySelectorAll('#tab .barline')]
        const seen = document.querySelector('#paper').getBoundingClientRect()
        return new Set(
          all
            .map((el) => el.getBoundingClientRect())
            .filter((b) => b.top >= seen.top && b.bottom <= seen.bottom)
            .map((b) => Math.round(b.top)),
        ).size
      })
    const zoom = () =>
      p.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--zoom'),
      )
    const before = await line()
    const edge = await p.box('#paperEdge')
    const [x, y] = [edge.x + edge.width / 2, edge.y + edge.height / 2]
    await p.mouse.move(x, y)
    await p.mouse.down()
    await p.mouse.move(x, y - 200, { steps: 8 })
    await p.mouse.up()
    assert.ok((await line()) > before, 'no more TAB than before')
    assert.equal((await zoom()).trim(), '1')
    const high = async () => (await p.box('#tab')).height
    const usual = await high()
    while (await p.isEnabled('#larger')) await p.click('#larger')
    assert.equal(await p.textContent('#usual'), '260%')
    assert.ok((await high()) > 2.5 * usual)
    await p.click('#usual')
    assert.equal(await high(), usual)
    return p
  },
  async 'the page turns by itself'() {
    const p = await open('play=whiskey')
    await p.evaluate(() => player.play(8000))
    await p.waitForFunction(() => player.time() > 20000)
    await p.waitForTimeout(500)
    const { top, bottom, from, to, scrolled } = await p.evaluate(() => {
      const paper = document.querySelector('#paper'),
        a = document.querySelector('#tab .cursor').getBoundingClientRect(),
        b = paper.getBoundingClientRect()
      return {
        ...{ top: a.top, bottom: a.bottom },
        ...{ from: b.top, to: b.bottom, scrolled: paper.scrollTop },
      }
    })
    assert.ok(scrolled > 0, 'it never turned')
    assert.ok(top >= from - 1 && bottom <= to + 1, `${top}-${bottom}`)
    return p
  },
  async 'a number of the TAB is where to go'() {
    const p = await open('play=whiskey')
    const times = await p.evaluate(() => [
      ...new Set(
        JSON.parse(document.querySelector('#cues').value)
          .filter((c) => c.actions?.length)
          .map((c) => c.at),
      ),
    ])
    for (const n of [0, 5, 13]) {
      const { x, y, width, height } = await p
        .locator('#tab g:not([data-mark])')
        .nth(n)
        .boundingBox()
      await p.mouse.click(x + width / 2, y + height / 2)
      const time = await p.evaluate(() => player.time())
      assert.ok(Math.abs(time - times[n]) <= 1, `${time} for ${times[n]}`)
    }
    return p
  },
  async 'words go along with the chords that sound'() {
    const p = await open()
    const tab = [
      ...['e|0---3---|', 'B|1---0---|', 'G|0---0---|'],
      ...['D|2---0---|', 'A|3---2---|', 'E|----3---|'],
    ]
    const piece = (id, more) => ({ id, title: id, show: ['sheet'], ...more })
    await p.keep([
      piece('a', {
        ...{ play: 'tab', tab, each: 'quarter' },
        sheet: '[C]One and [G]two',
      }),
      piece('b', {
        ...{ play: 'tab', tab, each: 'quarter' },
        sheet: '[C]One and [Am]two',
      }),
      piece('c', { play: 'chords', sheet: '[C:2]One [G:2]and [C]two' }),
    ])
    const words = () =>
      p.$$eval('#onSheet .name', (all) =>
        all.map((b) => b.textContent + (b.hasAttribute('data-on') ? '!' : '')),
      )
    const seek = (share) =>
      p.evaluate((share) => {
        player.seek(share * player.duration())
      }, share)
    await p.lessonAt('a')
    await seek(0.55)
    await p.until(
      async () => String(await words()) === 'C,G!',
      'The word under way is not marked: ' + (await words()),
    )
    await p.lessonAt('b')
    await seek(0.55)
    await p.waitForTimeout(200)
    assert.deepEqual(await words(), ['C', 'Am'])
    await p.lessonAt('c')
    await seek(0.3)
    await p.until(
      async () => String(await words()) === 'C,G!,C',
      'A length is not drawn or not followed: ' + (await words()),
    )
    return p
  },
  async 'a TAB with a rhythm'() {
    const p = await open()
    const row = (notes) => [
      'e|' + notes + '|',
      ...[...'BGDAE'].map((s) => s + '|' + '-'.repeat(notes.length) + '|'),
    ]
    await p.keep([
      { id: 'a', play: 'tab', title: 'Even', bpm: 120, tab: row('0-1-3-5') },
      {
        ...{ id: 'b', play: 'tab', title: 'Waltz', bpm: 120, meter: '3/4' },
        ...{ tab: row('0-1-3-5'), rhythm: 'q e e rq | h. ' },
      },
      {
        ...{ id: 'c', play: 'tab', title: 'Muted', bpm: 120 },
        tab: ['3-x', '3-x', 'x-x', 'x--', 'x--', '3--'].map((x) => `|${x}|`),
      },
    ])
    await p.lessonAt('a')
    const signs = () =>
      p.evaluate(() =>
        ['.stem', '.rest', '.barline'].map(
          (s) => document.querySelectorAll('#tab ' + s).length,
        ),
      )
    const high = async () => (await p.box('#tab')).height
    assert.deepEqual((await signs()).slice(0, 2), [0, 0])
    const plain = await high()
    await p.lessonAt('b')
    assert.deepEqual((await signs()).slice(0, 2), [4, 1])
    // Strings that somebody mutes stand there too: three in the chord, and three alone.
    await p.lessonAt('c')
    const written = await p.locator('#tab g > text').allTextContents()
    assert.equal(written.filter((x) => x === '3').length, 3)
    assert.equal(written.filter((x) => x === 'x').length, 6, written.join())
    await p.lessonAt('b')
    const more = (await high()) - plain
    assert.ok(more > 15 && more < 25, `The rhythm takes ${more} pixels`)
    // Somebody takes a note away. What is left stays where it was.
    await p.click('#editTab')
    assert.equal(await p.isHidden('[data-for=each]'), true)
    await p.keyboard.press('Backspace')
    await p.click('#editTab')
    await p.until(
      async () => (await p.kept())[0].items[1].rhythm === 'rq e e rq | h.',
      async () => 'It is ' + (await p.kept())[0].items[1].rhythm,
    )
    await p.settled()
    assert.deepEqual((await signs()).slice(0, 2), [3, 2])
    return p
  },
  async 'TAB is written on the strings'() {
    const p = await open()
    await p.lesson('Mine')
    await p.add('tab')
    const saved = async () => (await p.kept())[0].items[0] ?? {}
    const strings = async () => [(await saved()).tab ?? []].flat().join('\n')
    const comes = (rhythm) =>
      p.until(
        async () => (await saved()).rhythm === rhythm,
        async () => `It is ${(await saved()).rhythm} and not ${rhythm}`,
      )
    // Six strings and a cursor, and nothing else to understand.
    assert.equal(await p.locator('#onTab textarea').count(), 0)
    assert.ok(await p.evaluate(() => document.activeElement.id === 'cell'))
    assert.ok((await p.textContent('#tabNote')).includes('type a fret'))
    await p.keyboard.type('3')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('12')
    await comes('e h. re')
    // A click says where, on every string and at any time.
    await p.mouse.click(...(await p.spot(960, 5)))
    await p.keyboard.type('3')
    await p.keyboard.press('ArrowUp')
    await p.keyboard.type('2')
    assert.equal(await p.written(), '3 12 2 3')
    await comes('e q. h')
    assert.ok((await strings()).startsWith('e|-3-12---|'), await strings())
    // It is played as it stands there.
    await p.settled()
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 100)
    await p.click('#play')
    // Away with it, and back again.
    await p.mouse.click(...(await p.spot(240, 1)))
    await p.keyboard.press('Delete')
    await comes('h h')
    await p.keyboard.press('ControlOrMeta+z')
    await comes('e q. h')
    // There is always another bar to go on in.
    await p.mouse.click(...(await p.spot(1920, 6)))
    await p.keyboard.type('0')
    await comes('e q. h | w')
    assert.ok(await p.locator('#written [data-count="3840"]').count())
    // Three to a beat, or four.
    const counts = () =>
      p.locator('#written [data-count]').evaluateAll((all) =>
        all
          .slice(0, 6)
          .map((x) => x.textContent)
          .join(' '),
      )
    assert.equal(await counts(), '1 & 2 & 3 &')
    await p.click('#perBeat [data-per="4"]')
    assert.equal(await counts(), '1 e & a 2 e')
    // Done, and it is TAB like any other.
    await p.click('#editTab')
    await p.settled()
    assert.ok(await p.isHidden('#written'))
    assert.ok(await p.isVisible('#tab'))
    await p.reload()
    await p.settled()
    assert.ok(await p.isHidden('#written'))
    const drawn = await p.locator('#tab g > text').allTextContents()
    assert.deepEqual(drawn.sort(), ['0', '12', '2', '3', '3'])
    return p
  },
  async 'how a note is played has a button'() {
    const p = await open()
    await p.lesson('Mine')
    await p.add('tab')
    const note = (id) => p.locator(`#touches [data-touch=${id}]`)
    assert.ok(await p.isHidden('#touches'), 'There is no note yet')
    await p.keyboard.type('5')
    assert.ok(await note('link').isDisabled(), 'There is no note before it')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('7')
    assert.equal(await note('link').textContent(), 'Hammer-on')
    await note('link').click()
    assert.equal(await p.written(), '5 h7')
    await p.keyboard.type('3')
    assert.equal(await p.written(), '5 p3')
    assert.equal(await note('link').textContent(), 'Pull-off')
    await p.keyboard.press('ArrowRight')
    // A slide and a bend go to another fret, which is typed next.
    await p.keyboard.type('5')
    await note('slide').click()
    assert.equal(await p.written(), '5 p3 5/7')
    await p.keyboard.type('9')
    assert.equal(await p.written(), '5 p3 5/9')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('8')
    await note('bend').click()
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('7')
    await note('shake').click()
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('4')
    await note('dead').click()
    assert.equal(await p.written(), '5 p3 5/9 8b10 7~ x')
    // The same with letters, for who knows them.
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('7b9')
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('0')
    assert.ok(await note('bend').isDisabled(), 'An open string bends')
    assert.equal(await p.written(), '5 p3 5/9 8b10 7~ x 7b9 0')
    await note('gone').click()
    await p.until(
      async () =>
        (await p.kept())[0].items[0].tab?.[0] === 'e|-5p3-5/9-8b10-7~-x-7b9-|',
      async () => 'It is ' + (await p.kept())[0].items[0].tab,
    )
    await p.settled()
    assert.ok(!(await p.locator('#tabNote[data-wrong]').count()))
    return p
  },
  async 'a key that slipped does not break a lesson'() {
    const p = await open()
    const tab = ['e|-----|', 'B|-----|', 'G|-----|', 'D|---2-|', 'A|-2-3-|']
    const begun = {
      ...{ id: 'a', title: 'Two chords', play: 'tab', bpm: 120 },
      ...{ rhythm: 'h h', tab: [...tab, 'E|-3---|'] },
    }
    await p.keep([begun])
    await p.lessonAt('a')
    const saved = async () => (await p.kept())[0].items[0] ?? {}
    const is = (word) =>
      p.until(
        async () => (await saved()).tab.join().includes(word),
        async () => word + ' is not in ' + (await saved()).tab,
      )
    await p.click('#editTab')
    await p.mouse.click(...(await p.spot(480, 1)))
    await p.keyboard.type('3')
    await is('e|---3---|')
    await p.settled()
    assert.equal(await p.locator('#tabNote[data-wrong]').count(), 0)
    assert.equal(await p.locator('#list .fault').count(), 0)
    await p.keyboard.press('Backspace')
    await is('e|-----|')
    assert.deepEqual((await saved()).tab, begun.tab)
    assert.equal((await saved()).rhythm, begun.rhythm)
    // What no hand can hold is said where it stands, and the lesson keeps what it had.
    await p.mouse.click(...(await p.spot(0, 1)))
    await p.keyboard.type('15')
    await p.locator('#tabNote[data-wrong]').waitFor()
    assert.ok((await p.textContent('#tabNote')).startsWith('No hand can'))
    assert.equal(await p.locator('#written [data-wrong]').count(), 3)
    assert.equal(await p.locator('#list .fault').count(), 0)
    await p.until(
      async () => String((await saved()).tab) === String(begun.tab),
      async () => 'The lesson has ' + (await saved()).tab,
    )
    // Done all the same: it says so, and offers to go on.
    await p.click('#editTab')
    assert.ok(await p.isVisible('#tab'))
    await p.click('#toast button')
    assert.equal(await p.locator('#written [data-wrong]').count(), 3)
    await p.keyboard.type('3')
    await is('e|-3---|')
    assert.equal(await p.locator('#tabNote[data-wrong]').count(), 0)
    // Who goes away at once has it as well.
    await p.keyboard.press('ArrowRight')
    await p.keyboard.type('5')
    await p.reload()
    await p.settled()
    await is('e|-3-5---|')
    return p
  },
  async 'who goes to another step at once keeps what they wrote'() {
    const p = await open()
    const tab = ['e|-----|', 'B|-----|', 'G|-----|', 'D|---2-|', 'A|-2-3-|']
    const step = (id, title) => ({
      ...{ id, title, play: 'tab', bpm: 120, rhythm: 'h h' },
      tab: [...tab, 'E|-3---|'],
    })
    await p.keep([step('a', 'One'), step('b', 'Two')])
    await p.lessonAt('a')
    const saved = async () => (await p.kept())[0].items.map((x) => x.tab[0])
    await p.click('#editTab')
    await p.mouse.click(...(await p.spot(960, 1)))
    await p.keyboard.type('3')
    await p.locator('#list [data-item]').nth(1).click()
    await p.settled()
    await p.until(
      async () => String(await saved()) === 'e|---3-|,e|-----|',
      async () => 'It has ' + (await saved()),
    )
    // Not so for what no hand can hold. That would leave a step that cannot be played.
    await p.locator('#list [data-item]').nth(0).click()
    await p.settled()
    if (await p.isHidden('#written')) await p.click('#editTab')
    await p.mouse.click(...(await p.spot(0, 1)))
    await p.keyboard.type('15')
    await p.locator('#list [data-item]').nth(1).click()
    await p.settled()
    await p.waitForTimeout(1500)
    await p.locator('#list [data-item]').nth(0).click()
    await p.settled()
    assert.equal(await p.locator('#list .fault').count(), 0)
    assert.equal(String(await saved()), 'e|---3-|,e|-----|')
    return p
  },
  async 'the strings stay where they are while somebody writes'() {
    for (const [width, height, hasTouch] of [
      [1048, 1048, false],
      [390, 800, true],
    ]) {
      const p = await open('', { width, height, hasTouch })
      await p.lesson('Mine')
      await p.add('tab')
      const down = async () => {
        const [a, b] = [await p.box('#writer'), await p.box('#neck')]
        return Math.round(b.y - a.y)
      }
      const at = await down()
      assert.ok(at <= (hasTouch ? 80 : 44), `${at} pixels over the strings`)
      await p.keyboard.type('1')
      await p.locator('#touches').waitFor()
      assert.equal(await down(), at, 'The buttons moved them')
      await p.mouse.click(...(await p.spot(0, 2)))
      await p.keyboard.type('15')
      await p.locator('#tabNote[data-wrong]').waitFor()
      assert.equal(await down(), at, 'What is wrong moved them')
      // The frame round a number does not touch the one on the next string.
      const gap = await p.evaluate(() => {
        const [cell, ...rest] = [
          '.cell',
          '[data-string="1"]',
          '[data-string="2"]',
        ]
          .map((s) => document.querySelector('#written ' + s))
          .map((el) => el.getBoundingClientRect())
        return rest[1].top - rest[0].top - cell.height
      })
      assert.ok(gap > -0.1, `The frame is ${-gap} too high`)
      if (hasTouch) return p
      await p.context().close()
    }
  },
  async 'TAB is written on a phone too'() {
    const p = await open('', { width: 390, height: 800, hasTouch: true })
    await p.lesson('Mine')
    await p.add('tab')
    const wide = await p.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      document.querySelector('#written').getBoundingClientRect().right,
    ])
    assert.ok(wide[0] <= 0 && wide[1] <= 390, `It is ${wide} wide`)
    assert.ok((await p.textContent('#tabNote')).startsWith('Tap a string'))
    const strings = await p.box('#written')
    assert.ok(strings.y + 100 < 800, 'The strings are out of sight')
    assert.ok(await p.isHidden('#toast'), 'Something lies over them')
    // A keyboard on the glass says what it has written, and not which key it was.
    const types = (kind, data) =>
      p.evaluate(
        ([kind, data]) => document.execCommand(kind, false, data),
        [kind, data],
      )
    const spot = await p.spot(480, 2)
    await p.mouse.click(...spot)
    assert.ok(await p.evaluate(() => document.activeElement.id === 'cell'))
    await types('insertText', '1')
    await types('insertText', '0')
    assert.equal(await p.written(), '10')
    await types('delete')
    assert.equal(await p.written(), '')
    await types('insertText', '7')
    await p.click('#touches [data-touch=slide]')
    assert.equal(await p.written(), '7/9')
    // The strings are far enough apart for a finger to find one, and all can be read.
    const paper = await p.box('#paper'),
      count = await p.locator('#written [data-count]').first().boundingBox()
    assert.ok(count.y + count.height <= paper.y + paper.height, 'It is cut off')
    return p
  },
  async 'chords and lyrics can be written at once'() {
    const p = await open()
    await p.lesson('Mine')
    await p.add('sheet')
    assert.ok(
      await p.evaluate(() => document.activeElement.matches('textarea')),
    )
    await p.keyboard.press('ControlOrMeta+a')
    await p.keyboard.type('[Am]Rain on the [F]roof')
    await p.click('#editSheet')
    await p.until(
      async () =>
        String((await p.kept())[0].items[0]?.sheet) ===
        '[Am]Rain on the [F]roof',
      async () => 'It is ' + JSON.stringify(await p.kept()),
    )
    // Later it is there to be played.
    await p.reload()
    await p.settled()
    assert.equal(await p.locator('#onSheet textarea').count(), 0)
    return p
  },
  async 'TAB from somewhere else is pasted'() {
    const p = await open()
    await p.lesson('Mine')
    await p.add('tab')
    const paste = (text) =>
      p.evaluate((text) => {
        const clipboardData = new DataTransfer()
        clipboardData.setData('text/plain', text)
        document.activeElement.dispatchEvent(
          new ClipboardEvent('paste', {
            ...{ clipboardData, bubbles: true, cancelable: true },
          }),
        )
      }, text)
    await paste('Hello')
    assert.ok((await p.textContent('#tabNote')).includes('six lines'))
    await paste(
      'Intro\ne|-----0---|\nB|---1---1-|\nG|-0-------|\nD|---------|\nA|---------|\nE|---------|\nslowly',
    )
    assert.equal(await p.written(), '0 1 0 1')
    await p.until(
      async () => {
        const item = (await p.kept())[0].items[0]
        return item?.tab?.[0] === 'e|-----0---|' && item.each === 'eighth' && !item.rhythm
      },
      async () => 'It is ' + JSON.stringify(await p.kept()),
    )
    return p
  },
  async 'a chosen finger, and somebody who changes the file'() {
    const local = await serve({
      lick: {
        name: 'Lick',
        items: [
          {
            ...{ id: 'a', play: 'tab', title: 'Lick', way: 'pick', bpm: 120 },
            tab: [...'eBGDAE'].map(
              (s) => s + '|' + (s === 'B' ? '5-6-8-6-' : '--------') + '|',
            ),
          },
        ],
      },
    })
    try {
      const p = await open('lesson=lick&item=a', { at: local.url })
      const saved = () => local.read('lick').items[0]
      await p.check('#numbered')
      await p.click('#fingers')
      await p.click('#later')
      await p.click('#later')
      const digit = p.locator(
        '#digits [data-finger][aria-pressed=false]:not(:disabled)',
      )
      await p.waitForTimeout(600)
      const finger = +(await digit.first().getAttribute('data-finger'))
      await digit.first().click()
      await p.until(() => saved().fingers, 'The finger is not in the file')
      // The notes are still the lesson's. The fingers have a button of their own.
      assert.ok(await p.isHidden('#revert'))
      assert.ok(await p.isVisible('#original'))
      const choice = { column: 3, string: 2, fret: 8, finger }
      assert.deepEqual(saved().fingers, [choice])
      assert.equal(saved().cues, undefined)
      const long = await p.evaluate(() => player.duration())
      // An agent makes it slower. It keeps the finger.
      const file = local.read('lick')
      file.items[0].bpm = 60
      local.write('lick', file)
      await p.waitForFunction((t) => player.duration() === 2 * t, long)
      await p.settled()
      const shown = () =>
        p.evaluate(() => JSON.parse(document.querySelector('#cues').value))
      const third = (cues) =>
        cues.filter((c) => c.actions?.length)[2].set.fingers[2]
      await p.click('[aria-controls=editor]')
      assert.equal(third(await shown()), finger)
      assert.deepEqual(saved().fingers, [choice])
      // And it is there when somebody comes back, or plays it another way.
      await p.click('#ways [data-way=fingerstyle]')
      await p.settled()
      assert.equal(third(await shown()), finger)
      await p.until(() => saved().way === 'fingers', 'The way is not saved')
      assert.deepEqual(saved().fingers, [choice])
      assert.equal(saved().cues, undefined)
      // Whoever writes the code itself has cues from then on.
      const cues = await shown()
      cues[0].caption = 'Mine'
      await p.fill('#cues', JSON.stringify(cues))
      await p.click('#apply')
      await p.until(() => saved().cues, 'The code is not in the file')
      assert.deepEqual(
        [saved().play, saved().tab, saved().fingers],
        ['cues', undefined, undefined],
      )
      assert.ok(await p.isVisible('#revert'))
      await p.reload()
      await p.settled()
      assert.equal((await p.title()).trim(), 'Lick')
      return p
    } finally {
      local.close()
    }
  },
  async 'what an agent changes, and what it does not know'() {
    const local = await serve({ l: licks(100, 100, 100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      const says = (text) => p.waitForSelector(`#toast >> text="${text}"`)
      const files = (expected) =>
        p.until(
          () => speeds(local.read('l')) === expected,
          () => `Not ${expected} in the file, but ${speeds(local.read('l'))}`,
        )
      const bpm = () => p.evaluate(() => +document.querySelector('#bpm').value)
      local.write('l', licks(100, 0, 100))
      await says('Your agent removed “Lick B”.')
      assert.deepEqual(await p.rows(), ['Lick A', 'Lick C'])
      await p.click('#toast button >> text=Undo')
      await files('a 100, b 100, c 100')
      assert.deepEqual(await p.rows(), ['Lick A', 'Lick B', 'Lick C'])
      local.write('l', licks(60, 100, 100))
      await says('Your agent changed “Lick A”.')
      await p.waitForFunction(
        () => +document.querySelector('#bpm').value === 60,
      )
      await p.click('#toast button >> text=Undo')
      await files('a 100, b 100, c 100')
      await p.settled()
      assert.equal(await bpm(), 100)
      // The agent has not seen that, and writes what it still knows.
      local.write('l', licks(60, 100, 100))
      await says('Kept your “Lick A”.')
      await files('a 100, b 100, c 100')
      assert.equal(await bpm(), 100)
      await p.click('#toast button >> text=Use your agent’s')
      await files('a 60, b 100, c 100')
      await p.settled()
      assert.equal(await bpm(), 60)
      local.write('l', licks(70, 70, 70))
      await says('Your agent changed 3 pieces.')
      await p.click('#toast button >> text=Undo')
      await files('a 60, b 100, c 100')
      // Clicking the selected title now edits its name.
      if (await p.getAttribute('#list [data-item=a]', 'aria-current') !== 'true')
        await p.click('#list [data-item=a]')
      await p.settled()
      await p.evaluate(() => {
        document.querySelector('#bpm').value = 90
        document.querySelector('#bpm').dispatchEvent(new Event('change'))
      })
      local.write('l', licks(80, 100, 100))
      await says('You both changed “Lick A”. Both are here.')
      await files('a 90, a-2 80, b 100, c 100')
      assert.equal(await bpm(), 90)
      assert.deepEqual((await p.rows()).slice(0, 2), [
        'Lick A',
        'Lick A (from your agent)',
      ])
      return p
    } finally {
      local.close()
    }
  },
  async 'whoever only looks changes nothing'() {
    const { tab } = lick('a', 100)
    const [first, third] = [
      { column: 1, string: 2, fret: 5, finger: 2 },
      { column: 3, string: 2, fret: 8, finger: 3 },
    ]
    const items = [
      { play: 'tab', tab },
      { play: 'tab', tab, rhythm: 'q q q', meter: '3/4' },
      { play: 'chords', chords: 'G D' },
      { play: 'chords', sheet: ['[G]la [D]la'] },
      { play: 'chord', chord: 'F#', quality: 'm' },
      { play: 'chord', chord: 'C' },
      { play: 'scale', root: 'C#', type: 'dorian' },
      { play: 'arpeggio', root: 'E' },
      { play: 'strum', frets: '3 2 0 0 0 3' },
      { play: 'pattern', pattern: 'Travis' },
      { play: 'notes', frets: [3, 2, 0, 0, 0, 3] },
      { play: 'song', song: 'moonrise' },
      { play: 'technique', technique: 'Slide' },
      { play: 'solo', tempo: 'as fast as you can' },
      // In no order, and one for a note that is no longer there.
      ...[[third, first], [first], [{ ...first, fret: 9 }]].map((fingers) => ({
        ...{ play: 'tab', tab, fingers },
      })),
    ]
    const local = await serve({ l: { name: 'All', created: 1, items } })
    const file = () => readFileSync(join(local.folder, 'l.json'), 'utf8')
    try {
      const before = file()
      const p = await open('lesson=l', { at: local.url })
      for (const row of await p.locator('#list [data-item]').all()) {
        await row.click()
        await p.waitForTimeout(50)
        await p.waitForFunction(
          () =>
            document.querySelector('#waiting').hidden &&
            !document.querySelector('#stage').ariaBusy,
        )
        await p.waitForTimeout(250)
      }
      await p.waitForTimeout(2000)
      const now = JSON.parse(file()).items
      items.forEach((x, i) =>
        assert.deepEqual({ ...now[i], id: undefined }, { ...x, id: undefined }),
      )
      assert.equal(file(), before)
      return p
    } finally {
      local.close()
    }
  },
  async 'two lessons with the same ids in them'() {
    // An agent writes none, and whoever copies a file copies them.
    const two = (bpm) => ({ ...licks(bpm), name: 'Lick at ' + bpm })
    const local = await serve({ one: two(60), other: two(120) })
    const files = () => ['one', 'other'].map((id) => speeds(local.read(id)))
    try {
      const p = await open('lesson=other', { at: local.url })
      const tempo = (n) =>
        p.locator('#bpm').evaluate((el, n) => {
          el.value = n
          el.dispatchEvent(new Event('change'))
        }, n)
      await p.waitForTimeout(2500)
      assert.deepEqual(files(), ['a 60', 'a 120'])
      await tempo(90)
      await p.until(() => files()[1] === 'a 90', files)
      assert.equal(files()[0], 'a 60')
      // The other tab is another piece, although its id is the same.
      await p.openFolder('one')
      await p.settled()
      assert.equal(await p.inputValue('#bpm'), '60')
      await tempo(70)
      await p.until(() => files()[0] === 'a 70', files)
      assert.equal(files()[1], 'a 90')
      // What cannot be played is only marked where it stands.
      const wild = {
        ...lick('a', 70),
        tab: ['e|1-|', 'B|--|', 'G|--|', 'D|--|', 'A|--|', 'E|9-|'],
      }
      local.write('one', { ...local.read('one'), items: [wild] })
      await p.waitForSelector('#list .fault')
      await p.openFolder('other')
      await p.settled()
      assert.equal(await p.locator('#list .fault').count(), 0)
      assert.equal(await p.locator('#list .dot').count(), 0)
      assert.equal(files()[1], 'a 90')
      return p
    } finally {
      local.close()
    }
  },
  async 'an agent comes by while the page is closed'() {
    const local = await serve({ l: licks(100, 100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      await p.evaluate(() => {
        document.querySelector('#bpm').value = 90
        document.querySelector('#bpm').dispatchEvent(new Event('change'))
      })
      await p.until(
        () => local.read('l').items[0].bpm === 90,
        'The speed is not in the file',
      )
      await p.goto('about:blank')
      // It writes what it knew before, and a piece more.
      local.write('l', licks(100, 80, 70))
      await p.goto(local.url + 'playground.html?lesson=l&item=a')
      await p.settled()
      await p.waitForSelector('#toast >> text="Kept your “Lick A”."')
      await p.until(
        () => speeds(local.read('l')) === 'a 90, b 80, c 70',
        () => 'Not both in the file: ' + speeds(local.read('l')),
      )
      assert.equal(await p.inputValue('#bpm'), '90')
      return p
    } finally {
      local.close()
    }
  },
  async 'a deleted lesson comes back'() {
    const local = await serve({ l: licks(100, 100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      await p.deleteFolder()
      await p.until(() => !local.has('l'), 'The file is still there')
      assert.deepEqual(await p.folderNames(), [])
      await p.click('#toast button >> text=Undo')
      await p.until(() => local.has('l'), 'The file is not back')
      assert.equal(speeds(local.read('l')), 'a 100, b 100')
      // An agent has made another one in the meantime.
      await p.deleteFolder()
      await p.until(() => !local.has('l'), 'The file is still there')
      local.write('l', licks(60, 0, 70))
      await p.click('#toast button >> text=Undo')
      await p.until(
        () => speeds(local.read('l')) === 'a 100, a-2 60, c 70, b 100',
        () => 'Something got lost: ' + speeds(local.read('l')),
      )
      // Somebody has thrown the file away.
      await p.settled()
      rmSync(join(local.folder, 'l.json'))
      await p.waitForSelector('#toast >> text="Deleted “Licks”."')
      assert.deepEqual(await p.folderNames(), [])
      await p.click('#toast button >> text=Undo')
      await p.until(() => local.has('l'), 'The file is not back')
      assert.equal(local.read('l').items.length, 4)
      return p
    } finally {
      local.close()
    }
  },
  async 'words that somebody is writing while an agent changes the piece'() {
    const local = await serve({
      l: licks(100),
    })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      await p.click('#addNote')
      await p.locator('#onNotes textarea').pressSequentially('Mind the thumb')
      const file = local.read('l')
      file.items[0].bpm = 60
      local.write('l', file)
      await p.until(
        () => local.read('l').items.length === 2,
        'Not both in the file',
      )
      const [mine, theirs] = local.read('l').items
      assert.deepEqual([mine.notes, mine.bpm], ['Mind the thumb', 100])
      assert.deepEqual([theirs.notes, theirs.bpm], [undefined, 60])
      return p
    } finally {
      local.close()
    }
  },
  async 'the local server stops, and comes back'() {
    const local = await serve({ l: licks(100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      const stopped = p.locator('#toast', {
        hasText: 'Fretroom has stopped. Open it again to keep your changes.',
      })
      await local.stop()
      await p.evaluate(() => {
        document.querySelector('#bpm').value = 90
        document.querySelector('#bpm').dispatchEvent(new Event('change'))
      })
      await stopped.waitFor()
      await p.waitForTimeout(5000)
      assert.ok(await stopped.isVisible(), 'It is said only for a moment')
      assert.equal(await p.inputValue('#bpm'), '90')
      assert.deepEqual(await p.rows(), ['Lick A'])
      assert.equal(speeds(local.read('l')), 'a 100')
      await local.start()
      await stopped.waitFor({ state: 'hidden', timeout: 5000 })
      assert.equal(speeds(local.read('l')), 'a 90')
      return p
    } finally {
      local.close()
    }
  },
  async 'a file that is only half written'() {
    const local = await serve({ l: licks(100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      const text = JSON.stringify(licks(60, 80))
      const half = text.slice(0, text.length / 2)
      local.part('l', half)
      await p.waitForTimeout(2000)
      assert.deepEqual(await p.rows(), ['Lick A'])
      assert.equal(await p.inputValue('#bpm'), '100')
      assert.ok(await p.isVisible('#list .unread'))
      // Whatever somebody does now does not go over it.
      await p.evaluate(() => {
        document.querySelector('#bpm').value = 90
        document.querySelector('#bpm').dispatchEvent(new Event('change'))
      })
      await p.waitForTimeout(800)
      assert.equal(readFileSync(join(local.folder, 'l.json'), 'utf8'), half)
      const since = Date.now()
      local.part('l', text)
      await p.waitForSelector('#list [data-item=b]')
      assert.ok(Date.now() - since < 2200, 'It takes too long')
      assert.ok(await p.isHidden('#list .unread'))
      await p.until(
        () => speeds(local.read('l')) === 'a 90, a-2 60, b 80',
        () => 'Something got lost: ' + speeds(local.read('l')),
      )
      // One that was like this from the start.
      local.part('m', half)
      await p.waitForSelector('#pieceRows [data-file=m]')
      local.write('m', licks(70, 0))
      await p.openFolder('m')
      await p.waitForSelector('#title >> text=Lick A')
      assert.equal(speeds(local.read('m')), 'a 70')
      return p
    } finally {
      local.close()
    }
  },
  async 'a change that meets a file which is only half written'() {
    const local = await serve({ l: licks(100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      const text = JSON.stringify(licks(60, 80))
      const half = text.slice(0, text.length / 2)
      let asked = 0
      p.on('request', () => asked++)
      // The page has not looked at the file since, and wants to write.
      await p.evaluate(() => {
        document.querySelector('#bpm').value = 90
        document.querySelector('#bpm').dispatchEvent(new Event('change'))
      })
      local.part('l', half)
      await p.waitForSelector('#list .unread')
      assert.match(await p.textContent('#toast'), /Not saved/)
      await p.waitForTimeout(1500)
      assert.ok(asked < 30, `${asked} requests`)
      assert.equal(readFileSync(join(local.folder, 'l.json'), 'utf8'), half)
      // Its agent hears where the file is and what is wrong with it.
      const copied = await p.copied()
      assert.ok(copied.includes('Repair the file of my folder'))
      assert.ok(!copied.includes(local.folder))
      assert.match(copied, /line 1/)
      local.part('l', text)
      await p.until(
        () => speeds(local.read('l')) === 'a 90, a-2 60, b 80',
        () => 'Something got lost: ' + speeds(local.read('l')),
      )
      // The same for one that nobody could ever read.
      local.part('m', half)
      await p.expandFolder('m')
      const other = await p.copied()
      assert.ok(!other.includes(local.folder), other)
      assert.match(other, /Repair the file/)
      assert.ok(!other.includes('undefined'), other)
      return p
    } finally {
      local.close()
    }
  },
  async 'an old copy after very many changes'() {
    const local = await serve({ l: licks(100, 100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      // Somebody plays with the tempo for a while. It is saved every time.
      await p.evaluate(async () => {
        for (let n = 1; n <= 40; n++) {
          const [l] = await (await fetch('lessons')).json()
          const { id, rev, file, ...lesson } = l
          lesson.items[0].bpm = 100 + n
          const { status } = await fetch('lessons/' + id, {
            method: 'PUT',
            headers: { 'If-Match': rev },
            body: JSON.stringify(lesson),
          })
          if (status === 409) n--
        }
      })
      assert.equal(speeds(local.read('l')), 'a 140, b 100')
      await p.until(
        async () => (await p.inputValue('#bpm')) === '140',
        'The page does not follow',
      )
      // Then an agent writes what it read before all of that, with another speed for B.
      local.write('l', licks(100, 60))
      await p.waitForSelector('#toast >> text="Your agent changed “Lick B”."')
      await p.until(
        () => speeds(local.read('l')) === 'a 140, b 60',
        () => 'Not what they made: ' + speeds(local.read('l')),
      )
      return p
    } finally {
      local.close()
    }
  },
  async 'a copy for the agent, on the website'() {
    const p = await open()
    await p.savedFolder('Blues')
    await p.openAdder()
    await p.click('#adder [data-add=agent]')
    assert.equal(await p.inputValue('#adder textarea'), '')
    await p.click('#adder .back')
    assert.match(await p.copied(), /starting a blank lesson/)
    await p.add('scales', 'Minor pentatonic')
    await p.until(async () => (await p.kept())[0]?.items.length, 'Not kept')
    const [lesson] = await p.kept()
    const copy = await p.copied('Teach me the shuffle.')
    assert.ok(copy.includes(lesson.items[0].id))
    assert.ok(copy.includes('Teach me the shuffle.'))
    assert.ok(!copy.includes('start.py'))
    return p
  },
  async 'a piece that cannot be played says why, also to the agent'() {
    const wrong = lick('b', 80, { title: 'Too long', rhythm: 'q q' })
    const odd = { id: 'c', play: 'chords', chords: 'Am H7 G' }
    const local = await serve({
      l: { name: 'Licks', items: [lick('a', 100), wrong, odd] },
    })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      const file = join(local.folder, 'l.json')
      const copiedFirst = await p.copied()
      assert.ok(!copiedFirst.includes(file))
      assert.ok(!copiedFirst.includes('Too long'))
      const why = 'The rhythm has 2 marks for 3 columns of TAB.'
      const row = p.locator('#list [data-item=b]')
      await row.click()
      await row.locator(`text=${why}`).waitFor()
      assert.equal(await p.textContent('#caption'), why)
      assert.ok(await p.isVisible('#caption'))
      // Its TAB is there to be corrected.
      assert.equal(await p.written(), '5 6 8')
      const repair = await p.copied()
      assert.ok(repair.includes(why))
      assert.ok(!repair.includes(file))
      // The other piece has nothing to do with it.
      await p.click('#list [data-item=a]')
      await p.settled()
      assert.ok(await p.isHidden('#caption'))
      assert.ok(await p.isVisible('#tab'))
      assert.ok(await row.locator(`text=${why}`).isVisible())
      // The TAB of the piece before is not on the sheet of one that is not played.
      await p.click('#list [data-item=c]')
      await p.waitForSelector('#caption >> text=no shape for H7')
      assert.ok(await p.isHidden('#tab'))
      assert.ok(await p.isHidden('#parts'))
      // The agent repairs it while somebody looks at it.
      await row.click()
      await p.until(() => p.isVisible('#caption'), 'It says nothing now')
      local.write('l', {
        ...local.read('l'),
        items: [lick('a', 100), { ...wrong, rhythm: 'q q h' }],
      })
      await p.until(() => p.isHidden('#caption'), 'It is still wrong')
      await p.settled()
      assert.equal(await row.locator(`text=${why}`).count(), 0)
      // Then there is nothing to ask for any more.
      assert.ok(await p.isHidden('#list .agent'))
      // So it is when it was somebody here who broke it, and the agent puts back what was
      // there before.
      const good = local.read('l'),
        [first, second] = good.items
      local.write('l', { ...good, items: [first, { ...second, bpm: 90 }] })
      await p.until(
        () => p.evaluate(() => document.querySelector('#bpm').value === '90'),
        'The page has not seen it',
      )
      await p.settled()
      await p.evaluate(async () => {
        const [l] = await fetch('lessons').then((r) => r.json())
        l.items[1].rhythm = 'q q'
        await fetch('lessons/' + l.id, {
          ...{ method: 'PUT', headers: { 'If-Match': l.rev } },
          body: JSON.stringify(l),
        })
      })
      await p.locator('#list .fault').waitFor()
      local.write('l', { ...good, items: [first, { ...second, bpm: 90 }] })
      await p.until(() => p.isHidden('#caption'), 'It is still wrong')
      assert.equal(await p.locator('#list .fault').count(), 0)
      await p.waitForTimeout(1500)
      assert.equal(local.read('l').items[1].rhythm, 'q q h')
      // Whoever opens the page later has it as well.
      await p.reload()
      await p.settled()
      await p.waitForTimeout(1500)
      assert.equal(await p.locator('#list .fault').count(), 0)
      assert.equal(local.read('l').items[1].rhythm, 'q q h')
      return p
    } finally {
      local.close()
    }
  },
  async 'the same lesson in two windows'() {
    const local = await serve({ l: licks(100, 100) })
    try {
      const speed = (page, value) =>
        page.evaluate((value) => {
          document.querySelector('#bpm').value = value
          document.querySelector('#bpm').dispatchEvent(new Event('change'))
        }, value)
      const list = (page) =>
        page.locator('#list .piece > span').allTextContents()
      // In files, and in the browser.
      const p = await open('lesson=l&item=a', { at: local.url })
      const q = await open('lesson=l&item=b', { at: local.url })
      await Promise.all([speed(p, 90), speed(q, 70)])
      await p.until(
        () => speeds(local.read('l')) === 'a 90, b 70',
        'Only one of them is in the file',
      )
      await p.waitForTimeout(1700)
      assert.ok(await p.isHidden('#toast'), await p.textContent('#toast'))
      for (const page of [p, q])
        assert.deepEqual(await list(page), ['Lick A', 'Lick B'])
      assert.deepEqual(q.errors, [])
      await q.context().close()

      const one = await open()
      await one.keep(licks(100, 100).items)
      await one.lessonAt('a')
      const two = await one.context().newPage()
      await two.goto(url + 'playground.html?lesson=l&item=b')
      await on.settled(two)
      await Promise.all([speed(one, 90), speed(two, 70)])
      await one.until(
        async () => speeds((await one.kept())[0]) === 'a 90, b 70',
        'Only one of them is in the browser',
      )
      assert.deepEqual(one.errors, [])
      await one.context().close()
      return p
    } finally {
      local.close()
    }
  },
  async 'a browser that keeps nothing'() {
    const p = await open()
    await p.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('full', 'QuotaExceededError')
      }
    })
    await p.lesson('Mine')
    await p.waitForSelector(
      '#toast >> text="There isn’t enough browser storage. Download your music before freeing space and trying again."',
    )
    await p.add('chords', 'Chord changes')
    // It is there for as long as the page is.
    await p.waitForTimeout(4500)
    assert.deepEqual(await p.locator('#pieceRows .musicName').allTextContents(), ['Mine'])
    assert.ok(
      await p.isHidden('#toast >> text=enough browser storage'),
      'It says so again and again',
    )
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 300)
    return p
  },
  async 'who plays does not move the camera'() {
    const p = await open('play=moonrise')
    const stands = () => p.evaluate(() => [player.state.view, player.camera()])
    const before = await stands()
    await p.click('#showLayers')
    for (const name of ['player', 'hands', 'player', 'hands', 'hands']) {
      await p.click(`[data-layer=${name}]`)
      await p.settled()
      assert.deepEqual(await stands(), before, name)
    }
    return p
  },
  async 'a lesson from its name to its end'() {
    const p = await open()
    await p.savedFolder('Blues')
    assert.deepEqual(await p.folderNames(), ['Blues'])
    assert.ok(await p.isVisible('#fillLesson'))
    assert.deepEqual(await p.rows(), ['Lesson 1'])
    await p.add('scales', 'Minor pentatonic')
    await p.add('songs', 'Whiskey')
    await p.add('tab')
    assert.deepEqual(await p.rows(), [
      'A minor pentatonic scale',
      'Whiskey Before Breakfast',
      'My TAB',
    ])
    // Another name, for the lesson and for what is in it.
    await p.selectOption('.folderActions', 'rename')
    await p.keyboard.type('Slow blues')
    await p.keyboard.press('Enter')
    assert.deepEqual(await p.folderNames(), ['Slow blues'])
    // Another order.
    const rows = p.locator('.folderBody .catalogRow')
    await rows.nth(2).dragTo(rows.nth(0), { targetPosition: { x: 40, y: 3 } })
    assert.equal((await p.rows())[0], 'My TAB')
    // Away, and back again.
    await rows.nth(1).locator('.piece').click()
    await p.settled()
    await p.click('#choose')
    await p.locator('#titles').getByText('Delete lesson', {exact: true}).click()
    assert.equal((await p.rows()).length, 2)
    await p.click('#toast button')
    assert.equal((await p.rows()).length, 3)
    // It is all still there on the next visit, even for who leaves at once.
    await rows.nth(2).dragTo(rows.nth(0), { targetPosition: { x: 40, y: 3 } })
    const order = await p.rows()
    await p.reload()
    await p.settled()
    assert.deepEqual(await p.folderNames(), ['Slow blues'])
    assert.deepEqual(await p.rows(), order)
    // So is what somebody was still writing.
    await p.locator('#list [data-item]').last().click()
    await p.settled()
    await p.click('#addNote')
    await p.keyboard.type('Slowly at first')
    await p.reload()
    await p.settled()
    assert.ok(
      (await p.kept())[0].items.some((x) => x.notes === 'Slowly at first'),
    )
    await p.deleteFolder()
    assert.deepEqual(await p.folderNames(), [])
    await p.until(async () => !(await p.kept()).length, 'it is still kept')
    await p.click('#toast button')
    assert.deepEqual(await p.folderNames(), ['Slow blues'])
    await p.until(async () => (await p.kept()).length === 1, 'it is not back')
    return p
  },
  async 'the list of a lesson is the lesson, and nothing else'() {
    const local = await serve({
      l: licks(100, 90),
      m: { name: 'Other', created: 2, items: [lick('d', 70)] },
    })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      const list = () => p.locator('.folder:has(.folderBody) button:not(.fileActions)').allTextContents()
      const mine = ['Licks', 'Lick A', 'Add version', 'Lick B', 'Add lesson']
      assert.deepEqual(await list(), mine)
      // A name of a usual length has the whole width, and stays on one line.
      const high = await p.evaluate(() => {
        const name = document.querySelector('#list .piece > span')
        name.textContent = 'Three strums, move on four'
        return name.getBoundingClientRect().height
      })
      assert.ok(high < 24, `${high} pixels high`)
      await p.reload()
      await p.settled()
      // One button asks what to add, and says to which lesson. The lesson stays in sight.
      const focused = (selector) =>
        p.evaluate((s) => document.activeElement.matches(s), selector)
      const asks = async () =>
        (await p.locator('#adder').innerText()).split('\n').filter(Boolean)
      assert.ok(await p.isHidden('#adder'))
      await p.click('#list .more')
      assert.deepEqual(await list(), mine)
      assert.equal((await asks())[0], 'Add a lesson to “Licks”')
      assert.deepEqual(
        await p.locator('#adder [data-add] > span').allTextContents(),
        [
          'Blank lesson',
          'Pick an example',
          'Paste or open music',
          'Write TAB',
          'Write chords and lyrics',
          'Make a chord',
          'Music loop',
          'Ask AI',
        ],
      )
      const [panel, column] = [await p.box('#adder'), await p.box('#list')]
      assert.ok(panel.x >= column.x + column.width, 'It lies over the lesson')
      assert.ok(await focused('#adder [data-add=blank]'))
      await p.keyboard.press('ArrowDown')
      assert.ok(await focused('#adder [data-add=examples]'))
      await p.keyboard.press('ArrowDown')
      assert.ok(await focused('#adder [data-add=paste]'))
      await p.keyboard.press('ArrowDown')
      assert.ok(await focused('#adder [data-add=tab]'))
      await p.keyboard.press('Escape')
      assert.ok(await p.isHidden('#adder'))
      assert.ok(await focused('.more'), 'The keyboard is lost on the way back')
      // One step further, and back again.
      await p.click('#list .more')
      await p.click('#adder [data-add=examples]')
      assert.ok(await p.isVisible('#adder [data-category=songs] button'))
      await p.click('#adder .back')
      assert.ok(await p.isVisible('#adder [data-add=agent]'))
      // A click on anything else is an answer too.
      await p.click('#list [data-item=b]')
      assert.ok(await p.isHidden('#adder'))
      // Another lesson is there at once, and so is this one afterwards.
      await p.click('#list .more')
      await p.expandFolder('m')
      assert.equal(await p.title(), 'Lick B')
      assert.ok(await p.isHidden('#adder'))
      assert.deepEqual(await list(), ['Other', 'Lick D', 'Add lesson'])
      await p.openFolder('l')
      assert.deepEqual(await list(), mine)
      // Also after somebody has thought about another name.
      await p.selectOption('.folderActions', 'rename')
      await p.expandFolder('m')
      assert.deepEqual(await list(), ['Other', 'Lick D', 'Add lesson'])
      // What somebody adds is on, in the lesson.
      await p.add('scales', 'Minor pentatonic')
      assert.deepEqual(await p.rows(), ['Lick D', 'A minor pentatonic scale'])
      const on = p.locator('#list [data-item][aria-current=true] > span')
      assert.equal(await on.textContent(), 'A minor pentatonic scale')
      return p
    } finally {
      local.close()
    }
  },
  async 'the steps are counted once, and each has its name'() {
    const p = await open()
    const { tab } = lick('a', 80)
    await p.keep([
      { id: 'a', title: '1. The bend', play: 'tab', tab, rhythm: 'q q' },
      { id: 'b', title: '2) Bar 1, the question', play: 'tab', tab },
      { id: 'c', title: '12 bars', play: 'tab', tab },
    ])
    await p.goto(url + 'playground.html?lesson=l&item=a')
    await p.locator('#list .fault').waitFor()
    assert.deepEqual(await p.rows(), [
      'The bend',
      'Bar 1, the question',
      '12 bars',
    ])
    // Also over a step that cannot be played, when it is the first thing somebody sees.
    assert.equal((await p.title()).trim(), 'The bend')
    return p
  },
  async 'a name that somebody is typing while an agent writes'() {
    const local = await serve({ l: licks(100) })
    try {
      const p = await open('lesson=l&item=a', { at: local.url })
      await p.selectOption('.folderActions', 'rename')
      await p.keyboard.type('Slow ')
      local.write('l', licks(100, 80))
      await p.waitForTimeout(2500)
      await p.keyboard.type('blues')
      await p.keyboard.press('Enter')
      assert.deepEqual(await p.folderNames(), ['Slow blues'])
      await p.waitForSelector('#list [data-item=b]')
      await p.until(
        () => local.read('l').name === 'Slow blues',
        () => 'It is called ' + local.read('l').name,
      )
      assert.equal(speeds(local.read('l')), 'a 100, b 80')
      return p
    } finally {
      local.close()
    }
  },
  async 'one click is enough, also out of a name'() {
    const p = await open('')
    // The name is not finished with Enter here, but by going on.
    await p.click('#newPiece')
    await p.keyboard.type('Blues')
    await p.openAdder()
    await p.click('#adder [data-add=examples]')
    const examples = p.locator('#adder [data-category] button')
    assert.ok(await examples.first().isVisible(), 'The click was lost')
    // The sidebar is drawn anew when the button is up again.
    await p.until(
      async () => await p.locator('#pieceRows .musicName').innerText() === 'Blues',
      'The file name is missing',
    )
    await examples.first().click()
    await p.settled()
    await p.click('#pieceRows .addVersion')
    await p.keyboard.type('Slowly')
    await p.click('#pieceRows .musicName')
    await p.settled()
    assert.equal(await p.locator('#pieceRows .partName').innerText(), 'Slowly')
    assert.equal((await p.title()).trim(), 'Blues')
    await p.click('#pieceRows .musicName')
    await p.keyboard.type('Slow blues')
    await p.choose('moonrise')
    await p.settled()
    assert.equal(await p.title(), 'Paper Moonrise')
    await p.click('#library')
    await p.settled()
    assert.equal(await p.title(), 'Slow blues')
    assert.equal(await p.locator('#pieceRows .musicName').innerText(), 'Slow blues')
    return p
  },
  async 'a note is called by its name, and its octave is a switch'() {
    const p = await open('play=moonrise')
    const words = async () => {
      await p.waitForTimeout(300)
      return p
        .locator('#stage svg [data-text]')
        .evaluateAll((all) => all.map((el) => el.dataset.text))
    }
    const plain = /^[A-G][♭♯]*$/
    // Whatever is on starts with the names of its notes.
    for (const id of ['moonrise', 'scale.major', 'arpeggio.maj7', 'shape']) {
      await p.choose(id)
      assert.equal(await p.inputValue('#labels :checked'), 'note', id)
      const all = await words()
      assert.ok(all.length, id + ' has no labels')
      for (const word of all) assert.match(word, plain, id)
    }
    // What somebody taps says the same.
    await p.click('#stage svg [data-text]')
    await p.waitForFunction(() =>
      /^[A-G][♭♯]?, string \d/.test(
        document.querySelector('#caption').textContent,
      ),
    )
    assert.ok(!(await p.isChecked('#octaves')))
    await p.check('#octaves')
    assert.ok((await words()).every((word) => /\d$/.test(word)))
    // It stays for whatever comes next, and in the address.
    await p.choose('moonrise')
    assert.ok((await words()).every((word) => /\d$/.test(word)))
    assert.match(p.url(), /octaves=1/)
    await p.reload()
    await p.settled()
    assert.ok(await p.isChecked('#octaves'))
    // It belongs to the names of notes, and is there with nothing else.
    for (const [value, there] of Object.entries({
      ...{ note: true, all: true, finger: false, interval: false },
    })) {
      await p.check(`#labels [value=${value}]`)
      assert.equal(await p.isVisible('#octaves'), there, value)
    }
    await p.check('#labels [value=note]')
    await p.uncheck('#octaves')
    for (const word of await words()) assert.match(word, plain)
    return p
  },
  async 'one tempo beside Play, in BPM'() {
    const p = await open('play=moonrise')
    const state = () =>
      p.evaluate(() => ({ time: player.time(), long: player.duration() }))
    const bpm = async () => +(await p.inputValue('#bpm'))
    const type = async (n) => {
      await p.fill('#bpm', String(n))
      await p.press('#bpm', 'Enter')
      await p.settled()
    }
    // How fast the music goes by, against its own time.
    const pace = async () => {
      await p.evaluate(() => player.play(4000))
      await p.waitForFunction(() => player.time() > 4100)
      const [from, start] = [(await state()).time, Date.now()]
      await p.waitForTimeout(700)
      const now = ((await state()).time - from) / (Date.now() - start)
      await p.evaluate(() => player.pause())
      return now
    }
    assert.equal(await p.locator('#choices #bpm').count(), 0)
    assert.equal(await p.textContent('#unit'), 'BPM')
    assert.ok(await p.isHidden('#speed'))
    const [play, tempo] = [await p.box('#play'), await p.box('#tempo')]
    assert.ok(Math.abs(play.y - tempo.y) < 12, 'It is not beside Play')
    // A song has its own tempo, and goes slower or faster from there.
    const own = songs.find((x) => x.id === 'moonrise').bpm
    assert.equal(await bpm(), own)
    assert.equal(await p.locator('.bar #half, .bar #normal').count(), 0)
    assert.ok(await p.isHidden('#actualTempo'))
    await p.click('#faster')
    assert.equal(await bpm(), 5 * Math.floor(own / 5 + 1))
    await p.click('#slower')
    await type(own / 2)
    const half = await pace()
    assert.ok(Math.abs(half - 0.5) < 0.15, `half of it runs at ${half}`)
    // Every piece has one of its own, and keeps it.
    await p.choose('scale.major')
    assert.equal(await bpm(), 96)
    const before = await state()
    await p.evaluate(() => player.seek(player.duration() / 2))
    await type(48)
    const after = await state()
    assert.ok(Math.abs(after.long / before.long - 2) < 0.1, 'It is not slower')
    const place = after.time / after.long
    assert.ok(Math.abs(place - 0.5) < 0.05, `It went from half to ${place}`)
    await p.choose('moonrise')
    assert.equal(await bpm(), own / 2)
    // Nobody can type a tempo that there is not.
    await type(9999)
    assert.ok((await bpm()) <= 300)
    await p.fill('#bpm', '')
    await p.press('#bpm', 'Tab')
    assert.ok((await bpm()) >= 20)
    // A bend has no beat. It goes by its own speed.
    await p.choose('technique.Bend')
    assert.equal(await p.textContent('#unit'), '%')
    assert.equal(await bpm(), 100)
    await type(50)
    const slow = await p.evaluate(async () => {
      await player.play(0)
      const [from, start] = [player.time(), performance.now()]
      await new Promise((done) => setTimeout(done, 700))
      const now = (player.time() - from) / (performance.now() - start)
      player.pause()
      return now
    })
    assert.ok(Math.abs(slow - 0.5) < 0.2, `half of it runs at ${slow}`)
    await p.choose('technique.Slide')
    assert.equal(await bpm(), 100)
    // A chord that only stands there has none.
    await p.choose('shape')
    assert.ok(await p.isHidden('#tempo'))
    return p
  },
  async 'a song keeps its tempo in a lesson, and own cues are not lost by it'() {
    const p = await open()
    await p.lesson('Mine')
    await p.add('songs', 'Whiskey')
    const saved = async () => (await p.kept())[0].items
    await p.fill('#bpm', '60')
    await p.press('#bpm', 'Enter')
    await p.until(async () => (await saved())[0]?.bpm === 60, 'It is not kept')
    await p.reload()
    await p.settled()
    assert.equal(await p.inputValue('#bpm'), '60')
    // Somebody writes their own cues for a scale, and then wants them slower.
    await p.choose('scale.major')
    await p.click('#tools')
    const cues = JSON.parse(await p.inputValue('#cues'))
    cues[0].caption = 'Mine'
    await p.fill('#cues', JSON.stringify(cues))
    await p.click('#apply')
    await p.waitForFunction(() => player.time() > 50)
    await p.evaluate(() => player.pause())
    const long = await p.evaluate(() => player.duration())
    await p.fill('#bpm', '48')
    await p.press('#bpm', 'Enter')
    await p.settled()
    const mine = async () => JSON.parse(await p.inputValue('#cues'))[0].caption
    assert.equal(await mine(), 'Mine')
    assert.equal(await p.evaluate(() => player.duration()), long)
    await p.choose('moonrise')
    await p.choose('scale.major')
    assert.equal(await mine(), 'Mine')
    assert.equal(await p.inputValue('#bpm'), '48')
    // They still go at half of the tempo that they were written for.
    const pace = await p.evaluate(async () => {
      await player.play(1000)
      const [from, start] = [player.time(), performance.now()]
      await new Promise((done) => setTimeout(done, 700))
      const now = (player.time() - from) / (performance.now() - start)
      player.pause()
      return now
    })
    assert.ok(Math.abs(pace - 0.5) < 0.2, `They run at ${pace}`)
    return p
  },
  async 'the examples are there for whoever comes from a lesson'() {
    const p = await open()
    await p.lesson('Mine')
    await p.add('scales', 'Minor pentatonic')
    await p.reload()
    await p.settled()
    await p.choose('moonrise')
    await p.settled()
    assert.equal(await p.textContent('#title'), 'Paper Moonrise')
    await p.evaluate(() => player.play(0))
    await p.waitForFunction(() => player.time() > 100)
    return p
  },
  async 'an example goes into a lesson as it is set'() {
    const p = await open('')
    await p.lesson('Mine')
    await p.choose('scale.minor', { way: 'hybrid' })
    await p.selectOption('#key', 'E')
    await p.settled()
    await p.click('[data-kind=electric]')
    await p.settled()
    await p.click('#keep')
    await p.click('#lessons button >> text=Mine')
    // The named draft already has one blank row while its save is pending.
    await p.until(async () => (await p.kept())[0]?.items[0]?.play === 'scale', 'scale not saved')
    const [{ items }] = await p.kept()
    const { play, root, type, way, guitar } = items[0]
    assert.deepEqual(
      { play, root, type, way, guitar },
      {
        ...{ play: 'scale', root: 'E', type: 'minor' },
        ...{ way: 'hybrid', guitar: 'electric' },
      },
    )
    // Each piece of a lesson has layers of its own, and leaves those of the examples.
    await p.click('#library')
    await p.settled()
    await p.click('#showLayers')
    await p.click('[data-layer=player]')
    await p.settled()
    await p.choose('scale.minor')
    await p.settled()
    assert.ok(await p.evaluate(() => player.layers().player))
    await p.click('#library')
    await p.settled()
    assert.ok(!(await p.evaluate(() => player.layers().player)))
    return p
  },
  async 'a demo that only a link opens goes into a lesson'() {
    const p = await open()
    await p.savedFolder('Mine')
    const names = {}
    for (const link of [
      ...['program=barre', 'program=scale', 'program=parts', 'program=midi'],
      ...['program=lesson', 'program=motion&clip=Fingerstyle'],
    ]) {
      await on.demo(p, link)
      names[link] = await p.title()
      await p.click('#keep')
      await p.click('#lessons button >> text=Mine')
    }
    await p.reload()
    await p.settled()
    await p.openFolder()
    await p.settled()
    assert.deepEqual(await p.rows(), Object.values(names))
    for (const row of await p.locator('#list [data-item]').all()) {
      if (await row.getAttribute('aria-current') !== 'true') await row.click()
      await p.settled()
      assert.ok(await p.isHidden('#note.error'), await p.title())
      assert.ok(
        (await p.isVisible('#play')) || (await p.isVisible('#strum')),
        (await p.title()) + ' has nothing to hear',
      )
    }
    return p
  },
  async 'words are never anything but words'() {
    const p = await open()
    const evil = '<img src=x onerror=alert(1)>'
    await p.evaluate((evil) => {
      const item = {
        ...{ id: 'a', title: evil, play: 'chords', way: 'pick' },
        ...{ sheet: [evil, '[G]la [C]la ' + evil], notes: evil },
        show: ['sheet', 'notes', 'chords'],
      }
      localStorage.setItem(
        'fretroom.lessons',
        JSON.stringify([
          { id: 'evil', name: evil, created: 1, items: [item], rev: '1' },
        ]),
      )
    }, evil)
    let asked = 0
    p.on('dialog', (d) => (asked++, d.dismiss()))
    await p.goto(url + 'playground.html?lesson=evil')
    await p.settled()
    assert.equal(await p.title(), evil)
    assert.deepEqual(await p.folderNames(), [evil])
    assert.ok((await p.textContent('#onSheet')).includes(evil))
    await p.click('#parts [data-part=notes]')
    assert.ok((await p.textContent('#onNotes')).includes(evil))
    await p.click('#choose')
    assert.equal(await p.locator('img').count(), 0)
    assert.equal(asked, 0)
    return p
  },
  async 'the words of a lesson can be read'() {
    const words = [
      'This is the heart of the change. Ring finger on the thickest string, fret 3.',
      'Middle finger on the next string, fret 2. Move both as one.',
      'Go slowly, and look at the hand only when it is wrong.',
    ]
    const tab = (all) => [
      ...['e', 'B', 'G', 'D'].map((s) => `${s}|${all.replace(/\d/g, '-')}|`),
      ...['A', 'E'].map((s) => `${s}|${all}|`),
    ]
    const items = [
      { id: 'short', tab: tab('2---2---') },
      {
        ...{ id: 'long', tab: tab('2-3-2-3-2-3-2-3-'.repeat(4)) },
        notes: [...words, ...words, ...words, ...words],
      },
    ].map((x) => ({
      ...{ title: x.id, play: 'tab', each: 'quarter', bpm: 60 },
      ...{ show: ['tab', 'fingers'], notes: words, ...x },
    }))
    let p
    for (const width of [1440, 880]) {
      await p?.context().close()
      p = await open('', { width, height: 900 })
      await p.keep(items)
      const more = () => p.evaluate(() => 'more' in paper.dataset)
      await p.lessonAt('short')
      // One row over the sheet is enough.
      const [finger, zoom] = [await p.box('#fingers'), await p.box('#zoom')]
      const middle = (b) => b.y + b.height / 2
      assert.ok(
        Math.abs(middle(finger) - middle(zoom)) < 4,
        `${width}: two rows`,
      )
      await p.click('#parts [data-part=notes]')
      const [sheet, text] = [
        await p.box('#paper'),
        await p.box('#onNotes .words'),
      ]
      const [end, edge] = [text.y + text.height, sheet.y + sheet.height]
      assert.ok(end <= edge, `${end - edge} pixels of the words are cut off`)
      assert.equal(await more(), false)
      // What does not fit fades out, until somebody has scrolled there.
      await p.lessonAt('long')
      await p.click('#parts [data-part=notes]')
      assert.equal(await more(), true, `${width}: nothing says there is more`)
      await p.evaluate(() => paper.scrollTo(0, 9999))
      await p.until(async () => !(await more()), 'Still more at the end')
    }
    // A click on the words is the way to write them.
    await p.lessonAt('short')
    await p.click('#onNotes .words')
    assert.equal(await p.inputValue('#onNotes textarea'), words.join('\n'))
    return p
  },
  async 'signs that a guitarist knows from paper'() {
    const p = await open()
    await p.keep([
      {
        ...{ id: 'a', title: 'Lick', play: 'tab', bpm: 72, guitar: 'electric' },
        tab: [
          ...['e|-----------------|', 'B|-----------------|'],
          ...['G|-7b9---7p5---7~--|', 'D|-----------------|'],
          ...['A|-----------------|', 'E|-----------------|'],
        ],
        rhythm: 'q qt et q',
      },
    ])
    await p.lessonAt('a')
    const boxes = (s) =>
      p.$$eval('#tab ' + s, (all) =>
        all.map((el) => el.getBoundingClientRect().toJSON()),
      )
    const chip = async (text) =>
      (await p.locator('#tab g', { hasText: text }).first().boundingBox()) ?? {}
    // An arc from the note to what becomes of it: the bend, and the pull-off.
    const arcs = await boxes('.arc')
    assert.equal(arcs.length, 2)
    for (const [i, text] of ['b9', 'p5'].entries()) {
      const { x, width } = await chip(text)
      const end = arcs[i].x + arcs[i].width
      assert.ok(Math.abs(end - (x + width / 2)) < 4, `${text}: ${end} for ${x}`)
    }
    // A shake has a wave, once.
    assert.equal((await boxes('.shake')).length, 1)
    // The 3 of a triplet stands in a bracket over all that belong to it.
    const [bracket] = await boxes('.bracket'),
      stems = await boxes('.stem')
    assert.ok(bracket.x <= stems[1].x + 1, 'it begins too late')
    assert.ok(bracket.right >= stems[2].x - 1, 'it ends too early')
    return p
  },
  async 'a TAB that fits stays where it is'() {
    const p = await open()
    await p.click('#play')
    await p.waitForFunction(() => player.time() > 12000, null, {
      timeout: 40_000,
    })
    assert.equal(await p.evaluate(() => paper.scrollTop), 0)
    return p
  },
  async 'a fresh studio opens the first local piece'() {
    const local = await serve({ l: licks(100, 90) })
    try {
      const p = await open('', { at: local.url })
      assert.equal(await p.title(), 'Lick A')
      await p.openFolder('l')
      await p.settled()
      assert.equal(await p.title(), 'Lick A')
      return p
    } finally {
      local.close()
    }
  },
  async 'on a narrow window and on a phone'() {
    let p
    for (const [width, height] of [
      [880, 860],
      [390, 800],
    ]) {
      await p?.context().close()
      p = await open('play=moonrise', { width, height })
      const wide = () =>
        p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok((await wide()) <= 0, `${await wide()} pixels too wide`)
      const play = await p.box('#play')
      assert.ok(play.y + play.height <= height, 'Play is out of sight')
      const tempo = await p.box('#bpm')
      assert.ok(tempo.y + tempo.height <= height, 'Tempo is out of sight')
      assert.ok(await p.isVisible('.docs'))
      assert.ok(await p.isVisible('#library'))
      await p.click('#library')
      assert.ok(await p.isVisible('#newPiece'))
      await p.lesson('A lesson with a rather long name')
      await p.openAdder()
      assert.ok((await wide()) <= 0, `with a lesson at ${width}`)
      // What goes first is asked in full sight.
      const asks = await p.box('#adder')
      assert.ok(asks.x >= 0 && asks.x + asks.width <= width, 'It is cut off')
      assert.ok(asks.y >= 0 && asks.y + asks.height <= height, 'It is too tall')
      await p.add('chords', 'Chord changes')
      assert.ok((await wide()) <= 0, `with a chord sheet at ${width}`)
    }
    return p
  },
}

const left = Object.entries(checks).filter(([name]) =>
  (process.env.ONLY ?? '').split('|').some((part) => name.includes(part)),
)
const all = left.length,
  faults = []
const run = async () => {
  for (let next; (next = left.shift());) {
    const [name, check] = next,
      since = Date.now()
    try {
      const page = await check()
      assert.deepEqual(page.errors, [])
      await page.context().close()
    } catch (e) {
      faults.push(`${name}: ${e.stack.split('\n').slice(0, 12).join('\n')}`)
    }
    if (process.env.SHOW) console.log(name, Date.now() - since, 'ms')
  }
}
try {
  await Promise.all(Array.from({ length: +process.env.JOBS || 4 }, run))
  if (faults.length) throw Error(faults.join('\n\n'))
  console.log(`PASS ${all} checks of the examples, the sheet and lessons`)
} finally {
  await browser.close()
  await server.close()
}
