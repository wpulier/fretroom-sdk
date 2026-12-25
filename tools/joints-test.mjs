// The digits as mechanisms, before any guitar is involved. A chain solved by
// joints.ts must stay in its socket, bend only at its hinges and reach any
// point the bones allow. Angles are read back by the independent gauge.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import './hand-fixture.mjs'
import { measure, faults, digits } from './anatomy-measure.mjs'
const { anatomy } = await import('../src/hands/bind.ts')
const { pose, reachFinger, reachThumb, limitSoft, underside, touch } =
  await import('../src/hands/joints.ts')
const deg = T.MathUtils.radToDeg,
  rad = T.MathUtils.degToRad
const { rest } = anatomy()
let seed = 11
const random = (low, high) => {
  seed = (seed * 16807) % 2147483647
  return low + ((high - low) * seed) / 2147483647
}
const near = (a, b, slack, label) =>
  assert.ok(Math.abs(a - b) <= slack, `${label}: ${a} is not ${b}`)
function read(i, joints) {
  const bones = Array.from({ length: 17 }, () => new T.Matrix4())
  const fingers = Object.fromEntries(
    digits.map((d, k) => [d, rest[k].map((p) => p.toArray())]),
  )
  const chain = pose(i, joints)
  chain.bones.forEach((m, j) => (bones[2 + 3 * i + j] = m))
  fingers[digits[i]] = chain.points.map((p) => p.toArray())
  return { chain, angles: measure({ bones, report: { fingers } })[digits[i]] }
}
// Forward: the angle asked for is the angle seen, and nothing else moves.
for (let i = 1; i < 5; i++) {
  const { angles } = read(i, {
    base: { flex: rad(31), side: rad(-7) },
    bend: [rad(52), rad(24)],
  })
  near(angles.mcp, 31, 0.01, 'knuckle flexion')
  near(angles.mcpSide, -7, 0.01, 'knuckle side')
  near(angles.pip, 52, 0.01, 'middle joint')
  near(angles.dip, 24, 0.01, 'end joint')
  for (const key of ['socket', 'pipSide', 'pipTwist', 'dipSide', 'dipTwist'])
    near(angles[key], 0, 1e-3, key)
}
// Inverse: random reachable points, every joint inside its range.
for (let i = 1; i < 5; i++)
  for (let k = 0; k < 200; k++) {
    const wanted = {
      base: { flex: rad(random(-5, 75)), side: rad(random(-11, 11)) },
      bend: [rad(random(12, 95)), 0],
    }
    wanted.bend[1] = wanted.bend[0] * 0.5
    const target = pose(i, wanted).points[3]
    const solved = reachFinger(i, target, 0.5)
    const { chain, angles } = read(i, solved)
    near(chain.points[3].distanceTo(target), 0, 1e-3, digits[i] + ' misses')
    near(angles.pip, deg(wanted.bend[0]), 0.05, 'one bend per distance')
    assert.deepEqual(faults({ [digits[i]]: angles }), [])
  }
