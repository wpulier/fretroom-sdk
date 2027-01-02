import * as T from 'three/webgpu'
import { attackDistance, palmDistance } from '../touch.ts'
import {
  digits,
  smooth,
  inStrum,
  releaseOffset,
  single,
  slant,
  loadTime,
  type Playing,
  type StringPose,
  type Digit,
  type Stroke,
} from '../performance.ts'
import { V, vv, degree, rotation, type Vec } from './math.ts'
import { mountBlade } from './pick-arch.ts'

export type AttackPose = {
  hybrid: boolean
  opening: number
  strings: StringPose[]
  point: Vec
  player: Digit | 'pick'
  travel: number
  // How far the pick has moved away from where the arm is, across the strings.
  aside?: number
  // Where the elbow follows it to.
  lead?: number
  // How far the swing of the forearm has carried it along the strings.
  round?: number
  // 1 in the middle of a strum, 0 in single notes.
  brush?: number
  // Proportion of the stroke made by rotating the grip over a short arc.
  narrow?: number
  stroke: number
  // Set while one held pick turns into another grip.
  turning?: T.Quaternion
  // Where the hand would have the tip. The pick gives between the pads, so the
  // hand moves on evenly while the wire holds the tip back and lets it go.
  hold?: Vec
}
// The grip as the hand has it, before the pick gives.
export const inHand = (pick: AttackPose): AttackPose =>
  pick.hold ? { ...pick, point: pick.hold, hold: undefined } : pick
