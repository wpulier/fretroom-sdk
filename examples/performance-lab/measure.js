// Sample the actual deformed triangles under the string. Queries and geometry
// are in instrument millimetres. The fretting mesh has no local transform.
export function padProbe(mesh, row, owns) {
  const [x, y, z] = row.pad
  const pos = mesh.geometry.attributes.position.array,
    faces = mesh.geometry.index.array
  let low = Infinity,
    digit = Infinity
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i] * 3,
      b = faces[i + 1] * 3,
      c = faces[i + 2] * 3
    if (
      (pos[a] < x && pos[b] < x && pos[c] < x) ||
      (pos[a] > x && pos[b] > x && pos[c] > x)
    )
      continue
    if (
      (pos[a + 2] < z && pos[b + 2] < z && pos[c + 2] < z) ||
      (pos[a + 2] > z && pos[b + 2] > z && pos[c + 2] > z)
    )
      continue
    const bx = pos[b] - pos[a],
      bz = pos[b + 2] - pos[a + 2],
      cx = pos[c] - pos[a],
      cz = pos[c + 2] - pos[a + 2]
    const denom = bx * cz - bz * cx
    if (Math.abs(denom) < 1e-10) continue
    const u = ((x - pos[a]) * cz - (z - pos[a + 2]) * cx) / denom
    const v = ((z - pos[a + 2]) * bx - (x - pos[a]) * bz) / denom
    if (u < 0 || v < 0 || u + v > 1) continue
    const gap =
      pos[a + 1] * (1 - u - v) +
      pos[b + 1] * u +
      pos[c + 1] * v -
      y -
      row.radius
    if (gap < -10) continue
    low = Math.min(low, gap)
    if (!owns || owns(faces[i]) || owns(faces[i + 1]) || owns(faces[i + 2]))
      digit = Math.min(digit, gap)
  }
  return {
    gap: Number.isFinite(digit) ? digit : null,
    other: low < digit - 0.15 ? low : null,
  }
}
export function pickGap(T, mesh, row) {
  // Project onto the bevel triangles in the pick's own frame.
  const p = new T.Vector3(...row.pick)
    .sub(mesh.position)
    .applyQuaternion(mesh.quaternion.clone().invert())
  const tri = new T.Triangle(),
    q = new T.Vector3(),
    pos = mesh.geometry.attributes.position
  let nearest = Infinity
  for (let i = 0; i < pos.count; i += 3) {
    tri.setFromAttributeAndIndices(pos, i, i + 1, i + 2)
    nearest = Math.min(
      nearest,
      tri.closestPointToPoint(p, q).distanceToSquared(p),
    )
  }
  return Math.sqrt(nearest) - row.radius
}
export const padIssue = (gap) =>
  gap === null
    ? 'missing pad'
    : gap > 0.2
      ? 'floating pad'
      : gap < -0.3
        ? 'deep pad'
        : null
export const pickIssue = (gap) =>
  gap > 0.08 ? 'pick misses' : gap < -0.18 ? 'pick clips' : null
export const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))

// Clip each rendered string segment to the vibrating length. A triangle
// crossing the centreline can damp a note even if its pad is on target.
export function obstruction(T, mesh, row) {
  const g = mesh.geometry
  const f = g.index.array,
    p = g.attributes.position.array,
    digit = g.attributes.digitId.array
  const wire = row.wire[2]
  const points = row.points
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    out = a.clone()
  const line = new T.Ray()
  const spans = []
  // The wire/crown immediately under the intended finger is compressed.
  // Start 3 mm beyond the fret, and follow the rendered segments.
  for (let j = 1; j < points.length; j++) {
    const end = new T.Vector3(...points[j]),
      start = new T.Vector3(...points[j - 1])
    if (end.z <= wire + 3) continue
    if (start.z < wire + 3)
      start.lerp(end, (wire + 3 - start.z) / (end.z - start.z))
    const dir = end.clone().sub(start)
    spans.push({ start, end, dir: dir.normalize() })
  }
  if (!spans.length) return null
  const minX = Math.min(...spans.map((e) => Math.min(e.start.x, e.end.x)))
  const maxX = Math.max(...spans.map((e) => Math.max(e.start.x, e.end.x)))
  const minY = Math.min(...spans.map((e) => Math.min(e.start.y, e.end.y)))
  const maxY = Math.max(...spans.map((e) => Math.max(e.start.y, e.end.y)))
  for (let i = 0; i < f.length; i += 3) {
    const x = f[i] * 3,
      y = f[i + 1] * 3,
      z = f[i + 2] * 3
    if (
      Math.max(p[x], p[y], p[z]) < minX ||
      Math.min(p[x], p[y], p[z]) > maxX ||
      Math.max(p[x + 1], p[y + 1], p[z + 1]) < minY ||
      Math.min(p[x + 1], p[y + 1], p[z + 1]) > maxY
    )
      continue
    a.fromArray(p, x)
    b.fromArray(p, y)
    c.fromArray(p, z)
    const low = Math.min(a.z, b.z, c.z),
      high = Math.max(a.z, b.z, c.z)
    for (const { start, end, dir } of spans) {
      if (end.z < low) continue
      if (start.z > high) break
      line.set(start, dir)
      if (line.intersectTriangle(a, b, c, false, out) && out.z <= end.z) {
        return {
          digit: digit[f[i]],
          beyondWire: Math.round((out.z - wire) * 10) / 10,
        }
      }
    }
  }
}
