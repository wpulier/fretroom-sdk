// The skin the player draws against the same hand posed inside Blender.
// npm run hands:export writes skin-reference.json from the saved master, with
// Blender's own bones, drivers and shape keys. Angles in, millimetres out.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import * as T from 'three/webgpu'
import { MeshBVH } from 'three-mesh-bvh'
import './hand-fixture.mjs'
const { anatomy, forearm } = await import('../src/hands/bind.ts')
const { frame, pose } = await import('../src/hands/joints.ts')
const { flexes, cage, place, carry } = await import('../src/hands/flesh.ts')
const { master } = await import('../src/hands/master.ts')
const rad = T.MathUtils.degToRad
const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
const read = (path) => readFileSync(new URL(path, import.meta.url))
const hand = anatomy()

// At rest no digit's skin may cross itself. A sculpt that folds the skin at the
// edge of a nail shows as a dark seam, and every later test of the hand trips
// over it. Triangles that share a corner may touch.
function crossings(digit) {
  const { id, index, p } = hand
  // The digit whose bone holds a vertex most, thumb 0 to little finger 4.
  const owner = (v) => Math.floor((id[4 * v] - 2) / 3)
  const faces = []
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.slice(i, i + 3)
    if ((owner(b) === owner(c) ? owner(b) : owner(a)) === digit)
      faces.push(a, b, c)
  }
  assert.ok(faces.length > 3000, digits[digit] + ' has skin to test')
  const skin = new T.BufferGeometry()
    .setAttribute('position', new T.BufferAttribute(Float32Array.from(p), 3))
    .setIndex(faces)
  const tree = new MeshBVH(skin, { maxLeafSize: 4 })
  const corners = skin.index.array, // the tree puts the triangles in its own order
    line = new T.Line3(),
    found = []
  tree.bvhcast(tree, new T.Matrix4(), {
    intersectsTriangles(one, other, i, j) {
      if (i >= j) return false
      const near = corners.subarray(3 * i, 3 * i + 3)
      if (corners.subarray(3 * j, 3 * j + 3).some((v) => near.includes(v)))
        return false
      if (
        one.intersectsTriangle(other, line, true) &&
        line.distanceSq() > 1e-10
      )
        found.push(
          line
            .getCenter(new T.Vector3())
            .toArray()
            .map((v) => +v.toFixed(1)),
        )
      return false
    },
  })
  return found
}
const crossed = digits.flatMap((name, i) => {
  const found = crossings(i)
  return found.length ? [`${name} ${found.length}, first at ${found[0]}`] : []
})
assert.equal(
  crossed.length,
  0,
  'skin crosses itself at rest: ' + crossed.join('; '),
)

const { source, vertices, poses } = JSON.parse(read('skin-reference.json'))
assert.equal(
  source,
  createHash('sha256')
    .update(read('../authoring/art/hand.blend'))
    .digest('hex'),
  'skin-reference.json is from another hand. Run npm run hands:export',
)
function bonesFor(angles, palm = new T.Matrix4()) {
  const bones = [palm.clone(), palm.clone()]
  digits.forEach((d, i) => {
    const [a, b] = angles[d]
    const base = i
      ? { flex: rad(a[0]), side: rad(a[1]) }
      : { along: new T.Vector3(...a[0]).normalize(), twist: rad(a[1]) }
    bones.push(
      ...pose(i, { base, bend: b.map(rad) }).bones.map((m) =>
        palm.clone().multiply(m),
      ),
    )
  })
  return bones
}
const moved = new T.Matrix4()
  .makeRotationFromEuler(new T.Euler(0.4, -1.1, 2))
  .scale(new T.Vector3(1, 1, -1))
  .setPosition(30, 70, 540)
// The nails get their curve after Blender. Without it the skin is Blender's.
const curved = new Float32Array(3 * master().cage.n)
master().nails.at.forEach((v, i) =>
  curved.set(master().nails.by.slice(3 * i, 3 * i + 3), 3 * v),
)
assert(curved.some(Boolean), 'the nails have no curve')
const giveBack = () =>
  master().nails.lost.at.forEach((v, i) => {
    for (let c = 0; c < 3; c++)
      hand.p[3 * v + c] -= master().nails.lost.by[3 * i + c]
  })
