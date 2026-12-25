// Read a posed hand the way a clinician would: is each digit seated in its
// socket, and what is every joint doing about its own axes? Angles come from
// the rendered bone matrices, so a joint that rolls out of its hinge plane is
// reported even if the joint positions look plausible.
import * as T from 'three/webgpu'
const { anatomy } = await import('../src/hands/bind.ts')
const { rig } = await import('../src/hands/assets/rig.ts')
export const digits = ['thumb', 'index', 'middle', 'ring', 'pinky']
const deg = T.MathUtils.radToDeg
const vec = (p) => new T.Vector3(...p)

// Published ranges in degrees. `typical` is the mean active range and `max`
// the widest individual in the sample. Automatic poses must stay inside max.
export const table = {
  socket: { max: 0.5, source: 'A joint cannot leave its socket (mm)' },
  // Direction of the thumb metacarpal in the palm, as a cone. 1 is its edge.
  // Radial is in the plane of the palm. Palmar rises out of it. The joint
  // cannot reach both of its separate extremes at once.
  cmcCone: {
    max: 1,
    centre: [22, 30],
    reach: [45, 36],
    source:
      'Radial abduction 62.9 ± 4.3 (53–71), palmar 61.2 ± 4.4 (50–71), Barakat 2013, PMC3653006. Saddle arcs 53° and 42°, Cooney in PMC3940763. The cone joining them is provisional',
  },
  cmcTwist: {
    max: 30,
    source:
      'Provisional. Isolated axial arc 17°, Cooney in PMC3940763. Opposition couples more, PMC4574857',
  },
  thumbMcp: {
    min: -15,
    max: 70,
    source:
      'Flexion 60 ± 5.5 (43–70), extension 8.1 ± 4.4 (0–15), Barakat 2013',
  },
  thumbIp: {
    min: -45,
    max: 90,
    source: 'Flexion 88 ± 2.3 (80–90), extension 12 ± 9.2 (0–45), Barakat 2013',
  },
  // The hand against the forearm. Bends in two directions share one range, so a
  // folded wrist has little left to give sideways.
  wrist: {
    palm: 79,
    back: 59,
    thumb: 21,
    little: 38,
    source:
      'Ryu 1991, maximum motion of 40 normal wrists. Joining them as an ellipse is provisional',
  },
  mcp: { min: -30, max: 95, source: 'Provisional: usual finger MCP range' },
  mcpSide: { max: 25, source: 'Provisional: finger abduction at the knuckle' },
  mcpTwist: {
    max: 12,
    source: 'Provisional: a knuckle has no active roll, only passive play',
  },
  pip: { min: -8, max: 116, source: 'Existing finger-poses limit for flexion' },
  dip: { min: -12, max: 86, source: 'Existing finger-poses limit for flexion' },
  // An interphalangeal joint is a hinge. The allowance covers rounding in
  // the exported weights and the few degrees of passive play.
  hingeSide: { max: 3, source: 'Provisional: hinge with passive play' },
  hingeTwist: { max: 6, source: 'Provisional: hinge with passive play' },
  thumbMcpSide: { max: 10, source: 'Provisional: condylar play at the MCP' },
  thumbMcpTwist: { max: 12, source: 'Provisional: condylar play at the MCP' },
}

// Posture while a digit plays, from the footage. Angles were tracked in one
// camera view, so the bands are wider than the measured spread.
export const playing = {
  thumbMcp: {
    min: -10,
    max: 48,
    source: 'A slow-motion thumb clip: 14–36°, median 27. Seiji Igusa: -13–13°',
  },
  thumbIp: {
    min: -35,
    max: 14,
    source:
      'A slow-motion thumb clip: -20–4°, median -5. Seiji Igusa: median -28°',
  },
  pip: {
    min: 35,
    max: 92,
    source:
      'A slow-motion thumb clip: 47–86°, median 62. Seiji Igusa: median 42°',
  },
  dip: {
    min: 8,
    max: 56,
    source:
      'A slow-motion thumb clip: 11–49°, median 26. Seiji Igusa: median 23°',
  },
}

const rotation = (m) => {
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3()
  m.extractBasis(a, b, c)
  // Bones stretch along x and the picking hand is mirrored. Keep the
  // handedness, remove the scale.
  return new T.Matrix4().makeBasis(a.normalize(), b.normalize(), c.normalize())
}
let frames
// Hinge frames in bind space: along the bone, about the hinge, toward the pad.
export const hingeFrames = () =>
  (frames ??= anatomy().rest.map((chain, i) =>
    [0, 1, 2].map((j) => {
      const along = chain[j + 1].clone().sub(chain[j]).normalize()
      const flex = vec(rig.hinge[i][j])
      return { along, hinge: flex.clone().negate(), pad: flex.cross(along) }
    }),
  ))
