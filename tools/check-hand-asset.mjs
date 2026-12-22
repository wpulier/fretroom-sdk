import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const sides = ['picking', 'fretting']
export const assets = new URL('../src/hands/assets/', import.meta.url)
export const manifest = new URL('sources.json', assets)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function inspectBind(side, bytes) {
  const picking = side === 'picking'
  const vertices = bytes.readUInt32LE(),
    corners = bytes.readUInt32LE(4)
  const faces = 260 + vertices * (picking ? 28 : 24)
  if (
    !sides.includes(side) ||
    !vertices ||
    vertices > 65535 ||
    !corners ||
    corners % 3 ||
    bytes.length !== faces + 2 * corners
  )
    throw Error('Invalid hand mesh header')
  const finite = (offset) => {
    if (!Number.isFinite(bytes.readFloatLE(offset)))
      throw Error(side + ' has invalid coordinates')
  }
  for (let i = 8; i < 260; i += 4) finite(i)
  for (let i = 0; i < vertices; i++) {
    const xyz = 260 + i * (picking ? 28 : 12)
    for (let j = 0; j < 12; j += 4) finite(xyz + j)
    const ids = picking ? xyz + 12 : 260 + 12 * vertices + 4 * i
    const weights = ids + (picking ? 4 : 4 * vertices)
    let total = 0
    for (let j = 0; j < 4; j++) {
      if (bytes[ids + j] >= 17) throw Error('Invalid hand joint index')
      total += bytes[weights + j]
    }
    if (Math.abs(total - 255) > (picking ? 0 : 2))
      throw Error('Invalid skin weights at vertex ' + i)
    if (picking) {
      finite(xyz + 20)
      finite(xyz + 24)
    }
  }
  for (let i = faces; i < bytes.length; i += 2)
    if (bytes.readUInt16LE(i) >= vertices) throw Error('Invalid triangle index')
  const source = new URL(
    '../authoring/art/' + side + '-hand.blend',
    import.meta.url,
  )
  return {
    vertices,
    triangles: corners / 3,
    blend: sha(readFileSync(source)),
    binary: sha(bytes),
  }
}

export function verifyHandAsset() {
  const recorded = JSON.parse(readFileSync(manifest))
  for (const side of sides) {
    const actual = inspectBind(
      side,
      readFileSync(new URL(side + '-hand.bin', assets)),
    )
    if (Object.keys(actual).some((k) => actual[k] !== recorded[side]?.[k]))
      throw Error(
        'Stale ' +
          side +
          ' hand. Save its Blender master, then run npm run hands:export -- ' +
          side,
      )
  }
}
