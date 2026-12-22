import * as T from 'three/webgpu'
import {
  digits,
  smooth,
  stringsAt,
  type Playing,
  type StringPose,
  type Digit,
} from '../performance.ts'
import { V, type Vec } from './math.ts'

export type Grip = {
  point: Vec
  bar: number
  span: number
  amount: number
  pressure: number
}
export function grips(o: Playing, strings: StringPose[]) {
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
export function prepared(o: Playing, strings: StringPose[]) {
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
