// The shade a hand throws on the guitar, and the light on its skin, from fixed
// moments of the songs page. Each picture is divided by one of the same moment
// without that hand, which leaves nothing but the shade.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = process.env.LAB_URL
  ? null
  : await preview({
      configFile: false,
      publicDir: false,
      preview: { host: '127.0.0.1', port: 0 },
    })
const url =
  process.env.LAB_URL ??
  'http://127.0.0.1:' + server.httpServer.address().port + '/'
// Wood beside the fingers, toward the nut, and further on. Boxes in shares of
// the picture.
const wood = [
  ['whiskey', 'pick', 28050, [0.66, 0.66, 0.8, 0.86], [0.84, 0.6, 0.98, 0.84]],
  [
    'romance',
    'fingers',
    6850,
    [0.68, 0.62, 0.82, 0.82],
    [0.84, 0.6, 0.98, 0.84],
  ],
  [
    'greensleeves',
    'fingers',
    7600,
    [0.68, 0.62, 0.82, 0.82],
    [0.84, 0.6, 0.98, 0.84],
  ],
]
// The fingers take at least this much of the light from the wood beside them,
// but not all of it, and leave the wood a hand's width away alone. In a photo of
// a player in a bright room the darkest wood kept 0.7 of its light.
const most = 0.72,
  least = 0.15,
  open = 0.9
// Skin, in boxes as above. Light has to fall off gradually over it: the steepest
// change from one pixel to the next, as a share of the light, stays under `edge`.
// Its darkest twentieth keeps at least the share `dark` of what lit skin shows.
// The camera of the view `fret` lets the hand roam, so a box there says how many
// millimetres `along` the neck the camera stands.
const skin = [
  {
    name: 'web behind the neck',
    frame: ['romance', 'fingers', 19300],
    view: 'fret',
    along: 232.4,
    box: [0.184, 0.398, 0.324, 0.488],
    edge: 0.16,
  },
  {
    name: 'web of the thumb',
    frame: ['romance', 'fingers', 6850],
    box: [0.315, 0.326, 0.469, 0.558],
    edge: 0.25,
  },
  {
    // The bent index beside the pick. No other finger shades it in this grip, so
    // this watches the light on it, not the shade between fingers.
    name: 'index knuckle',
    frame: ['whiskey', 'pick', 28050],
    box: [0.487, 0.632, 0.542, 0.695],
    edge: 0.1,
  },
  {
    // The middle finger shades the ring finger down to its nail.
    name: 'finger beside finger',
    frame: ['porch-light', 'pick', 2600],
    view: 'fret',
    along: 56.2,
    box: [0.494, 0.358, 0.529, 0.438],
    edge: 0.15,
  },
  {
    name: 'inside of the hand',
    // Left of the guitar: the sides of a cream pickup pass for skin.
    frame: ['blue-hour', 'hybrid', 10700, [-0.1, -0.75, 2.1]],
    box: [0, 0.17, 0.41, 0.93],
    dark: 0.065,
  },
]
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--mute-audio', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'],
})
const renderers = (process.env.RENDERERS ?? 'auto,webgl2').split(',')
async function picture(
  [song, style, time],
  renderer,
  hands,
  turn,
  view = 'pick',
  along,
) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 660 } })
  await page.route('**/songs-page.js*', async (route) => {
    const response = await route.fetch()
    const code = await response.text()
    assert(code.includes("hands: 'both',"))
    await route.fulfill({
      response,
      body: code.replaceAll("hands: 'both',", `hands: '${hands}',`),
    })
  })
  if (along)
    await page.route('**/camera.js*', async (route) => {
      const response = await route.fetch()
      const code = await response.text()
      const way = 'way(time, roomFor(width, height, shot.zoom, orbit[1]))'
      assert(code.includes(way))
      await route.fulfill({ response, body: code.replace(way, String(along)) })
    })
  const gl = renderer === 'webgl2' ? '&gl' : ''
  const found = await page.goto(
    `${url}songs.html?style=${style}&play=${song}${gl}`,
  )
  assert(found.ok(), 'There is no songs page at ' + url)
  await page.waitForFunction(
    () => window.player && !document.querySelector('#play').disabled,
    null,
    { timeout: 120000 },
  )
  await page.addStyleTag({
    content:
      'aside,.over,#tab,.bar,.about,details,fretroom-nav,#waiting{display:none!important} main{display:block!important} .scene{height:100vh!important}',
  })
  await page.evaluate(
    ([time, turn, view]) => {
      document.querySelector(`[data-view=${view}]`).click()
      if (turn) {
        player.state.turn = turn.slice(0, 2)
        player.state.zoom = turn[2]
        document
          .querySelector('#stage')
          .dispatchEvent(
            new WheelEvent('wheel', { deltaY: 0.001, cancelable: true }),
          )
      }
      player.seek(time)
    },
    [time, turn, view],
  )
  await page.waitForTimeout(1200)
  let last
  for (let i = 0; i < 25; i++) {
    const now = (await page.screenshot()).toString('base64')
    if (now === last && i > 1) break
    last = now
    await page.waitForTimeout(400)
  }
  await page.close()
  return last
}
const reader = await browser.newPage()
/** The share of its light that the wood in a box keeps. */
const shade = (pair, box) =>
  reader.evaluate(
    async ([pair, [x0, y0, x1, y1]]) => {
      const [a, b] = await Promise.all(
        pair.map(async (data) => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          const { width, height } = image
          const pen = new OffscreenCanvas(width, height).getContext('2d')
          // Half a finger's width hides the grain and the screen's own noise.
          pen.filter = 'blur(3px)'
          pen.drawImage(image, 0, 0)
          return pen.getImageData(
            width * x0,
            height * y0,
            width * (x1 - x0),
            height * (y1 - y0),
          ).data
        }),
      )
      const light = (d, i) =>
        0.2126 * (d[i] / 255) ** 2.2 +
        0.7152 * (d[i + 1] / 255) ** 2.2 +
        0.0722 * (d[i + 2] / 255) ** 2.2
      const left = []
      for (let i = 0; i < a.length; i += 4) {
        // Only bare wood in both pictures: redder than any skin.
        const red = (d) => d[i] > 1.75 * d[i + 1] && d[i + 1] > 1.3 * d[i + 2]
        if (b[i] > 90 && red(a) && red(b)) left.push(light(a, i) / light(b, i))
      }
      left.sort((p, q) => p - q)
      return { spots: left.length, half: left[left.length >> 1] }
    },
    [pair, box],
  )
