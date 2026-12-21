import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
// The Blender source and shipped bind use different influence weights.
// A sculpt is indexed by rest vertex. Verify both identities, including
// joint coordinates and triangle order, separately from the weights.
const sourceDigest =
  '3777280f1c6759fd4304d56a67720ffe83d2069a6703d847c2835408db7171fa'
const topologyDigest =
  '18cad96b89a7e60d1a78d3b1daec958d0b130d2ade60e136a70949c0ccb9c570'
export function checkCorrectives(data, bind) {
  const n = bind.readUInt32LE(),
    triangles = bind.readUInt32LE(4) / 3
  if (
    data.version !== 1 ||
    data.units !== 'um' ||
    data.vertices !== n ||
    data.triangles !== triangles ||
    data.sha256 !== sourceDigest ||
    createHash('sha256')
      .update(bind.subarray(0, 260 + 12 * n))
      .update(bind.subarray(260 + 24 * n))
      .digest('hex') !== topologyDigest
  ) {
    throw Error(
      'Correctives do not match hand.bin. Check vertex order and re-export the matching Blender shapes.',
    )
  }
  for (const side of ['pick', 'fret'])
    for (const name of ['Oppose', 'Flex']) {
      const list = data.sides?.[side]?.[name]
      if (!Array.isArray(list) || list.length % 4)
        throw Error('Incomplete ' + side + ' ' + name + ' shape')
      let previous = -1
      for (let i = 0; i < list.length; i += 4) {
        if (
          !Number.isInteger(list[i]) ||
          list[i] <= previous ||
          list[i] >= n ||
          list
            .slice(i + 1, i + 4)
            .some((x) => !Number.isInteger(x) || Math.abs(x) > 6000)
        )
          throw Error('Invalid vertex in ' + side + ' ' + name)
        previous = list[i]
      }
    }
}
export function verifyHandAsset() {
  checkCorrectives(
    JSON.parse(
      readFileSync(new URL('../src/opposition.json', import.meta.url)),
    ),
    readFileSync(new URL('../src/hand.bin', import.meta.url)),
  )
}
