import { strict as assert } from 'node:assert'
import {
  readFileSync,
  readdirSync,
  statSync,
  lstatSync,
  existsSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname, normalize } from 'node:path'
import { compileSheet } from '../sdk/guitar.js'
import { starterFile } from '../site/handoff.js'
const out = process.argv[2] || 'dist'
const read = (path) => readFileSync(path, 'utf8')
const manifest = JSON.parse(read('sdk-manifest.json'))
const bundle = 'fretroom-guitar-' + manifest.version + '.tgz'
const files = (dir) =>
  readdirSync(dir, { recursive: true })
    .map((p) => p.replaceAll('\\', '/'))
    .filter((f) => {
      const path = join(dir, f)
      assert.ok(!lstatSync(path).isSymbolicLink(), f)
      return statSync(path).isFile()
    })
    .sort()
const expected = [
  'LICENSE',
  'README.md',
  'ASSETS.md',
  'guitar.js',
  'planner.js',
  'instrument.js',
  'instrument.d.ts',
  'package.json',
  'mark.svg',
  'studio.hdr',
  'chords.json',
  'lessons/phrase.json',
  'lessons/movement.json',
  ...[
    'session', 'authoring', 'timeline', 'beat-map',
    'live',
    'board-types',
    'boards',
    'chart',
    'guitar',
    'lesson',
    'midi',
    'music',
    'performance',
    'program',
    'score',
    'sound',
    'touch',
    'fingering',
    'soft-shadow',
  ].map((n) => n + '.d.ts'),
  ...['dm-sans', 'fraunces'].map((n) => n + '.woff2'),
  ...[
    'dm-sans.txt',
    'fraunces.txt',
    'hand-cc0.txt',
    'index.html',
    'lucide.txt',
    'steel-cc0.txt',
    'three.txt',
    'three-mesh-bvh.txt',
  ].map((n) => 'credits/' + n),
  ...['acoustic', 'electric'].flatMap((kind) =>
    ['.glb', '.json', '-contact.png', '-studio.glb', '-studio.json'].map(
      (ext) => 'models/' + kind + ext,
    ),
  ),
  'audio/index.json',
  ...new Set(
    Object.values(JSON.parse(read('public/audio/index.json')))
      .flatMap((entry) => [entry, ...Object.values(entry.layers ?? {})])
      .map((entry) => {
        assert.match(
          entry.file,
          /^(acoustic|electric)-[1-6]-\d+(-(pickup|middle|bridge|soft|medium|hard))?\.mp3$/,
        )
        return 'audio/' + entry.file
      }),
  ),
].sort()
assert.deepEqual(files('sdk'), expected)
// A type file that names another one is no use without it.
for (const file of expected.filter((n) => n.endsWith('.d.ts')))
  for (const [, name] of read('sdk/' + file).matchAll(
    /['"]\.\/([\w-]+)\.js['"]/g,
  ))
    assert.ok(
      expected.includes(name + '.d.ts'),
      file + ' needs ' + name + '.d.ts',
    )
assert.deepEqual(
  files('public'),
  expected.filter(
    (n) =>
      /^(audio|lessons|credits|models)\//.test(n) ||
      ['studio.hdr', 'mark.svg'].includes(n),
  ),
)
for (const file of files(out).filter((n) => n.endsWith('.html'))) {
  const html = read(join(out, file))
  assert.ok(html.includes('http-equiv="Content-Security-Policy"'), file)
  assert.ok(html.includes("script-src 'self'"), file)
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, file)
}
if (!process.argv[2])
  execFileSync('python3', ['tools/release.py', out], { stdio: 'inherit' })
