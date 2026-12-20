import type { Point, Spec } from './music.ts'
import type { Finger } from './program.ts'
export const digits = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
export type Digit = (typeof digits)[number]
export type DigitPose = {
  target?: Point
  offset?: Point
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
export type RigControls = {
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
  strings?: Record<number, StringSettings>
  timeScale?: number
  gain?: number
}
export type Stroke = {
  string: number
  age: number
  type?: string
  velocity?: number
  direction?: 'up' | 'down'
  player?: Digit | 'pick'
  cycles?: number
  ended?: boolean
  hold?: { fret: number; finger: Finger }
}
export type Motion = { s: number; fret: number; bend: number; hz?: number }
export type Playing = {
  spec: Spec
  motions?: Motion[]
  fingers?: Record<number, Finger>
  strokes?: Stroke[]
  capo?: number
  rig?: RigControls
  physics?: Physics
  tuning?: number[]
  transition?: {
    motions: Motion[]
    fingers: Record<number, Finger>
    amount: number
    previous: boolean
  }
}
type Rule = [number, number] | { [key: string]: Rule } | string
const point = 'point',
  digit = {
    target: point,
    offset: point,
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
      player: 'player',
    },
  },
  physics: {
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
  finger?: Digit
  nut: Point
  pad: Point
  wire: Point
  saddle: Point
  pick: Point
  pickRatio: number
  radius: number
  points: Point[]
}
export type HandReport = {
  origin: Point
  wrist: Point
  arm: Point
  fingers: Record<Digit, [Point, Point, Point, Point]>
}
export type PerformanceFrame = {
  strings: StringPose[]
  fret?: HandReport
  pick?: HandReport
  plectrum?: Point
}
function plucked(
  st: Stroke | undefined,
  hz: number,
  r: number,
  settings: StringSettings,
  physics?: Physics,
) {
  const time = (st?.age ?? 0) / 1000,
    side = st?.direction === 'up' ? -1 : 1
  if (st?.type === 'hammer' || st?.type === 'pull')
    r = st.type === 'hammer' ? 0.045 : 0.115
  const amp =
    (st?.type === 'hammer' ? 0.52 : st?.type === 'pull' ? -0.74 : 1) *
    (st?.velocity ?? 0.85) *
    (physics?.gain ?? 1) *
    (settings.amplitude ?? 1.24) *
    side
  const attack = st && !st.ended && time >= 0
  const pitch = physics?.timeScale ?? 1
  const modes: number[] = []
  if (attack && amp) {
    const cycles = (st.cycles ?? time * hz) * pitch
    const d = settings.damping ?? 2.6
    const B = settings.dispersion ?? 0.000075
    for (let n = 1; n <= 18; n++) {
      const m = n * Math.PI
      modes.push(
        ((2 * amp * Math.sin(m * r)) / (m * m * r * (1 - r))) *
          Math.cos(2 * m * cycles * Math.sqrt((1 + B * n * n) / (1 + B))) *
          Math.exp(-time * d * (1 + 0.021 * n * n)),
      )
    }
  }
  return (q: number) => {
    if (q <= 0 || q >= 1) return 0
    if (time < 0 && st && st.type !== 'hammer' && st.type !== 'pull')
      return amp * smooth(1 + time / 0.018) * Math.min(q / r, (1 - q) / (1 - r))
    let v = 0
    for (let i = 0; i < modes.length; i++)
      v += modes[i] * Math.sin((i + 1) * Math.PI * q)
    return v
  }
}
export function stringsAt(o: Playing, saddles?: Point[]): StringPose[] {
  const { spec, physics, rig } = o
  const fingerOrder = [
    ...new Set(
      (o.motions ?? []).map((m) => m.fret).filter((f) => f > (o.capo ?? 0)),
    ),
  ].sort((a, b) => a - b)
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
              : (finger ?? Math.max(1, Math.min(4, fingerOrder.indexOf(f) + 1)))
          ]
        : undefined
    const fingerPose = digit && rig?.fret?.fingers?.[digit]
    const pressure = clamp(
      (fingerPose?.pressure ?? 1) - Math.max(0, fingerPose?.lift ?? 0) / 2,
    )
    const hz =
      m?.hz ??
      440 * 2 ** (((o.tuning ?? spec.tuning)[i] + f + (m?.bend ?? 0) - 69) / 12)
    const saddle = saddles?.[i] ?? path.saddle
    return {
      string: s,
      fret: f,
      offset,
      pressure,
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
    const hits = o.strokes?.filter((x) => x.string === s && !x.ended) ?? []
    const active = hits.find((h) => h.age >= 0),
      next = hits.find((h) => h.age < 0 && h.age >= -18)
    const harmonic = active?.type === 'harmonic'
    const start = harmonic ? crown(spec, s, o.capo ?? 0) : wire
    const before = f ? crown(spec, s, Math.max(0, f - 1)) : nut
    const unpressed = mix(nut, saddle, wire[2] / saddle[2])
    if (f && pressure < 1)
      before[1] =
        mix(nut, saddle, before[2] / saddle[2])[1] * (1 - pressure) +
        before[1] * pressure
    wire[0] += a.offset
    if (f)
      wire[1] = harmonic
        ? unpressed[1]
        : unpressed[1] + (wire[1] - unpressed[1]) * pressure
    const pad: Point =
      f && !harmonic
        ? [
            wire[0],
            wire[1] - 0.44 * pressure,
            wire[2] - Math.min(5, (wire[2] - before[2]) * 0.35),
          ]
        : [...wire]
    const ratio = clamp(
      1 -
        (rig?.plectrum?.distance ?? (spec.id === 'electric' ? 89 : 133)) /
          (saddle[2] - start[2]),
    )
    const pickRatio = Math.max(0.04, Math.min(0.96, ratio))
    const wave = plucked(
      next ?? active,
      hz,
      harmonic ? Math.max(0.04, (pickRatio * 2) % 1) : pickRatio,
      cfg,
      physics,
    )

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
      p[0] += v
      p[1] -= (cfg.polarization ?? 0.23) * v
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
    return { ...a, points, pad, pick: at(pickRatio), pickRatio, hz }
  })
}
