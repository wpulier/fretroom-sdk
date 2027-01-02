import {
  palmDistance,
  palmDecay,
  attackDistance,
  padLoad,
  attackFactor,
  type Contact,
} from './touch.ts'
import type { Kind, Point, Spec } from './music.ts'
import type { Finger } from './program.ts'
export const digits = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
// Where the free fingers of a hybrid grip are seen to pluck, in millimetres past
// the pick. The second number is for one that lands together with its neighbour,
// a fingertip apart. The sound keeps its own distance.
const besidePick = { middle: [-11, -11], ring: [-4, -24], pinky: [-28, -37] }
// The tips of a bare hand stand closer to one line across the strings than the
// places the sound gives them, with the thumb ahead of the index. This is how far each
// is moved for it, in millimetres toward the neck.
const inLine = { thumb: -1.7, index: -3.2, middle: 0.4, ring: -3.3, pinky: 2.5 }
// The lowest string runs closest past the root of the thumb. A thumb that swings out
// to it without folding meets it this much nearer to the neck, in millimetres.
const outer = 6.5
// How far from the saddle a digit meets a string. Without the string, the place is
// on one line across all of them, as for a brush.
export function pluckPlace(
  kind: Kind,
  player: Digit | 'pick' | undefined,
  center: number | undefined,
  hybrid: boolean | undefined,
  crowded = false,
  string?: number,
) {
  const lane = hybrid && besidePick[player as 'ring']
  return lane
    ? Math.max(8, attackDistance(kind, 'pick', center) + lane[+crowded])
    : Math.max(
        8,
        attackDistance(kind, player, center, hybrid) +
          (inLine[player as Digit] ?? 0) +
          (player === 'thumb' && string === 6 ? outer : 0),
      )
}
// A strumming hand swings about the elbow, so it comes nearer to the bridge the further
// down it is, and the pick crosses the strings on a slant. This is how much nearer, so
// many millimetres below the middle of the strum.
export const slant = (below: number) => 65 * Math.tanh(below / 100)
// Where a string of a strum lies in it, in millimetres below its middle.
export const inStrum = ({ sweep, direction }: Stroke) =>
  sweep?.duration
    ? (direction === 'up' ? -1 : 1) *
      (sweep.offset / sweep.duration - 0.5) *
      (sweep.count - 1) *
      10.5
    : 0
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
  sweep?: {
    offset: number
    duration: number
    count: number
    /** String intervals between the outer sounding wires, including gaps. */
    span?: number
  }
  articulation?: 'dead' | 'harmonic'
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
  /** The stroke was rehearsed but did not excite its wire. Unlike ended,
   * this excludes pad pressure even on approach and across loop boundaries. */
  missed?: boolean
  hold?: { fret: number; finger: Finger }
  /** Share of the usual draw, where the next string is drawn toward this one at the
      same time. It never changes the sound. */
  room?: number
  /** Another finger lands on the string beside this one at the same time. */
  crowded?: boolean
}
export type Motion = { s: number; fret: number; bend: number; hz?: number }
export type Playing = {
  spec: Spec
  motions?: Motion[]
  fingers?: Record<number, Finger>
  strokes?: Stroke[]
  /** Silent planting of the fingers. Never excites a wire or schedules audio. */
  damping?: Stroke[]
  /** Additional silent points of contact on the current index barre. */
  barre?: { fret: number; strings: number[] }
  /** How long one picture lasts, in milliseconds of the score. A ringing string
      sweeps through its whole swing in that time. 0 or absent freezes it. */
  shutter?: number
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
  /** The grips the palm is moving between, planned ahead by the score.
      Weights add up to one. Without a plan, the notes decide. */
  palm?: Hold[]
  /** The same grips with the weight they have for the arm, which goes at its own pace.
      Without it the arm keeps step with the hand, and with an empty one the elbow hangs
      where the place of the wrist puts it. */
  arm?: Hold[]
  /** Fingers on their way to a hammer-on or away from a pull-off, and in a line of single
      notes the ones `kept` on their strings after the next note has come. */
  legato?: Helping[]
  /** How far behind the wire a finger stands, in millimetres, by
      'string:fret:finger'. The score keeps it the same for as long as the finger
      keeps its note. Without it, only the present grip decides. */
  places?: Record<string, number>
}
export type Helping = {
  string: number
  fret: number
  finger: Finger
  amount: number
  /** The string the finger rolls away from during a pull-off. */
  roll?: number
  /** Outermost strings of a barre that is narrowing after a hammer. */
  across?: [number, number]
  /** Use the same pad position and pressure curve as the held note. */
  supports?: boolean
  /** Lower speaking fret and milliseconds before and since a pull-off. */
  release?: { fret: number; lead: number; age: number }
  kept?: boolean
}
export type Hold = {
  motions: Motion[]
  fingers: Record<number, Finger>
  /** Strings left to ring open, which the fingers arch over. */
  open?: number[]
  weight: number
  /** 0 with the hand under the neck, 1 with it over the body. */
  over?: number
  /** In a line of single notes, where the hand lies along the neck. */
  along?: number
  /** Notes from before that fingers still hold as this one lands. */
  kept?: Omit<Helping, 'amount'>[]
  /** The grips in the same position, in order, and which of them this one is. */
  among?: Pick<Hold, 'motions' | 'fingers' | 'open' | 'along' | 'kept'>[]
  turn?: number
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
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]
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
type Swing = [from: number, to: number]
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
  /** Where it swings from while a finger still holds it at a higher fret. */
  stop?: Point
  saddle: Point
  pick: Point
  /** Equilibrium crossing under the blade before transverse displacement. */
  pickRest: Point
  /** How much nearer to the bridge than a single note a strum takes it, in millimetres. */
  nearer?: number
  pickRatio: number
  radius: number
  points: Point[]
  /** Sideways travel of every point during one picture, from where it is now. */
  swing?: Swing[]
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
/** Fraction of the draw completed. Age zero is the scheduled breakaway. */
export function drawFraction(st: Stroke) {
  // Preserve the wire solver’s original rounding, including shutter samples.
  return smooth(1 + st.age / 1000 / (loadTime(st) / 1000))
}
// How long before that a pad or a pick is close enough to stop an old swing. A
// pick lies beside the string for a moment before it pushes, and a ringing string
// must not swing through it. A hammered or pulled string rings on until the finger
// on the board gets there.
const settle = (st: Stroke) => {
  if (st.type === 'hammer' || st.type === 'pull') return 0
  return !st.player || st.player === 'pick' ? 20 : 8
}
// How far a drawn string swings to either side once it has calmed down.
const calm = 2.4
// How far a digit or a pick draws a wire before it slips off, in millimetres at
// full strength. In high-speed footage a finger takes it over half the way to the
// next string. A pick is thinner and lets go sooner.
// Two that pull neighbouring strings toward each other share the space between
// them. What is heard comes from the energy of the stroke, not from here.
function draw(st?: Stroke) {
  if (st?.type === 'hammer' || st?.type === 'pull') return 1.6
  if (!st?.player || st.player === 'pick') return calm
  if (st.type !== 'pluck') return 1.6
  if (st.player === 'thumb') return 5.2 * (st.room ?? 1)
  return st.room ? 3 * st.room : 5.5
}
// The same footage keeps the full swing for the two periods that it shows. After
// that the drawn string calms down to leave room for the next finger beside it.
// This is a choice for the picture and not a measurement.
const swung = calm / 5.5
const settling = 0.04
// The 13 exposure samples share these 21 positions. Only the amplitudes
// and phases change with time. Keep the same double precision and order of
// operations as the exact point calculation, including the harmonic node.
const shapeAt = (q: number) =>
  Float64Array.from({ length: 18 }, (_, i) => Math.sin((i + 1) * Math.PI * q))
