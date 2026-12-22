// Capture the public lab with fixed cameras. Repeat with the same timestamps
// before and after a rig change to inspect silhouettes as well as contacts.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const dir = process.env.HAND_VIEWS || 'test-results/technique-views'
mkdirSync(dir, { recursive: true })
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
try {
  for (const model of ['electric', 'acoustic']) {
    const page = await browser.newPage({
      viewport: { width: 1430, height: 980 },
      deviceScaleFactor: 1.5,
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const url = new URL(
      'touch.html',
      process.env.LAB_URL || 'http://127.0.0.1:52746/',
    )
    url.searchParams.set('model', model)
    await page.goto(url.href)
    await page.waitForFunction(() => !!window.study)
    const sheets = await page.evaluate((model) => {
      const { camera, guitar } = window.study
      const canvas = document.querySelector('canvas')
      const width = 584,
        height = 384,
        gap = 6,
        left = 32
      const sheet = document.createElement('canvas')
      sheet.width = 2 * left + 3 * width + 2 * gap
      sheet.height = 126 + 4 * (height + 52) + left
      const ctx = sheet.getContext('2d', { alpha: false })
      const text = (value, x, y, size, color, align = 'left') => {
        ctx.fillStyle = color
        ctx.textAlign = align
        ctx.font = '500 ' + size + 'px system-ui'
        ctx.fillText(value, x, y)
      }
      const pick = model === 'electric' ? 558 : 517
      const picking = [
        [6, 0, 'Hybrid pinch'],
        [6, 765, 'Ring finger with a held pick'],
        [7, 1010, 'Free thumb and two fingers'],
        [1, 44, 'Downstroke'],
      ]
      const fretting = [
        [0, 3060, 'Finger pressure'],
        [1, 2670, 'Barre chord'],
        [2, 1310, 'Supported bend'],
        [4, 1890, 'Scale crossing'],
      ]
      const thumb = [
        [7, 1374, 'Low E · 6 ms before release'],
        [7, 1380, 'Low E · release'],
        [7, 1410, 'Low E · 30 ms after release'],
        [7, 530, 'D string · release'],
      ]
      return [picking, fretting, thumb].map((shots) => {
        const fret = shots === fretting
        const close = shots === thumb
        const angles = close
          ? [
              [0.24, 0.63, -0.82],
              [-0.36, 0.13, -0.91],
              [-0.91, 0.48, -0.35],
            ]
          : fret
            ? [
                [0.03, 1, 0],
                [-0.52, 0.65, 0.57],
                [0.34, 0.43, -0.83],
              ]
            : [
                [0, 1, 0],
                [0.54, 0.32, -0.87],
                [0.4, 0.32, 0.86],
              ]
        ctx.fillStyle = '#141617'
        ctx.fillRect(0, 0, sheet.width, sheet.height)
        text(
          close
            ? 'Thumb and bass strings'
            : fret
              ? 'Fretting hand'
              : 'Picking hand',
          left,
          54,
          34,
          'white',
        )
        text(
          model === 'electric' ? 'Electric' : 'Acoustic',
          sheet.width - left,
          54,
          26,
          '#c3c7c5',
          'right',
        )
        const labels = close
          ? ['Oblique', 'From the neck', 'Bass side']
          : fret
            ? ['Front', 'Bass side', 'Treble side']
            : ['Overhead', 'From the neck', 'From the bridge']
        labels.forEach((label, i) =>
          text(label, left + i * (width + gap), 109, 19, '#afbeb9'),
        )
        shots.forEach(([id, at, title], row) => {
          study.setup(id)
          const pose = study.seek(at)
          const z = fret
            ? (pose.strings.find((s) => s.finger)?.pad[2] ??
              guitar.anchor(3, study.take.fret).z)
            : pick
          const center = camera.position
            .clone()
            .set(
              close ? -17 : fret ? 5 : -5,
              close ? 16 : fret ? 12 : 23,
              close ? z - 41 : z,
            )
          const y = 126 + row * (height + 52)
          angles.forEach(([x, b, c], i) => {
            camera.up.set(-1, 0, 0)
            camera.position
              .set(x, b, c)
              .normalize()
              .multiplyScalar(close ? 188 : fret ? 367 : 402)
              .add(center)
            camera.lookAt(center)
            study.seek(at)
            const start = left + (width + gap) * i
            const bg = ctx.createLinearGradient(start, y, start, y + height)
            bg.addColorStop(0, '#434745')
            bg.addColorStop(1, '#272a2b')
            ctx.fillStyle = bg
            ctx.fillRect(start, y, width, height)
            const w = (canvas.height * width) / height
            ctx.drawImage(
              canvas,
              (canvas.width - w) / 2,
              0,
              w,
              canvas.height,
              start,
              y,
              width,
              height,
            )
          })
          text(title, left, y + height + 30, 20, '#f0f1ee')
          text(
            (at / 1000).toFixed(3) + ' s',
            sheet.width - left,
            y + height + 30,
            18,
            '#bfc7c4',
            'right',
          )
        })
        return sheet.toDataURL('image/jpeg', 0.965).split(',')[1]
      })
    }, model)
    assert.deepEqual(errors, [])
    sheets.forEach((data, i) =>
      writeFileSync(
        dir + '/' + model + '-' + ['pick', 'fret', 'thumb'][i] + '.jpg',
        Buffer.from(data, 'base64'),
      ),
    )
    await page.close()
  }
} finally {
  await browser.close()
}
