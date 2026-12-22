// Run the shipped decoder with and without the native typed-array method.
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio'],
})
try {
  const page = await browser.newPage()
  const source = stripTypeScriptTypes(
    readFileSync('src/hands/decode.ts', 'utf8'),
  )
  await page.addScriptTag({
    content: source.replace(
      'export function decodeHand',
      'function decodeHand',
    ),
  })
  const urls = ['fretting-hand', 'picking-hand'].map(
    (n) =>
      'data:application/octet-stream;base64,' +
      readFileSync('src/hands/assets/' + n + '.bin').toString('base64'),
  )
  const metrics = await page.evaluate((urls) => {
    const native = Uint8Array.fromBase64
    const results = { legacy: [], fallback: [], native: [] }
    const legacy = (url) =>
      Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))
    try {
      for (let pass = 0; pass < 7; pass++) {
        let expected
        for (const [key, times] of Object.entries(results)) {
          if (key === 'native' && !native) continue
          Uint8Array.fromBase64 = key === 'fallback' ? undefined : native
          const decoder = key === 'legacy' ? legacy : window.decodeHand
          const start = performance.now()
          const bytes = urls.map(decoder)
          times.push(+(performance.now() - start).toFixed(2))
          if (key === 'legacy') expected = bytes
          else if (
            !bytes.every(
              (b, i) =>
                b.length === expected[i].length &&
                b.every((v, j) => v === expected[i][j]),
            )
          )
            throw Error(key + ' corrupted a mesh')
        }
      }
    } finally {
      Uint8Array.fromBase64 = native
    }
    return results
  }, urls)
  for (const [mode, runs] of Object.entries(metrics))
    console.log(
      mode,
      runs.length
        ? runs.toSorted((a, b) => a - b)[3] +
            ' ms median for both hands, seven byte comparisons'
        : 'unavailable',
    )
} finally {
  await browser.close()
}
