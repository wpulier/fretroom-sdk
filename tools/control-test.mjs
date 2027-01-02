import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { promisify } from 'node:util'
const tmp = mkdtempSync(join(tmpdir(), 'fretroom-control-'))
const version = JSON.parse(readFileSync('sdk-manifest.json')).version
const sample = JSON.parse(readFileSync('examples/session-study.json'))
let browser, server
const home = join(tmp, 'Fretroom-lessons')
const cli = async (tool, args = {}) => {
  try {
    const { stdout } = await promisify(execFile)(
      'python3',
      ['control.py', tool, JSON.stringify(args)],
      { cwd: home, maxBuffer: 16000000 },
    )
    return JSON.parse(stdout)
  } catch (e) {
    if (e.stdout) return JSON.parse(e.stdout)
    throw e
  }
}
try {
  execFileSync('python3', [
    '-m',
    'zipfile',
    '-e',
    'dist/downloads/fretroom-lessons-' + version + '.zip',
    tmp,
  ])
  server = spawn('python3', ['start.py', '--port', '5532'], {
    cwd: home,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const url = (await once(server.stdout.setEncoding('utf8'), 'data'))[0].match(
    /http:\/\/\S+/,
  )[0]
  assert.equal(
    (await fetch(url + 'control', { method: 'POST', body: '{}' })).status,
    403,
  )
  assert.equal((await fetch(url + 'lessons/.controller')).status, 404)
  assert.deepEqual(await cli('open_studio'), {
    ok: true,
    connected: false,
    url,
  })
  browser = await chromium.launch({
    executablePath: process.env.CHROME,
    channel: process.env.CHROME ? undefined : 'chrome',
    args: [
      '--mute-audio',
      '--enable-unsafe-swiftshader',
      ...(process.env.FLAT
        ? ['--disable-webgl', '--disable-features=WebGPU']
        : []),
    ],
  })
  const page = await browser.newPage()
  if (process.env.SOFTWARE_GL) page.setDefaultTimeout(180000)
  const errors = []
  page.on('pageerror', (e) => {
    console.log('page error', e)
    errors.push(e)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 200))
  })
  // The player is published before the local EventSource opens. A command
  // sent in that interval has no receiver after a navigation.
  const ready = () =>
    page.waitForFunction(
      () =>
        !!window.player &&
        document.querySelector('#connectionInfo').textContent.startsWith('Local player ready.'),
      null,
      { timeout: process.env.SOFTWARE_GL ? 180000 : 90000 },
    )
  const open = async () => {
    await page.goto(page.url().startsWith(url) ? page.url() : url)
    await ready()
    for (let i = 0; i < 10; i++) if ((await cli('capabilities')).ok) return
    throw Error('No controller')
  }
  await open()
  assert.deepEqual(await cli('open_studio'), { ok: true, connected: true, url })
  const item = sample.items[0]
  const doc = { lesson: 'interval', name: sample.name, item }
  const checked = await cli('validate', { ...doc, events: true })
  assert.equal(checked.events?.length, 5, JSON.stringify(checked))
  assert.equal(checked.ok, true, JSON.stringify(checked))
  const first = await cli('apply', doc)
  console.log('Applied with', first.backend)
  assert.equal(first.ok, true)
  assert.equal(first.duration, 3750)
  assert.equal(await page.locator('#title').textContent(), item.title)
  const inspect = () => cli('inspect', { events: true })
  let current = await inspect()
  assert.equal(current.events.length, 5)
  assert.equal(current.document.rev, first.rev)
  const rev = first.rev
  assert.equal(
    (await cli('apply', { rev, item: { ...item, id: undefined } })).ok,
    false,
  )
  assert.equal((await inspect()).document.rev, rev)
  const edit = {
    event: 'third',
    section: 'shape',
    occurrence: 2,
    patch: { notes: [{ string: 1, fret: 1 }] },
  }
  const bad = await cli('apply', {
    rev,
    edits: [{ ...edit, patch: { notes: [{ string: 1, fret: 30 }] } }],
  })
  assert.equal(bad.ok, false)
  assert.equal((await inspect()).document.rev, rev)
  const change = await cli('apply', { rev, edits: [edit] })
  assert.equal(change.ok, true, JSON.stringify(change))
  current = await inspect()
  assert.equal(current.events[1].notes[0].fret, 0)
  assert.equal(current.events[3].notes[0].fret, 1)
  assert.equal((await cli('apply', { rev, edits: [edit] })).ok, false)
  const undo = await cli('undo')
  assert.equal(undo.ok, true, JSON.stringify(undo))
  assert.equal((await inspect()).events[3].notes[0].fret, 0)
  const loop = await cli('transport', {
    phrase: 'second',
    mode: 'practice',
    speed: 0.5,
  })
  assert.deepEqual(loop.clock.loop, [2500, 3750])
  assert.equal(loop.clock.time, 2500)
  assert.equal(loop.clock.speed, 0.5)
  assert.equal(
    (await cli('direct', { shot: { view: 'thumb', labels: 'finger' } })).ok,
    true,
  )
  const frame = await cli('preview', { type: 'frame', at: 500 })
  assert.equal(frame.media?.mimeType, 'image/jpeg', frame.error)
  assert.ok(frame.media.data.length > 2000)
  const contrast = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/jpeg;base64,' + data
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0, 120, 80)
    const rgb = ctx
      .getImageData(0, 0, 120, 80)
      .data.filter((_, i) => i % 4 !== 3)
    return Math.max(...rgb) - Math.min(...rgb)
  }, frame.media.data)
  assert.ok(contrast > 40, 'Preview must contain the rendered guitar')
  const audio = await cli('preview', { type: 'audio', at: 0, duration: 500 })
  assert.equal(audio.media?.mimeType, 'audio/wav', audio.error)
  const wav = Buffer.from(audio.media.data, 'base64')
  assert.equal(wav.length, 96044)
  assert.ok(wav.subarray(44).some((x) => x))
  await page.locator('#play').click()
  await page.waitForFunction(() =>
    document.getElementById('play').innerText.includes('Pause'),
  )
  const paused = await cli('transport', { action: 'pause' })
  assert.equal(paused.clock.playing, false)
  await open()
  assert.equal((await inspect()).events[3].notes[0].fret, 0)
  await page.locator('#list .more').click()
  await page.locator('#adder [data-add=music]').click()
  await page.waitForFunction(
    () =>
      window.player.state.key === 'music' &&
      document.querySelector('#phrase button[value=upper]'),
  )
  assert.equal(await page.locator('#mode').count(), 0)
  await page.click('#range')
  await page.click('#phrase button[value=upper]')
  current = await inspect()
  assert.equal(current.duration, 6000)
  assert.equal(
    await page.locator('#views [aria-pressed=true]').getAttribute('data-view'),
    process.env.FLAT ? 'neck' : 'front',
  )
  assert.deepEqual(current.clock.loop, [3000, 6000])
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  if (process.env.FLAT) {
    await page.setViewportSize({ width: 390, height: 800 })
    const size = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.querySelector('#play').getBoundingClientRect().bottom,
    ])
    assert.ok(size[0] <= 390 && size[1] <= 800, JSON.stringify(size))
    // Allow the page to finish saving the locally added step.
    await page.waitForFunction(async () =>
      (await (await fetch('lessons')).json()).some((l) => l.items.length === 2),
    )
    const state = await inspect()
    const copy = await cli('apply', {
      rev: state.document.rev,
      itemId: state.item,
      edits: [{ expand: true }, { event: 'event-1', patch: { velocity: 0.4 } }],
      saveAs: { id: 'softer', title: 'Softer first note' },
    })
    assert.equal(copy.ok, true, JSON.stringify(copy))
    const result = await inspect()
    assert.equal(result.document.items[1].music.kind, 'scale')
    assert.equal(result.document.items[2].music.events[0].velocity, 0.4)
    assert.equal((await cli('undo')).ok, true)
    assert.equal((await inspect()).document.items.length, 2)
  }
  const control = execFileSync('python3', ['control.py', 'mcp'], {
    cwd: home,
    input:
      [
        {
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-06-18', capabilities: {} },
        },
        { method: 'notifications/initialized' },
        { id: 2, method: 'tools/list' },
        {
          id: 3,
          method: 'tools/call',
          params: { name: 'inspect', arguments: { events: true } },
        },
      ]
        .map((msg) => JSON.stringify({ jsonrpc: '2.0', ...msg }))
        .join('\n') + '\n',
  })
  const [hello, list, reply] = control
    .toString()
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line).result)
  assert.equal(hello.serverInfo.name, 'fretroom')
  assert.ok(list.tools.some((t) => t.name === 'collections'))
  assert.deepEqual(list.tools.find((t) => t.name === 'rename').inputSchema.required,
    ['set', 'rev', 'name'])
  assert.ok(list.tools.some((t) => t.name === 'open_studio'))
  assert.deepEqual(
    list.tools.find((t) => t.name === 'save_music').inputSchema.required,
    ['music'],
  )
  assert.equal(reply.isError, false)
  assert.equal(JSON.parse(reply.content[0].text).events.length, 8)
  if (process.env.FLAT) {
    // Round-trip both unscripted pieces through the player and local files.
    await page.setViewportSize({ width: 1160, height: 790 })
    const file = readFileSync('examples/string-crossings.json')
    const set = JSON.parse(file)
    const upload = async (buffer) =>
      page.locator('#setFile').setInputFiles({
        name: 'Set.json',
        mimeType: 'application/json',
        buffer,
      })
    await upload(file)
    await page.waitForFunction(() =>
      document.querySelector('#phrase button[value=b]'),
    )
    await page.waitForFunction(async () =>
      (await (await fetch('lessons')).json()).some(
        (l) => l.name === 'String crossings',
      ),
    )
    const lib = (await cli('list')).sets
    const saved = lib.find((s) => s.name === set.name)
    assert.deepEqual(
      saved.pieces.map((p) => p.id),
      set.items.map((p) => p.id),
    )
    let now = await inspect()
    assert.equal(now.set, saved.id)
    assert.equal(now.pieceId, 'two-voices')
    assert.equal(now.events.length, 16)
    assert.deepEqual(now.clock.loop, [0, 9600])
    assert.deepEqual(
      now.sections.map((p) => [p.id, p.from, p.to]),
      [
        ['a', 0, 3200],
        ['b', 3200, 6400],
        ['c', 6400, 9600],
      ],
    )
    assert.equal(await page.locator('#mode').count(), 0)
    const patch = { view: 'fret', labels: 'interval', labelStyle: 'through' }
    now = await cli('transport', { action: 'play', section: 'b' })
    assert.equal(now.clock?.playing, true, JSON.stringify(now))
    assert.deepEqual(now.clock.loop, [3200, 6400])
    now = await cli('direct', { shot: patch })
    assert.deepEqual(now.controls, patch)
    assert.equal(await page.locator('#labels :checked').inputValue(), 'interval')
    const requests = []
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.includes('/audio/')) requests.push(r.url())
    })
    const warm = await cli('validate', {
      set: saved.id,
      piece: { ...set.items[1], id: 'two-voices' },
    })
    assert.equal(warm.ok, true)
    // Simulate switching to chat. A hidden tab retains the audio clock and listener.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: true,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const beforeSwitch = await inspect()
    assert.equal(beforeSwitch.clock.playing, true)
    const edit = await cli('apply', {
      set: saved.id,
      rev: (await inspect()).document.rev,
      piece: { ...set.items[1], id: 'two-voices' },
    })
    assert.equal(edit.ok, true, JSON.stringify(edit))
    assert.deepEqual(edit.controls, patch)
    assert.notEqual(edit.clock.time, beforeSwitch.clock.time)
    await page.evaluate(() => {
      delete document.hidden
      document.dispatchEvent(new Event('visibilitychange'))
    })
    assert.deepEqual(requests, [])
    assert.equal(edit.clock.playing, true)
    assert.deepEqual(edit.clock.loop, [3200, 6400])
    assert.equal((await inspect()).events.length, 12)
    const lens = await cli('direct', {
      shot: { view: 'pick', camera: { orbit: [0.3, -0.24], zoom: 0.55 } },
    })
    assert.equal(lens.labels, 'interval')
    assert.equal(lens.clock.playing, true)
    assert.equal(
      (await cli('direct', { shot: { labels: 'note' } })).controls.view,
      'pick',
    )
    assert.equal(await page.locator('#labels :checked').inputValue(), 'note')
    await cli('transport', { action: 'pause' })
    assert.equal((await cli('undo')).ok, true)
    const choose = async (text) => {
      await page.locator('#choose').click()
      await page.locator('#titles').getByText(text, { exact: true }).click()
    }
    await choose('Save a copy')
    await page.waitForFunction(async () =>
      (await (await fetch('lessons')).json()).some(
        (l) => l.name === 'String crossings' && l.items.length === 3,
      ),
    )
    now = await inspect()
    assert.equal(now.document.items.length, 3)
    assert.notEqual(now.pieceId, 'two-voices')
    const download = page.waitForEvent('download')
    await choose('Download folder')
    const downloaded = readFileSync(await (await download).path())
    const exported = JSON.parse(downloaded)
    assert.equal(exported.items.length, 3)
    for (const [i, piece] of exported.items.entries()) {
      assert.deepEqual(piece.music, set.items[i === 1 ? 1 : 0].music)
      assert.equal(piece.directions, undefined)
      assert.equal(piece.phrases, undefined)
    }
    await open()
    const opened = await cli('open', {
      set: saved.id,
      pieceId: 'two-voices-easy',
    })
    assert.equal(opened.ok, true, JSON.stringify(opened))
    assert.equal(opened.pieceId, 'two-voices-easy')
    assert.equal((await inspect()).events.length, 12)
    assert.deepEqual(opened.controls, {})
    await upload(downloaded)
    // The local server sees a write before the player has changed selection.
    await page.locator('#musicDialog').waitFor({ state: 'hidden' })
    await page.waitForFunction(
      async () =>
        (await (await fetch('lessons')).json()).filter((l) =>
          l.name.startsWith('String crossings'),
        ).length === 2,
    )
    const restored = await inspect()
    assert.notEqual(restored.set, saved.id)
    // Each new upload owns its raw source. A file cannot supply its own approval record.
    const notation = ({ importInfo, ...piece }) => piece
    assert.deepEqual(restored.document.items.map(notation), exported.items.map(notation))
    for (const [i, piece] of restored.document.items.entries()) {
      assert.ok(piece.importInfo.sourceKey)
      assert.notEqual(piece.importInfo.sourceKey, exported.items[i].importInfo?.sourceKey)
    }
    console.log(
      'PASS import, play section, live edits and views, save a copy, download, reload and reopen',
    )
  }
  // A connected assistant supplies only the score. No inspect, validation,
  // transport, player, or camera instructions are necessary.
  await page.goto(url)
  await ready()
  const song = {
    kind: 'song',
    bpm: 120,
    sections: [
      {
        name: 'Pulse',
        music: {
          kind: 'notes',
          notes: [{ string: 2, fret: 1, finger: 1 }, 'E4'],
        },
      },
      { name: 'Change', music: { kind: 'chord', chord: 'Am' } },
    ],
  }
  // Let Playwright service the planner worker while the MCP call is pending.
  const request = promisify(execFile)('python3', ['control.py', 'mcp'], {
    cwd: home,
  })
  request.child.stdin.end(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'save_music', arguments: { music: song } },
    }) + '\n',
  )
  const message = (await request).stdout
  const savedScore = JSON.parse(JSON.parse(message).result.content[0].text)
  assert.equal(savedScore.ok, true, JSON.stringify(savedScore))
  assert.equal(savedScore.set, 'music')
  assert.equal(savedScore.setName, 'My Pieces')
  assert.equal(savedScore.file, join(home, 'lessons', 'music.json'))
  assert.deepEqual(
    savedScore.sections.map((p) => p.id),
    ['section-1', 'section-2'],
  )
  assert.equal(savedScore.duration, 1000)
  assert.equal(savedScore.camera, undefined)
  const stored = () => JSON.parse(readFileSync(savedScore.file))
  const firstPiece = stored().items[0]
  assert.equal(firstPiece.id, savedScore.pieceId)
  assert.equal(firstPiece.music.sections[0].music.notes[0].finger, 1)
  assert.deepEqual(Object.keys(firstPiece).sort(), [
    'id',
    'music',
    'play',
    'title',
  ])
  assert.deepEqual((await inspect()).clock.loop, [0, 1000])
  assert.equal(await page.locator('#mode').count(), 0)
  const sheet = {
    kind: 'sheet',
    text: '[C:2]Start [G:2]here\n[Am]Finish',
    bpm: 120,
  }
  const other = await cli('save_music', sheet)
  assert.equal(other.ok, true, JSON.stringify(other))
  assert.equal(other.duration, 4000)
  assert.equal(other.file, savedScore.file)
  assert.notEqual(other.pieceId, savedScore.pieceId)
  assert.equal(stored().items.length, 2)
  assert.equal(stored().items[1].music.text, sheet.text)
  assert.equal(stored().items[1].sheet, undefined)
  assert.match(await page.locator('#onSheet').innerText(), /Finish/)
  // The same G reads as the fifth of C and the root of G as the sheet changes.
  const intervals = await cli('direct', {
    shot: { view: 'fret', labels: 'interval' },
  })
  assert.equal(intervals.ok, true, JSON.stringify(intervals))
  for (const [at, degree] of [
    [0, '5'],
    [1000, '1'],
    [0, '5'],
  ]) {
    await page.evaluate((ms) => player.seek(ms), at)
    await page.waitForFunction(
      (degree) =>
        document.querySelector('#stage [data-string="3"][data-fret="0"]')
          ?.dataset.text === degree,
      degree,
    )
  }
  const updated = {
    music: { kind: 'scale', root: 'D' },
    set: other.set,
    pieceId: other.pieceId,
    rev: other.rev,
  }
  const invalid = await cli('save_music', {
    music: { kind: 'events', events: [{ notes: [{ string: 7, fret: 99 }] }] },
  })
  assert.equal(invalid.ok, false)
  assert.equal(
    (await cli('save_music', { ...updated, rev: savedScore.rev })).ok,
    false,
  )
  assert.equal(
    (await cli('save_music', { ...updated, rev: undefined })).ok,
    false,
  )
  assert.equal((await inspect()).document.rev, other.rev)
  const revised = await cli('save_music', updated)
  assert.equal(revised.ok, true, JSON.stringify(revised))
  assert.equal(stored().items.length, 2)
  assert.equal(stored().items[1].music.root, 'D')
  assert.deepEqual(stored().items[0].music, firstPiece.music)
  assert.equal(new URL(savedScore.url).pathname, new URL(url).pathname)
  assert.equal((await page.goto(savedScore.url)).status(), 200)
  await ready()
  assert.equal((await inspect()).pieceId, savedScore.pieceId)
  console.log(
    'PASS music-only MCP save, automatic sections, sheets, revision checks and reopen',
  )
  const retry = { music: { kind: 'scale', root: 'C' }, requestId: 'once-123' }
  const one = await cli('save_music', retry)
  assert.equal(one.ok, true, JSON.stringify(one))
  assert.deepEqual(await cli('save_music', retry), one)
  assert.equal(
    (await cli('save_music', { ...retry, title: 'another' })).ok,
    false,
  )
  assert.equal(stored().items.length, 3)
  const variation = {
    set: one.set, rev: one.rev, variationOf: one.pieceId, title: 'Alternative',
    music: { kind: 'scale', root: 'F', family: 'major' },
  }
  assert.equal((await cli('save_music', {...variation, pieceId: one.pieceId})).ok, false)
  assert.equal((await cli('save_music', {...variation, variationOf: 'missing'})).ok, false)
  const alt = await cli('save_music', variation)
  assert.ok(alt.ok, JSON.stringify(alt))
  assert.notEqual(alt.pieceId, one.pieceId)
  assert.equal(stored().items.at(-1).variationOf, one.pieceId)
  assert.equal(stored().items[2].music.root, 'C')
  assert.equal((await cli('save_music', variation)).ok, false)
  assert.equal(stored().items.length, 4)
  assert.deepEqual(await page.locator('#list [data-active=true] :is(.label, .partName)').allTextContents(), [one.title, 'Alternative'])
  assert.equal((await cli('undo', {})).pieceId, one.pieceId)
  assert.equal(stored().items.length, 3)
  console.log('PASS connected variation, original, stale revision, Undo and sidebar')
  const collection = await cli('collections', {
    action: 'create',
    name: 'Warmups',
  })
  assert.ok(collection.id)
  const added = await cli('collections', {
    action: 'add',
    set: one.set,
    pieceId: one.pieceId,
    collection: collection.id,
  })
  assert.equal(added.collections[0].pieces.length, 1)
  if (process.env.FLAT) {
    // Four bars, with two revisions of just the last pair during playback.
    const exercise = {
      kind: 'events',
      root: 'C',
      bpm: 60,
      style: 'fingerstyle',
      meter: [4, 4],
      subdivision: 'eighth',
      events: Array.from({ length: 32 }, (_, i) => ({
        id: 'n' + i,
        notes: [{ string: [5, 3, 2, 1][i % 4], fret: [3, 0, 1, 0][i % 4] }],
      })),
    }
    const piece = await cli('save_music', {
      music: exercise,
      title: 'Four bars',
    })
    assert.ok(piece.ok, JSON.stringify(piece))
    const revise = (rev, music) =>
      cli('save_music', { music, rev, set: piece.set, pieceId: piece.pieceId })
    await page.click('#play')
    await page.waitForFunction(() => player.time() > 100)
    await page.fill('#bpm', '72')
    await page.press('#bpm', 'Enter')
    assert.equal(await page.innerText('#play'), 'Pause')
    assert.equal((await inspect()).clock.speed, 1.2)
    await page.fill('#bpm', '60')
    await page.press('#bpm', 'Enter')
    assert.equal((await inspect()).clock.speed, 1)
    const simple = structuredClone(exercise)
    for (let i = 17; i < 32; i += 2)
      simple.events[i] = { id: 'n' + i, rest: true }
    const easy = await revise(piece.rev, simple)
    assert.ok(easy.ok, JSON.stringify(easy))
    await cli('direct', { shot: { view: 'fret', labels: 'interval' } })
    await page.click('#range')
    await page.fill('#firstBar', '3')
    await page.fill('#lastBar', '4')
    await page.click('#loopBars')
    await cli('transport', { speed: 0.6 })
    assert.equal(await page.inputValue('#bpm'), '36')
    assert.equal((await inspect()).clock.speed, 0.6)
    const before = await inspect()
    assert.equal(before.clock.playing, true)
    assert.deepEqual(before.clock.loop, [8000, 16000])
    const harder = await revise(easy.rev, exercise)
    assert.ok(harder.ok, JSON.stringify(harder))
    const after = await cli('undo')
    assert.ok(after.ok, JSON.stringify(after))
    assert.equal(after.clock.playing, true)
    assert.deepEqual(after.clock.loop, [8000, 16000])
    assert.equal(after.clock.speed, 0.6)
    assert.equal(after.controls.view, 'fret')
    assert.equal(after.labels, 'interval')
    assert.deepEqual(stored().items.at(-1).music, simple)
    await cli('transport', { action: 'pause' })
    await page.evaluate(() => player.seek(10123))
    await page.goto('about:blank')
    await page.goto(piece.url)
    await ready()
    const resumed = await inspect()
    assert.ok(resumed.ok, JSON.stringify(resumed))
    assert.equal(resumed.clock.playing, false)
    assert.deepEqual(resumed.clock.loop, [8000, 16000])
    assert.equal(resumed.clock.speed, 0.6)
    assert.equal(resumed.controls.view, 'fret')
    assert.equal(resumed.labels, 'interval')
    assert.ok(Math.abs(resumed.clock.time - 10123) < 2)
    console.log(
      'PASS fingerpicking, simplify, loop bars 3–4 at 60%, harder variation, Undo and resume',
    )
  }
  // Create on the page, then locate, name and fill exactly that lesson by voice or chat.
  await page.click('#newPiece')
  await page.fill('#pieceRows .rename', 'Picking studies')
  await page.keyboard.press('Enter')
  await page.waitForFunction(async () =>
    (await (await fetch('lessons')).json()).some((l) => l.name === 'Picking studies'),
  )
  const draft = (await cli('list')).standalone.find((p) => p.title === 'Picking studies')
  assert.equal(draft.empty, true)
  assert.equal(draft.current, true)
  const { set, pieceId } = draft
  const file = await cli('rename', { set, pieceId, rev: draft.rev, name: 'First steps' })
  assert.equal(file.ok, true, JSON.stringify(file))
  assert.equal((await cli('rename', { set, pieceId, rev: draft.rev, name: 'Stale' })).ok, false)
  assert.equal(await page.innerText('#title'), 'First steps')
  const music = { kind: 'scale', root: 'D', family: 'major', bpm: 60 }
  assert.ok(await page.isHidden('#pieceRows .addVersion'))
  await page.click('#choose')
  await page.locator('#titles').getByText('Add version', { exact: true }).click()
  await page.fill('#pieceRows .rename', 'Second take')
  await page.keyboard.press('Enter')
  // Copy immediately, then open the original before the agent responds.
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => { window.requestForAgent = text }
  })
  await page.click('#copyForAgent')
  await page.waitForFunction(() => window.requestForAgent)
  const target = await page.evaluate(() =>
    JSON.parse(window.requestForAgent.split('My selected piece ').at(-1)),
  )
  assert.equal(target.fileName, 'First steps')
  assert.equal(target.versionName, 'Second take')
  assert.equal(target.piece.variationOf, pieceId)
  await cli('open', { set, pieceId })
  const address = { set: target.set, pieceId: target.pieceId, rev: target.rev }
  const take = await cli('save_music', { ...address, music })
  assert.equal(take.ok, true, JSON.stringify(take))
  assert.equal(take.pieceId, target.pieceId)
  assert.notEqual(take.pieceId, pieceId)
  assert.equal((await cli('save_music', { ...address, music })).ok, false)
  const versions = (await cli('list')).standalone.filter((p) => p.set === set)
  assert.equal(versions.length, 2)
  assert.equal(versions[0].empty, true)
  assert.equal(versions[1].variationOf, pieceId)
  assert.equal(versions[1].title, 'Second take')
  await cli('open', { set, pieceId })
  const filled = await cli('save_music', { music })
  assert.equal(filled.pieceId, pieceId, JSON.stringify(filled))
  assert.equal(filled.set, set)
  assert.equal(filled.title, 'First steps')
  const next = await cli('rename', { set, pieceId, rev: filled.rev, name: 'D major' })
  assert.ok(next.ok)
  assert.equal((await inspect()).document.items[0].music.root, 'D')
  await cli('undo')
  assert.equal((await inspect()).document.items[0].title, 'First steps')
  const studies = await cli('save_music', { folderName: 'Exercises', title: 'First steps', music })
  const folder = await cli('rename', { set: studies.set, rev: studies.rev, name: 'Daily practice' })
  assert.equal(folder.ok, true, JSON.stringify(folder))
  const made = await cli('save_music', {
    folderName: 'Other studies', title: 'First steps', music: { ...music, root: 'G' },
  })
  assert.equal(made.setName, 'Other studies', JSON.stringify(made))
  assert.notEqual(made.set, set)
  const directory = await cli('list')
  for (const [name, root] of [['Daily practice', 'D'], ['Other studies', 'G']]) {
    const target = directory.folders.find((f) => f.name === name)
      .lessons.find((l) => l.title === 'First steps')
    assert.equal(target.root, root)
    const opened = await cli('open', { set: target.set, pieceId: target.pieceId })
    assert.equal(opened.folderName, name)
    assert.equal((await inspect()).document.items[0].music.root, root)
  }
  console.log('PASS assistant locates, renames and fills blank files and versions, rejects stale revisions and undoes a rename')
  assert.deepEqual(errors, [])
  console.log(
    'PASS packaged local controls, revisions, practice, previews, reload, MCP',
  )
} finally {
  await browser?.close()
  server?.kill()
  rmSync(tmp, { recursive: true, force: true })
}
