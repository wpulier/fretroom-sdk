// Where the camera of the Songs page stands. A pure function of the time, the size of
// the stage and what somebody has turned or zoomed, so that a paused song, a jump and
// a film all show the same picture.

// How each view stands: round the neck, and along it. Turning it further never goes
// past what the guitar can show.
export const angles = {
  front: [0.05, 0.08],
  own: [-0.62, -0.16],
  fret: [-0.68, -0.36],
  pick: [-0.38, -0.75],
}
export const within = (tilt) => Math.max(-1.42, Math.min(1.42, tilt))
// How far the knuckles may be from the middle before a finger comes near the edge of the
// picture, in millimetres. The lens looks along the neck a little, so what lies nearer to
// it leaves the picture sooner, and the hand, which stands above the neck, leans out
// further. Seen from the end of the neck a hand that moves only grows, and must not come
// up to the lens.
function roomFor(width, height, zoom, tilt) {
  const high = Math.max((172 * height) / width, 81) / zoom / 2,
    away = high / Math.tan(Math.PI / 10),
    edge = (0.9 * high * width) / height,
    lean = Math.abs(Math.sin(tilt)),
    hand = 56 + 35 * lean
  const side = edge / (Math.cos(tilt) + (edge / away) * lean)
  return Math.max(16, Math.min(side, (0.35 * away) / lean) - hand)
}
/** `way` is the path of the fretting hand from `handPath`. */
export function camera(
  { width, height },
  { view, turn, zoom, kind },
  way,
  time,
) {
  const narrow = width / height < 1.15
  // On a phone, look past the player's own chest to the strings.
  const phone = width < 620
  const bridge = kind === 'electric' ? 557 : 517
  const shot = {
    front: {
      target: [0, 6, narrow ? 318 : 282],
      roll: Math.PI,
      zoom: narrow ? 0.235 : 0.215,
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
  }[view]
  const orbit = [angles[view][0] + turn[0], within(angles[view][1] + turn[1])]
  shot.zoom *= zoom
  if (view === 'fret' && way)
    shot.target[2] = way(time, roomFor(width, height, shot.zoom, orbit[1]))
  return {
    ...shot,
    orbit,
    range: [4, 9],
    horizontal: true,
    light: 0.16,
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
