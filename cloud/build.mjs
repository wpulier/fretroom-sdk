import { build } from 'vite'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { starterFile } from '../site/handoff.js'

const {
  SUPABASE_URL: url,
  SUPABASE_PUBLISHABLE_KEY: key,
  STUDIO_ORIGIN: origin,
  GOOGLE_SIGN_IN: google,
} = process.env
if (
  !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) ||
  !/^sb_publishable_[\w-]+$/.test(key) ||
  !origin ||
  new URL(origin).origin !== origin ||
  !origin.startsWith('https://') ||
  new URL(origin).hostname.endsWith('.github.io')
)
  throw Error(
    'Use a dedicated HTTPS origin and publishable Supabase credentials.',
  )
// Keep the shipped offline archive and the public build completely independent.
cpSync('../dist', './web', { recursive: true })
writeFileSync('web/SKILL.md', starterFile(origin + '/playground.html'))
await build({
  configFile: false,
  build: {
    outDir: 'web',
    emptyOutDir: false,
    lib: {
      entry: 'client.js',
      formats: ['es'],
      fileName: () => 'account.js',
    },
  },
})
const html = readFileSync('web/playground.html', 'utf8')
writeFileSync(
  'web/playground.html',
  html.replace(
    "connect-src 'self'",
    "connect-src 'self' " + url + ' ' + url.replace('https:', 'wss:'),
  ),
)
const place = JSON.parse(readFileSync('web/space.json'))
writeFileSync(
  'web/space.json',
  JSON.stringify({
    ...place,
    cloud: { url, key, origin, google: google === 'true' },
  }),
)
writeFileSync(
  'tools.json',
  execFileSync(
    'python3',
    ['-B', '-c', 'import control,json; print(json.dumps(control.schemas()))'],
    { cwd: '../starter' },
  ),
)
