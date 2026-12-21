import { holdPick, mountBlade } from './pick-arch.ts'
import { anatomy, deformAtelier } from './atelier.ts'
import { ExtendedTriangle } from 'three-mesh-bvh'
import { fitFingerboard, separatePads } from './pad-spacing.ts'
import * as T from 'three/webgpu'
import { attackDistance, padLoad } from './touch.ts'
import { armPose, DressForm, shoulderOrigin } from './posture.ts'
import corrections from './opposition.json' with { type: 'json' }
import handURL from './hand.bin?url&inline'
import {
  attribute,
  exp,
  sin,
  smoothstep,
  abs,
  vec2,
  vec3,
  float,
  output,
  vec4,
  texture,
  uniform,
  dot,
  normalWorld,
  cameraPosition,
  positionWorld,
  normalView,
  positionLocal,
  positionView,
  normalize,
  clamp as limit,
} from 'three/tsl'
import type { Point } from './music.ts'
import {
  digits,
  clamp,
  smooth,
  stringsAt,
  releaseOffset,
  loadTime,
  type Playing,
  type DigitPose,
  type HandReport,
  type StringPose,
  type Digit,
  type Stroke,
  type PerformanceFrame,
} from './performance.ts'
const V = (p: Point = [0, 0, 0]) => new T.Vector3(...p)
const vv = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
const pt = (v: T.Vector3) => v.toArray() as Point
const degree = Math.PI / 180
const rotation = (r: Point = [0, 0, 0]) =>
  new T.Quaternion().setFromEuler(
    new T.Euler(r[0] * degree, r[1] * degree, r[2] * degree),
  )
const unit = (v: T.Vector3, backup = vv(1, 0, 0)) =>
  v.lengthSq() > 0.000001 ? v.normalize() : backup.clone()
const up = vv(0, 1, 0),
  across = vv(0, 0, 1)
type Vec = T.Vector3

// HM08 bind pose, skinned topology and vertex attributes. Decode on first use only.
function unpack() {
  const b = Uint8Array.from(atob(handURL.split(',')[1]), (c) =>
    c.charCodeAt(0),
  ).buffer
  const [n, e] = new Uint32Array(b, 0, 2)
  const rest = digits.map((_, i) =>
    [0, 1, 2, 3].map((j) =>
      new T.Vector3().fromArray(new Float32Array(b, 8 + 48 * i + j * 12, 3)),
    ),
  )
  return {
    n,
    rest,
    wrist: new T.Vector3().fromArray(new Float32Array(b, 248, 3)),
    p: new Float32Array(b, 260, n * 3),
    id: new Uint8Array(b, 260 + 12 * n, n * 4),
    weight: new Uint8Array(b, 260 + 16 * n, n * 4),
    color: new Uint8Array(b, 260 + 20 * n, n * 4),
    index: new Uint16Array(b, 260 + 24 * n, e),
  }
}
let cache: ReturnType<typeof unpack>
function data() {
  return (cache ??= unpack())
}
function bind(right: boolean) {
  if (right) return anatomy()
  const { rest, id, weight } = data()
  return { rest, joints: id, weight }
}
// Project the contact onto the distal skin in bind space. The bone endpoint
// sits inside the pad and is not a reliable contact on its own.
const triangles = new Map<number, Uint16Array>()
function padHeight(
  digit: number,
  matrix: T.Matrix4,
  contact: Vec,
  right: boolean,
) {
  const { p, id, index } = right ? anatomy() : data()
  const key = digit + (right ? 5 : 0)
  let surface = triangles.get(key)
  if (!surface) {
    const ids: number[] = []
    for (let i = 0; i < index.length; i += 3)
      if (id[index[i] * 4] === 4 + digit * 3)
        ids.push(index[i], index[i + 1], index[i + 2])
    triangles.set(key, (surface = new Uint16Array(ids)))
  }
  const ray = new T.Ray(
    contact.clone().addScaledVector(up, -16),
    up.clone(),
  ).applyMatrix4(matrix.clone().invert())
  const v = V(),
    a = V(),
    b = V(),
    c = V()
  let h = Infinity
  for (let j = 0; j < surface.length; j += 3) {
    a.fromArray(p, 3 * surface[j])
    b.fromArray(p, 3 * surface[j + 1])
    c.fromArray(p, 3 * surface[j + 2])
    if (ray.intersectTriangle(a, b, c, false, v))
      h = Math.min(h, v.applyMatrix4(matrix).y)
  }
  return h
}
function axes(tangent: Vec, side: Vec, sign: number, roll = 0) {
  const x = unit(tangent.clone())
  const z = unit(
    x.clone().cross(side),
    Math.abs(x.y) < 0.9 ? up : across,
  ).multiplyScalar(sign)
  const y = unit(z.clone().cross(x)).multiplyScalar(sign)
  if (roll) {
    y.applyAxisAngle(x, roll)
    z.applyAxisAngle(x, roll)
  }
  return new T.Matrix4().makeBasis(x, y, z)
}
function transform(from: Vec, to: Vec, basis: T.Matrix4) {
  return basis.setPosition(to.clone().sub(from.clone().applyMatrix4(basis)))
}
const lengths = (chain: Vec[]) =>
  chain.slice(1).map((p, i) => p.distanceTo(chain[i]))
function solve(m: Vec, tip: Vec, end: Vec, elbow: Vec, [a, b, c]: number[]) {
  // The middle joint lives on the intersection circle of two phalanges.
  // Relax the distal angle before reaching the extension limit.
  const reach = tip.clone().sub(m)
  const reachLimit = a + b + c - 0.55
  if (reach.length() > reachLimit) {
    reach.setLength(reachLimit)
    tip.copy(m).add(reach)
  }
  const dir = unit(end.clone())
  let dip = tip.clone().addScaledVector(dir, -c)
  const limit = a + b - 0.5
  if (dip.distanceTo(m) > limit) {
    const length = reach.length()
    const x = unit(reach)
    const tangent = unit(dir.clone().addScaledVector(x, -dir.dot(x)), up)
    const cosine = clamp(
      (length * length + c * c - limit * limit) / (2 * length * c),
    )
    dir
      .copy(x)
      .multiplyScalar(cosine)
      .addScaledVector(tangent, Math.sqrt(1 - cosine * cosine))
    dip = tip.clone().addScaledVector(dir, -c)
  }
  const axis = unit(dip.clone().sub(m)),
    d = Math.max(0.001, m.distanceTo(dip))
  const pole = unit(
    elbow.clone().addScaledVector(axis, -axis.dot(elbow)),
    across,
  )
  const run = Math.max(0, Math.min(a, (d * d + a * a - b * b) / (2 * d)))
  const pip = m
    .clone()
    .addScaledVector(axis, run)
    .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - run * run)))
  if (d > a + b) pip.lerpVectors(m, dip, a / (a + b))
  return [m, pip, dip, tip]
}
// Share the required curl between the two interphalangeal joints.
// Resolve the bend from the endpoint distance instead of forcing a vertical
// last link on every idle finger. The pole keeps the curl in the palm plane.
function curlDirection(
  start: Vec,
  tip: Vec,
  pole: Vec,
  [a, b, c]: number[],
  ratio: number,
) {
  const chord = tip.clone().sub(start)
  const sq = chord.lengthSq()
  const axis = unit(chord)
  const tangent = unit(pole.clone().addScaledVector(axis, -axis.dot(pole)))
  let lo = 0,
    hi = 1.98
  for (let iteration = 0; iteration < 11; iteration++) {
    const k = (lo + hi) / 2
    const span =
      a * a +
      b * b +
      c * c +
      2 *
        (a * b * Math.cos(k) +
          b * c * Math.cos(k * ratio) +
          a * c * Math.cos(k * (1 + ratio)))
    if (span > sq) lo = k
    else hi = k
  }
  const turn = lo * (1 + ratio)
  const last =
    turn -
    Math.atan2(
      b * Math.sin(lo) + c * Math.sin(turn),
      a + b * Math.cos(lo) + c * Math.cos(turn),
    )
  return axis
    .multiplyScalar(Math.cos(last))
    .addScaledVector(tangent, -Math.sin(last))
}
// An endpoint and an independent tip direction leave the two hinges free
// to buckle in different planes. Choose the curl from reach, with both
// joints bending about the same axis. Re-evaluate after fitting the skin.
function fingerArc(
  m: Vec,
  tip: Vec,
  lens: number[],
  digit: number,
  right: boolean,
  sideways = 0,
) {
  const axis = unit(tip.clone().sub(m))
  const pole = digit
    ? vv(-0.1, 1, (digit - 2.5) * 0.117 - sideways)
    : right
      ? vv(-0.38, 0.1 - sideways, -1)
      : vv(0, -0.18, -1)
  // Project against the whole finger. Projecting only against the first
  // two links can flip the hinge as the fingertip lifts above the hand.
  pole.addScaledVector(axis, -axis.dot(pole))
  const span = tip.distanceTo(m) / (lens[0] + lens[1] + lens[2])
  const ratio = digit ? 0.69 + 0.79 * smooth((span - 0.57) / 0.29) : 0.35
  return solve(m, tip, curlDirection(m, tip, pole, lens, ratio), pole, lens)
}
function chainPose(
  cfg: DigitPose,
  m: Vec,
  tip: Vec,
  articulate: () => Vec[],
  lens: number[],
  F: Vec,
  D: Vec,
  sg: number,
) {
  if (cfg.joints) return cfg.joints.map((p) => V(p))
  if (cfg.curl) {
    const path = [m]
    let flex = 0
    for (let i = 0; i < 3; i++) {
      flex += cfg.curl[i] * degree
      const tangent = F.clone()
        .multiplyScalar(Math.cos(flex))
        .addScaledVector(D, -Math.sin(flex))
        .applyAxisAngle(D, (cfg.spread ?? 0) * degree * sg)
      path.push(path[i].clone().addScaledVector(tangent, lens[i]))
    }
    return path
  }
  if (cfg.target) tip.copy(V(cfg.target))
  tip.add(V(cfg.offset))
  tip.y += cfg.lift ?? 0
  if (cfg.spread)
    tip
      .sub(m)
      .applyAxisAngle(D, cfg.spread * degree * sg)
      .add(m)
  return articulate()
}
type Pose = {
  bones: T.Matrix4[]
  report: HandReport
  squeeze?: { point: Vec; normal: Vec; amount: number }
}
type Grip = {
  point: Vec
  bar: number
  span: number
  amount: number
  pressure: number
}
function grips(o: Playing, strings: StringPose[]) {
  const map = new Map<Digit, Grip>()
  for (const row of strings)
    if (row.finger) {
      const d = row.finger,
        prev = map.get(d)
      const point = V(row.pad)
      point.y += row.radius
      if (prev && Math.abs(point.z - prev.point.z) < 1) {
        prev.bar = 1
        prev.span = Math.max(prev.span, Math.abs(point.x - prev.point.x))
        if (point.x < prev.point.x) prev.point = point
        continue
      }
      const hit = o.strokes?.find(
        (h) => h.string === row.string && h.age >= 0 && !h.ended,
      )
      if (hit?.type === 'harmonic') point.y += 10 * smooth((hit.age - 75) / 180)
      map.set(d, { point, bar: 0, span: 0, amount: 1, pressure: row.pressure })
      if (hit?.hold) {
        const { fret, finger } = hit.hold
        const name = digits[finger === 'T' ? 0 : finger]
        // An explicitly targeted right-hand hammer can sound a note
        // above a held left-hand finger. Keep the original support.
        const tap =
          hit.player &&
          hit.player !== 'pick' &&
          o.rig?.pick?.fingers?.[hit.player]?.target
        if (tap) map.delete(d)
        if (tap || name !== d) {
          const point = V(o.spec.frames[row.string + ':' + fret].contact)
          point.z -= 5
          point.y += row.radius
          map.set(name, { point, bar: 0, span: 0, amount: 1, pressure: 1 })
        }
      }
    }
  // Brace the bending digit with the free fingers immediately behind it.
  if (o.rig?.brace)
    for (const row of strings) {
      if (!row.finger) continue
      const id = digits.indexOf(row.finger)
      for (let j = 1; j < id; j++) {
        const d = digits[id - j],
          f = row.fret - j
        if (map.has(d) || f <= (o.capo ?? 0)) continue
        const z = o.spec.scale * (1 - 2 ** (-f / 12)) - 4
        const k = row.points.findIndex((p) => p[2] >= z)
        if (k < 1) continue
        const a = V(row.points[k - 1]),
          b = V(row.points[k])
        const point = a.lerp(b, (z - a.z) / (b.z - a.z))
        point.y += row.radius
        map.set(d, {
          point,
          bar: 0,
          span: 0,
          amount: 1,
          pressure: row.pressure,
        })
      }
    }
  return map
}
function rollForGrip(contact: Map<Digit, Grip>) {
  const bar = contact.get('index')
  const middle = contact.get('middle')
  const ring = contact.get('ring')
  // With the middle on the bass side and the ring reaching the high E
  // (open G), roll toward the nut so the outer fingers can fold together.
  return bar && middle && ring
    ? smooth((-middle.point.x - 6) / 10) *
        smooth((ring.point.x - 6) / 10) *
        smooth((bar.point.z - middle.point.z + 45) / 20)
    : 0
}
function prepared(o: Playing, strings: StringPose[]) {
  const t = o.transition
  if (!t) {
    const grip = grips(o, strings)
    return { grip, roll: rollForGrip(grip) }
  }
  const start = { ...o, transition: undefined }
  const end = { ...start, motions: t.motions, fingers: t.fingers, strokes: [] }
  const from = grips(start, stringsAt(start)),
    to = grips(end, stringsAt(end))
  const u = t.amount
  if (u >= 1) return { grip: to, roll: rollForGrip(to) }
  // Start the wrist turn at release. Inferring it from airborne tips
  // alone compresses the whole turn into the last part of the change.
  const roll = T.MathUtils.lerp(rollForGrip(from), rollForGrip(to), u)
  const changingShape = from.size > 1 || to.size > 1
  // When two fingers trade strings, fan their trajectories out along
  // the neck. Leave planted fingers and one-note releases untouched.
  const changes = [...from].filter(([d, g]) => {
    const next = to.get(d)
    return next && g.point.distanceToSquared(next.point) > 0.01
  })
  const spreading = changes.length > 1
  // The entire hand translates on a moving barre. Keep the fingers just
  // clear of the wires so they travel together with the index.
  const glide =
    (from.get('index')?.span ?? 0) > 12 && (to.get('index')?.span ?? 0) > 12
  // Keep an entering or leaving finger in the moving hand's frame.
  // Otherwise the middle finger crosses the ring finger as it releases.
  const carry = glide
    ? to.get('index')!.point.z - from.get('index')!.point.z
    : 0
  const outerLane = (shape: Map<Digit, Grip>) => {
    const outer = shape.get('pinky'),
      inner = shape.get('ring')
    return outer && inner ? smooth((outer.point.x - inner.point.x + 1) / 6) : 0
  }
  const paired = outerLane(from) * outerLane(to)
  for (const [d, grip] of from) {
    const dest = to.get(d)
    if (!dest) {
      grip.amount = 1 - smooth(to.size ? u / 0.8 : u)
      grip.point.z += carry * u

      continue
    }
    grip.bar += (dest.bar - grip.bar) * u
    grip.span += (dest.span - grip.span) * u
    if (grip.point.distanceToSquared(dest.point) < 0.01) continue
    // Release pressure vertically, travel above neighbouring strings, settle.
    const arc = Math.sin(Math.PI * u) ** 2
    // The score has already eased time. Easing it again concentrates a
    // long position shift in the middle of the available window.
    const travel = grip.point.distanceTo(dest.point)
    grip.point.lerp(
      dest.point,
      glide || travel > 65 ? u : smooth((u - 0.06) / 0.88),
    )
    grip.point.y +=
      (glide
        ? 3 + 1.25 * digits.indexOf(d)
        : changingShape
          ? // One finger releasing beside planted neighbours needs only
            // enough height to clear the next fret, not a whole hand lift.
            !spreading && travel < 40 && from.size === to.size
            ? 6.5
            : 7 + 4 * digits.indexOf(d)
          : 8.8) * arc
    grip.point.x += (d === 'ring' ? 2 : -1) * arc
    if (spreading && !glide) {
      const lane = (digits.indexOf(d) - 2.5) * 8
      grip.point.z += lane * arc * (1 - smooth((travel - 60) / 85))
    }
    grip.pressure = 1 - smooth(Math.min(u, 1 - u) * 7)
  }
  if (spreading) {
    // Open the little finger toward the treble edge when its pad
    // travels past the ring finger's distal segment. Preserve anchors.
    const outer = from.get('pinky'),
      inner = from.get('ring')
    if (
      outer &&
      inner &&
      changes.some(([d]) => d === 'pinky') &&
      changes.some(([d]) => d === 'ring')
    ) {
      outer.point.x += 8 * paired * Math.sin(Math.PI * u) ** 2
    }
    // Give crossing fingertips vertical clearance while both are airborne.
    // The trajectories, including both contact endpoints, are seekable.
    const airborne = changes.sort(
      ([a], [b]) => digits.indexOf(a) - digits.indexOf(b),
    )
    for (const [i, [, g]] of airborne.entries()) {
      for (let j = 0; j < i; j++) {
        const earlier = airborne[j][1]
        const gap = earlier.point.distanceTo(g.point)
        g.point.y += 9 * smooth((13 - gap) / 9) * Math.sin(Math.PI * u) ** 2
      }
    }
  }
  for (const [d, grip] of to)
    if (!from.has(d)) {
      grip.point.z -= carry * (1 - u)

      from.set(d, { ...grip, amount: smooth(u) })
    }
  if (o.motions?.length === 1 && t.motions.length === 1) {
    // On a scale the wire rises as the pad unloads. The incoming and
    // outgoing fingers must follow that height before the free travel.
    for (const row of strings) {
      if (!row.finger) continue
      const grip = from.get(row.finger)
      if (!grip || grip.amount === 1) continue
      grip.point.y = row.pad[1] + row.radius
      grip.pressure = row.pressure
    }
  }
  return { grip: from, roll }
}
type AttackPose = {
  hybrid: boolean
  opening: number
  strings: StringPose[]
  point: Vec
  player: Digit | 'pick'
  travel: number
  sweepArc?: number
  stroke: number
}
// A physical sweep has one approach and one braking arc. Its inner
// crossings can be slower than a tremolo or skip a muted string.
function sharedSweep(a: Stroke, b: Stroke) {
  return !!(
    a.sweep &&
    b.sweep &&
    a.sweep.duration === b.sweep.duration &&
    b.sweep.offset > a.sweep.offset &&
    Math.abs(a.age + a.sweep.offset - (b.age + b.sweep.offset)) < 1e-5
  )
}
// Finite, damped response to the change of direction. Derive phase from
// the score to allow scrubbing and speed changes without stored momentum.
function recoil(age: number, peak: number) {
  if (age <= 0 || age >= peak * 5) return 0
  const t = age / peak
  return (
    Math.sin(1.83 * t) *
    Math.exp(-0.83 * t) *
    smooth(t / 0.55) *
    2.09 *
    (1 - smooth((t - 3) / 2))
  )
}
// Passive motion of an unloaded digit, in degrees from its resting arch.
// The proximal joint leads, then the two lighter segments follow and
// settle. Evaluate from stroke time so that pausing and seeking preserve
// exactly the same pose. No clock-driven drift when the hand is still.
function restingDigit(o: Playing, i: number, pick: AttackPose) {
  const strokes = o.strokes ?? []
  const lag = [0, 9, 13, 23, 34][i]
  let root = 0,
    hinge = 0,
    end = 0,
    ready = 0,
    phase = 0,
    ring = 0,
    gather = 0
  for (let k = 0; k < strokes.length; k++) {
    const h = strokes[k]
    if (h.type === 'hammer' || h.type === 'pull' || Math.abs(h.age) >= 400)
      continue
    const player = h.player ?? o.rig?.plectrum?.player ?? 'pick'
    const force = h.velocity ?? 0.85
    if (player === 'pick') {
      // One impulse on the approach and one on braking, regardless of
      // string count. Refer to the final crossing for the braking time
      // so a sustained brush does not lose its tail at the lookback limit.
      const sweep = h.sweep
      const prev = strokes[k - 1]
      if (
        !sweep &&
        h.type === 'strum' &&
        prev?.type === 'strum' &&
        prev.direction === h.direction &&
        prev.age - h.age < 65
      )
        continue
      const t = h.age - lag
      // The fingers draw in as the blade takes load. Each digit opens
      // on a different timescale, with a partial return on fast repeats.
      const outside = sweep
        ? Math.max(0, -t - sweep.offset, t + sweep.offset - sweep.duration)
        : Math.abs(t)
      gather = Math.max(gather, smooth(1 - outside / (t < 0 ? 121 : 163 + lag)))
      const entry = !sweep || sweep.offset === 0
      const exit = !sweep || Math.abs(sweep.duration - sweep.offset) < 1e-5
      if (!entry && !exit) continue
      const wide = sweep ? Math.min(1, (sweep.count - 1) / 4) : 0
      const load =
        force *
        (h.direction === 'up' ? -1 : 1) *
        (0.77 + 0.82 * wide) *
        (o.physics?.inertia ?? 1)
      // Resist acceleration, coast past the wrist, then settle.
      const trail = (dt: number, peak: number) =>
        load *
        ((entry ? recoil(dt + 75 + 18 * wide, peak) : 0) -
          (exit ? 0.82 * recoil(dt + 6, peak + 9) : 0))
      root += trail(t, 51)
      hinge += trail(t - 17, 59)
      end += trail(t - 33, 64)
    } else {
      const j = digits.indexOf(player)
      const gap = Math.abs(i - j)
      // A nearby pluck opens the fan in advance. The ring and little
      // finger share more of the effort than the index and middle.
      const near = gap === 1 && Math.min(i, j) >= 2
      const link = !j ? 0.37 : near ? 0.94 : 0.64 / Math.max(1, gap)
      const t = h.age - lag
      const reach = smooth(1 - Math.abs(t + 36) / (t < -36 ? 247 : 316))
      ready = Math.max(ready, reach * (gap ? link : 1))
      const release = t - 32
      gather = Math.max(
        gather,
        (0.44 + 0.56 * link) *
          smooth(1 - Math.abs(release) / (release < 0 ? 145 : 245)),
      )
      if (i === 4 && j === 3 && pick.hybrid) {
        // The little finger travels inward with a plucking ring finger.
        // Give it a little less reach as the ring leaves the resting fan.
        ring = Math.max(ring, smooth(1 - Math.abs(t) / (t < 0 ? 167 : 236)))
      }
      if (i === j) {
        // Positive on approach, negative on recovery. The bell tapers
        // to zero at rest and two successive attacks can overlap.
        const dt = h.age
        phase +=
          dt < 0
            ? smooth(1 - Math.abs(dt + 84) / 84)
            : -smooth(1 - Math.abs(dt - 116) / 116)
        continue
      }
      const follow = (dt: number, peak: number) =>
        force *
        link *
        (recoil(dt, peak) - 0.55 * smooth(1 - Math.abs(dt + 77) / 106))
      root += follow(t + 16, 55)
      hinge += follow(t, 61)
      end += follow(t - 17, 66)
    }
  }
  const bare = pick.player !== 'pick'
  const open = o.rig?.plectrum?.openness ?? 0
  const swing = bare
    ? [0, 7.5, 8.6, 11.2, 13][i]
    : pick.hybrid
      ? [0, 0, 2.9, 4.6, 6.2][i]
      : [0, 0, 4.5, 7, 9][i] * (1 + 0.25 * open)
  // There is more room to uncurl as the pick clears the treble edge.
  // Keep some of the curl for a fast repeat or a prepared pinch.
  const room = smooth((pick.point.x + 21) / 46)
  const slack = pick.hybrid
    ? 0
    : (1 - gather) *
      (bare
        ? [0, 1.3, 2.6, 4.3, 6.1][i] * (1 - 0.68 * ready)
        : [0, 0, 3.8, 7.4, 9.3][i] * (1 - open) * (0.77 + 0.54 * room))
  const lead = Math.tanh(root)
  const carry = Math.tanh(hinge)
  const tip = Math.tanh(end)
  return {
    mcp: swing * (0.42 * lead - 0.15 * ready) + 3 * ring - 0.14 * slack,
    pip: swing * (0.87 * carry - 0.3 * ready) - slack + 7 * ring,
    dip:
      swing * (0.45 * tip + 0.12 * carry - 0.18 * ready) -
      0.37 * slack +
      3.2 * ring,
    spread: (i - 2) * (0.72 * ready - 1.14 * lead + 0.15 * slack) - 5.5 * ring,
    phase: Math.tanh(phase),
    ready,
  }
}

