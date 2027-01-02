import * as T from 'three/webgpu'
import type {
  BodyControls,
  HandReport,
  Playing,
  StringPose,
} from './performance.ts'
import { attackDistance } from './touch.ts'
import type { Point } from './music.ts'
import { wardrobe } from './cloth.ts'
import {
  alongLimb,
  bare,
  folds,
  sew,
  tucks,
  type Cut,
  type Fold,
  type Ring,
} from './garment.ts'

const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const point = (a: T.Vector3) => a.toArray() as Point

export const shoulderOrigin: Point = [-216, -228, 461.3]
// From the fretting shoulder to the picking one. It slopes with the neck.
const shoulderLine = v(-0.3608, 0.2392, 0.9014).normalize()
// Where the fretting elbow hangs in the middle of the neck, and where it goes
// to reach the last frets.
const elbowRest = v(172, -250, 285)
const elbowHigh = v(245, -175, 245)
const restingElbow = 65
// The shoulder rolls forward and the player leans in to let the hand over the
// body, which spares the wrist.
const glide = v(64, 44, 40)
// To pluck near the neck the picking shoulder draws back. The forearm keeps its
// slant across the strings, and the wrist stays straight.
const drawn = v(-28, -34, 0)
// A bare hand lies flatter to the strings than one with a pick. The arm comes in from
// further up for it, with the elbow at the same height, or the wrist would bend 24
// degrees toward the little finger. So it bends 18, not far from a hand with a pick.
const higher = v(-26, 0, -18)

// How far behind the place where it plays the wrist lies, in the middle of a stroke.
const fromStrings = { pick: 98, bare: 64 }

/**
 * Where along the strings the player has chosen to play. No stroke changes it. A hand
 * that was put somewhere has its arm behind it there.
 */
export const playedAt = ({ spec, rig }: Playing, strings: StringPose[]) =>
  rig?.pick?.origin || rig?.pick?.wrist || rig?.plectrum?.target
    ? undefined
    : strings.reduce((sum, { saddle }) => sum + saddle[2], 0) / strings.length -
      attackDistance(spec.id, 'pick', rig?.plectrum?.distance)

// The IK target constrains the wrist but leaves one rotational DOF around
// the shoulder-to-wrist axis. Use its remaining freedom for the weight of
// the limb and a damped torsional response to contact impulses. Analytic
// evaluation rather than per-frame integration keeps backward seeking exact.
const swells = 0.08
function armLoad(right: boolean, playing?: Playing) {
  const gravity = playing?.physics?.gravity ?? 1
  const inertia = playing?.physics?.inertia ?? 1
  const support = playing?.rig?.body?.support ?? 0.84
  const mass = playing?.rig?.body?.mass ?? 1
  let impulse = 0
  if (playing && inertia) {
    const omega = 33 / Math.sqrt(mass)
    const decay = 0.76 * omega
    const wd = Math.sqrt(omega * omega - decay * decay)
    for (const hit of playing.strokes ?? []) {
      if (hit.age < 0 || hit.age >= 380) continue
      const legato = hit.type === 'hammer' || hit.type === 'pull'
      if (right === legato) continue
      const t = hit.age * 0.001
      const speed = Math.min(1.5, hit.speed ?? 1)
      const impulseVelocity =
        ((hit.direction === 'up' ? 1 : -1) * (hit.velocity ?? 0.85) * speed) /
        mass
      impulse +=
        ((impulseVelocity * Math.sin(wd * t)) / wd) *
        Math.exp(-decay * t) *
        // It is heavy, and gives way to the push from rest.
        T.MathUtils.smoothstep(t, 0, swells) *
        (1 - T.MathUtils.smoothstep(t, 0.26, 0.38))
    }
  }
  return {
    gravity,
    mass,
    lag: inertia * Math.tanh(10 * impulse) * 0.09,
    sag: (1 - support) * gravity * mass,
  }
}

// The picking forearm rests on the edge of the body, so its elbow stays at one
// height above the strings wherever the hand plays. A sweep lifts it, and the wrist
// stays as straight as it would if the shoulder came along.
function overEdge(
  wrist: T.Vector3,
  axis: T.Vector3,
  along: number,
  ring: number,
  sweep: number,
) {
  const up = v(0, 1, 0).addScaledVector(axis, -axis.y)
  const slope = up.length() || 1
  const level = wrist.y - axis.y * along
  const height = Math.tanh(
    (restingElbow + 6 * sweep - level) / Math.max(1, ring * slope),
  )
  return up.multiplyScalar(height / slope).addScaledVector(
    axis
      .clone()
      .cross(v(0, 1, 0))
      .normalize(),
    Math.sqrt(1 - height * height),
  )
}

