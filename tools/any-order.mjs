// The hand at a moment depends on the score and the time and on nothing else. Whoever
// jumps back or loops a bar sees the same hand as before. What is worked out once and kept
// for later must not answer for a grip that it does not fit. Every piece is drawn from the
// front and again from the back, each time with nothing kept.
// MODEL and SHARD=n/m as elsewhere, ONLY=text picks pieces by name.
import assert from 'node:assert/strict'
import { phrase, models, shard } from './hand-fixture.mjs'
import { clips } from './playing-clips.mjs'
const { perform } = await import('../src/hands.ts')

// In mm, for any joint of a finger or the thumb.
const same = 1e-6
const only = new RegExp(process.env.ONLY ?? '')
let bad = 0,
  moments = 0,
  pieces = 0
for (const spec of models)
  for (const { name, cues } of shard(
    clips(spec).filter((clip) => only.test(clip.name)),
  )) {
    const times = []
    for (let t = 0; t < cues.at(-1).at; t += 70) times.push(t)
    const drawn = (order) => {
      const sample = phrase({ ...spec }, cues)
      return new Map(
        order.map((t) => {
          const { o, rows } = sample(t)
          const { fingers } = perform(o, rows, 'fret').fret.report
          return [t, Object.values(fingers).flat(2)]
        }),
      )
    }
    const [front, back] = [drawn(times), drawn([...times].reverse())]
    const off = times
      .map((t) => ({
        t,
        mm: Math.max(
          ...front.get(t).map((v, i) => Math.abs(v - back.get(t)[i])),
        ),
      }))
      .filter(({ mm }) => !(mm <= same))
      .sort((a, b) => b.mm - a.mm)
    moments += times.length
    pieces++
    if (!off.length) continue
    bad++
    console.log(
      `✗ ${spec.id} ${name}: another hand in ${off.length} of ${times.length} moments, up to ${off[0].mm.toFixed(2)} mm @${off[0].t}`,
    )
  }
console.log(`${pieces} pieces, ${moments} moments, from the front and the back`)
assert.equal(bad, 0, bad + ' pieces look different when drawn from the back')