const exposureShapes = Array.from({ length: 21 }, (_, k) => shapeAt(k / 20))
const harmonicShapes = Array.from({ length: 21 }, (_, k) =>
  shapeAt(((k / 20) * 2) % 1),
)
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
    (settings.amplitude ?? draw(st)) *
    side
  const attack = st && !st.ended && time >= 0
  const far = settings.amplitude === undefined && draw(st) === 5.5
  const swing = far
    ? swung + (1 - swung) * Math.exp(-((Math.max(0, time) / settling) ** 2))
    : 1
  const pitch = physics?.timeScale ?? 1
  const modes: number[] = []
  if (attack && amp) {
    const cycles = (st.cycles ?? time * hz) * pitch
    const d =
      st.type === 'palmMute'
        ? Math.max(settings.damping ?? 0, 1 / palmDecay)
        : (settings.damping ?? 2.6)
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
      for (let j = 0; j < modes.length; j++) modes[j] *= (swing * amp) / initial
  }
  return (q: number, shape?: Float64Array) => {
    if (q <= 0 || q >= 1) return 0
    if (time < 0 && st && st.type !== 'hammer' && st.type !== 'pull')
      return amp * drawFraction(st) * Math.min(q / r, (1 - q) / (1 - r))
    let v = 0
    for (let i = 0; i < modes.length; i++)
      v += modes[i] * (shape ? shape[i] : Math.sin((i + 1) * Math.PI * q))
    return v
  }
}
// Where a single note would take the string. The places of a strum come and go with its
// strokes, so a hand that goes by the strings goes by these.
export const single = ({ pickRest, saddle, nearer }: StringPose) =>
  nearer ? mix(pickRest, saddle, nearer / (pickRest[2] - saddle[2])) : pickRest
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
        (st.articulation ?? st.type) === 'dead' ||
        (!preparing && row.contact === 'touch')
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
// The room a fingertip needs beside the next one.
const tipWidth = 12.5
// A fingertip stands close behind the wire without covering it, as far as the
// fret leaves room.
const behind = (space: number) =>
  Math.min(space * 0.6, 5 + 3.5 * smooth((space - 18) / 13))
