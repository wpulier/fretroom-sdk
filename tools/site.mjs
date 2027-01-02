import {
  cpSync,
  chmodSync,
  readdirSync,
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
import { starterFile } from '../site/handoff.js'
import { build } from 'vite'
const manifest = JSON.parse(readFileSync('sdk-manifest.json', 'utf8'))
const bundle = 'fretroom-guitar-' + manifest.version + '.tgz'
const temp = mkdtempSync('.build-')
try {
  writeFileSync(temp + '/SKILL.md', starterFile())
  for (const name of [
    'index.html',
    'icons/claude.svg',
    'icons/codex.svg',
    'icons/cursor.svg',
    'icons/github.svg',
    'icons/LICENSE.txt',
    'playground.html',
    'control.js',
    'playground.js',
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
    'import-music.js',
    'import-worker.js',
    'import-source.js',
    'startup.js', 'handoff.js', 'library.js', 'practice-state.js', 'guide-layout.js',
    'practice-guide.js', 'guide-analysis.js', 'guide-board.js', 'guide-shapes.js', 'practice-guide.css', 'explore.js', 'studio.css', 'cloud.js',
    'demos.js',
    'overview.js',
    'overview.css',
    'home-preview.jpg',
    'example.js',
    'guide-page.js',
    'camera.js',
    'fingering.js',
    'fingering-worker.js',
  ]) {
    // A script with a slip in it would leave the page empty.
    if (name.endsWith('.js'))
      execFileSync(process.execPath, ['--check', 'site/' + name])
    cpSync('site/' + name, temp + '/' + name)
  }
  // The Playground plays the same songs that the motion tests watch.
  for (const [from, to] of [
    ['songs/songs.js', 'songs.js'],
    ['songs/practice.js', 'practice.js'],
    ['performance-lab/scores.js', 'scores.js'],
  ])
    writeFileSync(
      temp + '/' + to,
      readFileSync('examples/' + from, 'utf8')
        .replace('../../site/camera.js', './camera.js')
        .replace('../../site/harmony.js', './harmony.js')
        .replace('../performance-lab/scores.js', './scores.js'),
    )
  // Reader code is isolated from the player. Leave the MPL module intact and
  // only load it for Guitar Pro. Its fonts, synth assets and UI are not used.
  await build({
    configFile: false,
    publicDir: false,
    build: {
      outDir: temp,
      emptyOutDir: false,
      target: 'es2022',
      lib: {
        entry: 'site/readers/index.js',
        formats: ['es'],
        fileName: () => 'score-reader.js',
      },
    },
  })
  const alpha = 'node_modules/@coderline/alphatab/'
  cpSync(alpha + 'dist/alphaTab.core.min.mjs', temp + '/gp-reader.js')
  const notices = [
    'Guitar Pro reader · alphaTab 1.10.0 · Unmodified source available at https://github.com/CoderLine/alphaTab/tree/v1.10.0',
    readFileSync(alpha + 'LICENSE', 'utf8'),
    'saxes 6.0.0',
    readFileSync('site/readers/saxes-license.txt', 'utf8'),
    ...['xmlchars', 'fflate'].flatMap((name) => [
      name,
      readFileSync('node_modules/' + name + '/LICENSE', 'utf8'),
    ]),
  ]
  writeFileSync(temp + '/reader-licenses.txt', notices.join('\n\n'))
  // Pages that are part of the Playground now. Links to them still arrive there.
  const moved = readFileSync('site/moved.html', 'utf8')
  for (const page of ['songs', 'editor', 'examples', 'motion'])
    writeFileSync(temp + '/' + page + '.html', moved)
  // GitHub Pages can serve new HTML alongside older cached styles and scripts.
  // Version the shared module graph as one unit. All paths to a module
  // must resolve to the same URL, including direct HTML script tags.
  const top = readdirSync(temp).sort()
  const hash = createHash('sha256').update(readFileSync('sdk/guitar.js'))
  for (const name of top.filter((n) => n.endsWith('.js')))
    hash.update(readFileSync(temp + '/' + name))
  const revision = hash.digest('hex').slice(0, 12)
  for (const name of top.filter((n) => n.endsWith('.js'))) {
    if (name === 'gp-reader.js') continue
    const file = temp + '/' + name
    const code = readFileSync(file, 'utf8')
    writeFileSync(
      file,
      code
        .replace(
          /'(\.\/(?:import-worker|score-reader|gp-reader)\.js)'/g,
          "'$1?v=" + revision + "'",
        )
        .replace(
          /^((?:(?:(?:import|export) [^\n]*|\}) from | *import\()'\.\/[\w./-]+\.js)'/gm,
          '$1?v=' + revision + "'",
        ),
    )
  }
  for (const name of top.filter((n) => n.endsWith('.html'))) {
    const file = temp + '/' + name
    const html = readFileSync(file, 'utf8')
    const versioned = html.replace(
      /(href|src)="((?:\.\/)?(?:[\w-]+\.(?:css|js|jpg)|sdk\/guitar\.js|icons\/[\w-]+\.svg))"/g,
      (_, attribute, path) => {
        const id = path.endsWith('.js')
          ? revision
          : createHash('sha256')
              .update(readFileSync(temp + '/' + path))
              .digest('hex')
              .slice(0, 12)
        return attribute + '="' + path + '?v=' + id + '"'
      },
    )
    writeFileSync(file, versioned)
  }
  // The original motion preview lived in a folder of its own.
  mkdirSync(temp + '/playing')
  const preview = readFileSync(temp + '/motion.html', 'utf8')
    .replace('href="base.css', 'href="../base.css')
    .replace('src="./moved.js', 'src="../moved.js')
    .replace('href="playground.html"', 'href="../playground.html"')
  for (const page of ['index', 'editor'])
    writeFileSync(temp + '/playing/' + page + '.html', preview)
  cpSync('sdk', temp + '/sdk', { recursive: true })
  mkdirSync(temp + '/downloads')
  // Normalize only the staging copy, inside the owner-only build
  // directory. The caller's umask and working files stay untouched.
  for (const entry of readdirSync(temp + '/sdk', {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() && !entry.isDirectory())
      throw Error('Unexpected SDK link')
    chmodSync(
      entry.parentPath + '/' + entry.name,
      entry.isDirectory() ? 0o755 : 0o644,
    )
  }
  execFileSync('npm', [
    'pack',
    '--ignore-scripts',
    '--offline',
    '--silent',
    '--pack-destination',
    temp + '/downloads',
    './' + temp + '/sdk',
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
