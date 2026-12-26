// Run from the SDK root after building the hand binary and model files.
import { Hands, phrase, specs } from '../../tools/hand-fixture.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import { Vector3 } from 'three/webgpu'
const { anatomy } = await import('../../src/hands/bind.ts')
const hands = new Hands()
const out = new URL('../evidence/', import.meta.url)
mkdirSync(out, { recursive: true })
for (const spec of Object.values(specs)) {
  const { o, rows } = phrase(spec)(1044)
  const pose = hands.update(o, rows)
  hands.updateMatrixWorld()
  const parts = []
  const sleeve = hands.getObjectByName('fret.sleeve')
  hands.traverseVisible((m) => {
    if (!m.isMesh) return
    // These files are upper-body studies. Leave the seat and legs out.
    if (m.parent !== hands && m.parent.name !== 'posture') return
    const id =
      m === hands.left
        ? 'fret.skin'
        : m === hands.right
          ? 'pick.skin'
          : m === hands.pick
            ? 'blade'
            : m.name.replace('player.', '')
    if (!id) throw Error('Unknown body component')
    const g = m.geometry,
      p = g.attributes.position,
      { there } = g.attributes
    // The page lays a sleeve along its bent arm as it draws it.
    const { place } = m.userData
    const vertices = Array.from({ length: p.count }, (_, i) => {
      const at = new Vector3().fromBufferAttribute(p, i)
      return (place ? place(at) : at).applyMatrix4(m.matrixWorld).toArray()
    })
    const faces = []
    const ids = g.index?.array
    for (let i = 0; i < (ids?.length ?? p.count); i += 3) {
      const f = ids ? Array.from(ids.slice(i, i + 3)) : [i, i + 1, i + 2]
      // Nor does it draw what has faded out, such as the end of the neck.
      if (there && f.some((i) => there.getX(i) < 0.5)) continue
      faces.push(m.matrixWorld.determinant() < 0 ? f.reverse() : f)
    }
    // Across the shoulders the chest is one garment with the sleeves.
    const { color } = (there ? sleeve : m).material
    const rgb = color.toArray()
    if (place) {
      // Either half follows its own bone.
      for (const [half, side] of [
        ['upper', -1],
        ['lower', 1],
      ])
        parts.push({
          id: id + '.' + half,
          vertices,
          faces: faces.filter(([f]) => p.getY(f) * side > 0),
          rgb,
        })
      return
    }
    const part = { id, vertices, faces, rgb }
    if (id.endsWith('.skin')) {
      const { id: bones, weight, nail } = anatomy()
      const four = (a, i) => Array.from(a.slice(4 * i, 4 * i + 4))
      part.skin = vertices.map((_, i) => [
        four(bones, i),
        four(weight, i),
        nail[i],
      ])
    }
    parts.push(part)
  })
  writeFileSync(
    new URL('player-' + spec.id + '.json', out),
    JSON.stringify({ parts, pose }),
  )
}
hands.dispose()
