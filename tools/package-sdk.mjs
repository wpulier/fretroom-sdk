import { verifyHandAsset } from './check-hand-asset.mjs'
import { defaultChords } from './chords.mjs'
import {
  cpSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  rmSync,
  readdirSync,
} from 'node:fs'
verifyHandAsset()
// Only public declarations are shipped. The hand rig is internal.
rmSync('sdk/hands', { recursive: true, force: true })
cpSync('src/planner.js', 'sdk/planner.js')
for (const name of [
  'acoustic',
  'electric',
  'acoustic-studio',
  'electric-studio',
]) {
  for (const ext of ['json', 'glb']) {
    const asset = 'models/' + name + '.' + ext
    cpSync('public/' + asset, 'sdk/' + asset)
  }
}
for (const name of ['electric', 'acoustic'])
  cpSync(
    'public/models/' + name + '-contact.png',
    'sdk/models/' + name + '-contact.png',
  )
for (const font of ['dm-sans', 'fraunces']) {
  const loc = 'node_modules/@fontsource-variable/' + font + '/'
  cpSync(
    loc + 'files/' + font + '-latin-wght-normal.woff2',
    'sdk/' + font + '.woff2',
  )
  cpSync(loc + 'LICENSE', 'sdk/credits/' + font + '.txt')
}
cpSync('public/mark.svg', 'sdk/mark.svg')
for (const name of ['audio', 'credits', 'lessons', 'studio.hdr'])
  cpSync('public/' + name, 'sdk/' + name, { recursive: true })
cpSync('sdk-manifest.json', 'sdk/package.json')
cpSync('src/LICENSE', 'sdk/LICENSE')
cpSync('SDK.md', 'sdk/README.md')
cpSync('ASSETS.md', 'sdk/ASSETS.md')
writeFileSync(
  'sdk/chords.json',
  JSON.stringify(defaultChords(), null, 2) + '\n',
)
for (const f of readdirSync('sdk').filter((f) => f.endsWith('.d.ts'))) {
  if (
    [
      'guitar',
      'instrument',
      'boards',
      'session', 'authoring', 'timeline', 'beat-map',
      'live',
      'board-types',
      'midi',
      'program',
      'performance',
      'chart',
      'music',
      'lesson',
      'score',
      'sound',
      'touch',
      'fingering',
      'soft-shadow',
    ].includes(f.split('.')[0])
  ) {
    writeFileSync(
      'sdk/' + f,
      readFileSync('sdk/' + f, 'utf8')
        .replaceAll(".ts'", ".js'")
        .replaceAll('.ts"', '.js"'),
    )
  } else unlinkSync('sdk/' + f)
}
