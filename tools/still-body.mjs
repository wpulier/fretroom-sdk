// A player's body hardly moves while the hands play. In film of a strummer, chest and
// guitar moved 3 to 5 mm against each other in eight seconds of chords, at about 10 mm/s.
// In 3.8.0 the picking shoulder went along with every stroke, and the legs and the stool
// hung from the shoulders and went further still. Each part is read where it is drawn.
// The player has no head. The neck is lost before it comes to one.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { Hands, phrase, models, shard } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const C = { frets: [null, 3, 2, 0, 1, 0], fingers: { 5: 3, 4: 2, 2: 1 } }
// One held chord, strummed down and up.
const strummed = (bpm, beats = 16) =>
  Array.from({ length: beats + 1 }, (_, i) => ({
    at: (i * 30000) / bpm,
    ...(i ? {} : { set: C }),
    actions: [
      {
        type: 'strum',
        direction: i % 2 ? 'up' : 'down',
        spread: 20,
        ...(i % 2 ? { strings: [1, 2, 3, 4] } : {}),
      },
    ],
  }))
const clips = [
  ...[70, 100, 140].map((bpm) => ({
    id: `held chord at ${bpm}`,
    cues: strummed(bpm),
    duration: (16 * 30000) / bpm,
    held: true,
  })),
  ...songs,
]
// In millimetres, and millimetres a second.
const limits = {
  // The fretting arm holds its chord and does not shake to the strums of the other hand.
  held: { chest: [4, 20], shoulder: [3, 20], 'other shoulder': [0.5, 3] },
  // To the last frets and back the fretting shoulder goes with its hand.
  piece: { chest: [8, 60], shoulder: [3, 60], 'other shoulder': [20, 110] },
  still: 0.01,
}
const step = 1000 / 60
const failed = []
for (const spec of models)
  for (const { id, cues, duration, held } of shard(clips)) {
    const hands = new Hands()
    const at = phrase(spec, cues)
    const paths = {}
    const note = (part, p) => (paths[part] ??= []).push(p)
    for (let t = 200; t < Math.min(duration, 14000); t += step) {
      const { o, rows } = at(t)
      hands.dress({ ...o, hands: 'both' })
      const { report } = hands.pose({ ...o, hands: 'both' }, rows)
      const form = hands.getObjectByName('posture')
      form.updateMatrixWorld(true)
      for (const name of ['chest', 'legs']) {
        const part = form.getObjectByName('player.' + name)
        assert.ok(part, 'no ' + name)
        // The place on it that is farthest from the shoulders.
        note(
          name,
          new T.Vector3(0, name === 'chest' ? 40 : 900, 100).applyMatrix4(
            part.matrixWorld,
          ),
        )
      }
      note('shoulder', new T.Vector3(...report.pick.shoulder))
      note('other shoulder', new T.Vector3(...report.fret.shoulder))
    }
    const { position, there } =
      hands.getObjectByName('player.chest').geometry.attributes
    const seen = Array.from({ length: there.count }, (_, i) =>
      there.getX(i) > 0.004 ? -position.getY(i) : 0,
    )
    assert.ok(
      Math.max(...seen) < 180,
      `the player goes on ${Math.max(...seen).toFixed(0)} mm above the shoulders`,
    )
    hands.dispose()
    const limit = held ? limits.held : limits.piece
    const line = []
    for (const [part, path] of Object.entries(paths)) {
      const far = new T.Box3()
        .setFromPoints(path)
        .getSize(new T.Vector3())
        .length()
      const speeds = path
        .slice(1)
        .map((p, i) => (p.distanceTo(path[i]) * 1000) / step)
      const fast = Math.max(...speeds)
      line.push(`${part} ${far.toFixed(1)} mm ${fast.toFixed(0)} mm/s`)
      const [most, quickest] = limit[part] ?? [limits.still, 1]
      if (far > most || fast > quickest)
        failed.push(
          `${spec.id} ${id}: ${part} goes ${far.toFixed(1)} mm (${most}), up to ${fast.toFixed(0)} mm/s (${quickest})`,
        )
    }
    console.log(spec.id.padEnd(8), id.padEnd(18), line.join(', '))
  }
assert.ok(!failed.length, '\n' + failed.join('\n'))
console.log('PASS the body keeps still while the hands play')
