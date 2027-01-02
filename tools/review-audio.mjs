// Private local bench. The render process never receives reference audio.
import { parseArgs } from 'node:util'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { studio, trials, hash } from './audio-render.mjs'

const { values: v } = parseArgs({
  options: Object.fromEntries([
    ...[
      'score',
      'out',
      'reference',
      'windows',
      'offset-ms',
      'original',
      'current',
      'best',
      'commercial',
      'programmed',
      'instrument',
    ].map((k) => [k, { type: 'string' }]),
    ...['mixed', 'stems', 'live'].map((k) => [k, { type: 'boolean' }]),
  ]),
})
process.umask(0o077)
const repo = realpathSync(fileURLToPath(new URL('..', import.meta.url)))
if (!v.out || existsSync(v.out))
  throw Error('Choose a new --out folder outside this repository')
const out = resolve(
  realpathSync(dirname(resolve(v.out))),
  resolve(v.out).split(sep).at(-1),
)
if (out === repo || out.startsWith(repo + sep))
  throw Error('Keep private audio outside the repository')
mkdirSync(out, { mode: 0o700 })
// Short finger independence drill. No performer or recording required.
const drill = {
  kind: 'tab',
  style: 'fingerstyle',
  instrument: v.instrument ?? 'acoustic',
  bpm: 88,
  events: Array.from({ length: 4 }, (_, i) => [
    { duration: 0.5, notes: [{ string: i % 2 ? 5 : 6, fret: 0 }] },
    {
      duration: 0.5,
      notes: [
        { string: 3, fret: 0 },
        { string: 2, fret: i === 1 ? 1 : 0 },
      ],
    },
    { duration: 0.5, notes: [{ string: 1, fret: [0, 2, 3, 0][i] }] },
    { duration: 0.5, notes: [{ string: 2, fret: i === 2 ? 3 : 0 }] },
  ]).flat(),
}
const text = v.score ? readFileSync(v.score, 'utf8') : JSON.stringify(drill)
const score = /^\s*[\[{]/.test(text) ? JSON.parse(text) : text
const manifest = {
  score: hash(text),
  renders: {},
  sources: {},
  mixed: !!v.mixed,
}
if (v['offset-ms'] !== undefined) {
  manifest.offsetMs = Number(v['offset-ms'])
  if (!Number.isFinite(manifest.offsetMs)) throw Error('Invalid offset')
}
const save = () =>
  writeFileSync(out + '/manifest.json', JSON.stringify(manifest, null, 2))
function wav(key, source, data) {
  execFileSync(
    'ffmpeg',
    [
      '-nostdin',
      '-loglevel',
      'error',
      ...source,
      '-vn',
      '-ac',
      '2',
      '-ar',
      '48000',
      '-c:a',
      'pcm_f32le',
      out + '/' + key + '.wav',
    ],
    { input: data },
  )
}
async function take(engine, key, trial, options) {
  const { report, data } = await engine.render(score, trial, options)
  wav(key, ['-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0'], data)
  manifest.renders[key] = report
  console.log(
    key,
    report.voices.length,
    Math.round(report.durationMs) + ' ms',
    report.pcm.slice(0, 12),
  )
  save()
}
const s = await studio(repo)
try {
  for (const trial of Object.keys(trials)) await take(s, trial, trial)
  if (v.stems)
    for (let string = 1; string <= 6; string++)
      await take(s, 'String' + string, 'D', { string })
  if (v.live) await take(s, 'Live', 'D', { live: true })
} finally {
  await s.close()
}
for (const key of ['Original', 'Current', 'Best']) {
  const root = v[key.toLowerCase()]
  if (!root) continue
  const frozen = await studio(root)
  try {
    await take(frozen, key, 'Frozen')
  } finally {
    await frozen.close()
  }
}
for (const key of ['Reference', 'Commercial', 'Programmed']) {
  const file = v[key.toLowerCase()]
  if (!file) continue
  manifest.sources[key] = hash(readFileSync(file))
  wav(key, ['-i', resolve(file)])
}
if (v.windows) manifest.windows = JSON.parse(readFileSync(v.windows, 'utf8'))
save()
execFileSync('python3', [repo + '/tools/audio-analysis.py', out], {
  stdio: 'inherit',
})
