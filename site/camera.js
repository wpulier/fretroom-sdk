// Where the camera stands that watches the player. A pure function of the time, the size
// of the stage and what somebody has turned or zoomed, so that a paused song, a jump and
// a film all show the same picture.

// How each view stands: round the neck, and along it.
export const angles = {
  front: [0.05, 0.08],
  own: [-0.62, -0.16],
  fret: [-0.68, -0.36],
  pick: [-0.38, -0.75],
  // Close to the picking thumb, and the strings from their end.
  thumb: [0.14, -0.88],
  side: [0.11, -1.09],
}
// How far the knuckles may be from the middle before a finger comes near the edge of the
// picture, in millimetres. The lens looks along the neck a little, so what lies nearer to
// it leaves the picture sooner, and the hand, which stands above the neck, leans out
// further. Seen from the end of the neck a hand that moves only grows, and must not come
// up to the lens. In a view that somebody has turned the neck runs across the picture at
// a slant, `roll`, and can leave it at the top as well.
function roomFor(width, height, zoom, [, tilt], roll) {
  const high = Math.max((172 * height) / width, 81) / zoom / 2,
    away = high / Math.tan(Math.PI / 10),
    across = Math.abs(Math.cos(roll)),
    down = Math.abs(Math.sin(roll)),
    out = 55,
    edge = Math.min(
      Math.max(0, (0.9 * high * width) / height - out * down) /
        Math.max(across, 1e-6),
      // Close up the hand is higher than the picture, whatever the camera does.
      Math.max(0.25 * high, 0.9 * high - out * across) / Math.max(down, 1e-6),
    ),
    lean = Math.abs(Math.sin(tilt)),
    hand = 56 + 35 * lean
  const side = edge / (Math.cos(tilt) + (edge / away) * lean)
  return Math.max(16, Math.min(side, (0.35 * away) / lean) - hand)
}
/**
 * `way` is the path of the fretting hand from `handPath`. `tilt` leans a view for good,
 * and `turn` is how far up and to the right somebody has moved the lens.
 */
export function camera(
  { width, height },
  { view, tilt = [0, 0], turn = [0, 0], zoom, kind },
  way,
  time,
) {
  const narrow = width / height < 1.15
  // On a phone, look past the player's own chest to the strings.
  const phone = width < 620
  const bridge = kind === 'electric' ? 557 : 517
  const { target, roll, ...first } = {
    front: {
      target: [0, 6, narrow ? 318 : 282],
      roll: Math.PI,
      // On a split stage keep distant fret markers readable. Return to
      // the wider framing gradually as the guitar gets more room.
      zoom: narrow ? 0.235 : Math.max(0.215, Math.min(0.24, 0.33 - width / 10000)),
    },
    own: {
      target: phone ? [44, 6, 304] : [0, 6, 322],
      roll: 0,
      zoom: 0.2,
    },
    fret: {
      target: [11, 14, 90],
      roll: 0,
      zoom: narrow ? 0.8 : 0.62,
    },
    pick: {
      target: [12, 22, bridge - 2],
      roll: Math.PI - 0.16,
      zoom: narrow ? 0.6 : 0.52,
    },
    thumb: {
      target: [-10, 15, bridge - 21],
      roll: Math.PI - 0.26,
      zoom: narrow ? 1.07 : 0.9,
    },
    side: {
      target: [6, 26, bridge + 6],
      roll: Math.PI - 0.31,
      zoom: 0.58,
    },
  }[view]
  const orbit = angles[view].map((a, i) => a + tilt[i])
  const seen = turned({ orbit, roll }, turn)
  first.zoom *= zoom
  if (view === 'fret') {
    // The picture is wide. Where the neck runs up through it, step back to see the hand.
    const slant = Math.abs(Math.sin(seen.roll) - Math.sin(roll))
    first.zoom *= 1 - 0.6 * slant
  }
  if (view === 'fret' && way) {
    target[2] = way(
      time,
      roomFor(width, height, first.zoom, seen.orbit, seen.roll),
    )
    // Keep the same pan while the hand crosses the neck. The extra room
    // comes from the lens, so it can't feed back into the pan on a seek.
    if (way.span) {
      const widthAtRest =
        Math.max(172, (81 * width) / height) / (narrow ? 0.8 : 0.62)
      first.zoom *= widthAtRest / way.span(time, widthAtRest)
    }
  }
  if (view === 'front') {
    // From the end of the guitar its body comes close to the lens. Step back from it.
    const near = Math.max(0, Math.sin(seen.orbit[1]) - Math.sin(orbit[1]))
    target[2] += 150 * near
    first.zoom *= 1 - 0.34 * near
  }
  // The guitar sees no further than this.
  first.zoom = Math.max(0.08, first.zoom)
  return {
    ...first,
    ...seen,
    target,
    range: [4, 9],
    horizontal: true,
    whole: false,
    light: 0.16,
  }
}
// A new score, edit or fingering produces a new cue list. Cache only
// facts about that list. Live shots, zoom and the player's view can
// change on any frame, even while the score is paused.
const cameras = new WeakMap()
export function scoreCamera(cues) {
  let framing = cameras.get(cues)
  if (!framing) {
    let diagram
    framing = {
      cued: cues.some((c) => c.set?.camera),
      get neck() {
        return (diagram ??= neck(cues))
      },
    }
    cameras.set(cues, framing)
  }
  return framing
}

