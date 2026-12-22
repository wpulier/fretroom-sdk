import * as T from 'three/webgpu'
import { padLoad } from '../touch.ts'
import { armPose } from '../posture.ts'
import { type Point } from '../music.ts'
import {
  digits,
  smooth,
  loadTime,
  type Playing,
  type HandReport,
  type Digit,
} from '../performance.ts'
import {
  V,
  vv,
  pt,
  degree,
  unit,
  up,
  across,
  rotation,
  type Vec,
  axes,
  transform,
  lengths,
  solve,
  curlDirection,
  fingerArc,
  chainPose,
  type Pose,
} from './math.ts'
import { bind, frettingData, padHeight } from './bind.ts'
import { type Grip } from './fretting-grip.ts'
import {
  type AttackPose,
  recoil,
  restingDigit,
  wristTurn,
  useArch,
  bladeRotation,
  stringsBend,
} from './picking-stroke.ts'
import { fingerEnvelope, freeStroke } from './fingerstyle.ts'
import { anatomy } from './picking-bind.ts'
import { holdPick } from './pick-arch.ts'

export function poseHand(
  o: Playing,
  right: boolean,
  contact: Map<Digit, Grip>,
  pick: AttackPose,
  palmRoll = 0,
  loadSource = o,
): Pose {
  const { rest } = bind(right)
  const { wrist } = right ? anatomy() : frettingData()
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
      ? holdPick(
          pick.point,
          bladeRotation(o, pick),
          o.rig?.plectrum?.openness,
          !!o.rig?.plectrum?.rotation,
        )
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
  let cupReach = 0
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
            ? smooth((fan?.carry ?? 0) / 1.7)
            : 0
    if (h.player === 'ring' && h.string === 1)
      cupReach = Math.max(cupReach, smooth(1 - (Math.abs(h.age) - 48) / 141))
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
      // On a solo index stroke across the treble strings, move the palm
      // with the finger. Stretching the last joint alone leaves the pad
      // short of the loaded wire. Keep authored placement and pinches intact.
      const freeIndex =
        !hand.offset && !hand.rotation && !hand.wrist && !hand.fingers?.index
          ? Math.min(1.6, fan.opening) *
            (1 - fan.thumbReach * smooth(fan.opening - 1)) *
            (1 - stopLoad)
          : 0
      center.x += 8 * freeIndex
      center.y -= 3.6 * freeIndex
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
    // Cup the mobile knuckles on a high-string reach. Keep the
    // wrist stable through a repeated arpeggio.
    if (
      fan &&
      cupReach &&
      i >= 2 &&
      !hand.origin &&
      !hand.wrist &&
      !cfg.target &&
      !cfg.joints
    ) {
      const amount = [0, 0, 0.32, 1, 0.7][i] * cupReach * resting
      m.x += 4.48 * amount
      m.y -= 5.55 * amount
    }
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
      const pinch =
        fan.thumbReach *
        Math.min(1, fan.opening) *
        (1 - smooth(fan.opening - 1))
      m.x -= 8 * pinch
      m.y += 3.6 * pinch
      const oppose = smooth((fan.bassCrossing - 0.38) / 0.39)
      const trebleReach = smooth(fan.carry / 0.45)
      m.x +=
        (15.5 - Math.max(2.9 * oppose, 3.8 * trebleReach) - 10.5 * fan.drive) *
        resting
      m.z -=
        (4.1 * oppose + 12 * fan.drive * oppose) * resting + 8.5 * trebleReach
      const glide = smooth(-fan.x / 5) * fan.thumbReach
      m.z -= 5.2 * glide + 3.7 * smooth((fan.x + 3) / 8) * fan.thumbReach
      m.x += 1.4 * glide + 2.8 * fan.drive
      m.z -= fan.drive * 1.7 + 6 * stopLoad
      m.x +=
        7 *
        (1 - resting) *
        fan.thumbReach *
        smooth(Math.abs(fan.x) / 3) *
        (1 - fan.indexReach) *
        fan.middleReach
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
        if (i === 2) elbow.z -= 0.1 * fan.span
        if (i === 1)
          elbow.z += 0.23 * fan.thumbReach * (1 - smooth(fan.opening))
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
          [22, 59, 30, 5.5],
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
            spread:
              fanAngle +
              (passive?.spread ?? 0) -
              (i === 1 ? 7 * (1 - resting) : 0),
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
        // Gather the free fingers during a thumb brush so the hand
        // passes inside the pickup selector instead of catching it.
        aim.x -= 13 * fan.follow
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
    // Clear the raised electric volume knob with the free little
    // finger. Pivot at the knuckle rather than shortening the links.
    if (
      right &&
      isPick &&
      i === 4 &&
      o.spec.id === 'electric' &&
      !cfg.joints &&
      !cfg.target
    ) {
      const tip = path[3]
      const lift =
        smooth((34 - tip.y) / 15) *
        smooth((tip.x - 34) / 20) *
        smooth((tip.z - 578) / 24)
      if (lift) {
        const axis = unit(path[3].clone().sub(path[0]).cross(up))
        for (let j = 1; j < 4; j++)
          path[j]
            .sub(path[0])
            .applyAxisAngle(axis, 0.27 * lift)
            .add(path[0])
      }
    }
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
      const release = fan
        ? (o.strokes ?? []).reduce(
            (r, h) =>
              h.player === name
                ? Math.max(r, smooth(h.age / 45) * smooth((170 - h.age) / 70))
                : r,
            0,
          )
        : 0
      const air = Math.max(
        fan ? smooth((0.995 - weight) / 0.28) : smooth((0.96 - weight) / 0.55),
        release * smooth((0.999 - weight) / 0.15),
      )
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
        // Fan the free fingers only as far as needed to recover a
        // finger's width at the middle and distal joints.
        if (fan && i >= 2 && !cfg.target) {
          const neighbor = report.fingers[digits[i - 1]]
          let arc = i === 3 ? 0.16 * fan.follow : 0
          for (let j = 2; j <= 3; j++) {
            const p = path[j],
              prev = neighbor[j]
            const side = Math.hypot(p.x - prev[0], p.y - prev[1])
            const radius = j === 2 ? 19 : 18
            const need =
              radius - Math.hypot(side, p.z - prev[2]) + (i === 3 ? 2 : 0)
            arc = Math.max(arc, need / Math.max(32, p.distanceTo(m)))
          }
          if (arc > 0) {
            const axis = unit(
              path[2]
                .clone()
                .sub(m)
                .cross(vv(0, 0, 1)),
            )
            for (let j = 1; j < 4; j++)
              path[j]
                .sub(m)
                .applyAxisAngle(
                  axis,
                  Math.min(0.19, arc) *
                    (i === 3 ? smooth((0.999 - weight) / 0.11) : air),
                )
                .add(m)
          }
        }
      }
    }
    // On the outer edge of a broad sweep lift the middle finger over
    // the selector. Rotate all links together and preserve the grip.
    if (
      right &&
      (!isPick || !pick.hybrid || weight < 0.4) &&
      i === 2 &&
      o.spec.id === 'electric' &&
      passive &&
      !cfg.offset &&
      !cfg.lift &&
      cfg.spread === undefined
    ) {
      const end = path[3]
      const clearance =
        smooth((end.x - 43) / 15) *
        smooth((38 - end.y) / 10) *
        smooth((33 - Math.abs(end.z - 559)) / 13)
      if (clearance > 0) {
        const axis = unit(end.clone().sub(path[0]).cross(up))
        for (let j = 1; j < 4; j++)
          path[j]
            .sub(path[0])
            .applyAxisAngle(axis, (isPick ? 0.21 : 0.46) * clearance)
            .add(path[0])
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
        for (let k = i ? 0 : 2; k !== j; ) {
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
    let fit = !right
      ? smooth((weight - 0.925) / 0.075)
      : smooth((weight - 0.6) / 0.4)
    if (right && fit > 0 && !stopLoad) {
      // Fade the vertical surface correction before the ray grazes an
      // edge. Keep full weight throughout the loaded part of a stroke.
      let support = 0
      for (const h of o.strokes ?? []) {
        if ((h.player ?? o.rig?.plectrum?.player) !== name) continue
        if (h.type === 'strum') {
          support = 1
          break
        }
        const since = Math.max(
          0,
          h.age,
          -h.age - (!pick.hybrid && i > 0 ? 35 : loadTime(h)),
        )
        const coast = pick.hybrid ? 9 : i ? 29 : 31
        support = Math.max(support, smooth(1 - since / coast))
      }
      fit *= support
    }
    if (
      surface &&
      fit > 0 &&
      !cfg.target &&
      !cfg.curl &&
      !cfg.joints &&
      !cfg.offset &&
      !cfg.spread
    ) {
      const beforeFit = path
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
      // Preserve the already animated rest pose as surface fitting
      // engages. Interpolate directions and retain every bone length.
      if (right && path !== beforeFit && fit < 1) {
        const next = [beforeFit[0]]
        for (let j = 1; j < 4; j++) {
          const segment = beforeFit[j]
            .clone()
            .sub(beforeFit[j - 1])
            .lerp(path[j].clone().sub(path[j - 1]), fit)
          next.push(next[j - 1].clone().add(segment.setLength(lens[j - 1])))
        }
        path = next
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
