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
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--disable-webgl', '--disable-features=WebGPU', '--mute-audio'],
})
const origin = 'http://127.0.0.1:5198'
const studio = origin + '/playground.html'
try {
  const ctx = await browser.newContext()
  const errors = [],
    requests = []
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
  await ctx.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5198') return
    window.toolsForTest = new Map()
    Object.defineProperty(navigator, 'modelContext', {
      value: {
        registerTool(tool, { signal }) {
          window.toolsForTest.set(tool.name, tool)
          signal.addEventListener('abort', () =>
            window.toolsForTest.delete(tool.name),
          )
        },
      },
    })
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
  })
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
  const page = await ctx.newPage()
  page.setDefaultTimeout(18000)
  const button = (text) => page.getByRole('button', { name: text, exact: true })
  const local = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('fretroom.lessons'))[0].items[0].title,
    )
  await page.goto(studio + '#v1=chords/60/C/C,G/Local')
  await settled(page)
  await page.waitForFunction(
    () => document.querySelector('#title').innerText === 'Local',
  )
  assert.equal(await local(), 'Local')
  assert.deepEqual(requests, [])
  console.log('PASS signed-out link stays local')
  assert.equal(await page.innerText('#connect'), 'Sign in')
  await page.click('#connect')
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
  assert.equal(await local(), 'Local')
  console.log('PASS popup cancellation, no music in the redirect')
  const login = await popup()
  const cont = login.getByText(/Add new account/i)
  await cont.click({ timeout: 6000 })
  await login
    .locator('#email-input')
    .fill('test-' + crypto.randomUUID() + '@example.test')
  await login.locator('#sign-in').click({ timeout: 6000 })
  await button('Copy and continue').waitFor()
  await settled(page)
  if (process.env.TEST_STORAGE === 'fixture')
    assert.equal(await page.evaluate(() => localStorage.getItem('db')), null)
  await button('Copy and continue').click()
  await page.waitForFunction(
    () => document.querySelector('#title')?.innerText === 'Local',
  )
  await settled(page)
  await button('Account').waitFor()
  assert.equal(await local(), 'Local')
  const cloudPiece = page.url()
  await page.reload()
  await settled(page)
  assert.equal(await page.innerText('#title'), 'Local')
  assert.equal(page.url(), cloudPiece)
  await button('Account').click()
  assert.equal(await page.evaluate(() => window.toolsForTest.size), 0)
  await button('Allow browser assistant').click()
  await button('Disconnect browser assistant').waitFor()
  await page.locator('#connection [aria-label=Close]').click()
  const call = (name, args) =>
    page.evaluate(
      async ([name, args]) => {
        const result = await window.toolsForTest.get(name).execute(args)
        return JSON.parse(result.content[0].text)
      },
      [name, args],
    )
  const saved = await call('save_music', {
    title: 'In the studio',
    music: { kind: 'scale', root: 'C', family: 'major' },
  })
  assert.equal(saved.ok, true)
  assert.equal(saved.url, studio + '?lesson=music&item=' + saved.pieceId)
  await settled(page)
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
  await button('Account').click()
  await button('Disconnect browser assistant').click()
  assert.equal(await page.evaluate(() => window.toolsForTest.size), 0)
  console.log(
    'PASS simulated browser agent consent, save_music, revision, undo and revocation',
  )
  await button('Sign out').click()
  await page.locator('#connect[data-local]').waitFor()
  await settled(page)
  assert.equal(await local(), 'Local')
  assert.deepEqual(errors, [])
  console.log(
    'PASS Firebase Auth emulator, consent, copy into account, reopen and sign out. Storage: ' +
      (process.env.TEST_STORAGE || 'Firestore emulator'),
  )
} finally {
  await browser.close()
  await server.close()
}
