// Everything the SDK can be asked to play, on the packaged build in a browser:
// scales, chords, progressions, arpeggios, TAB, sections, whole pieces and edits
// while it plays. Reports how fast each was ready and how evenly it was drawn.
//   node tools/scenarios.mjs            WebGPU, desktop size
//   GL=1 PHONE=1 node tools/scenarios.mjs
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const gl = !!process.env.GL,
  phone = !!process.env.PHONE,
  only = process.env.ONLY && new RegExp(process.env.ONLY),
  root = process.argv[2] ?? 'dist'
const server = await preview({
  configFile: false,
  logLevel: 'error',
  build: { outDir: root },
  preview: { port: 0, host: '127.0.0.1' },
})
const url = 'http://127.0.0.1:' + server.httpServer.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--mute-audio',
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
  ],
})
const errors = [],
  rows = []
try {
  const page = await browser.newPage(
    phone
      ? {
          viewport: { width: 390, height: 700 },
          deviceScaleFactor: 3,
          isMobile: true,
          hasTouch: true,
        }
      : { viewport: { width: 1280, height: 800 } },
  )
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on(
    'console',
    (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)),
  )
  await page.route('**/scenarios.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0}#at{width:100vw;height:100vh}</style><div id="at"></div>',
    }),
  )
  // An older build to compare with plays the pieces of this one.
  await page.route('**/songs.js', (route) =>
    route.fulfill({
      path: 'examples/songs/songs.js',
      contentType: 'text/javascript',
    }),
  )
  await page.goto(url + '/scenarios.html')
  const result = await page.evaluate(
    async ({ gl, only }) => {
      // How long each picture took to work out, and when it came.
      const frames = [],
        ask = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (f) =>
        ask((t) => {
          const start = performance.now()
          f(t)
          // Several things ask for the same refresh of the display.
          if (frames.at(-1)?.[0] !== t) frames.push([t, 0])
          frames.at(-1)[1] += performance.now() - start
        })
      const { createGuitar } = await import('/sdk/guitar.js')
      const { songs } = await import('/songs.js')
      const guitar = await createGuitar(document.querySelector('#at'), {
        assets: '/sdk/',
        audio: true,
        loading: 'auto',
        renderer: gl ? 'webgl2' : 'auto',
        initial: { instrument: 'acoustic', hands: 'both' },
      })
      const rest = (ms) => new Promise((done) => setTimeout(done, ms))
      const middle = (list, share = 0.5) =>
        [...list].sort((a, b) => a - b)[
          Math.min(list.length - 1, Math.floor(share * list.length))
        ]
      const shown = async () => guitar.shown?.()
      let struck = 0
      guitar.subscribe(
        (e) => (e.type === 'pluck' || e.type === 'strum') && struck++,
      )
      const rows = []
      const styles = ['pick', 'hybrid', 'fingerstyle']
      const musics = [
        [
          'scale A minor pentatonic',
          (style) => ({
            kind: 'scale',
            root: 'A',
            family: 'minor pentatonic',
            position: 5,
            octaves: 2,
            direction: 'both',
            bpm: 110,
            style,
          }),
        ],
        [
          'scale C major',
          (style) => ({
            kind: 'scale',
            root: 'C',
            family: 'major',
            position: 7,
            direction: 'both',
            bpm: 130,
            style,
          }),
        ],
        ['chord G7', (style) => ({ kind: 'chord', chord: 'G7', style })],
        ['chord Bm7♭5', (style) => ({ kind: 'chord', chord: 'Bm7b5', style })],
        [
          'progression Am F C G',
          (style) => ({
            kind: 'progression',
            chords: ['Am', 'F', 'C', 'G'],
            pattern: 'alternate',
            beatsPerChord: 2,
            bpm: 120,
            style,
          }),
        ],
        [
          'progression Dm7 G7 Cmaj7 A7',
          (style) => ({
            kind: 'progression',
            chords: ['Dm7', 'G7', 'Cmaj7', 'A7'],
            beatsPerChord: 2,
            bpm: 100,
            style,
          }),
        ],
        [
          'arpeggio Am',
          (style) => ({
            kind: 'notes',
            notes: ['A2', 'E3', 'A3', 'C4', 'E4', 'C4', 'A3', 'E3'],
            bpm: 100,
            style,
          }),
        ],
        [
          'notes C4 E4 G4',
          (style) => ({ kind: 'notes', notes: ['C4', 64, 'G4'], style }),
        ],
        [
          'pasted TAB',
          (style) => ({
            kind: 'textTab',
            bpm: 80,
            subdivision: 'eighth',
            style,
            text: [
              'e|---------5--|',
              'B|---5--8-----|',
              'G|-7----------|',
              'D|------------|',
              'A|------------|',
              'E|------------|',
            ].join('\n'),
          }),
        ],
        [
          'hammer, pull, slide, bend',
          (style) => ({
            kind: 'textTab',
            bpm: 80,
            subdivision: 'eighth',
            style,
            text: [
              'e|------------------|',
              'B|-5h7p5---5/8------|',
              'G|--------------7b9-|',
              'D|------------------|',
              'A|------------------|',
              'E|------------------|',
            ].join('\n'),
          }),
        ],
        [
          'song of two sections',
          (style) => ({
            kind: 'song',
            style,
            sections: [
              {
                name: 'Verse',
                music: {
                  kind: 'progression',
                  chords: ['G', 'D', 'Em', 'C'],
                  beatsPerChord: 1,
                  bpm: 120,
                  style,
                },
                repeat: 2,
              },
              {
                name: 'Lead',
                music: {
                  kind: 'scale',
                  root: 'E',
                  family: 'blues',
                  position: 7,
                  bpm: 120,
                  style,
                },
              },
            ],
          }),
        ],
      ]
      // Plays for a while and reads the pictures drawn meanwhile.
      const watch = async (play, name, ready, length) => {
        frames.length = struck = 0
        await play()
        await rest(300)
        const from = Math.max(0, frames.length - 1)
        await rest(Math.min(3500, Math.max(600, length - 400)))
        // A refresh that nothing was drawn in takes next to no time.
        const seen = frames.slice(from).filter(([, work]) => work > 1)
        const gaps = seen.slice(1).map(([t], i) => t - seen[i][0])
        rows.push({
          name,
          ready: Math.round(ready),
          struck,
          fps: +(
            (1000 * gaps.length) /
            gaps.reduce((a, b) => a + b, 0)
          ).toFixed(1),
          work: +middle(seen.map(([, w]) => w)).toFixed(1),
          gap95: +middle(gaps, 0.95).toFixed(1),
          late: gaps.filter((g) => g > 25).length,
        })
      }
      for (const instrument of ['acoustic', 'electric']) {
        await guitar.switchInstrument(instrument)
        await shown()
        for (const [name, make] of musics)
          for (const style of styles) {
            const label = `${instrument} ${style} ${name}`
            if (only && !new RegExp(only).test(label)) continue
            const start = performance.now()
            const made = await guitar.prepare({ instrument, ...make(style) })
            if (!made.ok) {
              rows.push({
                name: label,
                failed: made.issues.map((i) => i.message).join(' '),
              })
              continue
            }
            const { player } = made
            player.show({ labels: 'interval', map: 'full', hands: 'both' })
            const end = Math.max(...player.arrangement.cues.map((c) => c.at))
            await watch(
              () => player.play(),
              label,
              performance.now() - start,
              end,
            )
            player.destroy()
          }
        // Edits while it plays.
        const label = `${instrument} edited while it plays`
        if (!only || new RegExp(only).test(label)) {
          const made = await guitar.prepare({
            kind: 'progression',
            chords: ['Am', 'F', 'C', 'G'],
            beatsPerChord: 4,
            bpm: 120,
            instrument,
          })
          const { player } = made
          await player.play()
          await rest(400)
          const start = performance.now()
          const change = await player.changeChord('Dm', { when: 'nextBeat' })
          const ready = performance.now() - start
          await watch(
            async () => {
              player.view({ labels: 'note' })
              player.speed(0.75)
            },
            label + (change.ok ? '' : ' FAILED'),
            ready,
            3000,
          )
          player.destroy()
        }
      }
      for (const song of songs) {
        const label = 'whole piece ' + song.id
        if (only && !new RegExp(only).test(label)) continue
        const start = performance.now()
        await guitar.switchInstrument(song.guitar)
        guitar.set({
          quality: 'studio',
          labels: 'none',
          hands: 'both',
          rig: { body: { visible: true, follow: 1 } },
        })
        const program = await (guitar.prepareProgram ?? guitar.program)(
          song.cues,
        )
        await shown()
        await watch(
          () => program.play(0),
          label,
          performance.now() - start,
          4000,
        )
        program.pause()
      }
      return { backend: guitar.backend, rows }
    },
    { gl, only: only?.source },
  )
  rows.push(...result.rows)
  for (const r of rows) console.log(JSON.stringify(r))
  const failed = rows.filter(
    (r) => r.failed || /FAILED/.test(r.name) || !r.struck,
  )
  const by = (key, share) => {
    const all = rows
      .map((r) => r[key])
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    return all[Math.min(all.length - 1, Math.floor(share * all.length))]
  }
  console.log(
    `${result.backend}, ${phone ? 'phone' : 'desktop'} size: ${rows.length} scenarios, ${by('fps', 0.5)} pictures a second in the middle, ${by('fps', 0)} at least, ${by('work', 0.5)} ms of work a picture, ready in ${by('ready', 0.5)} ms (95 %: ${by('ready', 0.95)})`,
  )
  assert.deepEqual(failed, [])
  assert.deepEqual(errors, [])
  console.log('PASS')
} finally {
  await browser.close()
  await server.close()
}
