// Install the packed SDK the way a new app does, and use it. Give the folder of
// an app that already depends on the SDK to upgrade a copy of it, build that and
// run its own tests. The original folder is only read.
//
//   npm run test:install
//   npm run test:install -- ../my-app
//
// Works without a network. An app may need packages that this machine has never
// downloaded. DOWNLOAD=1 lets npm fetch those.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { build, preview } from 'vite'
import { chromium } from 'playwright'

const { name, version } = JSON.parse(readFileSync('sdk-manifest.json', 'utf8'))
const file = 'fretroom-guitar-' + version + '.tgz'
const archive = resolve('dist/downloads', file)
assert.ok(existsSync(archive), 'Run npm run build first')
execFileSync('python3', ['tools/release.py', 'dist'])

const root = mkdtempSync(join(tmpdir(), 'fretroom-install-'))
// An app gets a shell of its own. Vite switches this process to production, where
// npm leaves out build tools, and npm puts this checkout's tools on the path.
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k]) => !/^(npm_|NODE_ENV$|INIT_CWD$)/.test(k),
  ),
)
env.PATH = env.PATH.split(delimiter)
  .filter((p) => !p.includes('node_modules'))
  .join(delimiter)
const run = (cwd, command, ...args) =>
  execFileSync(command, args, {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 1e8,
  })
const install = (cwd, archive) => {
  const network = process.env.DOWNLOAD ? '--prefer-offline' : '--offline'
  try {
    run(
      cwd,
      'npm',
      'install',
      network,
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      archive,
    )
  } catch (error) {
    const missing = error.stderr?.match(
      /request to (\S+) failed: cache mode/,
    )?.[1]
    if (missing)
      throw Error(
        'Not on this machine: ' + missing + '. DOWNLOAD=1 fetches it.',
      )
    throw Error(error.stderr || error.message)
  }
}

