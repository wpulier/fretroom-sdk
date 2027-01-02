// A frame surrounded by two similar frames should not suddenly lighten or
// darken a patch of wood. Compare small areas rather than single pixels.
// Exclude hand edges and wires whose local texture is moving between frames.
export function flash(before, at, after) {
  let largest = 0,
    where
  for (let i = 0; i < at.length; i++) {
    const left = before[i],
      right = after[i],
      current = at[i]
    if (Math.abs(left - right) > 2) continue
    const delta = Math.min(Math.abs(current - left), Math.abs(current - right))
    if (delta > largest) {
      largest = delta
      where = i
    }
  }
  return { largest, where }
}
export function timber() {
  const cn = document.querySelector('canvas')
  const ctx = cn.getContext('2d')
  const { data } = ctx.getImageData(0, 0, cn.width, cn.height)
  const samples = []
  // Fixed 720 x 450 frontal shot. Sample below the bridge and on the
  // bass side of the upper bout. The hand passes between the two.
  for (const [x0, y0, w, h] of [
    [16, 304, 32, 32],
    [208, 136, 40, 48],
    [208, 264, 48, 48],
  ]) {
    for (let y = y0; y < y0 + h; y += 8)
      for (let x = x0; x < x0 + w; x += 8) {
        let total = 0
        for (let j = y; j < y + 8; j++)
          for (let i = x; i < x + 8; i++) {
            const p = (j * cn.width + i) * 4
            total +=
              0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]
          }
        samples.push(total / 64)
      }
  }
  return samples
}