/** The neck as a diagram shows it, from the lowest fret that a piece uses to the highest. */
export function neck(cues) {
  const used = cues.flatMap(({ set = {} }) =>
    [
      ...(set.frets ?? []),
      ...Object.values(set.slides ?? {}),
      ...(set.markers ?? []).map((m) => m.fret),
    ].filter((fret) => fret !== null),
  )
  const low = used.length ? Math.min(...used) : 1,
    high = used.length ? Math.max(...used) : 4
  return {
    // Limit the padding to the acoustic neck, never the written electric frets.
    range: [
      Math.max(0, low - 1),
      high >= 20 ? high : Math.min(20, Math.max(high + 1, low + 4)),
    ],
    horizontal: true,
    whole: false,
    target: null,
    orbit: [0.3, 0.09],
    roll: 0,
    zoom: 1,
    light: 0,
  }
}

/* From one view to the next. However a view is written, the lens stands somewhere, looks at
   something and sees so many millimetres from top to bottom. */
function stands({ width, height }, view, scale) {
  const { range, horizontal, whole, target, orbit, roll, zoom, light } = {
    zoom: 1,
    roll: 0,
    light: 0,
    ...view,
  }
  const fret = (n) => scale * (1 - 2 ** (-n / 12))
  const from = fret(range[0] - 1),
    to = fret(range[1])
  const [long, wide] = whole ? [1100, 428] : [(to - from) * 1.085, 81]
  const flat = height / width
  return {
    span:
      Math.max(
        horizontal ? long * flat : long,
        horizontal ? wide : wide * flat,
      ) / zoom,
    target: whole ? [0, 0, 328] : (target ?? [0, 0, (from + to) / 2]),
    orbit: orbit ?? [0, 0],
    // A neck that stands up is one that lies, turned by a quarter.
    roll: roll + (horizontal ? 0 : Math.PI / 2),
    light,
  }
}

const handRadius = 74
// Keep Fretboard orthographic. The range still describes the frets to draw
// (also in 2D), so move the target in millimetres, never in whole frets.
export function trackedNeck(size, view, scale, way, time) {
  const { width, height } = size
  if (!width || !height) return view
  const aspect = width / height
  const full = stands(size, { ...view, zoom: 1 }, scale).span * aspect
  // About six frets near the nut, with room across all six strings on
  // short stages. Keep the original crop when the piece already fits.
  // At the 0.5× zoom limit even a run to fret 22 must fit in one shot.
  const rest = Math.max(230, 81 * aspect, full / 2)
  const widthAtRest = Math.min(full, rest) / view.zoom
  // Once zoomed out far enough, centre the whole piece at the user's zoom.
  if (widthAtRest >= full - 0.01) return { ...view, zoom: full / widthAtRest }
  const room = Math.max(16, 0.45 * widthAtRest - handRadius)
  const z = way(time, room)
  const span = way.span?.(time, widthAtRest) ?? widthAtRest
  return {
    ...view,
    target: [0, 0, z],
    zoom: between(full / span, 0.08, 6),
  }
}

