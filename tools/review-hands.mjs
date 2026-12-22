// Use the release package in the independent Three.js host. Bind only to loopback.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { preview } from 'vite'
mkdirSync('test-results', { recursive: true })
const root = mkdtempSync('test-results/hand-review-')
let server
try {
  execFileSync('sh', ['tools/performance-lab.sh', root], { stdio: 'inherit' })
  server = await preview({
    configFile: false,
    build: { outDir: root },
    preview: { host: '127.0.0.1', port: 0 },
  })
  process.env.LAB_URL =
    'http://127.0.0.1:' + server.httpServer.address().port + '/'
  await import('./technique-views.mjs')
  console.log(
    'Review the six contact sheets in ' +
      (process.env.HAND_VIEWS || 'test-results/technique-views'),
  )
} finally {
  await server?.close()
  rmSync(root, { recursive: true, force: true })
}
