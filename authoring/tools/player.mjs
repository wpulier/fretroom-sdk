// Run from the SDK root after building the hand binary and model files.
import { Hands, phrase, specs } from '../../tools/hand-fixture.mjs'
import { writeFileSync, mkdirSync } from 'node:fs'
import { Vector3 } from 'three/webgpu'
const hands = new Hands()
const names = ['chest', 'collar']
const out = new URL('../evidence/', import.meta.url)
mkdirSync(out, { recursive: true })
for (const spec of Object.values(specs)) {
  const { o, rows } = phrase(spec)(1044)
  const pose = hands.update(o, rows)
  hands.updateMatrixWorld()
  const parts = []
  let unlabelled = 0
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
            : m.name === 'player.head'
              ? 'head'
              : m.name || names[unlabelled++]
    if (!id) throw Error('Unknown body component')
    const g = m.geometry,
      p = g.attributes.position
    const vertices = Array.from({ length: p.count }, (_, i) =>
      new Vector3()
        .fromBufferAttribute(p, i)
        .applyMatrix4(m.matrixWorld)
        .toArray(),
    )
    const faces = []
    const ids = g.index?.array
    for (let i = 0; i < (ids?.length ?? p.count); i += 3) {
      const f = ids ? Array.from(ids.slice(i, i + 3)) : [i, i + 1, i + 2]
      faces.push(m.matrixWorld.determinant() < 0 ? f.reverse() : f)
    }
    parts.push({ id, vertices, faces, rgb: m.material.color.toArray() })
  })
  writeFileSync(
    new URL('player-' + spec.id + '.json', out),
    JSON.stringify({ parts, pose }),
  )
}
hands.dispose()
