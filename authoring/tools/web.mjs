// The straight hand, its triangles, and two picking hands before the web is spanned:
// where each place of the cage lies and how a move on the straight hand turns with
// the bones. authoring/tools/web.py asks for this. Run from the root.
import fs from 'node:fs'
import { Hands, phrase, specs } from '../../tools/hand-fixture.mjs'
import { songs } from '../../examples/songs/songs.js'
const { master } = await import('../../src/hands/master.ts')
const { webSkin } = await import('../../src/hands/web.ts')
const { perform } = await import('../../src/hands.ts')
const { cage } = master(),
  { n } = cage
const out = process.argv[2]
const write = (name, values) =>
  fs.writeFileSync(
    `${out}/${name}`,
    new Uint8Array(Float32Array.from(values).buffer),
  )
write('rest', cage.p.subarray(0, 3 * n))
write('index', cage.index)
for (const { by } of webSkin()) by.fill(0)
// A bare hand with the thumb on string 6 and on string 4, and one with a pick.
const thumb = (at, string, set) => ({
  at,
  ...(set && { set }),
  actions: [{ type: 'pluck', string, player: 'thumb', direction: 'down' }],
})
const bare = [thumb(500, 6, { frets: [0, 0, 0, 0, 0, 0] }), thumb(1500, 4)]
const cues = (name) => songs.find((song) => song.id === name)?.cues ?? bare
for (const [name, at] of [
  ['bass', 500],
  ['treble', 1500],
  ['motor', 9600],
]) {
  const { o, rows } = phrase(specs.acoustic, cues(name))(at)
  const hands = new Hands()
  hands.update({ ...o, hands: 'both' }, rows)
  write(name, hands.right.geometry.attributes.position.array.subarray(0, 3 * n))
  const { bones } = perform({ ...o, hands: 'both' }, rows, 'both').right
  const turn = new Float32Array(9 * n)
  for (let v = 0; v < n; v++)
    for (let k = 0; k < 4; k++)
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 3; c++)
          turn[9 * v + 3 * r + c] +=
            // A right hand is the left one mirrored along the neck.
            ((r === 2 ? -1 : 1) *
              cage.weight[4 * v + k] *
              bones[cage.id[4 * v + k]].elements[4 * c + r]) /
            65535
  write(name + '-turn', turn)
}
