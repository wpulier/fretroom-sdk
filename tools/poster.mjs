// Take the picture that the home page shows while its player loads. Run it on a
// finished build, then build again:  npm run build && npm run site:poster && npm run build
import { writeFileSync } from 'node:fs'
import { preview } from 'vite'
import { chromium } from 'playwright'

const server = await preview({
  configFile: false,
  preview: { host: '127.0.0.1', port: 0 },
})
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 1000 },
    deviceScaleFactor: 1.5,
  })
  const loaded = []
  page.on('requestfinished', (r) => loaded.push(new URL(r.url()).pathname))
  // The home page starts on the light guitar. The picture shows the detailed one.
  await page.route('**/overview.js*', async (route) => {
    const answer = await route.fetch()
    await route.fulfill({
      response: answer,
      body: (await answer.text()).replaceAll(
        "quality: 'study'",
        "quality: 'studio'",
      ),
    })
  })
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port)
  await page.waitForFunction(
    () => !document.getElementById('previewFrame'),
    null,
    { timeout: 60000 },
  )
  for (
    let i = 0;
    i < 120 && !loaded.some((p) => p.endsWith('acoustic-studio.glb'));
    i++
  )
    await page.waitForTimeout(250)
  if (!loaded.some((p) => p.endsWith('acoustic-studio.glb')))
    throw Error('The detailed guitar never came')
  await page.waitForTimeout(3000)
  await page.addStyleTag({
    content:
      '.stage-tools, #resetView, #waiting { visibility: hidden !important }',
  })
  writeFileSync(
    'site/bend-preview.jpg',
    await page
      .locator('.demo .scene')
      .screenshot({ type: 'jpeg', quality: 82 }),
  )
  console.log('Wrote site/bend-preview.jpg')
} finally {
  await browser.close()
  await server.close()
}
