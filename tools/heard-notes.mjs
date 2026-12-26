// Every note that is plucked is heard. The score asks the hand that plucks whether it meets
// each string, and a note that it misses makes no sound. A finger that still holds the note
// before must not take the string away from it.
// MODEL and SHARD=n/m as elsewhere, ONLY=text picks pieces by name.
import assert from 'node:assert/strict'
import { models, shard, specs } from './hand-fixture.mjs'
import { clips } from './playing-clips.mjs'
const { pluckContacts } = await import('../src/hands.ts')
const { initial } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')

let notes = 0,
  pieces = 0,
  silent = 0
for (const { id } of models)
  for (const { name, cues } of shard(
    clips(specs[id]).filter((c) => c.name.includes(process.env.ONLY ?? '')),
  )) {
    const missed = []
    const meets = (o, hits) => {
      const met = pluckContacts(o, hits)
      notes += hits.length
      hits.forEach(({ s, at, player = 'pick' }, i) => {
        if (!met[i]) missed.push(`string ${s} with the ${player} @${at}`)
      })
      return met
    }
    score({ ...initial(), instrument: id, hands: 'both' }, cues, specs, meets)
    pieces++
    silent += missed.length
    if (missed.length)
      console.log(`✗ ${id} ${name}: ${missed.length} silent, ${missed[0]}`)
  }
console.log(`${pieces} pieces, ${notes} notes, ${silent} silent`)
assert.equal(silent, 0, silent + ' notes are never heard')
