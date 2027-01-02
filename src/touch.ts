import type { Action } from './program.ts'
import type { Digit, Physics, RigControls } from './performance.ts'
import type { Kind } from './music.ts'

/** Local mechanical controls. A value of one is normal earth gravity. */
export type Contact = 'free' | 'hover' | 'touch' | 'pressed' | 'harmonic'
export type Excitation = {
  kind: Kind
  string: number
  fret: number
  hz: number
  take?: number
  motion?: {
    fret: Float32Array
    cents: Float32Array
    root: number
    duration: number
  }
  remaining?: number
  phase?: number
  /** Elapsed audible seconds. Separate from position within the sample. */
  age?: number
  openPitches?: readonly number[]
  velocity: number
  technique?: string
  direction?: 'down' | 'up'
  player?: Digit | 'pick'
  hybrid?: boolean
  pressure?: number
  contact?: Contact
  distance?: number
  depth?: number
  damping?: number
  resonance?: number
  speed?: number
}
export type PickingGroup = {
  strings: readonly number[]
  /** Force a single brush across the group. */
  direction?: 'up' | 'down'
  spread?: number
  velocity?: number
}

export function fingerDirection(player?: Excitation['player']) {
  return player && player !== 'thumb' && player !== 'pick' ? 'up' : 'down'
}

/** Assign one array of editable score actions per onset, preserving the
 * author's beat grid. String 6 is the bass. [] represents a rest. */
export function planPicking(
  groups: readonly (readonly number[] | PickingGroup)[],
  style: 'fingerstyle' | 'pick' | 'hybrid' = 'fingerstyle',
): Action[][] {
  const pima = ['thumb', 'index', 'middle', 'ring'] as const
  let previous: Digit | undefined
  let alternate: 'up' | 'down' = 'down'
  if (style !== 'fingerstyle' && style !== 'pick' && style !== 'hybrid')
    throw RangeError('Unknown picking style')
  return groups.map((group) => {
    if (!group || typeof group !== 'object')
      throw RangeError('Invalid picking group')
    const { strings, direction, spread, velocity }: PickingGroup =
      'strings' in group ? group : { strings: group }
    if (
      !Array.isArray(strings) ||
      new Set(strings).size !== strings.length ||
      !Array.from(strings).every(
        (s) => Number.isInteger(s) && s >= 1 && s <= 6,
      ) ||
      (direction !== undefined && direction !== 'up' && direction !== 'down') ||
      (velocity !== undefined &&
        !(Number.isFinite(velocity) && velocity >= 0 && velocity <= 1)) ||
      (spread !== undefined &&
        !(Number.isFinite(spread) && spread > 0 && spread <= 1000))
    )
      throw RangeError('Invalid picking group')
    const n = strings.length
    if (!n) {
      previous = undefined
      return []
    }
    const order = [...strings].sort((a, b) => b - a)
    const hybrid = style === 'hybrid'
    const dynamics = {
      ...(velocity === undefined ? {} : { velocity }),
      ...(hybrid ? { hybrid: true } : {}),
    }
    // Thumb and index hold the blade. A wider chord needs a sweep.
    if (hybrid && !direction && spread === undefined && n <= 3) {
      return order.map((string, i) => {
        const player = i === 0 ? 'pick' : i === 1 ? 'middle' : 'ring'
        return {
          type: 'pluck',
          string,
          player,
          direction: fingerDirection(player),
          ...dynamics,
        }
      })
    }
    if (style !== 'fingerstyle' || direction || spread !== undefined || n > 4) {
      const stroke = direction ?? (style !== 'fingerstyle' ? alternate : 'down')
      const player =
        style !== 'fingerstyle' ? 'pick' : stroke === 'down' ? 'thumb' : 'index'
      alternate = stroke === 'up' ? 'down' : 'up'
      previous = undefined
      return n === 1
        ? [
            {
              type: 'pluck',
              string: order[0],
              direction: stroke,
              player,
              ...dynamics,
            },
          ]
        : [
            {
              type: 'strum',
              strings: stroke === 'up' ? order.reverse() : order,
              direction: stroke,
              spread: spread ?? 18,
              player,
              ...dynamics,
            },
          ]
    }
    // Reserve one distinct digit for each higher string. Keep the thumb
    // on the bass, shifting the finger fan together for inner-string chords.
    let free = 0
    const actions: Action[] = order.map((string, j) => {
      let slot = Math.min(4 - n + j, Math.max(free, 4 - string))
      if (n === 1 && slot && previous === pima[slot]) slot = slot === 2 ? 1 : 2
      free = slot + 1
      const player = pima[slot]
      return {
        type: 'pluck',
        string,
        player,
        direction: fingerDirection(player),
        ...dynamics,
      }
    })
    previous = n === 1 ? (actions[0].player as Digit) : undefined
    return actions
  })
}