function pickStroke(o: Playing, strings: StringPose[]) {
  const pick = o.rig?.plectrum
  const attacks = (o.strokes ?? []).filter(
    (h) => !['hammer', 'pull'].includes(h.type ?? ''),
  )
  const closest = attacks.reduce<Stroke | undefined>(
    (a, h) => (!a || Math.abs(h.age) < Math.abs(a.age) ? h : a),
    undefined,
  )
  const hybrid = pick?.hybrid ?? closest?.hybrid ?? false
  const hits = hybrid
    ? attacks.filter((h) => (h.player ?? pick?.player ?? 'pick') === 'pick')
    : attacks
  const prior = hits.filter((h) => h.age >= 0).at(-1)
  const next = hits.find((h) => h.age < 0)
  // Follow the contact at release, not the subsequent oscillation. Project
  // the actual string modes at the instant of release, independent of seek time.
  const index = prior ? hits.indexOf(prior) : -1
  const playerOf = (h: Stroke) => h.player ?? pick?.player ?? 'pick'
  const direction = (h: Stroke) => (h.direction === 'up' ? -1 : 1)
  const linked = (a?: Stroke, b?: Stroke) =>
    a &&
    b &&
    a.age > b.age &&
    (sharedSweep(a, b) || a.age - b.age < 65) &&
    direction(a) === direction(b) &&
    (a.string - b.string) * direction(a) > 0 &&
    playerOf(a) === 'pick' &&
    playerOf(b) === 'pick'
  function at(h: Stroke): AttackPose {
    const player = playerOf(h),
      dir = direction(h)
    const row = strings[6 - h.string]
    const point = V(row.pickRest)
    // A previous pluck on this wire can have a different attack lane.
    // Never let a ringing thumb note pull an approaching blade sideways.
    const d = attackDistance(o.spec.id, 'pick', pick?.distance, hybrid)
    if (
      player === 'pick' &&
      (hybrid || Math.abs(row.saddle[2] - point.z - d) > 0.01)
    ) {
      point.lerpVectors(
        V(row.wire),
        V(row.saddle),
        T.MathUtils.clamp(1 - d / (row.saddle[2] - row.wire[2]), 0.04, 0.96),
      )
    }
    const sweep = Math.tanh(h.age / 39)
    const approach = dir * sweep
    if (player !== 'pick') {
      point.lerp(
        V(row.pick),
        1 - smooth(Math.abs(h.age) / (h.age < 0 ? 7 : 1.8)),
      )
      point.x += (pick?.travel ?? 4.8) * approach
      point.y += 0.15 + sweep * sweep * 6.8
    } else {
      const shift = hits.length
        ? releaseOffset(h, row, o.physics, pick?.depth, !!o.transition)
        : 0
      point.x += shift
      point.y +=
        row.radius +
        0.12 -
        (o.physics?.strings?.[h.string]?.polarization ?? 0.23) * shift
      if (h.type === 'harmonic')
        point.lerp(V(row.pick), 1 - smooth(Math.abs(h.age) / 12))
    }
    return {
      strings,
      hybrid,
      opening: 0,
      point,
      player,
      travel: approach,
      stroke: dir,
    }
  }
  const current = at(
    prior ??
      next ?? {
        age: -220,
        string: hybrid ? 4 : 3,
        player: hybrid ? 'pick' : undefined,
      },
  )
  const depth = pick?.depth ?? 1.25
  function clear(p: AttackPose, age: number, neighbor?: Stroke, h?: Stroke) {
    if (p.player !== 'pick') return
    // Match the end velocity of a sweep. The hand rolls over the string
    // plane and decelerates into the reversal, with a quiet return arc.
    const span = h && neighbor ? Math.abs(h.age - neighbor.age) : 0
    const strum =
      h && neighbor && (age < 0 ? linked(h, neighbor) : linked(neighbor, h))
    const effort = h ? (h.velocity ?? 0.85) : 0.85
    const recovery = smooth((Math.abs(age) - 140) / 160)
    // Let the wrist brake just beyond the last string. A long follow-through
    // sends the outside fingers through the selector on the return.
    const reach =
      pick?.travel ?? (strum ? 10.8 - recovery : 8) * (0.7 + 0.36 * effort)
    const speed =
      strum && span
        ? T.MathUtils.lerp(Math.min(0.7, 10 / span), 0.205, recovery)
        : 0.205
    const u = Math.tanh((age * speed) / Math.max(0.01, reach))
    const settle = smooth(Math.abs(age) / 225)
    p.point.x += p.stroke * reach * u * (1 - 0.13 * settle)
    p.point.y +=
      6.8 * u * u + 1.6 * settle - (depth - 1.25) * Math.sin(Math.PI * u) ** 2
    // Follow-through rides back toward the bridge as the pick rolls
    // off its edge. Settle after the reversal, well away from the wire.
    const lag = age > 0 ? recoil(age, 46) * effort : 0
    p.point.z += p.stroke * (2.1 * u + 1.45 * lag)
    p.point.y += lag * (strum ? 2.0 : 1.15)
    p.travel = p.stroke * u
  }
  if (next && prior) {
    const b = at(next)
    const span = prior.age - next.age
    const k = prior.age / span
    const joined = linked(prior, next)
    // Match velocities on either side of a string when sweep speed
    // varies. Monotone cubic interpolation stays between the two lanes.
    let w = smooth(k)
    if (joined) {
      const a = hits[index - 1],
        c = hits[index + 2]
      const speed = (prior.string - next.string) / span
      const tangent = (v: number) => (2 * v) / (speed + v)
      const left = linked(a, prior)
        ? tangent((a.string - prior.string) / (a.age - prior.age))
        : 1
      const right = linked(next, c)
        ? tangent((next.string - c.string) / (next.age - c.age))
        : 1
      w += k * (1 - k) * ((1 - k) * left - k * right)
    }
    if (!joined) {
      clear(current, prior.age, hits[index - 1], prior)
      clear(b, next.age, hits[index + 2], next)
    }
    current.point.lerp(b.point, w)
    if (joined) {
      const flex = Math.sin(Math.PI * k) ** 2
      // A skipped string must clear the blade even in a fast rake.
      current.point.y +=
        (Math.abs(prior.string - next.string) > 1 ? 4 + depth : -0.15 * depth) *
        flex
      // A shallow downwards arc between constrained release points.
      current.point.x -=
        (0.00981 * (o.physics?.gravity ?? 1) * Math.min(32, span) ** 2 * flex) /
        12
    }
    current.travel = joined
      ? 0
      : current.travel + (b.travel - current.travel) * w
    current.stroke += (b.stroke - current.stroke) * w
    if (k > 0.5) current.player = b.player
  } else if (prior) clear(current, prior.age, hits[index - 1], prior)
  else if (next) clear(current, next.age, hits[1], next)
  else clear(current, -220)
  // Carry the wrist through a group of strings. Each hand-off uses
  // the same angle on both sides of release, even in a very slow brush.
  if (current.player === 'pick' && !hybrid) {
    let roll = 0
    const continuous = prior && next && sharedSweep(prior, next)
    const blend =
      prior && next && !continuous
        ? smooth(prior.age / (prior.age - next.age))
        : 0
    for (const h of [prior, next]) {
      if (!h?.sweep || playerOf(h) !== 'pick') continue
      if (h === next && continuous) continue
      const t = h.age + h.sweep.offset
      const duration = h.sweep.duration
      const size = Math.min(1, (h.sweep.count - 1) / 4)
      const outside = Math.max(0, -t, t - duration)
      const weight = smooth(1 - outside / (t < 0 ? 126 : 164))
      const progress = T.MathUtils.clamp((t + 36) / (duration + 72), 0, 1)
      const presence =
        prior && next && !continuous ? (h === prior ? 1 - blend : blend) : 1
      roll += direction(h) * size * weight * presence * (2 * progress - 1)
    }
    current.sweepArc = roll
    current.travel += 2.3 * roll
  }
  if (hybrid) {
    // A solo finger cannot plant while the blade is parked over its
    // string. Move the suspended grip with the active finger fan, leaving
    // the pick trajectory untouched at every written blade contact.
    const clearance = smooth(
      Math.min(prior?.age ?? Infinity, -(next?.age ?? -Infinity)) / 90,
    )
    let total = 0,
      lateral = 0,
      ceiling = Infinity
    for (const h of attacks) {
      const digit = playerOf(h)
      if (digit !== 'middle' && digit !== 'ring') continue
      const w = smooth(1 - Math.abs(h.age) / 165)
      const x = strings[6 - h.string].pickRest[0] - (digit === 'ring' ? 30 : 19)
      ceiling = Math.min(
        ceiling,
        strings[6 - h.string].pickRest[0] - 7.8 + (1 - w) * 85,
      )
      total += w
      lateral += w * x
    }
    if (total > 0) {
      const w = clearance * Math.min(total, 1)
      current.point.x = T.MathUtils.lerp(
        current.point.x,
        Math.min(ceiling, lateral / total),
        w,
      )
      const open = smooth((lateral / total - ceiling) / 10)
      current.opening = open * w
      // Roll the palm and float the grip toward the neck to make
      // room for a wide middle/ring interval without straightening the ring.
      const parked =
        strings[2].saddle[2] -
        attackDistance(o.spec.id, 'pick', pick?.distance, true) -
        2.1
      current.point.z =
        T.MathUtils.lerp(current.point.z, parked, w) - 4 * current.opening
      current.point.x += 2 * current.opening
      current.travel = T.MathUtils.lerp(current.travel, -1, w)
      current.stroke = T.MathUtils.lerp(current.stroke, 1, w)
      current.point.y = T.MathUtils.lerp(current.point.y, 7.5 - 2 * open, w)
    }
  }
  if (pick?.target) current.point.copy(V(pick.target))
  current.point.add(V(pick?.offset))
  return current
}
// The blade's Y axis is tip-to-grip. The broad face is almost
// parallel to the strings. Its local Z axis points thumb to index.
// A small deviation around the wrist shares each sweep with the elbow.
// Drive it from travel across the instrument rather than a per-string pulse.
function wristTurn(pick: AttackPose) {
  // Swing about the proximal wrist on broad strokes. With the grip
  // solved from the blade this keeps the wrist behind the moving edge.
  const arc = pick.sweepArc ?? 0
  const deviation = 0.0018 * pick.point.x - 0.028 - 0.085 * arc
  const roll = 0.016 * pick.travel + 0.023 * pick.stroke
  return new T.Quaternion().setFromEuler(
    new T.Euler(roll, deviation, 0.01 * pick.travel + 0.14 * arc, 'YXZ'),
  )
}
// Explicit palm placement has independent hand and blade targets.
// Keep the user’s placement and solve those reaches individually.
function useArch(o: Playing, pick: AttackPose) {
  const palm = o.rig?.pick
  return (
    pick.player === 'pick' &&
    !palm?.origin &&
    !palm?.wrist &&
    !palm?.rotation &&
    !palm?.offset
  )
}
function bladeRotation(o: Playing, pick: AttackPose) {
  const turn = o.rig?.plectrum?.rotation
  if (turn) return rotation(turn)
  if (useArch(o, pick)) {
    const turn = wristTurn(pick)
    if (pick.hybrid)
      turn.multiply(
        new T.Quaternion().setFromAxisAngle(
          vv(0, 0, 1),
          0.05 + 0.2 * pick.opening,
        ),
      )
    return mountBlade(
      turn,
      (-3 * pick.stroke + pick.travel * 1.3) * degree,
      o.rig?.plectrum?.openness,
    )
  }
  return wristTurn(pick).multiply(
    new T.Quaternion().setFromEuler(
      new T.Euler(
        5 * degree,
        75.41 * degree,
        (-3.0 * pick.stroke + pick.travel * 1.3) * degree,
        'ZXY',
      ),
    ),
  )
}
function stringsBend(rows: StringPose[]) {
  return rows.reduce(
    (best, r) => (Math.abs(r.offset) > Math.abs(best) ? r.offset : best),
    0,
  )
}
// Solve one reach envelope per hand. All four fingers share the palm
// translation but retain separate attack, lift and recovery trajectories.
function fingerEnvelope(o: Playing) {
  const notes = (o.strokes ?? []).filter(
    (h) => h.type !== 'hammer' && h.type !== 'pull' && Math.abs(h.age) < 300,
  )
  const player = (h: Stroke) => h.player ?? o.rig?.plectrum?.player
  let carry = 0,
    brush = 0,
    reach = 0,
    retreat = 0,
    load = 0,
    bass = 0,
    treble = 0,
    opening = 0,
    tuck = 0
  let maxRetreat = Infinity,
    thumbReach = 0,
    bassStroke = 0,
    bassCrossing = 0,
    drive = 0
  // Roll onto the side of the pad across the basses. Leading with the
  // saddle on the inner strings leaves room to flex the end joint.
  function prepareBass(string: number, amount: number) {
    if (string < 4 || string > 6) return
    bassStroke = Math.max(bassStroke, amount)
    bassCrossing = Math.max(bassCrossing, Math.sqrt((6 - string) / 2) * amount)
  }
  for (const h of notes) {
    const d = player(h),
      age = Math.abs(h.age),
      u = smooth(1 - age / 142),
      w = smooth(1 - age / 115)
    load = Math.max(
      load,
      (h.velocity ?? 0.85) * smooth(1 - Math.abs(h.age - 19) / 143),
    )
    if (d === 'thumb') {
      thumbReach = Math.max(thumbReach, w)
      prepareBass(h.string, w)
      if (h.type === 'pluck' && h.age > 0) {
        const forward = smooth(h.age / 44) * smooth(1 - (h.age - 44) / 132)
        drive = Math.max(
          drive,
          forward * smooth((6 - h.string) / 2) * (h.velocity ?? 0.85),
        )
      }
      // Brake a thumb brush in time to plant the fingers on the next
      // attack. A simultaneous pinch keeps those fingers independent.
      let weight = u,
        pinch = false
      if (h.string <= 3 && u)
        for (const other of notes) {
          const finger = player(other)
          if (!finger || finger === 'pick' || finger === 'thumb') continue
          const span = Math.abs(h.age - other.age)
          if (span <= 1) pinch = true
          else if (span < 142)
            weight = Math.min(weight, smooth(Math.abs(other.age) / span))
        }
      if (!pinch) brush = Math.max(brush, (3.7 - h.string) * weight)
      carry = Math.max(carry, (3.85 - h.string) * weight)
      // Cap only this pinch. A neighbouring sweep must finish its own
      // motion even if the next bass note is already preparing.
      const edge = notes.find(
        (a) => player(a) === 'middle' && Math.abs(a.age - h.age) <= 1,
      )
      const target = (4.95 - h.string) * 9.5
      const limit = edge ? Math.max(0, 5 + (3 - edge.string) * 9.5) : Infinity
      reach = Math.max(reach, Math.min(target, limit) * weight)
      maxRetreat = Math.min(
        maxRetreat,
        Math.max(0, h.string - 4.4) * 10 + 30 * (1 - w),
      )
    } else if (d && d !== 'pick') {
      retreat = Math.max(
        retreat,
        (h.string - (d === 'middle' ? 3 : 4)) * 10 * u,
      )
      if (d === 'middle') {
        bass = Math.max(bass, (h.string - 4) * w)
      }
      if (d === 'ring') {
        treble = Math.max(treble, (3 - h.string) * w)
        tuck = Math.max(tuck, (h.string - 4) * smooth(1 - age / 170))
      }
      if (d === 'index')
        opening = Math.max(opening, (3 - h.string) * smooth(1 - age / 157))
    }
  }
  // Silent plants have no pluck in the stroke list. They still have
  // to approach the string with the same side of the thumb.
  const stop = o.damping?.find((h) => h.player === 'thumb' && h.string >= 4)
  const bassStop = stop ? (stop.velocity ?? 1) : 0
  if (stop) prepareBass(stop.string, bassStop)
  // Keep both edges of the interval reachable. Lift and centre the
  // knuckles for a stretched middle/ring pinch across the whole neck.
  const span = smooth((bass + treble - 2) / 2)
  retreat = Math.min(retreat, maxRetreat) * (1 - 0.66 * span)
  return {
    carry,
    thumbReach,
    bassStroke,
    bassCrossing,
    bassStop,
    drive,
    follow: smooth(brush / 2.4),
    opposition: smooth(bass),
    tuck,
    opening,
    x: reach - retreat,
    y: retreat * 0.27 + 9 * span - reach * 0.14 - 0.8 * load,
  }
}
// Use both neighbours so rapid crossings remain continuous at the midpoint.
function freeStroke(
  o: Playing,
  strings: StringPose[],
  name: Digit,
  i: number,
  ref: Vec,
  fan: ReturnType<typeof fingerEnvelope> | undefined,
) {
  const hybrid = !fan
  const cfg = o.rig?.plectrum
  const distance = attackDistance(o.spec.id, name, cfg?.distance)
  const rest = vv(
    [-21, 4, 13, 22, 31][i],
    ref.y + [8, 10, 11, 12, 13][i],
    o.spec.scale - distance,
  )
  if (fan) {
    // Let the shorter fifth finger curl up alongside the ring finger.
    // Release the neighbouring tendons a little as a finger extends.
    rest.x += [6, -3, -3, -4, -9][i]
    rest.y += [1.5, -0.8, 0.45, 3.1, 12.8][i]
    rest.z += [-2, -6, -5, -2, -10][i]
    if (i) {
      // Let the waiting fingers flex into the palm as the thumb rolls
      // across the basses. Authored attacks blend out the rest pose.
      const tuck = fan.thumbReach * (1 - fan.tuck)
      rest.x += [0, 3.4, 1.8, 0.8, 0][i] * tuck
      rest.y += [0, 1.9, 1.6, 1.1, 0][i] * tuck
    }
    if (!i) {
      // Make room for the index travelling behind the thumb towards bass.
      const cross = smooth(-fan.x / 14)
      rest.x -= 6 * cross
      rest.z -= 6 * cross
      rest.y += 2 * cross
    }
    if (i) {
      let coupling = 0
      for (const h of o.strokes ?? []) {
        if (
          !h.player ||
          h.player === 'pick' ||
          h.type === 'hammer' ||
          h.type === 'pull'
        )
          continue
        const j = digits.indexOf(h.player)
        if (j < 1 || Math.abs(j - i) !== 1) continue
        const age = h.age - (i > j ? 17 : 10)
        const follow = smooth(1 - Math.abs(age) / (age < 0 ? 132 : 194))
        coupling += follow * (h.velocity ?? 0.85)
      }
      const load = Math.tanh(coupling)
      rest.y -= load * (i === 4 ? 4.6 : 2.2)
      rest.x += load * (i >= 3 ? 2.4 : 1.1)
      rest.z -= load * 1.2
    }
  }
  if (hybrid) {
    rest.x = ref.x + [0, 0, 19, 28, 32][i]
    rest.y = ref.y + [0, 0, 15, 21, 32][i]
    rest.z = ref.z + [0, 0, 20, 39, 53][i]
    if (i === 2) {
      // When the ring closes under the palm, keep the idle middle
      // knuckle clear of its path on adjacent strings.
      let open = 0
      for (const h of o.strokes ?? []) {
        if (h.player !== 'ring' || h.type === 'hammer' || h.type === 'pull')
          continue
        open = Math.max(
          open,
          smooth(1 - Math.abs(h.age) / 160) *
            smooth((29 - (strings[6 - h.string].pickRest[0] - ref.x)) / 10),
        )
      }
      rest.x += 3 * open
      rest.z -= 6 * open
    }
  }
  if (i && fan) {
    rest.x += fan.carry * 8.5
    rest.y += fan.carry * 2
    if (i === 2) {
      rest.x -= 14 * fan.tuck
      rest.z -= fan.tuck
    }
    if (i > 1) {
      rest.x += fan.opening * 4
      rest.z += fan.opening * 2
      rest.y += fan.opening * 2.5
    }
  }
  const notes = (o.strokes ?? []).filter(
    (h) =>
      h.type !== 'hammer' &&
      h.type !== 'pull' &&
      (h.player ?? cfg?.player) === name,
  )
  const last = notes.findLast((h) => h.age >= 0)
  const next = notes.find((h) => h.age < 0)
  const direction = (h: Stroke) => (h.direction === 'up' ? -1 : 1)
  function target(h: Stroke) {
    const row = strings[6 - h.string]
    const p = V(row.pickRest)
    // A vibrating string may still report another digit's pluck point.
    // Project the resting wire to this finger's lane during preparation.
    const z = row.saddle[2] - distance
    const k = (z - row.wire[2]) / (row.saddle[2] - row.wire[2])
    p.lerpVectors(V(row.wire), V(row.saddle), T.MathUtils.clamp(k, 0.04, 0.96))
    if (Math.abs(row.pick[2] - p.z) < 0.5) {
      if (h.age <= 0)
        p.lerp(V(row.pick), 1 - smooth((-h.age - loadTime(h)) / 18))
      else if (h.age < 22) {
        // After release the pad continues forward while the wire
        // oscillates freely. Following the live wave makes the nail jitter.
        const drift =
          releaseOffset(h, row, o.physics, cfg?.depth) *
          (1 - smooth(h.age / 22))
        p.x += drift
        p.y -= (o.physics?.strings?.[h.string]?.polarization ?? 0.23) * drift
      }
    }
    p.y += row.radius
    return p
  }
  // Stagger the joints and clear the string on a shorter path at
  // speed. The release stays on the score. Adjacent digits overlap.
  const preparation = [178, 148, 157, 171, 186][i],
    recovery = [263, 201, 217, 233, 248][i]
  function arc(h: Stroke) {
    const t = h.age
    const plant = h.type === 'pluck' ? loadTime(h) : 0
    const approach = Math.max(0, -t - plant)
    const follow = plant ? [47, 16, 18, 23, 26][i] : 0
    const u = smooth(
      1 -
        (t < 0
          ? approach / (preparation - plant)
          : Math.max(0, t - follow) / (recovery - follow)),
    )
    const force = 0.55 + 0.55 * (h.velocity ?? 0.85)
    let travel = (cfg?.travel ?? (i ? 6.1 : plant ? 8.6 : 7.3)) * force
    const carry = h.following
    const brush = !i && h.type === 'strum' && h.string < 3 && direction(h) > 0
    const returnArc =
      !i && t > 0 && carry && carry.gap > 200 && h.type !== 'strum'
    if (brush && t > 0) travel *= 0.68
    if (returnArc) {
      const skip = h.string - carry.string
      travel *=
        1 +
        (0.12 * Math.sign(skip) -
          (skip === 0 ? 0.16 : 0) -
          (carry.pinch ? 0.07 : 0)) *
          smooth(t / 54)
    }
    const p = target(h)
    if (t < 0) {
      // The leading knuckle arrives first. Unroll the pad into the
      // string, then curl it back towards the palm on a different arc.
      const ready = smooth(approach / (preparation - plant))
      p.z += (i ? 1.85 : -1.5) * Math.sin(Math.PI * ready)
      p.x -= direction(h) * travel * 0.56 * smooth(approach / 60)
      p.y += (i ? 6.2 : 7.35) * smooth(approach / 74)
      if (plant)
        p.y += 0.48 * smooth(approach / 9) * (1 - smooth(approach / 44))
    } else {
      const releaseTime = [30, 24, 27, 30, 33][i]
      const flex = recoil(t, releaseTime * 1.85)
      p.x += direction(h) * travel * Math.tanh(t / releaseTime)
      p.y += (i ? 10 : 7) * force * smooth(t / (2.45 * releaseTime))
      if (i && plant && !hybrid) {
        p.z -= force * (1.2 + 0.33 * i) * flex
        p.y += 1.38 * force * flex
      }
      if (plant) {
        // Carry the pad clear on the release tangent. Use a faster first
        // millimetre of recoil to keep the returning wire out of the pad.
        p.y +=
          (i ? 1.45 : 1.98) *
          (1 - Math.exp(-t / (i ? 7 : 4.6))) *
          (1 - smooth(t / 77))
      }
      // Clear the treble edge on the exit of a sweep before the
      // fingers uncurl. Return around the web, away from the palm.
      if (brush) {
        p.z -= 7 * smooth(t / 62)
        p.y -= 0.55 * smooth(t / 60)
      }
      if (!i && plant && !hybrid) {
        // A free stroke escapes around the pad before the wrist resets.
        // Travel toward the neck as the tip clears the ringing bass.
        const room = smooth((-strings[6 - h.string].pickRest[0] + 3) / 24)
        const escape = smooth(t / 58) * (1 - smooth((t - 59) / 135))
        p.x += direction(h) * (0.45 + 3.6 * room) * force * escape
        p.y += (0.92 + 4.4 * room) * force * escape
        p.z -= 2.3 * escape
      }
      if (returnArc) {
        const go =
          smooth((t - follow) / (118 - follow)) * smooth((carry.gap - t) / 124)
        const lane = strings[6 - carry.string].pickRest[0]
        const anticipation = smooth((1000 - carry.gap) / 510)
        p.x += (lane - p.x) * go * anticipation * 0.34
        p.y +=
          (carry.pinch
            ? 1.2
            : carry.brush
              ? 2
              : carry.string === h.string
                ? -1
                : 0.4) * go
        p.z -= go * (carry.string === h.string ? 1.6 : 3.7)
      }
    }
    return { p: p.lerp(rest, 1 - u), u }
  }
  let pos = last || next ? arc((last ?? next)!) : { p: rest, u: 0 }
  if (last && next) {
    const span = last.age - next.age,
      phase = last.age / span
    const brush =
      (span < 70 || sharedSweep(last, next)) &&
      direction(last) === direction(next) &&
      (last.string - next.string) * direction(last) > 0
    if (brush) {
      pos = { p: target(last).lerp(target(next), phase), u: 1 }
      const skipped = Math.abs(last.string - next.string) - 1
      if (skipped)
        pos.p.y += 5.5 * smooth(Math.min(phase, 1 - phase) * (skipped + 1))
    } else {
      const dest = arc(next)
      // Crossfade only inside the overlap of the two gestures. An
      // arbitrarily long preceding sustain cannot dilute the next attack.
      const plant =
        next.type === 'pluck' ? Math.min(loadTime(next), span * 0.57) : 0
      const start = Math.max(Math.min(12, span * 0.17), span - preparation)
      const end = Math.min(span - plant, recovery)
      const t =
        end > start
          ? smooth((last.age - start) / (end - start))
          : Number(last.age >= recovery)
      pos.p.lerp(dest.p, t)
      pos.u = T.MathUtils.lerp(pos.u, dest.u, t)
    }
  }
  // Alternating adjacent fingers on the same string need room for
  // one pad to pass the other. Fan the airborne finger toward its own
  // side of the string contact, keeping both release targets fixed.
  if (i === 2 || i === 3) {
    const neighbor = i === 2 ? 'ring' : 'middle'
    for (const h of o.strokes ?? []) {
      if (
        h.type === 'hammer' ||
        h.type === 'pull' ||
        (h.player ?? cfg?.player) !== neighbor
      )
        continue
      for (const note of [last, next]) {
        if (!note || note.string !== h.string) continue
        const span = Math.abs(note.age - h.age)
        if (span >= 115) continue
        const close = smooth(1 - Math.abs(h.age) / 76) * smooth(1 - span / 115)
        pos.p.z +=
          (i === 2 ? -1 : 1) * 4 * close * smooth(Math.abs(note.age) / 40)
      }
    }
  }
  if (i && fan) {
    pos.p.lerp(rest, fan.follow)
    pos.u *= 1 - fan.follow
  }
  const stop = o.damping?.find((h) => h.player === name)
  if (stop && !hybrid) {
    const plant = target(stop)
    // Straight into the surface with no tangential release.
    const load = stop.velocity ?? 1
    // Keep the pad above the wire until the last few milliseconds.
    // The thumb and little finger stop at tangent height.
    plant.y += 4 * smooth(-stop.age / 55) - (i === 0 || i === 4 ? 0 : 0.42)
    pos.p.lerp(plant, load)
    pos.u += (1 - pos.u) * load
  }
  if (
    !stop &&
    next?.type === 'pluck' &&
    !hybrid &&
    next.age >= -loadTime(next) - 17
  ) {
    const t = next.age + loadTime(next)
    const pressed = smooth(1 + Math.min(0, t) / 12)
    pos.p.y -=
      pressed *
      (0.015 + 0.085 * smooth(t / loadTime(next)) * (next.velocity ?? 0.85))
  } else if (!stop && last?.type === 'pluck' && !hybrid && last.age < 5) {
    pos.p.y -=
      (0.015 + 0.085 * (last.velocity ?? 0.85)) * (1 - smooth(last.age / 5))
  }
  const surface = pos.p
  const tip = surface.clone()
  // The skinned fingertip extends beyond its last joint. Compensate
  // in the contact plane before fitting pad height against the wire.
  const across = T.MathUtils.clamp(surface.x / 22, -1, 1)
  tip.z +=
    (i === 0
      ? -4
      : i === 1
        ? 1.5 + across + 1.8 * smooth(across)
        : i === 2
          ? 4.15
          : 3) * pos.u
  tip.x +=
    ([2.55, -3.1, -4.3, -3, 0][i] +
      across * (i === 1 ? 2.2 : i === 2 ? 2.8 : 0)) *
    pos.u
  tip.y += [1.8, 1, 1, 1, 0.18][i] * pos.u
  if (hybrid) {
    // Keep the free fingers on the outside of the grip throughout a
    // crossing. Slide along the return arc as the wrist passes them.
    // Roll the ring pad outwards over the treble edge as the pick
    // crosses to the bass. Otherwise the near side catches the B string.
    if (i === 3)
      tip.x +=
        2.4 * smooth((across - 0.4) / 0.6) * smooth((-ref.x - 5) / 14) * pos.u
    const airborne = smooth(
      Math.min(Math.abs(last?.age ?? 150), Math.abs(next?.age ?? 150)) / 56,
    )
    const gap = 3.8 + [0, 0, 9, 17, 22][i] * airborne
    const correction = Math.max(0, ref.x + gap - tip.x)
    tip.x += correction
    tip.z += Math.min(7, correction * 0.4)
    tip.y += Math.min(6, correction * 0.24)
    pos.u *= 1 - smooth(correction / 4)
  }
  if (!i && fan) {
    // Present the radial edge of the pulp. Roll through the contact
    // instead of pressing the very end of the thumb into the wire.
    const active =
      next?.type === 'pluck' ? smooth(1 - Math.max(0, -next.age - 40) / 117) : 0
    const hit =
      last?.type === 'pluck' ? smooth(1 - Math.abs(last.age) / 126) : 0
    const press = Math.max(active, hit)
    tip.x += 0.65 * press
    tip.z -= 3.4 * press
  }
  // A moving surface coordinate stops being a contact target once
  // the finger releases. Applying the wire fit during flight can jump
  // between the edge of the nail and a missed projection.
  let contact = pos.u
  if (!i && fan) {
    const since = last?.age ?? Infinity,
      until = -(next?.age ?? -Infinity)
    const sweep =
      last &&
      next &&
      (since + until < 70 || sharedSweep(last, next)) &&
      direction(last) === direction(next) &&
      (last.string - next.string) * direction(last) > 0
    const supported = sweep
      ? 1
      : Math.max(
          1 -
            smooth(
              Math.max(0, since - (last?.type === 'pluck' ? 12 : 2)) /
                (last?.type === 'pluck' ? 52 : 18),
            ),
          1 -
            smooth(
              Math.max(
                0,
                until - (next?.type === 'pluck' ? loadTime(next) : 5),
              ) / 36,
            ),
          stop?.velocity ?? 0,
        )
    contact = Math.min(pos.u, 0.6 + 0.4 * supported)
  }
  return { tip, surface, weight: contact }
}
function poseHand(
  o: Playing,
  right: boolean,
  contact: Map<Digit, Grip>,
  pick: AttackPose,
  palmRoll = 0,
  loadSource = o,
): Pose {
  const { rest } = bind(right)
  const { wrist } = right ? anatomy() : data()
  const hand = (right ? o.rig?.pick : o.rig?.fret) ?? {}
  const sg = right ? -1 : 1
  const isPick = pick.player === 'pick'
  // Supinate toward the bass edge when the shorter little finger must reach it.
  const little = contact.get('pinky')
  // Rest poses for a single line and a chord differ. Crossfade the
  // underlying palm and every unassigned finger, not just the active tips.
  const blend = o.transition?.amount ?? 0
  const line = right
    ? 0
    : T.MathUtils.lerp(
        o.motions?.length === 1 ? 1 : 0,
        o.transition?.motions.length === 1 ? 1 : 0,
        blend,
      )
  const planted = (motions: Playing['motions']) =>
    motions?.some((m) => m.fret > (o.capo ?? 0)) ? 1 : 0
  const occupied = T.MathUtils.lerp(
    planted(o.motions),
    planted(o.transition?.motions),
    blend,
  )
  const reach =
    !right && little ? little.amount * smooth((16 - little.point.x) / 38) : 0
  // The treble side of the palm must clear the speaking strings.
  // Limit axial turn when the little finger reaches a bass string
  // behind a planted barre or where fret spacing narrows.
  const bar = !right && contact.get('index')
  const barWeight = bar ? bar.amount * bar.bar : 0
  const extension = bar
    ? Math.max(smooth((bar.span - 10) / 15), smooth((10 - bar.point.x) / 17))
    : 0
  const high = little ? little.amount * smooth((little.point.z - 180) / 125) : 0
  const turn = T.MathUtils.lerp(-0.46, -0.198, Math.max(barWeight, high))
  // Match the whole palm to the contact pattern. Fade the correction
  // with the landing and departing fingers, including mid-change seeks.
  const middle = contact.get('middle')
  const ring = contact.get('ring')
  const freePalm = !right && !hand.origin && !hand.wrist
  const wideGrip = freePalm ? palmRoll : 0
  const trebleBarre =
    freePalm && middle && ring
      ? barWeight * (1 - extension) * Math.min(middle.amount, ring.amount)
      : 0
  const rot = rotation(hand.rotation).multiply(
    new T.Quaternion().setFromAxisAngle(
      up,
      T.MathUtils.lerp(turn, -0.31, line) * reach,
    ),
  )
  if (wideGrip || trebleBarre)
    rot.premultiply(
      new T.Quaternion().setFromAxisAngle(
        up,
        wideGrip * 0.61 - trebleBarre * 0.01,
      ),
    )
  if (right && isPick) rot.premultiply(wristTurn(pick))
  // Bring the wrist out from under the neck when reaching across it.
  // At the heel the elbow must lead back toward the nut.
  const heel = (ms: Playing['motions']) =>
    smooth(((ms?.reduce((v, m) => Math.max(v, m.fret), 0) ?? 0) - 8) / 5)
  const upper = freePalm
    ? T.MathUtils.lerp(heel(o.motions), heel(o.transition?.motions), blend) *
      (1 - barWeight)
    : 0
  const overBody = (ms: Playing['motions']) =>
    smooth((ms?.reduce((v, m) => Math.max(v, m.fret), 0) ?? 0) - 13)
  const tilt =
    o.spec.id === 'acoustic'
      ? upper *
        (1 - line) *
        T.MathUtils.lerp(
          overBody(o.motions),
          overBody(o.transition?.motions),
          blend,
        )
      : 0
  if (freePalm && !hand.rotation) {
    rot.premultiply(
      new T.Quaternion().setFromAxisAngle(
        vv(0, 0, 1),
        line * (0.18 + reach * 0.53),
      ),
    )
    rot.premultiply(
      new T.Quaternion().setFromAxisAngle(
        vv(1, 0, 0),
        upper * (0.28 + 0.16 * line) + 0.12 * tilt,
      ),
    )
  }
  const F = unit(
    right
      ? isPick
        ? vv(0.725, -0.03, -0.735)
        : hand.origin
          ? vv(0.96, -0.23, 0.03)
          : vv(0.85, -0.105, -0.55)
      : vv(-0.2, 1, -0.37),
  ).applyQuaternion(rot)
  const stopLoad =
    right && !isPick && !hand.origin && !hand.wrist
      ? (o.damping?.find((h) => h.player === 'pinky')?.velocity ?? 0)
      : 0
  const raw = across.clone().applyQuaternion(rot)
  const D = unit(F.clone().cross(raw)).multiplyScalar(sg),
    B = D.clone().cross(F).multiplyScalar(sg)
  if (right && !isPick && !hand.origin) {
    // The forearm rolls a little behind the active finger. Opposing
    // attacks in a pinch partly cancel. Keep the pad targets independent.
    let torque = 0
    if (!hand.rotation && !hand.wrist && !stopLoad) {
      for (const h of o.strokes ?? []) {
        const player = h.player ?? o.rig?.plectrum?.player
        if (!player || player === 'pick' || h.type !== 'pluck') continue
        const arm =
          player === 'thumb' ? 1 : -(0.36 + 0.12 * digits.indexOf(player))
        const preshape =
          h.age < 0 ? 0.22 * Math.sin(Math.PI * smooth(1 + h.age / 126)) : 0
        torque += arm * (h.velocity ?? 0.85) * (recoil(h.age, 62) - preshape)
      }
    }
    const roll = -0.31 + 0.33 * stopLoad + 0.046 * Math.tanh(torque)
    B.applyAxisAngle(F, roll)
    D.applyAxisAngle(F, roll)
  }
  if (right && isPick) {
    const roll = pick.hybrid ? -0.31 + 0.33 * pick.opening : -0.48
    B.applyAxisAngle(F, roll)
    D.applyAxisAngle(F, roll)
  }
  const grip =
    right && useArch(o, pick)
      ? holdPick(pick.point, bladeRotation(o, pick), o.rig?.plectrum?.openness)
      : undefined
  if (grip) {
    F.copy(grip.forward)
    B.copy(grip.across)
    D.copy(grip.back)
  }
  const basis = new T.Matrix4().makeBasis(F, B, D)
  const ref = isPick
    ? pick.point
    : vv(
        0,
        4,
        o.spec.scale -
          (o.rig?.plectrum?.distance ?? (o.spec.id === 'electric' ? 89 : 133)),
      )
  let z = 0,
    weight = 0,
    minX = 20
  for (const [d, g] of contact) {
    const i = digits.indexOf(d)
    if (!i) continue
    z += (g.point.z - rest[i][0].clone().applyMatrix4(basis).z) * g.amount
    weight += g.amount
    minX = Math.min(minX, 20 + (g.point.x - 20) * g.amount)
  }
  if (!weight) z = o.spec.scale * 0.28
  else z /= weight
  // When *all* contacts lift, avoid dividing the departing hand center
  // by a weight that snaps from a tiny positive value to zero.
  if (!right && occupied < 1)
    z = T.MathUtils.lerp(o.spec.scale * 0.28, z, occupied)
  const edge = smooth((-minX - 13) / 6)
  z -=
    wideGrip * 18.06 +
    upper *
      (1 - line) *
      (o.spec.id === 'acoustic'
        ? 17 - 10 * edge + 2 * smooth((minX + 9) / 4)
        : 7)
  // Keep the lifted fingertips in their own lanes while the wrist
  // retracts at the heel. The active fingertip remains on its string.
  const pullback =
    freePalm && !hand.rotation
      ? line * Math.min(13, 0.4 * Math.max(0, z - 303))
      : 0
  z -= pullback
  const center = right
    ? ref
        .clone()
        .add(
          isPick
            ? vv(-19, 59, 18).applyQuaternion(wristTurn(pick))
            : vv(1.5, 42, 13),
        )
    : vv(Math.min(44, 40 + 0.4 * minX) - 3 * reach, 10 + 12 * reach, z).lerp(
        vv(31 - 5 * reach, 12 + 7 * reach, z),
        line,
      )
  if (!right && !hand.origin && !hand.wrist) {
    // Each knuckle needs a minimum distance across the board. Cap that
    // correction by the farthest finger's remaining reach after the
    // stretch along the neck. Fade constraints as fingers leave the grip.
    const maxShift = 35
    const littleWeight = little?.amount ?? 0
    const reachBudget = [0, 50 + 11 * littleWeight, 60, 57, 47]
    const minimumSpan = [0, 26, 29, 27, 18]
    let shift = 0,
      room = maxShift
    for (const [d, g] of contact) {
      const i = digits.indexOf(d)
      if (!i || g.bar === 1) continue
      const base = rest[i][0].clone().applyMatrix4(basis).add(center)
      const cap = reachBudget[i]
      const zGap = g.point.z - base.z
      const available = Math.sqrt(
        Math.max(cap * cap * 0.3, cap * cap - zGap * zGap),
      )
      const delta = g.point.x + 1 - base.x
      room = Math.min(
        room,
        T.MathUtils.lerp(maxShift, available + delta, g.amount),
      )
      const gap = minimumSpan[i] + delta
      shift = Math.max(shift, gap * g.amount * (1 - g.bar))
    }
    center.x +=
      Math.min(shift, Math.max(4 * littleWeight, room)) + wideGrip * 12.5
    center.y -= wideGrip * 6.29
  }
  if (freePalm && !hand.rotation) {
    // Reserve room for the fleshy edge below the knuckles. The tilted
    // palm may reach over the board while its underside clears the rim.
    const half =
      0.5 * o.spec.width[0] +
      ((o.spec.width[1] - o.spec.width[0]) * (z + 40)) / o.spec.scale
    for (let i = 1; i <= 4; i++) {
      const m = rest[i][0].clone().applyMatrix4(basis)
      const clearance = 14.1 - line * (1 + reach * 5.2) - wideGrip * 6
      center.x = Math.max(center.x, half + clearance - m.x)
    }
  }
  if (freePalm && line && !hand.rotation) {
    // Pivot about the active knuckle before asking the outer finger
    // for more length than the three phalanges actually have.
    for (const i of [1, 4]) {
      const active = contact.get(digits[i])
      if (!active) continue
      const amount = line * active.amount * smooth(-active.point.x / 17)
      const m = rest[i][0].clone().applyMatrix4(basis).add(center)
      const dx = Math.max(0, m.x - active.point.x - (i === 4 ? 49 : 60))
      center.x -= dx * amount
      center.y += dx * 0.74 * amount
    }
  }
  if (freePalm && !hand.rotation)
    center.y += line * upper * 10 + 12 * tilt * edge
  // An extended barre sets the palm position as well as the fingertip.
  // Work back from the bass-side contact along the two straight phalanges.
  const rail: Vec[] = []
  if (
    bar &&
    barWeight &&
    !hand.origin &&
    !hand.wrist &&
    !hand.fingers?.index?.joints &&
    !hand.fingers?.index?.curl &&
    !hand.fingers?.index?.target
  ) {
    const [a, b, c] = lengths(rest[1])
    // A short barre needs only enough overhang to cover B and high E.
    // Angle the two joints back toward the nut to make space for the middle.
    const end = bar.point
      .clone()
      .add(
        vv(
          T.MathUtils.lerp(-12.55, -5, extension) + trebleBarre * 1.3,
          3.78 -
            (o.spec.id === 'acoustic' ? 0.4 : 0) *
              smooth((bar.span - 39) / 4) *
              smooth((bar.point.z - 365) / 65),
          0,
        ),
      )
    const distal = end
      .clone()
      .addScaledVector(unit(vv(1, 0.055, -0.045 - trebleBarre * 0.24)), c)
    const hinge = distal
      .clone()
      .addScaledVector(
        unit(
          vv(
            1,
            T.MathUtils.lerp(0.275, 0.036, extension) + trebleBarre * 0.03,
            0.03 - trebleBarre * 0.36,
          ),
        ),
        b,
      )
    // A short treble barre bends at the first joint under the neck.
    // A full barre stays extended. Roll a little as fret spacing narrows.
    const angle = T.MathUtils.lerp(
      0.11,
      -0.085,
      smooth((bar.point.z - 170) / 142),
    )
    const base = hinge
      .clone()
      .addScaledVector(
        unit(
          vv(
            Math.cos(angle) + trebleBarre * 0.46,
            T.MathUtils.lerp(-6, 0.063, extension),
            Math.sin(angle) + trebleBarre * 3.21,
          ),
        ),
        a,
      )
    rail.push(base, hinge, distal, end)
    center.lerp(
      base.clone().sub(rest[1][0].clone().applyMatrix4(basis)),
      barWeight,
    )
  }
  if (!right && o.rig?.brace) {
    const bend = stringsBend(pick.strings)
    center.x += bend * 0.18
    center.y += Math.abs(bend) * 0.09
  }
  const fan = right && !isPick ? fingerEnvelope(o) : undefined
  // Rest is a shared posture. As a treble finger prepares to sound,
  // lower the bridge of the palm so it can reach without stretching.
  // Lift the arc for a wide thumb/index pinch. Holding the palm down
  // here forces the index into a hook even at its furthest reach.
  const extensionLoad = fan ? smooth(0.5 * fan.opening) * (1 - stopLoad) : 0
  let resting = fan && !hand.origin && !hand.wrist ? 1 - stopLoad : 0
  for (const h of o.strokes ?? []) {
    if (
      !h.player ||
      h.player === 'thumb' ||
      h.player === 'pick' ||
      h.type === 'hammer' ||
      h.type === 'pull'
    )
      continue
    // Keep a single forearm height through ordinary arpeggios. A wide
    // pinch or a ring crossing needs the lower, extended posture.
    // The shorter ring finger can run out of reach on the outermost
    // string too. Share that reach with the wrist before the pad loads.
    const spread =
      h.player === 'index' && h.string === 1
        ? 0.84
        : h.string >= 4 || (h.player === 'ring' && h.string > 1)
          ? 1
          : h.player === 'ring'
            ? Math.max(0.31, smooth((fan?.carry ?? 0) / 1.7))
            : 0
    resting = Math.min(
      resting,
      1 - spread * (1 - smooth((Math.abs(h.age) - 48) / 141)),
    )
  }
  const arch = 25.5 * resting
  if (right && !hand.origin && !hand.wrist) {
    if (pick.hybrid) {
      center.x += 2
      center.y -= 2
    }
    if (fan) {
      center.x += fan.x - 2 * stopLoad - 14.5 * resting - 5.8 * extensionLoad
      center.y +=
        fan.y + 6 * stopLoad + arch + 7.7 * (1 - resting) + 9.7 * extensionLoad
    }
  }
  if (grip) center.copy(grip.position)
  if (hand.origin) center.copy(V(hand.origin))
  center.add(V(hand.offset))
  // A wrist target tilts the metacarpals as a unit and keeps the wrist seam closed.
  if (hand.wrist) {
    const reach = center.clone().sub(V(hand.wrist))
    if (reach.lengthSq() > 0.01) {
      const q = new T.Quaternion().setFromUnitVectors(
        F,
        reach.clone().normalize(),
      )
      F.applyQuaternion(q)
      B.applyQuaternion(q)
      D.applyQuaternion(q)
      basis.makeBasis(F, B, D).scale(vv(reach.length() / wrist.length(), 1, 1))
    }
  }
  if (freePalm && o.transition && !barWeight) {
    // Let the wrist trail the opening fingers, then settle into the new
    // grip. Do not move either endpoint, a barre, or an authored wrist.
    const u = o.transition.amount
    const effort = Math.min(1.2, 180 / (o.transition.duration ?? 180))
    const arc = Math.sin(Math.PI * u) ** 2 * (o.physics?.inertia ?? 1)
    center.y += arc * 1.6 * effort
    center.z -= arc * Math.cos(Math.PI * u) * 2.3 * effort
  }
  const palm = transform(V(), center, basis.clone())
  const wristAt = wrist.clone().applyMatrix4(palm)
  const { direction: armDir, report: armReport } = armPose(
    right,
    wristAt,
    o.rig?.body,
    hand.arm,
    right && isPick && !hand.origin && !hand.wrist
      ? Math.tanh((pick.point.x - 5) / 35)
      : 0,
    loadSource,
  )
  const arm = transform(wrist, wristAt, axes(armDir.clone().negate(), B, sg))
  const bones = [palm, arm]
  const report: HandReport = {
    ...armReport,
    origin: pt(center),
    wrist: pt(wristAt),
    arm: pt(wristAt.clone().addScaledVector(armDir, 120)),
    fingers: {} as HandReport['fingers'],
  }
  for (const [i, name] of digits.entries()) {
    const chain = rest[i],
      cfg = hand.fingers?.[name] ?? {}
    const m = grip ? grip.base[i].clone() : chain[0].clone().applyMatrix4(palm)
    const posed =
      grip &&
      (!pick.hybrid || i < 2) &&
      !cfg.joints &&
      (i > 1 || !cfg.curl) &&
      (i || !cfg.spread) &&
      !cfg.target &&
      !cfg.approach
        ? grip
        : undefined
    const passive =
      right &&
      i > (isPick ? 1 : 0) &&
      !cfg.joints &&
      !cfg.target &&
      !cfg.approach &&
      !cfg.curl
        ? restingDigit(o, i, pick)
        : undefined
    if (
      i === 0 &&
      fan &&
      !hand.wrist &&
      !hand.origin &&
      !cfg.target &&
      !cfg.joints &&
      !cfg.curl
    ) {
      // Let the CMC glide with opposition when the other fingers draw
      // the palm towards the bass edge. Keep the four knuckles in place.
      m.y -=
        arch * 0.73 + 3 * stopLoad - 1.5 * fan.thumbReach + 4.6 * extensionLoad
      m.z -= 5.2 + 5.7 * fan.drive
      m.x -= 5.5 - 4.9 * extensionLoad
      m.x += 15.5 * resting
      const glide = smooth(-fan.x / 5) * fan.thumbReach
      m.z -= 5.2 * glide + 3.7 * smooth((fan.x + 3) / 8) * fan.thumbReach
      m.x += 1.4 * glide + 6.8 * fan.drive
      m.z -= fan.drive * 1.7 + 6 * stopLoad
    }
    const g = contact.get(name)
    let idle: Vec[] | undefined,
      followRest = 0
    let tip: Vec, dir: Vec | undefined, elbow: Vec | undefined
    let surface: Vec | undefined,
      weight = 1
    if (!right) {
      const thumb = i === 0
      tip = thumb
        ? vv(-17.5, -21.7, Math.max(10, z - 17))
        : vv(
            [0, 7, 3, 7, 6][i],
            [0, 15, 15, 17, 22][i],
            z + [-6, -28, -3, 22, 53][i],
          )
      if (i === 4 && (!g || g.amount < 1)) {
        const follow = ring
          ? ring.amount * T.MathUtils.clamp((ring.point.z - z - 15) / 30, -1, 1)
          : 0
        const releaseArc =
          ring && o.transition
            ? Math.sin(Math.PI * o.transition.amount) ** 2
            : 0
        tip = vv(
          12.0 + 4.8 * follow + 2.8 * releaseArc,
          6 + 1.6 * follow + 3.8 * releaseArc,
          z + 34.5 + 14.8 * follow + 1.6 * releaseArc,
        )
      }
      if (
        i === 4 &&
        ring &&
        line < 1 &&
        freePalm &&
        !cfg.target &&
        !cfg.curl &&
        !cfg.joints
      ) {
        // Keep a relaxed little finger beside the ring, even if the
        // latter is moving to another string. Leave room to clear the
        // palm during release. Explicit and fretted contacts win below.
        const treble = smooth((ring.point.x + 4) / 8)
        const follow =
          ring.amount *
            (1 - (little?.amount ?? 0)) *
            (1 - barWeight * extension) *
            treble +
          trebleBarre * (1 - treble)
        tip.lerp(
          vv(
            Math.min(23, m.x - 18) + 10.76 * wideGrip + 6.71 * trebleBarre,
            8 - 6.61 * wideGrip - 8.85 * trebleBarre,
            ring.point.z + 16 - 3.79 * wideGrip - 10.19 * trebleBarre,
          ),
          follow,
        )
      }
      if (line && !thumb) {
        tip.lerp(
          vv(
            [-1, -6, -10, -8, 5][i],
            [0, 10, 12, 13, 11][i],
            z + pullback + [-1, -28, -5, 16, 38][i],
          ),
          line,
        )
      }
      if (g) {
        const target = g.point.clone()
        if (thumb) {
          target.y += 4.5
        } else {
          if (g.bar < 1) surface = target.clone()
          weight = g.amount * (1 - g.bar)
          target.x += i === 1 ? 1 - 1.8 * smooth((m.x - target.x - 38) / 10) : 1
          // Centre the bass pad away from the adjacent sounding A string.
          if (i === 1) target.x -= wideGrip * 0.62
          if (i === 2) target.x -= wideGrip * 1.55
          if (i === 4)
            target.x -= barWeight * smooth((g.point.z - 280) / 80) * 0.65
          target.y +=
            [0, -0.84, -1.86, 0.03, -0.26][i] + 0.55 * (1 - g.pressure)
          if (g.bar) {
            target.lerp(g.point.clone().add(vv(-5, 3.78, 0)), g.bar)
          }
        }
        tip.lerp(target, g.amount)
      }
      if (!g && !thumb) tip.addScaledVector(V(hand.offset), 0.75)
    } else if (isPick && (!pick.hybrid || i < 2)) {
      const thumb = !i
      // Locate the middle of each pad in blade space, then extend to
      // the tip. The thumb crosses the blade and the index folds behind it.
      if (thumb && !grip && !hand.wrist && !hand.origin)
        m.add(vv(10, -7, -7).applyQuaternion(wristTurn(pick)))
      const blade = bladeRotation(o, pick)
      dir = unit(
        thumb ? vv(0.46, -0.75, 0.45) : vv(-0.84, -0.52, -0.12),
      ).applyQuaternion(blade)
      tip = vv(thumb ? 1.7 : 1.3, thumb ? 15.3 : 17, thumb ? -10.28 : 6.84)
        .applyQuaternion(blade)
        .add(ref)
        .addScaledVector(dir, thumb ? 9 : 7)
      elbow = (
        thumb ? vv(-0.66, 0.89, -0.59) : vv(1, 0.86, -0.13)
      ).applyQuaternion(wristTurn(pick))
    } else {
      if (i)
        elbow = F.clone()
          .addScaledVector(D, 0.24)
          .addScaledVector(
            B,
            hand.origin
              ? (i - 2) * 0.065
              : 0.055 + (i - 2) * 0.22 - 0.26 * extensionLoad * Number(i === 1),
          )
      const motion = freeStroke(o, pick.strings, name, i, ref, fan)
      tip = motion.tip
      if (fan && i && elbow && !hand.wrist && !hand.origin) {
        // Idle fingers travel with their own knuckles. Reach towards
        // a loose arch, giving the shorter little finger less travel.
        const air = (1 - motion.weight) * (0.69 + 0.31 * resting)
        // Unused fingers follow adjoining tendons with a small delay. The
        // equilibrium pose is built forward from each knuckle. Ease it out
        // as the fingertip acquires a string, including a silent stop.
        const [base, mid, last, fanAngle] = [
          [0, 0, 0, 0],
          [49, 36, 19, -4],
          [35, 51, 25, -2],
          [29, 53, 27, 1.2],
          [22, 50, 26, 5.5],
        ][i]
        const arc = chainPose(
          {
            // Release the resting fan from the knuckle first. The
            // shorter fingers stay more folded than the index.
            curl: [
              base + (passive?.mcp ?? 0) - [0, 14, 10, 7, 4][i] * resting,
              mid + (passive?.pip ?? 0) - 5 * resting,
              last + (passive?.dip ?? 0) - [0, 6, 5, 4, 2][i] * resting,
            ],
            spread: fanAngle + (passive?.spread ?? 0),
          },
          m,
          tip,
          () => [],
          lengths(chain),
          F,
          D,
          sg,
        )
        const aim = arc[3].clone()
        aim.y += Math.max(0, [0, 13, 14, 17, 21][i] - aim.y)
        if (passive && !cfg.offset && !cfg.lift && cfg.spread === undefined) {
          idle = arc
          followRest = (0.74 + 0.17 * resting) * air
        }
        tip.lerp(aim, 0.53 * air)
        elbow.addScaledVector(B, (-0.18 + 0.085 * (i - 1)) * air)
        elbow.addScaledVector(D, 0.18 * air)
      }
      // Keep the spare fingers partially extended between hybrid attacks.
      // At contact the individual reach takes over completely.
      if (
        grip &&
        pick.hybrid &&
        passive &&
        !cfg.offset &&
        !cfg.lift &&
        cfg.spread === undefined
      ) {
        idle = grip.pose(i, lengths(chain), {}, passive, true)
        followRest = 1 - motion.weight
      }
      surface = motion.surface
      weight = motion.weight
    }
    // A developer-supplied wrist bypasses the blade frame. Preserve the
    // same independent joint response in that local coordinate system.
    let poseCfg = cfg
    if (!grip && isPick && !pick.hybrid && passive) {
      const [base, hinge, end, spread] = [
        [25, 55, 32, 0],
        [25, 64, 36, -1],
        [27, 66, 32, 2],
      ][i - 2]
      poseCfg = {
        ...cfg,
        spread: cfg.spread ?? spread + passive.spread,
        curl: [base + passive.mcp, hinge + passive.pip, end + passive.dip],
      }
    }
    const lens = lengths(chain)
    // Keep the unloaded thumb just short of the straight-chain
    // singularity. Ease into the cap once, before solving, so another
    // contact iteration cannot move an already-capped joint.
    if (!i && fan && !cfg.target && !cfg.joints && !cfg.curl && !cfg.offset) {
      if (!hand.wrist && !hand.origin) {
        // Give a far reach the needed opposition at the base instead
        // of stretching the last two bones or slipping along the string.
        const spare = lens[0] + lens[1] + lens[2] - tip.distanceTo(m)
        const advance = smooth((4 - spare) / 5.5) * weight
        m.z -= 4.8 * advance
        m.x += 1.5 * advance
      }
      const delta = tip.clone().sub(m)
      const d = delta.length()
      const max = lens[0] + lens[1] + lens[2] - 0.68
      const width = 2.3
      if (d > max - width) {
        const stay = Math.max(0, max + width - d)
        const soft = max - (stay * stay) / (4 * width)
        const plant = smooth((weight - 0.6) / 0.4)
        tip.lerp(m.clone().add(delta.setLength(soft)), 1 - plant)
      }
    }
    // A wide bass/treble interval extends the index and turns the
    // thumb onto the side of the pad. Keep the relaxed recovery when
    // travelling across the hand or clearing a ringing string.
    const naturalThumb =
      !i &&
      fan &&
      !cfg.target &&
      !cfg.joints &&
      !cfg.curl &&
      !cfg.offset &&
      !cfg.approach &&
      !cfg.lift &&
      cfg.twist === undefined &&
      cfg.spread === undefined &&
      !hand.origin &&
      !hand.wrist
    const bassPlant = naturalThumb ? fan.bassStroke : 0
    // Keep the pad presented between notes. Relax at the base,
    // avoiding a second bend under the unloaded end joint.
    const recovery = naturalThumb ? smooth(1 - weight) * (1 - bassPlant) : 0
    const lateral = bassPlant * (0.37 + 0.63 * extensionLoad) + 0.23 * recovery
    if (bassPlant && fan) {
      // A pinch on the inner basses needs room to fold at the saddle.
      // At full extension the end link falls through the next string.
      // Lead with the base and fit from the outer face of the pad.
      const glide =
        fan.bassCrossing *
        (0.25 + 0.75 * Math.max(extensionLoad, stopLoad, fan.bassStop))
      m.z -= 10.2 * glide
      m.x += 3.4 * glide
      m.y -= 1.7 * glide
      tip.y += 5.4 * bassPlant * weight
    }
    // Only the plectrum and fingerstyle strokes prescribe the approach
    // direction. A free thumb gets its own plane of opposition.
    if (!i && fan) {
      // During a bass stroke oppose the thumb across the index.
      // Unwind toward its side as the other fingertips come into play.
      elbow = vv(
        0.65,
        -0.26 + 0.1 * resting - 0.012 * lateral,
        0.23 + 0.06 * resting,
      )
    }
    if (elbow) elbow.addScaledVector(B, 0.02)
    // Guide the last link into a bare stroke without pinning the pad in
    // space. The solver can relax an unreachable approach to keep its
    // length. Explicit joint chains and authored curls take precedence.
    const approach = fan && cfg.approach ? V(cfg.approach) : undefined
    // Standing a finger up to stop a string needs a flatter distal
    // joint than a free stroke. Let the distal curl return in flight.
    const coupling =
      (i === 1 && fan ? 0.53 - 0.13 * extensionLoad : 0.52) -
      (i === 1 ? 0.035 * stopLoad : 0) +
      0.027 * resting * (1 - weight) +
      0.009 * i
    // Keep a shallow continuous arc through the IP joint on the way
    // back to the bass. Let the saddle carry the change in reach.
    // Blend back to full opposition for a wide pinch or a planted stop.
    const opposition = -0.29 + 0.08 * weight + 0.83 * lateral
    const thumbBend = naturalThumb
      ? T.MathUtils.lerp(
          0.035 - 0.075 * bassPlant + 0.04 * weight,
          opposition,
          smooth(Math.max(extensionLoad, stopLoad)),
        )
      : opposition
    const articulate = () => {
      if (approach && approach.lengthSq() > 1e-8) {
        const pole = elbow ?? vv(-0.38, 0.1 - 0.085 * weight, -1)
        const automatic = curlDirection(m, tip, pole, lens, i ? coupling : 0.35)
        const want = unit(approach.clone())
        const turn = new T.Quaternion().setFromUnitVectors(automatic, want)
        const dir = automatic.applyQuaternion(
          new T.Quaternion().slerp(turn, smooth(weight)),
        )
        return solve(m, tip, dir, pole, lens)
      }
      if (!right || !elbow)
        return fingerArc(
          m,
          tip,
          lens,
          i,
          right,
          i === 1 ? 0.45 * wideGrip : !i && fan ? 0.085 * weight : 0,
        )
      // Recompute the approach after applying the authored tap target.
      // A fixed direction from the resting hand twists the index in flight.
      // During a pinch, support the string with the long edge of
      // the pad. Distribute the bend across both thumb joints.
      const aim = dir
        ? dir
        : curlDirection(m, tip, elbow, lens, i || !fan ? coupling : thumbBend)
      const support = lateral
        ? elbow.clone().applyAxisAngle(unit(tip.clone().sub(m)), 0.19 * lateral)
        : elbow
      return solve(m, tip, aim, support, lens)
    }
    // The outer knuckles form an arch. When the index folds underneath
    // a pick, cup each neighbouring ray around it in its own plane.
    const cup =
      right && isPick && i > 1 && !pick.hybrid
        ? [0, 0, 0.238, 0.249, 0.235][i]
        : 0
    const forward = cup ? F.clone().applyAxisAngle(D, -cup) : F
    const dorsal = cup
      ? D.clone().applyAxisAngle(forward, 0.18 + 0.026 * (i - 2))
      : D
    let path = posed
      ? posed.pose(i, lens, cfg, passive)
      : chainPose(poseCfg, m, tip, articulate, lens, forward, dorsal, sg)
    if (idle && followRest) {
      // Follow the knuckle around the arc instead of shortening the
      // finger along a chord. Let its last link trail in either direction.
      const curled = [path[0]]
      const lag = (passive?.phase ?? 0) * followRest * (1 - followRest)
      for (let j = 1; j < 4; j++) {
        const segment = path[j]
          .clone()
          .sub(path[j - 1])
          .normalize()
        const free = idle[j]
          .clone()
          .sub(idle[j - 1])
          .normalize()
        const turn = new T.Quaternion().setFromUnitVectors(segment, free)
        const u = followRest + 0.48 * (j - 2) * lag
        segment.applyQuaternion(new T.Quaternion().slerp(turn, u))
        curled.push(curled[j - 1].clone().addScaledVector(segment, lens[j - 1]))
      }
      path = curled
    }
    if (
      right &&
      i &&
      (!isPick || (pick.hybrid && i >= 2)) &&
      !cfg.joints &&
      !cfg.target &&
      !cfg.curl &&
      !cfg.lift &&
      !cfg.offset &&
      !cfg.spread
    ) {
      // A resting tip must clear the other wires as the thumb plays.
      // Swing the whole finger from its knuckle. Retain bone lengths,
      // ease off during preparation and yield to an intentional stop.
      const air = smooth((0.96 - weight) / 0.55)
      if (air > 0) {
        const floor = Math.max(
          ...pick.strings.map((row) => row.pickRest[1] + row.radius),
        )
        const fingertip = path[3]
        // Recover a slight curl before lifting the entire finger.
        const bend = smooth((floor + 12 - fingertip.y) / 10)
        if (bend > 0) {
          const axis = unit(
            path[2].clone().sub(path[1]).cross(path[3].clone().sub(path[2])),
          )
          for (let l = 2; l <= 3; l++)
            path[l]
              .sub(path[1])
              .applyAxisAngle(axis, air * bend * 0.12)
              .add(path[1])
        }
        for (let j = 3; j >= 1; j--) {
          const reach = path[j].clone().sub(m)
          const radius = reach.length()
          const restHeight =
            floor + [0, 9.7, 10.7, 10.6, 8.6][i] + (j === 1 ? 1.4 : 0)
          if (path[j].y >= restHeight || radius < 1) continue
          const flat = reach.clone().setY(0)
          if (flat.lengthSq() < 1e-6) flat.copy(F).setY(0)
          const axis = flat.cross(up).normalize()
          const target = Math.asin(
            T.MathUtils.clamp((restHeight - m.y) / radius, -1, 1),
          )
          const delta =
            air *
            (target - Math.asin(T.MathUtils.clamp(reach.y / radius, -1, 1)))
          for (let l = 1; l <= 3; l++)
            path[l].sub(m).applyAxisAngle(axis, delta).add(m)
        }
      }
    }
    if (poseCfg !== cfg || (posed && (cfg.offset || cfg.lift))) {
      const move = V(cfg.offset).addScaledVector(up, cfg.lift ?? 0)
      path.forEach((p, j) => p.addScaledVector(move, j / 3))
    }
    function bone(j: number) {
      const local = axes(
        chain[j + 1].clone().sub(chain[j]),
        i === 0
          ? right
            ? vv(0, -1, 0.26).cross(chain[j + 1].clone().sub(chain[j]))
            : across
          : up,
        1,
      ).invert()
      const bend = path[j + 1].clone().sub(path[j])
      const roll = (cfg.twist ?? 0) * degree + (i === 0 && !right ? 0.69 : 0)
      let world = axes(bend, B, sg, roll)
      if (right) {
        // Transport the frame through flexion. Projecting onto a fixed
        // axis independently at each joint can roll the fingertip over.
        const axis = (k: number) => unit(path[k + 1].clone().sub(path[k]))
        const t = axis(i ? 0 : 2)
        const back = isPick
          ? vv(-0.92, 0.16, -0.66)
          : vv(
              -0.27 - 0.14 * (fan?.opposition ?? 0),
              1,
              0.45 + 0.12 * (fan?.drive ?? 0),
            )
        const transverse = cup
          ? dorsal.clone().cross(forward).multiplyScalar(sg)
          : B
        const side = i
          ? transverse.clone().addScaledVector(t, -transverse.dot(t))
          : t.clone().cross(back)
        for (let k = i ? 0 : 2; k !== j;) {
          k += i ? 1 : -1
          const next = axis(k)
          side.applyQuaternion(new T.Quaternion().setFromUnitVectors(t, next))
          t.copy(next)
        }
        if (!i && j < 2) {
          // Anchor the thumb web to its metacarpal. Carry the remaining
          // roll into the proximal phalanx without twisting the palm.
          const from = unit(chain[j + 1].clone().sub(chain[j]))
          const acrossThumb = vv(0, -1, 0.26)
            .cross(from)
            .normalize()
            .transformDirection(basis)
          from.transformDirection(basis)
          acrossThumb.applyQuaternion(
            new T.Quaternion().setFromUnitVectors(from, t),
          )
          const target = side.normalize()
          const delta = Math.atan2(
            t.dot(acrossThumb.clone().cross(target)),
            acrossThumb.dot(target),
          )
          side
            .copy(acrossThumb)
            .applyAxisAngle(t, delta * (j === 0 ? 0.28 : 0.92))
        }
        // Apply opposition progressively from the saddle into the pad.
        // Keep the thumb's lateral edge against the string.
        const opposition =
          !i && !isPick
            ? (-1.06 -
                0.02 * resting -
                (cfg.twist === undefined
                  ? 0.413 * bassPlant + 0.16 * recovery
                  : 0)) *
              [0.05, 0.83, 1][j]
            : 0
        world = axes(
          bend,
          side,
          sg,
          (cfg.twist ?? posed?.twist[i] ?? 0) *
            degree *
            (i || !posed || cfg.twist !== undefined ? 1 : [0.12, 0.88, 1][j]) +
            opposition,
        )
      } else if (i === 0 && !g) {
        // Transport the nail direction up the thumb. Using one global
        // reference for every segment causes a half-turn at the joint.
        const end = unit(path[3].clone().sub(path[2]))
        const dorsal = vv(-0.1, -1, 0.015)
        dorsal.addScaledVector(end, -dorsal.dot(end)).normalize()
        for (let k = 2; k > j; k--) {
          const base = unit(path[k].clone().sub(path[k - 1]))
          dorsal.applyQuaternion(
            new T.Quaternion().setFromUnitVectors(end, base),
          )
          end.copy(base)
        }
        world = axes(bend, dorsal, sg, (cfg.twist ?? 0) * degree)
        // Carry the thumb web with its bind axes. Applying nail roll
        // here folds the skin back into the palm when fretting.
        if (j === 0 || (!right && j === 1)) {
          const jointAxis = unit(
            chain[j + 1].clone().sub(chain[j]).transformDirection(basis),
          )
          const q = new T.Quaternion().setFromUnitVectors(
            jointAxis,
            unit(bend.clone()),
          )
          world = new T.Matrix4()
            .makeRotationFromQuaternion(q)
            .multiply(basis)
            .multiply(local.clone().invert())
        }
      }
      const stretch = Math.max(
        0.001,
        bend.length() / chain[j + 1].distanceTo(chain[j]),
      )
      world.scale(vv(stretch, 1, 1))
      return transform(chain[j], path[j], world.multiply(local))
    }
    // Stop fitting the pad to the wire before it leaves the contact
    // patch. Otherwise the ray can miss on the next millisecond and
    // drop several millimetres of correction in one frame.
    const fit = !right
      ? smooth((weight - 0.925) / 0.075)
      : smooth((weight - 0.6) / 0.4)
    if (
      surface &&
      fit > 0 &&
      !cfg.target &&
      !cfg.curl &&
      !cfg.joints &&
      !cfg.offset &&
      !cfg.spread
    ) {
      const load = g && !right ? padLoad(name, o.rig) : undefined
      const compression =
        load && g
          ? load.compression *
            Math.min(1, g.pressure / Math.max(1e-5, load.pressure))
          : 0
      surface.y +=
        (load && (cfg.lift ?? 0) > 0 ? load.gap : (cfg.lift ?? 0)) - compression
      for (let pass = 0; pass < (right && fan && !i ? 4 : 2); pass++) {
        const distal = bone(2)
        let y = padHeight(i, distal, surface, right)
        if (fan && !i && surface.x < -8) {
          // Check the shoulder as well as the centre. Across the wound
          // strings the first point of contact is nearer the free edge.
          const shoulder = surface.clone()
          shoulder.z -= 1.42 * smooth((-surface.x - 8) / 13)
          y = Math.min(y, padHeight(i, distal, shoulder, right))
        }
        if (!Number.isFinite(y) || Math.abs(surface.y - y - 0.025) < 0.006)
          break
        const correction = Math.min(2.5, Math.max(-2.5, surface.y - y - 0.025))
        tip.y += correction * fit
        path = articulate()
      }
    }
    if (rail.length && i === 1 && !cfg.spread) {
      // Blend last. Fitting the pad after this step used to replace the
      // blended pose, snapping the index as its weight crossed 0.6.
      const move = V(cfg.offset).addScaledVector(up, cfg.lift ?? 0)
      const original = path.slice()
      for (let j = 1; j <= 3; j++) {
        const axis = rail[j].clone().sub(rail[j - 1])
        const segment = original[j]
          .clone()
          .sub(original[j - 1])
          .lerp(axis, barWeight)
        path[j] = path[j - 1].clone().add(segment.setLength(lens[j - 1]))
        path[j].addScaledVector(move, barWeight / 3)
      }
    }
    report.fingers[name] = path.map(pt) as [Point, Point, Point, Point]
    bones.push(bone(0), bone(1), bone(2))
  }
  return { report, bones }
}
// A change of grip belongs to the gap between releases. Keep preparation
// and recovery on their own side of the change. A middle stroke in one
// passage must not pull a finger out of the pick grip in another.
function gripChange(o: Playing, strings: StringPose[]) {
  const notes = (o.strokes ?? []).filter(
    (h) => h.type !== 'hammer' && h.type !== 'pull',
  )
  const cfg = o.rig?.plectrum
  const kind = (h: Stroke) =>
    (cfg?.hybrid ?? h.hybrid)
      ? 'hybrid'
      : (h.player ?? cfg?.player ?? 'pick') === 'pick'
        ? 'pick'
        : 'free'
  const pose = o.rig?.pick
  if (
    notes.length < 2 ||
    notes.every((h) => kind(h) === kind(notes[0])) ||
    pose?.wrist ||
    pose?.origin ||
    cfg?.target ||
    Object.values(pose?.fingers ?? {}).some((f) => f?.joints || f?.target)
  )
    return
  const index = notes.findLastIndex((h) => h.age >= 0)
  const part = (i: number) => {
    const mode = kind(notes[i])
    let start = i,
      end = i + 1
    while (start && kind(notes[start - 1]) === mode) start--
    while (end < notes.length && kind(notes[end]) === mode) end++
    const strokes = notes.slice(start, end)
    return { strokes, attack: pickStroke({ ...o, strokes }, strings) }
  }
  const a = part(Math.max(0, index))
  const prev = notes[index],
    next = notes[index + 1]
  if (!prev || !next || kind(prev) === kind(next)) return a
  const span = prev.age - next.age,
    window = Math.min(310, span * 0.78)
  const t = smooth(0.5 + (prev.age - 0.5 * span) / window)
  if (t === 0) return a
  const b = part(index + 1)
  if (t === 1) return b
  return { ...a, change: { b, t } }
}

