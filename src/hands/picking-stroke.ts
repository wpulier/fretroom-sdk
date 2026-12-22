import * as T from 'three/webgpu'
import { attackDistance } from '../touch.ts'
import {
  digits,
  smooth,
  releaseOffset,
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
  sweepArc?: number
  stroke: number
}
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
        // Raise the bevel over the wound strings. The normal of the blade
        // turns slightly during a rake, especially on the low E.
        0.175 +
        0.065 * smooth((row.radius - 0.25) / 0.2) -
        (o.physics?.strings?.[h.string]?.polarization ?? 0.23) * shift
      // With an upright blade the rounded lip projects less toward
      // the wire. Seat the bevel before applying any authored lift.
      if (pick?.rotation) {
        const normal = vv(0, 0, 1).applyQuaternion(rotation(pick.rotation))
        point.y -= 0.058 * smooth((0.35 - Math.abs(normal.y)) / 0.25)
      }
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
export function wristTurn(pick: AttackPose) {
  // Swing about the proximal wrist on broad strokes. With the grip
  // solved from the blade this keeps the wrist behind the moving edge.
  const arc = pick.sweepArc ?? 0
  const deviation = 0.0018 * pick.point.x - 0.028 - 0.085 * arc
  // Carry the heel of the palm over the bridge on the treble side.
  const roll =
    0.016 * pick.travel +
    0.023 * pick.stroke -
    (pick.hybrid
      ? 0.032 + 0.123 * smooth((pick.point.x - 13) / 13)
      : 0.16 * smooth((pick.point.x + 54) / 86))
  return new T.Quaternion().setFromEuler(
    new T.Euler(roll, deviation, 0.01 * pick.travel + 0.14 * arc, 'YXZ'),
  )
}
// Explicit palm placement has independent hand and blade targets.
// Keep the user’s placement and solve those reaches individually.
export function useArch(o: Playing, pick: AttackPose) {
  const palm = o.rig?.pick
  return (
    pick.player === 'pick' &&
    !palm?.origin &&
    !palm?.wrist &&
    !palm?.rotation &&
    !palm?.offset
  )
}
export function bladeRotation(o: Playing, pick: AttackPose) {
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
export function stringsBend(rows: StringPose[]) {
  return rows.reduce(
    (best, r) => (Math.abs(r.offset) > Math.abs(best) ? r.offset : best),
    0,
  )
}
