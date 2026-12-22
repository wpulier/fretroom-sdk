import * as T from 'three/webgpu'
import type { DigitPose } from '../performance.ts'

// Right hand, millimetres. The palm and opposing digits travel with
// the blade. Curl is cumulative about each finger’s own flexion plane.
// The open and closed grips share one set of joint lengths.
const mount = new T.Quaternion(
  0.208444618,
  0.567996044,
  -0.099852188,
  0.789911942,
)
const palm = [
  new T.Vector3(0.756018, 0.174547, -0.630849),
  new T.Vector3(0.649121, -0.323819, 0.688319),
  new T.Vector3(0.084136, 0.929879, 0.358115),
]
const origin = new T.Vector3(16.761322, 54.435698, 50.340869)
const heads = [
  new T.Vector3(-38.567498, 39.521538, 67.68986),
  new T.Vector3(2.293685, 62.900686, 34.55222),
  new T.Vector3(16.280474, 56.619274, 50.36878),
  new T.Vector3(24.415482, 45.65506, 66.595229),
  new T.Vector3(29.362484, 33.129268, 78.410545),
]
const thumb = [
  new T.Vector3(18.44729, -11.58751, -31.135635),
  new T.Vector3(14.21892, -8.48135, -20.42444),
  new T.Vector3(10.28, -3.38, -19.87),
]
// MCP, PIP, DIP, lateral spread and flexion plane in degrees.
// Order follows the metacarpals from index to little finger.
const flex = [
  [39.7077, 59.5932, 31.9782, -0.8832, -6.3042],
  [21.8968, 62.9946, 39.6934, 1.85, 10.4],
  [11.602, 67.6852, 39.5648, 3.4, 20.2],
  [7.4794, 46.3088, 30.9612, -1.7623, 28.4689],
]
const twist = [19, 17, -10, -10, -7]
const openFingers = [
  [5, 17, 3, -8],
  [5, 20, 7, 1],
  [2, 22, 10, 13],
]
// A held pick leaves the middle finger poised to pluck, while the
// ring and little finger hang progressively farther below the blade.
// Each row describes a rest pose and the extra reach for a nearby note.
const hybridFingers = [
  [
    [17, 50, 30, 1],
    [-2, -4, -2, 0],
  ],
  [
    [13, 35, 16, 7],
    [-2, -5, -3, 0],
  ],
  [
    [6, 29, 14, 15],
    [-3, -5, -2, 3],
  ],
]
const degree = Math.PI / 180
export function mountBlade(turn: T.Quaternion, lean: number, openness = 0) {
  return turn
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), lean))
    .multiply(new T.Quaternion().setFromAxisAngle(palm[0], -0.404 * openness))
    .multiply(mount)
}
export function holdPick(
  tip: T.Vector3,
  rotation: T.Quaternion,
  openness = 0,
  custom = false,
) {
  const q = rotation.clone().multiply(mount.clone().invert())
  // Rotate around the blade normal to keep the heel clear when
  // an authored edge angle points the wrist into the bridge.
  const normal = new T.Vector3(0, 0, 1).applyQuaternion(rotation)
  const heel = new T.Vector3(-58, 25, 133).applyQuaternion(q)
  const angle = T.MathUtils.clamp((34 - heel.y) / 118, 0, 0.4)
  if (custom && angle && normal.x > 0)
    q.premultiply(new T.Quaternion().setFromAxisAngle(normal, -angle))
  const [forward, across, back] = palm.map((v) => v.clone().applyQuaternion(q))
  // The fulcrum sits back from the tip on the midline of the pick.
  const fulcrum = new T.Vector3(1.42, -2.05, 0)
    .applyQuaternion(rotation)
    .add(tip)
  const position = origin.clone().applyQuaternion(q).add(fulcrum)
  const base = heads.map((v) => v.clone().applyQuaternion(q).add(fulcrum))
  // Bring the pads into opposition along the two faces of the pick.
  // The contact pass flattens only the patch that bears on the blade.
  function oppose(path: T.Vector3[], amount: number) {
    const from = path[0],
      direction = path[3].clone().sub(from)
    const toward = direction.clone().addScaledVector(normal, amount)
    const roll = new T.Quaternion().setFromUnitVectors(
      direction.normalize(),
      toward.normalize(),
    )
    for (let i = 1; i < path.length; i++)
      path[i].sub(from).applyQuaternion(roll).add(from)
    return path
  }
  return {
    position,
    forward,
    across,
    back,
    twist,
    base,
    pose(
      i: number,
      lengths: number[],
      { spread, curl }: DigitPose,
      motion?: {
        mcp: number
        pip: number
        dip: number
        spread: number
        ready: number
      },
      hybrid = false,
    ) {
      const chain = [base[i]]
      if (i === 0) {
        for (let j = 0; j < 3; j++)
          chain.push(
            thumb[j]
              .clone()
              .applyQuaternion(q)
              .setLength(lengths[j])
              .add(chain[j]),
          )
        return oppose(chain, 3.68)
      }
      const [mcp, pip, dip, fan, slope] = flex[i - 1]
      const relaxed = openFingers[i - 2]
      const mix = (value: number, j: number) => {
        if (i === 1) return value
        if (hybrid) {
          const [rest, reach] = hybridFingers[i - 2]
          value = rest[j] + reach[j] * (motion?.ready ?? 0)
        }
        return T.MathUtils.lerp(value, relaxed[j], openness)
      }
      const avoid =
        i > 1 && curl
          ? T.MathUtils.clamp((curl[1] - 64) / 16, 0, 1) * (i === 2 ? 5 : 3)
          : 0
      const angle =
        ((spread ?? mix(fan, 3) + (motion?.spread ?? 0)) + avoid) * degree
      const axis = forward
        .clone()
        .multiplyScalar(Math.cos(angle))
        .addScaledVector(across, Math.sin(angle))
      // The little and ring fingers converge toward the scaphoid in flexion.
      // Their planes open as the hand extends.
      const bends = curl ?? [
        mix(mcp, 0) + (motion?.mcp ?? 0),
        mix(pip, 1) + (motion?.pip ?? 0),
        mix(dip, 2) + (motion?.dip ?? 0),
      ]
      const cup = T.MathUtils.clamp((bends[1] - 10) / 53, 0, 1)
      const plane = back.clone().applyAxisAngle(axis, slope * degree * cup)
      let arc = 0
      for (let j = 0; j < 3; j++) {
        arc += degree * bends[j]
        chain.push(
          chain[j]
            .clone()
            .addScaledVector(axis, lengths[j] * Math.cos(arc))
            .addScaledVector(plane, -lengths[j] * Math.sin(arc)),
        )
      }
      return i === 1 && !curl && spread === undefined
        ? oppose(chain, -0.5)
        : chain
    },
  }
}
