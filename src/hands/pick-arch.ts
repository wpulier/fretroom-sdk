import * as T from 'three/webgpu'
import type { DigitPose } from '../performance.ts'
import type { Joints, Saddle } from './joints.ts'

// The blade's own frame, millimetres: Y from the tip to the grip and Z from
// the thumb to the index. `mount` turns the wrist's frame onto the blade.
const mount = new T.Quaternion(
  0.106646398,
  0.595562936,
  0.03883156,
  0.795250555,
)
const hinge = new T.Vector3(0.756018, 0.174547, -0.630849)
// Where the palm sits behind a held pick. The digits below then close on the
// two faces from their own sockets, with every joint inside its range. They hold it
// far back, so that the blunt end is buried and the point shows, and nearly upright,
// so that a viewer sees its edge between the pads and not its face.
const distal = new T.Vector3(0.89956, -0.20304, 0.38674).normalize()
const dorsal = new T.Vector3(0.22015, 0.97547, 0.00006)
dorsal.addScaledVector(distal, -dorsal.dot(distal)).normalize()
const palm = [distal, distal.clone().cross(dorsal), dorsal]
const origin = new T.Vector3(-12.962, 62.465, 16.218)
const degree = Math.PI / 180
const thumb: Joints<Saddle> = {
  base: {
    along: new T.Vector3(0.83028, -0.48048, -0.28243).normalize(),
    twist: 14 * degree,
  },
  bend: [29.74 * degree, -8 * degree],
}
// Knuckle, middle and end joints, then spread toward the little finger, in
// degrees. Order follows the metacarpals from index to little finger.
const flex = [
  [10.9, 90.3, 51.5, -11.6],
  [-13.4, 72.7, 43.6, 0.5],
  [-18.2, 73.3, 44, 6.1],
  [-20.3, 61, 35.9, 6.1],
]
// With nothing to play, they lie against each other in a loose fist behind the index.
// The big knuckles bend about as far as its own and lean the same way, so that the first
// links lie side by side without a hole between them. From the middle finger to the
// little one each is a step more open than the one before. Fingers that pluck beside the
// pick wait more open.
const loose = [
  [17, 86, 39, -1],
  [7, 76, 38, -9],
  [3, 64, 34, -10],
]
// One with a curl of its own is not part of that fist. It has this spread unless it gives
// another, for a straighter finger that leaned like these would lie on the next.
const beside = [0.6, 5, 13]
const ready = [
  [11, 71.1, 37.7, 2.8],
  [5.4, 64.3, 32.2, 5.4],
  [-8.4, 46.7, 21.6, 16],
]
const openFingers = [
  [-1.4, 18.4, 4.6, -10.5],
  [-5.7, 19.8, 8.2, 3.5],
  [-16, 19.8, 9.9, 19.3],
]
export function mountBlade(turn: T.Quaternion, lean: number, openness = 0) {
  return turn
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), lean))
    .multiply(new T.Quaternion().setFromAxisAngle(hinge, -0.404 * openness))
    .multiply(mount)
}
export function holdPick(
  tip: T.Vector3,
  rotation: T.Quaternion,
  openness = 0,
  custom = false,
) {
  const q = rotation.clone()
  // Rotate around the blade normal to keep the heel clear when
  // an authored edge angle points the wrist into the bridge.
  const normal = new T.Vector3(0, 0, 1).applyQuaternion(q)
  const heel = new T.Vector3(-58, 25, 133)
    .applyQuaternion(mount.clone().invert())
    .applyQuaternion(q)
  const angle = T.MathUtils.clamp((34 - heel.y) / 118, 0, 0.4)
  if (custom && angle && normal.x > 0)
    q.premultiply(new T.Quaternion().setFromAxisAngle(normal, -angle))
  const [forward, across, back] = palm.map((v) => v.clone().applyQuaternion(q))
  return {
    position: origin.clone().applyQuaternion(q).add(tip),
    tip,
    normal: new T.Vector3(0, 0, 1).applyQuaternion(q),
    forward,
    across,
    back,
    // Curl and spread are measured from a straight finger, which is also how
    // the rig was bound. A held pick fixes the first two digits.
    joints(
      i: number,
      { spread, curl }: DigitPose,
      motion?: { mcp: number; pip: number; dip: number; spread: number },
      hybrid = false,
      waiting = false,
    ): Joints {
      if (!i) return thumb
      const mix = (j: number) => {
        if (i === 1) return flex[0][j]
        const value = hybrid
          ? flex[i - 1][j]
          : waiting
            ? ready[i - 2][j]
            : curl && j === 3
              ? beside[i - 2]
              : loose[i - 2][j]
        return T.MathUtils.lerp(value, openFingers[i - 2][j], openness)
      }
      const avoid =
        i > 1 && curl ? T.MathUtils.clamp((curl[1] - 64) / 16, 0, 1) * 5 : 0
      // An authored curl counts from a hand held level. This one dips toward the
      // strings, so its knuckles open by as much to put the finger in place.
      const [mcp, pip, dip] = (curl && [curl[0] - 21, curl[1], curl[2]]) ?? [
        mix(0) + (motion?.mcp ?? 0),
        mix(1) + (motion?.pip ?? 0),
        mix(2) + (motion?.dip ?? 0),
      ]
      const fan = (spread ?? mix(3) + (motion?.spread ?? 0)) + avoid
      return {
        base: { flex: mcp * degree, side: -fan * degree },
        bend: [pip * degree, dip * degree],
      }
    },
  }
}
