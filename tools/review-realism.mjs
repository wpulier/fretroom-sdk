// The review room serves packaged builds on loopback only. Recordings and
// arrangements never go through this server. Keep it outside the hosted site.
import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { join, extname } from 'node:path'
import { pathToFileURL } from 'node:url'

export function reviewBuilds() {
  const current = process.env.CURRENT || 'test-results/realism/current/dist'
  return {
    original: process.env.ORIGINAL || 'test-results/realism/original/dist',
    current,
    best: process.env.BEST || current,
    candidate: process.env.CANDIDATE || 'dist',
  }
}
export function reviewRoom() {
  const builds = reviewBuilds()
  for (const [role, folder] of Object.entries(builds)) {
    if (!existsSync(join(folder, 'sdk/guitar.js')))
      throw Error('Missing ' + role + ' build in ' + folder)
  }
  const files = new Map([
    ['/', 'tools/review-realism.html'],
    ['/__qa-meter.js', 'tools/output-meter.js'],
    ['/viewer.js', 'tools/review-viewer.mjs'],
    ['/review-score.mjs', 'tools/review-score.mjs'],
    ['/camera.js', 'site/camera.js'],
    ['/handoff.js', 'site/handoff.js'],
  ])
  const types = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.html': 'text/html',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.woff2': 'font/woff2',
  }
  return createServer((req, res) => {
    const path = req.url.split('?')[0]
    const match =
      /^\/(original|current|best|candidate)\/(sdk\/[a-zA-Z0-9_.\/-]+)$/.exec(
        path,
      )
    const file =
      match && !path.includes('..')
        ? join(builds[match[1]], match[2])
        : files.get(path)
    if (
      req.method !== 'GET' ||
      req.headers.host !== '127.0.0.1:' + res.socket.localPort ||
      !file ||
      !statSync(file, { throwIfNoEntry: false })?.isFile()
    ) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; connect-src 'self' blob: data:; worker-src 'self' blob:; media-src blob:; img-src 'self' data: blob:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    })
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  })
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = reviewRoom()
  server.listen(Number(process.env.PORT || 0), '127.0.0.1', () =>
    console.log('Review on http://127.0.0.1:' + server.address().port),
  )
}