/** Where the lens is on its way from one view to another, with `t` from 0 to 1. */
export function onTheWay(size, before, after, t, scale) {
  const a = stands(size, before, scale),
    b = stands(size, after, scale)
  const mix = (x, y) => x + (y - x) * t
  const mixed = (key) => a[key].map((x, i) => mix(x, b[key][i]))
  const round = 2 * Math.PI,
    // The shorter way round.
    turn = ((((b.roll - a.roll + Math.PI) % round) + round) % round) - Math.PI
  const plain = { range: [4, 9], horizontal: true, whole: false }
  // A guitar that turns round needs room for its neck.
  const away = (Math.sin(Math.PI * t) ** 2 * Math.abs(turn)) / Math.PI,
    straight = a.span * (b.span / a.span) ** t,
    span = straight * Math.max(1, 1000 / straight) ** away
  return {
    ...plain,
    target: mixed('target'),
    orbit: mixed('orbit'),
    roll: a.roll + turn * t,
    zoom: between(stands(size, plain, scale).span / span, 0.08, 6),
    light: mix(a.light, b.light),
  }
}

/* Turning a view by hand. The two angles of an orbit go round the neck and along it, so
   turning one after the other would tip the room over. This goes round the player and up
   or down instead, and the floor stays level. */

// Up in the room. The player sits upright, and the treble strings are the lower ones.
const up = [-1, 0, 0]
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
const cross = ([a, b, c], [x, y, z]) => [
  b * z - c * y,
  c * x - a * z,
  a * y - b * x,
]
// `v` turned round `axis`.
function spin(v, axis, angle) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)],
    side = cross(axis, v),
    along = dot(axis, v) * (1 - c)
  return v.map((x, i) => x * c + side[i] * s + axis[i] * along)
}
// Which way the lens lies from what it looks at, and which way is up in the picture.
function pose({ orbit: [round, along], roll }) {
  const lens = [
    Math.sin(round) * Math.cos(along),
    Math.cos(round) * Math.cos(along),
    Math.sin(along),
  ]
  const top = [Math.cos(round), -Math.sin(round), 0]
  // Seen by the player the picture stands on its head in the room.
  return { lens, top: spin(top, lens, roll) }
}
const between = (x, low, high) => Math.max(low, Math.min(high, x))
const facing = (top) => (dot(top, up) < 0 ? -1 : 1)
/** How far the lens may go up and to the right from a shot: never behind the player. */
export function reach(shot, [higher, right]) {
  const { lens, top } = pose(shot),
    way = facing(top)
  const height = Math.asin(dot(lens, up)),
    side = Math.atan2(lens[2], lens[1])
  // From higher up one would look into the collar.
  const highest = Math.max(0.55, height + 0.2)
  return [
    way * (between(height + way * higher, -0.3, highest) - height),
    way * (side - between(side - way * right, -1.2, 1.2)),
  ]
}
/** The same shot with the lens moved up and to the right in the picture, in radians. */
export function turned(shot, [higher, right]) {
  if (!higher && !right) return shot
  const { lens, top } = pose(shot)
  const over = cross(top, lens),
    level = facing(top) * right
  const move = (v) => spin(spin(v, over, -higher), up, level)
  const to = move(lens),
    head = move(top)
  const round = Math.atan2(to[0], to[1]),
    along = Math.asin(between(to[2], -1, 1))
  const plain = [Math.cos(round), -Math.sin(round), 0]
  return {
    ...shot,
    orbit: [round, along],
    roll: Math.atan2(dot(cross(plain, head), to), dot(plain, head)),
  }
}