async function freshApp() {
  const app = join(root, 'app')
  mkdirSync(app)
  writeFileSync(
    app + '/package.json',
    '{ "name": "first-app", "type": "module", "private": true }',
  )
  install(app, archive)
  const installed = app + '/node_modules/' + name
  assert.equal(
    JSON.parse(readFileSync(installed + '/package.json', 'utf8')).version,
    version,
  )
  // The app brings its own Three.js. Use the copy this checkout is pinned to.
  for (const p of [
    'three',
    '@types',
    'fflate',
    'meshoptimizer',
    '@tweenjs',
    '@dimforge',
  ])
    if (existsSync('node_modules/' + p))
      cpSync('node_modules/' + p, app + '/node_modules/' + p, {
        recursive: true,
      })
  writeFileSync(
    app + '/types.ts',
    `import { createGuitar, planFingerings, planPicking, type Cue, type Guitar } from '${name}'
import { createInstrument, softShadow, type Instrument } from '${name}/three'
import { DirectionalLight } from 'three/webgpu'
export async function open(host: HTMLElement): Promise<[Guitar, Instrument]> {
  const light = new DirectionalLight()
  Object.assign(light.shadow, { filterNode: softShadow })
  const cues: Cue[] = [{ at: 0, set: { hands: 'both', fingers: planFingerings([{ frets: [null, 3, 2, 0, 1, 0] }])[0] } }]
  const guitar = await createGuitar(host, { assets: '/sdk/', initial: { instrument: 'acoustic' } })
  const instrument = await createInstrument({ model: 'electric', assets: '/sdk/', initial: { hands: 'both' } })
  guitar.program(cues)
  instrument.program([{ at: 0, actions: planPicking([[6, 1]], 'hybrid')[0] }, { at: 900 }])
  const tip: readonly number[] | undefined = guitar.performance()?.fret?.fingers.index[3]
  if (tip?.length !== 3) throw Error('No fretting hand')
  return [guitar, instrument]
}
`,
  )
  run(
    app,
    resolve('node_modules/.bin/tsc'),
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    'false',
    '--module',
    'esnext',
    '--moduleResolution',
    'bundler',
    '--target',
    'es2023',
    '--lib',
    'es2023,dom,dom.iterable',
    'types.ts',
  )
  // Node can plan without a browser.
  const planned = run(
    app,
    'node',
    '--input-type=module',
    '-e',
    `import { planFingerings } from '${name}'; console.log(JSON.stringify(planFingerings([{ frets: [null, 3, 2, 0, 1, 0] }])[0]))`,
  )
  assert.deepEqual(JSON.parse(planned), { 2: 1, 4: 2, 5: 3 })

  cpSync(installed, app + '/public/sdk', { recursive: true })
  writeFileSync(
    app + '/index.html',
    '<!doctype html><link rel="icon" href="data:,"><title>First app</title><div id="neck" style="height:500px"></div><button id="play">Play</button><script type="module" src="./main.js"></script>',
  )
  writeFileSync(
    app + '/main.js',
    `import { createGuitar, planPicking } from '${name}'
const guitar = await createGuitar(document.querySelector('#neck'), {
  assets: '/sdk/', audio: true, loading: 'auto', initial: { instrument: 'acoustic', hands: 'both' },
})
const strokes = planPicking([[5, 3], [2], [1], [2]], 'fingerstyle')
const player = guitar.program([
  { at: 0, set: { frets: [null, 3, 2, 0, 1, 0], fingers: { 5: 3, 4: 2, 2: 1 } } },
  ...strokes.map((actions, i) => ({ at: 400 + i * 250, actions })),
  { at: 1800 },
])
const heard = []
guitar.subscribe((e) => heard.push(e.type))
document.querySelector('#play').onclick = () => player.play(0)
window.app = { guitar, player, heard }
`,
  )
  await build({
    root: app,
    configFile: false,
    logLevel: 'error',
    build: { chunkSizeWarningLimit: 9999 },
  })
  const server = await preview({
    root: app,
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
  })
  const browser = await chromium.launch({
    channel: process.env.CHROME ? undefined : 'chrome', executablePath: process.env.CHROME,
    args: process.env.SOFTWARE_GL ? ['--mute-audio','--enable-unsafe-swiftshader','--disable-features=WebGPU'] : ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 640 },
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on(
      'console',
      (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)),
    )
    page.on('response', (r) => r.status() >= 400 && errors.push(r.url()))
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port
    await page.goto(origin)
    await page.waitForFunction(() => window.app, null, { timeout: 60000 })
    await page.click('#play')
    await page.waitForFunction(() => app.player.snapshot().time > 1100, null, {
      timeout: 30000,
    })
    const { backend, fingers } = await page.evaluate(() => ({
      backend: app.guitar.backend,
      fingers: Object.keys(app.guitar.performance().fret.fingers),
    }))
    assert.deepEqual(errors, [])
    assert.equal(fingers.length, 5)
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
    console.log(
      'PASS a new app installs, type-checks, builds and plays',
      version,
      'on',
      backend,
    )
  } finally {
    await browser.close()
    await server.close()
  }
}

function existingApp(from) {
  const app = join(root, 'existing')
  mkdirSync(app)
  // Only committed files, so nothing private or half-finished comes along.
  execFileSync('tar', ['-x', '-C', app], {
    input: execFileSync('git', ['archive', 'HEAD'], {
      cwd: from,
      maxBuffer: 1e9,
    }),
  })
  const read = () => JSON.parse(readFileSync(app + '/package.json', 'utf8'))
  const old = read().dependencies?.[name]
  assert.ok(
    old?.startsWith('file:'),
    from + ' does not use a local ' + name + ' archive',
  )
  const vendor = old.slice(5).replace(/[^/]*$/, '')
  rmSync(join(app, old.slice(5)))
  cpSync(archive, join(app, vendor, file))
  install(app, './' + vendor + file)
  assert.equal(read().dependencies[name], 'file:' + vendor + file)
  for (const script of ['build', 'test']) {
    run(app, 'npm', 'run', script)
    console.log(
      'PASS',
      script,
      'of the existing app on',
      version,
      '(was ' + old.match(/\d+\.\d+\.\d+/)?.[0] + ')',
    )
  }
}

try {
  await freshApp()
  if (process.argv[2]) existingApp(resolve(process.argv[2]))
} finally {
  rmSync(root, { recursive: true, force: true })
}
