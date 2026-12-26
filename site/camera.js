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