/** Where fingers that share a fret stand behind its wire, in millimetres, from
 * their places across the neck. Fingertips are wider than the gap between two
 * strings, so they line up along it: the first finger furthest back, the last one
 * near the wire. They share the way between them, so the first need not go deep
 * into the fret. A hand turned toward the body gains room for fingers that run
 * from the bass to the treble. Where the fret is too short, they all move closer. */
export function standing(across: number[], space: number) {
  const line = across.map(() => 0)
  for (let i = across.length - 2; i >= 0; i--)
    for (let j = i + 1; j < across.length; j++) {
      const apart = tipWidth - 0.35 * Math.max(-9, across[j] - across[i])
      line[i] = Math.max(line[i], line[j] + Math.max(0, apart))
    }
  const deep = space * 0.835
  const front = Math.max(
    Math.min(4.5, space * 0.15),
    behind(space) - line[0] / 2,
  )
  const share = Math.min(1, (deep - front) / (line[0] || 1))
  return line.map((v) => front + share * v)
}
/** A string under one finger that presses it, at rest. */
export const pressedBy = (
  { spec, capo, places }: Playing,
  { string, fret, finger }: Omit<Helping, 'amount'>,
  saddles?: Point[],
) =>
  strung(
    {
      spec,
      capo,
      places,
      motions: [{ s: string, fret, bend: 0 }],
      fingers: { [string]: finger },
    },
    saddles,
    string,
  )[0]
// An explicit picking-hand tap stops the speaking string further up the
// neck. The fretting hand still presses the lower note for the pull-off.
export function tapHold(o: Playing, hit: Stroke, fret: number) {
  if (
    hit.hold &&
    hit.hold.fret > (o.capo ?? 0) &&
    hit.hold.fret < fret &&
    !hit.missed &&
    hit.player &&
    hit.player !== 'pick' &&
    o.rig?.pick?.fingers?.[hit.player]?.target
  )
    return hit.hold
}
const wireIndex = (wire: Point, saddle: Point) =>
  Math.max(3, Math.round((80 * wire[2]) / saddle[2]))
