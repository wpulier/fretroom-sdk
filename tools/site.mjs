import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  renameSync,
  existsSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const manifest = JSON.parse(readFileSync('sdk-manifest.json', 'utf8'))
const bundle = 'fretroom-guitar-' + manifest.version + '.tgz'
const temp = mkdtempSync('.build-')
try {
  for (const name of [
    'index.html',
    'icons/claude.svg',
    'icons/codex.svg',
    'icons/cursor.svg',
    'icons/github.svg',
    'icons/LICENSE.txt',
    'editor.html',
    'motion.html',
    'guide.html',
    'workspace.js',
    'base.css',
    'agent.js',
    'overview.js',
    'overview.css',
    'lab.js',
    'lab.css',
    'motion.js',
    'examples.html',
    'examples.js',
    'example.js',
    'index-page.js',
    'guide-page.js',
  ]) {
    cpSync('site/' + name, temp + '/' + name)
  }
  // GitHub Pages can serve new HTML alongside older cached styles and scripts.
  const home = temp + '/index.html'
  const html = readFileSync(home, 'utf8')
  const versioned = html.replace(
    /(href|src)="((?:\.\/)?(?:[\w-]+\.(?:css|js)|icons\/[\w-]+\.svg))"/g,
    (_, attribute, path) => {
      const hash = createHash('sha256')
        .update(readFileSync(temp + '/' + path))
        .digest('hex')
      return `${attribute}="${path}?v=${hash.slice(0, 12)}"`
    },
  )
  writeFileSync(home, versioned)
  cpSync('sdk', temp + '/sdk', { recursive: true })
  mkdirSync(temp + '/downloads')
  execFileSync('npm', [
    'pack',
    '--ignore-scripts',
    '--offline',
    '--silent',
    '--pack-destination',
    temp + '/downloads',
    './sdk',
  ])
  if (!existsSync(temp + '/downloads/' + bundle))
    throw Error('SDK archive missing')
  writeFileSync(temp + '/.nojekyll', '')
  execFileSync('python3', ['tools/release.py', temp, '--build'], {
    stdio: 'inherit',
  })
  execFileSync(process.execPath, ['tools/check.mjs', temp], {
    stdio: 'inherit',
  })
  if (existsSync('dist')) rmSync('dist', { recursive: true })
  renameSync(temp, 'dist')
} finally {
  if (existsSync(temp)) rmSync(temp, { recursive: true })
}
