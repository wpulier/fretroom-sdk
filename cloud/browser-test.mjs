// Exercise the compiled account build without contacting a provider or sending mail.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { settled } from '../tools/on-page.mjs'

const web = new URL('./web/', import.meta.url)
const { cloud } = JSON.parse(readFileSync(new URL('space.json', web)))
const { origin, url } = cloud
assert.equal(origin, 'https://studio.example.test')
assert.equal(url, 'https://fretroom-test.supabase.co')
const browser = await chromium.launch({
  channel: process.env.CHROME ? undefined : 'chrome',
  executablePath: process.env.CHROME,
  args: ['--disable-webgl', '--disable-features=WebGPU', '--mute-audio'],
})
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const problems = [],
    requests = [],
    library = []
  const user = {
    id: crypto.randomUUID(),
    email: 'tester@example.test',
    is_anonymous: false,
  }
  const command = {
    id: crypto.randomUUID(),
    command: {
      tool: 'save_music',
      args: {
        title: 'Account scale',
        music: { kind: 'scale', root: 'C', family: 'major' },
      },
    },
  }
  page.setDefaultTimeout(45000)
  page.on('pageerror', (error) => problems.push(error.message))
  await page.routeWebSocket('**/*', () => {})
  await page.route('**/*', async (route) => {
    const r = route.request(),
      address = new URL(r.url())
    const path = address.pathname
    if (address.origin === origin)
      return route.fulfill({ path: new URL('.' + path, web).pathname })
    if (address.origin === url) {
      requests.push(path)
      const headers = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST,GET,DELETE,PATCH,OPTIONS',
        'Access-Control-Allow-Headers': '*',
      }
      const send = (json) => route.fulfill({ json, headers })
      if (r.method() === 'OPTIONS') return send({})
      if (path === '/auth/v1/otp') return send({})
      if (path === '/auth/v1/verify')
        return send({
          user,
          access_token: 'fixture',
          refresh_token: 'fixture',
          expires_in: 3600,
          token_type: 'bearer',
        })
      if (path === '/auth/v1/user') return send(user)
      if (path === '/auth/v1/logout') return send({})
      if (path.startsWith('/rest/v1/')) {
        assert.equal(r.headers().authorization, 'Bearer fixture')
        if (path.endsWith('/fr_documents')) {
          if (r.method() === 'POST') {
            library.push({ ...r.postDataJSON(), rev: 'r1' })
            return send([{ rev: 'r1' }])
          }
          return send(library)
        }
        if (path.endsWith('/fr_commands')) {
          if (r.method() === 'PATCH') {
            Object.assign(command, r.postDataJSON())
            return send([{ id: command.id }])
          }
          return send(
            command.claimed
              ? []
              : [{ ...command, created: new Date().toISOString() }],
          )
        }
        return send([])
      }
    }
    problems.push(address.href)
    return route.abort()
  })
  const studio = origin + '/playground.html'
  await page.goto(studio + '#v1=chords/60/C/C,G/Local')
  await settled(page)
  const local = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem('fretroom.lessons'))[0].items.map(
        (p) => p.title,
      ),
    )
  assert.deepEqual(await local(), ['Local'])
  assert.deepEqual(requests, [])
  await page.click('#connect')
  await page.getByLabel('Email address').fill(user.email)
  await page.getByText('Send code', { exact: true }).click()
  await page.getByLabel('Email code').fill('123456')
  await page.getByText('Sign in', { exact: true }).click()
  await page
    .getByText('Your cloud library', { exact: true })
    .waitFor({ state: 'attached' })
  await settled(page)
  await page.waitForFunction(
    () => document.querySelector('#title').innerText === 'Account scale',
  )
  for (let i = 0; i < 150 && !command.result; i++)
    await page.waitForTimeout(100)
  assert.deepEqual(await local(), ['Local'])
  assert.equal(library.length, 1)
  assert.equal(library[0].document.items.length, 1)
  assert.equal(command.result?.ok, true, JSON.stringify(command.result))
  assert.equal(
    command.result.url,
    studio + '?lesson=music&item=' + command.result.pieceId,
  )
  await page.click('#connect')
  await page.getByText('Sign out', { exact: true }).click()
  await page
    .getByText('Sync across devices', { exact: true })
    .waitFor({ state: 'attached' })
  await settled(page)
  await page.click('#library')
  await page.locator('#contents .musicName').waitFor()
  assert.deepEqual(
    await page.locator('#contents .musicName').allTextContents(),
    ['Local'],
  )
  assert.deepEqual(problems, [])
  console.log(
    'PASS simulated account, local isolation, authenticated command, saved URL and sign-out',
  )
} finally {
  await browser.close()
}
