// The local server that keeps lessons as files: what it serves, what it writes, and what
// it refuses. Each check has a folder of its own, like the one that somebody downloads.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import * as fs from 'node:fs'
import { createServer, request } from 'node:http'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const windows = process.platform === 'win32'
const python = process.env.PYTHON ?? (windows ? 'python' : 'python3')
// Windows may give a short name for it, and the server says the long one.
const root = fs.realpathSync.native(
  fs.mkdtempSync(join(tmpdir(), 'fretroom-server-')),
)
const running = new Set()

/** A folder to run it in. `run()` starts it and gives its address. */
function folder(name) {
  const home = join(root, name.replace(/\W+/g, '-'), 'Fretroom-lessons')
  const lessons = join(home, 'lessons')
  fs.mkdirSync(join(home, 'sdk'), { recursive: true })
  fs.mkdirSync(lessons)
  for (const name of ['start.py', 'control.py', 'check.py'])
    fs.copyFileSync('starter/' + name, join(home, name))
  fs.copyFileSync('site/format.json', join(home, 'format.json'))
  fs.writeFileSync(join(home, 'index.html'), '<title>The page</title>')
  fs.writeFileSync(join(home, 'playground.js'), 'export {}')
  fs.writeFileSync(join(home, 'sdk/package.json'), '{"version":"9.8.7"}')
  fs.writeFileSync(join(home, 'sdk/LICENSE'), 'MIT')
  fs.writeFileSync(join(lessons, 'README.md'), 'For an agent')
  const at = {
    home,
    lessons,
    read: (file) => fs.readFileSync(join(lessons, file), 'utf8'),
    write: (file, x) =>
      fs.writeFileSync(
        join(lessons, file),
        typeof x === 'string' ? x : JSON.stringify(x),
      ),
    has: (file) => fs.existsSync(join(lessons, file)),
    files: (inside = '.') => fs.readdirSync(join(lessons, inside)).sort(),
    async run(...more) {
      // A port of its own, or what the check asks for.
      if (!more.includes('--port')) more.push('--port', await free())
      const process = spawn(python, [join(home, 'start.py'), ...more], {
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      running.add(process)
      at.process = process
      const [said] = await once(process.stdout.setEncoding('utf8'), 'data')
      at.said = said
      at.url = said.match(/http:\/\/\S+/)[0]
      at.port = +new URL(at.url).port
      return at
    },
    /** Asks for exactly this path, with these headers. */
    ask(method, path, { body, headers = {}, host = '127.0.0.1' } = {}) {
      return new Promise((done, fail) => {
        const ours = `http://127.0.0.1:${at.port}`
        const out = request(
          {
            ...{ host, port: at.port, method, path },
            headers: {
              ...(['PUT', 'DELETE'].includes(method) && { Origin: ours }),
              ...headers,
            },
          },
          async (answer) => {
            let text = ''
            for await (const part of answer.setEncoding('utf8')) text += part
            const { statusCode: status, headers } = answer
            let json
            try {
              json = JSON.parse(text)
            } catch {}
            done({ status, headers, text, json })
          },
        )
        out.on('error', fail)
        out.end(typeof body === 'object' ? JSON.stringify(body) : body)
      })
    },
    list: async () => (await at.ask('GET', '/lessons')).json,
    put: (id, body, rev) =>
      at.ask('PUT', '/lessons/' + id, {
        ...{ body, headers: rev ? { 'If-Match': rev } : {} },
      }),
    earlier: async (id) =>
      (await at.ask('GET', `/lessons/${id}/earlier`)).json.map((v) => [
        ...[v.by, v.items.map((x) => x.id).join('')],
      ]),
  }
  return at
}
async function free() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  probe.close()
  await once(probe, 'close')
  return port
}
const lesson = (...ids) => ({ name: 'L', items: ids.map((id) => ({ id })) })
const run = promisify(execFile)
/** What `start.py check` says, line by line, and how it ends. */
const check = (at, ...more) =>
  run(python, [join(at.home, 'start.py'), 'check', ...more]).then(
    ({ stdout }) => [0, stdout.trim().split(/\r?\n/)],
    ({ code, stdout, stderr }) => {
      assert.equal(stderr, '')
      return [code, stdout.trim().split(/\r?\n/)]
    },
  )

const checks = {
  async 'the page, and where the lessons are'(at) {
    await at.run()
    assert.equal((await at.ask('GET', '/')).text, '<title>The page</title>')
    const script = await at.ask('GET', '/playground.js')
    assert.match(script.headers['content-type'], /^text\/javascript/)
    assert.equal((await at.ask('GET', '/sdk/LICENSE')).text, 'MIT')
    assert.deepEqual((await at.ask('GET', '/space.json')).json, {
      ...{ files: true, version: '9.8.7', folder: at.lessons },
    })
    const { stdout } = await run(python, [join(at.home, 'start.py'), 'version'])
    assert.equal(stdout.trim(), '9.8.7')
  },
  async 'nobody else on the network'(at) {
    await at.run()
    const outside = Object.values(networkInterfaces())
      .flat()
      .find((x) => x.family === 'IPv4' && !x.internal)
    if (!outside) return
    await assert.rejects(at.ask('GET', '/', { host: outside.address }), {
      code: /ECONNREFUSED|EHOSTUNREACH|ETIMEDOUT/,
    })
  },
  async 'a bare SDK score opens without rewriting its source'(at) {
    const score = {kind:'sheet',text:'[C] [Am]'}
    at.write('my-music.json',score)
    assert.equal((await check(at))[0],0)
    await at.run()
    const [set] = await at.list()
    assert.equal(set.id,'my-music')
    assert.equal(set.items[0].id,'score')
    assert.equal(set.items[0].play,'music')
    assert.deepEqual(set.items[0].music,score)
    assert.equal(at.read('my-music.json'),JSON.stringify(score))
    at.write('my-music.json',{kind:'textTab'})
    assert.equal((await check(at))[0],1)
    assert.equal((await at.put('my-music',set,set.rev)).status,409)
  },
  async 'a lesson is kept, and given back'(at) {
    await at.run()
    assert.deepEqual(await at.list(), [])
    const made = await at.put('a', { ...lesson('x'), created: 5, teacher: 'é' })
    assert.equal(made.status, 200)
    assert.equal(made.json.file, join(at.lessons, 'a.json'))
    const [a] = await at.list()
    assert.deepEqual(a, {
      ...{ id: 'a', name: 'L', created: 5, teacher: 'é', items: [{ id: 'x' }] },
      ...{ rev: made.json.rev, file: made.json.file },
    })
    // Written by hand, it knows when that was.
    at.write('b.json', lesson('y'))
    const b = (await at.list()).find((l) => l.id === 'b')
    assert.ok(Math.abs(b.created - Date.now()) < 60_000)
    assert.ok(!at.files().some((name) => name.endsWith('.part')))
  },
  async 'what does not belong in a file never gets there'(at) {
    await at.run()
    const { rev } = (await at.put('a', lesson('x'))).json
    const before = at.read('a.json')
    for (const [status, body, known] of [
      [409, lesson('y'), 'another'],
      // Without a word on what it has seen, it does not go over anything.
      [409, lesson('y')],
      [400, '{"name":', rev],
      [400, '[1]', rev],
      [400, '{"items":3}', rev],
      [400, '{"items":[NaN]}', rev],
      [400, '', rev],
      [413, { ...lesson('x'), notes: 'x'.repeat(1_100_000) }, rev],
    ]) {
      const answer = await at.put('a', body, known)
      assert.equal(answer.status, status, JSON.stringify(body).slice(0, 40))
      assert.equal(at.read('a.json'), before)
    }
    assert.equal((await at.put('a', lesson('y'), rev)).status, 200)
  },
  async 'only this page asks'(at) {
    await at.run()
    await at.put('a', lesson('x'))
    const evil = { Origin: 'https://evil.example' }
    for (const [method, path, headers] of [
      ['GET', '/lessons', { Host: 'evil.example' }],
      ['GET', '/space.json', { Host: 'evil.example' }],
      ['GET', '/lessons/a/earlier', { Host: 'evil.example' }],
      ['GET', '/lessons', evil],
      ['PUT', '/lessons/a', evil],
      ['DELETE', '/lessons/a', evil],
      ['PUT', '/lessons/a', { Origin: 'null' }],
      ['DELETE', '/lessons/a', { Host: 'evil.example' }],
      ['PUT', '/lessons/a', { Origin: `http://127.0.0.1:${at.port}.x.test` }],
      ['PUT', '/lessons/a', { Origin: `https://127.0.0.1:${at.port}` }],
    ])
      assert.equal(
        (await at.ask(method, path, { headers, body: '{}' })).status,
        403,
        method + ' ' + path + ' ' + JSON.stringify(headers),
      )
    for (const method of ['PUT', 'DELETE'])
      assert.equal(
        (await at.ask(method, '/lessons/a', { headers: { Origin: [] } }))
          .status,
        403,
      )
    assert.equal((await at.list()).length, 1)
    const { headers } = await at.ask('GET', '/lessons')
    assert.equal(headers['access-control-allow-origin'], undefined)
    // Somebody may call this computer by its other name.
    const host = 'localhost:' + at.port
    assert.equal(
      (await at.ask('GET', '/lessons', { headers: { Host: host } })).status,
      200,
    )
  },
  async 'no way out of the page, and none out of the lessons'(at) {
    at.write('a.json', lesson('x'))
    fs.writeFileSync(join(at.home, '.secret.json'), '{}')
    fs.writeFileSync(join(at.home, '..', 'x.json'), '{"items":[]}')
    if (!windows)
      fs.symlinkSync(join(at.home, '..', 'x.json'), join(at.lessons, 'b.json'))
    await at.run()
    for (const path of [
      ...['/lessons/../start', '/lessons/%2e%2e%2fx', '/lessons/a.json'],
      ...['/sdk/../../start.py', '/start.py', '/START.PY', '/start.py/'],
      ...['/../x.json', '/%2e%2e/x.json', '/sdk/%2e%2e/%2e%2e/x.json'],
      ...['/Lessons/a.json', '//lessons/a.json', '/sdk/../lessons/a.json'],
      ...['/lessons/README.md', '/lessons/', '/sdk/', '/.secret.json'],
      ...['/lessons/earlier/a.json', '/lessons/A', '/lessons/a%00', '/a%00'],
    ])
      assert.equal((await at.ask('GET', path)).status, 404, path)
    for (const path of ['/lessons/../x', '/lessons/%2e%2e%2fx', '/lessons/A'])
      for (const method of ['PUT', 'DELETE'])
        assert.equal(
          (await at.ask(method, path, { body: lesson('y') })).status,
          404,
          method + ' ' + path,
        )
    assert.deepEqual(
      (await at.list()).map((l) => l.id),
      ['a'],
    )
  },
  async 'a deleted lesson is still somewhere'(at) {
    await at.run()
    for (const id of ['x', 'y']) {
      assert.equal((await at.put('a', lesson(id))).status, 200)
      assert.equal((await at.ask('DELETE', '/lessons/a')).status, 200)
      assert.ok(!at.has('a.json'))
    }
    assert.deepEqual(at.files('deleted'), ['a-2.json', 'a.json'])
    assert.deepEqual(JSON.parse(at.read('deleted/a.json')), lesson('x'))
    assert.deepEqual(JSON.parse(at.read('deleted/a-2.json')), lesson('y'))
    assert.deepEqual(await at.list(), [])
    // Another one with that name has nothing to do with it.
    at.write('a.json', lesson('z'))
    await at.list()
    assert.deepEqual(await at.earlier('a'), [['other', 'z']])
    assert.equal((await at.ask('DELETE', '/lessons/none')).status, 404)
    // Nor when somebody has thrown the file away. An agent may do that before it writes a
    // new one, so what the page wrote last is kept like any other deleted lesson.
    const [{ rev }] = await at.list()
    assert.equal((await at.put('a', lesson('mine'), rev)).status, 200)
    fs.rmSync(join(at.lessons, 'a.json'))
    assert.deepEqual(await at.list(), [])
    assert.deepEqual(JSON.parse(at.read('deleted/a-3.json')), lesson('mine'))
    at.write('a.json', lesson('w'))
    assert.deepEqual(await at.earlier('a'), [['other', 'w']])
  },
  async 'the last versions of a lesson'(at) {
    at.write('a.json', lesson('x'))
    await at.run()
    const [{ rev }] = await at.list()
    const next = (await at.put('a', lesson('x', 'y'), rev)).json.rev
    at.write('a.json', lesson('z'))
    // It is noticed on the way to writing, too.
    assert.equal((await at.put('a', lesson('y'), next)).status, 409)
    assert.deepEqual(await at.earlier('a'), [
      ['other', 'x'],
      ['page', 'xy'],
      ['other', 'z'],
    ])
    const all = (await at.ask('GET', '/lessons/a/earlier')).json
    assert.equal(all.at(-1).rev, (await at.list())[0].rev)
    assert.equal(all[1].rev, next)
    // The same again is by whoever wrote it.
    at.write('a.json', JSON.stringify(lesson('z'), null, 2))
    assert.deepEqual((await at.earlier('a')).slice(2), [
      ['other', 'z'],
      ['other', 'z'],
    ])
    let last = (await at.list())[0].rev
    for (let i = 0; i < 25; i++)
      last = (await at.put('a', lesson('n' + i), last)).json.rev
    // An agent may still write what it read before all of that.
    const kept = await at.earlier('a')
    assert.equal(kept.length, 4 + 25)
    assert.deepEqual(kept.at(-1), ['page', 'n24'])
    assert.deepEqual(kept[0], ['other', 'x'])
  },
  async 'the versions of a lesson take no more room than that'(at) {
    await at.run()
    const kept = async (id) => (await at.earlier(id)).map(([, x]) => x)
    // At least twenty of them, however long it is.
    let last
    for (let i = 0; i < 24; i++) {
      const items = lesson('n' + i).items.map((x) => ({
        ...x,
        notes: 'm'.repeat(200_000),
      }))
      last = (await at.put('b', { name: 'L', items }, last)).json.rev
    }
    const long = await kept('b')
    assert.deepEqual([long.length, long[0]], [20, 'n4'])
    // And no more than five hundred of a short one.
    last = undefined
    for (let i = 0; i < 503; i++)
      last = (await at.put('c', lesson('n' + i), last)).json.rev
    const all = await kept('c')
    assert.deepEqual([all.length, all[0]], [500, 'n3'])
  },
  async 'two windows write at once'(at) {
    await at.run()
    let { rev } = (await at.put('a', lesson('x'))).json
    for (let i = 0; i < 6; i++) {
      const answers = await Promise.all(
        [...'abcdefghijkl'].map((id) => at.put('a', lesson(id + i), rev)),
      )
      const won = answers.filter((a) => a.status === 200)
      assert.equal(won.length, 1, answers.map((a) => a.status).join())
      rev = won[0].json.rev
      assert.equal((await at.earlier('a')).length, i + 2)
    }
  },
  async 'a file that cannot be read'(at) {
    await at.run()
    const { rev } = (await at.put('a', lesson('x'))).json
    at.write('b.json', lesson('y'))
    for (const text of [
      ...[
        '{"name":"L","items":[',
        '',
        '[]',
        '{"items":"x"}',
        '{"items":[NaN]}',
        '{"items":[{"bpm":1e999}]}',
      ],
      '[['.repeat(50_000),
    ]) {
      at.write('a.json', text)
      const [a, b] = await at.list()
      assert.ok(a.broken, text.slice(0, 20))
      assert.deepEqual([a.id, a.items], ['a', []])
      assert.equal(b.items.length, 1)
      for (const known of [rev, a.rev])
        assert.equal((await at.put('a', lesson('z'), known)).status, 409)
      assert.equal(at.read('a.json'), text)
      assert.deepEqual(await at.earlier('a'), [['page', 'x']])
    }
    // Some editors put a mark before the text.
    at.write('a.json', '\ufeff' + JSON.stringify(lesson('é\ud83c')))
    const [a] = await at.list()
    assert.equal(a.broken, undefined)
    assert.equal(a.items[0].id, 'é\ud83c')
  },
  async 'a file with an odd name'(at) {
    at.write('My Lesson.json', lesson('x'))
    at.write('my-lesson.json', lesson('y'))
    at.write('Übung №1.json', lesson('z'))
    at.write('._a.json', 'something of a Mac')
    await at.run()
    const [first, second, third] = await at.list()
    assert.deepEqual(
      [first, second, third].map((l) => [l.id, l.items[0].id]),
      [
        ['my-lesson', 'y'],
        ['my-lesson-2', 'x'],
        ['ubung-no1', 'z'],
      ],
    )
    const put = await at.put('my-lesson-2', lesson('x', 'w'), second.rev)
    assert.equal(put.json.file, join(at.lessons, 'my-lesson-2.json'))
    assert.ok(!at.has('My Lesson.json'))
    assert.deepEqual(at.files('deleted'), ['My Lesson.json'])
    assert.equal(JSON.parse(at.read('my-lesson.json')).items[0].id, 'y')
    assert.deepEqual(await at.earlier('my-lesson-2'), [
      ['other', 'x'],
      ['page', 'xw'],
    ])
    // On a Mac these two are one file.
    at.write('Blues.json', lesson('b'))
    const blues = (await at.list()).find((l) => l.id === 'blues')
    await at.put('blues', lesson('b', 'c'), blues.rev)
    assert.equal(JSON.parse(at.read('blues.json')).items.length, 2)
    assert.equal((await at.list()).filter((l) => /blues/.test(l.id)).length, 1)
    assert.ok(at.files().includes('blues.json'))
  },
  async 'started again, and where something else is running'(at) {
    await at.run()
    const again = () => run(python, [join(at.home, 'start.py')])
    assert.ok((await again()).stdout.includes(at.url))
    // Another folder has a server of its own, on the next port that is free.
    const other = await folder('another folder').run('--port', at.port)
    assert.ok(other.port > at.port)
    assert.equal(
      (await other.ask('GET', '/space.json')).json.folder,
      other.lessons,
    )
    // One that has stopped is not running.
    at.process.kill()
    await once(at.process, 'exit')
    await at.run()
    assert.deepEqual(await at.list(), [])
  },
  async 'the file to double-click'(at) {
    const opened = join(at.home, 'opened')
    const name = windows ? 'Open Fretroom.bat' : 'Open Fretroom.command'
    await at.run()
    const text = fs.readFileSync(join(at.home, name), 'utf8')
    assert.ok(at.said.includes(name.split('.')[0]))
    if (windows) {
      assert.match(text, /cd \/d "%~dp0" && py start\.py --open/)
      return
    }
    assert.equal(fs.statSync(join(at.home, name)).mode & 0o777, 0o755)
    // It shows the page that is running already, or starts it.
    const browser = join(at.home, 'browser.sh')
    fs.writeFileSync(browser, `#!/bin/sh\necho "$1" >> "${opened}"\n`)
    fs.chmodSync(browser, 0o755)
    const env = { ...process.env, BROWSER: browser }
    await run(join(at.home, name), { env, cwd: '/' })
    assert.equal(fs.readFileSync(opened, 'utf8').trim(), at.url)
    // Somebody may have changed it.
    fs.writeFileSync(join(at.home, name), '#!/bin/sh\ntrue\n')
    at.process.kill()
    await once(at.process, 'exit')
    await at.run()
    assert.match(fs.readFileSync(join(at.home, name), 'utf8'), /true/)
  },
  async 'what is wrong with a lesson'(at) {
    const cases = JSON.parse(fs.readFileSync('tools/lesson-cases.json', 'utf8'))
    const expected = []
    for (const [i, { name, piece, lesson, text, file, says }] of [
      ...cases.entries(),
    ]) {
      const own = file ?? `case-${String(i).padStart(3, '0')}.json`
      at.write(own, text ?? lesson ?? { name, items: [piece] })
      expected.push(
        ...says.map((line) =>
          piece
            ? `${own}, piece 1: ${line}`
            : line.replace(/^g-to-c\.json/, own),
        ),
      )
    }
    const [code, said] = await check(at)
    assert.deepEqual(said.sort(), expected.sort())
    assert.equal(code, 1)
  },
  async 'one lesson, or all of them'(at) {
    const fine = { play: 'scale', root: 'A', type: 'minor' }
    assert.deepEqual(await check(at), [
      1,
      ['There is no lesson yet in ' + at.lessons],
    ])
    at.write('blues.json', { name: 'Blues', items: [fine] })
    assert.deepEqual(await check(at), [0, ['1 lesson, 1 piece. All fine.']])
    at.write('g-to-c.json', { name: 'G to C', items: [fine, fine, fine, fine] })
    assert.deepEqual(await check(at), [0, ['2 lessons, 5 pieces. All fine.']])
    at.write('g-to-c.json', { name: 'G to C', items: [{ play: 'tab' }] })
    const fault = 'g-to-c.json, piece 1: “tab” is missing.'
    assert.deepEqual(await check(at), [1, [fault]])
    for (const name of ['g-to-c', 'g-to-c.json', 'lessons/g-to-c.json'])
      assert.deepEqual(await check(at, name), [1, [fault]])
    assert.deepEqual(await check(at, 'blues'), [
      0,
      ['1 lesson, 1 piece. All fine.'],
    ])
    assert.deepEqual(await check(at, 'jazz'), [
      1,
      ['There is no lesson called “jazz”. There are: blues, g-to-c.'],
    ])
    // It only looks.
    assert.deepEqual(at.files(), ['README.md', 'blues.json', 'g-to-c.json'])
  },
  async 'the page as it is built, for work on it'(at) {
    const page = join(at.home, 'dist')
    const lessons = join(at.home, 'elsewhere')
    fs.mkdirSync(join(page, 'sdk'), { recursive: true })
    fs.writeFileSync(join(page, 'index.html'), 'Home')
    fs.writeFileSync(join(page, 'playground.html'), 'Playground')
    fs.writeFileSync(join(page, 'space.json'), '{"files":false}')
    fs.writeFileSync(join(page, 'sdk/package.json'), '{"version":"1.0.0"}')
    await at.run('--page', page, '--lessons', lessons)
    assert.match(at.url, /\/playground\.html$/)
    const place = (await at.ask('GET', '/space.json')).json
    assert.deepEqual(place, {
      ...{ files: true, version: '1.0.0', folder: lessons },
    })
    assert.equal((await at.put('a', lesson('x'))).status, 200)
    assert.ok(fs.existsSync(join(lessons, 'a.json')))
    assert.ok(!fs.readdirSync(at.home).some((x) => x.startsWith('Open')))
  },
}

const faults = []
try {
  await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      try {
        await check(folder(name))
      } catch (e) {
        faults.push(`${name}: ${e.stack}`)
      }
    }),
  )
  if (faults.length) throw Error(faults.join('\n\n'))
  console.log(`PASS ${Object.keys(checks).length} checks of the local server`)
} finally {
  for (const process of running) process.kill()
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
}
