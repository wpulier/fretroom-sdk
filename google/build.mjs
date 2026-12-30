import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  renameSync,
  existsSync,
  rmSync,
} from 'node:fs'
import { starterFile } from '../site/handoff.js'

export function publicSettings(config) {
  const { projectId, apiKey, appId, authDomain } = config
  if (
    !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
    projectId.startsWith('demo-') ||
    authDomain !== projectId + '.firebaseapp.com' ||
    !/^AIza[\w-]{35}$/.test(apiKey) ||
    !/^1:\d+:web:[\da-f]+$/i.test(appId)
  )
    throw Error(
      'Expected the public web configuration of a dedicated Firebase project.',
    )
  // Explicit allowlist. Never publish admin credentials, login tokens or OAuth secrets.
  return { projectId, apiKey, appId, authDomain }
}

export async function compile(config, emulator = false) {
  const settings = emulator
    ? {
        projectId: 'demo-fretroom',
        apiKey: 'test-only',
        authDomain: 'localhost',
        appId: '1:123:web:abc',
      }
    : publicSettings(config)
  const origin = emulator
    ? 'http://127.0.0.1:5198'
    : 'https://' + settings.authDomain
  const out = mkdtempSync('.build-google-')
  cpSync('../dist', out, { recursive: true })
  const read = (name) => readFileSync(out + '/' + name, 'utf8')
  const write = (name, value) => writeFileSync(out + '/' + name, value)
  const space = JSON.parse(read('space.json'))
  if (space.files || space.cloud || !space.sha256)
    throw Error('Build the public SDK first.')
  write('space.json', JSON.stringify({ ...space, cloud: { origin, settings } }))
  write('SKILL.md', starterFile(origin + '/playground.html', true))
  const html = read('playground.html')
  const endpoints = emulator
    ? 'http://127.0.0.1:8189 http://127.0.0.1:9191'
    : 'https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://apis.google.com'
  const patched = html
    .replace('<title>Practice Studio · Fretroom</title>',
      '<title>Fretroom</title>\n    <link rel="modulepreload" href="./account.js" />\n    <link rel="stylesheet" href="./welcome.css" />')
    .replace(/      <details id="localSetup" hidden>[\s\S]*?<\/details>\n/, '')
    .replace("connect-src 'self'", "connect-src 'self' " + endpoints)
    .replace(
      "script-src 'self';",
      "script-src 'self' https://apis.google.com; frame-src 'self' https://" +
        settings.authDomain +
        (emulator ? ' http://127.0.0.1:9191' : '') +
        ';',
    )
  if (!patched.includes(endpoints) || !patched.includes('frame-src'))
    throw Error('Studio security policy changed.')
  // Firebase is the app. The public SDK homepage stays on GitHub Pages
  // and is also available at /overview.html on this host.
  write('overview.html', read('index.html'))
  write('guide.html', read('guide.html').replace('./#agent', './overview.html#agent'))
  write('index.html', patched)
  write('playground.html', patched)
  for (const file of ['cloud.js', 'welcome.css', 'welcome.svg'])
    write(file, readFileSync(file, 'utf8'))
  write(
    'tools.json',
    execFileSync(
      'python3',
      ['-B', '-c', 'import control,json; print(json.dumps(control.schemas()))'],
      { cwd: '../starter' },
    ),
  )
  await build({
    configFile: false,
    publicDir: false,
    define: { __EMULATOR__: JSON.stringify(emulator) },
    build: {
      outDir: out,
      emptyOutDir: false,
      lib: {
        entry: 'account.js',
        formats: ['es'],
        fileName: () => 'account.js',
      },
    },
  })
  const dest = emulator ? '.build-test' : 'web'
  if (existsSync(dest)) rmSync(dest, { recursive: true })
  renameSync(out, dest)
  console.log('Studio built for ' + origin)
}

if (import.meta.main)
  await compile(JSON.parse(process.env.FIREBASE_WEB_CONFIG || '{}'))
