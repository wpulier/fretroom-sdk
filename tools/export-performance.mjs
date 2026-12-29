// Offline export. Sample the authored clock at exact frame times, independent
// of the time it takes the GPU to draw. Only the SDK's local audio is mixed.
import { chromium } from 'playwright'
import { preview } from 'vite'
import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'

const {
  values,
  positionals: [file, out],
} = parseArgs({
  allowPositionals: true,
  options: {
    item: { type: 'string' },
    height: { type: 'string', default: '1080' },
    fps: { type: 'string', default: '30' },
    flat: { type: 'boolean' },
    seconds: { type: 'string' },
    'no-captions': { type: 'boolean' },
  },
})
const height = Number(values.height),
  width = (height * 16) / 9,
  fps = Number(values.fps)
if (
  !file ||
  !out ||
  ![360, 720, 1080, 2160].includes(height) ||
  !Number.isInteger(fps) ||
  fps < 1 ||
  fps > 60
)
  throw Error(
    'Usage: npm run export:video -- lesson.json film.mp4 [--item ID] [--height 1080|2160] [--fps 30]',
  )
if (existsSync(out)) throw Error('Choose a new output filename')
const doc = JSON.parse(readFileSync(file, 'utf8'))
const source =
  doc.items?.find(
    (x) => x.play === 'music' && (!values.item || x.id === values.item),
  ) ?? doc
if (!source.music) throw Error('Choose a music item')
const temp = mkdtempSync(join(tmpdir(), 'fretroom-render-'))
let server, browser, encoder
try {
  server = await preview({
    configFile: false,
    publicDir: false,
    preview: { host: '127.0.0.1', port: 0 },
  })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const executablePath =
    process.env.CHROME ??
    (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
  browser = await chromium.launch({
    executablePath,
    channel: executablePath ? undefined : 'chrome',
    args: ['--mute-audio', '--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
  })
  page.on('pageerror', (e) => console.error(e))
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(origin + '/')
      ? r.continue()
      : r.abort(),
  )
  await page.route(origin + '/film', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
    <style>@font-face{font-family:DM;src:url(/sdk/dm-sans.woff2)}
    body{margin:0;background:#f7f5ef;font:500 2.1vw DM,sans-serif}
    #stage{height:100vh}footer{position:absolute;bottom:4%;width:100%;text-align:center}
    span{display:inline-block;max-width:85%;color:#fff;background:#181818da;padding:.5em .9em;border-radius:.4em}
    span:empty{display:none}</style><div id="stage"></div><footer><span></span></footer>`,
    }),
  )
  await page.goto(origin + '/film')
  const duration = await page.evaluate(
    async ({ source, flat }) => {
      const sdk = await import('/sdk/guitar.js')
      const g = await sdk.createGuitar(document.querySelector('#stage'), {
        assets: '/sdk/',
        renderer: flat ? '2d' : 'auto',
        adaptive: false,
        gpuHands: false,
        loading: 'auto',
      })
      if (!flat && g.backend === '2D')
        throw Error('3D unavailable. Use --flat for a fretboard film.')
      const session = sdk.createPerformanceSession(g, {
        quality: flat ? 'study' : 'studio',
      })
      const result = await session.apply(source)
      if (!result.ok) throw Error(JSON.stringify(result.issues))
      window.film = { g, session }
      await document.fonts.load('500 28px DM')
      return session.player.duration
    },
    { source, flat: !!values.flat },
  )
  const ms = values.seconds
    ? Math.min(duration, Number(values.seconds) * 1000)
    : duration
  if (!(ms > 0)) throw Error('Invalid duration')
  const pcm = join(temp, 'stereo.pcm')
  await page.exposeFunction('samples', (s) =>
    writeFileSync(pcm, Buffer.from(s, 'base64'), { flag: 'a' }),
  )
  await page.evaluate(async (ms) => {
    const b = await window.film.session.player.renderAudio(0, ms)
    const left = b.getChannelData(0),
      right = b.getChannelData(1)
    for (let i = 0; i < b.length; i += 4096) {
      const frames = new Float32Array(Math.min(4096, b.length - i) * 2)
      for (let j = 0; j < frames.length; j += 2) {
        frames[j] = left[i + j / 2]
        frames[j + 1] = right[i + j / 2]
      }
      await window.samples(
        btoa(String.fromCharCode(...new Uint8Array(frames.buffer))),
      )
    }
  }, ms)
  const count = Math.ceil((ms * fps) / 1000)
  encoder = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-n',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-vcodec',
      'png',
      '-i',
      'pipe:0',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      pcm,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      resolve(out),
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  const done = once(encoder, 'close').catch(() => [-1])
  encoder.stdin.on('error', () => {})
  for (let i = 0; i < count; i++) {
    await page.evaluate(
      async ({ at, captions }) => {
        const { session, g } = window.film
        session.player.seek(at)
        document.querySelector('span').textContent = captions
          ? (session.track.caption(at) ?? session.player.snapshot().caption)
          : ''
        await g.shown()
      },
      { at: (i * 1000) / fps, captions: !values['no-captions'] },
    )
    const frame = await page.screenshot({ type: 'png', timeout: 120000 })
    if (encoder.stdin.destroyed)
      throw Error('FFmpeg stopped before the last frame')
    if (!encoder.stdin.write(frame)) await once(encoder.stdin, 'drain')
    if (i % fps === 0) console.log('Frame', i + 1, 'of', count)
  }
  encoder.stdin.end()
  const [code] = await done
  if (code !== 0)
    throw Error('FFmpeg failed. Check the encoder and output location.')
  console.log(out, width + '×' + height, fps + ' fps', count + ' frames')
} finally {
  if (encoder && encoder.exitCode === null) encoder.kill()
  await browser?.close()
  await server?.close()
  rmSync(temp, { recursive: true, force: true })
}