for (let k = 0; k < 300; k++) {
  const target = pose(0, {
    base: reachThumb(
      new T.Vector3(random(-12, 8), random(-72, -50), random(-62, -38)),
      {
        ip: 0,
        twist: 0,
      },
    ).base,
    // A bent end joint shortens the thumb, so leave the first hinge some slack.
    bend: [rad(random(26, 58)), rad(random(-20, 10))],
  }).points[3]
  const ip = rad(random(-20, 10)),
    twist = rad(random(-18, 18))
  const solved = reachThumb(target, { ip, twist })
  const { chain, angles } = read(0, solved)
  near(chain.points[3].distanceTo(target), 0, 0.01, 'thumb misses')
  near(angles.socket, 0, 1e-6, 'thumb socket')
  near(angles.thumbIp, deg(ip), 0.3, 'end joint keeps its shape')
  near(angles.cmcTwist, deg(twist), 0.1, 'saddle roll')
  for (const key of ['thumbMcpSide', 'thumbMcpTwist', 'ipSide', 'ipTwist'])
    near(angles[key], 0, 0.01, key)
  // The middle joint of a bare thumb also gives sideways. Nothing else changes for it.
  const lift = rad(random(-8, 8))
  const lifted = read(0, reachThumb(target, { ip, twist, lift }))
  near(lifted.chain.points[3].distanceTo(target), 0, 0.01, 'lifted thumb')
  near(lifted.angles.socket, 0, 1e-6, 'lifted socket')
  near(Math.abs(lifted.angles.thumbMcpSide), Math.abs(deg(lift)), 0.1, 'lift')
  near(lifted.angles.thumbIp, deg(ip), 0.3, 'end joint of a lifted thumb')
  near(lifted.angles.ipSide, 0, 0.01, 'end joint stays a hinge')
}
// Too far away: stop short on the line of reach, straight but not snapped.
const beyond = new T.Vector3(140, -23, -20)
const straight = read(1, reachFinger(1, beyond, 0.5))
assert.ok(straight.angles.pip > 0 && straight.angles.pip < 14)
assert.ok(straight.chain.points[3].distanceTo(beyond) > 50)
// A soft limit has no corner: it is the identity well inside, never leaves
// the range, and its slope changes gradually.
near(limitSoft(0.2, -1, 1, 0.3), 0.2, 1e-12, 'inside')
let slope
for (let x = -4; x <= 4; x += 0.001) {
  const y = limitSoft(x, -1, 1, 0.3)
  assert.ok(y >= -1 && y <= 1)
  const next = (limitSoft(x + 0.001, -1, 1, 0.3) - y) / 0.001
  if (slope !== undefined) assert.ok(Math.abs(next - slope) < 0.01)
  slope = next
}
// Contact is the lowest skin on the pad, as each digit hangs over a string.
for (let i = 0; i < 5; i++)
  for (let k = 0; k < 20; k++) {
    const along = rest[i][3].clone().sub(rest[i][2]).normalize()
    const pad = i ? new T.Vector3(0, 0, -1) : new T.Vector3(0.18, 0.8, -0.57)
    pad.addScaledVector(along, -pad.dot(along)).normalize()
    const down = along.multiplyScalar(random(0.5, 0.9)).add(pad)
    down.x += random(-0.1, 0.1)
    down.y += random(-0.1, 0.1)
    const turn = new T.Matrix4().makeRotationFromQuaternion(
      new T.Quaternion().setFromUnitVectors(
        down.normalize(),
        new T.Vector3(0, -1, 0),
      ),
    )
    const low = underside(i, turn)
    const { p, id } = anatomy()
    let floor = Infinity
    for (let v = 0; v < p.length / 3; v++)
      if (id[4 * v] === 4 + 3 * i) {
        const q = new T.Vector3().fromArray(p, 3 * v)
        floor = Math.min(floor, q.sub(rest[i][3]).applyMatrix4(turn).y)
      }
    near(low.y, floor, 0.12, digits[i] + ' pad height')
  }
// Put the skin on a wire. The palm is mirrored as it is on the guitar, and the
// target moves in steps far smaller than the joints should notice.
const forward = new T.Vector3(0.87, -0.16, -0.47).normalize()
const back = new T.Vector3(0.09, 0.98, -0.19)
back.addScaledVector(forward, -back.dot(forward)).normalize()
const across = back.clone().cross(forward).negate()
const palm = new T.Matrix4()
  .makeBasis(forward, across, back)
  .setPosition(new T.Vector3(8, 64, 505))
for (let i = 0; i < 5; i++) {
  const mid = pose(
    i,
    i
      ? { base: { flex: 0.7, side: 0 }, bend: [1, 0.5] }
      : {
          base: {
            along: rest[0][1].clone().sub(rest[0][0]).normalize(),
            twist: 0,
          },
          bend: [0.62, -0.1],
        },
  )
  const start = mid.points[3]
    .applyMatrix4(palm)
    .add(underside(i, palm.clone().multiply(mid.bones[2])))
  let last, step
  for (let k = 0; k <= 200; k++) {
    const wire = start.clone()
    wire.x += k * 0.035 - 5
    const joints = touch(
      i,
      palm,
      wire,
      i ? { ratio: 0.5 } : { ip: -0.1, twist: 0 },
    )
    const m = palm.clone().multiply(pose(i, joints).bones[2])
    const low = underside(i, m).add(rest[i][3].clone().applyMatrix4(m))
    near(low.distanceTo(wire), 0, 0.12, digits[i] + ' pad on the wire')
    const now = [
      ...joints.bend,
      ...Object.values(joints.base).flatMap((v) => v.toArray?.() ?? v),
    ].map(deg)
    const next = last && now.map((v, n) => v - last[n])
    if (step)
      next.forEach((v, n) =>
        near(v, step[n], 0.25, digits[i] + ' moves evenly'),
      )
    step = next
    last = now
  }
}
console.log('Digits stay seated, hinged and exact over 1,100 reaches')
