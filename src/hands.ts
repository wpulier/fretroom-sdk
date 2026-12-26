import * as T from 'three/webgpu'
import { DressForm } from './posture.ts'
import { type Playing, type StringPose } from './performance.ts'
import { V, up } from './hands/math.ts'
import { bladeRotation } from './hands/picking-stroke.ts'
import { perform } from './hands/perform.ts'
import { skin, skinSteps } from './hands/skin.ts'
import { anatomy } from './hands/bind.ts'
import { master } from './hands/master.ts'
import { deform } from './hands/deform.ts'
import { LiveSkin } from './hands/live-skin.ts'
import { plectrum } from './hands/blade.ts'
import { stopCompute, thumbRoot } from './hands/compute.ts'

/** What the first pair of hands works out once, piece by piece. */
export const groundwork = [master, anatomy, ...skinSteps]
/** Tables the skin is painted from, which its programs do without. */
export const paints = [thumbRoot]
export class Hands extends T.Group {
  // One plays the acoustic, the other the electric. Each keeps the clothes on.
  private forms = new Map<boolean, DressForm>()
  private form?: DressForm
  left = skin()
  private live = new LiveSkin(this.left)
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
  /** The player who holds this guitar, not yet in the picture. */
  player(o: Playing) {
    if (!o.rig?.body?.visible) return
    const acoustic = o.spec.id === 'acoustic'
    let form = this.forms.get(acoustic)
    if (!form) {
      this.forms.set(acoustic, (form = new DressForm(acoustic)))
      form.visible = false
      this.add(form)
    }
    return form
  }
  /** The clothes nobody wears now. */
  get away() {
    return [...this.forms.values()].filter((form) => form !== this.form)
  }
  /** Seats the player whose arms these are. */
  dress(o: Playing) {
    const form = this.player(o)
    if (!form || form === this.form) return
    if (this.form) this.form.visible = false
    this.form = form
  }
  /** Works out where everything goes and moves the player there, without the skin. */
  pose(o: Playing & { hands?: string }, strings: StringPose[]) {
    const pose = perform(o, strings, o.hands)
    this.dress(o)
    if (this.form) {
      this.form.visible = !!o.rig?.body?.visible
      const { fret, pick } = pose.report
      if (this.form.visible) this.form.update(fret, pick, o.rig?.body)
    }
    return pose
  }
  update(o: Playing & { hands?: string }, strings: StringPose[]) {
    const { fret, right, pick, report } = this.pose(o, strings)
    this.left.visible = !!fret
    this.right.visible = !!right
    // Only a picture that is told to last no time at all stands still.
    if (fret) this.live.update(fret, o, strings, o.shutter === 0)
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
    for (const form of this.forms.values()) form.dispose()
    for (const m of [this.left, this.right, this.capo, this.pick]) {
      m.geometry.dispose()
      m.userData.pores?.dispose()
      m.material.bumpMap?.dispose()
      m.material.dispose()
    }
  }
}

export { perform } from './hands/perform.ts'
export { settle } from './hands/fretting-hand.ts'
export {
  fretProbe,
  cachedPluckContacts,
  pluckContacts,
} from './hands/contacts.ts'
