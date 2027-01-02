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
  const { carry, laidSoFar, patches, search } =
    await import('../src/hands/flesh.ts')
  const { anatomy, forearm } = await import('../src/hands/bind.ts')
  const { master } = await import('../src/hands/master.ts')
  const { Matrix4 } = await import('three/webgpu')
  const js = process.argv[2] === 'js'
  if (js)
    WebAssembly.Module = class {
      constructor() {
        throw new WebAssembly.CompileError('Blocked by content security policy')
      }
    }
  // Exercise the partial CPU work done for GPU skinning without requiring a
  // GPU. Look up patch centres only as their block is tested for contact.
  const skin = patches()
  const { blocks, middle } = skin
  const bones = Array.from({ length: 17 }, () => new Matrix4())
  const offsets = new Float32Array(3 * master().cage.n)
  const pos = new Float32Array(3 * anatomy().n)
  const selected = (g) => g % 3 !== 1
  const expected = Array.from(middle.keys()).filter(
    (g) => selected(blocks.of[g]) && g % 2 === 0,
  )
  for (const partial of [true, false]) {
    pos.fill(NaN)
    carry(bones, offsets, forearm(266), pos, 1, undefined, undefined, partial)
    const known = new Set(blocks.middle)
    const found = search(skin, (pieces, g) => {
      const v = pieces.middle[g]
      assert.ok(Number.isFinite(pos[3 * v]), 'missing skin patch centre')
      if (pieces === blocks) return selected(g)
      if (partial) {
        known.add(v)
        if (g + 1 === blocks.from[1])
          assert.equal(
            laidSoFar().filter(Boolean).length,
            known.size,
            'read patch centres from a future block',
          )
      }
      return g % 2 === 0
    })
    assert.deepEqual(found, expected)
    if (partial) assert.equal(laidSoFar().filter(Boolean).length, known.size)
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