// Distance from the saddle, in mm. A pinch needs a separate contact
// along each string so the thumb passes on the neck side of the index.
export function attackDistance(
  kind: Kind,
  player?: Excitation['player'],
  center?: number,
  hybrid = false,
) {
  const offset =
    player && player !== 'pick'
      ? {
          thumb: 34,
          index: 6,
          middle: hybrid ? -21 : -8.5,
          ring: hybrid ? -36 : -22.6,
          pinky: -45,
        }[player]
      : hybrid
        ? 3.5
        : 0
  return Math.max(8, (center ?? (kind === 'acoustic' ? 133 : 89)) + offset)
}
const unit = (x: number) => Math.min(1, Math.max(0, x))
export const minimumJerk = (t: number) => t * t * t * (10 + t * (6 * t - 15))

// For equal string spacing, invert x = v0 t + 1/2 a t². Normalise by
// total travel so the two endpoints and the score's beat are invariant.
export function sweepAt(
  index: number,
  count: number,
  spread: number,
  up: boolean,
  physics?: Physics,
) {
  const linear = spread * index
  if (!linear || index === count - 1 || !physics?.sweep) return linear
  const span = count - 1
  const a =
    (up ? -1 : 1) *
    Math.min(
      0.62,
      (0.5 * 0.00981 * (physics.gravity ?? 1) * spread ** 2 * span) / 10,
    ) *
    physics.sweep
  const b = 1 - a
  return (2 * linear) / (b + Math.sqrt(b * b + (4 * a * index) / span))
}

export function padLoad(digit: Digit | undefined, rig?: RigControls) {
  const control = digit && rig?.fret?.fingers?.[digit]
  const lift = Math.max(0, control?.lift ?? 0)
  // Lifting first unloads the compressed pad. Only the remaining travel
  // opens a gap. Invert the logarithmic force law during unloading so a
  // floating fingertip cannot keep a string pinned to the fret.
  const load = unit(control?.pressure ?? 1)
  const indentation = digit ? (0.44 * Math.log1p(4 * load)) / Math.log(5) : 0
  const gap = Math.max(0, lift - indentation)
  const compression = Math.max(0, indentation - lift)
  const pressure = !lift
    ? load
    : unit(Math.expm1((compression * Math.log(5)) / 0.44) / 4)
  const contact: Contact = !digit
    ? 'free'
    : gap > 0.1
      ? 'hover'
      : pressure < 0.72
        ? 'touch'
        : 'pressed'
  return { pressure, contact, compression, gap }
}

export function attackFactor(
  player?: Digit | 'pick',
  direction?: 'up' | 'down',
  speed = 1,
  depth = 1.25,
) {
  if (player && player !== 'pick') return 0.91
  const stroke = direction === 'up' ? 0.94 : 1
  return (
    (0.79 + 0.42 * unit(depth / 2.5)) *
    Math.sqrt(Math.max(0.5, Math.min(1.6, speed))) *
    stroke
  )
}

// Prior name retained for callers that drive just the thumb.
export function thumbRelease(
  kind: Kind,
  scale: number,
  fret: number,
  velocity: number,
  rig: RigControls,
) {
  return fingerRelease(kind, scale, fret, velocity, rig, 'thumb')
}

