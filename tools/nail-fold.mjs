// The skin between the end joint and the nail. Bending the joint draws it tight, so
// the back of the finger runs down to the nail in a line, the fold over the root of
// the nail lies flat, and the sides run on without a step. Left as thick as on a
// straight finger it stands over the nail like a hood.
//   LOOSE=1 leaves the skin as the stored shapes have it, which must fail.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import './hand-fixture.mjs'
const { anatomy } = await import('../src/hands/bind.ts')
const { frame, pose } = await import('../src/hands/joints.ts')
const { flexes, cage, place, tighten } = await import('../src/hands/flesh.ts')
const rad = T.MathUtils.degToRad
const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
const hand = anatomy()
const owner = (v) => Math.floor((hand.id[4 * v] - 2) / 3)
function bonesFor(end) {
  const bones = [new T.Matrix4(), new T.Matrix4()]
  digits.forEach((_, i) =>
    bones.push(
      ...pose(i, {
        base: i
          ? { flex: rad(30), side: 0 }
          : { along: new T.Vector3(0.84, -0.42, -0.3).normalize(), twist: 0 },
        bend: [i ? 60 : 10, end].map(rad),
      }).bones,
    ),
  )
  return bones
}
// Every vertex of a digit seen from its last bone: how far along it from the joint,
// how far around it from the back, and how far out.
function around(i, end, drawn = !process.env.LOOSE) {
  const bones = bonesFor(end),
    phi = flexes(bones),
    offsets = cage(phi)
  if (drawn) tighten(phi, offsets)
  const r = hand.rest[i]
  const axis = r[3].clone().sub(r[2]).normalize()
  const pad = frame(i).hinge[2].clone().cross(axis).normalize()
  const side = axis.clone().cross(pad)
  const inverse = bones[4 + 3 * i].clone().invert()
  const at = new T.Vector3()
  const out = []
  for (let v = 0; v < hand.n; v++) {
    if (owner(v) !== i) continue
    place(hand, bones, offsets, v, at)
    at.applyMatrix4(inverse).sub(r[2])
    const high = -at.dot(pad),
      wide = at.dot(side)
    out.push({
      v,
      at: at.clone(),
      x: at.dot(axis),
      turn: T.MathUtils.radToDeg(Math.atan2(wide, high)),
      out: Math.hypot(wide, high),
      nail: hand.nail[v],
    })
  }
  return out
}
// How far out the skin lies at a place, averaged over half a millimetre.
function near(skin, x, turn) {
  let sum = 0,
    all = 0
  for (const q of skin) {
    if (Math.abs(q.x - x) > 1.6 || Math.abs(q.turn - turn) > 24) continue
    const w = Math.exp(-(((q.x - x) / 0.5) ** 2) - ((q.turn - turn) / 8) ** 2)
    sum += w * q.out
    all += w
  }
  return sum / all
}
const say = [],
  wrong = []
let moved = 0
digits.forEach((name, i) => {
  const straight = around(i, 0)
  const plate = straight.filter((q) => q.nail > 200)
  const root = Math.min(...plate.map((q) => q.x))
  const turns = plate.filter((q) => q.x < root + 3).map((q) => q.turn)
  const [left, right] = [Math.min(...turns), Math.max(...turns)]
  const hoods = [],
    steps = []
  // The fold: how high the skin in the last two millimetres stands over the root.
  const lip = (skin) => {
    let sum = 0
    for (let k = 1; k < 8; k++) {
      const turn = left + ((right - left) * k) / 8
      let high = 0
      for (let x = root - 2; x < root; x += 0.25)
        high = Math.max(high, near(skin, x, turn))
      sum +=
        high -
        near(
          skin.filter((q) => q.nail > 200),
          root + 0.4,
          turn,
        )
    }
    return sum / 7
  }
  const lips = [0, 20, 40, 60].map((end) => lip(around(i, end)))
  for (const end of [40, 50, 60]) {
    const skin = around(i, end)
    // The hood: how far the skin stands above a line from the joint to the root.
    let hood = 0
    for (let k = 1; k < 8; k++) {
      const turn = left + ((right - left) * k) / 8
      const from = near(skin, 3, turn),
        to = near(
          skin.filter((q) => q.nail > 200),
          root + 0.4,
          turn,
        )
      for (let x = 4; x < root - 0.4; x += 0.5)
        hood = Math.max(
          hood,
          near(skin, x, turn) - from - ((to - from) * (x - 3)) / (root - 3),
        )
    }
    // The outline seen from the side and a little behind: its steepest fall over a
    // millimetre and a half, against the fall over the whole way.
    let step = 0
    for (const turn of [left - 25, left - 10, right + 10, right + 25])
      for (let x = 3; x < root; x += 0.5) {
        const fall = near(skin, x, turn) - near(skin, x + 1.5, turn)
        const whole = near(skin, 3, turn) - near(skin, root + 1.5, turn)
        step = Math.max(step, fall / 1.5 - whole / (root - 1.5))
      }
    hoods.push(hood)
    steps.push(step)
    // What touches a string stays where it was: the pad, and the whole tip from
    // three millimetres past the root of the nail.
    const loose = around(i, end, false)
    skin.forEach((q, k) => {
      const was = loose[k]
      if (was.x > root + 3 || (was.x > 8 && Math.abs(was.turn) > 125))
        moved = Math.max(moved, q.at.distanceTo(was.at))
    })
  }
  say.push(
    `${name} ${hoods.map((h) => h.toFixed(2)).join(' ')} | ${steps.map((h) => h.toFixed(2)).join(' ')} | ${lips.map((h) => h.toFixed(2)).join(' ')}`,
  )
  wrong.push({
    name,
    hood: Math.max(...hoods),
    step: Math.max(...steps),
    rise: lips[3] - lips[0],
  })
})
if (process.env.SAY)
  console.log(say.join('\n'), '\npads moved', moved.toFixed(4))
const [hood] = wrong.toSorted((a, b) => b.hood - a.hood),
  [step] = wrong.toSorted((a, b) => b.step - a.step)
const [rise] = wrong.toSorted((a, b) => b.rise - a.rise)
assert.ok(
  hood.hood < 0.6,
  `the skin stands ${hood.hood.toFixed(2)} mm over the root of the ${hood.name} nail`,
)
assert.ok(
  step.step < 0.25,
  `the side of the ${step.name} steps in by ${step.step.toFixed(2)} mm in a millimetre`,
)
assert.ok(
  rise.rise < -0.03,
  `bending the ${rise.name} changes the fold over its nail by ${rise.rise.toFixed(2)} mm, and it should lie flatter`,
)
assert.ok(moved < 0.001, `the pads move ${moved.toFixed(3)} mm`)
console.log(
  `PASS nail fold: with the end joint bent 40 to 60 degrees the skin stands at most ${hood.hood.toFixed(2)} mm over the line to the nail, the sides fall at most ${step.step.toFixed(2)} mm in a millimetre faster than on the whole way, pads stay where they were`,
)
