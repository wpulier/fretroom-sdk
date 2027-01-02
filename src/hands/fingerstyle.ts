import * as T from 'three/webgpu'
import {
  digits,
  pluckPlace,
  smooth,
  releaseOffset,
  drawFraction,
  loadTime,
  type Playing,
  type StringPose,
  type Digit,
  type Stroke,
} from '../performance.ts'
import { V, vv, up, degree, type Vec } from './math.ts'
import { sharedSweep, recoil } from './picking-stroke.ts'

// Solve one reach envelope per hand. All four fingers share the palm
// translation but retain separate attack, lift and recovery trajectories.
export function fingerEnvelope(o: Playing) {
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
    middleReach = 0,
    indexReach = 0,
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
            weight = Math.min(
              weight,
              smooth((Math.abs(other.age) - 30) / Math.max(20, span - 30)),
            )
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
        middleReach = Math.max(middleReach, w)
        bass = Math.max(bass, (h.string - 4) * w)
      }
      if (d === 'ring') {
        treble = Math.max(treble, (3 - h.string) * w)
        tuck = Math.max(tuck, (h.string - 4) * smooth(1 - age / 170))
      }
      if (d === 'index') indexReach = Math.max(indexReach, w)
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
    span,
    middleReach,
    indexReach,
    opposition: smooth(bass),
    tuck,
    opening,
    x: reach - retreat - 7 * span,
    y: retreat * 0.27 + 3 * span - reach * 0.14 - 0.8 * load,
  }
}
// Where a digit meets a wire that is at rest, on top of the winding. A ringing
// string still reports the lane of its last pluck, so project this one.
export function plantPoint(
  o: Playing,
  row: StringPose,
  name: Digit,
  hybrid = false,
  crowded = false,
  // On one line across the strings, for a brush and for the palm.
  level = false,
) {
  const lane = pluckPlace(
    o.spec.id,
    name,
    o.rig?.plectrum?.distance,
    hybrid,
    crowded,
    level ? undefined : row.string,
  )
  const { saddle, stop = row.wire } = row
  const k = (saddle[2] - lane - stop[2]) / (saddle[2] - stop[2])
  const p = V(stop).lerp(V(saddle), T.MathUtils.clamp(k, 0.04, 0.96))
  p.y += row.radius
  return p
}
// How far round a wire a digit meets it, from the top. It has to get behind the
// wire to push it. Lying on top it could only slide off. The next string leaves
// less room on that side, and beyond the first and the last there is none.
const [beside, open] = [38 * degree, 52 * degree]
export function hook(h: Stroke) {
  const from = h.direction === 'up' ? -1 : 1
  const next = h.string + from
  return from * ((next < 1 || next > 6) && !h.hybrid ? open : beside)
}
// The way out of a wire at that angle, and the turn that takes it back to the top.
export const outward = (angle: number) =>
  vv(-Math.sin(angle), Math.cos(angle), 0)
export const upright = (angle: number) =>
  new T.Quaternion().setFromAxisAngle(vv(0, 0, 1), -angle)
// A pad gives a little where a wire is pulled into it.
export const give = (i: number, angle: number) =>
  (i ? 0.1 : 0.16) * Math.abs(Math.sin(angle))