// The camera and palm both start a long reach on the release into
// open strings. A written zero can also be a muted stroke. Leave the
// hand in place to damp it even though there is no stopped pitch.
export function openShift(gap, distance, actions = []) {
  if (
    actions.some(
      (a) =>
        a.type === 'dead' ||
        a.type === 'mute' ||
        (a.type === 'strum' &&
          Object.values(a.articulations ?? {}).includes('dead')),
    )
  )
    return 0
  const ramp = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v))
  // Leave short gaps and reaches within a palm width at their usual pace.
  return ramp((gap - 540) / 360) * ramp((distance - 86) / 42)
}
// How far beyond the middle of the knuckles each finger's fret lies, in every grip here.
const beside = [0, -24, 18, 30, 48]
// The pan is eased over more than a second. A position change can take
// only a fraction of that, especially across the end of a loop. Leave one
// hand's radius (including perspective) beyond either end of a long move.
function framing(grips, duration) {
  const shifts = []
  let previous = grips.at(-1)
  for (const grip of grips) {
    const travel = Math.abs(grip.z - previous.z)
    previous = grip
    if (travel <= 120) continue
    const t = Math.min(1, (travel - 120) / 48)
    shifts.push({
      at: grip === grips[0] ? 0 : grip.at - 120,
      span: travel + 2 * handRadius,
      amount: t * t * (3 - 2 * t),
    })
  }
  if (!shifts.length) return
  // Blend toward wider views last. Choosing the larger of two zoom curves
  // directly would reverse the lens abruptly where those curves meet.
  shifts.sort((a, b) => a.span - b.span)
  return (time, width) => {
    time %= duration
    for (const shift of shifts) {
      if (shift.span <= width) continue
      const delta = Math.abs((time - shift.at) % duration)
      const away = Math.min(delta, duration - delta)
      if (away >= 2000) continue
      // Hold through the release and landing, and ease on either side.
      const t = Math.min(1, (2000 - away) / 1600)
      width += (shift.span - width) * shift.amount * t * t * (3 - 2 * t)
    }
    return width
  }
}
/**
 * A path along the neck for a camera that watches the fretting hand, in millimetres from
 * the nut. The knuckles may be up to `room` away from where it looks. While they are, it
 * stands still, and otherwise it goes no further than it must: of all paths that keep the
 * hand in sight it is the shortest, like a string pulled tight. The notes are known
 * beforehand, so it sets off early and drifts. Round and round it ends where it began.
 */
export function handPath(cues, duration, scale, { overhead = false } = {}) {
  let state = { frets: [], fingers: {}, slides: {} }
  const grips = []
  let release
  for (const { at, set, actions = [] } of cues) {
    if (at >= duration) break
    // As in patchState, changing the frets ends the previous slide.
    if (set?.frets) state = { frets: [], slides: {}, fingers: {} }
    state = { ...state, ...set }
    const held = state.frets.flatMap((fret, i) => {
      const stopped = state.slides?.[6 - i] ?? fret
      if (!stopped) return []
      // From directly above, follow the centre of the fret instead of
      // estimating where the knuckles sit behind each fingertip.
      if (overhead) return scale * (1 - 2 ** (-(stopped - 0.5) / 12))
      return (
        scale * (1 - 2 ** (-stopped / 12)) -
        (beside[state.fingers?.[6 - i]] ?? 18)
      )
    })
    const last = grips.at(-1)
    if (!held.length) {
      if (last && !release) release = { at, actions }
      continue
    }
    let z
    if (overhead) {
      const far = Math.max(...held)
      z = (Math.min(...held) + far) / 2
      // Include the nut in open chords. A distant open bass should
      // never drag the fretting hand more than a fret off centre.
      if (state.frets.includes(0)) z = Math.max(z - 36, far / 2)
    } else z = held.reduce((a, b) => a + b, 0) / held.length
    // With an open passage, follow the movement into the new position
    // even if no stopped note will sound there for another beat or two.
    let arrival = at
    if (last && release) {
      const gap = at - release.at
      const early = openShift(gap, Math.abs(last.z - z), release.actions)
      // A camera gate leads the grip by 240 ms. Place its end just
      // past the release so the drift straddles the lift and swing.
      arrival -= early * Math.max(0, gap - 80)
    }
    release = undefined
    if (z === last?.z) continue
    if (last?.at === arrival) last.z = z
    else grips.push({ at: arrival, z })
  }
  if (!grips.length) return () => 80
  // During an open introduction the hand can already be at the first
  // grip. Centre the 240 ms pan across the loop boundary, favouring the
  // nut end a little because it is closer to the player-side camera.
  const across = grips[0].z - grips.at(-1).z
  if (Math.abs(across) > 120)
    grips[0].at = Math.min(grips[1].at / 2, 120 + between(across / 4, -60, 60))
  const places = grips.map(({ z }) => z),
    low = Math.min(...places),
    high = Math.max(...places),
    first = places.indexOf(high),
    count = grips.length
  // From the hold nearest the bridge once round to the same place. There the string
  // touches the edge of its room, however wide that is. A hand leaves for the next
  // grip a quarter of a second before its notes.
  const comes = (i) => grips[i % count].at + Math.floor(i / count) * duration
  const holds = []
  for (let i = first; i < first + count; i++) {
    const { z } = grips[i % count],
      leaves = comes(i + 1) - 240
    holds.push({ at: comes(i), z })
    if (leaves > comes(i)) holds.push({ at: leaves, z })
  }
  let width, knots
  function pull(room) {
    width = room
    const end = high - room
    knots = [{ at: holds[0].at, z: end }]
    const gates = [
      ...holds.map(({ at, z }) => ({ at, from: z - room, to: z + room })),
      { at: holds[0].at + duration, from: end, to: end },
    ]
    // Look on from the last bend for as long as one straight line passes every gate.
    for (let bend = 0; bend < gates.length - 1; ) {
      const { at, z } = knots.at(-1)
      let below = { slope: -Infinity },
        above = { slope: Infinity },
        next
      for (let i = bend + 1; i < gates.length && !next; i++) {
        const far = gates[i].at - at
        const least = (gates[i].from - z) / far,
          most = (gates[i].to - z) / far
        if (least > above.slope) next = above
        else if (most < below.slope) next = below
        else {
          if (most <= above.slope) above = { slope: most, i, z: gates[i].to }
          if (least >= below.slope)
            below = { slope: least, i, z: gates[i].from }
        }
      }
      next ??= below
      knots.push({ at: gates[next.i].at, z: next.z })
      bend = next.i
    }
  }
  const line = (time) => {
    const past = (time - knots[0].at) % duration
    const t = knots[0].at + (past < 0 ? past + duration : past)
    // Each sample through the easing window needs the segment containing
    // its own time. A seek can land anywhere in a long piece.
    let lo = 0,
      hi = knots.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1
      if (knots[mid].at <= t) lo = mid
      else hi = mid
    }
    const a = knots[lo],
      b = knots[hi]
    return a.z + ((b.z - a.z) * (t - a.at)) / (b.at - a.at)
  }
  const path = (time, room = 16) => {
    if (high - low <= 2 * room) return (low + high) / 2
    if (room !== width) pull(room)
    time %= duration
    // It gathers way and slows down over a second or so.
    const ease = 600
    let sum = 0,
      all = 0
    for (let i = -16; i <= 16; i++) {
      const weight = (1 - (i / 17) ** 2) ** 2
      sum += weight * line(time + (i / 17) * ease)
      all += weight
    }
    return sum / all
  }
  path.span = framing(grips, duration)
  return path
}