const drawn = hand.p.slice()
giveBack()
let worst = 0
for (const { pose: angles, points } of poses)
  for (const palm of [new T.Matrix4(), moved]) {
    const bones = bonesFor(angles, palm)
    const offsets = cage(flexes(bones)).map((far, i) => far - curved[i])
    const at = new T.Vector3()
    vertices.forEach((v, i) => {
      place(hand, bones, offsets, v, at)
      worst = Math.max(
        worst,
        at.distanceTo(new T.Vector3(...points[i]).applyMatrix4(palm)),
      )
    })
  }
assert.ok(
  worst < 0.005,
  `skin is ${worst.toFixed(4)} mm from the Blender master`,
)
hand.p.set(drawn)

// Whole CPU meshes must agree with the patch path used for contacts. Ask
// the latter for every vertex in reverse order, including under the sleeve.
const reverse = Uint16Array.from({ length: hand.n }, (_, i) => hand.n - i - 1)
for (const mirror of [1, -1]) {
  const arm = forearm(254, mirror === 1 ? 0.8 : undefined)
  for (const { pose: angles } of [poses[0], poses.at(-1)]) {
    const bones = bonesFor(angles, moved)
    const offsets = cage(flexes(bones))
    const skin = (only) => {
      const to = new Float32Array(3 * hand.n)
      const shading = new Float32Array(8 * hand.n)
      carry(bones, offsets, arm, to, mirror, shading, only)
      return [to, shading]
    }
    const sparse = skin(reverse)
    skin().forEach((array, i) => {
      const wrong = array.findIndex((x, j) => x !== sparse[i][j])
      assert.equal(wrong, -1, 'Whole skin differs at buffer ' + i + ', offset ' + wrong)
    })
  }
}
// Skin never tears: neighbours stay neighbours, in poses nobody fitted.
let seed = 5
const random = (low, high) => {
  seed = (seed * 16807) % 2147483647
  return low + ((high - low) * seed) / 2147483647
}
let stretch = 0
for (let k = 0; k < 40; k++) {
  const angles = Object.fromEntries(
    digits.slice(1).map((d) => {
      const pip = random(0, 100)
      return [
        d,
        [
          [random(-10, 80), random(-12, 12)],
          [pip, pip * 0.6],
        ],
      ]
    }),
  )
  angles.thumb = [
    [[0.84, random(-0.55, -0.3), random(-0.5, -0.1)], random(-15, 15)],
    [random(-5, 35), random(-15, 45)],
  ]
  const bones = bonesFor(angles)
  const offsets = cage(flexes(bones))
  const a = new T.Vector3(),
    b = new T.Vector3(),
    p = (i) => new T.Vector3().fromArray(hand.p, 3 * i)
  for (let i = 0; i < hand.index.length; i += 57) {
    const [u, v] = [hand.index[i], hand.index[i - (i % 3) + ((i + 1) % 3)]]
    place(hand, bones, offsets, u, a)
    place(hand, bones, offsets, v, b)
    stretch = Math.max(stretch, a.distanceTo(b) - p(u).distanceTo(p(v)))
  }
}
assert.ok(stretch < 2, `an edge grows by ${stretch.toFixed(2)} mm`)

