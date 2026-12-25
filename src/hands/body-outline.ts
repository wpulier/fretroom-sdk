import type { Playing } from '../performance.ts'

// The edge of each body near the neck, seen from the front. Millimetres across
// the strings and along them, traced from the studio model halfway down its
// side. The electric's cutaway and horns are what the fretting hand reaches
// around on the high frets.
// prettier-ignore
const outlines = {
  acoustic: [
    -200, 700, -193, 698, -185, 673, -172, 649, -135, 594, -129, 581, -125, 567,
    -124, 552, -126, 537, -131, 521, -145, 487, -150, 465, -151, 448, -150, 434,
    -147, 422, -142, 407, -136, 397, -126, 386, -113, 377, -98, 370, -81, 365,
    -61, 361, -38, 358, -6, 357, 32, 358, 56, 360, 76, 364, 94, 369, 110, 375,
    123, 384, 134, 394, 140, 403, 146, 418, 149, 430, 151, 443, 151, 462,
    146, 485, 130, 523, 126, 537, 124, 552, 125, 567, 129, 581, 135, 594,
    172, 649, 185, 673, 193, 698, 200, 700,
  ],
  electric: [
    -162, 700, -160, 669, -156, 652, -149, 635, -119, 570, -113, 552, -110, 534,
    -110, 516, -112, 500, -116, 485, -130, 443, -133, 430, -134, 407, -131, 391,
    -125, 370, -117, 355, -108, 344, -99, 339, -93, 339, -90, 340, -86, 345,
    -84, 354, -81, 378, -77, 394, -70, 407, -61, 417, -53, 421, -44, 423,
    -34, 422, 1, 410, 17, 407, 26, 406, 29, 409, 30, 414, 31, 441, 36, 446,
    44, 449, 58, 449, 68, 447, 78, 441, 87, 434, 98, 419, 103, 406, 106, 390,
    110, 383, 114, 383, 116, 384, 122, 389, 127, 397, 131, 410, 131, 424,
    129, 438, 124, 452, 106, 500, 103, 512, 103, 527, 107, 545, 113, 562,
    148, 627, 158, 653, 162, 672, 163, 700,
  ],
}
const cell = 4,
  left = -152,
  low = 296,
  wide = 88,
  tall = 68
const fields = new Map<string, Float32Array>()

// Signed distance to a closed outline, negative inside.
function distance(p: number[], x: number, z: number) {
  let near = Infinity,
    inside = false
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j],
      az = p[j + 1],
      bx = p[i] - ax,
      bz = p[i + 1] - az
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz)),
    )
    near = Math.min(near, Math.hypot(x - ax - t * bx, z - az - t * bz))
    if (az > z !== p[i + 1] > z && x < ax + ((z - az) / bz) * bx)
      inside = !inside
  }
  return inside ? -near : near
}

// How far a point is from the side of the body, read from a grid made once.
export function bodyEdge(id: Playing['spec']['id']) {
  let field = fields.get(id)
  if (!field) {
    field = Float32Array.from({ length: wide * tall }, (_, k) =>
      distance(
        outlines[id],
        left + cell * (k % wide),
        low + cell * Math.floor(k / wide),
      ),
    )
    fields.set(id, field)
  }
  const at = field
  return (x: number, z: number) => {
    const u = Math.max(0, Math.min(wide - 1.001, (x - left) / cell)),
      v = Math.max(0, Math.min(tall - 1.001, (z - low) / cell))
    const i = Math.floor(u),
      j = Math.floor(v),
      s = u - i,
      t = v - j,
      k = j * wide + i
    const near =
      (at[k] * (1 - s) + at[k + 1] * s) * (1 - t) +
      (at[k + wide] * (1 - s) + at[k + wide + 1] * s) * t
    const a = x - left - cell * u,
      b = z - low - cell * v
    return near + Math.sqrt(a * a + b * b)
  }
}
