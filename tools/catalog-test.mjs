// Exercise the actual sidebar on a fresh origin, including links from a chat.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { settled } from './on-page.mjs'
const site = await preview({
  configFile: false,
  preview: { port: 0, host: '127.0.0.1' },
})
const studio =
  'http://127.0.0.1:' + site.httpServer.address().port + '/playground.html'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  channel: process.env.CHROME ? undefined : 'chrome',
  args: [
    '--mute-audio',
    '--disable-features=WebGPU',
    process.env.FLAT ? '--disable-webgl' : '--enable-unsafe-swiftshader',
  ],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.setDefaultTimeout(process.env.FLAT ? 12000 : 90000)
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
const shot = async (name) => {
  if (process.env.CAPTURE)
    await page.screenshot({ path: process.env.CAPTURE + '-' + name + '.png' })
}
const go = async (suffix = '') => {
  await page.goto(studio + suffix)
  await settled(page)
}
const title = async (text) => {
  await page.waitForFunction(
    (text) => document.querySelector('#title').textContent === text,
    text,
  )
  await settled(page)
}
const saveName = async (text) => {
  await page.fill('#pieceRows .rename', text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    (name) =>
      JSON.parse(localStorage.getItem('fretroom.lessons')).some(
        (l) => l.name === name || l.items.some((x) => x.title === name),
      ),
    text,
  )
}
const names = async () => page.locator('#pieceRows .label').allTextContents()
const parts = () =>
  page
    .locator('#pieceRows [data-active=true] :is(.label, .partName)')
    .allTextContents()
