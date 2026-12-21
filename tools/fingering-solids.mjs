// Bake the small collision shells in instrument millimetres so planning can
// run without a renderer, a network or the studio textures. Keep the actual
// triangle topology of the base solids, plus the alternate heel and head.
import fs from 'node:fs'
import { guitarParts } from './pick-intersections.mjs'
import assert from 'node:assert/strict'
const shells = {}
for (const model of ['electric', 'acoustic']) {
  const vertices = [],
    faces = [],
    seen = new Map()
  for (const { name, bvh } of await guitarParts(model)) {
    if (
      ![
        'base.head',
        'base.body',
        'base.heel',
        'studio.head',
        'studio.heel',
      ].includes(name)
    )
      continue
    const pos = bvh.geometry.attributes.position
    for (const v of bvh.geometry.index.array) {
      const point = [pos.getX(v), pos.getY(v), pos.getZ(v)].map((x) =>
        Math.round(1000 * x),
      )
      const key = point.join(',')
      if (!seen.has(key)) {
        seen.set(key, vertices.length / 3)
        vertices.push(...point)
      }
      faces.push(seen.get(key))
    }
  }
  assert.ok(vertices.length && faces.length)
  shells[model] = { vertices, faces }
}
const file = 'src/fingering-solids.json'
const result = JSON.stringify(shells) + '\n'
if (process.argv.includes('--check'))
  assert.equal(
    result,
    fs.readFileSync(file, 'utf8'),
    'Rebuild the fingering solids after changing a model',
  )
else fs.writeFileSync(file, result)