function hinge(parent, child, dir, from, to, axis) {
  const inverse = rotation(parent).invert()
  const v = dir.clone().applyMatrix4(inverse).normalize()
  const flex = Math.atan2(v.dot(from.pad), v.dot(from.along))
  const side = Math.asin(T.MathUtils.clamp(v.dot(from.hinge), -1, 1))
  const q = new T.Quaternion().setFromRotationMatrix(
    inverse.clone().multiply(rotation(child)),
  )
  // A hinge may join bones that are not square to its axis. Take out its own
  // turn first. Whatever is left is motion the joint does not have.
  if (axis) {
    const n = axis.clone().multiplyScalar(vec([q.x, q.y, q.z]).dot(axis))
    q.premultiply(new T.Quaternion(n.x, n.y, n.z, q.w).normalize().invert())
    v.copy(to.along).applyQuaternion(q)
  }
  // Remove the swing to leave the roll about the child bone.
  const swing = new T.Quaternion().setFromUnitVectors(to.along, v)
  const left = swing.invert().multiply(q)
  let roll = 2 * Math.atan2(vec([left.x, left.y, left.z]).dot(to.along), left.w)
  if (roll > Math.PI) roll -= 2 * Math.PI
  if (roll < -Math.PI) roll += 2 * Math.PI
  return { flex: deg(flex), side: deg(side), twist: deg(roll) }
}
export function saddle(v) {
  return [
    deg(Math.atan2(-v.y, v.x)),
    deg(Math.asin(T.MathUtils.clamp(-v.z, -1, 1))),
  ]
}
function cone(v) {
  const { centre, reach } = table.cmcCone
  const at = saddle(v)
  return Math.hypot(...at.map((a, i) => (a - centre[i]) / reach[i]))
}
// The rest thumb is not perfectly straight. A hinge deviates only if it leaves
// that authored line.
let neutral
function offsets() {
  if (!neutral) {
    const bones = Array.from({ length: 17 }, () => new T.Matrix4())
    const fingers = Object.fromEntries(
      digits.map((d, i) => [d, anatomy().rest[i].map((p) => p.toArray())]),
    )
    neutral = absolute({ bones, report: { fingers } })
  }
  return neutral
}
export function measure(pose) {
  const result = absolute(pose),
    rest = offsets()
  for (const [digit, joints] of Object.entries(result))
    for (const key of Object.keys(joints))
      if (/Side$/.test(key) && key !== 'mcpSide')
        joints[key] -= rest[digit][key]
  return result
}
function absolute(pose) {
  const { rest } = anatomy()
  const frame = hingeFrames()
  const palm = pose.bones[0]
  const inverse = rotation(palm).invert()
  const result = {}
  for (const [i, name] of digits.entries()) {
    const p = pose.report.fingers[name].map(vec)
    const bone = (j) => pose.bones[2 + 3 * i + j]
    const dir = (j) => p[j + 1].clone().sub(p[j]).normalize()
    const socket = p[0].distanceTo(rest[i][0].clone().applyMatrix4(palm))
    const v = dir(0).applyMatrix4(inverse)
    // The knuckles follow the arch of the palm, so each has its own axis.
    const along = vec([1, 0, 0])
    const across = i
      ? frame[i][0].hinge
          .clone()
          .addScaledVector(along, -frame[i][0].hinge.x)
          .normalize()
      : vec([0, -1, 0])
    const body = { along, hinge: across, pad: along.clone().cross(across) }
    const base = hinge(palm, bone(0), dir(0), body, frame[i][0])
    // A joint bends about its own axis, starting from the bone before it.
    const joint = (j) => {
      const { hinge: axis } = frame[i][j]
      const along = frame[i][j - 1].along.clone()
      along.addScaledVector(axis, -along.dot(axis)).normalize()
      const pad = along.clone().cross(axis)
      return { along, pad, hinge: axis }
    }
    const a = hinge(
      bone(0),
      bone(1),
      dir(1),
      joint(1),
      frame[i][1],
      frame[i][1].hinge,
    )
    const b = hinge(
      bone(1),
      bone(2),
      dir(2),
      joint(2),
      frame[i][2],
      frame[i][2].hinge,
    )
    result[name] = i
      ? {
          socket,
          mcp: base.flex,
          mcpSide: base.side,
          mcpTwist: base.twist,
          pip: a.flex,
          pipSide: a.side,
          pipTwist: a.twist,
          dip: b.flex,
          dipSide: b.side,
          dipTwist: b.twist,
        }
      : {
          socket,
          cmcCone: cone(v),
          cmcTwist: base.twist,
          thumbMcp: a.flex,
          thumbMcpSide: a.side,
          thumbMcpTwist: a.twist,
          thumbIp: b.flex,
          ipSide: b.side,
          ipTwist: b.twist,
        }
  }
  return result
}
const rule = {
  pipSide: 'hingeSide',
  dipSide: 'hingeSide',
  ipSide: 'hingeSide',
  pipTwist: 'hingeTwist',
  dipTwist: 'hingeTwist',
  ipTwist: 'hingeTwist',
}
export function faults(angles, slack = 0.05) {
  const list = []
  for (const [digit, joints] of Object.entries(angles))
    for (const [key, value] of Object.entries(joints)) {
      const { min, max } = table[rule[key] ?? key]
      if (
        !Number.isFinite(value) ||
        value > max + slack ||
        value < (min ?? -max) - slack
      )
        list.push({ digit, joint: key, value })
    }
  return list
}