// A fixed shot covers the longest consecutive run of grips that fits the
// lens. Build a new cut list only when the available room changes. The
// position is independent of the order in which frames are requested.
export function steadyHand(cues, duration, scale) {
  const positions = []
  let frets = [], fingers = {}, slides = {}, release
  for (const { at, set = {}, actions } of cues) {
    if (at >= duration) break
    if (set.frets) {
      frets = set.frets
      fingers = slides = {}
    }
    fingers = set.fingers ?? fingers
    slides = set.slides ?? slides
    const centers = frets.flatMap((f, i) => {
      const fret = slides[6 - i] ?? f
      return fret ? [scale * (1 - 2 ** (-fret / 12)) -
        (beside[fingers[6 - i]] ?? 18)] : []
    })
    const prev = positions.at(-1)
    if (!centers.length) {
      if (prev) release ??= { at, actions }
      continue
    }
    const z = centers.reduce((a, b) => a + b) / centers.length
    // Centre the cut in the movement, including a shift during open bass.
    const gap = release ? at - release.at : 0
    const early = release ? openShift(gap, Math.abs(z - prev.z), release.actions) : 0
    const start = prev ? Math.max(prev.at, at - 240 - early * Math.max(0, gap - 240)) : 0
    release = undefined
    if (prev?.z !== z) positions.push({ at, start, z })
  }
  if (!positions.length) return () => 80
  let room, shots
  return (time, radius) => {
    if (room !== radius) {
      room = radius
      shots = []
      for (let i = 0; i < positions.length;) {
        const first = positions[i++]
        let low = first.z, high = low
        while (i < positions.length) {
          const { z } = positions[i]
          if (Math.max(high, z) - Math.min(low, z) > 2 * room) break
          low = Math.min(low, z)
          high = Math.max(high, z)
          i++
        }
        shots.push({ at: shots.length ? first.start + Math.min(120, (first.at - first.start) / 2) : 0,
          z: (low + high) / 2 })
      }
    }
    let lo = 0, hi = shots.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1
      if (shots[mid].at <= time) lo = mid
      else hi = mid
    }
    return shots[lo].z
  }
}