const addVersion = page.getByRole('button', { name: 'Add version', exact: true })
const selected = page.locator('#pieceRows [aria-current=true]')
const search = page.locator('#searchPieces')
const actions = (name) => page.getByRole('button', { name: 'Actions for ' + name, exact: true })
const action = (name) => page.locator('#fileMenu').getByRole('menuitem', { name })
const back = page.getByRole('button', { name: 'Back to workspace' })
try {
  // A stalled renderer must not block the library or expose inert controls.
  let release
  const delayed = new Promise((resolve) => { release = resolve })
  await page.route('**/sdk/guitar.js*', async (route) => {
    await delayed
    await route.continue()
  }, { times: 1 })
  const config = page.waitForResponse('**/space.json')
  await page.goto(studio, { waitUntil: 'commit' })
  await config
  await page.locator('#startupStatus').waitFor()
  assert.ok(await page.isHidden('#newPiece'))
  assert.ok(await page.isHidden('#connect'))
  assert.ok(await page.isVisible('header .docs'))
  await shot('opening')
  release()
  await settled(page)
  assert.ok(await page.isHidden('#startup'))

  // A failed config cannot strand an empty studio. Retry preserves the route.
  await page.route('**/space.json', (route) => route.abort(), { times: 1 })
  await page.goto(studio + '?retry#paste')
  await page.locator('#retryStudio').waitFor()
  assert.ok(await page.isHidden('#light'))
  assert.ok(await page.isHidden('#useLocal'))
  await page.click('#retryStudio')
  await settled(page)
  await page.locator('#musicDialog').waitFor()
  await page.keyboard.press('Escape')
  console.log('PASS parallel startup, hidden controls and retry with original link')
  await go()
  await shot('empty')
  assert.equal(await selected.innerText(), 'Untitled')
  assert.ok(await page.isVisible('#emptyTab'))
  assert.equal(await page.evaluate(() => localStorage.getItem('fretroom.lessons')), null)
  assert.equal(await page.innerText('#libraryFoot'), 'Examples')
  assert.equal(await page.innerText('header #connect'), 'Browser')
  assert.ok(await page.isVisible('header #connect + .docs'))
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => { window.starterMessage = text }
  })
  await page.getByRole('button', { name: 'Copy for agent', exact: true }).click()
  await page.waitForFunction(() => window.starterMessage)
  const message = await page.evaluate(() => window.starterMessage)
  assert.match(message, /^Fill this Fretroom version with the song I request/)
  assert.doesNotMatch(message, /#v1=|sign in|install/i)
  const pasted = message.match(/\[Paste into this version\]\(([^)]+)\)/)[1]
  const target = JSON.parse(message.split('My selected piece ').at(-1))
  assert.equal(new URL(page.url()).searchParams.get('item'), target.pieceId)
  assert.equal(target.piece.draft, true)
  assert.ok(target.rev)
  await page.goto(pasted)
  await settled(page)
  assert.equal(await page.inputValue('#destination'), 'replace')
  assert.ok(await page.isVisible('#musicDialog'))
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('header #library, header #newPiece, #tabs').count(), 0)
  assert.equal(await page.locator('header #examples').count(), 0)
  assert.ok(await page.isVisible('#libraryFoot #examples'))
  assert.equal(await page.innerText('#newPiece'), 'New song')
  assert.ok(await page.isVisible('#list #newPiece'))
  assert.ok(await search.isHidden())
  for (const width of [320, 375, 430, 720, 1280]) {
    await page.setViewportSize({ width, height: 740 })
    assert.ok(
      await page.evaluate(() => {
        const examples = document.querySelector('#examples')
        const list = document.querySelector('#list').getBoundingClientRect()
        const footer = examples.getBoundingClientRect()
        const account = document.querySelector('#connect').getBoundingClientRect()
        const docs = document.querySelector('.space .docs').getBoundingClientRect()
        return document.documentElement.scrollWidth <= innerWidth &&
          Math.abs(docs.left - account.right) < 2 && innerWidth - docs.right <= 24 &&
          footer.left - list.left < 20 && list.bottom - footer.bottom < 16
      }),
    )
    assert.equal(await page.locator('#newMenu').count(), 0)
    if (width === 375) await shot('phone')
  }
  await page.evaluate(() => localStorage.clear())
  await go('#v1=scale/60/C/major/First')
  await title('First')
  const original = page.url()
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.click('#tools')
  assert.ok(await page.isHidden('#list'))
  await page.click('#closeTools')
  await page.click('#examples')
  assert.ok(await page.isVisible('#list'))
  assert.equal(await page.locator('#pieceRows .category').count(), 5)
  assert.ok(await back.isVisible() && await page.isHidden('#newPiece'))
  await back.click()
  assert.equal(page.url(), original)
  await page.setViewportSize({ width: 1280, height: 800 })
  assert.ok(await page.isVisible('#startSearch'))
  assert.equal(await page.innerText('#startSearch'), '')
  assert.ok(await page.isVisible('button[aria-label="Search files and versions"] svg'))
  assert.deepEqual(await names(), ['First'])
  await page.mouse.move(600, 100)
  const opacity = (name) => actions(name).evaluate((b) => getComputedStyle(b).opacity)
  assert.equal(await opacity('First'), '0')
  await selected.hover()
  assert.equal(await opacity('First'), '1')
  assert.equal(await page.locator('#pieceRows select').count(), 0)
  await selected.focus()
  await page.keyboard.press('Tab')
  assert.ok(await actions('First').evaluate((el) => document.activeElement === el))
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  assert.ok(await action('Delete file').evaluate((el) => document.activeElement === el))
  await page.keyboard.press('Escape')
  assert.equal(await actions('First').getAttribute('aria-expanded'), 'false')
  await page.keyboard.press('Tab')
  assert.ok(await addVersion.evaluate((el) => document.activeElement === el))
  await selected.press('F2')
  await saveName('Morning warmup')
  await title('Morning warmup')
  await go('#v1=scale/60/D/major/Second')
  await title('Second')
  assert.deepEqual(await names(), ['Morning warmup', 'Second'])
  await page.locator('#pieceRows .musicName').first().click()
  await title('Morning warmup')
  assert.equal(page.url(), original)
  await selected.hover()
  await addVersion.click()
  await saveName('Slower ending')
  await title('Slower ending')
  const alternative = page.url()
  assert.notEqual(alternative, original)
  await page.reload()
  await title('Slower ending')
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Slower ending',
  ])
  assert.equal(await selected.innerText(), 'Slower ending')
  await page.getByRole('button', { name: 'Morning warmup', exact: true }).click()
  await title('Morning warmup')
  await page.goto(studio + '#v1=scale/60/G/major/Morning-warmup')
  await page.click('#variationMusic')
  await title('Morning warmup · Version 1')
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Slower ending',
    'Version 1',
  ])
  assert.equal(
    await selected.getAttribute('title'),
    'Morning warmup · Version 1',
  )
  assert.deepEqual(await names(), ['Morning warmup', 'Second'])
  await shot('variations')
  await page.click('#play')
  await page.waitForFunction(() => player.time() > 50)
  const playing = page.url()
  assert.equal(await page.locator('#list #organize, #list .disclose, #list #addVariation').count(), 0)
  assert.doesNotMatch(await page.innerText('#list'), /\b(organize|various|variations?)\b/i)
  assert.equal(await selected.innerText(), 'Version 1')
  await page.click('#startSearch')
  assert.ok(await search.evaluate((el) => el === document.activeElement))
  await search.fill('  SLOWER ')
  assert.deepEqual(await names(), ['Morning warmup'])
  assert.deepEqual(await parts(), [
    'Morning warmup',
    'Slower ending',
  ])
  await search.fill('nonexistent')
  assert.ok(await page.getByText('No matches').isVisible())
  await page.getByRole('button', { name: 'Clear search' }).click()
  assert.equal(await selected.innerText(), 'Version 1')
  assert.equal(page.url(), playing)
  await page.click('#endSearch')
  await page.click('#fold')
  await page.click('#fold')
  await page.click('#examples')
  assert.ok(await page.isVisible('#list[data-mode=examples] #library'))
  await page.click('#library')
  const clock = await page.evaluate(() => player.time())
  await page.waitForFunction((time) => player.time() > time, clock)
  await page.click('#play')
  if (!process.env.FLAT) {
    await page.click('[data-view=pick]')
    await settled(page)
  }
  await page.click('#newPiece')
  // Even a new draft with the name editor still focused has a working menu.
  await actions('Untitled').click()
  await action('Delete file').click()
  await page.click('#cancelDelete')
  await actions('Untitled').click()
  await action('Rename').click()
  await saveName('Fingerstyle studies')
  await title('Fingerstyle studies')
  const file = page.locator('#pieceRows').getByRole('button', { name: 'Fingerstyle studies', exact: true })
  assert.equal(await file.getAttribute('aria-current'), 'true')
  assert.ok(await page.isVisible('#fillLesson'))
  assert.equal(await page.locator('#pieceRows .folder').count(), 0)
  if (!process.env.FLAT) assert.equal(await page.getAttribute('#views', 'data-active'), 'front')
  const openTab = page.locator('#emptyTab button')
  assert.deepEqual(await openTab.allTextContents(), ['e', 'B', 'G', 'D', 'A', 'E'])
  // A press sounds while still held. Lifting the finger must not retrigger it.
  await openTab.first().hover()
  await page.evaluate(() => {
    window.rings = 0
    window.watchRing = new MutationObserver((changes) => {
      window.rings += changes.filter((c) => c.target.hasAttribute('data-ringing')).length
    })
    window.watchRing.observe(document.querySelector('#emptyTab button'), { attributeFilter: ['data-ringing'] })
  })
  await page.mouse.down()
  await page.waitForFunction(() => /string 1, open/.test(document.querySelector('#caption').innerText))
  await page.mouse.up()
  await openTab.nth(1).press('Enter')
  await page.waitForFunction(() => /string 2, open/.test(document.querySelector('#caption').innerText))
  assert.equal(await page.evaluate(() => {
    window.watchRing.disconnect()
    return window.rings
  }), 1)
  await page.click('#up')
  await page.waitForFunction(() => /string 6, open/.test(document.querySelector('#caption').innerText))
  // Cross every projected string in a single pointer move, then reverse on TAB.
  const stroke = async (id, reverse) => {
    const { x, top, bottom, first } = await page.evaluate((id) => {
      const surface = document.getElementById(id)
      const rect = surface.getBoundingClientRect()
      const x = rect.width * 0.5
      const y = id === 'stage'
        ? player.stringLines().map(({ nut: [u, v], saddle: [i, j] }) => v + (x - u) * (j - v) / (i - u))
        : Array.from(surface.children, (b) => b.offsetTop + b.offsetHeight / 2)
      window.stringsPlayed = []
      const tab = document.querySelector('#emptyTab')
      window.listen = new MutationObserver((changes) => {
        for (const { target } of changes)
          if (target.hasAttribute('data-ringing'))
            window.stringsPlayed.push([...tab.children].indexOf(target) + 1)
      })
      window.listen.observe(tab, { subtree: true, attributeFilter: ['data-ringing'] })
      return {
        x: rect.left + x,
        top: rect.top + Math.min(...y) - 5,
        bottom: rect.top + Math.max(...y) + 5,
        first: id === 'stage' && y[0] < y.at(-1) ? 6 : 1,
      }
    }, id)
    const [start, end] = reverse ? [bottom, top] : [top, bottom]
    const order = [1, 2, 3, 4, 5, 6]
    if ((first === 6) !== reverse) order.reverse()
    await page.mouse.move(x, start)
    await page.mouse.down()
    await page.mouse.move(x, end)
    await page.mouse.up()
    await page.waitForFunction(() => window.stringsPlayed.length >= 6)
    assert.deepEqual(await page.evaluate(() => {
      window.listen.disconnect()
      return window.stringsPlayed
    }), order)
    assert.ok(await page.isVisible('#emptyTab'))
    assert.deepEqual(await page.evaluate(() => player.state.turn), [0, 0])
  }
  await stroke('stage', false)
  await stroke('emptyTab', true)
  const copySelection = async () => {
    await page.evaluate(() => {
      window.agentSelection = ''
      navigator.clipboard.writeText = async (text) => { window.agentSelection = text }
    })
    if (await page.isVisible('#emptyTab')) await page.click('#copyForAgent')
    else {
      assert.ok(await page.isHidden('#lessonStart'))
      await page.click('#choose')
      await page.locator('#titles').getByText('Copy for agent', { exact: true }).click()
    }
    await page.waitForFunction(() => window.agentSelection)
    await page.locator('#copyForAgent:not([aria-busy])').waitFor({ state: 'attached' })
    if (await page.isVisible('#emptyTab')) assert.equal(await page.innerText('#copyForAgent'), 'Copied')
    else assert.match(await page.innerText('#toast'), /Copied/)
    assert.equal(await page.innerText('#toast button'), 'Paste reply')
    const copied = await page.evaluate(() => window.agentSelection)
    assert.match(copied, /Work only on the selected file or version/)
    return JSON.parse(copied.split('My selected piece ').at(-1))
  }
  const draftCopy = await copySelection()
  assert.equal(draftCopy.fileName, 'Fingerstyle studies')
  assert.equal(draftCopy.versionName, undefined)
  assert.equal(draftCopy.piece.draft, true)
  assert.deepEqual(draftCopy.piece.frets, Array(6).fill(null))
  await page.click('#toast button')
  assert.equal(await page.inputValue('#destination'), 'replace')
  assert.ok(await page.isVisible('#reply'))
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw Error('Blocked') }
  })
  await page.click('#copyForAgent')
  const selectedMessage = page.locator('#manual[open] textarea')
  assert.ok(await selectedMessage.evaluate(box => box.selectionStart === 0 && box.selectionEnd === box.value.length))
  assert.equal(JSON.parse((await selectedMessage.inputValue()).split('My selected piece ').at(-1)).pieceId, draftCopy.pieceId)
  await page.keyboard.press('Escape')
  assert.equal(await page.innerText('#copyForAgent'), 'Copy for agent')
  assert.doesNotMatch(await page.innerText('#pieceRows'), /undefined|null|false|\b(sets|collections|More|Edit|Add lesson)\b/i)
  const bookmark = page.url()
  await shot('file')
  assert.ok(await page.isHidden('#pieceRows .addVersion'))
  await page.click('#choose')
  await page.locator('#titles').getByText('Add version', { exact: true }).click()
  assert.equal(await page.inputValue('#pieceRows .rename'), 'Version 1')
  await saveName('Evening scale')
  await title('Evening scale')
  assert.ok(await page.isVisible('#fillLesson'))
  assert.notEqual(page.url(), bookmark)
  const scaleBookmark = page.url()
  const emptyCopy = await copySelection()
  assert.equal(emptyCopy.fileName, draftCopy.fileName)
  assert.equal(emptyCopy.versionName, 'Evening scale')
  assert.equal(emptyCopy.set, draftCopy.set)
  assert.notEqual(emptyCopy.pieceId, draftCopy.pieceId)
  assert.equal(emptyCopy.piece.variationOf, draftCopy.pieceId)
  assert.ok(emptyCopy.rev && emptyCopy.rev !== draftCopy.rev)
  assert.equal(emptyCopy.piece.draft, true)
  await page.click('#fillLesson')
  assert.ok(await page.isHidden('#destination'))
  assert.ok(await page.isVisible('#browseMusic'))
  assert.equal(await page.inputValue('#destination'), 'replace')
  await page.fill('#reply', '{"kind":"scale","root":"C","family":"major"}')
  await page.click('#readMusic')
  await page.waitForSelector('#musicDialog', {state:'hidden'})
  await settled(page)
  assert.equal(page.url(), scaleBookmark)
  assert.ok(await page.isHidden('#emptyTab'))
  const filledCopy = await copySelection()
  assert.equal(filledCopy.pieceId, emptyCopy.pieceId)
  assert.equal(filledCopy.piece.music.kind, 'scale')
  assert.notEqual(filledCopy.rev, emptyCopy.rev)
  console.log('PASS open strings, blank TAB, strumming and the exact file or version for an agent')
  await file.click()
  await title('Fingerstyle studies')
  assert.equal(page.url(), bookmark)
  assert.ok(await page.isVisible('#fillLesson'))
  await page.click('#choose')
  await page.getByText('Write TAB or pick an example', { exact: true }).click()
  await page.click('#adder [data-add=tab]')
  await settled(page)
  assert.equal(page.url(), bookmark)
  await selected.click()
  await saveName('Daily studies')
  await page.reload()
  await title('Daily studies')
  assert.deepEqual(await parts(), ['Daily studies', 'Evening scale'])
  await page.getByRole('button', { name: 'Evening scale', exact: true }).click()
  await title('Evening scale')
  assert.equal(page.url(), scaleBookmark)
  await addVersion.click()
  await saveName('Another version')
  await title('Another version')
  assert.deepEqual(await parts(), ['Daily studies', 'Evening scale', 'Another version'])
  assert.equal(await page.locator('.branches .branches').count(), 0)
  const doc = await page.evaluate(() => JSON.parse(localStorage.getItem('fretroom.lessons'))
    .find((l) => l.name === 'Daily studies'))
  assert.equal(doc.items[0].play, 'tab')
  assert.equal(doc.items[1].variationOf, doc.items[0].id)
  assert.equal(doc.items[2].variationOf, doc.items[0].id)
  assert.deepEqual(doc.items[2].music, doc.items[1].music)
  await shot('versions')
  const lastVersion = page.url()
  await go()
  assert.equal(page.url(), lastVersion)
  assert.equal(await selected.innerText(), 'Another version')
  assert.deepEqual(await names(), ['Morning warmup', 'Second', 'Daily studies'])
  await page.click('#startSearch')
  await search.fill('evening')
  assert.equal(await page.locator('.partName').innerText(), 'Evening scale')
  await search.press('Escape')
  await shot('catalog')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.click('#startSearch')
  await search.fill('Second')
  assert.deepEqual(await names(), ['Second'])
  await search.press('Escape')
  assert.equal(await search.inputValue(), '')
  assert.ok(await page.isVisible('#newPiece'))
  assert.ok(await page.getByRole('button', { name: 'Slower ending', exact: true }).isVisible())
  assert.equal(page.url(), lastVersion)
  await page.locator('.partName', { hasText: 'Slower ending' }).click()
  await title('Slower ending')
  assert.equal(page.url(), alternative)
  assert.ok(
    await page.evaluate(() => {
      const list = document.querySelector('#list')
      return (
        list.scrollWidth <= list.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth
      )
    }),
  )
  await shot('mobile-library')
  await page.click('#examples')
  await page.click('[data-category=scales] .category')
  await page.click('[data-row="scale.minor"]')
  await settled(page)
  assert.notEqual(page.url(), alternative)
  await shot('mobile-examples')
  assert.ok(await back.evaluate((b) => b.getBoundingClientRect().bottom <=
    document.querySelector('#pieceRows').getBoundingClientRect().top))
  await back.click()
  await title('Slower ending')
  assert.equal(page.url(), alternative)
  assert.equal(await selected.innerText(), 'Slower ending')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.click('#startSearch')
  await page.getByRole('button', { name: 'All music', exact: true }).click()
  await page.getByLabel('Manage Second', { exact: true }).selectOption('archive')
  await page.keyboard.press('Escape')
  await page.click('#endSearch')
  assert.ok(!(await names()).includes('Second'))
  await page.getByRole('button', { name: 'Archived', exact: true }).click()
  assert.equal(await page.inputValue('#filterMusic'), 'archived')
  await page
    .getByLabel('Manage Second', { exact: true })
    .selectOption({ label: 'Restore' })
  await page.keyboard.press('Escape')
  assert.ok((await names()).includes('Second'))
  await page.click('#examples')
  if (await page.isHidden('[data-row="scale.minor"]')) await page.click('[data-category=scales] .category')
  await page.click('#pieceRows [data-row="scale.minor"]')
  await settled(page)
  await page.click('#keep')
  await page.locator('#lessons').getByText('My Pieces', { exact: true }).click()
  await selected.waitFor()
  assert.equal((await names()).length, 4)
  // A legacy title may be in local storage or sync history. Present it
  // consistently, without changing any of the user's saved data on open.
  const oldFile = {
    id: 'music', name: 'My Pieces', items: [
      { id: 'source', title: 'Sync Check', play: 'scale', root: 'C', type: 'major' },
      { id: 'take', title: 'Sync Check · Variation 1', variationOf: 'source', play: 'scale', root: 'G', type: 'major' },
    ],
  }
  await page.evaluate((old) => localStorage.setItem('fretroom.lessons', JSON.stringify([old])), oldFile)
  await go('?lesson=music&item=take')
  await title('Saved music · Version 1')
  await selected.hover()
  assert.equal(await selected.innerText(), 'Version 1')
  assert.equal(await page.locator('#pieceRows select').count(), 0)
  assert.deepEqual(await parts(), ['Saved music', 'Version 1'])
  await page.click('#choose')
  assert.doesNotMatch(await page.innerText('body'), /sync check|\bmore\b/i)
  await page.keyboard.press('Escape')
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('fretroom.lessons'))), [oldFile])
  await selected.hover()
  await actions('Version 1').click()
  await shot('version-actions')
  await action('Delete version').click()
  await title('Saved music')
  assert.deepEqual(await parts(), ['Saved music'])
  await page.click('#toast button')
  await title('Saved music · Version 1')
  assert.deepEqual(await parts(), ['Saved music', 'Version 1'])
  // In a shared legacy document, removing a parent includes all its
  // versions, even if search only showed one, and leaves other files alone.
  await addVersion.click()
  await saveName('Hidden in search')
  await go('#v1=scale/60/C/major/Other')
  await title('Other')
  const other = page.url()
  await page.click('#startSearch')
  await search.fill('Version 1')
  await actions('Saved music').click()
  await action('Delete file').click()
  assert.match(await page.innerText('#deleteDetail'), /2 versions/)
  await shot('confirm')
  await page.click('#confirmDelete')
  await page.click('#endSearch')
  assert.equal(page.url(), other)
  assert.deepEqual(await names(), ['Other'])
  await page.click('#toast button')
  assert.equal(page.url(), other)
  assert.deepEqual(await names(), ['Saved music', 'Other'])
  assert.equal(await page.locator('.partName').count(), 2)
  console.log('PASS keyboard and hover menus, rename, delete, Undo and return from Examples')

  const touch = await browser.newPage({ hasTouch: true, viewport: { width: 375, height: 810 } })
  touch.on('pageerror', (e) => errors.push(e.message))
  await touch.goto(studio)
  await settled(touch)
  await touch.tap('#newPiece')
  await touch.keyboard.press('Enter')
  await settled(touch)
  await touch.tap('#emptyTab button:last-child')
  await touch.waitForFunction(() => /string 6, open/.test(document.querySelector('#caption').innerText))
  assert.ok(await touch.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.ok(await touch.isHidden('.addVersion'))
  await touch.tap('#choose')
  await touch.locator('#titles').getByText('Add version', { exact: true }).tap()
  await touch.keyboard.press('Enter')
  await settled(touch)
  const versionUrl = touch.url()
  assert.deepEqual(await touch.locator('.fileActions').evaluateAll(
    (all) => all.map((b) => getComputedStyle(b).opacity)), ['1', '1'])
  await touch.tap('.musicName + .fileActions')
  await touch.tap('#fileMenu >> text=Delete file')
  await touch.tap('#confirmDelete')
  await touch.waitForSelector('#emptyCatalog')
  await touch.tap('#toast button')
  await touch.waitForSelector('.partName[aria-current=true]')
  assert.equal(touch.url(), versionUrl)
  await touch.reload()
  await settled(touch)
  assert.equal(await touch.innerText('#title'), 'Version 1')
  await touch.tap('.partName + .fileActions')
  await touch.tap('#fileMenu >> text=Delete version')
  await touch.reload()
  await settled(touch)
  assert.equal(await touch.innerText('#title'), 'Untitled')
  assert.equal(await touch.locator('.partName').count(), 0)
  console.log('PASS touch menus, delete an entire draft, restore its selected version and reload')

  // Make a grip on the camera's actual projected strings. Both the flat
  // drawing and 3D see the same pointer events, even with the mobile drawer.
  await touch.setViewportSize({ width: 1120, height: 750 })
  await touch.waitForTimeout(350)
  const fret = (string, fret) => touch.evaluate(([s, f]) => {
    const [x, y] = player.fretPoint(s, f)
    const stage = document.querySelector('#stage').getBoundingClientRect()
    return { x: stage.left + x, y: stage.top + y }
  }, [string, fret])
  const held = (s, f) => touch.locator('#stage [data-string="' + s + '"][data-fret="' + f + '"]')
  const mouse = touch.mouse
  const move = async (s, f) => {
    const { x, y } = await fret(s, f)
    await mouse.move(x, y)
  }
  await touch.selectOption('#placeFinger', '2')
  await move(3, 3)
  await mouse.down()
  await mouse.up()
  await held(3, 3).first().waitFor()
  await move(3, 3)
  await mouse.down()
  await move(2, 4)
  await touch.locator('#fretTarget span', { hasText: 'String 2 · Fret 4' }).waitFor()
  await held(2, 4).first().waitFor()
  assert.equal(await held(3, 3).count(), 0)
  await touch.keyboard.press('Escape')
  await mouse.up()
  await held(3, 3).first().waitFor()
  assert.ok(await held(3, 3).count())
  assert.equal(await held(2, 4).count(), 0)
  await move(3, 3)
  await mouse.down()
  await move(2, 4)
  await mouse.up()
  await held(2, 4).first().waitFor()
  assert.equal(await held(3, 3).count(), 0)
  const client = await touch.context().newCDPSession(touch)
  const swipe = (type, ...touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
  await swipe('touchStart', await fret(2, 4))
  await swipe('touchMove', await fret(4, 2))
  await swipe('touchEnd')
  await held(4, 2).first().waitFor()
  assert.equal(await held(2, 4).count(), 0)
  assert.deepEqual(await touch.evaluate(() => player.state.turn), [0, 0])
  await touch.waitForFunction(() => {
    const piece = JSON.parse(localStorage.getItem('fretroom.lessons'))[0].items[0]
    return piece.cues?.fingers?.[4] === 2
  })
  const gripUrl = touch.url()
  await touch.goto(studio)
  await settled(touch)
  assert.equal(touch.url(), gripUrl)
  await held(4, 2).first().waitFor()
  await move(4, 2)
  await mouse.down()
  await mouse.up()
  await touch.locator('#emptyTab').waitFor()
  await touch.locator('#fillLesson').waitFor()
  await touch.close()
  console.log('PASS finger selection, mouse and touch snap, cancel and reopen')
  // Start a file immediately after touching the initial guest fretboard,
  // before the first background save has promoted it out of preview.
  {
    const quick = await browser.newPage({ viewport: { width: 1120, height: 750 } })
    quick.on('pageerror', (e) => errors.push(e.message))
    await quick.goto(studio)
    await settled(quick)
    const [x, y] = await quick.evaluate(() => {
      const [x, y] = player.fretPoint(3, 3)
      const rect = document.querySelector('#stage').getBoundingClientRect()
      return [rect.left + x, rect.top + y]
    })
    await quick.mouse.click(x, y)
    await quick.locator('#stage [data-string="3"][data-fret="3"]').first().waitFor()
    await quick.click('#newPiece')
    await quick.keyboard.press('Enter')
    await quick.locator('#emptyTab').waitFor()
    await quick.waitForFunction(() => JSON.parse(localStorage.getItem('fretroom.lessons'))?.length === 2)
    const pieces = await quick.evaluate(() =>
      JSON.parse(localStorage.getItem('fretroom.lessons')).flatMap(doc => doc.items))
    assert.deepEqual(pieces.find(p => p.draft).frets, Array(6).fill(null))
    const original = pieces.find(p => !p.draft)
    assert.equal((original.frets ?? original.cues.frets)[3], 3)
    await quick.reload()
    await settled(quick)
    assert.ok(await quick.isVisible('#emptyTab'))
    await quick.close()
    console.log('PASS New file during a first edit keeps the grip and opens blank strings')
  }
  // Exercise the same entry point as a user, including cancel while a file
  // is still being read. A late read must never submit to a newer dialog.
  {
    const upload = await browser.newPage({ viewport: { width: 360, height: 720 } })
    upload.on('pageerror', (e) => errors.push(e.message))
    await upload.goto(studio)
    await settled(upload)
    const library = () => upload.evaluate(() => JSON.parse(localStorage.getItem('fretroom.lessons')))
    const file = (name, text) => upload.locator('#setFile').setInputFiles({
      name, mimeType: 'text/plain', buffer: Buffer.from(text),
    })
    const retry = async (name, text, message) => {
      await file(name, text)
      await upload.locator('#importError:not(:empty)').waitFor()
      assert.match(await upload.innerText('#importError'), message)
      assert.equal(await upload.inputValue('#reply'), '')
      assert.equal(await library(), null)
    }
    await upload.getByRole('button', { name: 'Upload song', exact: true }).click()
    assert.ok(await upload.isHidden('#destination'))
    assert.ok(await upload.isHidden('#readMusic'))
    assert.match(await upload.innerText('#uploadFormats'), /\.json.*\.txt.*\.tab.*\.md/)
    assert.match(await upload.innerText('#uploadFormats'), /1 MB[\s\S]*Guitar Pro, MusicXML or MIDI.*8 MB/)
    const formats = (await upload.getAttribute('#setFile', 'accept')).split(',')
    for (const ext of ['json', 'txt', 'tab', 'md', 'gp', 'gp3', 'gp4', 'gp5', 'gpx', 'musicxml', 'xml', 'mxl', 'mid', 'midi'])
      assert.ok(formats.includes('.' + ext), 'Missing file type .' + ext)
    assert.ok(await upload.locator('#musicDialog').evaluate(d => d.scrollWidth <= d.clientWidth))
    await retry('scan.json', '%PDF-1.4\n', /PDF.*agent chat/)
    await upload.evaluate(() => {
      navigator.clipboard.writeText = async (text) => { window.conversion = text }
    })
    await upload.click('#copyConversion')
    const prompt = await upload.evaluate(() => window.conversion)
    assert.match(prompt, /Fretroom JSON/)
    assert.doesNotMatch(prompt, /%PDF/)
    await upload.fill('#reply', prompt)
    await upload.click('#readMusic')
    await upload.locator('#importError:not(:empty)').waitFor()
    assert.match(await upload.innerText('#importError'), /instructions for your AI/)
    await upload.fill('#reply', '')
    await retry('folder.zip', 'zip', /Unzip/)
    await retry('empty.tab', '', /empty/)
    await retry('bad.json', '{"broken":', /read the music/)
    await retry('large.txt', ' '.repeat(1000001), /1 MB/)
    await upload.evaluate(() => {
      const read = File.prototype.text
      File.prototype.text = function () {
        if (this.name !== 'delayed.json') return read.call(this)
        return new Promise(done => { window.releaseRead = () => done(read.call(this)) })
      }
    })
    await file('delayed.json', '{"kind":"scale","root":"C","family":"major"}')
    await upload.waitForFunction(() => window.releaseRead)
    assert.match(await upload.innerText('#uploadProgress'), /delayed.json/)
    assert.ok(await upload.isHidden('#reply'))
    await upload.keyboard.press('Escape')
    await upload.click('#fillLesson')
    await upload.evaluate(() => window.releaseRead())
    await upload.click('#browseMusic', { trial: true })
    assert.equal(await library(), null)
    const tab = [...'eBGDAE'].map((s, i) => s + (i ? '|------|' : '|0--2--|')).join('\n')
    await upload.evaluate((text) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([text], 'Open strings.tab'))
      document.dispatchEvent(new DragEvent('drop', { dataTransfer }))
    }, tab)
    await upload.locator('#musicDialog').waitFor({ state: 'hidden' })
    await settled(upload)
    assert.equal(await upload.innerText('#title'), 'Open strings')
    assert.equal((await library())[0].items[0].music.text, tab)
    assert.ok(await upload.locator('#tab > *').count() > 0)
    for (let i = 0; i < 2; i++) {
      await upload.click('#newPiece')
      await upload.keyboard.press('Enter')
      await settled(upload)
      await upload.locator('#emptyTab').waitFor()
      assert.equal(await upload.locator('#tab > *').count(), 0)
    }
    await upload.waitForFunction(() => JSON.parse(localStorage.getItem('fretroom.lessons')).length >= 2)
    await upload.reload()
    await settled(upload)
    assert.equal((await library()).length, 2)
    assert.deepEqual((await library())[1].items[0].frets, Array(6).fill(null))
    await upload.click('#fillLesson')
    assert.equal(await upload.inputValue('#reply'), '')
    await file('song.json', '{"title":"Scale study","music":{"kind":"scale","root":"C","family":"major"}}')
    await upload.locator('#musicDialog').waitFor({ state: 'hidden' })
    await settled(upload)
    assert.equal(await upload.innerText('#title'), 'Scale study')
    assert.equal((await library()).length, 2)
    assert.equal((await library())[0].items[0].music.text, tab)
    await upload.close()
    console.log('PASS upload, conversion guidance, retries, cancellation, TAB drop and clean new drafts')
  }
  // Older files can have null frets with no draft marker, or store them
  // inside a pose. Both used to show the blank staff with only one action.
  {
    const set = 'file-12345678-1234-4123-8123-123456789012'
    const frets = Array(6).fill(null)
    const original = { id: 'root', title: 'Untitled 2', play: 'notes', frets, draft: true }
    const first = { id: 'one', title: 'Version 1', variationOf: original.id, play: 'notes', frets }
    const second = {
      id: 'two', title: 'Version 2', variationOf: original.id, play: 'notes',
      cues: { labels: 'note', frets, camera: { range: [0, 5], orbit: null } },
    }
    const doc = { id: set, name: original.title, rev: '1', items: [original, first, second] }
    await page.evaluate(data => localStorage.setItem('fretroom.lessons', JSON.stringify([data])), doc)
    const address = '?lesson=' + set + '&item=two'
    const states = async (blank) => {
      for (const id of ['emptyTab', 'fillLesson', 'copyForAgent'])
        assert.equal(await page.isVisible('#' + id), blank, id + ' on ' + await selected.innerText())
      assert.equal(await selected.getAttribute('data-empty'), blank ? 'No TAB' : null)
      assert.equal(await page.isVisible('#pieceRows .addVersion'), !blank)
    }
    await go(address)
    await states(true)
    assert.equal((await copySelection()).pieceId, second.id)
    await page.click('#fillLesson')
    assert.ok(await page.isHidden('#destination'))
    assert.equal(await page.inputValue('#destination'), 'replace')
    await page.locator('#setFile').setInputFiles({
      name: 'exercise.json', mimeType: 'application/json',
      buffer: Buffer.from('{"kind":"scale","root":"D","family":"major"}'),
    })
    await page.locator('#musicDialog').waitFor({ state: 'hidden' })
    await settled(page)
    await states(false)
    assert.equal(page.url(), studio + address)
    assert.equal(await selected.innerText(), 'Version 2')
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('fretroom.lessons')))
    assert.equal(saved.length, 1)
    assert.equal(saved[0].items.length, 3)
    const [base, sibling, loaded] = saved[0].items
    assert.equal(base.id, original.id)
    assert.deepEqual(base.frets, frets)
    assert.equal(sibling.id, first.id)
    assert.deepEqual(sibling.frets, frets)
    assert.equal(loaded.id, second.id)
    assert.equal(loaded.variationOf, original.id)
    assert.equal(loaded.music.kind, 'scale')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await settled(page)
    await states(false)
    await page.click('#pieceRows [data-piece="one"]')
    await title('Version 1')
    await states(true)
    await page.reload()
    await settled(page)
    await states(true)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.click('#pieceRows [data-piece="two"]')
    await title('Version 2')
    await states(false)
    await page.setViewportSize({ width: 1280, height: 800 })
    console.log('PASS legacy blank versions share both actions, fill in place and reopen independently')
  }
  // Long titles above a bookmarked version still leave it in view.
  await page.setViewportSize({ width: 375, height: 800 })
  await page.evaluate(() => {
    const items = Array.from({ length: 12 }, (_, i) => ({
      id: 'scale-' + i,
      title: 'Major scale warmup for picking practice ' + i,
      play: 'music',
      music: { kind: 'scale', root: 'G', family: 'major' },
    }))
    items.at(-1).variationOf = items.at(-2).id
    localStorage.setItem('fretroom.lessons', JSON.stringify([
      { id: 'music', name: 'My Pieces', items },
    ]))
  })
  await go('?lesson=music&item=scale-11')
  assert.ok(await selected.evaluate((el) => {
    const row = el.getBoundingClientRect()
    const list = el.closest('#pieceRows').getBoundingClientRect()
    return row.top >= list.top - 1 && row.bottom <= list.bottom + 1
  }))
  assert.deepEqual(errors, [])
  console.log(
    'PASS fresh catalog, mobile navigation, linked scores, renaming, nested variations, playback, blank files, direct versions, legacy titles, import, TAB, reload and bookmarks',
  )
} catch (e) {
  console.log(
    page.url(),
    await page.locator('#list').innerText(),
    await page.locator('#toast').allTextContents(),
  )
  await shot('failure')
  throw e
} finally {
  await browser.close()
  await site.close()
}
