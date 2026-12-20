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
const manifest = JSON.parse(readFileSync('sdk-manifest.json', 'utf8'))
const bundle = 'fretroom-guitar-' + manifest.version + '.tgz'
const temp = mkdtempSync('.build-')
try {
  for (const name of [
    'index.html',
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
    'motion.css',
    'example.js',
  ]) {
    cpSync('site/' + name, temp + '/' + name)
  }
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
  if (existsSync('dist')) rmSync('dist', { recursive: true })
  renameSync(temp, 'dist')
} finally {
  if (existsSync(temp)) rmSync(temp, { recursive: true })
}