const packaged = execFileSync('tar', ['-tzf', out + '/downloads/' + bundle], {
  encoding: 'utf8',
})
  .trim()
  .split('\n')
  .map((path) => path.replace(/^package\//, ''))
  .sort()
assert.deepEqual(packaged, expected)
assert.equal(read(join(out, 'SKILL.md')), starterFile())
const pages = [
  'SKILL.md',
  'playing/index.html',
  'playing/editor.html',
  'index.html',
  'icons/claude.svg',
  'icons/codex.svg',
  'icons/cursor.svg',
  'icons/github.svg',
  'icons/LICENSE.txt',
  'editor.html',
  'motion.html',
  'playground.html',
  'control.js', 'playground.js',
  'playground.css',
  'pieces.js',
  'tab.js',
  'harmony.js',
  'panes.js',
  'paper.js',
  'space.js',
  'keep.js',
  'rhythm.js',
  'grid.js',
  'writer.js',
  'lesson-file.js',
  'format.json',
  'space.json',
  'links.js',
  'demos-list.js',
  'editor.js',
  'turning.js',
  'layers.js',
  'moved.js',
  'guide.html',
  'workspace.js',
  'base.css',
  'agent.js',
  'ask.js',
    'import-music.js', 'import-worker.js', 'import-source.js',
    'gp-reader.js', 'score-reader.js', 'reader-licenses.txt',
    'startup.js', 'handoff.js', 'library.js', 'practice-state.js', 'guide-layout.js',
    'practice-guide.js', 'guide-analysis.js', 'guide-board.js', 'guide-shapes.js', 'practice-guide.css', 'explore.js', 'studio.css', 'cloud.js',
  'demos.js',
  'overview.js',
  'overview.css',
  'home-preview.jpg',
  'examples.html',
  'example.js',
  'guide-page.js',
  'songs.html',
  'camera.js',
  'fingering.js',
  'fingering-worker.js',
  'songs.js',
  'practice.js',
  'scores.js',
]
assert.deepEqual(
  files(out),
  [
    ...pages,
    '.nojekyll',
    'downloads/' + bundle,
    'downloads/fretroom-lessons-' + manifest.version + '.zip',
    'downloads/SHA256SUMS',
    ...expected.map((f) => 'sdk/' + f),
  ].sort(),
)
for (const file of files(out).filter((f) => f.endsWith('.html'))) {
  for (const [, link] of read(out + '/' + file).matchAll(
    /(?:href|src)="([^"]+)"/g,
  )) {
    if (
      link === 'data:,' ||
      link.startsWith('https://') ||
      link.startsWith('#')
    )
      continue
    assert.ok(!link.startsWith('/'), link)
    const resolved = normalize(join(out, dirname(file), link.split(/[?#]/)[0]))
    assert.ok(
      resolved.startsWith(out + '/') && existsSync(resolved),
      file + ' -> ' + link,
    )
  }
}
if (!process.argv[2])
  assert.equal(
    read(out + '/downloads/SHA256SUMS'),
    read('SHA256SUMS'),
    'Published digests differ from the build',
  )
const chart = compileSheet(JSON.parse(read('sdk/chords.json')))
for (const root of [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'F#',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
]) {
  const cells = chart.cells({ root })
  assert.equal(cells.length, 15)
  for (const cell of cells) assert.equal(cell.notes.length, 4)
}
// A build must not tell where on somebody's machine it was made.
for (const file of files(out))
  if (/\.(js|css|html|json|md|ts|txt)$/.test(file))
    assert.ok(
      !/\/(Users|home)\/\w/.test(read(join(out, file))),
      'Local path in ' + file,
    )
const home = read(out + '/index.html')
assert.ok(home.includes('downloads/' + bundle))
// The confirmation is transient. An older cached stylesheet must never expose it.
assert.ok(!home.includes('Copied ✓'))
for (const file of [
  'overview.css',
  'home-preview.jpg',
  './agent.js',
  './workspace.js',
  'icons/github.svg',
]) {
  assert.ok(
    home.includes('"' + file + '?v='),
    'Unversioned homepage asset: ' + file,
  )
}
console.log(
  'Verified',
  expected.length,
  'packaged files, all deployed paths and 180 chord shapes.',
)
