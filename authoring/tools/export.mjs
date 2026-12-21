import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, weld, prune } from '@gltf-transform/functions'
import { validateBytes } from 'gltf-validator'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const reports = {}
const packages = [
  'acoustic',
  'electric',
  'acoustic-studio',
  'electric-studio',
]
if(process.argv.includes('--trial')) packages.push('acoustic-trial')
for (const k of packages) {
  const src = 'art/' + k + '.glb'
  const dir = k.includes('trial') ? 'art/' : 'public/models/'
  const meta = JSON.parse(fs.readFileSync(dir + k + '.json'))
  const dest = k.includes('trial') ? 'art/modified.glb' : dir + k + '.glb'
  const doc = await io.read(src)
  // Blender reconstructs a metallic/roughness PNG with empty R and B.
  // Restore the co-registered fiber slopes from the signed, linear bake.
  // In all GLB viewers G is roughness and metallic is forced to zero.
  for (const m of doc.getRoot().listMaterials()) {
    const stock = m.getExtras().stock
    if (!stock) continue
    assert.match(stock, /^[a-z-]+$/)
    assert.equal(m.getMetallicFactor(), 0)
    const packed = m.getMetallicRoughnessTexture()
    assert(packed && m.getNormalTexture() && m.getBaseColorTexture(), stock)
    packed
      .setImage(fs.readFileSync('art/' + stock + '-rough.jpg'))
      .setMimeType('image/jpeg')
    assert.deepEqual(packed.getSize(), m.getBaseColorTexture().getSize())
  }
  await io.write(src, doc)
  function examine(d) {
    const rows = {}
    for (const m of d.getRoot().listMaterials()) {
      const stock = m.getExtras().stock
      if (!stock) continue
      assert.equal(m.getMetallicFactor(), 0)
      assert(m.getExtension('KHR_materials_clearcoat'), stock)
      assert(
        Buffer.from(m.getMetallicRoughnessTexture().getImage()).equals(
          fs.readFileSync('art/' + stock + '-rough.jpg'),
        ),
        stock,
      )
    }
    for (const node of d.getRoot().listNodes()) {
      const { part: id } = node.getExtras()
      if (!node.getMesh()) continue
      assert(id && !rows[id], node.getName())
      const p = meta.parts[id]
      const xyz = node.getWorldTranslation().map((x) => x * 1000)
      assert(Math.hypot(...xyz.map((x, i) => x - p.pivot[i])) < 0.001, id)
      if (p.axis) {
        assert.deepEqual(node.getExtras().axis, p.axis)
        assert.deepEqual(node.getExtras().limits, p.limits)
      }
      const material = node
        .getMesh()
        .listPrimitives()[0]
        .getMaterial()
        .getName()
      assert.equal(p.material, material)
      rows[id] = {
        xyz,
        material,
        stock: node.getMesh().listPrimitives()[0].getMaterial().getExtras()
          .stock,
        extras: node.getExtras(),
        matrix: node.getWorldMatrix(),
      }
    }
    assert.equal(Object.keys(rows).length, Object.keys(meta.parts).length)
    for (const [key, target] of Object.entries(meta.frames || {})) {
      const [s, f] = key.split(':').map(Number)
      const d = meta.scale * (1 - 2 ** (-f / 12))
      const path = meta.paths[6 - s]
      if (f)
        assert(
          Math.abs(rows['fret.' + String(f).padStart(2, '0')].xyz[2] - d) <
            0.001,
        )
      assert(
        Math.abs(
          target.contact[0] -
            (path.nut[0] +
              (d / path.saddle[2]) * (path.saddle[0] - path.nut[0])),
        ) < 0.001,
      )
      assert(Math.abs(target.contact[2] - d) < 0.001)
      assert(
        Math.abs(
          target.normal.reduce((n, t, i) => n + t * target.along[i], 0),
        ) < 1e-6,
      )
      assert(rows['string.' + s])
    }
    return rows
  }
  const before = examine(doc)
  if (meta.replace) {
    const base = JSON.parse(fs.readFileSync(dir + k.split('-')[0] + '.json'))
    for (const id of meta.replace) assert(id in base.parts)
    for (const id in before)
      assert(!base.parts[id] || meta.replace.includes(id), id)
  }
  await doc.transform(weld(), dedup(), prune({ keepExtras: true }))
  await io.write(dest, doc)
  const after = examine(await io.read(dest))
  assert.deepEqual(before, after)
  reports[k] = {
    parts: Object.keys(before).length,
    frames: Object.keys(meta.frames || {}).length,
    stable: true,
    files: [],
  }
  for (const f of [src, dest]) {
    const bytes = fs.readFileSync(f)
    const { issues } = await validateBytes(new Uint8Array(bytes))
    reports[k].files.push({
      f,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      errors: issues.numErrors,
      warnings: issues.numWarnings,
      examples: issues.messages.slice(0, 3),
    })
    if (issues.numErrors) {
      console.error(issues.messages.filter((m) => m.severity === 0).slice(0, 2))
      process.exitCode = 1
    }
  }
}
fs.writeFileSync('evidence/export.json', JSON.stringify(reports, null, 2))
console.log(reports)