// Two taut spans in series with a compliant fingertip. Each digit has
// its own attack position, available excursion and normal force. A pad
// only drives the wire while loaded. Units are mm, N and mJ. Nominal
// coefficients are adjustable artistic approximations.
export function fingerRelease(
  kind: Kind,
  scale: number,
  fret: number,
  velocity: number,
  rig: RigControls,
  digit: Digit,
) {
  const control = rig.pick?.fingers?.[digit]
  const length = scale * 2 ** (-fret / 12)
  const reach = attackDistance(kind, digit, rig.plectrum?.distance)
  const arm = Math.min(length * 0.96, Math.max(length * 0.04, reach))
  const stiffness =
    (kind === 'electric' ? 70 : 94) * (1 / arm + 1 / (length - arm))
  const thumb = digit === 'thumb'
  const pad = thumb ? 1.65 : digit === 'ring' || digit === 'pinky' ? 1.19 : 1.36
  const effort = control?.pressure ?? 1
  const closure = (0.056 + 0.098 * velocity) * effort - (control?.lift ?? 0)
  const normal = (thumb ? 14 : 10.6) * Math.max(0, closure)
  const travel = rig.plectrum?.travel ?? (thumb ? 8.6 : 6.1)
  const drive =
    velocity * Math.min(thumb ? 2.92 : 1.92, travel * (thumb ? 0.34 : 0.315))
  const displacement = Math.min(
    (drive * pad) / (pad + stiffness),
    (0.76 * normal) / stiffness,
  )
  const energy = 0.5 * stiffness * displacement ** 2
  const nominal = velocity * attackFactor(digit) * (thumb ? 2.15 : 1.24)
  return {
    displacement,
    energy,
    intensity: unit(Math.sqrt(energy / (thumb ? 1.42 : 0.59))),
    transfer: nominal ? displacement / nominal : 0,
  }
}

// A pitched, damped attack retains the fret and a clear transient. The
// string modes and the dry voice share the same attenuation time in seconds.
// Reach of the pinched blade from the outside heel, in millimetres.
// The same contact point and decay time drive vibration and the voice.
export const palmDistance = (kind: Kind) => (kind === 'electric' ? 119 : 116)
export const palmDecay = 0.22
export function excitation(e: Excitation) {
  const palm = e.technique === 'palmMute'
  const acoustic = e.kind === 'acoustic'
  const legato = e.technique === 'hammer' || e.technique === 'pull'
  const finger = !!e.player && e.player !== 'pick'
  const muted = e.contact === 'touch'
  const pressure =
    e.contact === 'free' || e.contact === 'hover' || e.contact === 'harmonic'
      ? 1
      : (e.pressure ?? 1)
  const v = unit(e.velocity)
  const speed = Math.max(0.5, Math.min(1.6, e.speed ?? 1))
  const edge = unit(
    1 -
      attackDistance(
        e.kind,
        e.player,
        e.distance ?? (palm ? palmDistance(e.kind) : undefined),
        e.hybrid,
      ) /
        ((acoustic ? 645 : 648) * 2 ** (-e.fret / 12)),
  )
  const energy = unit(e.remaining ?? 0)
  // Striking a string moving towards the blade loads the contact more
  // than catching up with it. The short transient varies with displacement,
  // independently of the authored velocity and tuning.
  const approach =
    e.phase === undefined
      ? 0
      : Math.cos(2 * Math.PI * e.phase) *
        energy *
        (e.direction === 'up' ? -1 : 1)
  const impact =
    v *
    (legato
      ? 0.76 + 0.21 * energy
      : attackFactor(e.player, e.direction, speed, e.depth) *
        (1 - 0.065 * energy + 0.036 * approach))
  // A short return stroke releases the wire close to the blade tip.
  // A loaded stroke pulls farther before slipping. This difference in
  // transfer happens before the amplifier compresses the loudest notes.
  const transfer =
    acoustic || muted || legato || finger ? 1 :
      Math.min(
        1.14,
        Math.pow(v / 0.82, 0.58) *
          Math.pow(speed, e.technique === 'pluck' && speed < 1 ? 1.28 : 0.47),
      )
  const amplitude =
    transfer * impact * (muted ? 0.14 + 0.19 * pressure : 0.86 + 0.14 * pressure)
  // The pad rolls off more gradually on a light stroke. A fast, shallow
  // blade has less give. The attack changes without delaying the note or
  // applying release energy a second time to the level.
  const bite =
    legato || muted
      ? 1
      : finger
        ? 0.84 + 0.2 * v
        : Math.min(
            1.16,
            Math.max(
              0.84,
              1 + 0.16 * (speed - 1) + 0.1 * (1.25 - (e.depth ?? 1.25)),
            ),
          )
  const cutoff = muted
    ? 560 + 1100 * pressure
    : Math.min(
        19500,
        (1450 + 13800 * Math.pow(edge, 2.2) + 4300 * v) *
          (legato ? 0.51 : finger ? (e.player === 'thumb' ? 0.39 : 0.61) : 1) *
          (e.direction === 'up' ? 1.09 : 1) *
          (1 + 0.14 * approach) *
          (0.46 + 0.54 * v) *
          Math.sqrt(speed) *
          bite,
      )
  const naturalDecay =
    1 / (0.001 + Math.max(0, (e.damping ?? 2.6) - 2.6) * 0.42)
  return {
    amplitude: palm && !muted ? amplitude * 0.95 : amplitude,
    cutoff: palm ? Math.min(cutoff, 3200 + 2300 * v) : cutoff,
    attack: legato
      ? 0.007 - 0.003 * energy
      : (finger ? 0.004 : 0.0015) / ((0.65 + v * 0.6) * bite),
    decay: muted
      ? 0.019 + 0.016 * pressure
      : palm
        ? Math.min(palmDecay, naturalDecay)
        : naturalDecay,
    edge,
    approach,
  }
}

