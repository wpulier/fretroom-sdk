// Screen for unintended damping. Test the centreline of the speaking
// length against the full deformed hand at each attack, in local mm.
import { generatedSong, Hands, specs, phrase, models } from './hand-fixture.mjs'
import { library, arrange, names } from '../examples/performance-lab/scores.js'
import * as T from 'three/webgpu'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { obstruction } from '../examples/performance-lab/measure.js'
const hands = new Hands()
// A deliberately obstructed string, plus one just outside the same face.
const face = new T.BufferGeometry()
face.setAttribute(
  'position',
  new T.Float32BufferAttribute([-1, -1, 10, 1, -1, 10, 0, 1, 10], 3),
)
face.setAttribute('digitId', new T.Uint8BufferAttribute([0, 0, 0], 1))
face.setIndex([0, 1, 2])
const check = (x, z) =>
  obstruction(
    T,
    { geometry: face },
    {
      wire: [x, 0, z],
      points: [
        [x, 0, z],
        [x, 0, 20],
      ],
    },
  )
assert.deepEqual(check(0, 0), { digit: 0, beyondWire: 10 })
assert.ok(!check(1.2, 0))
assert.ok(!check(0, 8))
face.dispose()
const output = []
for (const model of models.map((s) => s.id)) {
  for (const cfg of library) {
    const song = generatedSong(arrange(cfg), specs[model])
    const take = phrase(specs[model], song.cues)
    const flags = []
    for (const a of song.attacks) {
      const { o, rows } = take(a.at)
      hands.update(o, rows)
      for (const [side, skin] of [
        ['fret', hands.left],
        ['pick', hands.right],
      ]) {
        const obstacle = obstruction(T, skin, rows[6 - a.s])
        if (obstacle)
          flags.push({
            side,
            bar: a.bar + 1,
            at: a.at,
            string: a.s,
            finger: a.finger,
            grip: song.events[a.event].grip.label,
            blockedBy: names[obstacle.digit - 1] || 'palm',
            beyondWire: obstacle.beyondWire,
          })
      }
    }
    output.push({ model, title: cfg.title, count: song.attacks.length, flags })
    console.log(
      model,
      cfg.style,
      flags.length,
      'of',
      song.attacks.length,
      flags.length ? JSON.stringify(flags[0]) : 'clear',
    )
    if (process.env.CLEARANCE)
      fs.writeFileSync(process.env.CLEARANCE, JSON.stringify(output))
  }
}
hands.dispose()
assert.equal(
  output.flatMap((row) => row.flags).length,
  0,
  'Unintended contact on sounding strings',
)
