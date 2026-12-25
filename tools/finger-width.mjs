// A bent finger shows its bones: it is a little narrower between the joints than when
// it is straight. A little. Two shapes that each take some of its side away once made
// it look like a dumbbell, so here is how much of its width it may lose.
//   Both hands as they are drawn, over all songs, and the same hands with their
//   fingers straight. LIMIT=0.05 must fail.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { Hands, phrase, models, shard } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const { anatomy } = await import('../src/hands/bind.ts')
const { rig } = await import('../src/hands/assets/rig.ts')
const { perform } = await import('../src/hands.ts')
const { deform } = await import('../src/hands/deform.ts')
const { flexes } = await import('../src/hands/flesh.ts')
const limit = Number(process.env.LIMIT ?? 0.13)
const names = ['thumb', 'index', 'middle', 'ring', 'pinky']
const { p, id, rest, n } = anatomy()
// Slices across the middle bone, away from both joints, where the skin follows that
// bone alone. Of each the skin, and which way is across.
const places = [0.25, 0.35, 0.45, 0.55, 0.65, 0.75]
const at = new T.Vector3()
const fingers = [1, 2, 3, 4].map((i) => {
  const [, from, to] = rest[i]
  const axis = to.clone().sub(from),
    long = axis.length()
  axis.normalize()
  const across = new T.Vector3(...rig.hinge[i][1]).normalize()
  const slices = places.map((f) => {
    const own = []
    for (let v = 0; v < n; v++) {
      if (Math.floor((id[4 * v] - 2) / 3) !== i) continue
      at.fromArray(p, 3 * v).sub(from)
      if (Math.abs(at.dot(axis) - f * long) < 0.8) own.push(v)
    }
    assert(own.length > 20, `${names[i]}: too little skin at ${f}`)
    return own
  })
  return { i, across, slices }
})
const wide = (skin, own, across) => {
  let low = Infinity,
    high = -Infinity
  for (const v of own) {
    const s = at.fromArray(skin, 3 * v).dot(across)
    low = Math.min(low, s)
    high = Math.max(high, s)
  }
  return high - low
}
const straight = fingers.map(({ slices, across }) =>
  slices.map((own) => wide(p, own, across)),
)
// The skin of every other digit and of the palm, thinned out. What lies against a
// finger squeezes it, and that is not what bending does to it. The skin of two
// fingers side by side is drawn some 1.8 mm apart.
const beside = 2.5
const others = fingers.map(({ i }) => {
  const list = []
  for (let v = 0; v < n; v += 3) {
    const digit = Math.floor((id[4 * v] - 2) / 3)
    if (digit !== i) list.push(v)
  }
  return list
})
function touched(skin, own, rest) {
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (const v of own)
    for (let c = 0; c < 3; c++) {
      low[c] = Math.min(low[c], skin[3 * v + c])
      high[c] = Math.max(high[c], skin[3 * v + c])
    }
  const close = rest.filter((v) =>
    [0, 1, 2].every(
      (c) =>
        skin[3 * v + c] > low[c] - beside && skin[3 * v + c] < high[c] + beside,
    ),
  )
  return own.some((v) =>
    close.some(
      (w) =>
        Math.hypot(
          skin[3 * v] - skin[3 * w],
          skin[3 * v + 1] - skin[3 * w + 1],
          skin[3 * v + 2] - skin[3 * w + 2],
        ) < beside,
    ),
  )
}
const back = new T.Matrix4()
const slim = new Float32Array(3 * n)
const seen = {}
for (const spec of models) {
  const hands = new Hands()
  for (const { id: song, cues } of shard(songs)) {
    const end = Math.max(...cues.map((cue) => cue.at)),
      when = phrase(spec, cues)
    for (let k = 0; k < 8; k++) {
      const t = 300 + ((end - 600) * (k + 0.37)) / 8
      const { o, rows } = when(t)
      const both = { ...o, hands: 'both', strokes: [], damping: [] }
      const { fret, right } = perform({ ...o, hands: 'both' }, rows, 'both')
      for (const [hand, mesh, pose] of [
        ['fretting', hands.left, fret],
        ['picking', hands.right, right],
      ]) {
        // Without strings under it.
        deform(
          mesh,
          pose,
          hand === 'picking',
          both,
          hand === 'picking' ? rows : [],
          undefined,
          true,
        )
        const skin = mesh.geometry.attributes.position.array
        const phi = flexes(pose.bones)
        fingers.forEach(({ i, across, slices }, f) => {
          const bend = 70 * phi[10 * i - 5]
          if (bend < 40) return
          back.copy(pose.bones[3 * i + 3]).invert()
          slices.forEach((own, s) => {
            // The picking hand is stored as its mirror image.
            for (const v of own)
              at.fromArray(skin, 3 * v)
                .multiply(mesh.scale)
                .applyMatrix4(back)
                .toArray(slim, 3 * v)
            const lost = 1 - wide(slim, own, across) / straight[f][s]
            const where = `${spec.id}, ${song} at ${Math.round(t)} ms, bent by ${Math.round(bend)} degrees, ${places[s]} along the bone`
            ;(seen[`${hand} ${names[i]}`] ??= { free: [], pressed: [] })[
              touched(skin, own, others[f]) ? 'pressed' : 'free'
            ].push({ lost, where })
          })
        })
      }
    }
  }
}
const most = (list) =>
  list.reduce((a, b) => (b.lost > a.lost ? b : a), {
    lost: 0,
    where: 'nowhere',
  })
const share = (x) => (100 * x).toFixed(1) + ' %'
const wrong = []
for (const hand of ['fretting', 'picking'])
  for (const { i } of fingers) {
    const name = `${hand} ${names[i]}`
    const { free = [], pressed = [] } = seen[name] ?? {}
    const { lost, where } = most(free)
    console.log(
      `${name}: ${share(lost)} narrower at most (${where}), ${free.length} places; with something against it ${share(most(pressed).lost)}, ${pressed.length} places`,
    )
    if (free.length < 20) wrong.push(name + ' was hardly measured')
    if (lost > limit) wrong.push(`${name} loses ${share(lost)} of its width`)
  }
assert.deepEqual(wrong, [])
console.log('PASS')