// Local millimetres. The shoulder line slopes with the neck in playing
// position. A wrist target fixes a circle of possible elbows. Pick the
// solution nearest the elbow pole without stretching either arm segment.
export function armPose(
  right: boolean,
  wrist: T.Vector3,
  body: BodyControls = {},
  arm?: Point,
  sweep = 0,
  playing?: Playing,
  // How far the hand is open, without a pick.
  bare = 0,
  // Where along the strings the hand plays. Each stroke swings the wrist 25 mm there
  // and back, and a shoulder that went by the wrist would shake with it.
  played?: number,
  // Where the fretting elbow is heading. It gets as near as the wrist allows. Without it,
  // the elbow hangs where the place of the wrist puts it.
  goal?: T.Vector3,
  shoulderLift = 0,
) {
  const origin = new T.Vector3(...(body.origin ?? shoulderOrigin))
  const axis = shoulderLine
  const width = body.shoulderWidth ?? 418
  const shoulder = origin.addScaledVector(axis, ((right ? 1 : -1) * width) / 2)
  const high = right || arm ? 0 : T.MathUtils.smoothstep(wrist.z, 300, 375)
  shoulder.addScaledVector(glide, high)
  // On the standard rig, bring the shoulder line closer to level by
  // pivoting around the picking shoulder. Keep its width and depth.
  // The fingers have already settled on the strings. This changes
  // the direction of the forearm without refitting their grip.
  if (
    !right &&
    shoulderLift &&
    !arm &&
    !body.upperArm &&
    !body.forearm &&
    !body.shoulderWidth
  ) {
    const x = axis.x + shoulderLift * 0.26
    const z = Math.sqrt(1 - x * x - axis.y * axis.y)
    shoulder.x += (axis.x - x) * width
    shoulder.z += (axis.z - z) * width
  }
  if (right && !arm) {
    // It swings about the other shoulder, so the body keeps its width.
    const other = shoulder.clone().addScaledVector(axis, -width)
    const along =
      played === undefined
        ? wrist.z
        : played + T.MathUtils.lerp(fromStrings.pick, fromStrings.bare, bare)
    shoulder
      .addScaledVector(drawn, 0.75 - T.MathUtils.smoothstep(along, 575, 650))
      .addScaledVector(higher, bare)
      .sub(other)
      .setLength(width)
      .add(other)
  }
  const upper = body.upperArm ?? 308,
    lower = body.forearm ?? 254
  const axisToWrist = wrist.clone().sub(shoulder)
  const span = axisToWrist.length()
  const d = T.MathUtils.clamp(
    span,
    Math.abs(upper - lower) + 0.001,
    upper + lower - 0.001,
  )
  if (!span) axisToWrist.set(1, 0, 0)
  axisToWrist.normalize()
  const a = (lower * lower + d * d - upper * upper) / (2 * d)
  const ring = Math.sqrt(Math.max(0, lower * lower - a * a))
  // The fretting elbow swings out for the first frets and tucks in toward the
  // ribs up the neck, about half as far as the hand travels. Over the body it
  // comes forward and out. Both keep the wrist from folding.
  const pole = arm
    ? new T.Vector3(...arm).sub(wrist)
    : right
      ? overEdge(wrist, axisToWrist, a, ring, sweep)
      : elbowRest
          .clone()
          .lerp(elbowHigh, high)
          // With the wrist up over the body, the elbow lifts away from the ribs.
          .add(
            v(
              0,
              high * T.MathUtils.clamp(2.5 * (wrist.y + 45), 0, 110),
              0.55 * (Math.min(wrist.z, 400) - 200),
            ),
          )
          .sub(wrist)
          .divideScalar(270)
  const load = armLoad(right, playing)
  // In local coordinates +X points down across the strings, +Z towards
  // the bridge. Holding the elbow against gravity is an active correction.
  const down = v(0.982, -0.08, 0.172).normalize()
  if (!arm) {
    if (goal) pole.copy(goal).sub(wrist).addScaledVector(axisToWrist, a)
    else pole.addScaledVector(down, 0.31 * load.sag)
    pole.applyAxisAngle(axisToWrist, load.lag)
  }
  pole.addScaledVector(axisToWrist, -pole.dot(axisToWrist))
  if (pole.lengthSq() < 1e-6)
    pole
      .copy(Math.abs(axisToWrist.x) < 0.8 ? v(1, 0, 0) : v(0, 1, 0))
      .cross(axisToWrist)
  const elbow = wrist
    .clone()
    .addScaledVector(axisToWrist, -a)
    .addScaledVector(pole.normalize(), ring)
  const direction = elbow.clone().sub(wrist).normalize()
  // Preserve legacy exact arm direction overrides. The diagnostic error
  // lets an application identify custom poses outside its reach envelope.
  if (arm) {
    const manual = new T.Vector3(...arm).sub(wrist)
    if (manual.lengthSq() > 0.00001) direction.copy(manual.normalize())
    elbow.copy(wrist).addScaledVector(direction, lower)
  }
  // Static load estimate. Nominal segment masses in kg, centers of
  // mass 44% from the proximal joint. Ignore instrument support forces.
  const lever = elbow
    .clone()
    .sub(shoulder)
    .multiplyScalar(1.9 * 0.44 + 1.15)
    .addScaledVector(wrist.clone().sub(elbow), 1.15 * 0.44)
    .addScaledVector(wrist.clone().sub(shoulder), 0.44)
  const supportTorque =
    lever.cross(down).length() * 0.00981 * load.gravity * load.mass
  return {
    direction,
    report: {
      shoulder: point(shoulder),
      supportTorque,
      elbow: point(elbow),
      reachError: Math.abs(elbow.distanceTo(shoulder) - upper),
    },
  }
}

