// Compare two independent runs so a cached mesh or light cannot hide a missing
// update. Include moving, held, reversed and sharp (shutter zero) pictures.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

if (!process.argv[2]) {
  const run = (mode) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ['--experimental-strip-types', fileURLToPath(import.meta.url), mode],
        { encoding: 'utf8' },
      ),
    )
  const expected = run('js')
  assert.deepEqual(run('wasm'), expected)
  console.log(
    'Identical joint reports, transforms, positions, normals and colours on',
    expected.length * 2,
    'hand meshes',
  )
} else {
  const { Hands, phrase, models } = await import('./hand-fixture.mjs')
  const { build } = await import('../dist/pieces.js')
  const { kernels } = await import('../src/hands/kernels.ts')
  const js = process.argv[2] === 'js'
  if (js)
    WebAssembly.Module = class {
      constructor() {
        throw new WebAssembly.CompileError('Blocked by content security policy')
      }
    }
  const hashes = []
  const hands = new Hands()
  const step = 1000 / 60
  for (const spec of models) {
    for (const style of ['pick', 'fingerstyle', 'hybrid']) {
      const { value, duration } = await build('strum', {
        strings: 'D - D U - U D U',
        frets: '0 2 2 0 0 0',
        bpm: 96,
        kind: spec.id,
        style,
      })
      value[0].set.rig.body = { visible: style !== 'hybrid', follow: 1 }
      const at = phrase(spec, value, [0, duration])
      const frames = process.env.FULL ? Math.round(duration / step) : 15
      const times = [
        ...Array.from({ length: frames }, (_, i) => i * step),
        311,
        752,
        1077,
        1141,
        2130,
        duration - 1,
        0,
        2130,
        311,
        0,
      ]
      for (const [i, t] of times.entries()) {
        const { o, rows } = at(t)
        o.shutter = i < frames + 7 ? step : 0
        const report = hands.update(o, rows)
        assert.ok(report.pick && report.fret)
        const digest = createHash('sha256').update(JSON.stringify(report))
        hands.updateMatrixWorld(true)
        hands.traverse((obj) =>
          digest.update(JSON.stringify(obj.matrixWorld.elements)),
        )
        for (const mesh of [hands.left, hands.right]) {
          digest.update(JSON.stringify(mesh.userData.bends.array))
          for (const key of ['position', 'normal', 'color']) {
            const { array } = mesh.geometry.attributes[key]
            digest.update(array)
          }
        }
        hashes.push([spec.id, style, t, digest.digest('hex')])
      }
    }
  }
  assert.equal(!!kernels(), !js)
  hands.dispose()
  console.log(JSON.stringify(hashes))
}
