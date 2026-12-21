import { attackDistance, padLoad, attackFactor, type Contact } from './touch.ts'
import type { Point, Spec } from './music.ts'
import type { Finger } from './program.ts'
export const digits = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
export type Digit = (typeof digits)[number]
export type DigitPose = {
  target?: Point
  offset?: Point
  /** Preferred joint-to-tip direction for a free stroke, in guitar axes. */
  approach?: Point
  curl?: Point
  spread?: number
  twist?: number
  lift?: number
  pressure?: number
  joints?: [Point, Point, Point, Point]
}
export type HandPose = {
  origin?: Point
  offset?: Point
  rotation?: Point
  wrist?: Point
  arm?: Point
  fingers?: Partial<Record<Digit, DigitPose>>
}
export type BodyControls = {
  /** Midpoint between the shoulders in local millimetres. */
  origin?: Point
  visible?: boolean
  /** Amount of shoulder motion coupled to the hands. Defaults to zero. */
  follow?: number
  /** Fraction of gravity balanced by muscle support, from 0 to 1. */
  support?: number
  /** Arm mass as a scale of the reference limb, from 0.5 to 2. */
  mass?: number
  shoulderWidth?: number
  upperArm?: number
  forearm?: number
}
export type RigControls = {
  body?: BodyControls
  brace?: boolean
  fret?: HandPose
  pick?: HandPose
  skin?: string
  opacity?: number
  plectrum?: {
    target?: Point
    offset?: Point
    rotation?: Point
    depth?: number
    distance?: number
    travel?: number
    player?: Digit | 'pick'
    /** Flatpick posture, 0 for tucked and 1 for extended free fingers. */
    openness?: number
    /** Maintain a held pick across a passage, including solo finger attacks. */
    hybrid?: boolean
  }
}
export type StringSettings = {
  compliance?: number
  damping?: number
  dispersion?: number
  polarization?: number
  direction?: -1 | 1
  amplitude?: number
}
export type Physics = {
  /** Gravity relative to Earth, and the arm's inertial response (0–2). */
  gravity?: number
  inertia?: number
  /** Accelerate downstrokes and brake upstrokes. 0 preserves exact spacing. */
  sweep?: number
  /** Wet fraction of the short string reflection and body resonance. */
  resonance?: number
  strings?: Record<number, StringSettings>
  timeScale?: number
  gain?: number
}
export type Stroke = {
  string: number
  age: number
  release?: ReturnType<typeof import('./touch.ts').fingerRelease>
  /** Time from the first string and total duration of one strum, in milliseconds. */
  sweep?: { offset: number; duration: number; count: number }
  type?: string
  velocity?: number
  direction?: 'up' | 'down'
  player?: Digit | 'pick'
  hybrid?: boolean
  speed?: number
  cycles?: number
  /** Same-digit continuation, measured at authoring time, independent of playback rate. */
  following?: { gap: number; string: number; pinch: boolean; brush: boolean }
  ended?: boolean
  hold?: { fret: number; finger: Finger }
}
export type Motion = { s: number; fret: number; bend: number; hz?: number }
export type Playing = {
  spec: Spec
  motions?: Motion[]
  fingers?: Record<number, Finger>
  strokes?: Stroke[]
  /** Silent planting of the fingers. Never excites a wire or schedules audio. */
  damping?: Stroke[]
  capo?: number
  rig?: RigControls
  physics?: Physics
  tuning?: number[]
  transition?: {
    motions: Motion[]
    fingers: Record<number, Finger>
    amount: number
    previous: boolean
    duration?: number
  }
}
type Rule = [number, number] | { [key: string]: Rule } | string
const point = 'point',
  digit = {
    target: point,
    offset: point,
    approach: point,
    curl: point,
    spread: [-360, 360],
    twist: [-360, 360],
    lift: [-50, 200],
    pressure: [0, 1],
    joints: 'joints',
  } satisfies Rule
