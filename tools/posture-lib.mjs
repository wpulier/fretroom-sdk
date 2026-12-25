import * as T from 'three/webgpu'
import { table } from './anatomy-measure.mjs'
const vec = (p) => new T.Vector3(...p)
// How much of the wrist's range a pose uses. 1 is all of it.
export function wristUse({ bones, report }) {
  const to = new T.Matrix4().extractRotation(bones[0]).invert()
  const arm = vec(report.elbow)
    .sub(vec(report.wrist))
    .normalize()
    .transformDirection(to)
  // With the hand bent toward the palm, the elbow is on the palm's side of it.
  const fold = T.MathUtils.radToDeg(Math.atan2(-arm.z, -arm.x)),
    side = T.MathUtils.radToDeg(Math.asin(-arm.y))
  const { palm, back, thumb, little } = table.wrist
  return Math.hypot(
    fold / (fold > 0 ? palm : back),
    side / (side > 0 ? thumb : little),
  )
}
