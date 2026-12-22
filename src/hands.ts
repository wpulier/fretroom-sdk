import * as T from 'three/webgpu'
import { DressForm } from './posture.ts'
import { type Playing, type StringPose } from './performance.ts'
import { V, up } from './hands/math.ts'
import { bladeRotation } from './hands/picking-stroke.ts'
import { perform } from './hands/perform.ts'
import { skin } from './hands/skin.ts'
import { deform } from './hands/deform.ts'
import { plectrum } from './hands/blade.ts'
import { stopCompute } from './hands/compute.ts'

export class Hands extends T.Group {
  private lastGrip?: string
  private form?: DressForm
  private formModel?: string
  left = skin()
  right = skin(true)
  pick = plectrum()
  capo = new T.Mesh(
    new T.CapsuleGeometry(3, 1, 6, 20),
    new T.MeshStandardMaterial({ color: 0x172c2b, metalness: 0.44 }),
  )
  constructor() {
    super()
    this.left.name = 'fret.skin'
    this.right.name = 'pick.skin'
    this.pick.name = 'pick.blade'
    this.pick.receiveShadow = this.pick.castShadow = true
    this.add(this.left, this.right, this.pick, this.capo)
  }
  update(o: Playing & { hands?: string }, strings: StringPose[]) {
    const { fret, right, pick, report } = perform(o, strings, o.hands)
    if (o.rig?.body?.visible && this.formModel !== o.spec.id) {
      this.form?.removeFromParent()
      this.form?.dispose()
      this.formModel = o.spec.id
      this.add((this.form = new DressForm(o.spec.id === 'acoustic')))
    }
    if (this.form) {
      this.form.visible = !!o.rig?.body?.visible
      if (this.form.visible) this.form.update(report.fret, report.pick)
    }
    this.left.visible = !!fret
    this.right.visible = !!right
    // A sustained chord only needs a new skin when a deformation input
    // changes. Include displaced wires, pressure, sleeve and rig overrides.
    // The playing strings and picking hand continue to run every frame.
    if (fret) {
      const spec = o.spec
      const grip = JSON.stringify([
        spec.id,
        spec.scale,
        spec.width,
        spec.radius,
        spec.crown,
        spec.frets,
        spec.joint,
        Array.from(
          { length: spec.frets },
          (_, i) => spec.frames['1:' + (i + 1)].contact,
        ),
        spec.paths[5].radius,
        o.rig?.fret,
        o.rig?.body?.visible,
        o.rig?.skin,
        o.rig?.opacity,
        fret.bones.map((b) => b.elements),
        fret.report,
        strings.map((r) => [
          r.finger,
          r.pad,
          r.radius,
          r.pressure,
          r.offset,
          r.compression,
        ]),
      ])
      if (grip !== this.lastGrip) {
        deform(this.left, fret, false, o, strings)
        this.lastGrip = grip
      }
    }
    this.pick.visible = !!report.plectrum
    if (this.pick.visible) {
      this.pick.position.copy(pick.point)
      this.pick.quaternion.copy(bladeRotation(o, pick))
      if (right) {
        for (const [d, name] of (['thumb', 'index'] as const).entries()) {
          const { root, tip } = this.pick.userData.pads[d]
          const joints = right.report.fingers[name]
          root.value.fromArray(joints[2])
          tip.value.fromArray(joints[3])
        }
      }
    }
    if (right)
      deform(
        this.right,
        right,
        true,
        o,
        strings,
        this.pick.visible ? this.pick : undefined,
        false,
        pick.hybrid,
      )
    this.capo.visible = !!o.capo
    if (o.capo) {
      const a = V(o.spec.frames['6:' + o.capo].finger!),
        b = V(o.spec.frames['1:' + o.capo].finger!)
      this.capo.position.lerpVectors(a, b, 0.5)
      this.capo.position.y += 2
      this.capo.scale.y = (a.distanceTo(b) + 10) / 7
      this.capo.quaternion.setFromUnitVectors(up, b.sub(a).normalize())
    }
    return report
  }
  dispose() {
    stopCompute(this.left)
    stopCompute(this.right)
    this.form?.dispose()
    for (const m of [this.left, this.right, this.capo, this.pick]) {
      m.geometry.dispose()
      m.userData.pores?.dispose()
      m.material.bumpMap?.dispose()
      m.material.dispose()
    }
  }
}

export { perform } from './hands/perform.ts'
export {
  fretProbe,
  cachedPluckContacts,
  pluckContacts,
} from './hands/contacts.ts'
