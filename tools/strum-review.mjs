// Silent, frame-locked A/B. Pass two built dist directories and an output
// directory. Keep the key away from reviewers until both reviews are in.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { resolve, sep } from 'node:path'
import assert from 'node:assert/strict'

const [before, after, out] = process.argv.slice(2)
if (!before || !after || !out) throw Error('Expected old/dist new/dist output')
const view = process.env.VIEW || 'front'
const kind = process.env.MODEL || 'electric'
const bpm = Number(process.env.BPM || 96)
const fps = Number(process.env.FPS || 30)
const strings = process.env.STRINGS || 'D - D U - U D U'
const roots = randomInt(2) ? [before, after] : [after, before]
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist'],
})
try {
  let length, rate
  for (const [side, dir] of roots.entries()) {
    const label = 'AB'[side]
    const path = resolve(out, label)
    const root = resolve(dir)
    mkdirSync(path, { recursive: true })
    const page = await browser.newPage({ viewport: { width: 540, height: 360 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) => {
      const { pathname, hostname } = new URL(route.request().url())
      if (hostname !== '127.0.0.1') return route.abort()
      if (pathname === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<style>body{margin:0;background:#e2ded5}#g{height:100vh}</style><div id="g"></div>',
        })
      const file = resolve(root, '.' + pathname)
      if (!file.startsWith(root + sep) || pathname.includes('/audio/'))
        return route.abort()
      return route.fulfill({ path: file })
    })
    await page.goto('http://127.0.0.1:59896/')
    const { frames, duration } = await page.evaluate(async ({ view, kind, bpm, fps, strings }) => {
      const { createGuitar } = await import('/sdk/guitar.js')
      const { build } = await import('/pieces.js')
      const { camera } = await import('/camera.js')
      const { value, duration } = await build('strum', {
        strings, kind, bpm, style: 'pick', frets: '0 2 2 0 0 0',
      })
      const first = value[0].set
      Object.assign(first, {
        hands: 'both', instrument: kind, quality: 'studio',
        labels: 'none', lighting: 'player',
        camera: camera({ width: innerWidth, height: innerHeight },
          { view, zoom: 1, kind }, undefined, 0),
      })
      if (view === 'front') {
        // Include the elbow and the end of the neck in both pictures.
        first.camera.zoom *= 0.6
        first.camera.target[2] = 394
      }
      first.rig.body = { visible: true, follow: 1 }
      const g = await createGuitar(document.querySelector('#g'), {
        audio: false, renderer: 'webgl2', initial: first,
      })
      if (g.backend === '2D') throw Error('3D is required for review')
      const p = g.program(value)
      p.loop([0, duration])
      const count = Math.round(fps * duration / 1000)
      window.frameAt = async (i) => {
        p.seek(duration * i / count)
        await g.shown()
      }
      return { frames: count, duration }
    }, { view, kind, bpm, fps, strings })
    length ??= frames
    assert.equal(length, frames)
    rate ??= 1000 * frames / duration
    assert.equal(rate, 1000 * frames / duration)
    for (let i = 0; i < frames; i++) {
      await page.evaluate((i) => window.frameAt(i), i)
      await page.screenshot({ path: resolve(path, i + '.png') })
      assert.deepEqual(errors, [])
    }
    await page.close()
    console.log(label, frames, 'frames')
  }
  execFileSync('ffmpeg', [
    '-loglevel', 'error', '-y',
    ...['A', 'B'].flatMap((side) => [
      '-framerate', String(rate), '-i', resolve(out, side, '%d.png'),
    ]),
    '-frames:v', String(length), '-filter_complex', 'hstack=inputs=2', '-an', '-pix_fmt', 'yuv420p',
    '-crf', '15', '-movflags', 'faststart', resolve(out, 'comparison.mp4'),
  ])
  writeFileSync(resolve(out, 'key.json'), JSON.stringify({
    left: roots[0], right: roots[1], bpm, kind, strings, fps, view,
  }))
} finally {
  await browser.close()
}
