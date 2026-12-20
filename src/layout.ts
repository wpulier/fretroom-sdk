type Location = { x: number; y: number; r: number }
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
  return (x: number, y: number, r: number) => {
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
}
