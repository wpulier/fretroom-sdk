import head from './player-head.json' with { type: 'json' }
import * as T from 'three/webgpu'
import type { BodyControls, HandReport, Playing } from './performance.ts'
import type { Point } from './music.ts'
import { wardrobe } from './cloth.ts'
import {
  alongLimb,
  bare,
  folds,
  sew,
  tucks,
  type Cut,
  type Ring,
} from './garment.ts'

const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const point = (a: T.Vector3) => a.toArray() as Point

export const shoulderOrigin: Point = [-216, -228, 461.3]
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

// The IK target constrains the wrist but leaves one rotational DOF around
// the shoulder-to-wrist axis. Use its remaining freedom for the weight of
// the limb and a damped torsional response to contact impulses. Analytic
// evaluation rather than per-frame integration keeps backward seeking exact.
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
        (1 - T.MathUtils.smoothstep(t, 0.26, 0.38))
    }
    if (!right && playing.transition) {
      const u = playing.transition.amount
      const duration = Math.max(95, playing.transition.duration ?? 180)
      impulse +=
        0.018 *
        (180 / duration) *
        Math.sin(2 * Math.PI * u) *
        Math.sin(Math.PI * u)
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
// height above the strings wherever the hand plays. A sweep lifts it.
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
    (restingElbow + 3.5 * sweep - level) / Math.max(1, ring * slope),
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
  // How much of what it plays are strums. The shoulder comes forward for them, so
  // that the wrist bends as far one way as the other.
  strummed = 0,
  // How far the hand is open, without a pick.
  bare = 0,
) {
  const origin = new T.Vector3(...(body.origin ?? shoulderOrigin))
  const axis = v(-0.3608, 0.2392, 0.9014).normalize()
  const width = body.shoulderWidth ?? 418
  const shoulder = origin.addScaledVector(axis, ((right ? 1 : -1) * width) / 2)
  const high = right || arm ? 0 : T.MathUtils.smoothstep(wrist.z, 300, 375)
  shoulder.addScaledVector(glide, high)
  if (right && !arm) {
    // It swings about the other shoulder, so the body keeps its width.
    const other = shoulder.clone().addScaledVector(axis, -width)
    shoulder
      .addScaledVector(
        drawn,
        0.75 - 0.1 * strummed - T.MathUtils.smoothstep(wrist.z, 575, 650),
      )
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
  if (!arm)
    pole
      .addScaledVector(down, 0.31 * load.sag)
      .applyAxisAngle(axisToWrist, load.lag)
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

// Optional dress form. It shares its shoulder, elbow and cuff transforms
// with the hand solver. All geometry is generated in guitar coordinates.
type Profile = [number, number, number?][]
// The outline runs smoothly through its points. Folds need a ring every few
// millimetres, or their edge turns jagged.
// Optional dress form. It shares its shoulders, elbows and wrists with the hand
// solver. All geometry is generated in guitar coordinates.
function playerHead(material: T.Material) {
  const g = new T.BufferGeometry()
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      head.points.map((v) => v * 0.01),
      3,
    ),
  )
  const rgb = new Float32Array(head.colors.length)
  for (let i = 0; i < rgb.length; i += 3)
    new T.Color()
      .setRGB(
        head.colors[i] / 255,
        head.colors[i + 1] / 255,
        head.colors[i + 2] / 255,
        T.SRGBColorSpace,
      )
      .toArray(rgb, i)
  g.setAttribute('color', new T.BufferAttribute(rgb, 3))
  g.setIndex(head.indices)
  g.computeVertexNormals()
  const mesh = new T.Mesh(g, material)
  mesh.name = 'player.head'
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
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
const legCut = (
  thigh: number,
  shin: number,
  seam: number,
  seed: number,
): Cut => ({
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
    [0.7 * shin, 60],
    [0.88 * shin, 57],
    [0.99 * shin, 58],
    [shin, 56],
    [0.985 * shin, 54],
    [0.9 * shin, 50],
    [0.88 * shin, 1],
  ],
  step: 5,
  sections: 84,
  seam,
  folds: [
    // Sitting folds the lap and the back of the knee, and pulls the knee flat.
    folds({
      from: -thigh,
      to: -0.5 * thigh,
      pitch: 40,
      size: 8,
      seed,
      slant: 34,
      side: 2.6,
      rest: 0.3,
    }),
    folds({
      from: -95,
      to: 80,
      pitch: 30,
      size: 10,
      seed: seed + 1,
      slant: 8,
      rest: 0.06,
    }),
    folds({
      from: -0.95 * thigh,
      to: -20,
      pitch: 105,
      size: 6,
      seed: seed + 2,
      slant: 60,
      turns: 1,
    }),
    folds({
      from: 40,
      to: shin,
      pitch: 74,
      size: 7,
      seed: seed + 3,
      slant: 40,
      turns: -1,
    }),
    folds({
      from: 0.7 * shin,
      to: 0.97 * shin,
      pitch: 26,
      size: 7,
      seed: seed + 4,
      slant: 9,
    }),
  ],
  // Worn pale over the top of the thigh and the knee.
  tone: (along, round) =>
    0.92 +
    0.22 *
      Math.max(0, -Math.cos(round)) *
      (1 - T.MathUtils.smoothstep(along, 0, 0.3 * shin)),
})
const chestCut: Cut = {
  rings: [
    [-54, 1, 1],
    [-48, 105, 92],
    [-33, 176, 104],
    [-10, 207, 110],
    [50, 216, 118],
    [117, 214, 126],
    [190, 192, 121],
    [304, 174, 110],
    [367, 176, 115],
    [391, 173, 113],
    [402, 165, 108],
    [406, 1, 1],
  ],
  step: 7,
  sections: 144,
  // Sewn together at the side of the fretting arm, a little to the front.
  seam: 2.95,
  rib: (along) => T.MathUtils.smoothstep(along, 352, 355),
  folds: [
    // Pulled from under the arms, and slack over the belly.
    folds({ from: -10, to: 300, pitch: 96, size: 10, seed: 21, slant: 110 }),
    folds({
      from: 170,
      to: 372,
      pitch: 54,
      size: 11,
      seed: 22,
      slant: 44,
      side: Math.PI / 2,
      rest: 0.5,
    }),
    folds({ from: -20, to: 372, pitch: 44, size: 2.5, seed: 23, slant: 60 }),
  ],
}
const collarCut: Cut = {
  rings: [
    [-54, 58, 61],
    [-58, 59, 63],
    [-59, 64, 68],
    [-56, 73, 74],
    [-50, 75, 78],
    [-45, 77, 79],
  ],
  step: 3,
  sections: 96,
  rib: () => 1,
}
const hipsCut: Cut = {
  rings: [
    [316, 120, 84],
    [366, 160, 108],
    [410, 180, 115],
    [473, 182, 123],
    [514, 154, 99],
    [537, 1, 1],
  ],
  step: 7,
  sections: 112,
  seam: -Math.PI / 2,
  folds: [
    folds({
      from: 340,
      to: 520,
      pitch: 34,
      size: 9,
      seed: 31,
      slant: 40,
      side: Math.PI / 2,
    }),
  ],
}
export class DressForm extends T.Group {
  private wardrobe = wardrobe()
  private fabric = this.wardrobe.cloth(0x6a6865, 'jersey', 0.92)
  // The stool and the shoes keep their shape.
  private leather = this.wardrobe.cloth(0x3a332d, 'plain', 0.72)
  private stool = this.wardrobe.cloth(0xb9b2a7, 'plain', 0.7)
  private denim = this.wardrobe.cloth(0x4d5865, 'denim', 0.94)
  private complexion = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.74,
  })
  private wear(cut: Cut, material: T.Material) {
    const mesh = new T.Mesh(sew(cut), material)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  private chest = this.wear(chestCut, this.fabric)
  private head = playerHead(this.complexion)
  private collar = this.wear(collarCut, this.fabric)
  private trousers = new T.Group()
  private limbs = [0, 1].map((i) => {
    const arm = alongLimb(upperArm, forearm, 42)
    const cloth = this.wardrobe.cloth(0x6a6865, 'jersey', 0.92)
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
    this.add(this.chest, this.head, this.collar, this.trousers)
    this.trousers.add(this.wear(hipsCut, this.denim))
    const seat = this.wear(
      {
        rings: [
          [-40, 1],
          [-37, 150],
          [-27, 171],
          [-14, 180],
          [1, 173],
          [10, 152],
          [12, 36],
          [29, 28],
          [38, 20],
          [388, 20],
          [409, 31],
          [428, 181],
          [437, 217],
          [441, 1],
        ],
        step: 14,
        sections: 80,
      },
      this.stool,
    )
    seat.position.set(0, 546, 0)
    seat.rotation.z = 0.303
    seat.name = 'player.seat'
    this.trousers.add(seat)
    for (const side of [-1, 1]) {
      const raised = side > 0
      // Seat the deeper body above the supporting thigh. Keep both
      // feet at the same height as the picking-side knee drops.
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
      // The side seam runs along the outside, where one looks down on it.
      const seam = leg.facing(v(side, -0.45, 0))
      const trouser = this.wear(
        legCut(thigh, shin, seam, raised ? 41 : 51),
        this.denim,
      )
      leg.bake(trouser.geometry)
      const shoe = this.wear(
        {
          rings: [
            [0, 1],
            [19, 41, 51],
            [51, 56, 58],
            [85, 52, 52],
            [135, 52, 34],
            [171, 47, 30],
            [186, 35, 20],
            [190, 1],
          ],
          step: 8,
          sections: 48,
        },
        this.leather,
      )
      const heel = foot.clone().add(v(0, 28, -63))
      const toe = foot.clone().add(v(side * 45, 60, 181))
      shoe.position.copy(heel)
      shoe.scale.y = toe.distanceTo(heel) / 190
      shoe.quaternion.setFromUnitVectors(v(0, 1, 0), toe.sub(heel).normalize())
      this.trousers.add(trouser, shoe)
    }
    for (const { mesh } of this.limbs) this.add(mesh)
  }
  update(fret: HandReport | undefined, pick: HandReport | undefined) {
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
    this.trousers.visible =
      this.chest.visible =
      this.head.visible =
      this.collar.visible =
        !!fret && !!pick
    if (!fret || !pick) return
    const l = v(...fret.shoulder),
      r = v(...pick.shoulder),
      center = l.clone().lerp(r, 0.5)
    const lateral = r.clone().sub(l).normalize(),
      down = v(lateral.z, 0, -lateral.x).normalize()
    const front = lateral.clone().cross(down).normalize()
    const basis = new T.Matrix4().makeBasis(lateral, down, front)
    for (const o of [this.chest, this.head, this.collar, this.trousers]) {
      o.position.copy(center).addScaledVector(front, -44)
      o.quaternion.setFromRotationMatrix(basis)
    }
    this.chest.scale.x = l.distanceTo(r) / 418
    // Follow the fret hand while preserving a continuous collar line.
    const attention = T.MathUtils.clamp((fret.wrist[2] - 120) / 550, -0.2, 0.6)
    this.head.rotateX(-0.34 + attention * 0.08)
    this.head.rotateY(-0.18 + attention * 0.28)
    this.head.rotateZ(-0.115)
  }
  /** Hide the head from a camera that looks at the guitar as the player does. */
  seenFrom(eye: T.Vector3, target: T.Vector3) {
    if (!this.chest.visible) return
    const { geometry, position, quaternion } = this.head
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    const face = geometry
      .boundingSphere!.center.clone()
      .applyQuaternion(quaternion)
      .add(position)
    this.head.visible = eye.clone().sub(target).angleTo(face.sub(target)) > 1.8
  }
  dispose() {
    this.traverse((o) => {
      if ((o as T.Mesh).isMesh) (o as T.Mesh).geometry.dispose()
    })
    for (const m of [
      this.fabric,
      this.leather,
      this.stool,
      this.complexion,
      this.denim,
    ])
      m.dispose()
    for (const { cloth } of this.limbs) cloth.dispose()
    this.wardrobe.dispose()
  }
}
