import { chromium } from 'playwright'
import { preview, build } from 'vite'
import { fileURLToPath } from 'node:url'
import { strict as assert } from 'node:assert'
import { settled } from '../../tools/on-page.mjs'
import { compile } from '../build.mjs'

await compile(null, true)
const server = await preview({
  configFile: false,
  build: { outDir: '.build-test' },
  preview: { host: '127.0.0.1', port: 5198, strictPort: true },
})
const native = process.env.TEST_WEBMCP === 'native'
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: [
    '--disable-webgl',
    '--disable-features=WebGPU',
    '--mute-audio',
    ...(native ? ['--enable-blink-features=WebMCP'] : []),
  ],
})
const origin = 'http://127.0.0.1:5198'
const studio = origin + '/playground.html'
try {
  const errors = [],
    requests = []
  let mockDatabase = {}, failLibrary = false
  const reads = []
  async function session(assistant = true) {
    const ctx = await browser.newContext()
    if (process.env.TEST_STORAGE === 'fixture') {
      await ctx.exposeFunction('mockRead', (path) => {
        reads.push(path)
        if (failLibrary && path.endsWith('/music')) throw Error('Read unavailable')
        return mockDatabase
      })
      // A preference write from another profile must never overwrite music
      // with a stale snapshot or bring a deleted document back.
      await ctx.exposeFunction('mockWrite', (changes) => {
        for (const [key, value] of changes) {
          if (value === undefined) delete mockDatabase[key]
          else mockDatabase[key] = value
        }
        return mockDatabase
      })
    }
    await ctx.route(/^https:\/\/(unpkg.com|fonts.googleapis.com)\//, (route) =>
      route.fulfill({
        contentType:
          route.request().resourceType() === 'stylesheet'
            ? 'text/css'
            : 'text/javascript',
        body: '',
      }),
    )
    // No Google CDN traffic in offline tests. Relay the real emulator widget's
    // response to Firebase Auth in place of Google's external gapi iframe library.
    await ctx.route('http://127.0.0.1:9191/emulator/auth/iframe**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<script>onmessage=e=>parent.postMessage(e.data.data,"http://127.0.0.1:5198")</script>',
      }),
    )
    await ctx.addInitScript(
      ({ assistant, native }) => {
        if (location.origin !== 'http://127.0.0.1:5198') return
        // Catch even a single-frame wrong label, including during sign-out.
        new MutationObserver(() => {
          const text = document.querySelector('#connect')?.textContent
          if (text === 'Local') throw Error('Server label appeared on the web')
        }).observe(document, { childList: true, subtree: true, characterData: true })
        if (native && assistant) {
          const context = document.modelContext
          if (!context?.getTools || !context.executeTool)
            throw Error('Native WebMCP is unavailable in this Chromium build')
          window.toolNames = async () =>
            (await context.getTools()).map((t) => t.name)
          window.callTool = async (name, args) => {
            const tool = (await context.getTools()).find((t) => t.name === name)
            if (!tool) throw Error('Unavailable tool ' + name)
            return JSON.parse(await context.executeTool(tool, args))
          }
        } else {
          // Exercise the older navigator API and the unsupported-browser path.
          Object.defineProperty(document, 'modelContext', { value: undefined })
          const tools = new Map()
          Object.defineProperty(navigator, 'modelContext', {
            value: assistant && {
              registerTool(tool, { signal }) {
                tools.set(tool.name, tool)
                signal.addEventListener('abort', () => tools.delete(tool.name))
              },
            },
          })
          window.toolNames = () => [...tools.keys()]
          window.callTool = (name, args) => tools.get(name).execute(args)
        }
        window.gapi = {
          iframes: {
            Iframe: true,
            getContext: () => ({
              async open({ url }, ready) {
                const frame = document.createElement('iframe')
                frame.hidden = true
                frame.src = url
                await new Promise((resolve) => {
                  frame.onload = resolve
                  document.body.append(frame)
                })
                return ready({
                  restyle: async () => {},
                  ping: async (done) => done(),
                  send() {},
                  register: (type, cb) =>
                    addEventListener('message', (e) => {
                      if (e.source === frame.contentWindow && e.data?.authEvent)
                        cb(e.data)
                    }),
                })
              },
            }),
          },
        }
      },
      { assistant, native },
    )
    ctx.on('page', (p) => {
      p.on('pageerror', (error) => errors.push(error.message))
      p.on('console', (msg) => {
        if (msg.type() === 'error')
          console.log('Browser:', msg.text().slice(0, 200))
      })
    })
    ctx.on('request', (req) => {
      if (req.url().startsWith(origin) || !req.url().startsWith('http')) return
      requests.push(req.url())
      if (
        req.url().startsWith('https://unpkg.com') ||
        req.url().startsWith('https://fonts.googleapis.com')
      )
        return
      if (
        !req.url().startsWith('http://127.0.0.1:9191/') &&
        !req.url().startsWith('http://127.0.0.1:8189/')
      )
        errors.push('Unexpected origin ' + new URL(req.url()).origin)
    })
    if (process.env.TEST_STORAGE === 'fixture') {
      const result = await build({
        configFile: false,
        publicDir: false,
        define: { __EMULATOR__: 'true' },
        resolve: {
          alias: {
            'firebase/firestore': fileURLToPath(
              new URL('firestore.js', import.meta.url),
            ),
          },
        },
        build: { write: false, lib: { entry: 'account.js', formats: ['es'] } },
      })
      await ctx.route(origin + '/account.js', (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: result[0].output[0].code,
        }),
      )
    }
    return ctx
  }
  const ctx = await session()
  const page = await ctx.newPage()
  page.setDefaultTimeout(18000)
  const button = (text) => page.getByRole('button', { name: text, exact: true })
  const local = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('fretroom.lessons'))[0].items[0].title,
    )
  const call = (name, args) =>
    page.evaluate(
      async ([name, args]) => {
        const result = await window.callTool(name, args)
        return JSON.parse(result.content[0].text)
      },
      [name, args],
    )
  const onlyRequest = async (tab = page) =>
    assert.deepEqual(await tab.evaluate(() => window.toolNames()), [
      'connect_fretroom',
    ])
  const guide = await (await page.request.get(origin + '/SKILL.md')).text()
  for (const link of ['#my-music', '#connect', '#reconnect'])
    assert.ok(guide.includes(studio + link + ')'))
  const capture = async (name) => {
    if (process.env.CAPTURE)
      await page.screenshot({ path: process.env.CAPTURE + '-' + name + '.png' })
  }
  const enterGuest = async (tab) => {
    await tab.getByRole('button', { name: 'Continue as guest' }).click()
    await settled(tab)
    assert.equal(await tab.innerText('#connect'), 'Sign in')
  }
  const homeHTML = await (await page.request.get(origin + '/')).text()
  assert.doesNotMatch(homeHTML, /id="localSetup"|>Local<|Work locally/)
  assert.match(homeHTML, /id="connect"[^>]*><\/button>/)
  await page.goto(origin + '/')
  await button('Upload song').waitFor()
  await button('Copy for agent').waitFor()
  const navSignIn = page.locator('.welcomeNav').getByRole('button', { name: 'Sign in' })
  await navSignIn.waitFor()
  assert.equal(await page.isVisible('.googleButton'), false)
  assert.equal(await page.evaluate(() => !!window.player), false)
  assert.equal(await page.isVisible('#newPiece'), false)
  await capture('welcome')
  await page.setViewportSize({ width: 375, height: 740 })
  await capture('welcome-mobile')
  assert.ok(await page.evaluate(() => {
    const dialog = document.querySelector('#connection')
    return dialog.scrollWidth <= innerWidth && dialog.scrollHeight <= innerHeight
  }))
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw Error('Denied') }
  })
  const manual = page.locator('#manual[open] textarea')
  await page.setViewportSize({ width: 1280, height: 720 })
  await button('Practice offline').click()
  const metadata = await (await page.request.get(origin + '/space.json')).json()
  assert.equal(await page.locator('#downloadPlayer').evaluate(a => a.href), origin + '/' + metadata.zip)
  await capture('offline')
  await button('Copy setup for agent').click()
  const install = await manual.inputValue()
  assert.ok(install.includes(metadata.sha256) && install.includes(metadata.zip) && install.includes('start.py'))
  assert.doesNotMatch(install, /control.py|save_music/)
  await page.keyboard.press('Escape')
  await button('Back to home').click()
  await navSignIn.click()
  await button('Continue with Google').waitFor()
  assert.equal(await page.innerText('#connectionTitle'), 'Sign in or sign up')
  await page.keyboard.press('Escape')
  assert.ok(await page.isVisible('#startChat'))
  assert.equal(await page.evaluate(() => !!window.player), false)
  assert.deepEqual(requests, [])
  {
    const guest = await session(false)
    const upload = await guest.newPage()
    await upload.goto(origin + '/')
    await upload.click('#startUpload')
    await upload.locator('#musicDialog[open] #browseMusic').waitFor()
    assert.ok(await upload.isHidden('#destination'))
    assert.equal(await upload.evaluate(() => localStorage.getItem('fretroom.lessons')), null)
    await upload.keyboard.press('Escape')
    await upload.locator('#emptyTab').waitFor()
    await guest.close()
  }
  for (const denied of [false, true]) {
    const guest = await session(false)
    const copyPage = await guest.newPage()
    await copyPage.goto(origin + '/')
    await copyPage.evaluate((denied) => {
      navigator.clipboard.writeText = async (text) => {
        if (denied) throw Error('Denied')
        window.copied = text
      }
    }, denied)
    await copyPage.click('#startChat')
    const manual = copyPage.locator('#manual[open] textarea')
    const text = denied ? await manual.inputValue() : await copyPage.evaluate(() => window.copied)
    if (denied) {
      assert.ok(await manual.evaluate(box => box.selectionStart === 0 && box.selectionEnd === box.value.length))
      await copyPage.keyboard.press('Escape')
    }
    await settled(copyPage)
    assert.match(text, /^Fill this Fretroom version/)
    const version = JSON.parse(text.split('My selected piece ').at(-1))
    const query = new URL(copyPage.url()).searchParams
    assert.equal(query.get('lesson'), version.set)
    assert.equal(query.get('item'), version.pieceId)
    assert.equal(await copyPage.innerText('#title'), 'Untitled')
    if (!denied) {
      assert.match(await copyPage.innerText('#toast'), /which song to add/)
      const again = await guest.newPage()
      await again.goto(origin + '/')
      await again.evaluate(() => {
        navigator.clipboard.writeText = async (text) => { window.copied = text }
      })
      await again.click('#startChat')
      await settled(again)
      const repeated = JSON.parse((await again.evaluate(() => window.copied)).split('My selected piece ').at(-1))
      assert.equal(repeated.pieceId, version.pieceId)
      assert.equal(await again.evaluate(() => JSON.parse(localStorage.getItem('fretroom.lessons')).length), 1)
    }
    await guest.close()
  }
  await enterGuest(page)
  await page.reload()
  await settled(page)
  assert.equal(await page.isVisible('#connection'), false)
  console.log('PASS hosted welcome, guest session, and mobile layout')
  // A missing account module cannot silently open an incoming link locally.
  const link = studio + '#v1=chords/60/C/C,G/Warmup'
  // Fail both the preload and any retry by the module loader.
  const unavailable = (route) => route.abort()
  await page.route(origin + '/account.js', unavailable)
  await page.goto(link)
  await page.locator('#useLocal').waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('fretroom.lessons')), null)
  assert.equal(page.url(), link)
  await capture('account-unavailable')
  await page.unroute(origin + '/account.js', unavailable)
  await page.click('#retryStudio')
  await settled(page)
  await page.waitForFunction(
    () => document.querySelector('#title').innerText === 'Warmup',
  )
  assert.equal(await local(), 'Warmup')
  assert.deepEqual(requests, [])
  console.log('PASS signed-out link stays local')
  assert.equal(await page.innerText('#connect'), 'Sign in')
  await onlyRequest()
  assert.deepEqual(await call('connect_fretroom', {}), {
    status: 'approval_required',
  })
  await button('Not now').click()
  await page.waitForFunction(
    () =>
      document.getElementById('connectionTitle').textContent ===
      'Sign in or sign up',
  )
  assert.deepEqual(await call('connect_fretroom', {}), { status: 'declined' })
  assert.deepEqual(requests, [])
  await page.click('[data-kind=electric]')
  await page.waitForFunction(() => player.instrument() === 'electric')
  await settled(page)
  await page.click('#connect')
  await capture('login')
  const popup = async () => {
    const ready = ctx.waitForEvent('page', { timeout: 12000 })
    await button('Continue with Google').click()
    const login = await ready
    await login.waitForURL('http://127.0.0.1:9191/**')
    assert.doesNotMatch(decodeURIComponent(login.url()), /lesson=|item=|#v1=/)
    return login
  }
  const first = await popup()
  await first.close()
  await page.getByText(/Google sign-in didn’t finish/).waitFor()
  assert.equal(await local(), 'Warmup')
  console.log('PASS popup cancellation, no music in the redirect')
  const login = await popup()
  const cont = login.getByText(/Add new account/i)
  await cont.click({ timeout: 6000 })
  const email = 'test-' + crypto.randomUUID() + '@example.test'
  // The rules suite creates other Google identities in this same emulator.
  // Both browser profiles must explicitly reuse the account created here.
  const reuse = (popup) =>
    popup.locator('.js-reuse-account', { hasText: email }).click()
  await login.locator('#email-input').fill(email)
  await login.locator('#sign-in').click({ timeout: 6000 })
  await button('Save to My Pieces').waitFor()
  await settled(page)
  assert.equal(await page.isVisible('#access'), true)
  assert.equal(await page.isVisible('#connection'), false)
  await onlyRequest()
  assert.equal(await page.innerText('header #connect'), 'Account')
  assert.ok(await page.isVisible('header #connect + .docs'))
  assert.equal(await page.innerText('#libraryFoot'), 'Examples')
  await capture('library')
  if (process.env.TEST_STORAGE === 'fixture') assert.deepEqual(mockDatabase, {})
  await button('Save to My Pieces').click()
  await page.locator('#libraryPrompts:empty').waitFor({ state: 'attached' })
  await page.locator('#pieceRows .musicName').waitFor()
  assert.equal(await page.innerText('#shelfPlace'), 'Synced')
  assert.ok(await page.isVisible('#list[data-mode=library] #newPiece'))
  assert.equal(await local(), 'Warmup')
  await settled(page)
  assert.equal(await page.innerText('#title'), 'Warmup')
  assert.equal(await page.evaluate(() => player.instrument()), 'electric')
  const cloudPiece = page.url()
  assert.ok(cloudPiece.includes('?lesson=music&item='))
  await page.reload()
  await settled(page)
  assert.equal(await page.isVisible('#shelf'), false)
  assert.equal(await page.innerText('#title'), 'Warmup')
  assert.equal(page.url(), cloudPiece)
  console.log(
    'PASS optional copy into My Pieces, no new set or forced playback, exact piece bookmark',
  )
  const other = await session(false)
  const fresh = await other.newPage()
  fresh.setDefaultTimeout(18000)
  await fresh.goto(studio + '#connect')
  await settled(fresh)
  assert.equal(await fresh.innerText('#connect'), 'Sign in')
  assert.equal(
    await fresh.locator('dialog[open] h2').innerText(),
    'Live editing unavailable',
  )
  await fresh.getByText('Return to studio').click()
  await fresh.goto(studio + '#my-music')
  await fresh.getByText('Open My Pieces', { exact: true }).waitFor()
  assert.equal(
    await fresh.evaluate(() => localStorage.getItem('fretroom.lessons')),
    null,
  )
  // The first sign-in must work directly from home, even while the large
  // guitar module is still downloading. No guest studio needs to be mounted.
  let releaseGuitar
  const waiting = new Promise((resolve) => { releaseGuitar = resolve })
  await fresh.route('**/sdk/guitar.js*', async (route) => {
    await waiting
    await route.continue()
  }, { times: 1 })
  await fresh.goto(origin + '/', { waitUntil: 'commit' })
  await fresh.locator('.welcomeNav').getByRole('button', { name: 'Sign in' }).click()
  await fresh.getByRole('heading', { name: 'Sign in or sign up' }).waitFor()
  const ready = other.waitForEvent('page')
  await fresh.getByRole('button', { name: 'Continue with Google' }).click()
  const login2 = await ready
  releaseGuitar()
  await reuse(login2)
  await fresh.locator('#pieceRows .musicName').waitFor()
  await settled(fresh)
  assert.equal(await fresh.innerText('.musicName'), 'Warmup')
  assert.equal(await fresh.innerText('#title'), 'Warmup')
  assert.equal(await fresh.evaluate(() => player.instrument()), 'electric')
  assert.equal(
    await fresh.evaluate(() => localStorage.getItem('fretroom.lessons')),
    null,
  )
  console.log(
    'PASS unsupported browser fallback, second profile opens My Pieces after sign-in, guitar restored',
  )
  let restore
  const restoring = new Promise((resolve) => { restore = resolve })
  const holdAccount = async (route) => {
    await restoring
    await route.fallback()
  }
  await page.route(origin + '/account.js', holdAccount)
  await page.goto(origin + '/', { waitUntil: 'commit' })
  await page.locator('#startupStatus').waitFor()
  assert.equal(await page.textContent('#connect'), '')
  assert.equal(await page.isVisible('#connection'), false)
  restore()
  await settled(page)
  await page.unroute(origin + '/account.js', holdAccount)
  assert.equal(await page.innerText('#connect'), 'Account')
  assert.equal(await page.isVisible('#connection'), false)
  await button('Account').click()
  assert.match(await page.innerText('.identity'), /@example.test/)
  await capture('account')
  await page.keyboard.press('Escape')
  await page.click('#examples')
  await page.evaluate(() => { window.mounted = player })
  await page.click('.space .home')
  assert.ok(await page.evaluate(() => window.mounted === player))
  await page.locator('#list[data-mode=library] .musicName').waitFor()
  console.log('PASS signed-in home, identity and wordmark return without reload')
  await page.goto(studio)
  await settled(page)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await onlyRequest()
  assert.deepEqual(await call('connect_fretroom', {}), {
    status: 'approval_required',
  })
  await button('Not now').click()
  await onlyRequest()
  assert.deepEqual(await call('connect_fretroom', {}), { status: 'declined' })
  await page.goto(studio + '#reconnect')
  await button('Reconnect').waitFor()
  // Background tabs can deliver the previous dialog's queued close event
  // after the user has explicitly reopened it from a reconnect link.
  await page.evaluate(() =>
    document.getElementById('access').dispatchEvent(new Event('close')),
  )
  assert.ok(
    await button('Reconnect').isVisible(),
    'a stale close dismissed Reconnect',
  )
  await page.keyboard.press('Escape')
  await page.locator('#libraryPrompts:empty').waitFor({ state: 'attached' })
  assert.deepEqual(await call('connect_fretroom', {}), { status: 'declined' })
  await page.goto(studio + '#reconnect')
  await button('Reconnect').waitFor()
  await onlyRequest()
  await capture('reconnect')
  await page.setViewportSize({ width: 375, height: 720 })
  await capture('mobile')
  await button('Reconnect').click()
  await page.waitForFunction(
    () => document.getElementById('connect').dataset.connected === 'true',
  )
  assert.ok((await call('capabilities', {})).controls.includes('save_music'))
  assert.equal((await call('list', {})).sets[0].pieces[0].title, 'Warmup')
  await page.setViewportSize({ width: 1280, height: 720 })
  const saved = await call('save_music', {
    title: 'In the studio',
    music: { kind: 'scale', root: 'C', family: 'major' },
  })
  assert.equal(saved.ok, true)
  assert.equal(saved.url, studio + '?lesson=music&item=' + saved.pieceId)
  await settled(page)
  assert.equal(await page.innerText('#title'), 'In the studio')
  assert.equal(await page.isVisible('#shelf'), false)
  const active = (await call('list', {})).standalone.find((p) => p.current)
  assert.equal(active.pieceId, saved.pieceId)
  assert.equal(active.kind, 'scale')
  const renamed = await call('rename', {
    set: active.set, pieceId: active.pieceId, rev: active.rev, name: 'Scale exercise',
  })
  assert.equal(renamed.ok, true)
  assert.equal(await page.innerText('#title'), 'Scale exercise')
  assert.equal(page.url(), saved.url)
  saved.rev = (await call('undo', {})).rev
  assert.equal(await page.innerText('#title'), 'In the studio')
  const edit = await call('save_music', {
    set: saved.set,
    rev: saved.rev,
    pieceId: saved.pieceId,
    music: { kind: 'scale', root: 'D', family: 'major' },
  })
  assert.equal(edit.ok, true)
  assert.notEqual(edit.rev, saved.rev)
  assert.equal(edit.pieceId, saved.pieceId)
  await settled(page)
  await call('undo', {})
  const parent = (await call('list', {})).sets.find((s) => s.id === saved.set)
  const variation = await call('save_music', {
    set: parent.id,
    rev: parent.rev,
    variationOf: saved.pieceId,
    title: 'Another key',
    music: { kind: 'scale', root: 'E', family: 'major' },
  })
  assert.ok(variation.ok, JSON.stringify(variation))
  await settled(page)
  assert.deepEqual(
    await page.locator('#pieceRows [data-active=true] :is(.label, .partName)').allTextContents(),
    ['In the studio', 'Another key'],
  )
  assert.deepEqual(
    await page.locator('#pieceRows .label').allTextContents(),
    ['Warmup', 'In the studio'],
  )
  console.log('PASS authorized assistant adds a variation to the correct row')
  assert.notEqual(variation.pieceId, saved.pieceId)
  // The studio can resume the original from a synced bookmark. Clicking
  // the current title starts a rename, so start from a different file.
  await fresh.goto(cloudPiece)
  await settled(fresh)
  assert.equal(await fresh.innerText('#title'), 'Warmup')
  await fresh
    .locator('#pieceRows .musicName', { hasText: 'In the studio' })
    .click()
  await settled(fresh)
  assert.equal(fresh.url(), saved.url)
  assert.deepEqual(
    await fresh.locator('#pieceRows [data-active=true] :is(.label, .partName)').allTextContents(),
    ['In the studio', 'Another key'],
  )
  await fresh
    .locator('#pieceRows .partName', { hasText: 'Another key' })
    .click()
  await settled(fresh)
  assert.equal(fresh.url(), variation.url)
  assert.equal(await fresh.innerText('#title'), 'Another key')
  assert.equal(
    await fresh.evaluate(() => localStorage.getItem('fretroom.lessons')),
    null,
  )
  await other.close()
  console.log(
    'PASS original and variation reopen separately from a second signed-in profile',
  )
  const legacy = crypto.randomUUID()
  const copied = await call('apply', {
    set: legacy,
    name: 'Sync Check',
    piece: {
      id: 'check',
      title: 'Sync Check',
      play: 'music',
      music: { kind: 'scale', root: 'C', family: 'major' },
    },
  })
  assert.ok(copied.ok)
  await settled(page)
  assert.equal(page.url(), studio + '?lesson=' + legacy + '&item=check')
  assert.ok(await page.isVisible('#list[data-mode=library] #newPiece'))
  assert.equal(await page.innerText('#pieceRows [aria-current=true]'), 'Saved music')
  console.log(
    'PASS single-piece sets from earlier sign-ins retain their bookmarks under My Pieces',
  )
  await button('Account').click()
  await button('Disconnect assistant').click()
  await onlyRequest()
  await button('Connect assistant').click()
  await button('Allow access').click()
  await page.waitForFunction(async () =>
    (await window.toolNames()).includes('list'),
  )
  await page.reload()
  await settled(page)
  assert.equal(await page.innerText('#title'), 'Saved music')
  assert.doesNotMatch(await page.innerText('#list'), /sync check|\bmore\b/i)
  assert.equal(await page.innerText('#list .addVersion'), 'Add version')
  await onlyRequest()
  // The sidebar must change just this cloud document. Reopen from storage
  // after each deletion so a stale in-memory row can't make the test pass.
  const synced = () => page.waitForFunction(() =>
    document.getElementById('shelfPlace').textContent === 'Synced',
  )
  await page.click('#newPiece')
  await page.fill('#pieceRows .rename', 'Temporary practice')
  await page.keyboard.press('Enter')
  await settled(page)
  assert.ok(await page.isHidden('#list .addVersion'))
  await page.click('#choose')
  await page.locator('#titles').getByText('Add version', { exact: true }).click()
  await page.keyboard.press('Enter')
  await settled(page)
  await synced()
  await page.reload()
  await settled(page)
  assert.equal(await page.innerText('#title'), 'Version 1')
  await page.click('[aria-current=true] + .fileActions')
  // Read in the click task. A reload can otherwise observe the previous
  // 'Synced' while the deletion is still waiting for its first save timer.
  const afterDelete = await page.locator('#fileMenu >> text=Delete version').evaluate(button => {
    button.click()
    return document.getElementById('shelfPlace').textContent
  })
  assert.equal(afterDelete, 'Syncing…')
  await settled(page)
  await synced()
  await page.reload()
  await settled(page)
  assert.equal(await page.innerText('#title'), 'Temporary practice')
  assert.equal(await page.locator('[data-active=true] .partName').count(), 0)
  await page.click('[aria-current=true] + .fileActions')
  await page.click('#fileMenu >> text=Delete file')
  await page.click('#confirmDelete')
  await settled(page)
  await synced()
  await page.reload()
  await settled(page)
  assert.deepEqual((await page.locator('#pieceRows .label').allTextContents()).sort(),
    ['In the studio', 'Saved music', 'Warmup'])
  assert.equal(await local(), 'Warmup')
  console.log('PASS signed-in version and file deletion persist separately and preserve other files')
  await button('Account').click()
  console.log(
    'PASS ' +
      (native ? 'native WebMCP' : 'legacy tool fixture') +
      ' consent, save_music, revision, undo and revocation',
  )
  await button('Sign out').click()
  await enterGuest(page)
  assert.equal(await local(), 'Warmup')
  const sibling = await ctx.newPage()
  sibling.setDefaultTimeout(18000)
  await sibling.goto(studio)
  await enterGuest(sibling)
  assert.equal(await sibling.innerText('#title'), 'Warmup')
  await page.bringToFront()
  await page.goto(studio + '#v1=scale/60/C/major/Private')
  await page.waitForFunction(
    () =>
      document.querySelector('#title').innerText === 'Private' &&
      location.search.includes('item='),
  )
  await settled(page)
  assert.deepEqual(await call('connect_fretroom', {}), {
    status: 'approval_required',
  })
  const returning = await popup()
  await reuse(returning)
  await button('Allow access').waitFor()
  await capture('return')
  await sibling.getByRole('button', { name: 'Account', exact: true }).waitFor()
  await settled(sibling)
  await onlyRequest(sibling)
  assert.equal(await sibling.isVisible('#access'), false)
  assert.doesNotMatch(await sibling.innerText('#pieceRows'), /Private/)
  await button('Keep in browser').waitFor()
  await onlyRequest()
  await button('Keep in browser').click()
  await button('Not now').click()
  await onlyRequest()
  assert.equal(await page.isVisible('#access'), false)
  assert.deepEqual(
    (await page.locator('#pieceRows .label').allTextContents()).sort(),
    ['In the studio', 'Saved music', 'Warmup'],
  )
  assert.equal(await page.locator('dialog[open]').count(), 0)
  if (process.env.TEST_STORAGE === 'fixture') {
    // Fail the music transaction alone. Preferences can still flush on sign-out.
    await page.evaluate(() => {
      window.failMusicSave = true
    })
    const pieces = page.locator('#pieceRows')
    await pieces.getByRole('button', { name: 'Warmup', exact: true }).press('F2')
    await page.fill('#pieceRows .rename', 'Recovered edit')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() =>
      document.getElementById('shelfPlace').textContent.includes('Couldn’t sync'),
    )
    await button('Account').click()
    await button('Sign out').click()
    const info = page.locator('#connectionInfo')
    const saved = info.filter({ hasText: /you can sign out now/i })
    await info.filter({ hasText: /wait for sync/i }).waitFor()
    assert.equal(await button('Sign out').isVisible(), true)
    await page.evaluate(() => {
      window.failMusicSave = false
    })
    await saved.waitFor()
    await button('Sign out').click()
    await enterGuest(page)
    await page.goto(studio + '#my-music')
    await reuse(await popup())
    const recovered = pieces.getByRole('button', { name: 'Recovered edit', exact: true })
    await recovered.waitFor()
    await settled(page)
    console.log('PASS sign-out waits for the failed rename to retry and reopen')

    // The last opened file is already selected when returning to the studio.
    assert.equal(await recovered.getAttribute('aria-current'), 'true')
    await recovered.click()
    // Start sign-out in the very same task as blur, before the save timer runs.
    await page.fill('#pieceRows .rename', 'Last edit')
    await page.evaluate(() => {
      document.querySelector('#pieceRows .rename').blur()
      document.getElementById('connect').click()
      Array.from(document.querySelectorAll('#account button'))
        .find((el) => el.textContent === 'Sign out')
        .click()
    })
    await saved.waitFor()
    assert.ok(
      Object.values(mockDatabase).some(
        (row) =>
          row.body && JSON.parse(row.body).items.some((p) => p.title === 'Last edit'),
      ),
    )
    await page.keyboard.press('Escape')
    console.log('PASS sign-out flushes an edit still waiting on its save timer')

    const bookmark = page.url()
    const library = await page.evaluate(() => localStorage.getItem('fretroom.lessons'))
    const before = structuredClone(mockDatabase)
    failLibrary = true
    await page.reload()
    await page.locator('#useLocal').waitFor()
    assert.equal(await page.isVisible('#connect'), false)
    assert.equal(await page.isVisible('#newPiece'), false)
    assert.equal(await page.isVisible('#light'), false)
    assert.equal(page.url(), bookmark)
    assert.equal(await page.evaluate(() => localStorage.getItem('fretroom.lessons')), library)
    assert.deepEqual(mockDatabase, before)
    failLibrary = false
    reads.length = 0
    await page.click('#retryStudio')
    await settled(page)
    assert.equal(page.url(), bookmark)
    assert.equal(await page.innerText('#title'), 'Last edit')
    assert.equal(await page.innerText('#connect'), 'Account')
    assert.deepEqual(reads.map((path) => path.split('/').at(-1)).sort(), ['music', 'preferences'])
    await onlyRequest()
    console.log('PASS failed cloud read, retry at exact bookmark, no startup history reads')

    failLibrary = true
    await page.goto(studio)
    await page.locator('#useLocal').click()
    await settled(page)
    assert.equal(await page.innerText('#connect'), 'Reconnect')
    assert.doesNotMatch(await page.innerText('#pieceRows'), /Last edit/)
    assert.equal(await page.evaluate(() => localStorage.getItem('fretroom.lessons')), library)
    failLibrary = false
    await page.reload()
    await settled(page)
    assert.equal(await page.innerText('#connect'), 'Account')
    assert.match(await page.innerText('#pieceRows'), /Last edit/)
    console.log('PASS explicit local fallback is isolated and ends on reload')
  }
  await button('Account').click()
  await button('Sign out').click()
  await enterGuest(page)
  await sibling.locator('#connect[data-session="signed-out"]').waitFor()
  await settled(sibling)
  await sibling.locator('#connection[open]').waitFor()
  assert.equal(await sibling.innerText('#connectionTitle'), 'Sign in again')
  assert.doesNotMatch(await sibling.innerText('#pieceRows'), /In the studio/)
  await sibling.close()
  console.log('PASS a second tab follows sign-in and sign-out without copying files or reusing consent')
  await page.locator('#list[data-mode=library] #startSearch').waitFor()
  assert.ok(
    (await page.locator('#pieceRows .label').allTextContents()).includes('Private'),
  )
  console.log(
    'PASS assistant-initiated sign-in preserves intent, explicit refusals leave the new piece local and tools unavailable',
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS Firebase Auth emulator, consent, copy into account, reopen and sign out. Storage: ' +
      (process.env.TEST_STORAGE || 'Firestore emulator'),
  )
} finally {
  await browser.close()
  await server.close()
}
