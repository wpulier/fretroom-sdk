// Whether faster code still draws the same skin. Plays the songs and the studies
// on both guitars with this checkout and with another one, and compares every
// vertex and its shade. Runs of frames in a row, since skin that has not moved may
// be kept from the frame before.
//   node tools/same-skin.mjs ../other-checkout
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { songs } from '../examples/songs/songs.js'
import { generate, requests } from '../examples/hand-review/phrases.js'
const other = process.argv[2]
if (!other) throw Error('Which checkout should this one be compared with?')
const load = (root) =>
  import(pathToFileURL(resolve(root, 'tools/hand-fixture.mjs')))
const [now, was] = [await load('.'), await load(other)]
const spots = +(process.env.SPOTS ?? 22),
  run = 4
const worst = { place: 0, shade: 0 },
  where = {},
  spent = { now: [], was: [] }
let moments = 0
for (const spec of now.models) {
  const anchor = (string, fret) => spec.frames[string + ':' + fret].contact
  const studies = requests.map((text, i) => [
    `study ${i + 1}`,
    generate(text, anchor).cues,
  ])
  for (const [i, [id, cues]] of [
    ...songs.map((s) => [s.id, s.cues]),
    ...studies,
  ].entries()) {
    const end = Math.max(...cues.map((cue) => cue.at)),
      count = i < songs.length ? spots : 4
    const plays = [now, was].map((tree) => [
      new tree.Hands(),
      tree.phrase(spec, cues),
    ])
    for (let k = 0; k < count; k++) {
      const from = Math.max(0, end - 200) * ((k + 0.37) / count)
      for (let f = 0; f < run; f++) {
        const t = from + 16.67 * f
        const [a, b] = plays.map(([hands, when], n) => {
          const { o, rows } = when(t)
          const start = performance.now()
          hands.update({ ...o, hands: 'both' }, rows)
          spent[n ? 'was' : 'now'].push(performance.now() - start)
          return hands
        })
        moments++
        for (const side of ['left', 'right'])
          for (const [kind, name] of [
            ['place', 'position'],
            ['shade', 'color'],
          ]) {
            const x = a[side].geometry.attributes[name].array,
              y = b[side].geometry.attributes[name].array
            assert.equal(x.length, y.length)
            for (let j = 0; j < x.length; j++) {
              const d = Math.abs(x[j] - y[j])
              if (d <= worst[kind]) continue
              worst[kind] = d
              where[kind] =
                `${side}, ${spec.id}, ${id} at ${Math.round(t)} ms, vertex ${Math.floor(j / 3)}`
            }
          }
      }
    }
  }
}
const middle = (list) => list.sort((p, q) => p - q)[list.length >> 1].toFixed(1)
console.log(
  `${moments} moments, one frame of both hands takes ${middle(spent.now)} ms here and ${middle(spent.was)} ms there`,
)
console.log(
  `worst difference in place ${worst.place.toExponential(1)} mm (${where.place ?? 'none'})`,
)
console.log(
  `worst difference in shade ${worst.shade.toExponential(1)} (${where.shade ?? 'none'})`,
)
assert.ok(worst.place < 0.001, 'the skin has moved')
assert.ok(worst.shade < 0.002, 'the shade has changed')
console.log('PASS the same skin')
