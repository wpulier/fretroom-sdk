// Each point of the skin belongs to one digit or to the palm. What is painted by
// digit has to begin gently: a step where the owner changes shows as a ragged
// line along the triangles.
import assert from 'node:assert/strict'
import { Hands, models } from './hand-fixture.mjs'

const names = ['palm', 'thumb', 'index', 'middle', 'ring', 'pinky']
const hands = new Hands(models[0])
for (const [side, mesh] of Object.entries({
  fretting: hands.left,
  picking: hands.right,
})) {
  const { digitId, coverage, anatomy } = mesh.geometry.attributes
  const index = mesh.geometry.index.array
  const painted = {
    'the line between fingers': (i) => coverage.getZ(i),
    'the folds of the thumb': (i) =>
      digitId.getX(i) === 1 ? anatomy.getW(i) : 0,
  }
  for (const [what, value] of Object.entries(painted)) {
    let steepest = 0,
      where = '',
      borders = 0,
      most = 0
    for (let k = 0; k < index.length; k++) {
      const a = index[k],
        b = index[k % 3 === 2 ? k - 2 : k + 1]
      most = Math.max(most, value(a))
      const owners = [digitId.getX(a), digitId.getX(b)]
      if (owners[0] === owners[1]) continue
      borders++
      const step = Math.abs(value(a) - value(b))
      if (step > steepest)
        [steepest, where] = [step, owners.map((o) => names[o]).join(' to ')]
    }
    console.log(side, what, 'steps by', steepest.toFixed(2), where)
    assert(borders > 1000, 'no borders found')
    assert(most > 0.7, `${what} is not painted at all`)
    assert(steepest < 0.2, `${side}: ${what} begins with a step, ${where}`)
  }
}
console.log('PASS')