const hand = {
  origin: point,
  offset: point,
  rotation: point,
  arm: point,
  wrist: point,
  fingers: Object.fromEntries(digits.map((k) => [k, digit])),
}
const settings = {
  compliance: [0.00005, 0.01],
  damping: [0, 100],
  dispersion: [0, 0.02],
  polarization: [-1, 1],
  direction: 'side',
  amplitude: [0, 5],
} satisfies Rule
const schema = {
  rig: {
    body: {
      origin: point,
      visible: 'boolean',
      follow: [0, 1],
      support: [0, 1],
      mass: [0.5, 2],
      shoulderWidth: [230, 620],
      upperArm: [175, 445],
      forearm: [160, 385],
    },
    brace: 'boolean',
    fret: hand,
    pick: hand,
    skin: 'color',
    opacity: [0, 1],
    plectrum: {
      target: point,
      offset: point,
      rotation: point,
      depth: [0, 6],
      distance: [10, 250],
      travel: [0, 35],
      openness: [0, 1],
      player: 'player',
      hybrid: 'boolean',
    },
  },
  physics: {
    gravity: [0, 2],
    inertia: [0, 2],
    sweep: [0, 1],
    resonance: [0, 1],
    timeScale: [0.0001, 4],
    gain: [0, 10],
    strings: Object.fromEntries([1, 2, 3, 4, 5, 6].map((s) => [s, settings])),
  },
} satisfies Rule
export const isPlayer = (p: unknown) =>
  p === 'pick' || digits.some((d) => d === p)
