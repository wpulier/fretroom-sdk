import * as T from 'three/webgpu'
import { type Playing, type StringPose } from '../performance.ts'
import { type Pose } from './math.ts'
import { skin, finishSkin } from './skin.ts'
import { deformFretting } from './fretting-skin.ts'
import { deformPicking } from './picking-skin.ts'

export function deform(
  mesh: ReturnType<typeof skin>,
  pose: Pose,
  right: boolean,
  o: Playing,
  rows: StringPose[],
  pick?: T.Mesh,
  probe = false,
  hybrid = false,
  mask = 0,
) {
  if (right) {
    if (!probe)
      rows.forEach((row, i) => mesh.userData.wires[i].value.fromArray(row.pick))
    deformPicking(mesh, pose, o, rows, pick, probe, hybrid, mask)
    if (!probe) finishSkin(mesh, o)
    return
  }
  deformFretting(mesh, pose, o, rows, probe)
}
