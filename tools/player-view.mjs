import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three/webgpu'
import { Hands, phrase, models } from './hand-fixture.mjs'
// A player who isn't using the whammy bar leaves it pointing straight back from
// the bridge. Out to the side it seems to run through the picking hand.
const { parts } = JSON.parse(
  readFileSync(
    new URL('../public/models/electric-studio.json', import.meta.url),
  ),
)
const [socket, grip] = ['arm.socket', 'arm.grip'].map(
  (id) => new Vector3(...parts[id].pivot),
)
const bar = grip.clone().sub(socket)
const aside = Math.atan2(bar.x, bar.z) * 57.2958
assert.ok(
  Math.abs(aside) < 20,
  `the whammy bar points ${aside.toFixed(0)} degrees out to the side`,
)
const electric = models.find((spec) => spec.id === 'electric')
const rig = new Hands()
const at = phrase(electric)
let room = Infinity
for (let t = 0; t < 1200; t += 60) {
  const { o, rows } = at(t)
  rig.update({ ...o, hands: 'both' }, rows)
  const skin = rig.right.geometry.attributes.position
  const v = new Vector3()
  for (let i = 0; i < skin.count; i += 4) {
    v.fromBufferAttribute(skin, i)
    v.z *= -1
    const along = Math.min(
      1.12,
      Math.max(0, v.clone().sub(socket).dot(bar) / bar.lengthSq()),
    )
    room = Math.min(
      room,
      v.distanceTo(socket.clone().addScaledVector(bar, along)) - 4.5,
    )
  }
}
assert.ok(
  room > 15,
  `${room.toFixed(1)} mm between the whammy bar and the hand`,
)
console.log(
  `PASS the whammy bar rests behind the bridge, ${room.toFixed(0)} mm from the hand`,
)