// From the bone to the skin around it, near the tip.
const flesh = [6.4, 5.6, 5.6, 5.4, 5.2]
// How much meeting the wire from there moves the end of the bone.
export function behindWire(i: number, angle: number) {
  const by = outward(angle).sub(up).multiplyScalar(flesh[i])
  by.z += 2.9 * Math.abs(Math.sin(angle))
  return by
}
// A tip leaves from rest and gathers speed. `time` is how long the push lasts, in ms.
const leaving = (age: number, time: number) => {
  const u = Math.max(0, age) / time
  return 1 - (1 + u) * Math.exp(-u)
}
// It rolls up over the wire in the last moment of the pull, and so has some speed
// already when the wire slips out from under it. Then it is on top `slip` ms after
// it began to roll. Nothing in that is quicker than a finger can push.
const early = 2.8
const rolling = (h: Stroke, i: number) => {
  // The thumb has more to move.
  const slip = i ? 9 : 11.5
  const full = Math.abs(hook(h))
  const low = Math.cos(full)
  const high = (age: number) => low + (1 - low) * smooth((age + early) / slip)
  const height = high(h.age)
  if (h.age <= 0) return { height, angle: Math.acos(height) }
  const at = Math.acos(high(0))
  const pace = (at - Math.acos(high(-0.01))) / 0.01
  return {
    height,
    angle: at * (1 - smooth(h.age / 50)) + pace * h.age * Math.exp(-h.age / 8),
  }
}
// The way from a wire to the pad that is on it right now, turning over the top
// once the wire has gone: first off the wire, and only then across it.
export function meeting(o: Playing, strings: StringPose[], name: Digit) {
  const i = digits.indexOf(name)
  let angle = 0,
    radius = 0,
    rise = 0,
    air = 0
  const own = (o.strokes ?? []).filter(
    (h) => (h.player ?? o.rig?.plectrum?.player) === name,
  )
  for (const h of own) {
    if (h.type !== 'pluck') continue
    // It turns behind the wire on its way there, once the stroke before is over.
    const load = loadTime(h)
    const last = Math.min(
      ...own.map((q) => q.age - h.age).filter((gap) => gap > 1),
    )
    const from = Math.min(load + 80, last)
    const to = Math.min(load + 10, last / 2)
    const amount =
      h.age > 0
        ? 1 - smooth(h.age / 50)
        : 1 - smooth((-h.age - to) / (from - to))
    if (hook(h) ** 2 * amount ** 2 <= angle ** 2) continue
    angle = hook(h) * amount
    if (h.age > -early) {
      const roll = rolling(h, i)
      angle = Math.sign(hook(h)) * roll.angle
      rise = 1.15 * flesh[i] * Math.max(0, roll.height - Math.cos(angle))
    }
    radius = strings[6 - h.string].radius
    // Hurrying back over its own wire it comes higher, and drops in behind it.
    const high = 0.9 + 1.6 * smooth((190 - last) / 70)
    air = high * smooth((-h.age - load) / 12) * amount
  }
  return {
    angle,
    out: outward(angle),
    facing: upright(angle),
    // From the top of the wire to where the pad is on it, or off it. The last
    // of the way there is quick, so that it strikes.
    shift: vv(
      -(radius + air) * Math.sin(angle),
      rise - radius * (1 - Math.cos(angle)) + air * Math.cos(angle),
      0,
    ),
    press: give(i, angle),
  }
}
// The same wire as the pad draws it aside, or at the moment it slips off. If it
// was still ringing, the pulp soaks that up. The bone follows the draw alone.
export function drawnPoint(
  o: Playing,
  row: StringPose,
  name: Digit,
  h: Stroke,
  amount = 1,
  // Leave out what the fretting hand does to the string at this moment.
  open = false,
  level = h.type === 'strum',
) {
  const p = plantPoint(o, row, name, false, false, level)
  const drift =
    amount * releaseOffset(h, row, o.physics, o.rig?.plectrum?.depth, open)
  p.x += drift
  p.y -= (o.physics?.strings?.[h.string]?.polarization ?? 0.23) * drift
  return p
}
// Use both neighbours so rapid crossings remain continuous at the midpoint.
export function freeStroke(
  o: Playing,
  strings: StringPose[],
  name: Digit,
  i: number,
  ref: Vec,
  fan: ReturnType<typeof fingerEnvelope> | undefined,
  // How far a finger slides along the wires for each millimetre it curls
  // across them. A held pick sets this with the direction of the palm.
  slope = 0,
) {
  const hybrid = !fan
  const cfg = o.rig?.plectrum
  const distance = pluckPlace(o.spec.id, name, cfg?.distance, hybrid)
  const rest = vv(
    [-21, 4, 13, 22, 31][i],
    ref.y + [12.5, 10, 11, 12, 13][i],
    o.spec.scale - distance,
  )
  if (fan) {
    // Let the shorter fifth finger curl up alongside the ring finger.
    // Release the neighbouring tendons a little as a finger extends.
    rest.x += [6, -3, -3, -4, -9][i]
    rest.y += [5, -0.8, 0.45, 3.1, 12.8][i]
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
      rest.x -= 14 * fan.tuck + 7 * fan.follow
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
  // One sweep of a digit from string to string.
  const brushes = (a: Stroke, b: Stroke) =>
    (a.age - b.age < 70 || sharedSweep(a, b)) &&
    direction(a) === direction(b) &&
    (a.string - b.string) * direction(a) > 0
  function target(h: Stroke) {
    const row = strings[6 - h.string]
    if (fan && h.age <= 0 && !o.damping?.includes(h))
      return drawnPoint(o, row, name, h, drawFraction(h))
    const p = plantPoint(o, row, name, hybrid, h.crowded, h.type === 'strum')
    p.y -= row.radius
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
    recovery = [263, 201, 231, 233, 248][i]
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
      // Stagger the approach lanes until the pads settle onto their wires.
      p.z += (i ? 1.85 : -1.5) * Math.sin(Math.PI * ready)
      if (fan && i === 2)
        p.z +=
          3.9 *
          smooth(h.string - 3) *
          smooth(approach / 20) *
          smooth(1 - approach / 86)
      p.x -= direction(h) * travel * 0.56 * smooth(approach / 60)
      // A brush meets its first string at the speed of the sweep.
      const after = notes[notes.indexOf(h) + 1]
      if (h.type === 'strum' && after && brushes(h, after)) {
        // Strings that sound at the same moment are still crossed one after another.
        const pace = (target(after).x - p.x) / Math.max(4, h.age - after.age)
        p.x -= 9 * pace * Math.tanh(approach / 9)
      }
      p.y += (i ? 6.2 : 7.35) * smooth(approach / 74)
      if (i && plant && !hybrid)
        p.y += 3.1 * smooth(approach / 17) * smooth((65 - approach) / 37)
      if (plant)
        p.y += 0.48 * smooth(approach / 9) * (1 - smooth(approach / 44))
    } else {
      // Keep the escape tangent intact. Once clear, let a taut string
      // unload the joints faster than a light touch. A miss has no kick.
      const response =
        plant && h.release
          ? smooth((t - 8) / 28) * ((h.missed ? 0 : h.release.intensity) - 0.75)
          : 0
      const releaseTime = [30, 24, 27, 30, 33][i] * (1 - 0.12 * response)
      const flex = recoil(t, releaseTime * 1.85)
      p.x +=
        direction(h) *
        travel *
        Math.tanh(t / releaseTime) *
        leaving(t, i ? 1.2 : 1.7)
      p.y += (i ? 10 : 7) * force * smooth(t / (2.45 * releaseTime))
      if (i && plant && !hybrid) {
        p.y += 1.38 * force * flex * (1 + 0.42 * response)
      }
      if (plant) {
        // Carry the pad clear on the release tangent, quickly enough to keep the
        // returning wire out of the pad.
        p.y +=
          (i ? 1.45 : 2.88) * leaving(t, i ? 3 : 4.4) * (1 - smooth(t / 77))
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
      // After a pinch on neighbouring strings the two swing past each other, the
      // thumb on the neck side and the index behind it.
      if (i < 2 && !hybrid && plant) {
        const other = o.strokes?.find(
          (q) =>
            q.player === (i ? 'thumb' : 'index') &&
            Math.abs(q.age - t) < 1,
        )
        if (other) {
          const gap = (other.string - h.string) * (i ? 1 : -1)
          const past = smooth(t / 22) * smooth((132 - t) / 61)
          if (gap === 1) p.z += (i ? 6 : -4) * past
          // With one wire between them the digits still curl towards one
          // another. Ease the thumb's lateral travel as the lanes converge.
          if (!i && gap > 0) {
            const brake = smooth((3 - gap) / 2) * past
            p.x -= 5 * brake
            p.y += 1.5 * brake
          }
        }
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
    // It slips off the wire first and swings back along it next.
    const along = fan && t > 0 ? smooth(t / 20) : 1
    p.z += along * slope * T.MathUtils.clamp(p.x - target(h).x, -14, 14)
    return { p: p.lerp(rest, 1 - u), u }
  }
  let pos = last || next ? arc((last ?? next)!) : { p: rest, u: 0 }
  if (last && next) {
    const span = last.age - next.age,
      phase = last.age / span
    if (brushes(last, next)) {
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
    if (i === 2) tip.x += 3.7 * smooth((-ref.x - 6) / 12) * pos.u
    if (i === 3)
      tip.x +=
        2.4 * smooth((across - 0.4) / 0.6) * smooth((-ref.x - 5) / 14) * pos.u
    const airborne = smooth(
      Math.min(Math.abs(last?.age ?? 150), Math.abs(next?.age ?? 150)) / 56,
    )
    const gap = 0.35 + [0, 0, 12.45, 20.45, 25.45][i] * airborne
    const correction = Math.max(0, ref.x + gap - tip.x)
    tip.x += correction
    tip.z += Math.min(7, correction * 0.4)
    tip.y += Math.min(6, correction * 0.24)
    // Ease off the wire on the musical clock. Basing this weight on
    // lateral clearance makes a crossing snap the finger back into the palm.
    // The pad settles before it draws the wire.
    const until = next ? Math.max(0, -next.age - loadTime(next)) + 6 : 150
    const elapsed = Math.min(Math.abs(last?.age ?? 150), until)
    pos.u *= 1 - smooth((elapsed - 8) / 130)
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
    const sweep = last && next && brushes(last, next)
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
  return { tip, surface, weight: contact, near: pos.u }
}