// The player, if a host asks for one. The arms are dressed and lit like the hands. The
// rest only says where they come from and how the player moves. It has no face and
// nothing to look at. It shares its shoulders, elbows and wrists with the hand solver.
// All geometry is generated in guitar coordinates.
// How long the arms are when the cloth is cut. It stretches a little with them.
const upperArm = 308,
  forearm = 254
// Around the forearm, which lies a little into the crook. Inside the cuff the
// cloth turns back on itself, as wide as the arm and open where that is flat. The
// cuff ends so far from the elbow, `rib` is the length of its ribbed band and `more`
// is how much thicker the arm is there.
type Cuff = { cuff: number; rib: number; more: number }
const sleeve = ({ cuff, rib, more }: Cuff): Ring[] => {
  const band = cuff - rib
  const round = (along: number, width: number): Ring => [
    along,
    width,
    width + more,
    4.6 + more / 2,
    1,
  ]
  return [
    [-368, 1],
    [-360, 30],
    [-342, 50],
    [-308, 62],
    [-255, 64],
    [-200, 62],
    [-140, 59],
    [-85, 57],
    [-40, 54, 55, -4],
    [0, 50 + more / 2, 54 + more / 2, -8 + more],
    [0.43 * band, 51 + more / 2, 54 + more / 2, -2 + more],
    [0.71 * band, 54, 54 + more, 4 + more / 2, 1],
    round(0.9 * band, 55),
    round(band, 51),
    round(cuff - 0.88 * rib, 47),
    round(cuff - 0.69 * rib, 46.8),
    round(cuff - 3, 47.4),
    round(cuff, 46.9),
    round(cuff + 0.6, 45.8),
    round(cuff, 44.7),
    round(cuff - 4, 44),
    round(cuff - 0.67 * rib, 43.6),
    round(cuff - 0.86 * rib, 33),
    [cuff - 0.95 * rib, 1],
  ]
}
const sleeveCut = (
  seed: number,
  end: Cuff,
  band = end.cuff - end.rib,
): Cut => ({
  rings: sleeve(end),
  // The folds are finest from the crook to the cuff.
  step: (along) => (along > -110 ? 1.9 : 5),
  sections: 156,
  fine: 1.5,
  seam: 2.2,
  rib: (along) => T.MathUtils.smoothstep(along, band + 2, band + 5),
  folds: [
    // Pushed up the arm, the sleeve gathers above the cuff.
    folds({
      from: band - 52,
      to: band + 2,
      pitch: 19,
      size: 3,
      seed,
      slant: 12,
      ridge: 0.72,
    }),
    tucks(band - 26, band + 1, 15, 0.8, seed),
    // The crook of the arm squeezes the cloth together, the elbow pulls it flat.
    folds({
      from: -78,
      to: band - 36,
      pitch: 24,
      size: 6,
      seed: seed + 1,
      slant: 9,
      rest: 0.05,
      ridge: 0.72,
    }),
    folds({
      from: -190,
      to: -30,
      pitch: 38,
      size: 5.5,
      seed: seed + 5,
      slant: 30,
      side: 0.5,
      rest: 0.12,
      ridge: 0.72,
    }),
    // Above that it hangs and twists.
    folds({
      from: -330,
      to: -30,
      pitch: 58,
      size: 5.5,
      ridge: 0.72,
      seed: seed + 2,
      slant: 30,
      turns: 1,
    }),
    folds({
      from: -330,
      to: -40,
      pitch: 25,
      size: 2.2,
      seed: seed + 3,
      slant: 30,
      turns: -1,
    }),
  ],
  tone: (along, round, width) => {
    const crook = Math.exp(-((along / 34) ** 2)) * Math.max(0, Math.cos(round))
    const lining = along > band - 2 && width < 45 ? 0.3 : 1
    return (1 - 0.4 * crook) * lining
  },
})
const legCut = (thigh: number, shin: number): Cut => ({
  rings: [
    [-thigh, 40],
    [-0.88 * thigh, 84],
    [-0.77 * thigh, 92],
    [-0.65 * thigh, 90],
    [-0.49 * thigh, 86],
    [-0.32 * thigh, 80],
    [-0.16 * thigh, 74],
    [0, 68, 69, -8],
    [0.12 * shin, 67],
    [0.3 * shin, 69],
    [0.5 * shin, 66],
    [0.8 * shin, 58],
  ],
  step: 14,
  sections: 40,
})
// Where the shoulders are on the trunk, and how far they reach round the joint. The
// sleeves come out of them.
const joint = v(209, 0, 44)
const deltoid = 65
const blend = 90
/** Pulls the trunk out round the shoulders, in one piece with them. */
const shoulders: Fold = (_, round, point) => {
  const [x, z] = [Math.cos(round), Math.sin(round)]
  const at = v(0, point.y, 0)
  // Below zero inside the trunk or a shoulder, and a little beyond where they meet.
  const outside = (off: number) => {
    at.x = Math.abs(point.x + off * x)
    at.z = point.z + off * z
    const far = at.distanceTo(joint) - deltoid
    const near = Math.max(0, 1 - Math.abs(off - far) / blend)
    return Math.min(off, far) - (near * near * blend) / 4
  }
  let [low, high] = [0, 170]
  while (high > 0 && outside(high) > 0) high -= 4
  if (high <= 0) return 0
  low = high
  high += 4
  for (let i = 0; i < 6; i++) {
    const mid = (low + high) / 2
    if (outside(mid) > 0) high = mid
    else low = mid
  }
  return low
}
const chestCut: Cut = {
  rings: [
    [-190, 50, 54, 0, 34],
    [-150, 53, 57, 0, 26],
    [-128, 63, 64, 0, 20],
    [-110, 88, 73, 0, 14],
    [-90, 130, 82, 0, 9],
    [-70, 176, 90, 0, 5],
    [-38, 200, 102],
    [-10, 207, 110],
    [50, 216, 118],
    [117, 214, 126],
    [190, 192, 121],
    [304, 174, 110],
    [402, 165, 108],
    [406, 1, 1],
  ],
  step: 9,
  sections: 112,
  folds: [
    shoulders,
    // The arms pull it into a few long soft folds, as they do the sleeves.
    folds({
      from: -80,
      to: 330,
      pitch: 62,
      size: 5,
      seed: 21,
      slant: 46,
      ridge: 0.72,
    }),
  ],
}
const hipsCut: Cut = {
  rings: [
    [316, 120, 84],
    [366, 160, 108],
    [410, 180, 115],
    [473, 182, 123],
    [508, 162, 106],
    [532, 118, 76],
    [546, 60, 38],
    [549, 0.1, 0.1],
  ],
  step: 14,
  sections: 48,
}
// The frame of a trunk: along its shoulders, down its spine and out of its chest.
function trunk(shoulders: T.Vector3, spine: T.Vector3) {
  const across = shoulders.clone().normalize()
  const down = spine.clone().addScaledVector(across, -spine.dot(across))
  return new T.Matrix4().makeBasis(
    across,
    down.normalize(),
    across.clone().cross(down).normalize(),
  )
}
const jersey = 0x4e4c49
export class DressForm extends T.Group {
  private wardrobe = wardrobe()
  private shade = this.wardrobe.shade(0x252422, jersey)
  private wear(cut: Cut, material: T.Material) {
    const mesh = new T.Mesh(sew(cut), material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  /** A piece of the body, and how much of it there is along its length. */
  private shape(cut: Cut, there: (along: number) => number = () => 1) {
    const geometry = sew(cut)
    const { thread } = geometry.attributes
    geometry.deleteAttribute('color')
    geometry.setAttribute(
      'there',
      new T.Float32BufferAttribute(
        Array.from({ length: thread.count }, (_, i) => there(thread.getY(i))),
        1,
      ),
    )
    // Before anything else that shows what is behind it.
    const [near, mesh] = this.shade.map((material, i) => {
      const mesh = new T.Mesh(geometry, material)
      mesh.renderOrder = i - 2
      return mesh
    })
    mesh.castShadow = mesh.receiveShadow = true
    return mesh.add(near)
  }
  // There is no head. The neck is lost before it comes to one.
  private chest = this.shape(chestCut, (y) =>
    T.MathUtils.smoothstep(y, -135, -34),
  )
  private legs = new T.Group()
  private limbs = [0, 1].map((i) => {
    const arm = alongLimb(upperArm, forearm, 42)
    const cloth = this.wardrobe.cloth(jersey, 0.92)
    cloth.positionNode = arm.position
    const cuff = forearm * (1 - (i ? bare.pick : bare.fret))
    // Pushed up to the elbow the band bunches, and ends short of the bend.
    const end = i ? { cuff, rib: 42, more: 0 } : { cuff, rib: 28, more: 8 }
    const mesh = this.wear(sleeveCut(i ? 14 : 4, end), cloth)
    mesh.name = (i ? 'pick' : 'fret') + '.sleeve'
    mesh.geometry.boundingSphere = new T.Sphere()
    mesh.userData.place = arm.place
    return { ...arm, mesh, cloth }
  })
  constructor(acoustic = true) {
    super()
    this.name = 'posture'
    this.chest.name = 'player.chest'
    this.legs.name = 'player.legs'
    this.add(this.chest, this.legs)
    this.legs.add(this.shape(hipsCut))
    for (const side of [-1, 1]) {
      const raised = side > 0
      // Seat the deeper body above the supporting thigh.
      const hip = v(side * 86, 438 + (raised ? (acoustic ? 72 : 14) : 0), 0)
      const knee = v(
        181 * side,
        533 + side * 45 + (raised ? (acoustic ? 82 : 40) : 0),
        337,
      )
      const foot = v(side * 186, 937 + side * 58, 293)
      const thigh = hip.distanceTo(knee),
        shin = knee.distanceTo(foot)
      const leg = alongLimb(thigh, shin, 62)
      leg.set(hip, knee, foot)
      const trouser = this.shape(
        legCut(thigh, shin),
        (y) => 1 - T.MathUtils.smoothstep(y, 75, 0.78 * shin),
      )
      leg.bake(trouser.geometry)
      this.legs.add(trouser)
    }
    for (const { mesh } of this.limbs) this.add(mesh)
  }
  update(
    fret: HandReport | undefined,
    pick: HandReport | undefined,
    body: BodyControls = {},
  ) {
    this.wardrobe.place(this.localToWorld(v(0, 0, 330)))
    for (const [i, h] of [fret, pick].entries()) {
      const { mesh, set } = this.limbs[i]
      mesh.visible = !!h
      if (!h) continue
      const [shoulder, elbow, wrist] = [h.shoulder, h.elbow, h.wrist].map((p) =>
        v(...p),
      )
      set(shoulder, elbow, wrist)
      mesh.geometry.boundingSphere!.set(elbow, shoulder.distanceTo(elbow) + 90)
    }
    this.legs.visible = this.chest.visible = !!fret && !!pick
    if (!fret || !pick) return
    // Hips and legs stay where they are.
    const seated = trunk(shoulderLine, v(shoulderLine.z, 0, -shoulderLine.x))
    this.legs.quaternion.setFromRotationMatrix(seated)
    this.legs.position
      .set(...(body.origin ?? shoulderOrigin))
      .add(v(0, 0, -44).applyMatrix4(seated))
    // The trunk leans between them and the shoulders.
    const l = v(...fret.shoulder),
      r = v(...pick.shoulder),
      center = l.clone().lerp(r, 0.5)
    const hips = v(0, 410, 0)
      .applyMatrix4(seated)
      .add(v(...(body.origin ?? shoulderOrigin)))
    const upright = trunk(r.clone().sub(l), hips.sub(center))
    this.chest.position.copy(center).add(v(0, 0, -44).applyMatrix4(upright))
    this.chest.quaternion.setFromRotationMatrix(upright)
    this.chest.scale.x = l.distanceTo(r) / 418
  }
  dispose() {
    this.traverse((o) => {
      if ((o as T.Mesh).isMesh) (o as T.Mesh).geometry.dispose()
    })
    for (const material of this.shade) material.dispose()
    for (const { cloth } of this.limbs) cloth.dispose()
    this.wardrobe.dispose()
  }
}