// Keep the lower pad and the crowns on either side in the part of the
// string behind the tap. Leave the speaking length and its samples alone.
function behindTap(held: StringPose, before: Point, end: number) {
  const { points, wire, pad } = held
  const index = wireIndex(wire, held.saddle)
  const adjacent = before[2] === wire[2]
  const stop = adjacent ? end : Math.min(index, end - 1)
  const back = points[index - 2]
  return (j: number): Point => {
    if (j < stop - 1) return mix(held.nut, back, j / (stop - 2))
    if (j === stop - 1) return [...pad]
    if (j === stop) return [...wire]
    return mix(wire, before, (j - stop) / (end - stop))
  }
}
// How high a string is at a place along it. Quick for places in order.
function heights(points: Point[]) {
  let k = 1
  return (z: number) => {
    if (z < points[k - 1][2]) k = 1
    while (k < points.length - 1 && points[k][2] < z) k++
    const [a, b] = [points[k - 1], points[k]]
    return a[1] + ((b[1] - a[1]) * (z - a[2])) / (b[2] - a[2] || 1)
  }
}
export function stringsAt(o: Playing, saddles?: Point[]): StringPose[] {
  if (o.barre) {
    const { fret, strings } = o.barre
    const motions = [...(o.motions ?? [])],
      fingers = { ...o.fingers }
    for (const s of strings)
      if (!motions.some((n) => n.s === s)) {
        motions.push({ s, fret, bend: 0 })
        fingers[s] = 1
      }
    o = { ...o, motions, fingers, barre: undefined }
  }
  const rows = strung(o, saddles)
  const lines = new Map<number, Point[]>()
  // A finger that stays down after the next note has come holds its string down too.
  for (const note of o.legato ?? []) {
    const firm = note.kept ? smooth((note.amount - 0.7) / 0.3) : 0
    if (!firm) continue
    const { points: held, ...under } = pressedBy(o, note, saddles)
    const row = rows[6 - note.string]
    // It holds down the line that the string swings about, and never the swing. A string
    // that a pick lifts must still go with the pick.
    const line =
      lines.get(note.string) ??
      (o.strokes?.some((x) => x.string === note.string)
        ? strung({ ...o, strokes: [] }, saddles, note.string)[0].points
        : row.points)
    const [low, high] = [heights(held), heights(line)]
    const lowered = ([x, y, z]: Point): Point => [
      x,
      y + firm * Math.min(0, low(z) - high(z)),
      z,
    ]
    // The hand that plucks it finds it there too, and it swings from the higher fret.
    const { wire, saddle } = row
    const from = under.wire[2]
    let { stop } = row
    if (from > (stop ?? wire)[2]) {
      const [x] = mix(wire, saddle, (from - wire[2]) / (saddle[2] - wire[2]))
      stop = [x, high(from), from]
    }
    rows[6 - note.string] = {
      ...row,
      points: row.points.map(lowered),
      pick: lowered(row.pick),
      pickRest: lowered(row.pickRest),
      ...(stop && { stop: lowered(stop) }),
    }
    lines.set(note.string, line.map(lowered))
    // The change to the next note must not lift the finger that still holds this one.
    if (row.finger === under.finger && row.fret === under.fret)
      Object.assign(rows[6 - note.string], {
        pressure: row.pressure + (under.pressure - row.pressure) * firm,
        compression:
          row.compression + (under.compression - row.compression) * firm,
        contact: firm < 0.5 ? row.contact : under.contact,
        pad: mix(row.pad, under.pad, firm),
        wire: mix(row.wire, under.wire, firm),
      })
  }
  return rows
}
// All strings, or `only` one of them.
function strung(o: Playing, saddles?: Point[], only?: number): StringPose[] {
  const { spec, physics, rig } = o
  // The score retains the authored pitch until the beat. Mechanically the
  // old string unloads first and the destination takes pressure before it.
  if (o.transition) {
    const { amount: u, motions, fingers } = o.transition
    const current = strung({ ...o, transition: undefined }, saddles, only)
    const target = strung(
      { ...o, transition: undefined, motions, fingers },
      saddles,
      only,
    )
    const free = strung(
      { ...o, transition: undefined, motions: [], fingers: {} },
      saddles,
      only,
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
  const lanes = (fret: number, space: number) => {
    const held = (['index', 'middle', 'ring', 'pinky'] as const).flatMap(
      (finger) => {
        const on = rows.filter((r) => r.fret === fret && r.finger === finger)
        // A finger lying over several strings has its tip on the lowest one.
        return on.length
          ? [{ finger, x: Math.min(...on.map((r) => r.wire[0])) }]
          : []
      },
    )
    const at = standing(
      held.map((h) => h.x),
      space,
    )
    return Object.fromEntries(held.map((h, i) => [h.finger, at[i]]))
  }
  const wanted = only ? rows.filter((r) => r.string === only) : rows
  return wanted.map((a) => {
    const { string: s, nut, wire, saddle, fret: f, pressure, hz } = a
    const cfg = physics?.strings?.[s] ?? {}
    const hits =
      o.strokes?.filter(
        (x) => x.string === s && !x.ended && x.release?.energy !== 0,
      ) ?? []
    const active = hits.find((h) => h.age >= 0),
      next = hits.find((h) => h.age < 0 && h.age >= -loadTime(h) - settle(h))
    const harmonic = (active?.articulation ?? active?.type) === 'harmonic'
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
    const space = wire[2] - before[2]
    const setback =
      o.places?.[`${s}:${f}:${o.fingers?.[s]}`] ??
      (a.finger && lanes(f, space)[a.finger]) ??
      behind(space)
    const pad: Point =
      f && !harmonic
        ? [wire[0], wire[1] - 0.44 * pressure, wire[2] - setback]
        : [...wire]
    // Unload the pressed string toward the line it will ring on.
    const pull = o.legato?.find(
      (h) => h.release && h.release.age < 0 && h.string === s && h.fret === f,
    )?.release
    if (pull && !a.offset && a.contact === 'pressed') {
      const from = crown(spec, s, pull.fret)
      const rise = smooth(1 + pull.age / pull.lead)
      for (const p of [pad, wire]) {
        const to = mix(from, saddle, (p[2] - from[2]) / (saddle[2] - from[2]))
        p[1] += (to[1] - p[1]) * rise
      }
      a.pressure *= 1 - rise
      a.compression *= 1 - rise
      if (a.pressure < 0.72) a.contact = 'touch'
    }
    const hit = next ?? active
    // The pick meets the strings of a strum nearer to the bridge the further down.
    const nearer = (st?: Stroke) =>
      st && (st.player ?? rig?.plectrum?.player ?? 'pick') === 'pick'
        ? slant(inStrum(st))
        : 0
    const place = (st?: Stroke, hybrid = st?.hybrid) =>
      Math.max(
        0.04,
        Math.min(
          0.96,
          1 -
            (pluckPlace(
              spec.id,
              st?.player ?? rig?.plectrum?.player,
              rig?.plectrum?.distance ??
                (st?.type === 'palmMute' ? palmDistance(spec.id) : undefined),
              hybrid,
              st?.crowded,
              st?.type === 'strum' ? undefined : s,
            ) -
              nearer(st)) /
              (saddle[2] - start[2]),
        ),
      )
    // A strum has hardly left a string when the next stroke takes it. The place is the
    // strum's own as long as that is nearer in time.
    const mine =
      active &&
      next &&
      active.age < -next.age &&
      nearer(active) !== nearer(next)
        ? active
        : hit
    const pickRatio = place(mine, rig?.plectrum?.hybrid ?? mine?.hybrid)
    const damp =
      (hit?.articulation ?? hit?.type) === 'dead' ||
      (!harmonic && a.contact === 'touch')
    const vibration = (st?: Stroke) =>
      plucked(
        st && damp ? { ...st, velocity: (st.velocity ?? 0.85) * 0.24 } : st,
        hz,
        harmonic ? Math.max(0.04, (pickRatio * 2) % 1) : pickRatio,
        damp ? { ...cfg, damping: Math.max(38, cfg.damping ?? 0) } : cfg,
        physics,
        rig?.plectrum?.depth,
      )
    const wave = vibration(hit)

    // The arriving finger arrests the previous vibration. A pad that comes down
    // on a wire has stopped it by the time it starts to draw.
    // Keep the old pluck location for its modes until the pad takes the load.
    const earlier = (st: Stroke) =>
      plucked(st, hz, place(st), cfg, physics, rig?.plectrum?.depth)
    const prior =
      next &&
      active &&
      !damp &&
      (active.articulation ?? active.type) !== 'harmonic' &&
      !harmonic
        ? earlier(active)
        : undefined
    const landed = next ? next.age + loadTime(next) + settle(next) : 0
    const free =
      prior && next
        ? 1 -
          smooth(landed / (Math.min(8, settle(next)) || 0.55 * loadTime(next)))
        : 0
    const pushes: { z: number; delta: number }[] = []
    for (const other of rows) {
      if (!other.offset || s === other.string) continue
      const z = other.wire[2],
        x = crown(spec, s, other.fret)[0],
        gap = crown(spec, other.string, other.fret)[0] - x
      const dir = Math.sign(other.offset)
      if (dir * gap >= 0) continue
      // Each lies its own step ahead of the finger, not all in one place.
      let ahead = 0
      for (
        let i = Math.min(s, other.string);
        i < Math.max(s, other.string);
        i++
      )
        ahead += Math.max(1.45, rows[6 - i].radius + rows[5 - i].radius + 0.5)
      const delta =
        Math.max(0, (gap + other.offset * other.pressure) * dir + ahead) * dir
      if (delta) pushes.push({ z, delta })
    }
    // A harmonic at the middle rings in two halves, against each other.
    const across = (motion: typeof wave, t: number, shape?: Float64Array) =>
      (harmonic && t < 0.5 ? -1 : 1) * motion(harmonic ? (t * 2) % 1 : t, shape)
    function at(t: number) {
      const p = mix(start, saddle, t)
      const displacement =
        across(wave, t) + (free && prior ? free * prior(t) : 0)
      p[0] += displacement
      p[1] -= (cfg.polarization ?? 0.23) * displacement
      return p
    }
    const points: Point[] = []
    const joint = start === wire && f ? wireIndex(wire, saddle) : 0
    const hold = active && tapHold(o, active, f)
    const supported =
      hold && joint >= 6
        ? behindTap(
            pressedBy(o, { string: s, ...hold }, saddles),
            before,
            joint - 2,
          )
        : undefined
    for (let j = 0; j <= 80; j++) {
      const t = (j - joint) / (80 - joint)
      let p: Point
      if (j === 0) p = [...nut]
      else if (j === 80) p = [...saddle]
      else if (j === joint - 1) p = [...pad]
      else if (supported && j <= joint - 2) p = supported(j)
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
    // Where the string has been while the picture was taken. One full period
    // covers all of it, and samples of a whole period do not flicker. Only in very
    // slow motion can the eye follow the string itself. The blur fades as the next
    // finger lands and stops it.
    let swing: Swing[] | undefined
    const left = next ? free : 1
    if (o.shutter && active && left) {
      const period = 1000 / hz
      const span = o.shutter < period / 8 ? o.shutter : period
      const ringing = next ? earlier : vibration
      const instants = Array.from({ length: 13 }, (_, k) => {
        const ago = k && (span * (k - 0.5)) / 12
        const { age, cycles } = active
        return ringing({
          ...active,
          age: age - ago,
          ...(cycles !== undefined && { cycles: cycles - (ago * hz) / 1000 }),
        })
      })
      const coarse = Array.from({ length: 21 }, (_, k) => {
        const shape = (harmonic ? harmonicShapes : exposureShapes)[k]
        const first = left * across(instants[0], k / 20, shape)
        let low = first,
          high = first
        for (let i = 1; i < instants.length; i++) {
          const offset = left * across(instants[i], k / 20, shape)
          low = Math.min(offset, low)
          high = Math.max(offset, high)
        }
        return [low - first, high - first]
      })
      if (coarse.some(([from, to]) => to - from > 0.2 * a.radius))
        swing = points.map((_, j) => {
          const t = 20 * clamp((j - joint) / (80 - joint))
          const k = Math.min(19, Math.floor(t))
          return coarse[k].map(
            (v, n) => v + (coarse[k + 1][n] - v) * (t - k),
          ) as Swing
        })
    }
    return {
      ...a,
      ...(swing && { swing }),
      contact: harmonic ? ('harmonic' as const) : a.contact,
      points,
      pad,
      pick: at(pickRatio),
      pickRest: mix(start, saddle, pickRatio),
      ...(nearer(mine) && { nearer: nearer(mine) }),
      pickRatio,
      hz,
    }
  })
}
