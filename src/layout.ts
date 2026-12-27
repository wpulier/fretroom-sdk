type Location = { x: number; y: number; r: number }
type XY = readonly [number, number]
const gap = 1.5

/**
 * Where the badge of a note goes. It stays on its own string and in its own fret, so that
 * nobody has to ask what it belongs to. Where the strings are too close together for
 * badges side by side, those of neighbors take turns along the string. `at` gives the
 * place of a fret on the string on the screen, and `beside` the same on the next string.
 */
export function seat(
  at: (fret: number) => XY,
  beside: (fret: number) => XY,
  string: number,
  fret: number,
  open: number,
) {
  const [x, y] = at(fret),
    [toX, toY] = at(fret + 0.5),
    [fromX, fromY] = fret > open ? at(fret - 0.5) : [x, y]
  const length = Math.hypot(toX - fromX, toY - fromY) || 1,
    ux = (toX - fromX) / length,
    uy = (toY - fromY) / length
  const [nextX, nextY] = beside(fret)
  const apart = Math.abs((nextX - x) * uy - (nextY - y) * ux)
  // Every other string has twice the room.
  const r = Math.min(
    20,
    Math.max(6, Math.min(10, apart - gap / 2), 0.425 * apart),
  )
  const step = Math.sqrt(Math.max(0, (2 * r + gap) ** 2 - apart ** 2))
  const first = string % 2 === 0,
    most = 0.5 * length
  // An open string has its badge behind the nut, where chord diagrams have it.
  const along =
    fret > open
      ? (first ? -1 : 1) * Math.min(step / 2, 0.9 * most)
      : -(r + 3 + (first ? 0 : step))
  return {
    x: x + along * ux,
    y: y + along * uy,
    r,
    string,
    fret,
    /** How far it is to the next string, and how long the fret is. */
    apart,
    length,
    /** Which way the string goes on the screen, toward the bridge. */
    ux,
    uy,
    along,
    /** How far it may go to either side, which only one in a fret does. */
    most: fret > open ? most : 0,
  }
}
export type Seat = ReturnType<typeof seat>

/** Moves those badges apart along their strings that still cover each other. */
export function settle(seats: Seat[]) {
  const slide = (p: Seat, by: number) => {
    const to = Math.max(-p.most, Math.min(p.most, p.along + by))
    p.x += (to - p.along) * p.ux
    p.y += (to - p.along) * p.uy
    p.along = to
  }
  for (let round = 0; round < 12; round++) {
    let calm = true
    for (const [i, a] of seats.entries())
      for (const b of seats.slice(i + 1)) {
        if (a.string === b.string || !(a.most || b.most)) continue
        const dx = b.x - a.x,
          dy = b.y - a.y,
          need = a.r + b.r + gap
        if (dx * dx + dy * dy >= need * need - 0.5) continue
        const along = dx * a.ux + dy * a.uy,
          across = dx * a.uy - dy * a.ux
        // The one on the higher fret goes toward the bridge.
        const way = Math.sign(b.fret - a.fret || along || a.string - b.string)
        const by = Math.sqrt(need * need - across * across) - way * along
        if (!(by > 0)) continue
        slide(a, (-way * by) / 2)
        slide(b, (way * by) / 2)
        calm = false
      }
    if (calm) return
  }
}

/** On which side of a badge a strip of this size has room, if on any. */
export function beside(
  p: Seat,
  width: number,
  height: number,
  seats: Seat[],
  strips: { x: number; y: number; width: number; height: number }[],
) {
  // Text runs across, and so must the string.
  if (Math.abs(p.ux) < 0.7) return
  const [near, far] = [-Math.sign(p.ux), Math.sign(p.ux)]
  for (const side of p.string % 2 && p.most ? [far, near] : [near, far]) {
    const box = {
      x: side < 0 ? p.x - width : p.x,
      y: p.y - height / 2,
      width,
      height,
    }
    const free =
      seats.every((q) => {
        if (q === p) return true
        const dx = q.x - Math.max(box.x, Math.min(box.x + width, q.x)),
          dy = q.y - Math.max(box.y, Math.min(box.y + height, q.y))
        return Math.hypot(dx, dy) > q.r - 1.5
      }) &&
      strips.every(
        (q) =>
          q.x > box.x + width ||
          q.x + q.width < box.x ||
          q.y > box.y + height - 1 ||
          q.y + q.height < box.y + 1,
      )
    if (free) return { ...box, side }
  }
}

export function labels(width: number, height: number) {
  const placed: Location[] = []
  const inset = 2
  function fit(x: number, y: number, r: number) {
    return (
      x >= r + inset &&
      x <= width - r - inset &&
      y >= r + inset &&
      y <= height - r - inset &&
      placed.every((q) => (q.x - x) ** 2 + (q.y - y) ** 2 >= (q.r + r + 3) ** 2)
    )
  }
  const place = (x: number, y: number, r: number) => {
    if (!Number.isFinite(x + y) || x < 0 || x > width || y < 0 || y > height)
      return
    const add = (x: number, y: number) => {
      const p = { x, y, r }
      placed.push(p)
      return p
    }
    if (fit(x, y, r)) return add(x, y)
    // Keep the actual string target and move only the badge. Prefer short leaders.
    for (let ring = 1; ring <= 16; ring++) {
      const d = ring * (r + 2)
      for (let j = 0; j < 16; j++) {
        const angle = ((j % 2 ? -1 : 1) * Math.ceil(j / 2) * Math.PI) / 8
        const a = x + Math.cos(angle) * d,
          b = y + Math.sin(angle) * d
        if (fit(a, b, r)) return add(a, b)
      }
    }
  }
  return {
    place,
    /** Keeps the others off a badge that has a place of its own. */
    take(x: number, y: number, r: number) {
      const inside = (v: number, size: number) =>
        Math.max(r + inset, Math.min(size - r - inset, v))
      const p = { x: inside(x, width), y: inside(y, height), r }
      placed.push(p)
      return p
    },
  }
}