export function validateControl(key: 'physics' | 'rig', value: unknown) {
  function walk(v: unknown, r: Rule, k: string): void {
    if (typeof r === 'string') {
      if (r === 'boolean' && typeof v === 'boolean') return
      if (r === 'color' && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))
        return
      if (r === 'player' && isPlayer(v)) return
      if (r === 'side' && (v === -1 || v === 1)) return
      if (
        r === 'point' &&
        Array.isArray(v) &&
        v.length === 3 &&
        Array.from(v).every((x) => Number.isFinite(x) && Math.abs(x) <= 5000)
      )
        return
      if (r === 'joints' && Array.isArray(v) && v.length === 4) {
        for (const p of v) walk(p, point, k)
        return
      }
    } else if (Array.isArray(r)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= r[0] && v <= r[1])
        return
    } else if (
      v &&
      typeof v === 'object' &&
      Object.getPrototypeOf(v) === Object.prototype
    ) {
      for (const [name, x] of Object.entries(v)) {
        if (!Object.hasOwn(r, name))
          throw RangeError('Invalid ' + k + '.' + name)
        walk(x, r[name], k + '.' + name)
      }
      return
    }
    throw RangeError('Invalid ' + k)
  }
  walk(value, schema[key], key)
}
// Only interpolate channels explicitly defined at both ends. Omitted controls return to IK.
export function tweenControl<T>(a: T, b: T, t: number): T {
  if (a === b || b === undefined) return a
  if (typeof a === 'number' && typeof b === 'number')
    return (a + (b - a) * t) as T
  if (Array.isArray(a) && Array.isArray(b))
    return a.map((x, i) => tweenControl(x, b[i], t)) as T
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out = { ...a }
    for (const k in out)
      if (k !== 'direction') out[k] = tweenControl(a[k], b[k], t)
    return out
  }
  return a
}
export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export function mix(a: Point, b: Point, t: number): Point {
  return a.map((x, i) => x + (b[i] - x) * t) as Point
}
export const smooth = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
export function crown(spec: Spec, s: number, f: number) {
  return mix(
    spec.frames[s + ':' + Math.floor(f)].contact,
    spec.frames[s + ':' + Math.ceil(f)].contact,
    f % 1,
  )
}
// Invert f/f0 = sqrt(T/T0) * L0/L. Effective compliance is T0/(EA),
// including the extra string outside the two modeled spans.
export function offsetForBend(
  spec: Spec,
  s: number,
  f: number,
  bend: number,
  physics?: Physics,
  capo = 0,
) {
  if (!bend || !f) return 0
  const cfg = physics?.strings?.[s]
  const z = crown(spec, s, f)[2],
    path = spec.paths[6 - s]
  const a = Math.max(1, z - crown(spec, s, capo)[2]),
    b = path.saddle[2] - z
  const e =
    cfg?.compliance ??
    (spec.id === 'electric'
      ? [0.00185, 0.0033, 0.004, 0.0048, 0.0061, 0.0074, 0.0084]
      : [0.00185, 0.003, 0.0037, 0.0046, 0.0055, 0.0065, 0.0078])[s]
  const ratio = 2 ** (bend / 6)
  let low = 0,
    high = 48
  for (let i = 0; i < 22; i++) {
    const x = (low + high) / 2,
      span = Math.hypot(b, x),
      dt = (Math.hypot(a, x) + span - a - b) / ((a + b) * e)
    if ((1 + dt) * b * b > ratio * span * span) high = x
    else low = x
  }
  return ((cfg?.direction ?? (s >= 4 ? 1 : -1)) * (low + high)) / 2
}
export type StringPose = {
  string: number
  fret: number
  hz: number
  offset: number
  pressure: number
  contact: Contact
  /** Tissue indentation in millimetres. */
  compression: number
  finger?: Digit
  nut: Point
  pad: Point
  wire: Point
  saddle: Point
  pick: Point
  /** Equilibrium crossing under the blade before transverse displacement. */
  pickRest: Point
  pickRatio: number
  radius: number
  points: Point[]
}
export type HandReport = {
  shoulder: Point
  elbow: Point
  reachError: number
  /** Approximate static shoulder support torque in N·m. */
  supportTorque: number
  origin: Point
  wrist: Point
  arm: Point
  fingers: Record<Digit, [Point, Point, Point, Point]>
}
export type PerformanceFrame = {
  strings: StringPose[]
  fret?: HandReport
  pick?: HandReport
  blade?: { normal: Point; tipDirection: Point; grip: Point }
  plectrum?: Point
}
// Score time zero is breakaway. A free stroke plants the pad first,
// then deflects the string. A brush passes each wire more quickly.
export function loadTime(st: Stroke) {
  if (!st.player || st.player === 'pick') return 4.5
  if (st.type !== 'pluck' || st.hybrid) return 18
  return { thumb: 40, index: 28, middle: 31, ring: 34, pinky: 36 }[st.player]
}
function plucked(
  st: Stroke | undefined,
  hz: number,
  r: number,
  settings: StringSettings,
  physics?: Physics,
  depth?: number,
) {
  const time = (st?.age ?? 0) / 1000,
    side = st?.direction === 'up' ? -1 : 1
  if (st?.type === 'hammer' || st?.type === 'pull')
    r = st.type === 'hammer' ? 0.045 : 0.115
  const amp =
    (st?.release?.transfer ?? 1) *
    (st?.type === 'hammer' ? 0.52 : st?.type === 'pull' ? -0.74 : 1) *
    (st?.velocity ?? 0.85) *
    attackFactor(st?.player, st?.direction, st?.speed, depth) *
    (physics?.gain ?? 1) *
    (settings.amplitude ??
      (st?.type === 'pluck' && st.player === 'thumb' ? 2.15 : 1.24)) *
    side
  const attack = st && !st.ended && time >= 0
  const pitch = physics?.timeScale ?? 1
  const modes: number[] = []
  if (attack && amp) {
    const cycles = (st.cycles ?? time * hz) * pitch
    const d = settings.damping ?? 2.6
    const B = settings.dispersion ?? 0.000075
    let initial = 0
    for (let n = 1; n <= 18; n++) {
      const weight =
        (2 * amp * Math.sin(n * Math.PI * r)) /
        ((n * Math.PI) ** 2 * r * (1 - r))
      initial += weight * Math.sin(n * Math.PI * r)
      const m = n * Math.PI
      modes.push(
        weight *
          Math.cos(2 * m * cycles * Math.sqrt((1 + B * n * n) / (1 + B))) *
          Math.exp(-time * d * (1 + 0.021 * n * n)),
      )
    }
    // A finite set of modes rounds off the corner of the loaded string.
    // Preserve displacement at breakaway, including near the bridge.
    if (st.type !== 'hammer' && st.type !== 'pull' && initial)
      for (let j = 0; j < modes.length; j++) modes[j] *= amp / initial
  }
  return (q: number) => {
    if (q <= 0 || q >= 1) return 0
    if (time < 0 && st && st.type !== 'hammer' && st.type !== 'pull')
      return (
        amp *
        smooth(1 + time / (loadTime(st) / 1000)) *
        Math.min(q / r, (1 - q) / (1 - r))
      )
    let v = 0
    for (let i = 0; i < modes.length; i++)
      v += modes[i] * Math.sin((i + 1) * Math.PI * q)
    return v
  }
}
// Equilibrium-to-release displacement. Keep this value independent of
// the current frame, including when the string is already ringing.
export function releaseOffset(
  st: Stroke,
  row: StringPose,
  physics?: Physics,
  depth?: number,
  preparing = false,
) {
  const r = row.pickRatio
  return plucked(
    {
      ...st,
      age: 0,
      ended: false,
      cycles: 0,
      // An airborne change must not redirect the blade toward a muted
      // stroke. Only a deliberate touch is an intended damped attack.
      velocity:
        st.type === 'dead' || (!preparing && row.contact === 'touch')
          ? (st.velocity ?? 0.85) * 0.24
          : st.velocity,
    },
    row.hz,
    r,
    physics?.strings?.[st.string] ?? {},
    physics,
    depth,
  )(r)
}
export function stringsAt(o: Playing, saddles?: Point[]): StringPose[] {
  const { spec, physics, rig } = o
  // The score retains the authored pitch until the beat. Mechanically the
  // old string unloads first and the destination takes pressure before it.
  if (o.transition) {
    const { amount: u, motions, fingers } = o.transition
    const current = stringsAt({ ...o, transition: undefined }, saddles)
    const target = stringsAt(
      { ...o, transition: undefined, motions, fingers },
      saddles,
    )
    const free = stringsAt(
      { ...o, transition: undefined, motions: [], fingers: {} },
      saddles,
    )
    return current.map((a, i) => {
      const b = target[i]
      if (a.fret === b.fret && a.finger === b.finger) {
        if (a.pad[2] === b.pad[2]) return a
        return {
          ...a,
          pad: mix(a.pad, b.pad, u),
          points: a.points.map((p, j) => mix(p, b.points[j], u)),
        }
      }
      const row = u < 0.5 ? a : b
      const force = smooth((Math.abs(u - 0.5) - 0.36) / 0.14)
      if (force >= 1) return row
      const rest = free[i]
      // Preserve the current tessellation when the pad unloads.
      const released = (p: Point) =>
        mix(rest.nut, rest.saddle, p[2] / rest.saddle[2])
      const relax = (p: Point) => mix(released(p), p, force)
      return {
        ...row,
        pressure: row.pressure * force,
        compression: row.compression * force,
        contact: !row.finger
          ? 'free'
          : !force
            ? 'hover'
            : row.pressure * force < 0.72
              ? 'touch'
              : row.contact,
        pickRest: mix(rest.pickRest, row.pickRest, force),
        pad: relax(row.pad),
        wire: relax(row.wire),
        points: row.points.map(relax),
      }
    })
  }
  const fingerOrder = [
    ...new Set(
      (o.motions ?? []).map((m) => m.fret).filter((f) => f > (o.capo ?? 0)),
    ),
  ].sort((a, b) => a - b)
  // Repeated fret numbers alone never establish a barre. Allocate free
  // digits from bass to treble, keeping the lower-numbered frets first.
  const assignment = new Map<number, number>()
  const used = new Set(Object.values(o.fingers ?? {}))
  for (const fret of fingerOrder) {
    for (const m of [...(o.motions ?? [])].sort((a, b) => b.s - a.s)) {
      if (m.fret !== fret || o.fingers?.[m.s]) continue
      const available = ([1, 2, 3, 4] as const).find((d) => !used.has(d))
      if (available) {
        assignment.set(m.s, available)
        used.add(available)
      }
    }
  }
  const rows = spec.paths.map((path, i) => {
    const s = path.string,
      m = o.motions?.find((m) => m.s === s)
    const f = m?.fret || o.capo || 0,
      wire = crown(spec, s, f)
    const offset = offsetForBend(spec, s, f, m?.bend ?? 0, physics, o.capo)
    const finger = o.fingers?.[s]
    const digit =
      f > (o.capo ?? 0)
        ? digits[
            finger === 'T'
              ? 0
              : (finger ??
                assignment.get(s) ??
                Math.max(1, Math.min(4, fingerOrder.indexOf(f) + 1)))
          ]
        : undefined
    const { pressure, contact, compression } = padLoad(digit, rig)
    const hz =
      contact === 'hover'
        ? 440 * 2 ** (((o.tuning ?? spec.tuning)[i] + (o.capo ?? 0) - 69) / 12)
        : (m?.hz ??
          440 *
            2 **
              (((o.tuning ?? spec.tuning)[i] + f + (m?.bend ?? 0) - 69) / 12))
    const saddle = saddles?.[i] ?? path.saddle
    return {
      string: s,
      fret: f,
      offset,
      pressure,
      contact,
      compression,
      finger: digit,
      hz,
      nut: path.nut,
      wire,
      saddle,
      radius: path.radius,
    }
  })
  return rows.map((a) => {
    const { string: s, nut, wire, saddle, fret: f, pressure, hz } = a
    const cfg = physics?.strings?.[s] ?? {}
    const hits =
      o.strokes?.filter(
        (x) => x.string === s && !x.ended && x.release?.energy !== 0,
      ) ?? []
    const active = hits.find((h) => h.age >= 0),
      next = hits.find((h) => h.age < 0 && h.age >= -loadTime(h))
    const harmonic = active?.type === 'harmonic'
    const start =
      harmonic || a.contact === 'hover' ? crown(spec, s, o.capo ?? 0) : wire
    const before = f ? crown(spec, s, Math.max(0, f - 1)) : nut
    const unpressed = mix(nut, saddle, wire[2] / saddle[2])
    if (f && pressure < 1)
      before[1] =
        mix(nut, saddle, before[2] / saddle[2])[1] * (1 - pressure) +
        before[1] * pressure
    wire[0] += a.offset * pressure
    if (f)
      wire[1] = harmonic
        ? unpressed[1]
        : unpressed[1] + (wire[1] - unpressed[1]) * pressure
    // Adjacent strings can be closer than a fingertip. Fan out fingers
    // sharing a fret, keeping an explicit single-finger barre straight.
    const pair = rows.some(
      (r) =>
        r.fret === f &&
        r.finger === 'ring' &&
        rows.some(
          (p) =>
            p.fret === f &&
            p.finger === 'pinky' &&
            Math.abs(p.string - r.string) === 1,
        ),
    )
    const space = wire[2] - before[2]
    const tucked =
      pair && a.finger && rows.filter((r) => r.finger === a.finger).length === 1
    // When several fingers share a fret the index needs the nut-side
    // lane. Giving it the bridge-side lane crosses the middle finger.
    // Preserve a common contact line for any multi-string barre.
    const sharedIndex =
      rows.some((r) => r.fret === f && r.finger === 'index') &&
      rows.some((r) => r.fret === f && r.finger === 'middle') &&
      rows.filter((r) => r.finger === 'index').length === 1
    // Give two or three fingertips on a shared fret separate contact
    // positions. Keep the middle close to the wire above a short barre.
    const cluster =
      sharedIndex &&
      !pair &&
      rows.some((r) => r.fret === f && r.finger === 'ring')
    const aboveBarre =
      a.finger === 'middle' &&
      f > 1 &&
      [1, 2].every((string) =>
        rows.some(
          (r) =>
            r.string === string && r.fret === f - 1 && r.finger === 'index',
        ),
      ) &&
      rows.filter((r) => r.finger === 'index').length === 2
    let setback = Math.min(
      a.finger === 'middle' ? (aboveBarre ? 8 : 18) : 5,
      space * 0.6,
    )
    if (sharedIndex && a.finger === 'index')
      setback = Math.min(pair ? 22 : 26.7, space * 0.835)
    else if (sharedIndex && a.finger === 'middle')
      setback = Math.min(pair ? 17 : cluster ? 14 : 11, space * 0.59)
    else if (cluster && a.finger === 'ring') setback = Math.min(3, space * 0.15)
    else if (tucked && a.finger === 'ring')
      setback = sharedIndex
        ? Math.min(10, space * 0.32)
        : Math.min(13.5, space * 0.49)
    else if (tucked && a.finger === 'middle')
      setback = Math.min(23, space * 0.8)
    else if (tucked && a.finger === 'pinky') setback = Math.min(4, space * 0.2)
    const pad: Point =
      f && !harmonic
        ? [wire[0], wire[1] - 0.44 * pressure, wire[2] - setback]
        : [...wire]
    const hit = next ?? active
    const ratio = clamp(
      1 -
        attackDistance(
          spec.id,
          hit?.player ?? rig?.plectrum?.player,
          rig?.plectrum?.distance,
          rig?.plectrum?.hybrid ?? hit?.hybrid,
        ) /
          (saddle[2] - start[2]),
    )
    const pickRatio = Math.max(0.04, Math.min(0.96, ratio))
    const damp = hit?.type === 'dead' || (!harmonic && a.contact === 'touch')
    const wave = plucked(
      hit && damp ? { ...hit, velocity: (hit.velocity ?? 0.85) * 0.24 } : hit,
      hz,
      harmonic ? Math.max(0.04, (pickRatio * 2) % 1) : pickRatio,
      damp ? { ...cfg, damping: Math.max(38, cfg.damping ?? 0) } : cfg,
      physics,
      rig?.plectrum?.depth,
    )

    // The arriving finger progressively arrests the previous vibration.
    // Keep the old pluck location for its modes until the pad takes the load.
    const prior =
      next && active && !damp && active.type !== 'harmonic' && !harmonic
        ? plucked(
            active,
            hz,
            Math.max(
              0.04,
              Math.min(
                0.96,
                1 -
                  attackDistance(
                    spec.id,
                    active.player ?? rig?.plectrum?.player,
                    rig?.plectrum?.distance,
                    active.hybrid,
                  ) /
                    (saddle[2] - start[2]),
              ),
            ),
            cfg,
            physics,
            rig?.plectrum?.depth,
          )
        : undefined
    const free =
      prior && next ? 1 - smooth((1 + next.age / loadTime(next)) / 0.55) : 0
    const pushes: { z: number; delta: number }[] = []
    for (const other of rows) {
      if (!other.offset || s === other.string) continue
      const z = other.wire[2],
        x = crown(spec, s, other.fret)[0],
        gap = crown(spec, other.string, other.fret)[0] - x
      const dir = Math.sign(other.offset)
      if (dir * gap >= 0) continue
      const delta = Math.max(0, (gap + other.offset) * dir + 1.45) * dir
      if (delta) pushes.push({ z, delta })
    }
    function at(t: number) {
      const p = mix(start, saddle, t)
      const v =
        (harmonic && t < 0.5 ? -1 : 1) * wave(harmonic ? (t * 2) % 1 : t)
      const displacement = v + (free && prior ? free * prior(t) : 0)
      p[0] += displacement
      p[1] -= (cfg.polarization ?? 0.23) * displacement
      return p
    }
    const points: Point[] = []
    const joint =
      start === wire && f
        ? Math.max(3, Math.round((80 * wire[2]) / saddle[2]))
        : 0
    for (let j = 0; j <= 80; j++) {
      const t = (j - joint) / (80 - joint)
      let p: Point
      if (j === 0) p = [...nut]
      else if (j === 80) p = [...saddle]
      else if (j === joint - 1) p = [...pad]
      else if (j === joint - 2 && joint > 2) {
        p = [...before]
        p[0] += a.offset * (before[2] / pad[2])
        if (before[2] === 0) p = mix(nut, pad, (joint - 2) / (joint - 1))
      } else if (j < joint - 2) {
        p =
          before[2] === 0
            ? mix(nut, pad, j / (joint - 1))
            : mix(nut, before, j / (joint - 2))
        if (before[2] !== 0) p[0] += a.offset * (p[2] / pad[2])
      } else p = at(t)
      for (const push of pushes)
        p[0] +=
          push.delta *
          clamp(
            Math.min(p[2] / push.z, (saddle[2] - p[2]) / (saddle[2] - push.z)),
          )
      points.push(p)
    }
    return {
      ...a,
      contact: harmonic ? ('harmonic' as const) : a.contact,
      points,
      pad,
      pick: at(pickRatio),
      pickRest: mix(start, saddle, pickRatio),
      pickRatio,
      hz,
    }
  })
}
