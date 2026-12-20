import * as T from 'three/webgpu'
import handURL from './hand.bin?url&inline'
import {
  attribute,
  exp,
  sin,
  abs,
  vec3,
  float,
  output,
  vec4,
  uv as texcoord,
  texture,
  dot,
  normalWorld,
  cameraPosition,
  positionWorld,
  normalize,
  clamp as limit,
} from 'three/tsl'
import type { Point } from './music.ts'
import {
  digits,
  clamp,
  smooth,
  stringsAt,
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
// Project the contact onto the distal skin in bind space. The bone endpoint
// sits inside the pad and is not a reliable contact on its own.
const triangles = new Map<number, Uint16Array>()
function padHeight(digit: number, matrix: T.Matrix4, contact: Vec) {
  const { p, id, index } = data()
  let surface = triangles.get(digit)
  if (!surface) {
    const ids: number[] = []
    for (let i = 0; i < index.length; i += 3)
      if (id[index[i] * 4] === 4 + digit * 3)
        ids.push(index[i], index[i + 1], index[i + 2])
    triangles.set(digit, (surface = new Uint16Array(ids)))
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
function chainPose(
  cfg: DigitPose,
  m: Vec,
  tip: Vec,
  dir: Vec,
  elbow: Vec,
  lens: number[],
  F: Vec,
  D: Vec,
  B: Vec,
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
  return solve(m, tip, dir, elbow.addScaledVector(B, 0.02), lens)
}
type Pose = { bones: T.Matrix4[]; report: HandReport }
type Grip = { point: Vec; bar: boolean; amount: number; pressure: number }
function grips(o: Playing, strings: StringPose[]) {
  const map = new Map<Digit, Grip>()
  for (const row of strings)
    if (row.finger) {
      const d = row.finger,
        prev = map.get(d)
      const point = V(row.pad)
      point.y += row.radius
      if (prev && Math.abs(point.z - prev.point.z) < 1) {
        prev.bar = true
        if (point.x < prev.point.x) prev.point = point
        continue
      }
      const hit = o.strokes?.find(
        (h) => h.string === row.string && h.age >= 0 && !h.ended,
      )
      if (hit?.type === 'harmonic') point.y += 10 * smooth((hit.age - 75) / 180)
      map.set(d, { point, bar: false, amount: 1, pressure: row.pressure })
      if (hit?.hold) {
        const { fret, finger } = hit.hold
        const name = digits[finger === 'T' ? 0 : finger]
        if (name !== d) {
          const point = V(o.spec.frames[row.string + ':' + fret].contact)
          point.z -= 5
          point.y += row.radius
          map.set(name, { point, bar: false, amount: 1, pressure: 1 })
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
        map.set(d, { point, bar: false, amount: 1, pressure: row.pressure })
      }
    }
  return map
}
function prepared(o: Playing, strings: StringPose[]) {
  const live = grips(o, strings)
  const t = o.transition
  if (!t) return live
  const alt = { ...o, ...t, strokes: [] }
  const other = grips(alt, stringsAt(alt))
  for (const [d, g] of other) {
    const now = live.get(d)
    if (!now) {
      const hammer = o.strokes?.some(
        (s) =>
          s.type === 'hammer' &&
          s.hold &&
          digits[s.hold.finger === 'T' ? 0 : s.hold.finger] === d &&
          s.age >= 0 &&
          !s.ended,
      )
      if (!hammer) live.set(d, { ...g, amount: t.amount })
    } else if (now.point.distanceTo(g.point) > 1) {
      now.point.lerp(g.point, 0.5 * t.amount)
      now.point.y += 9 * t.amount
    }
  }
  return live
}
type AttackPose = {
  strings: StringPose[]
  point: Vec
  player: Digit | 'pick'
  travel: number
  active: number
}
function pickStroke(o: Playing, strings: StringPose[]) {
  const pick = o.rig?.plectrum
  const hits = (o.strokes ?? []).filter(
    (h) => !['hammer', 'pull'].includes(h.type ?? ''),
  )
  const prior = hits.filter((h) => h.age >= 0).at(-1)
  const next = hits.find((h) => h.age < 0)
  function at(h: Stroke): AttackPose {
    const player = h.player ?? pick?.player ?? 'pick'
    const row = strings[6 - h.string],
      point = V(row.wire)
        .lerp(V(row.saddle), row.pickRatio)
        .lerp(V(row.pick), 1 - smooth(Math.abs(h.age) / 20))
    const dir = h.direction === 'up' ? -1 : 1
    const sweep = Math.tanh(h.age / 39)
    const active = Math.exp(-Math.pow(h.age / 54, 2))
    const distance = pick?.travel ?? (player === 'pick' ? 8 : 4.8)
    const approach = dir * sweep
    point.x += distance * approach
    point.y +=
      (player === 'pick' ? -(pick?.depth ?? 1.25) : 0.15) +
      Math.abs(sweep) ** 2 * 6.8
    return { strings, point, player, travel: approach, active }
  }
  const current = at(prior ?? next ?? { age: -220, string: 3 })
  if (next && prior) {
    const b = at(next)
    const k = prior.age / (prior.age - next.age)
    const w = smooth(k)
    current.point.lerp(b.point, w)
    current.travel += (b.travel - current.travel) * w
    current.active = Math.max(current.active, b.active)
    if (k > 0.5) current.player = b.player
  }
  if (pick?.target) current.point.copy(V(pick.target))
  current.point.add(V(pick?.offset))
  return current
}
function stringsBend(rows: StringPose[]) {
  return rows.reduce(
    (best, r) => (Math.abs(r.offset) > Math.abs(best) ? r.offset : best),
    0,
  )
}
function poseHand(
  o: Playing,
  right: boolean,
  contact: Map<Digit, Grip>,
  pick: AttackPose,
): Pose {
  const { rest, wrist } = data()
  const hand = (right ? o.rig?.pick : o.rig?.fret) ?? {}
  const sg = right ? -1 : 1
  const isPick = pick.player === 'pick'
  // Supinate toward the bass edge when the shorter little finger must reach it.
  const little = contact.get('pinky')
  const reach =
    !right && little ? little.amount * smooth((16 - little.point.x) / 38) : 0
  const rot = rotation(hand.rotation).multiply(
    new T.Quaternion().setFromAxisAngle(up, -0.66 * reach),
  )
  const F = unit(
    right ? vv(0.96, -0.32, 0.16) : vv(-0.32, 1, 0),
  ).applyQuaternion(rot)
  const raw = across.clone().applyQuaternion(rot)
  const D = unit(F.clone().cross(raw)).multiplyScalar(sg),
    B = D.clone().cross(F).multiplyScalar(sg)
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
    minX = Math.min(minX, g.point.x)
  }
  if (!weight) z = o.spec.scale * 0.28
  else z /= weight
  const center = right
    ? ref.clone().add(isPick ? vv(-5, 49, 22) : vv(-12, 48, 8))
    : vv(Math.min(44, 37 + 0.43 * minX) - 3 * reach, 15 + 12 * reach, z)
  if (!right && o.rig?.brace) {
    const bend = stringsBend(pick.strings)
    center.x += bend * 0.18
    center.y += Math.abs(bend) * 0.09
  }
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
  const palm = transform(V(), center, basis.clone())
  const wristAt = wrist.clone().applyMatrix4(palm)
  const armDir = unit(
    hand.arm
      ? V(hand.arm).sub(wristAt)
      : (right
          ? vv(-0.84, 0.22, 0.62)
          : vv(0.525, -0.85, 0.09)
        ).applyQuaternion(rot),
  )
  const arm = transform(
    wrist,
    wristAt,
    axes(armDir.clone().negate(), B, sg).scale(vv(2.17, 1, 1)),
  )
  const bones = [palm, arm]
  const report: HandReport = {
    origin: pt(center),
    wrist: pt(wristAt),
    arm: pt(wristAt.clone().addScaledVector(armDir, 120)),
    fingers: {} as HandReport['fingers'],
  }
  for (const [i, name] of digits.entries()) {
    const chain = rest[i],
      cfg = hand.fingers?.[name] ?? {}
    const m = chain[0].clone().applyMatrix4(palm)
    const g = contact.get(name)
    let tip: Vec, dir: Vec, elbow: Vec
    let surface: Vec | undefined,
      weight = 1
    if (!right) {
      const thumb = i === 0
      tip = thumb
        ? vv(-10, -23, z - 6)
        : vv(
            [0, 7, 3, 7, 15][i],
            [0, 15, 15, 17, 16][i],
            z + [-6, -28, -3, 22, 43][i],
          )
      dir = thumb ? vv(-0.66, 0.71, 0.23) : vv(-0.13, -1, (i - 2) * 0.06)
      elbow = thumb ? vv(-1, -0.4, -0.2) : vv(-0.4, 1, 0)
      if (g) {
        const target = g.point.clone()
        if (g.bar) {
          dir = vv(-1, -0.13, 0)
          target.y += 6.1
          target.x -= 5
        } else if (thumb) {
          dir = vv(0.8, -0.45, 0)
          target.y += 4.5
        } else {
          surface = target.clone()
          weight = g.amount
          target.x += 1
          target.y +=
            [0, -0.84, -1.86, 0.03, -0.26][i] + 0.55 * (1 - g.pressure)
          dir = vv(
            -0.16,
            -1,
            clamp(Math.abs(target.z - m.z) / 36) *
              Math.sign(target.z - m.z) *
              0.37,
          )
        }
        tip.lerp(target, g.amount)
      }
      if (!g && !thumb) tip.addScaledVector(V(hand.offset), 0.75)
    } else {
      const thumb = !i
      // Thumb opposes the curled index. The free fingers fold toward the palm.
      tip = ref
        .clone()
        .add(
          [
            vv(6, 17, -2.7),
            vv(-4, 16, 1.7),
            vv(3, 21, 25),
            vv(0, 22, 44),
            vv(-6, 24, 61),
          ][i],
        )
      dir = thumb ? vv(0.71, -0.28, 0.54) : vv(-0.69, -0.64, -0.21)
      elbow = thumb ? vv(0.22, -0.56, -1) : vv(0.99, 0.31, 0.05)
      if (!isPick) {
        const spread = [-23, -11, 6, 23, 40][i]
        tip = ref
          .clone()
          .add(vv([-19, 6, 15, 24, 30][i], thumb ? 10 : 7, spread))
        const hit = o.strokes
          ?.filter(
            (h) =>
              (h.player ?? o.rig?.plectrum?.player) === name &&
              h.type !== 'hammer' &&
              h.type !== 'pull',
          )
          .sort((a, b) => Math.abs(a.age) - Math.abs(b.age))[0]
        if (hit) {
          const row = pick.strings[6 - hit.string]
          const aim = V(row.wire)
            .lerp(V(row.saddle), row.pickRatio)
            .lerp(V(row.pick), 1 - smooth(Math.abs(hit.age) / 20))
          const k = Math.tanh(hit.age / 42)
          surface = aim.clone()
          surface.y += row.radius + Math.abs(k) * 4
          surface.x += k * (hit.direction === 'up' ? -1 : 1) * 3
          weight = smooth(1 - Math.abs(hit.age) / 158)
          aim.y += [1.8, -0.48, -1.33, 0.46, 0.18][i] + Math.abs(k) * 4
          aim.x += k * (hit.direction === 'up' ? -1 : 1) * 3
          tip.lerp(aim, smooth(1 - Math.abs(hit.age) / 158))
        } else if (!o.strokes?.length && pick.player === name) tip.copy(ref)
        dir = thumb ? vv(0.76, -0.63, 0.2) : vv(-0.13, -1, 0.04)
      }
    }
    let path = chainPose(cfg, m, tip, dir, elbow, lengths(chain), F, D, B, sg)
    function bone(j: number) {
      const local = axes(chain[j + 1].clone().sub(chain[j]), across, 1).invert()
      const bend = path[j + 1].clone().sub(path[j])
      const roll =
        (cfg.twist ?? 0) * degree + (i === 0 ? (right ? -1.1 : 0.69) : 0)
      const world = axes(bend, B, sg, roll)
      const stretch = Math.max(
        0.001,
        bend.length() / chain[j + 1].distanceTo(chain[j]),
      )
      world.scale(vv(stretch, 1, 1))
      return transform(chain[j], path[j], world.multiply(local))
    }
    if (
      surface &&
      weight > 0.6 &&
      !cfg.target &&
      !cfg.curl &&
      !cfg.joints &&
      !cfg.offset &&
      !cfg.spread
    ) {
      surface.y += cfg.lift ?? 0
      for (let pass = 0; pass < 2; pass++) {
        const y = padHeight(i, bone(2), surface)
        if (!Number.isFinite(y) || Math.abs(surface.y - y - 0.025) < 0.006)
          break
        const correction = Math.min(2.5, Math.max(-2.5, surface.y - y - 0.025))
        tip.y += correction * smooth((weight - 0.6) / 0.4)
        path = solve(m, tip, dir, elbow, lengths(chain))
      }
    }
    report.fingers[name] = path.map(pt) as [Point, Point, Point, Point]
    bones.push(bone(0), bone(1), bone(2))
  }
  return { report, bones }
}
export function perform(o: Playing, strings: StringPose[], mode?: string) {
  const report: PerformanceFrame = { strings }
  const pick = pickStroke(o, strings)
  const fret =
    mode === 'both' || mode === 'fret'
      ? poseHand(o, false, prepared(o, strings), pick)
      : undefined
  const right =
    mode === 'both' || mode === 'pick'
      ? poseHand(o, true, new Map(), pick)
      : undefined
  if (fret) report.fret = fret.report
  if (right) {
    report.pick = right.report
    if (pick.player === 'pick') report.plectrum = pt(pick.point)
  }
  return { fret, right, pick, report }
}
function skin() {
  const { n, p, color, index } = data()
  const g = new T.BufferGeometry()
  const c = new Float32Array(3 * n),
    uv = new Float32Array(2 * n)
  const swatch = new T.Color()
  for (let i = 0; i < n; i++) {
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
  const detail = new Float32Array(n * 3)
  const { rest, id } = data()
  for (let i = 0; i < n; i++) {
    const bone = id[i * 4]
    const digit = Math.floor((bone - 2) / 3)
    const point = new T.Vector3().fromArray(p, 3 * i)
    detail[3 * i] = 30
    if (digit >= 0) {
      const r = rest[digit]
      const tangent = unit(r[3].clone().sub(r[0]))
      const gaps = [1, 2].map((j) => point.clone().sub(r[j]).dot(tangent))
      detail[3 * i] = Math.min(Math.abs(gaps[0]), Math.abs(gaps[1]))
      detail[3 * i + 1] = point
        .clone()
        .sub(r[1])
        .dot(unit(across.clone().cross(tangent)))
    }
    detail[3 * i + 2] = color[i * 4 + 3] / 255
  }
  g.setAttribute('anatomy', new T.BufferAttribute(detail, 3))
  const mat = new T.MeshStandardNodeMaterial({
    vertexColors: true,
    bumpMap: pores,
    bumpScale: 0.062,
    roughness: 0.52,
  })
  const info = attribute('anatomy', 'vec3')
  const nail = info.z
  const speck = texture(pores, texcoord()).r.sub(0.5)
  const grain = texture(pores, texcoord().mul(0.185)).r.sub(0.5)
  const flesh = texture(pores, texcoord().mul(0.032)).r.sub(0.5)
  const along = info.x
    .add(info.y.pow2().mul(0.027))
    .add(sin(info.y.mul(0.8)).mul(0.16))
    .add(grain.mul(0.42))
  const fold = exp(along.mul(0.193).pow2().negate()).mul(
    exp(info.y.mul(0.086).pow2().negate()),
  )
  const crease = exp(
    abs(sin(along.mul(1.81).add(sin(along.mul(0.88))))).mul(-3.8),
  ).mul(fold)
  const poresLight = speck.mul(0.21).add(grain.mul(0.105)).add(flesh.mul(0.077))
  const shade = vec3(1)
    .add(poresLight)
    .sub(crease.mul(0.17))
    .sub(vec3(0.015, 0.115, 0.12).mul(fold))
  const eye = normalize(cameraPosition.sub(positionWorld))
  const edge = float(1)
    .sub(limit(dot(eye, normalWorld), 0, 1))
    .pow(3)
  const body = output.rgb.mul(shade).add(vec3(0.052, 0.014, 0.008).mul(edge))
  mat.roughnessNode = float(0.52).sub(nail.mul(0.24)).add(grain.mul(0.12))
  mat.outputNode = vec4(body, output.a)
  const mesh = new T.Mesh(g, mat)
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
function deform(
  mesh: ReturnType<typeof skin>,
  pose: Pose,
  right: boolean,
  o: Playing,
) {
  const { p, n, id, weight } = data()
  const attr = mesh.geometry.getAttribute('position')
  const dst = attr.array
  const transforms = pose.bones.map((b) => b.elements)
  // Keep the mirror on the object for correct face winding and shadow passes.
  const sign = right ? -1 : 1
  const colors = mesh.geometry.getAttribute('color')
  const base = (mesh.userData.base ??= colors.array.slice()) as Float32Array
  const occluders = Object.values(pose.report.fingers).flatMap((f) =>
    [1, 2, 3].map((j) => f[j]),
  )
  mesh.scale.z = sign
  for (let i = 0; i < n; i++) {
    const k = 3 * i,
      x = p[k],
      y = p[k + 1],
      z = p[k + 2]
    let X = 0,
      Y = 0,
      Z = 0,
      sum = 0
    for (let j = i * 4; j < i * 4 + 4; j++) {
      const w = weight[j]
      if (!w) break
      const m = transforms[id[j]]
      X += w * (m[0] * x + m[4] * y + m[8] * z + m[12])
      Y += w * (m[1] * x + m[5] * y + m[9] * z + m[13])
      Z += w * (m[2] * x + m[6] * y + m[10] * z + m[14])
      sum += w
    }
    X /= sum
    Y /= sum
    Z /= sum
    dst[k] = X
    dst[k + 1] = Y
    dst[k + 2] = sign * Z
    const bone = id[4 * i]
    let ao = 1
    if (Y > 0 && Math.abs(X) < 26 && Z >= 0 && Z < 480)
      ao *= 1 - 0.39 * Math.exp(-Y * 0.19)
    if (bone >= 2 || x > -60) {
      const finger = Math.floor((bone - 2) / 3)
      let dist = 600
      for (let q = 0; q < 15; q++) {
        if (finger === ((q / 3) | 0)) continue
        const a = occluders[q],
          dx = X - a[0],
          dy = Y - a[1],
          dz = Z - a[2]
        dist = Math.min(dist, dx * dx + dy * dy + dz * dz)
      }
      ao *= 1 - 0.37 * clamp((420 - dist) / 370) ** 2
    }
    colors.setXYZ(
      i,
      base[k] * (0.18 + 0.82 * ao),
      base[k + 1] * ao,
      base[k + 2] * ao,
    )
  }
  colors.needsUpdate = attr.needsUpdate = true
  mesh.geometry.computeVertexNormals()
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
  return new T.Mesh(
    g,
    new T.MeshPhysicalMaterial({
      color: 0x156957,
      roughness: 0.34,
      clearcoat: 0.54,
    }),
  )
}
export class Hands extends T.Group {
  left = skin()
  right = skin()
  pick = plectrum()
  capo = new T.Mesh(
    new T.CapsuleGeometry(3, 1, 6, 20),
    new T.MeshStandardMaterial({ color: 0x172c2b, metalness: 0.44 }),
  )
  constructor() {
    super()
    this.pick.castShadow = true
    this.add(this.left, this.right, this.pick, this.capo)
  }
  update(o: Playing & { hands?: string }, strings: StringPose[]) {
    const { fret, right, pick, report } = perform(o, strings, o.hands)
    this.left.visible = !!fret
    this.right.visible = !!right
    if (fret) deform(this.left, fret, false, o)
    if (right) deform(this.right, right, true, o)
    this.pick.visible = !!report.plectrum
    if (this.pick.visible) {
      this.pick.position.copy(pick.point)
      this.pick.quaternion.copy(
        rotation(o.rig?.plectrum?.rotation ?? [4, -18, 9 * pick.travel]),
      )
    }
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
    for (const m of [this.left, this.right, this.capo, this.pick]) {
      m.geometry.dispose()
      m.material.bumpMap?.dispose()
      m.material.dispose()
    }
  }
}
