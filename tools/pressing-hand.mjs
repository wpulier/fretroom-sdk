// How a hand looks that means to press. MODEL and SHARD=n/m as elsewhere, ONLY=text picks
// songs by name, SHOW=1 prints the figures of every song.
//  - In a wide bend the thumb comes over the edge of the neck to pull against.
import assert from 'node:assert/strict'
import { phrase, models, shard } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const { perform } = await import('../src/hands.ts')

const limits = {
  // A bend of a whole step takes the string more than this far across, in mm. The bone of
  // the thumb ends above the top of the board then, and outside its edge.
  bends: 12,
}
let bad = 0
for (const spec of models)
  for (const { id, cues } of shard(songs).filter((s) =>
    s.id.includes(process.env.ONLY ?? ''),
  )) {
    const sample = phrase(spec, cues)
    const end = Math.max(...cues.map((c) => c.at))
    const faults = { over: [] }
    let wide = 0
    for (let t = 0; t < end; t += 60) {
      const { o, rows } = sample(t)
      const bend = rows.find(
        (r) =>
          r.contact === 'pressed' && Math.abs(r.offset ?? 0) > limits.bends,
      )
      if (!bend || o.transition) continue
      const { fingers } = perform(o, rows, 'fret').fret.report
      if (fingers.index[0][2] > 330) continue
      wide++
      const [x, y, z] = fingers.thumb[3]
      const [nut, body] = spec.width
      const edge = nut / 2 + ((body - nut) / 2) * (z / spec.scale)
      const low = Math.max(-y, x + edge)
      if (low > 0)
        faults.over.push({
          t,
          value: low,
          what: `thumb, string ${bend.string} bent by the ${bend.finger}`,
        })
    }
    const wrong = Object.entries(faults).filter(([, list]) => list.length)
    if (wrong.length) bad++
    if (wrong.length || process.env.SHOW)
      console.log(`${spec.id} ${id}: ${wide} moments of a wide bend`)
    for (const [name, list] of wrong) {
      list.sort((a, b) => b.value - a.value)
      const worst = list
        .slice(0, 3)
        .map((f) => `@${f.t} ${f.value.toFixed(1)} (${f.what})`)
      console.log(`  ${name} ×${list.length}: ${worst.join(' | ')}`)
    }
  }
assert.equal(
  bad,
  0,
  `${bad} songs with a hand that does not press as a player does`,
)
console.log('pressing hand ok')