// Both picking poses use mirrored bone frames. Interpolate rotations, then walk
// the bind chain forward from each knuckle so joints stay connected and
// the phalanges keep their length. Refit the elbow to the moving wrist.
function regrip(
  o: Playing,
  a: Pose,
  b: Pose,
  t: number,
  lift: number,
  sweep: number,
): Pose {
  const { rest } = bind(true)
  const { wrist } = anatomy()
  const q0 = new T.Quaternion(),
    q1 = new T.Quaternion(),
    s0 = V(),
    s1 = V(),
    temp = V()
  const pivot = (i: number, from: Vec, to: Vec) => {
    a.bones[i].decompose(temp, q0, s0)
    b.bones[i].decompose(temp, q1, s1)
    return transform(
      from,
      to,
      new T.Matrix4().compose(V(), q0.slerp(q1, t), s0.lerp(s1, t)),
    )
  }
  const origin = V(a.report.origin).lerp(V(b.report.origin), t)
  origin.y += lift
  const palm = pivot(0, V(), origin),
    wristAt = wrist.clone().applyMatrix4(palm)
  const { direction, report: arm } = armPose(
    true,
    wristAt,
    o.rig?.body,
    o.rig?.pick?.arm,
    sweep,
    o,
  )
  const side = V().setFromMatrixColumn(palm, 1)
  const bones = [
    palm,
    transform(wrist, wristAt, axes(direction.clone().negate(), side, -1)),
  ]
  const fingers = {} as HandReport['fingers']
  for (const [i, d] of digits.entries()) {
    const bind = rest[i]
    // Carry CMC opposition across a grip change in palm space.
    // Reverting to the bind root here would pop at both ends.
    const root =
      i === 0
        ? V(a.report.fingers[d][0])
            .applyMatrix4(a.bones[0].clone().invert())
            .lerp(
              V(b.report.fingers[d][0]).applyMatrix4(
                b.bones[0].clone().invert(),
              ),
              t,
            )
        : bind[0].clone()
    const path = [root.applyMatrix4(palm)]
    for (let j = 0; j < 3; j++) {
      const matrix = pivot(bones.length, bind[j], path[j])
      bones.push(matrix)
      path.push(bind[j + 1].clone().applyMatrix4(matrix))
    }
    fingers[d] = path.map(pt) as [Point, Point, Point, Point]
  }
  return {
    bones,
    report: {
      ...arm,
      origin: pt(origin),
      wrist: pt(wristAt),
      arm: pt(wristAt.clone().addScaledVector(direction, 120)),
      fingers,
    },
  }
}
export function perform(o: Playing, strings: StringPose[], mode?: string) {
  const report: PerformanceFrame = { strings }
  const group = gripChange(o, strings)
  const first = group?.attack ?? pickStroke(o, strings)
  const change = group && 'change' in group ? group.change : undefined
  let pick = first
  let lift = 0
  if (change) {
    const {
      b: { attack: last },
      t,
    } = change
    // Clear the wires during the transfer. The pick is visible only with
    // a closed grip. Switching from flat to hybrid keeps it in hand.
    lift = 7 * Math.sin(Math.PI * t) ** 2
    const point = first.point.clone().lerp(last.point, t)
    point.y += lift
    pick = {
      ...first,
      point,
      player: first.player === 'pick' ? last.player : first.player,
      stroke: T.MathUtils.lerp(first.stroke, last.stroke, t),
      travel: T.MathUtils.lerp(first.travel, last.travel, t),
    }
  }
  const { grip, roll } =
    mode === 'both' || mode === 'fret' || o.rig?.body?.follow
      ? prepared(o, strings)
      : { grip: new Map<Digit, Grip>(), roll: 0 }
  const follow = o.rig?.body?.follow ?? 0
  if (follow) {
    // Share one shoulder line between both solvers. Derive the postural
    // adjustment from the score so seeking never depends on frame history.
    const avg = V(),
      body = o.rig!.body!
    let count = 0
    for (const g of grip.values()) {
      avg.addScaledVector(g.point, g.amount)
      count += g.amount
    }
    avg.multiplyScalar(1 / Math.max(1, count))
    const lean = Math.tanh((avg.z - 60) / 56)
    const stroke = Math.tanh(pick.point.x / 40)
    const shift = vv(
      0.7 * stroke - 1.6 * lean,
      1.6 * stroke - 4 * lean,
      11 * lean - 1.2 * stroke,
    )
    const origin = pt(
      V(body.origin ?? shoulderOrigin).addScaledVector(shift, follow),
    )
    o = { ...o, rig: { ...o.rig, body: { ...body, origin } } }
  }
  const fret =
    mode === 'both' || mode === 'fret'
      ? poseHand(o, false, grip, pick, roll)
      : undefined
  let right: Pose | undefined
  if (mode === 'both' || mode === 'pick') {
    right = poseHand(
      group ? { ...o, strokes: group.strokes } : o,
      true,
      new Map(),
      first,
      0,
      o,
    )
    if (change) {
      const { b, t } = change
      const dest = poseHand(
        { ...o, strokes: b.strokes },
        true,
        new Map(),
        b.attack,
        0,
        o,
      )
      const turn = (p: AttackPose) =>
        p.player === 'pick' ? Math.tanh((p.point.x - 5) / 35) : 0
      const source = right
      right = regrip(
        o,
        source,
        dest,
        t,
        lift,
        T.MathUtils.lerp(turn(first), turn(b.attack), t),
      )
      if (pick.player !== 'pick') {
        // The pads stay compressed for the first part of the opening.
        // Carry the grip plane with the palm while contact pressure fades.
        const leaving = first.player === 'pick'
        const held = leaving ? first : b.attack
        const amount = 1 - smooth((leaving ? t : 1 - t) / 0.32)
        const follow = right.bones[0]
          .clone()
          .multiply((leaving ? source : dest).bones[0].clone().invert())
        right.squeeze = {
          amount,
          point: held.point.clone().applyMatrix4(follow),
          normal: vv(0, 0, 1)
            .applyQuaternion(bladeRotation(o, held))
            .transformDirection(follow),
        }
      }
    }
  }
  if (fret) report.fret = fret.report
  if (right) {
    report.pick = right.report
    if (pick.player === 'pick') {
      report.plectrum = pt(pick.point)
      const q = bladeRotation(o, pick),
        direction = vv(0, -1, 0).applyQuaternion(q)
      report.blade = {
        normal: pt(vv(0, 0, 1).applyQuaternion(q)),
        tipDirection: pt(direction),
        grip: pt(pick.point.clone().addScaledVector(direction, -14)),
      }
    }
  }
  return { fret, right, pick, report }
}
function skin(right = false) {
  const { n, p, id, index } = right ? anatomy() : data()
  const color = right ? undefined : data().color
  const g = new T.BufferGeometry()
  const c = new Float32Array(3 * n),
    uv = new Float32Array(2 * n)
  const swatch = new T.Color()
  for (let i = 0; i < n; i++) {
    if (color)
      swatch
        .setRGB(
          color[i * 4] / 255,
          color[i * 4 + 1] / 255,
          color[i * 4 + 2] / 255,
          T.SRGBColorSpace,
        )
        .toArray(c, 3 * i)
    uv[2 * i] = (p[3 * i] + p[3 * i + 2] * 0.54) / 18
    uv[2 * i + 1] = (p[3 * i + 1] - 0.73 * p[3 * i + 2]) / 18
  }
  g.setAttribute(
    'position',
    new T.BufferAttribute(p.slice(), 3).setUsage(T.DynamicDrawUsage),
  )
  g.setAttribute('color', new T.BufferAttribute(c, 3))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setIndex(new T.BufferAttribute(index, 1))
  const noise = new Uint8Array(256 * 256)
  let seed = 17
  for (let i = 0; i < noise.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) | 0
    noise[i] = 128 + ((seed >>> 24) - 128) * 0.76
  }
  const pores = new T.DataTexture(noise, 256, 256, T.RedFormat)
  pores.wrapS = pores.wrapT = T.RepeatWrapping
  pores.magFilter = T.LinearFilter
  pores.minFilter = T.LinearMipmapLinearFilter
  pores.generateMipmaps = true
  pores.needsUpdate = true
  // Distances in the undeformed mesh keep fine folds locked to each joint.
  const detail = new Float32Array(n * 4)
  const { rest } = bind(right)

  // Expose anatomical ownership for surface picking and diagnostics.
  // Zero denotes the palm or arm. One through five run thumb to pinky.
  const digitId = new Uint8Array(n)
  for (let i = 0; i < n; i++)
    digitId[i] = Math.max(0, 1 + Math.floor((id[i * 4] - 2) / 3))
  g.setAttribute('digitId', new T.BufferAttribute(digitId, 1))
  const tipSpace = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const bone = id[i * 4]
    const digit = Math.floor((bone - 2) / 3)
    const point = new T.Vector3().fromArray(p, 3 * i)
    detail[4 * i] = detail[4 * i + 2] = right ? -30 : 30
    tipSpace[3 * i] = -2
    if (digit >= 0) {
      const r = rest[digit]
      const tangent = unit(r[3].clone().sub(r[0]))
      const lateralAxis = right && !digit ? vv(0, -1, 0.26) : across.clone()
      const gaps = [1, 2].map((j) => point.clone().sub(r[j]).dot(tangent))
      detail[4 * i] = gaps[0]
      detail[4 * i + 2] = gaps[1]
      detail[4 * i + 3] = 1
      // Limit the fold to dorsal and volar skin. A circumferential
      // crease around an extended thumb reads as a separate segment.
      if (right && !digit) {
        const back = unit(
          tangent.clone().cross(lateralAxis.clone().cross(tangent)),
        )
        const radial = point.clone().sub(r[2]).dot(back)
        detail[4 * i + 3] = 0.24 + 0.52 * smooth((Math.abs(radial) - 2) / 6)
      }
      if (bone === digit * 3 + 4) {
        const r = rest[digit]
        const axis = r[3].clone().sub(r[2]),
          length = axis.length()
        axis.normalize()
        const side = unit(lateralAxis.clone().cross(axis)),
          dorsal = axis.clone().cross(side)
        const local = point.clone().sub(r[2])
        tipSpace[3 * i] = local.dot(axis) / length
        tipSpace[3 * i + 1] =
          (local.dot(side) + [0, 0.12, 1.2, 0.35, 0.18][digit]) /
          [5.6, 5.12, 5.25, 4.93, 4.1][digit]
        tipSpace[3 * i + 2] = local.dot(dorsal)
      }
      detail[4 * i + 1] = point
        .clone()
        .sub(r[1])
        .dot(unit(lateralAxis.clone().cross(tangent)))
    }
  }
  const details = new Float32Array(n * 4)
  const nailPlate = right ? anatomy().nail : undefined
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) details[i * 4 + j] = tipSpace[3 * i + j]
    details[4 * i + 3] = nailPlate?.[i] ?? 0
  }
  g.setAttribute('tipSpace', new T.BufferAttribute(details, 4))
  g.setAttribute('anatomy', new T.BufferAttribute(detail, 4))
  const mat = new T.MeshStandardNodeMaterial({
    vertexColors: true,

    roughness: 0.52,
  })
  const info = attribute('anatomy', 'vec4')
  // Signed distance on the distal phalanx. The plate, cuticle and
  // free edge have different color, relief and roughness under a moving light.
  const tip = attribute('tipSpace', 'vec4')
  const thumb = attribute('digitId', 'float')
    .greaterThan(0.5)
    .and(attribute('digitId', 'float').lessThan(1.5))
  const plateCoord = tip.w
  const ny = right
    ? tip.y.mul(thumb.select(0.76, 0.93))
    : thumb.select(
        tip.y.sub(float(0.25).sub(tip.x.sub(0.5).mul(0.68))).mul(1.14),
        tip.y,
      )
  // Short, rounded plates leave a small lip of fingertip above the string.
  const nx = right
    ? tip.x.sub(0.635).mul(2.65)
    : tip.x
        .sub(thumb.select(0.772, 0.73))
        .add(ny.pow2().mul(0.024))
        .add(ny.mul(0.004))
        .div(thumb.select(0.23, 0.223))
  const sdf = nx
    .pow2()
    .pow2()
    .add(ny.pow2().mul(0.92).add(ny.pow2().pow2().mul(0.18)))
    .add(nx.pow2().sub(nx.pow2().pow2()).mul(0.42))
  const dorsal = smoothstep(0.56, 1.75, tip.z)
  const nail = right
    ? smoothstep(0.01, 0.05, plateCoord)
    : float(1)
        .sub(smoothstep(0.86, 1.085, sdf))
        .mul(dorsal)
  const cuticle = exp(sdf.sub(1.19).mul(3.7).pow2().negate())
    .mul(dorsal)
    .mul(float(1).sub(smoothstep(0.72, 0.98, nx)))
  const edgeWhite = right
    ? smoothstep(
        0.89,
        0.944,
        plateCoord.add(ny.pow2().mul(0.107)).add(sin(ny.mul(8)).mul(0.006)),
      )
    : smoothstep(
        thumb.select(0.918, 0.882),
        thumb.select(0.953, 0.915),
        tip.x
          .add(ny.pow2().mul(0.046).add(ny.mul(0.009)))
          .add(sin(ny.mul(7.2)).mul(0.003)),
      ).mul(nail)
  const crescent = right
    ? float(1)
        .sub(smoothstep(0.29, 0.38, plateCoord.add(ny.pow2().mul(0.25))))
        .mul(nail)
    : float(1)
        .sub(smoothstep(0.566, 0.606, tip.x.add(ny.pow2().mul(0.104))))
        .mul(nail)
  // The bind-space projections cover one another around the sides
  // of the fingers, where a single planar texture stretches into lines.
  g.setAttribute('skinCoord', new T.BufferAttribute(p, 3))
  // A tangent projection of the noise becomes a visible grid on a
  // flat patch of skin. Weight each projection by the bind normal and
  // rotate the octaves independently. No camera-dependent texture swim.
  g.computeVertexNormals()
  const restNormal = g.getAttribute('normal')
  const weights = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const x = restNormal.getX(i) ** 2,
      y = restNormal.getY(i) ** 2,
      z = restNormal.getZ(i) ** 2
    const norm = Math.hypot(x, y, z) || 1
    weights.set([z / norm, x / norm, y / norm], 3 * i)
  }
  g.setAttribute('coverage', new T.BufferAttribute(weights, 3))
  const coverage = attribute('coverage', 'vec3')
  const surface = attribute('skinCoord', 'vec3').div(18)
  const skinSample = (frequency: number) => {
    const q = surface.mul(frequency)
    const theta = frequency * 37.5 + 0.46
    const uv = (a: typeof q.xy, k: number) => {
      const c = Math.cos(theta + k),
        s = Math.sin(theta + k)
      return texture(pores, a.mul(c).add(a.yx.mul(vec2(-s, s)))).r
    }
    return dot(
      vec3(uv(q.xy, 0), uv(q.yz, 0.8), uv(q.zx, 1.6)).sub(0.5),
      coverage,
    ).mul(0.92)
  }
  const speck = skinSample(1)
  const grain = skinSample(0.185)
  const flesh = skinSample(0.032)
  // The capillaries and folds move with the bind-space surface. Break
  // up the nail margin and separate the highlights from the dry skin.
  const joint = info.x
    .lessThan(info.z.abs())
    .and(info.x.greaterThan(info.z.abs().negate()))
    .select(info.x, info.z)
  const along = joint
    .add(sin(info.y.mul(0.46)).mul(0.24))
    .add(info.y.pow2().mul(0.013))
    .add(grain.mul(0.21))
    .add(flesh.mul(0.67))
  const thumbFold = uniform(right ? 0.72 : 0.2)
  const fold = exp(joint.mul(0.183).pow2().negate()).mul(
    smoothstep(0.91, 1, info.w).add(
      smoothstep(0.24, 0.76, info.w)
        .mul(float(1).sub(smoothstep(0.8, 0.91, info.w)))
        .mul(thumbFold),
    ),
  )
  const fine = skinSample(0.47)
  const mottling = skinSample(0.076)
  const wrinkle = along.add(mottling.mul(0.5)).add(fine.mul(0.12))
  const branch = wrinkle
    .sub(2.56)
    .add(sin(info.y.mul(0.91)).mul(0.49))
    .sub(info.y.mul(0.23))
    .add(mottling.mul(0.87))
  // Short branching folds around the hinge with different spacing
  // on each digit. Cross-lines fade around the collateral surfaces.
  const phase = attribute('digitId', 'float').mul(4.1)
  const lateral = info.y
  const fanLines = wrinkle
    .add(lateral.mul(0.18))
    .add(sin(lateral.mul(0.6).add(phase)).mul(0.31))
  const skinLine = (v: T.Node<'float'>, width: number) =>
    exp(v.mul(width).pow2().negate())
  const ripple = skinLine(fanLines.add(2.4), 3.1)
    .add(skinLine(fanLines.add(3.8).add(lateral.mul(0.16)), 3.9).mul(0.52))
    .add(skinLine(fanLines.sub(3.5).sub(lateral.mul(0.29)), 3.6).mul(0.68))
    .mul(
      smoothstep(-0.18, 0.34, sin(lateral.mul(0.51).add(phase)).add(mottling)),
    )
  const crease = exp(wrinkle.mul(2.85).pow2().negate())
    .add(ripple.mul(right ? 0.83 : 0.55))
    .add(exp(branch.mul(3.9).pow2().negate()).mul(0.31))
    .add(
      exp(
        wrinkle
          .sub(1.55)
          .add(sin(info.y.mul(0.71)).mul(0.33))
          .mul(3.4)
          .pow2()
          .negate(),
      ).mul(0.55),
    )
    .add(
      exp(wrinkle.add(1.1).sub(info.y.mul(0.08)).mul(3.7).pow2().negate()).mul(
        0.45,
      ),
    )
    .mul(fold)
    .mul(float(1).sub(smoothstep(4.8, 8.2, abs(lateral)).mul(0.74)))
    .mul(float(1).sub(nail))
  const dry = float(1).sub(nail)
  const epidermis = float(1)
    .add(speck.mul(0.055))
    .add(fine.mul(0.097))
    .add(grain.mul(0.091))
    .add(mottling.mul(0.145))
    .add(flesh.mul(0.13))
  // Pick up cool venous variation beneath the warm epidermis. Both layers
  // are registered in bind space, so they stay put as the hand turns.
  const undertone = skinSample(0.009)
  // The distal pad is warmer than the nail fold. Fade the fine
  // ridges when the projected spacing falls below a pixel.
  const pad = smoothstep(0.33, 0.89, tip.x).mul(
    smoothstep(-2.6, 1.3, tip.z.negate()),
  )
  const loop = tip.x.sub(0.83).mul(24)
  const ridgePhase = loop
    .pow2()
    .add(tip.y.mul(4).add(0.7).pow2())
    .add(0.23)
    .sqrt()
    .mul(14.8)
    .add(fine.mul(0.41))
  const ridges = sin(ridgePhase)
    .mul(pad)
    .mul(float(1).sub(smoothstep(0.64, 2.9, ridgePhase.fwidth())))
  const skinTone = vec3(1.29, 1.34, 1.44)
    .add(vec3(-0.13, 0.054, 0.095).mul(undertone))
    .sub(vec3(0.032, 0.17, 0.154).mul(fold))
    .sub(
      vec3(0.22, 0.34, 0.32)
        .mul(crease)
        .mul(right ? 0.76 : 1),
    )
    .sub(vec3(0.078, 0.146, 0.127).mul(cuticle))
    .add(vec3(0.204, -0.09, -0.074).mul(flesh))
    .add(vec3(0.127, 0.028, 0.036).mul(pad))
    .add(ridges.mul(0.013))
  const striae = sin(ny.mul(94).add(nx.mul(0.47)).add(grain.mul(1.32)))
  const nailBed = exp(nx.add(0.21).mul(2).pow2().negate())
  // Break up the keratin edge. Nails remain anchored to their distal
  // bone, with a curved highlight and a soft, translucent root.
  const halfMoon = exp(
    nx.add(0.85).add(ny.pow2().mul(0.46)).mul(4).pow2().negate(),
  )
  const plate = (right ? vec3(1.15, 1.31, 1.3) : vec3(1.28, 1.47, 1.4))
    .add(vec3(0.054, 0.095, 0.073).mul(halfMoon))
    .add(vec3(0.105, 0.085, 0.072).mul(mottling))
    .add(vec3(0.056, -0.045, -0.026).mul(nailBed))
    .add(vec3(0.066, 0.163, 0.135).mul(crescent))
    .add(vec3(0.47, 0.71, 0.66).mul(edgeWhite))
    .sub(vec3(0.03, 0.09, 0.086).mul(ny.pow2()))
    .add(striae.mul(right ? 0.012 : 0.005))
  const shade = skinTone
    .mul(dry)
    .add(plate.mul(nail))
    .mul(epidermis.sub(epidermis.sub(1).mul(nail).mul(0.89)))
  // Skin relief in local millimetres, filtered by the footprint of a pixel.
  // Use the slope of the height field on the deformed mesh so creases
  // scatter light across a joint, and the nail plate catches a softer strip.
  const height = speck
    .mul(0.009)
    .add(fine.mul(0.019))
    .add(grain.mul(0.033))
    .mul(dry)
    .add(ridges.mul(0.006))
    .sub(crease.mul(right ? 0.113 : 0.137))
    .sub(cuticle.mul(right ? 0.074 : 0.042))
    .add(
      nail.mul(
        float(0.098)
          .sub(ny.pow2().mul(0.143))
          .sub(nx.pow2().mul(0.038))
          .add(striae.mul(0.00025)),
      ),
    )
  const dx = positionView.dFdx(),
    dy = positionView.dFdy()
  const rx = dy.cross(normalView),
    ry = normalView.cross(dx)
  const det = dx.dot(rx)
  const grad = rx.mul(height.dFdx()).add(ry.mul(height.dFdy()))
  mat.normalNode = normalize(
    normalView.sub(grad.mul(det.sign().div(det.abs().max(0.0005)))),
  )
  const eye = normalize(cameraPosition.sub(positionWorld))
  const edge = float(1)
    .sub(limit(dot(eye, normalWorld), 0, 1))
    .pow(3)
  const rim = vec3(0.015, 0.008, 0.005).mul(edge).mul(dry)
  const glint = exp(dot(eye, normalWorld).sub(0.82).mul(9).pow2().negate())
    .mul(exp(ny.add(0.34).add(nx.mul(0.12)).mul(6).pow2().negate()))
    .mul(nail)
  // The wire cuts light across a small region of flesh. Its axial
  // position comes from the same vibrating string as the contact solve.
  const wires = right
    ? Array.from({ length: 6 }, () => uniform(new T.Vector3()))
    : []
  let shadeAtContact: T.Node<'float'> = float(1)
  for (const wire of wires) {
    const q = positionLocal.mul(vec3(1, 1, -1)).sub(wire)
    const gap = q.xy.dot(q.xy).add(q.z.pow2().mul(0.001))
    shadeAtContact = shadeAtContact.mul(
      float(1).sub(exp(gap.div(-2.35)).mul(0.42)),
    )
  }
  const body = output.rgb
    .mul(shade)
    .add(rim)
    .add(
      vec3(0.008, 0.003, 0.002)
        .mul(dry)
        .mul(float(1).sub(limit(output.r, 0, 1))),
    )
    .add(
      vec3(0.136, 0.102, 0.08)
        .mul(glint)
        .mul(right ? 0.88 : 1),
    )
  mat.roughnessNode = float(0.54)
    .sub(nail.mul(right ? 0.143 : 0.174))
    .add(grain.mul(0.21).mul(dry))
    .add(crease.mul(0.1))
    .add(undertone.mul(0.087).mul(dry))
  mat.outputNode = vec4(body.mul(shadeAtContact), output.a)
  const mesh = new T.Mesh(g, mat)
  mesh.userData.pores = pores
  mesh.userData.thumbFold = thumbFold
  mesh.userData.wires = wires
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
// Bind-space masks keep corrective shapes off the nail plates, finger pads
// and webs. Preserve the bony cap on the outside of a bent joint while
// allowing soft tissue on the inside to compress.
function sculpt() {
  const { rest } = bind(false)
  const { n, p: original, id } = data()
  const p = original.slice()
  const [, , hinge, tip] = rest[0]
  const axis = tip.clone().sub(hinge)
  const length = axis.length()
  axis.normalize()
  const side = unit(across.clone().cross(axis))
  const dorsal = axis.clone().cross(side)
  const polish: { at: number; normal: Vec; mask: number }[] = []
  // Form a smooth convex thumbnail in bind space. Keep the pad, folds
  // and underside untouched so the same contact surface feeds the solver.
  for (let i = 0; i < n; i++) {
    if (id[i * 4] !== 4) continue
    const q = V().fromArray(p, 3 * i)
    const local = q.clone().sub(hinge)
    const u = local.dot(axis) / length
    const v = local.dot(side) / 5.6 - (0.25 - (u - 0.5) * 0.68)
    const back = local.dot(dorsal)
    const width = (u - 0.74) / 0.26
    const m =
      smooth((back - 2.9) / 2.4) *
      smooth((1.22 - width ** 4 - 1.14 * v * v) / 0.55)
    const mask =
      smooth((back - 1.8) / 2.8) *
      smooth((1.5 - width ** 4 - 1.14 * v * v) / 0.58)
    if (mask)
      polish.push({
        at: 3 * i,
        mask,
        normal: dorsal
          .clone()
          .addScaledVector(
            axis,
            (2 * 9.7 * (u - 0.524) + 0.68 * 6.7 * v) / length,
          )
          .addScaledVector(side, (6.7 * v) / 5.6)
          .normalize(),
      })
    if (!m) continue
    const plate = 8.29 - 9.7 * (u - 0.524) ** 2 - 3.35 * v * v
    const edge = smooth((u - 0.83) / 0.08)
    q.addScaledVector(
      dorsal,
      m * T.MathUtils.clamp(plate + 0.23 * edge - back, -0.68, 0.88),
    )
    q.addScaledVector(axis, 0.51 * m * edge)
    q.toArray(p, i * 3)
  }
  const joints = new Uint8Array(n)
  const radius = new Float32Array(n)
  const cover = new Float32Array(n)
  const relief = new Float32Array(n)
  const tone = new Float32Array(n)
  const soften = new Float32Array(n)
  const vascular = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2]
    const b = id[i * 4],
      d = Math.floor((b - 2) / 3)
    if (b <= 3 || b === 5) {
      // Only relax the web and base of the thumb. Never blur the contact pads.
      soften[i] =
        0.77 *
        smooth((-y - 8) / 14) *
        smooth((-x + 4) / 23) *
        smooth((x + 129) / 39)
    }
    if (b === 5 || b < 2) {
      soften[i] = Math.max(
        soften[i],
        0.98 *
          smooth((-y - 3) / 9) *
          smooth((32 - Math.abs(x - 3)) / 12) *
          smooth((-z + 7) / 4),
      )
    }
    if (d >= 2 && (b - 2) % 3 === 0) {
      soften[i] = Math.max(
        soften[i],
        0.65 * smooth((18 - Math.abs(x - rest[d][0].x - 6)) / 10),
      )
    }
    if (x < -79) {
      const inside = smooth((-z - 8) / 9)
      const along = x + 95 + 0.006 * y * y + Math.sin(0.36 * y) * 0.45
      const crease =
        inside *
        (Math.exp(-0.9 * along * along) +
          0.56 * Math.exp(-1.4 * (along + 4.7 + 0.12 * y) ** 2))
      relief[i] += 0.28 * crease
      tone[i] += 0.48 * crease
    }
    if (d > 0) {
      const j =
        b === 3 * d + 2
          ? 1
          : b === 3 * d + 4
            ? 2
            : rest[d][1].distanceToSquared(vv(x, y, z)) <
                rest[d][2].distanceToSquared(vv(x, y, z))
              ? 1
              : 2
      const q = vv(x, y, z).sub(rest[d][j])
      const dir = unit(rest[d][j + 1].clone().sub(rest[d][j - 1]))
      const dorsal = unit(dir.clone().cross(across.clone().cross(dir)))
      const r = d === 4 ? 0.83 : 1
      const s = q.dot(dir) / r
      const mask =
        smooth((q.dot(dorsal) / r - 1) / 4) * smooth((11 - Math.abs(s)) / 6)
      // Relax the high-curvature dorsal skin at the two hinges. Keep
      // pad and nail vertices out of the relaxation neighbourhood.
      if (mask > 0) {
        soften[i] = Math.max(soften[i], mask * (j === 1 ? 0.18 : 0.105))
        cover[i] = mask
        joints[i] = d * 3 + j
        radius[i] = q.length()
      }
    }
    if (z > 2 && x < -6) {
      // Taper the superficial vessels away before the finger joints.
      const mask =
        smooth((z - 2) / 10) * smooth((-x - 6) / 24) * smooth((x + 200) / 78)
      const curve = 2.6 * Math.sin(x * 0.072) + 1.32 * Math.sin(x * 0.161)
      const vein = (v: number) => Math.exp(-0.155 * v * v)
      const trunk = vein(y - 6 - 0.087 * x - curve) * smooth((-x - 18) / 25)
      const branch =
        vein(y - 13 - 0.297 * x - curve * 0.58) * smooth((x + 52) / 24)
      const outer = vein(y + 14 - 0.038 * x + curve) * smooth((x + 138) / 52)
      const v = mask * (Math.max(trunk, branch) + outer * 0.8)
      relief[i] += 0.41 * v
      vascular[i] = v
    }
    if (z < 2 || x > 13 || x < -114) continue
    // Dorsal ridges follow each extensor toward its knuckle, converging
    // at the retinaculum. Leave the pads and the wrist crease untouched.
    let amount = 0
    for (let k = 1; k <= 4; k++) {
      const m = rest[k][0],
        dx = x - m.x
      const offset = y - (m.y * (1 + 0.0058 * Math.min(0, dx)) + 0.04 * dx)
      const tendon =
        Math.exp(-(offset * offset) / 7.4) *
        smooth(-dx / 14) *
        smooth((dx + 102) / 40)
      const cap = Math.exp(-((dx + 3) ** 2) / 74 - (offset * offset) / 42)
      amount += 0.83 * tendon + 1.63 * cap
    }
    const back = smooth((z - 2) / 9)
    const styloid = Math.exp(-((x + 91) ** 2) / 85 - (y - 17) ** 2 / 54)
    relief[i] += (amount + 1.1 * styloid) * back
    tone[i] += Math.min(1, amount * 0.49) * back
  }
  const graph = new Map<number, Set<number>>()
  const idx = data().index
  for (let i = 0; i < idx.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const k = idx[i + j]
      if (soften[k] > 0) {
        let adjacent = graph.get(k)
        if (!adjacent) graph.set(k, (adjacent = new Set()))
        adjacent.add(idx[i + ((j + 1) % 3)])
        adjacent.add(idx[i + ((j + 2) % 3)])
      }
    }
  // One packed adjacency list for the thumb web. Reuse it for both hands.
  const shapes = corrections.sides.fret
  if (
    n !== corrections.vertices ||
    idx.length !== corrections.triangles * 3 ||
    corrections.version !== 1
  )
    throw Error('Hand corrective topology mismatch')
  const influence = (values: number[]) => {
    const v = new Float32Array(n * 3)
    for (let k = 0; k < values.length; k += 4) {
      const i = 3 * values[k]
      for (let j = 0; j < 3; j++) v[i + j] = values[k + j + 1] * 0.001
    }
    return v
  }
  const oppose = influence(shapes.Oppose),
    flex = influence(shapes.Flex)
  // Number the mobile vertices first and the fixed rim last. A single
  // compact patch is enough for all iterations of the skin relaxation.
  const slots = new Map<number, number>()
  const offsets: number[] = []
  const slot = (i: number) => {
    let j = slots.get(i)
    if (j === undefined) {
      j = offsets.length * 3
      slots.set(i, j)
      offsets.push(i * 3)
    }
    return j
  }
  for (const i of graph.keys()) slot(i)
  const neighbors: number[] = []
  const weights = new Float32Array(graph.size)
  const ends = new Uint32Array(graph.size)
  let t = 0
  for (const [i, adjacent] of graph) {
    for (const j of adjacent) neighbors.push(slot(j))
    weights[t] = soften[i]
    ends[t++] = neighbors.length
  }
  const blend = {
    offsets: new Uint32Array(offsets),
    weights,
    ends,
    coeff: relaxation(31, 14),
    out: new Float32Array(3 * offsets.length),
    src: new Float32Array(3 * offsets.length),
    dst: new Float32Array(3 * offsets.length),
  }
  return {
    polish,
    p,
    joints,
    radius,
    cover,
    relief,
    tone,
    vascular,
    blend,
    neighbors: new Uint32Array(neighbors),
    oppose,
    flex,
  }
}
let fretMask: ReturnType<typeof sculpt>
// A weighted neighbor average on the closed triangle mesh has spectrum
// in [-1/2,1]. Expand the authored diffusion in the Chebyshev basis on
// that interval. Recurrence uses x T_j = (T_(j-1)+T_(j+1))/2. Fold
// omitted mass into the final two terms to retain both f(1) and f'(1).
function relaxation(passes: number, order: number) {
  let c = new Float64Array(passes + 1)
  c[0] = 1
  for (let k = 0; k < passes; k++) {
    const next = new Float64Array(passes + 1)
    for (let i = 0; i <= k; i++) {
      next[i] += 0.25 * c[i]
      next[Math.abs(i - 1)] += 0.375 * c[i]
      next[i + 1] += 0.375 * c[i]
    }
    c = next
  }
  for (let j = order + 1; j < c.length; j++) {
    const v = (j * j - order * order) / (2 * order - 1)
    c[order] += c[j] * (1 + v)
    c[order - 1] -= c[j] * v
  }
  return c.slice(0, order + 1)
}
// The two work buffers alternate. Both contain the same fixed rim so that
// no pass needs to scatter the patch back onto the full hand.
function relax(
  dst: Float32Array,
  blend: ReturnType<typeof sculpt>['blend'],
  neighbors: Uint32Array,
) {
  const { offsets, weights, ends, out, coeff } = blend
  let a = blend.src
  for (let i = 0, k = 0; i < offsets.length; i++, k += 3) {
    const q = offsets[i]
    a[k] = dst[q]
    a[k + 1] = dst[q + 1]
    a[k + 2] = dst[q + 2]
  }
  let b = blend.dst
  b.set(a)
  for (let i = 0; i < 3 * weights.length; i++) out[i] = a[i] * coeff[0]
  for (let pass = 1; pass < coeff.length; pass++) {
    const factor = pass === 1 ? 4 / 3 : 8 / 3
    const c = coeff[pass]
    for (let i = 0, k = 0, j = 0; i < weights.length; i++, k += 3) {
      const end = ends[i],
        count = end - j,
        w = weights[i] * factor
      let x = 0,
        y = 0,
        z = 0
      for (; j < end; j++) {
        const q = neighbors[j]
        x += a[q]
        y += a[q + 1]
        z += a[q + 2]
      }
      b[k] = 2 * a[k] - b[k] + w * (x / count - a[k])
      out[k] += b[k] * c
      b[k + 1] = 2 * a[k + 1] - b[k + 1] + w * (y / count - a[k + 1])
      out[k + 1] += b[k + 1] * c
      b[k + 2] = 2 * a[k + 2] - b[k + 2] + w * (z / count - a[k + 2])
      out[k + 2] += b[k + 2] * c
    }
    const swap = a
    a = b
    b = swap
  }
  for (let i = 0, k = 0; i < weights.length; i++, k += 3) {
    const q = offsets[i]
    dst[q] = out[k]
    dst[q + 1] = out[k + 1]
    dst[q + 2] = out[k + 2]
  }
}