/** How fast a string dies, as the time in seconds it takes to lose two thirds.
 * The next attack on the same string takes over at once. A finger that lets go
 * stays on the string for a moment, and a hand laid on open strings is softer
 * still. The last notes of a piece ring out. */
export const fades = { struck: 0.009, lifted: 0.03, laid: 0.045, last: 0.28 }

/** Shape one dry voice in a host-owned AudioContext or OfflineAudioContext.
 * Connect the returned node to the host mix. No destination is opened here.
 */
export function voiceTone(
  source: AudioNode,
  e: Excitation,
  at: number,
  pickup = false,
) {
  const ctx = source.context
  const { cutoff, edge, approach } = excitation(e)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = -3
  const peak = Math.min(ctx.sampleRate * 0.46, cutoff)
  const heel = e.technique === 'palmMute' && e.contact !== 'touch'
  const age = e.age ?? 0
  const close = heel ? 0.078 : 0.115
  const end = peak * (heel ? 0.43 : 0.68)
  const contour = (
    age: number,
    start: number,
    end: number,
    delay: number,
    tau: number,
  ) => end + (start - end) * Math.exp(-Math.max(0, age - delay) / tau)
  filter.frequency.setValueAtTime(contour(age, peak, end, 0.019, close), at)
  filter.frequency.setTargetAtTime(end, at + Math.max(0, 0.019 - age), close)
  if (pickup) {
    // A rake across a stopped string mostly transmits the blade noise.
    // For fretted notes the leading edge is brighter on the upstroke.
    // The pad and blade leave the string quickly, so neither colours
    // the entire sustain like a static tone knob.
    const transient = ctx.createBiquadFilter()
    if (e.technique === 'dead') {
      transient.type = 'highpass'
      transient.frequency.value = Math.min(1200, Math.max(430, e.hz * 2.2))
      transient.Q.value = -3
    } else {
      const legato = e.technique === 'hammer' || e.technique === 'pull'
      const blade = e.player === 'pick'
      const bite = legato ? -7 : blade ? (e.direction === 'up' ? 3 : 0) : -3
      transient.type = 'highshelf'
      transient.frequency.value = Math.min(2000, Math.max(700, e.hz * 1.8))
      const slope = legato ? 0.08 : 0.035
      const start = bite + 12 * (e.velocity - 0.74) + 3.5 * approach
      transient.gain.setValueAtTime(contour(age, start, -1.5, 0.014, slope), at)
      transient.gain.setTargetAtTime(-1.5, at + Math.max(0, 0.014 - age), slope)
    }
    source.connect(transient).connect(filter)
  } else source.connect(filter)
  const ring = e.resonance ?? 0.57
  if (!ring) return filter
  // A short inverted reflection puts notches near multiples of f0 / r.
  // Keep the dry recording dominant. There is no feedback or extra latency.
  const sum = ctx.createBiquadFilter()
  sum.type = 'peaking'
  sum.frequency.value = e.kind === 'acoustic' ? 194 : 330
  sum.gain.value = (e.kind === 'acoustic' ? 3.1 : 1.6) * ring
  sum.Q.value = 1.35
  filter.connect(sum)
  const tap = ctx.createDelay(0.05)
  tap.delayTime.value = Math.min(0.049, (1 - edge) / Math.max(16, e.hz))
  const wet = ctx.createGain()
  wet.gain.value = -0.23 * ring
  filter.connect(tap).connect(wet).connect(sum)
  return sum
}
