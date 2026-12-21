import head from './player-head.json' with { type: 'json' }
import * as T from 'three/webgpu'
import type { BodyControls, HandReport, Playing } from './performance.ts'
import type { Point } from './music.ts'

const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const point = (a: T.Vector3) => a.toArray() as Point

export const shoulderOrigin: Point = [-231, -228, 456]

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
) {
  const origin = new T.Vector3(...(body.origin ?? shoulderOrigin))
  const axis = v(-0.29, 0.24, 0.93).normalize()
  const shoulder = origin.addScaledVector(
    axis,
    ((right ? 1 : -1) * (body.shoulderWidth ?? 418)) / 2,
  )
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
  const pole = arm
    ? new T.Vector3(...arm).sub(wrist)
    : right
      ? v(-0.79 - 0.24 * sweep, -0.06 + 0.025 * sweep, 0.68)
      : v(0.34, -0.64, 0.72)
  // Swing the elbow toward the nut as the wrist approaches the deep
  // acoustic body. Follow the wrist through changes, including release.
  if (!right && !arm && playing?.spec.id === 'acoustic')
    pole.z -= 0.56 * T.MathUtils.smoothstep(wrist.z, 60, 310)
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
  const a = (lower * lower + d * d - upper * upper) / (2 * d)
  const elbow = wrist
    .clone()
    .addScaledVector(axisToWrist, -a)
    .addScaledVector(
      pole.normalize(),
      Math.sqrt(Math.max(0, lower * lower - a * a)),
    )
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
function profile(points: Profile, material: T.Material) {
  const sections = 80
  const knit = material.userData.knit
  const pigment: number[] = []
  const vertices: number[] = [],
    indices: number[] = []
  for (const [j, [h, width, depth = width]] of points.entries()) {
    for (let i = 0; i < sections; i++) {
      const phi = (i * Math.PI * 2) / sections
      // Offset the rolled fabric around the arm. Spiral folds bunch at
      // the elbow, alternating with narrower compression lines at the seam.
      const a = Math.cos(phi),
        b = Math.sin(phi)
      let fold = 0,
        shade = 1
      if (knit) {
        const sleeve = h < 2 && points[0][0] > -1
        const vertical = sleeve ? h * 268 : h
        const wave =
          vertical + (sleeve ? 7 : 12) * a + 3 * Math.sin(3 * phi + h * 3)
        const rib = knit === 'rib'
        const depth = rib ? 0.5 : sleeve ? 1.9 : 1.2
        fold =
          depth *
          (0.7 * Math.sin(wave * (rib ? 0.42 : 0.166)) +
            0.44 * Math.sin(wave * 0.273 + phi) +
            0.5 * Math.sin(phi * 5 + h * 3))
        shade = 0.89 + fold * 0.056 + (rib ? 0.066 * Math.cos(phi * 40) : 0)
      }
      pigment.push(shade, shade, shade)
      vertices.push((width + fold) * a, h, (depth + fold) * b)
      if (j) {
        const a = (j - 1) * sections + i,
          b = (j - 1) * sections + ((i + 1) % sections)
        indices.push(a, a + sections, b, b, a + sections, b + sections)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  if (knit) geo.setAttribute('color', new T.Float32BufferAttribute(pigment, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const mesh = new T.Mesh(geo, material)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
const Y = v(0, 1, 0)
function span(m: T.Mesh, a: T.Vector3, b: T.Vector3) {
  const delta = b.clone().sub(a)
  m.position.copy(a)
  m.scale.y = delta.length()
  m.quaternion.setFromUnitVectors(Y, delta.normalize())
}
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
export class DressForm extends T.Group {
  private fabric = new T.MeshStandardMaterial({
    color: 0x2c343e,
    vertexColors: true,
    userData: { knit: 'jersey' },
    roughness: 0.89,
  })
  private cuff = new T.MeshStandardMaterial({
    color: 0x38404a,
    vertexColors: true,
    userData: { knit: 'rib' },
    roughness: 0.98,
  })
  private complexion = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.74,
  })
  private chest = profile(
    [
      [-54, 1, 1],
      [-48, 105, 92],
      [-33, 176, 104],
      [-10, 207, 110],
      [50, 216, 118],
      [117, 214, 126],
      [190, 190, 119],
      [304, 170, 106],
      [367, 172, 111],
      [391, 169, 109],
      [402, 165, 108],
      [406, 1, 1],
    ],
    this.fabric,
  )
  private head = playerHead(this.complexion)
  private denim = new T.MeshStandardMaterial({
    color: 0x303b48,
    roughness: 0.92,
    vertexColors: true,
    userData: { knit: 'jersey' },
  })
  private trousers = new T.Group()
  private hips = profile(
    [
      [316, 120, 84],
      [366, 160, 108],
      [410, 180, 115],
      [473, 182, 123],
      [514, 154, 99],
      [537, 1, 1],
    ],
    this.denim,
  )
  private legs = [-1, 1].map(() => ({
    thigh: profile(
      [
        [0, 40],
        [0.12, 82],
        [0.23, 90],
        [0.35, 87],
        [0.51, 83],
        [0.68, 78],
        [0.82, 69],
        [0.92, 68],
        [0.98, 63],
        [1.06, 53],
        [1.13, 24],
        [1.14, 0],
      ],
      this.denim,
    ),
    shin: profile(
      [
        [0, 49],
        [0.05, 65],
        [0.14, 64],
        [0.23, 67],
        [0.42, 64],
        [0.64, 55],
        [0.86, 48],
        [0.92, 51],
        [0.97, 47],
        [1, 51],
        [1.01, 1],
      ],
      this.denim,
    ),
    shoe: profile(
      [
        [0, 1],
        [0.1, 41, 51],
        [0.27, 56, 58],
        [0.45, 52, 52],
        [0.71, 52, 34],
        [0.9, 47, 30],
        [0.98, 35, 20],
        [1, 1],
      ],
      this.fabric,
    ),
  }))
  private collar = profile(
    [
      [-54, 58, 61],
      [-58, 59, 63],
      [-59, 64, 68],
      [-56, 73, 74],
      [-50, 75, 78],
      [-45, 77, 79],
    ],
    this.cuff,
  )
  private limbs = [0, 1].map(() => ({
    upper: profile(
      [
        [-0.19, 0],
        [-0.17, 27],
        [-0.13, 45],
        [-0.07, 57],
        [0.02, 62],
        [0.16, 61],
        [0.2, 59],
        [0.23, 60],
        [0.26, 59],
        [0.31, 57],
        [0.39, 56],
        [0.51, 54],
        [0.56, 55],
        [0.61, 51],
        [0.65, 53],
        [0.67, 51],
        [0.7, 49],
        [0.74, 52],
        [0.77, 51],
        [0.82, 46],
        [0.85, 46],
        [0.91, 49],
        [0.98, 44],
        [1.03, 44],
        [1.09, 34],
        [1.13, 21],
        [1.14, 0],
      ],
      this.fabric,
    ),
    lower: profile(
      [
        [-0.15, 0],
        [-0.13, 20],
        [-0.096, 34],
        [-0.05, 43],
        [0.02, 45],
        [0.12, 46],
        [0.22, 49],
        [0.18, 44],
        [0.21, 48],
        [0.26, 48],
        [0.29, 46],
        [0.32, 47],
        [0.34, 46],
        [0.38, 44],
        [0.455, 43],
        [0.465, 38],
        [0.47, 0],
      ],
      this.fabric,
    ),
    hem: profile(
      [
        [0.36, 41],
        [0.369, 45],
        [0.4, 46],
        [0.425, 45],
        [0.431, 44],
        [0.44, 45],
        [0.476, 44],
        [0.488, 42],
        [0.489, 34],
        [0.452, 29],
      ],
      this.cuff,
    ),
  }))
  constructor(acoustic = true) {
    super()
    this.name = 'posture'
    this.add(this.chest, this.head, this.collar, this.trousers)
    this.trousers.add(this.hips)
    const seat = profile(
      [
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
      this.fabric,
    )
    seat.position.set(0, 546, 0)
    seat.rotation.z = 0.303
    seat.name = 'player.seat'
    this.trousers.add(seat)
    for (const [i, leg] of this.legs.entries()) {
      const side = i ? 1 : -1
      // Seat the deeper body above the supporting thigh. Keep both
      // feet at the same height as the picking-side knee drops.
      const knee = v(
        181 * side,
        533 + side * 45 + (i ? (acoustic ? 82 : 40) : 0),
        337,
      )
      const foot = v(side * 186, 937 + side * 58, 293)
      span(
        leg.thigh,
        v(side * 86, 438 + (i ? (acoustic ? 72 : 14) : 0), 0),
        knee,
      )
      span(leg.shin, knee, foot)
      span(
        leg.shoe,
        foot.clone().add(v(0, 28, -63)),
        foot.clone().add(v(side * 45, 60, 181)),
      )
      this.trousers.add(leg.thigh, leg.shin, leg.shoe)
    }
    for (const [i, objects] of this.limbs.entries())
      for (const [key, mesh] of Object.entries(objects)) {
        mesh.name = (i ? 'pick' : 'fret') + '.sleeve.' + key
        this.add(mesh)
      }
  }
  update(fret: HandReport | undefined, pick: HandReport | undefined) {
    for (const [i, h] of [fret, pick].entries()) {
      const { upper, lower, hem } = this.limbs[i]
      upper.visible = lower.visible = hem.visible = !!h
      if (!h) continue
      const s = v(...h.shoulder),
        e = v(...h.elbow),
        w = v(...h.wrist)
      span(upper, s, e)
      span(lower, e, w)
      span(hem, e, w)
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
  dispose() {
    this.traverse((o) => {
      if ((o as T.Mesh).isMesh) (o as T.Mesh).geometry.dispose()
    })
    for (const m of [this.fabric, this.cuff, this.complexion, this.denim])
      m.dispose()
  }
}