function deform(
  mesh: ReturnType<typeof skin>,
  pose: Pose,
  right: boolean,
  o: Playing,
  rows: StringPose[],
  pick?: T.Mesh,
  probe = false,
  hybrid = false,
) {
  if (right) {
    if (!probe)
      rows.forEach((row, i) => mesh.userData.wires[i].value.fromArray(row.pick))
    deformAtelier(mesh, pose, o, rows, pick, probe, hybrid)
    if (!probe) finishSkin(mesh, o)
    return
  }
  const { n, id } = data()
  const { joints: palette, weight } = bind(right)
  const {
    polish,
    p,
    joints,
    radius,
    cover,
    relief,
    tone,
    vascular,
    blend,
    neighbors,
    oppose,
    flex,
  } = (fretMask ??= sculpt())
  const [root, mc, ip, end] = pose.report.fingers.thumb.map(V)
  const proximal = ip.clone().sub(mc)
  const bend = proximal.angleTo(end.clone().sub(ip))
  const swivel = proximal.angleTo(mc.clone().sub(root))
  const flexion = smooth(bend / 1.05)
  const opposition = 0.58 + 0.42 * smooth(swivel / 1.1)
  if (!probe) mesh.userData.thumbFold.value = 0.44 + 0.48 * flexion
  const pivots = digits.flatMap((d) => pose.report.fingers[d].slice(0, 3))
  const wristX = data().wrist.x
  const restThumb =
    !right &&
    !rows.some((r) => r.finger === 'thumb') &&
    !o.rig?.fret?.fingers?.thumb &&
    !o.rig?.fret?.origin &&
    !o.rig?.fret?.wrist &&
    !o.rig?.fret?.offset &&
    !o.rig?.fret?.rotation
  const join = o.spec.joint ?? (o.spec.id === 'electric' ? 17 : 14)
  const neckEnd = o.spec.scale * (1 - 2 ** (-join / 12)) + 10
  const forearm = V(pose.report.wrist).distanceTo(V(pose.report.elbow))
  const exertion = Math.min(
    1,
    rows.reduce(
      (x, row) =>
        x +
        (row.finger ? row.pressure * 0.17 + Math.abs(row.offset) * 0.045 : 0),
      0,
    ),
  )
  // The last rings of the skin terminate inside the rolled cuff.
  const sleeve = o.rig?.body?.visible
  const span = sleeve ? forearm * 0.655 : forearm
  const attr = mesh.geometry.getAttribute('position')
  const dst = attr.array
  const transforms = pose.bones.map((b) => b.elements)
  const sign = 1
  const colors = mesh.geometry.getAttribute('color')
  const base = (mesh.userData.base ??= colors.array.slice()) as Float32Array
  const occluders = new Float64Array(45)
  for (let j = 0; j < digits.length; j++) {
    const f = pose.report.fingers[digits[j]]
    for (let k = 0; k < 3; k++) occluders.set(f[k + 1], 3 * (3 * j + k))
  }
  mesh.scale.z = sign
  for (let i = 0; i < n; i++) {
    const k = 3 * i,
      x = p[k] + oppose[k] * opposition + flex[k] * flexion,
      y = p[k + 1] + oppose[k + 1] * opposition + flex[k + 1] * flexion,
      z =
        p[k + 2] +
        relief[i] +
        oppose[k + 2] * opposition +
        flex[k + 2] * flexion
    let X = 0,
      Y = 0,
      Z = 0,
      sum = 0
    const forearmVertex = x < wristX + 30
    const u = forearmVertex ? smooth((wristX + 30 - x) / 72) : 0
    // The original forearm is pitched relative to the metacarpal plane.
    // Recenter the skin around the solved forearm axis before extending it.
    const fromWrist = Math.max(0, wristX - x)
    const dorsal = z + u * (2.2 + 0.21 * fromWrist)
    const lateral = y + u * (0.041 * fromWrist - 1)
    for (let j = i * 4; j < i * 4 + 4; j++) {
      if (!weight[j]) break
      const w = weight[j]
      // Lengthen only beyond the wrist. Stretching the whole forearm
      // matrix pulls weighted knuckles and the heel of the palm apart.
      const m = transforms[palette[j]]
      const distance = palette[j] === 1 ? Math.max(0, wristX - 30 - x) : 0
      const along = x - distance * ((span - 121) / 94)
      const taper =
        (1 + 0.08 * smooth(distance / 90)) *
        (sleeve ? 1 - 0.69 * smooth((distance - 56) / 25) : 1)
      // The extensor mass swells toward the elbow. At the wrist the
      // radius and ulna remain relatively flat. Never widen the thumb web.
      const belly = smooth((distance - 4) / 62)
      const y1 = lateral * taper * (1 + belly * (0.125 + 0.035 * exertion)),
        z1 =
          dorsal * taper * (1 + belly * (0.072 + 0.045 * exertion)) +
          belly * 1.5
      X += w * (m[0] * along + m[4] * y1 + m[8] * z1 + m[12])
      Y += w * (m[1] * along + m[5] * y1 + m[9] * z1 + m[13])
      Z += w * (m[2] * along + m[6] * y1 + m[10] * z1 + m[14])
      sum += w
    }
    X /= sum
    Y /= sum
    Z /= sum
    if (cover[i] > 0) {
      const pivot = pivots[joints[i]]
      const dx = X - pivot[0],
        dy = Y - pivot[1],
        dz = Z - pivot[2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const restore =
        0.7 *
        cover[i] *
        T.MathUtils.clamp(radius[i] / Math.max(len, 0.1) - 1, 0, 0.73)
      X += dx * restore
      Y += dy * restore
      Z += dz * restore
    }
    // Flatten the soft pad around each wire while retaining its curved sides.
    // The small ridge under the string is a shallow compression groove.
    const dominant = id[4 * i]
    let contactShade = 1
    let blanch = 0
    // Rest the opposing thumb against the same half-ellipse used by
    // the Blender neck loft. Preserve the pad shoulders past the edge.
    if (
      restThumb &&
      dominant >= 2 &&
      dominant <= 4 &&
      Z >= 0 &&
      Z <= neckEnd &&
      Y < -5.9
    ) {
      const half =
        0.5 * o.spec.width[0] +
        ((o.spec.width[1] - o.spec.width[0]) * Z) / o.spec.scale
      const t = X / half
      const back =
        -5.9 - (15 + (3 * Z) / neckEnd) * Math.sqrt(Math.max(0, 1 - t * t))
      const delta = Math.max(
        0,
        Y - back + 0.1 + 0.3 * smooth((Math.abs(t) - 0.42) / 0.24),
      )
      if (delta > 0) {
        Y -= delta * smooth((1 - Math.abs(t)) / 0.13)
        blanch = clamp(delta * 0.45)
      }
    }
    if (
      !right &&
      dominant >= 4 &&
      ((dominant - 4) % 3 === 0 || dominant === 6 || dominant === 5)
    ) {
      const finger = digits[Math.floor((dominant - 2) / 3)]
      for (const row of rows) {
        if (!row.pressure || row.finger !== finger) continue
        const dx = X - row.pad[0],
          dz = Z - row.pad[2]
        const d2 = dx * dx + dz * dz,
          dy = Y - row.pad[1]
        if (d2 > 49 || dy > 3.5) continue
        const radius2 = 15 + 34 * Math.sqrt(row.pressure)
        const strength = clamp(1 - d2 / radius2) * (row.compression / 0.44)
        const floor =
          row.radius * Math.exp((-dx * dx) / 1.85) - 0.042 + dz * 0.016
        const depth = Math.max(0, floor - dy)
        Y += depth * strength
        // Conserve some pad volume on both shoulders of the compression
        // groove. A narrow relief line follows the actual wire diameter.
        X += 0.085 * dx * depth * strength
        Z += 0.045 * dz * depth * strength
        blanch = strength * clamp(1 - dy / 3.5)
      }
    }
    dst[k] = X
    dst[k + 1] = Y
    dst[k + 2] = sign * Z
    if (probe) continue
    const bone = id[4 * i]
    let ao = contactShade
    if (Y > 0 && Math.abs(X) < 26 && Z >= 0 && Z < 480)
      ao *= 1 - 0.39 * Math.exp(-Y * 0.19)
    if (bone >= 2 || x > -80) {
      const finger = Math.floor((bone - 2) / 3)
      let dist = 600
      for (let q = 0; q < 15; q++) {
        // The palm and the bases of the digits share a continuous
        // surface. A hard change of occluder at a dominant-weight
        // boundary paints a sawtooth shadow on the web.
        if (finger === ((q / 3) | 0) || (finger < 0 && q % 3 === 0)) continue
        const dx = X - occluders[3 * q],
          dy = Y - occluders[3 * q + 1],
          dz = Z - occluders[3 * q + 2]
        let gap = dx * dx + dy * dy + dz * dz
        dist = Math.min(dist, gap)
      }
      const fade = finger < 0 ? smooth((x + 80) / 50) * 0.48 : 1
      ao *= 1 - fade * 0.77 * clamp((680 - dist) / 620) ** 2
    }
    colors.setXYZ(
      i,
      base[k] * (0.18 + 0.82 * ao - 0.025 * tone[i] - 0.113 * vascular[i]),
      base[k + 1] *
        (ao + 0.12 * blanch - 0.123 * tone[i] + 0.022 * vascular[i]),
      base[k + 2] *
        (ao + 0.11 * blanch - 0.117 * tone[i] - 0.036 * vascular[i]),
    )
  }
  relax(dst as Float32Array, blend, neighbors)
  separatePads(
    dst as Float32Array,
    mesh.geometry.attributes.digitId.array as Uint8Array,
    p,
    pose.report.fingers,
    sign,
  )
  if (!right && !o.rig?.fret?.origin && !o.rig?.fret?.wrist)
    fitFingerboard(
      dst as Float32Array,
      mesh.geometry.attributes.digitId.array as Uint8Array,
      o.spec,
    )
  if (probe) return
  colors.needsUpdate = attr.needsUpdate = true
  const normalAttr = skinNormals(mesh)
  const ns = normalAttr.array
  // Orient the keratin surface with the last phalanx. Use the crown's
  // analytic slope inside the plate to avoid reflecting the crease loops.
  const plateNormal = new T.Matrix3().getNormalMatrix(pose.bones[4])
  const q = V(),
    normalAt = V()
  for (const { at, mask, normal } of polish) {
    q.copy(normal).applyNormalMatrix(plateNormal)
    q.z *= sign
    normalAt.fromArray(ns, at).lerp(q, mask).normalize().toArray(ns, at)
  }
  normalAttr.needsUpdate = true
  finishSkin(mesh, o)
}
function skinNormals(mesh: ReturnType<typeof skin>) {
  // Area-weighted normals on the same topology used by contact probes.
  // Direct accumulation avoids hundreds of thousands of attribute calls.
  const index = mesh.geometry.index!.array
  const dst = mesh.geometry.attributes.position.array
  let normalAttr = mesh.geometry.getAttribute('normal')
  if (!normalAttr) {
    normalAttr = new T.BufferAttribute(
      new Float32Array(dst.length),
      3,
    ).setUsage(T.DynamicDrawUsage)
    mesh.geometry.setAttribute('normal', normalAttr)
  }
  const ns = normalAttr.array
  ns.fill(0)
  for (let i = 0; i < index.length; i += 3) {
    const a = 3 * index[i],
      b = 3 * index[i + 1],
      c = 3 * index[i + 2]
    const ux = dst[b] - dst[a],
      uy = dst[b + 1] - dst[a + 1],
      uz = dst[b + 2] - dst[a + 2]
    const vx = dst[c] - dst[a],
      vy = dst[c + 1] - dst[a + 1],
      vz = dst[c + 2] - dst[a + 2]
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    ns[a] += x
    ns[a + 1] += y
    ns[a + 2] += z
    ns[b] += x
    ns[b + 1] += y
    ns[b + 2] += z
    ns[c] += x
    ns[c + 1] += y
    ns[c + 2] += z
  }
  for (let k = 0; k < ns.length; k += 3) {
    const inv = 1 / Math.sqrt(ns[k] ** 2 + ns[k + 1] ** 2 + ns[k + 2] ** 2 || 1)
    ns[k] *= inv
    ns[k + 1] *= inv
    ns[k + 2] *= inv
  }
  normalAttr.needsUpdate = true
  return normalAttr
}
function finishSkin(mesh: ReturnType<typeof skin>, o: Playing) {
  if (mesh.scale.z < 0) skinNormals(mesh)
  const mat = mesh.material
  mat.color.set(o.rig?.skin ?? '#ffffff')
  mat.opacity = o.rig?.opacity ?? 1
  if (mat.transparent !== mat.opacity < 1) {
    mat.transparent = !mat.transparent
    mat.depthWrite = !mat.transparent
    mat.needsUpdate = true
  }
  mesh.castShadow = mat.opacity > 0.65
}
// Planning and rendering must use the same pad compression, web and
// skinning. Skip only surface colour and normals for the private probe.
export function fretProbe() {
  const mesh = skin()
  return {
    geometry: mesh.geometry,
    pose(o: Playing, rows: StringPose[]) {
      const { fret } = perform(o, rows, 'fret')
      deform(mesh, fret!, false, o, rows, undefined, true)
      return fret!.report
    },
  }
}
// The renderer mirrors the right hand on the mesh. Test the matching
// string capsules in that local space, using the same skin positions as
// the draw pass, including crease smoothing and fingertip compression.
// Compile once per attack group, outside the render and audio callbacks.
let pickProbe: ReturnType<typeof skin> | undefined
export function pluckContacts(
  o: Playing,
  targets: { s: number; player?: Stroke['player'] }[],
) {
  const rows = stringsAt(o)
  const { right, pick } = perform(o, rows, 'pick')
  if (!right || (pick.player === 'pick' && !pick.hybrid))
    return targets.map(() => false)
  const mesh = (pickProbe ??= skin(true))
  deform(mesh, right, true, o, rows, undefined, true, pick.hybrid)
  const pos = mesh.geometry.attributes.position
  const { id, index } = anatomy()
  const line = new T.Line3(),
    box = new T.Box3()
  const face = new ExtendedTriangle()
  const cell = new T.Box3()
  const load = (p: Vec, a: Point) => p.set(a[0], a[1], -a[2])
  return targets.map(({ s, player }) => {
    if (!player || player === 'pick') return false
    const row = rows[6 - s]
    const bone = 4 + 3 * digits.indexOf(player)
    const segments: T.Line3[] = []
    box.makeEmpty()
    const z = right.report.fingers[player][3][2]
    for (let j = 1; j < row.points.length; j++) {
      if (row.points[j][2] < z - 32 || row.points[j - 1][2] > z + 32) continue
      load(line.start, row.points[j - 1])
      load(line.end, row.points[j])
      box.expandByPoint(line.start).expandByPoint(line.end)
      segments.push(line.clone())
    }
    if (!segments.length) return false
    box.expandByScalar(row.radius)
    for (let j = 0; j < index.length; j += 3) {
      if (id[4 * index[j]] !== bone) continue
      face.a.fromBufferAttribute(pos, index[j])
      face.b.fromBufferAttribute(pos, index[j + 1])
      face.c.fromBufferAttribute(pos, index[j + 2])
      cell
        .makeEmpty()
        .expandByPoint(face.a)
        .expandByPoint(face.b)
        .expandByPoint(face.c)
      if (!cell.intersectsBox(box)) continue
      face.needsUpdate = true
      for (const seg of segments) {
        if (
          -seg.start.z > -cell.min.z + row.radius ||
          -seg.end.z < -cell.max.z - row.radius
        )
          continue
        if (face.closestPointToSegment(seg) <= row.radius) return true
      }
    }
    return false
  })
}
function plectrum() {
  const outline = new T.Shape()
  outline.moveTo(0, 0)
  outline.bezierCurveTo(-2, 0, -12, 14, -11, 21)
  outline.bezierCurveTo(-10, 29, 10, 29, 11, 21)
  outline.bezierCurveTo(12, 14, 2, 0, 0, 0)
  const g = new T.ExtrudeGeometry(outline, {
    depth: 0.74,
    bevelThickness: 0.13,
    bevelSize: 0.2,
    bevelSegments: 4,
    curveSegments: 18,
  })
  g.translate(0, 0, -0.37)
  const material = new T.MeshPhysicalNodeMaterial({
    color: 0x227a64,
    roughness: 0.34,
    clearcoat: 0.54,
  })
  // The thumb and index shade opposite faces. The occluders travel
  // with the distal bones, even when a developer releases the blade.
  const pads = ['thumb', 'index'].map((_, i) => {
    const root = uniform(new T.Vector3())
    const tip = uniform(new T.Vector3())
    const ray = positionWorld.sub(root)
    const bone = tip.sub(root)
    const u = limit(dot(ray, bone).div(dot(bone, bone).max(0.001)), 0, 1)
    const delta = ray.sub(bone.mul(u))
    const radius = i ? 7.38 : 9.86
    const facing = smoothstep(
      0.4,
      radius * 0.72,
      dot(delta, normalWorld).negate(),
    )
    const amount = float(1)
      .sub(smoothstep(radius - 0.9, radius + 5.6, delta.length()))
      .mul(facing)
    return { root, tip, amount }
  })
  const shadow = pads[0].amount.max(pads[1].amount)
  material.outputNode = vec4(
    output.rgb.mul(float(1).sub(shadow.mul(0.72))),
    output.a,
  )
  const blade = new T.Mesh(g, material)
  blade.userData.pads = pads
  return blade
}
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
    this.form?.dispose()
    for (const m of [this.left, this.right, this.capo, this.pick]) {
      m.geometry.dispose()
      m.userData.pores?.dispose()
      m.material.bumpMap?.dispose()
      m.material.dispose()
    }
  }
}
