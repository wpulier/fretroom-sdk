// Visibility of the sky above the assembled face of the guitar. Build once
// from exported triangles in mm. Strings are dynamic, shaded separately.
// This horizon approximation only applies to upward-facing gallery surfaces.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import sharp from 'sharp'
import { Matrix4, Vector3 } from 'three'
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
// These stand free over the face, so they are no part of what lies against it.
// The lamp throws their shadows.
const free = /^(selector|lever|arm\.(\d|grip))$/
const width = 1248,
  height = 3312,
  scale = 3
for (const kind of ['acoustic', 'electric']) {
  const depth = new Float32Array(width * height).fill(-128)
  for (const file of [kind, kind + '-studio']) {
    const doc = await io.read('public/models/' + file + '.glb')
    for (const node of doc.getRoot().listNodes()) {
      const part = node.getExtras().part
      if (
        !node.getMesh() ||
        free.test(part) ||
        (file === kind && part !== 'board')
      )
        continue
      const matrix = new Matrix4().fromArray(node.getWorldMatrix())
      for (const primitive of node.getMesh().listPrimitives()) {
        const pos = primitive.getAttribute('POSITION'),
          indices = primitive.getIndices()
        const v = Array.from({ length: pos.getCount() }, (_, i) => {
          const p = new Vector3(...pos.getElement(i, []))
            .applyMatrix4(matrix)
            .multiplyScalar(1000)
          return [(p.x + 208) * scale - 0.5, (p.z + 224) * scale - 0.5, p.y]
        })
        for (let j = 0; j < indices.getCount(); j += 3) {
          const [ax, ay, az] = v[indices.getScalar(j)],
            [bx, by, bz] = v[indices.getScalar(j + 1)],
            [cx, cy, cz] = v[indices.getScalar(j + 2)]
          const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
          if (Math.abs(det) < 1e-6) continue
          const xmax = Math.min(width - 1, Math.max(ax, bx, cx)),
            ymax = Math.min(height - 1, Math.max(ay, by, cy))
          for (
            let y = Math.max(0, Math.ceil(Math.min(ay, by, cy)));
            y <= ymax;
            y++
          )
            for (
              let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
              x <= xmax;
              x++
            ) {
              const a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / det
              const b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / det
              if (a < -0.0001 || b < -0.0001 || a + b > 1.0001) continue
              const i = y * width + x
              depth[i] = Math.max(depth[i], az * a + bz * b + cz * (1 - a - b))
            }
        }
      }
    }
  }
  const shade = Buffer.alloc(depth.length, 255)
  const rays = Array.from({ length: 24 }, (_, j) => {
    const a = (j * Math.PI) / 12
    return [1, 2, 3, 5, 8, 12, 18, 26, 38, 55, 80].map((r) => {
      const x = Math.round(Math.cos(a) * r),
        y = Math.round(Math.sin(a) * r)
      return [x + y * width, scale / Math.hypot(x, y)]
    })
  })
  for (let i = 0; i < depth.length; i++) {
    const origin = depth[i] + 0.09
    if (origin < -11.5) continue
    let shadow = 0
    for (const ray of rays) {
      let slope = 0
      for (const [delta, inverse] of ray) {
        if (Math.abs(((i + delta) % width) - (i % width)) > 80) continue
        const dz = depth[i + delta] - origin
        if (dz > 0) slope = Math.max(slope, dz * inverse)
      }
      shadow += (slope * slope) / (1 + slope * slope)
    }
    shade[i] = 255 * (1 - Math.min(0.9, shadow / rays.length))
  }
  const result = await sharp(shade, { raw: { width, height, channels: 1 } })
    .blur(0.79)
    .greyscale()
    .png()
    .toFile('public/models/' + kind + '-contact.png')
  console.log(kind, result.size)
}