/** How dark the shade on skin is and how steep its edges are. In a box with nothing
 *  but a hand before a grey wall, skin counts however black it gets. */
const falloff = (data, box, alone) =>
  reader.evaluate(
    async ([data, [x0, y0, x1, y1], alone]) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const pen = new OffscreenCanvas(image.width, image.height).getContext(
        '2d',
      )
      pen.drawImage(image, 0, 0)
      const w = Math.round(image.width * (x1 - x0)),
        h = Math.round(image.height * (y1 - y0))
      const d = pen.getImageData(image.width * x0, image.height * y0, w, h).data
      const own = new Float32Array(w * h),
        light = new Float32Array(w * h)
      for (let i = 0; i < w * h; i++) {
        const [r, g, b] = d.subarray(4 * i, 4 * i + 3)
        const skin = r > 35 && r < 2.3 * g && g > 0.98 * b && g < 1.5 * b
        own[i] = +(r > 1.12 * g && (skin || (alone && r < 90)))
        light[i] =
          own[i] *
          (0.2126 * (r / 255) ** 2.2 +
            0.7152 * (g / 255) ** 2.2 +
            0.0722 * (b / 255) ** 2.2)
      }
      // Pores are not edges. Only skin counts, so its outline does not blur in.
      const blur = (from) => {
        const pass = (from, step, size, at) =>
          from.map((_, i) => {
            let sum = 0
            for (let k = -4; k <= 4; k++)
              if (at(i) + k >= 0 && at(i) + k < size)
                sum += from[i + k * step] * Math.exp(-(k * k) / 4.5)
            return sum
          })
        return pass(
          pass(from, 1, w, (i) => i % w),
          w,
          h,
          (i) => Math.floor(i / w),
        )
      }
      const share = blur(own),
        sum = blur(light)
      const inside = (i) => {
        const x = i % w,
          y = Math.floor(i / w)
        if (x < 4 || y < 4 || x > w - 5 || y > h - 5) return false
        for (let v = -4; v <= 4; v++)
          for (let u = -4; u <= 4; u++)
            if (Math.abs(u) + Math.abs(v) < 5 && !own[i + u + v * w])
              return false
        return true
      }
      const log = sum.map((v, i) =>
        Math.log(v / Math.max(share[i], 1e-3) + 1e-4),
      )
      const seen = [],
        steep = []
      for (let i = 0; i < w * h; i++) {
        if (!own[i] || !inside(i)) continue
        seen.push(light[i])
        steep.push(
          Math.hypot(log[i + 1] - log[i - 1], log[i + w] - log[i - w]) / 2,
        )
      }
      const at = (list, part) =>
        list.sort((p, q) => p - q)[Math.floor(part * (list.length - 1))]
      return {
        spots: seen.length,
        dark: at(seen, 0.05) / at(seen, 0.8),
        edge: at(steep, 0.997),
      }
    },
    [data, box, alone],
  )
const bad = []
try {
  const jobs = renderers.flatMap((renderer) => [
    ...wood.map((frame) => ({ renderer, frame })),
    ...skin.map((place) => ({ renderer, place })),
  ])
  await Promise.all(
    [0, 1].map(async () => {
      for (let job; (job = jobs.shift());) {
        const { renderer, frame, place } = job
        if (place) {
          const [song, style, time, turn] = place.frame
          const found = await falloff(
            await picture(
              [song, style, time],
              renderer,
              'both',
              turn,
              place.view,
              place.along,
            ),
            place.box,
            place.dark > 0,
          )
          const name = `${renderer} ${place.name}`
          console.log(
            name,
            'darkest skin',
            found.dark.toFixed(3),
            'of lit skin, steepest edge',
            found.edge.toFixed(3),
          )
          assert(found.spots > 400, name + ' shows too little skin')
          if (found.dark < (place.dark ?? 0))
            bad.push(name + ': the shade is too dark')
          if (found.edge > (place.edge ?? Infinity))
            bad.push(name + ': the shade has a hard edge')
          continue
        }
        const pair = [
          await picture(frame, renderer, 'both'),
          await picture(frame, renderer, 'fret'),
        ]
        const near = await shade(pair, frame[3]),
          far = await shade(pair, frame[4])
        const name = `${renderer} ${frame[0]} ${frame[2]}`
        assert(
          near.spots > 5000 && far.spots > 5000,
          name + ' shows too little wood',
        )
        console.log(
          name,
          'light left beside the fingers',
          near.half.toFixed(2),
          'and further on',
          far.half.toFixed(2),
        )
        if (near.half > most) bad.push(name + ': no shadow beside the fingers')
        if (near.half < least) bad.push(name + ': the shadow is black')
        if (far.half < open) bad.push(name + ': the shadow has no end')
      }
    }),
  )
} finally {
  await browser.close()
  await server?.close()
}
assert.deepEqual(bad, [])
console.log('PASS')