// A physical sweep has one approach and one braking arc. Its inner
// crossings can be slower than a tremolo or skip a muted string.
export function sharedSweep(a: Stroke, b: Stroke) {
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
export function recoil(age: number, peak: number) {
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
export function restingDigit(o: Playing, i: number, pick: AttackPose) {
  const strokes = o.strokes ?? []
  const lag = [0, 9, 8, 26, 38][i]
  let root = 0,
    hinge = 0,
    end = 0,
    ready = 0,
    phase = 0,
    ring = 0,
    gather = 0,
    behind = 0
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
      if (entry) behind += load * recoil(t + 75 + 18 * wide, 105)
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
    ? [0, 6.8, 7.3, 9.4, 12][i]
    : pick.hybrid
      ? [0, 0, 2.9, 4.6, 6.2][i]
      : [0, 0, 2.7, 4.2, 5.4][i] * (1 + 0.25 * open)
  // There is more room to uncurl as the pick clears the treble edge.
  // Keep some of the curl for a fast repeat or a prepared pinch.
  const room = smooth((pick.point.x + 21) / 46)
  const slack = pick.hybrid
    ? 0
    : (1 - gather) *
      (bare
        ? [0, 1.3, 2.6, 4.3, 6.1][i] * (1 - 0.68 * ready)
        : [0, 0, 1.5, 3, 3.7][i] * (1 - open) * (0.77 + 0.54 * room))
  const lead = Math.tanh(root)
  const carry = Math.tanh(hinge)
  const tip = Math.tanh(end)
  // The index is held by the pick, and the loose fingers beside it trail the hand from
  // their big knuckles. They close up to it on the way down and hang back on the way up,
  // swing on for a while, and loosen until the next stroke. In film that gap changes by
  // 5 to 9 mm with every stroke.
  const apart =
    bare || pick.hybrid
      ? 0
      : (1 - open) * (2 * (1 - gather) - 7 * Math.tanh(behind))
  return {
    mcp: swing * (0.42 * lead - 0.15 * ready) + 3 * ring - 0.14 * slack,
    pip: swing * (0.87 * carry - 0.3 * ready) - slack + 7 * ring,
    dip:
      swing * (0.45 * tip + 0.12 * carry - 0.18 * ready) -
      0.37 * slack +
      3.2 * ring,
    spread:
      (i - 2) * (0.72 * ready - 1.14 * lead + 0.15 * slack) -
      5.5 * ring +
      apart,
    phase: Math.tanh(phase),
    ready,
  }
}

// Half the width of the blade, at a height above its tip.
const width = (h: number) => 0.2 + 1.5 * h ** 0.68
// The pick goes in past the wire, which then slides down the face of the blade,
// round its edge and off the tip. Where the tip is from the middle of the wire
// when it has gone a part of that way, `side` being the direction of the stroke.
function slide(
  turn: T.Quaternion,
  side: number,
  deep: number,
  radius: number,
  over: number,
  part: number,
) {
  const [w, y, n] = [vv(1, 0, 0), vv(0, 1, 0), vv(0, 0, 1)].map((v) =>
    v.applyQuaternion(turn),
  )
  const face = side * Math.sign(n.x) * 0.5
  const edge = side * Math.sign(w.x)
  // How far the face stands out from the tip at a height above it. A blade that
  // leans over the wire stands out further.
  const out = (h: number) => {
    const up = Math.max(0, (h - face * n.y) / y.y)
    return side * (up * y.x + face * n.x + edge * width(up) * w.x)
  }
  const corner = (Math.PI / 2) * radius
  const tip = out(0)
  const gone = part * (deep + corner + tip)
  const high = Math.max(0, deep - gone)
  const round = Math.min(1, Math.max(0, gone - deep) / corner) * (Math.PI / 2)
  const flat = Math.max(0, gone - deep - corner)
  // The edge is bevelled, so the wire is a little lower once it is under the tip.
  const bevel = (over - radius) * Math.min(1, flat / tip)
  return vv(
    -side * (out(high) - flat + radius * Math.cos(round)),
    radius * Math.sin(round) + bevel - high,
    0,
  )
}

// How far the pick waits from a string that one of the free fingers plays, and
// how much of a stroke the wrist makes, up to its reach. In millimetres.
const apart = { middle: 26, ring: 37 }
const wrist = { share: 0.8, reach: 17, lever: 98 }
// In single notes the forearm rolls for this part of it, with the pick hanging this
// far below. So the hand rocks about the side of the little finger, which hardly
// moves, and the knuckles go half as far as the tip.
const rocking = { share: 0.5, lever: 55 }
// In a strum the hand swings with the pick all the way, and not only over the strings.
// For every millimetre from the middle of the strum the wrist bends and the forearm turns
// over by so much, up to a reach, and the arm does the rest. It goes on a slant (`slant`),
// or the elbow would have to slide along the body with every stroke. In film the hand goes
// some 15 to 35 degrees off the straight way across, the wrist 0.5 to 0.66 times as far as
// the knuckles, and the elbow hardly at all. The wrist does most over the strings and the
// forearm carries on. With much more of a flick the wrist would run back in the middle.
const strummed = {
  bends: { by: 0.0055, reach: 30 },
  turns: { by: 0.0066, reach: 45 },
}
const eased = (x: number, reach: number) => reach * Math.tanh(x / reach)
const swung = ({ by, reach }: { by: number; reach: number }, x = 0) =>
  by * eased(x, reach)
// In a rake of single notes only the way past the strings goes round the elbow, by this
// much for every millimetre.
const round = 1.6
// The smaller of two numbers, rounded where they meet.
const smaller = (a: number, b: number) => (a ** -4 + b ** -4) ** -0.25
// A pick swings. It crosses the string at its fastest, runs on, turns round and
// comes back for the next note, so the time between two notes is one movement.
// Up to where it runs in millimetres, and how long it takes at most to turn.
const swing = {
  note: 13,
  hybrid: 9,
  turn: 260,
  strum: { reach: 39, turn: 165 },
  rake: { reach: 32, turn: 150 },
  pace: 0.22,
}
type Swing = {
  turn: number
  reach: number
  pace: number
  wide?: number
  sink?: number
  part?: number
  strum?: boolean
}
// How far along it is that long after the string: from 0 to 1 where it turns. From
// there it sinks back a little, which a long rest gives it time for.
function along({ turn, reach, pace, sink = 0.35 }: Swing, age: number) {
  const s = Math.min(1, age / turn)
  const rise = ((pace * turn) / reach) * s * (1 - s) ** 2 + s * s * (3 - 2 * s)
  return rise * (1 - sink * smooth((age - turn) / 350))
}

// The outer heel rolls onto the string near the saddle just before the
// attack. Follow adjacent muted notes without lifting in between. Sample
// directly from score time so seeking and looping need no history.
export function palmRest(o: Playing) {
  const strokes = o.strokes
  if (!strokes?.some((h) => h.type === 'palmMute')) return
  const picked = (s: Stroke) => s.type !== 'hammer' && s.type !== 'pull'
  const a = strokes.findLast((s) => s.age >= 0 && picked(s))
  const b = strokes.find((s) => s.age < 0 && picked(s))
  const before = a?.type === 'palmMute',
    after = b?.type === 'palmMute'
  if (!before && !after) return
  const span = a && b ? a.age - b.age : Infinity
  const lead = Math.min(130, 0.8 * span)
  const approach = after
    ? smooth(1 + (b.age + Math.min(12, 0.15 * span)) / lead)
    : 0
  const leave = before
    ? 1 -
      smooth((a.age - Math.min(58, span * 0.16)) / Math.min(120, span * 0.79))
    : 0
  if (before && after && span > 0) {
    const u = smooth((a.age / span - 0.2) / 0.6)
    // Release progressively through longer rests, avoiding a switch in
    // posture when a tempo change moves two notes apart.
    const amount = T.MathUtils.lerp(
      1,
      Math.max(approach, leave),
      smooth((span - 300) / 120),
    )
    if (amount > 0) return { amount, from: a.string, to: b.string, u }
    return
  }
  const on = after ? b : a
  const amount = Math.max(approach, leave)
  if (on && amount > 0) return { amount, from: on.string, to: on.string, u: 0 }
}
export function pickStroke(o: Playing, strings: StringPose[]) {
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
  // How high the tip rides over the middle of a wire as it lets go. Raise the
  // bevel over the wound strings. The normal of the blade turns slightly during a
  // rake, especially on the low E.
  const over = (row: StringPose) => {
    const y = row.radius + 0.175 + 0.065 * smooth((row.radius - 0.25) / 0.2)
    // With an upright blade the rounded lip projects less toward
    // the wire. Seat the bevel before applying any authored lift.
    const turn = pick?.rotation
      ? rotation(pick.rotation)
      : mountBlade(new T.Quaternion(), 0, pick?.openness)
    const normal = vv(0, 0, 1).applyQuaternion(turn)
    return y - 0.058 * smooth((0.35 - Math.abs(normal.y)) / 0.25)
  }
  const drawn = (h: Stroke, row: StringPose) =>
    releaseOffset(h, row, o.physics, pick?.depth, !!o.transition)
  const drop = (h: Stroke) =>
    o.physics?.strings?.[h.string]?.polarization ?? 0.23
  const brushes = (h: Stroke) =>
    !!h.sweep && h.sweep.count > 1 && playerOf(h) === 'pick'
  // Where the middle of a strum lies along the strings.
  const rest = palmRest(o)
  const base = attackDistance(o.spec.id, 'pick', pick?.distance, hybrid)
  const reach =
    rest && pick?.distance === undefined
      ? T.MathUtils.lerp(base, palmDistance(o.spec.id), rest.amount)
      : base
  const middle = (strings[2].saddle[2] + strings[3].saddle[2]) / 2 - reach
  // The place on a string so far from its saddle.
  const reached = ({ saddle, wire, stop = wire }: StringPose, d: number) =>
    vv(0, 0, 0).lerpVectors(
      V(stop),
      V(saddle),
      T.MathUtils.clamp(1 - d / (saddle[2] - stop[2]), 0.04, 0.96),
    )
  const lanes = strings.map((row) => single(row)[0])
  // So many millimetres along the wires toward the bridge, at a place across them.
  function downTheWire(x: number, by: number) {
    const [first, last] = [lanes[0], lanes[5]]
    const k = T.MathUtils.clamp((5 * (x - first)) / (last - first), 0, 4.999)
    const [a, b] = [Math.floor(k), Math.floor(k) + 1].map((i) => {
      const { saddle, stop = strings[i].wire } = strings[i]
      const way = V(saddle).sub(V(stop))
      return way.divideScalar(way.z)
    })
    return a.lerp(b, k % 1).multiplyScalar(by)
  }
  function placed(h: Stroke, row: StringPose) {
    const pickRest = V(row.pickRest)
    if (playerOf(h) !== 'pick') return pickRest
    // A previous pluck on this wire can have a different attack lane.
    // Never let a ringing thumb note pull an approaching blade sideways.
    const d = reach - slant(inStrum(h))
    return hybrid || Math.abs(row.saddle[2] - pickRest.z - d) > 0.01
      ? reached(row, d)
      : pickRest
  }
  function at(h: Stroke): AttackPose {
    const player = playerOf(h),
      dir = direction(h)
    const row = strings[6 - h.string]
    const point = placed(h, row)
    const place = point.z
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
      const shift = hits.length ? drawn(h, row) : 0
      point.x += shift
      point.y += over(row) - drop(h) * shift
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
      round: brushes(h) ? place - middle : 0,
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
  // A stroke ends where the next one starts: about half way to the next string, or further
  // if that one is played from the far side. So a repeated note stays between two
  // strings. A stroke with nothing after it for a while runs on as far as it likes.
  const lane = Math.abs(lanes[5] - lanes[0]) / 5
  function runOut(h: Stroke, other: Stroke) {
    const after = other.age < h.age ? 1 : -1
    const across = lanes[6 - other.string] - lanes[6 - h.string]
    const start = across - after * direction(other) * 0.55 * lane
    return after * direction(h) * start
  }
  // The swing on one side of a note, up to the note `other`. The strings of a sweep
  // follow each other at a pace of their own, and the pick leaves the last one and
  // comes to the first one with it. So it does in a rake of single notes, which it
  // has forgotten by the time that they are out of sight.
  // The speed of a string in a sweep counts from 22 ms between two of them.
  function swingOf(h: Stroke, other?: Stroke): Swing {
    const gap = other ? Math.abs(h.age - other.age) : Infinity
    // It turns once before a stroke the other way, and twice before the same again.
    const half = gap * (other && direction(other) === direction(h) ? 0.26 : 0.5)
    const effort =
      ((0.7 + 0.36 * (h.velocity ?? 0.85)) *
        Math.max(0.01, pick?.travel ?? 8)) /
      8
    const k = hits.indexOf(h)
    const beside =
      hits[(other ? other.age < h.age : h.age >= 0) ? k - 1 : k + 1]
    const raked =
      beside && beside !== other && (linked(beside, h) || linked(h, beside))
    const crossing =
      h.sweep && playerOf(h) === 'pick' && h.sweep.count > 1
        ? h.speed
          ? 22 / h.speed ** 2
          : h.sweep.duration / (h.sweep.count - 1)
        : raked
          ? Math.abs(beside.age - h.age)
          : 0
    const wide = crossing
      ? h.sweep
        ? 1
        : 1 - smooth((Math.abs(h.age) - 140) / 160)
      : 0
    const mix = T.MathUtils.lerp
    const brush = brushes(h) ? swing.strum : swing.rake
    let turn = smaller(half, mix(swing.turn, brush.turn, wide))
    const most = (hybrid ? swing.hybrid : swing.note) * effort
    let own = smaller((swing.pace * effort * turn) / 1.6, most)
    let sink = 0.35
    let part = 1
    // With more time it swings slower. Slow notes are still struck, and coast.
    let struck = ((1.7 + 1.3 * smooth((turn - 140) / 120)) * own) / turn
    if (other) {
      const rest = smooth((gap - 700) / 500)
      const way = Math.max(0.55 * lane, runOut(h, other))
      const short = mix(smaller(own, mix(way, 2 * most, rest)), own, wide)
      // There it waits, and takes no run at the string.
      sink *= smooth((short / own - 0.5) / 0.45)
      // Over a short way it strikes as fast: it gathers speed up to the string. Past
      // it, repeated notes up to 0.3 s apart are one swing that does not stop.
      const slow = Math.max(
        other.age > h.age ? 0.4 : 0,
        smooth((gap - 290) / 90),
      )
      turn = mix(turn, smaller(turn, (3 * short) / struck), slow)
      struck = mix((1.7 * short) / turn, struck, slow)
      part = short / own
      own = short
    }
    // Carry the actual sideways speed through the end of a full sweep.
    // The outer wires sit at different heights and do not release 10 mm
    // apart. Fade the correction before the neighbour leaves the score.
    let distance = 10
    if (
      h.sweep?.count === 6 &&
      raked &&
      Math.abs(h.string - beside.string) === 1
    ) {
      const step = Math.abs(at(beside).point.x - at(h).point.x)
      distance = mix(step, distance, smooth((Math.abs(beside.age) - 80) / 220))
    }
    const speed = distance / Math.max(6, crossing)
    // A brush spanning four or more strings needs the full swing. For a
    // narrower brush shorten both the arc and the braking time. This keeps
    // the crossing speed without overshooting the turn and doubling back.
    let limit = brush.reach
    if (h.sweep && brushes(h)) {
      const span = h.sweep.span ?? h.sweep.count - 1
      limit *= Math.min(1, (1 + Math.max(1, span)) / 4)
      if (limit < brush.reach) turn = smaller(turn, (2 * limit) / speed)
    }
    const reach = mix(own, smaller((speed * turn) / 1.6, limit), wide)
    const pace = mix(struck, speed, wide)
    return { turn, reach, pace, wide, sink, part, strum: brushes(h) }
  }
  function clear(p: AttackPose, age: number, h?: Stroke, other?: Stroke) {
    if (p.player !== 'pick') return
    const effort = h ? (h.velocity ?? 0.85) : 0.85
    const by: Swing = h
      ? swingOf(h, other)
      : { turn: 150, reach: 8, pace: 0.09 }
    const u = Math.sign(age) * along(by, Math.abs(age))
    const x = by.reach * u
    const settle = smooth(Math.abs(age) / 225)
    // The hand turns at the wrist, so the tip rises on both sides of the string.
    // It is over the next one by the time it gets there.
    const up = Math.tanh(x / 9) ** 2
    p.point.x += p.stroke * x
    if (h && by.strum) {
      // Beyond the outside string there is room to turn. A tight lift there
      // throws the wrist up on entry, especially on accelerated sweeps. Keep
      // the steep return over unplayed wires and on the way to a single note.
      const beyond = h.string - Math.sign(age) * direction(h)
      const crosses = beyond > 0 && beyond < 7
      const back = other ? smooth(0.5 - runOut(h, other) / lane) : 0
      const over = crosses ? 1 : back
      const slope = 0.5 + 0.2 * over
      const bow = crosses || (other && !brushes(other)) ? 14 - 8 * over : 21
      p.point.y += slope * (Math.hypot(x, bow) - bow)
      // It goes on along the slant, and back to the middle when nothing follows for long.
      const was = p.round ?? 0
      const on = slant(inStrum(h) + p.stroke * x) - slant(inStrum(h))
      p.round = (was + on) * smooth((400 - Math.abs(age)) / 280)
      p.point.add(downTheWire(p.point.x, p.round - was))
      p.travel = 0
      return
    }
    p.point.y +=
      6.8 * up +
      (x * x) / 180 +
      1.6 * settle * up -
      (depth - 1.25) * up * (1 - up) * 4
    // Follow-through rides back toward the bridge as the pick rolls
    // off its edge. Settle after the reversal, well away from the wire.
    const lag = age > 0 ? recoil(age, 46) * effort * (by.part ?? 1) : 0
    const past = Math.sign(x) * (Math.hypot(x, 28) - 28)
    p.round = p.stroke * round * past * (by.wide ?? 0)
    p.point.z += p.stroke * (2.1 * u + 1.45 * lag) + p.round
    p.point.y += lag * 1.15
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
      clear(current, prior.age, prior, next)
      clear(b, next.age, next, prior)
    }
    current.point.lerp(b.point, w)
    current.round = T.MathUtils.lerp(current.round ?? 0, b.round ?? 0, w)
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
    // On its way back it hops over the string that still rings.
    if (!joined && current.player === 'pick' && b.player === 'pick')
      current.point.y +=
        2.4 *
        smooth(0.5 - runOut(prior, next) / lane) *
        Math.sin(Math.PI * k) ** 2
    current.travel = joined
      ? 0
      : current.travel + (b.travel - current.travel) * w
    current.stroke += (b.stroke - current.stroke) * w
    if (k > 0.5) current.player = b.player
  } else if (prior) clear(current, prior.age, prior)
  else if (next) clear(current, next.age, next)
  else clear(current, -220)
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
      const x = lanes[6 - h.string] - apart[digit]
      ceiling = Math.min(ceiling, lanes[6 - h.string] - 7.8 + (1 - w) * 85)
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
  // The hand sinks into a single note and hangs back a little on both sides of it,
  // while the tip is held up by the wire and gets away. The blade leans, so its tip
  // goes in well before the wire. By hanging back it comes to that place from behind
  // and need not back away from the wire. In a strum it sinks once, for all strings.
  const deep = 0.8 * depth
  let brushing = 0
  if (current.player === 'pick') {
    const hold = current.point.clone()
    const span = prior && next ? prior.age - next.age : Infinity
    for (const h of [prior, next]) {
      if (!h || playerOf(h) !== 'pick') continue
      const k = hits.indexOf(h)
      if (linked(hits[k - 1], h) || linked(h, hits[k + 1])) {
        brushing = Math.max(brushing, smooth(1 - Math.abs(h.age) / 45))
        continue
      }
      const near = (reach: number) =>
        smooth(1 - Math.abs(h.age) / Math.min(reach, 0.45 * span))
      const late = direction(h) * near(80)
      hold.x -= 1.5 * late
      // The farther it is going to draw the wire, the farther back the tip comes from.
      if (h === next)
        current.point.x -=
          (0.2 + Math.abs(drawn(h, strings[6 - h.string]))) * late
      hold.y -= 0.5 * (deep + 0.7) * near(45)
    }
    current.hold = hold
  }
  // The arm goes where the next and last few notes are. The wrist makes each
  // stroke from there, and reaches the strings beside it.
  if (current.player === 'pick' && !pick?.target) {
    const x = (current.hold ?? current.point).x
    let total = 0.04,
      sum = total * x,
      brushed = 0,
      intervals = 0,
      sweeping = 0,
      far = 1
    for (const h of attacks) {
      const w = smooth(1 - Math.abs(h.age) / 400)
      const by = apart[playerOf(h) as 'ring'] ?? 0
      let at = lanes[6 - h.string] - by
      if (h.sweep && playerOf(h) === 'pick') {
        // Each string of a strum stands for the middle of it, or the arm would lurch
        // when the first one is long enough ago.
        const { offset, duration, count } = h.sweep
        intervals += w * (h.sweep.span ?? count - 1)
        sweeping += w
        at += direction(h) * (0.5 - offset / duration) * (count - 1) * lane
        far *= 1 - smooth((400 - Math.abs(h.age)) / 280)
      }
      if (h.sweep || h.type === 'strum') brushed += w
      total += w
      sum += w * at
    }
    current.brush = brushed / total
    // A wide chord in the same motion needs the whole arm. Measure the
    // mean span before deciding how much of the stroke the wrist can take.
    if (sweeping > 0)
      current.narrow =
        (sweeping / total) * (1 - smooth((intervals / sweeping - 1) / 2))
    // With no strum near, the arm comes to lie behind the pick again, in its own time.
    current.aside = (x - sum / total) * (1 - current.brush * far)
    // The elbow stays behind in single notes. In a strum it stays where it is.
    current.lead = T.MathUtils.lerp(
      x - wrist.share * current.aside,
      x - current.aside,
      current.brush,
    )
    current.travel += (current.brush * eased(current.aside, 60)) / 30
    // The tip meets each string at its place, and the hand goes evenly along with it. The
    // pick turns between the pads for that, but not far.
    const evenly = eased(
      current.brush * (slant(current.aside) - (current.round ?? 0)),
      4,
    )
    current.hold?.add(downTheWire(current.hold.x, evenly))
    current.round = (current.round ?? 0) + evenly
  }
  // Along the pick, so that it does not tilt.
  if (current.hold && brushing > 0)
    current.hold.addScaledVector(
      vv(0, 1, 0).applyQuaternion(bladeRotation(o, inHand(current))),
      -1.1 * brushing,
    )
  // In the last moments before a note the wire and the blade move as one.
  if (next && playerOf(next) === 'pick' && next.type !== 'harmonic') {
    const load = loadTime(next)
    const span = prior ? prior.age - next.age : Infinity
    const brush = linked(prior, next)
    // A strum arrives at its first string in full swing. It does not wait there.
    const wait = Math.min(next.sweep ? 10 : 30, 0.45 * span)
    const near = smooth(1 + (next.age + load) / wait)
    // A quick brush has no time to go in between the strings.
    const w = near * (brush ? smooth((span - 7) / 9) : 1)
    // Hand and pick come no closer than the place where the tip will meet the wire, or
    // they would have to draw back before the stroke. That is a matter of a few
    // millimetres. From the far side of the wire the hand has to travel in any case.
    const lead = Math.min(100, 0.6 * span)
    const ready =
      brush || next.sweep ? 0 : smooth((2 * (next.age + load + lead)) / lead)
    if (w > 0 || ready > 0) {
      const side = direction(next)
      const row = strings[6 - next.string]
      const t = Math.max(0, 1 + next.age / load)
      const bent = drawn(next, row) * smooth(t)
      const rest = brushes(next) ? placed(next, row) : V(row.pickRest)
      const pace = brush ? 10 / span : swingOf(next, prior).pace
      const free = current.point.clone()
      const held = current.hold?.clone()
      // The pick tilts as it gives, which turns its face a little.
      for (let k = 0; k < 2; k++) {
        const turn = bladeRotation(o, current)
        const go = (part: number) =>
          slide(turn, side, deep, row.radius, over(row), part)
        // It leaves the tip at the speed of the stroke.
        const last = Math.min(2.5, (pace * load) / Math.abs(go(0).x))
        const from = go(smooth(t) - last * t * t * (1 - t))
        // It comes in through the air and strikes, without rubbing along the wire.
        const air = 1.1 * smooth((-next.age - load) / 5)
        from.x += rest.x + bent - side * air
        from.y += rest.y - drop(next) * bent
        from.z = free.z
        const ahead = side * (free.x - from.x)
        const back = 3 * ready * Math.tanh((ahead + Math.hypot(ahead, 0.2)) / 6)
        const kept = free.clone()
        kept.x -= side * back
        if (held) current.hold!.x = held.x - side * back * (1 - w)
        current.point.lerpVectors(kept, from, w)
      }
    }
  }
  if (pick?.target) {
    current.point.copy(V(pick.target))
    current.hold = undefined
  }
  current.point.add(V(pick?.offset))
  current.hold?.add(V(pick?.offset))
  return current
}
// The blade's Y axis is tip-to-grip. The broad face is almost
// parallel to the strings. Its local Z axis points thumb to index.
// A small deviation around the wrist shares each sweep with the elbow.
// Drive it from travel across the instrument rather than a per-string pulse.
export function wristTurn(pick: AttackPose) {
  // Swing about the proximal wrist on broad strokes. With the grip
  // solved from the blade this keeps the wrist behind the moving edge.
  const brush = pick.brush ?? 0
  const { lever } = wrist
  const aside = (1 - brush) * wrist.share * eased(pick.aside ?? 0, wrist.reach)
  // The forearm swings about the elbow, so it stands steeper across the strings
  // toward the bridge and over the treble strings. The hand stays in line with it,
  // and leaves the way across the strings to the elbow. It turns no further than
  // the blade can follow, with its face still along the string. The free fingers
  // of a hybrid grip have strings of their own and follow half way.
  // Where the hand plays. A strum has one place for all of its strings.
  const place = pick.point.x - brush * (pick.aside ?? 0)
  const steeper = 0.08 * (pick.point.z - (pick.round ?? 0) - 540) + 0.02 * place
  const follow = pick.hybrid ? 0.6 * steeper - 0.8 : steeper + 9.8
  const rolls = rocking.share * aside
  // Over a short brush rotate the grip a little more around the strings
  // and trade off some side bend so the wrist still travels forward.
  const flick = (pick.narrow ?? 0) * eased(pick.aside ?? 0, 20)
  const deviation =
    -follow * degree -
    0.028 -
    (aside - rolls) / lever -
    brush * swung(strummed.bends, pick.aside) +
    0.003 * flick
  // Carry the heel of the palm over the bridge on the treble side.
  const roll =
    0.016 * pick.travel +
    0.023 * pick.stroke -
    (pick.hybrid
      ? 0.032 + 0.123 * smooth((place - 3) / 28)
      : 0.16 * smooth((place + 54) / 86))
  // The forearm turns over through a strum, about its own length.
  const over = new T.Quaternion().setFromAxisAngle(
    forearm,
    brush * swung(strummed.turns, pick.aside) + rolls / rocking.lever,
  )
  return new T.Quaternion()
    .setFromEuler(
      new T.Euler(roll, deviation, 0.01 * pick.travel + 0.005 * flick, 'YXZ'),
    )
    .multiply(over)
}
const forearm = vv(-0.6, -0.12, 0.8).normalize()
// How far the elbow follows the hand across the strings. It stays where it is
// for the part of a stroke that the wrist makes. It stands high over the edge of
// the body, so that the forearm comes down to the strings.
export const armSwing = (pick: AttackPose) =>
  pick.player === 'pick'
    ? 1 + 3 * Math.tanh(((pick.lead ?? (pick.hold ?? pick.point).x) - 3) / 35)
    : 0
// A palm that is pinned in space has independent hand and blade targets.
// Keep the user’s placement and solve those reaches individually. Moving or
// turning the palm keeps the grip, with both pads still on the blade.
export function useArch(o: Playing, pick: AttackPose) {
  const palm = o.rig?.pick
  return pick.player === 'pick' && !palm?.origin && !palm?.wrist
}
export function bladeRotation(o: Playing, pick: AttackPose): T.Quaternion {
  if (pick.turning) return pick.turning.clone()
  if (pick.hold) {
    // Between the pads the pick can tilt, and slide along its own face.
    const turn = bladeRotation(o, inHand(pick))
    const up = vv(0, 1, 0).applyQuaternion(turn)
    const pads = pick.hold.clone().addScaledVector(up, 19.5)
    return new T.Quaternion()
      .setFromUnitVectors(up, pads.sub(pick.point).normalize())
      .multiply(turn)
  }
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
    // Turn the hand about the blade's tip so the free fingers point down their
    // own wires. A knuckle alone runs out of spread between near and far.
    if (pick.hybrid)
      turn.premultiply(
        new T.Quaternion().setFromAxisAngle(vv(0, 1, 0), -9 * degree),
      )
    const free = mountBlade(
      turn,
      (-3 * pick.stroke + pick.travel * 1.3) * degree,
      o.rig?.plectrum?.openness,
    )
    const rest = palmRest(o)
    if (!rest) return free
    const anchor = (s: number) => {
      const r = pick.strings[6 - s],
        end = V(r.saddle),
        wire = V(r.wire)
      const target = end.clone().lerp(wire, 11 / (end.z - wire.z))
      target.y += r.radius + 1.09
      return target
    }
    // Keep the handle in the same grip. The heel becomes a second
    // contact and the hand pivots around it through the stroke.
    // Neutral orientation of this rig holding the pick. The heel offset
    // is in the local blade frame, in millimetres from the tip.
    const frame = new T.Quaternion(
      0.19131,
      0.59854,
      0.11857,
      0.76882,
    ).normalize()
    const heel = vv(-92, 45.3, 21).applyQuaternion(frame)
    const target = anchor(rest.from).lerp(anchor(rest.to), rest.u)
    // Rotate the outside of the hand away from the controls by the
    // treble edge of the bridge.
    const side = o.spec.id === 'electric' ? smooth((target.x + 2) / 28) : 0
    const roll =
      -0.17 -
      0.003 * target.x +
      0.036 * (o.spec.id === 'electric' ? 1 : 0) +
      0.083 * side
    target.x += 3.4 * side
    target.y += 0.105 * side
    target.sub(pick.point)
    target.z = Math.sqrt(
      Math.max(1, heel.lengthSq() - target.x ** 2 - target.y ** 2),
    )
    frame.premultiply(
      new T.Quaternion().setFromUnitVectors(
        heel.normalize(),
        target.normalize(),
      ),
    )
    frame.premultiply(new T.Quaternion().setFromAxisAngle(target, roll))
    return free.slerp(frame, rest.amount)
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
export function stringsBend(rows: StringPose[]) {
  return rows.reduce(
    (best, r) => (Math.abs(r.offset) > Math.abs(best) ? r.offset : best),
    0,
  )
}
