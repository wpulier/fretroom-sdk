import { type Playing, type StringPose } from '../performance.ts'
import { type Pose, V } from './math.ts'
import { computeFor } from './compute.ts'
import { deformFretting } from './fretting-skin.ts'
import { type skin } from './skin.ts'

// All in millimetres. What nobody can see, and how far the hand may drift before its
// fingers push each other aside anew. A hand that goes further than `sudden` in one
// frame does not hold still, or is somewhere else in the music.
const unseen = 0.01,
  far = 0.5,
  sudden = 0.6
// A string or a press that has changed as much makes it another hold.
const touched = 0.04

// The furthest that any of these has moved.
function moved(now: number[], before: number[]) {
  let most = 0
  for (let i = 0; i < now.length; i++) {
    const by = Math.abs(now[i] - before[i])
    if (!(by <= most)) most = by >= 0 ? by : Infinity
  }
  return most
}
type Moment = { setting: string; bones: number[]; strings: number[] }
/**
 * The skin of the fretting hand from one frame to the next. It follows its bones,
 * lies on its strings and stays out of the wood in every frame, because no hand is
 * ever still. How its fingers push each other aside, and its colours, hardly change
 * while a chord is held. They are worked out again only now and then. A picture that
 * stands `still` gets all of it, so that a moment looks the same however it was reached.
 */
export class LiveSkin {
  private last?: Moment
  private shown: number[] = []
  private chip = false
  // What is left to paint.
  private painting: (() => void)[] = []
  private mesh: ReturnType<typeof skin>
  constructor(mesh: ReturnType<typeof skin>) {
    this.mesh = mesh
  }
  update(pose: Pose, o: Playing, strings: StringPose[], still = false) {
    const { spec } = o
    const setting = JSON.stringify([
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
      strings.map((r) => r.finger),
    ])
    // A turn counts as what it moves 40 mm away.
    const bones: number[] = []
    for (const { elements: e } of pose.bones)
      for (let i = 0; i < 16; i++) bones.push(i < 12 ? 40 * e[i] : e[i])
    const { wrist, elbow, fingers } = pose.report
    bones.push(V(wrist).distanceTo(V(elbow)))
    for (const chain of Object.values(fingers)) bones.push(...chain.flat())
    const now: Moment = {
      setting,
      bones,
      strings: strings.flatMap(
        ({ pad, radius, pressure, offset, compression }) => [
          ...pad,
          radius,
          pressure,
          offset,
          compression,
        ],
      ),
    }
    const { last } = this
    const drift =
      last?.setting === setting &&
      this.chip === !!computeFor(this.mesh) &&
      moved(now.strings, last.strings) < touched
        ? moved(bones, last.bones)
        : Infinity
    const step = moved(bones, this.shown)
    const held = !still && drift < Infinity && step <= sudden
    // Once the hand rests, all of it catches up.
    const due = drift >= far || (step < unseen && drift >= unseen)
    const anew = !held || (due && !this.painting.length)
    if (anew || step >= unseen)
      this.painting = [
        ...(held ? this.painting : []),
        ...deformFretting(this.mesh, pose, o, strings, false, held, anew),
      ]
    this.painting.shift()?.()
    // The next skin is nearly due, and must not wait for the rest of this one.
    if (drift + step >= far)
      while (this.painting.length) this.painting.shift()!()
    this.chip = !!computeFor(this.mesh)
    this.shown = bones
    if (anew) this.last = now
  }
}