// The back of a bent knuckle is a dome, at the middle joint and at the base. Skin pulled tight over the bone
// leaves a flat between two corners. Walk the skin along the back of the finger
// in the plane it bends in, and find where it turns fastest, in degrees per mm.
function sharpest(i, joint, bend) {
  const angles = {
    thumb: [
      [[0.84, -0.42, -0.3], 0],
      [10, 10],
    ],
  }
  for (const d of digits.slice(1))
    angles[d] = [
      [joint ? 0 : bend, 0],
      [joint ? bend : 40, 20],
    ]
  const bones = bonesFor(angles),
    offsets = cage(flexes(bones))
  const { hinge } = frame(i),
    r = hand.rest[i]
  const along = r[joint + 1]
    .clone()
    .sub(r[Math.max(0, joint - 1)])
    .normalize()
  const pad = hinge[joint].clone().cross(along).normalize()
  const side = along.clone().cross(pad)
  const strip = []
  for (let v = 0; v < hand.n; v++) {
    const digit = Math.floor((hand.id[4 * v] - 2) / 3)
    if (digit !== i && (joint || digit >= 0)) continue
    const from = new T.Vector3().fromArray(hand.p, 3 * v).sub(r[joint])
    if (from.dot(pad) > -2 || Math.abs(from.dot(side)) > 1.6) continue
    if (Math.abs(from.dot(along)) > 16) continue
    const at = new T.Vector3()
    place(hand, bones, offsets, v, at)
    strip.push([from.dot(along), at])
  }
  assert.ok(strip.length > 60, digits[i] + ' has skin over its joints')
  // One point each half millimetre, then the way the skin heads between them.
  const line = Array.from({ length: 49 }, (_, k) => {
    const sum = new T.Vector3()
    let all = 0
    for (const [s, at] of strip) {
      const near = Math.exp(-(((s - (k - 24) / 2) / 0.7) ** 2))
      all += near
      sum.addScaledVector(at, near)
    }
    return sum.divideScalar(all)
  })
  const steps = line.slice(1).map((q, k) => q.clone().sub(line[k]))
  const heading = steps.map((q) =>
    T.MathUtils.radToDeg(Math.atan2(q.dot(pad), q.dot(along))),
  )
  let most = 0
  for (let k = 0; k + 4 < steps.length; k++) {
    const run = steps.slice(k, k + 4).reduce((sum, q) => sum + q.length(), 0)
    most = Math.max(most, Math.abs(heading[k + 4] - heading[k]) / run)
  }
  return most
}
const bends = [
  [0, 30],
  [0, 45],
  [0, 60],
  [1, 60],
  [1, 80],
  [1, 100],
]
const knuckles = [1, 2, 3, 4].flatMap((i) =>
  bends.map(([joint, bend]) => ({
    turn: sharpest(i, joint, bend),
    where: `${digits[i]} ${joint ? 'middle joint' : 'knuckle'} at ${bend} degrees`,
  })),
)

const { turn: corner, where } = knuckles.sort((a, b) => b.turn - a.turn)[0]
assert.ok(
  corner < 8.5,
  `a corner on the ${where}: ${corner.toFixed(1)} degrees per mm`,
)

// The web between thumb and index is one smooth fold when the thumb closes for a
// pluck. Small ridges there pinch into a ragged pocket. Compare the way the two
// triangles at each edge face.
const plucking = {
  thumb: [
    [[0.84, -0.48, -0.42], 0],
    [14, -9],
  ],
}
for (const d of digits.slice(1))
  plucking[d] = [
    [30, 0],
    [45, 25],
  ]
const posed = bonesFor(plucking),
  swell = cage(flexes(posed))
const between = hand.rest[0][1].clone().add(hand.rest[1][0]).divideScalar(2)
const web = new Map()
for (let i = 0; i < hand.index.length; i += 3) {
  const face = [...hand.index.slice(i, i + 3)]
  if (
    face.some(
      (v) => new T.Vector3().fromArray(hand.p, 3 * v).distanceTo(between) > 15,
    )
  )
    continue
  const [a, b, c] = face.map((v) => {
    const at = new T.Vector3()
    place(hand, posed, swell, v, at)
    return at
  })
  const normal = b.sub(a).cross(c.sub(a)).normalize()
  face.forEach((v, k) => {
    const edge = [v, face[(k + 1) % 3]].sort((p, q) => p - q).join()
    web.set(edge, [...(web.get(edge) ?? []), normal])
  })
}
const folds = [...web.values()].flatMap((n) =>
  n[1] ? [T.MathUtils.radToDeg(n[0].angleTo(n[1]))] : [],
)
folds.sort((a, b) => b - a)
assert.ok(folds.length > 1000, 'the web has skin to test')
const ridge = folds[Math.floor(folds.length / 100)]
assert.ok(
  ridge < 16,
  `the web beside the thumb is ridged: ${ridge.toFixed(1)} degrees between neighbours`,
)
console.log(
  `PASS skin: nothing crosses at rest, ${worst.toFixed(4)} mm from the Blender master, edges grow at most ${stretch.toFixed(2)} mm, knuckles turn at most ${corner.toFixed(1)} degrees per mm, the web folds ${ridge.toFixed(1)} degrees between neighbours`,
)
