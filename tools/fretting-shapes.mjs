// The joint limits alone cannot catch a folded pinky or two intersecting
// fingertips. Exercise the rendered skin in the same poses as the lab.
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { generatedSong, Hands, phrase, specs } from './hand-fixture.mjs'
import { inspectHand } from './pick-intersections.mjs'
import {
  arrange,
  library,
  voicing,
} from '../examples/performance-lab/scores.js'

const rig = new Hands()
const issues = []
let inspect,
  holds = 0,
  moving = 0
function check({ o, rows }, label) {
  const { fret } = rig.update({ ...o, hands: 'fret' }, rows)
  inspect ??= inspectHand(rig, 'left')
  for (const hit of inspect()) issues.push({ label, ...hit })
  return fret.fingers
}

// Estimated PIP and DIP locations on the two lesson photos, index to
// pinky, at 640 px width. The virtual camera was fit to fret wires and
// outer strings independently of the hand. The limits allow some change
// from the reviewed pose. These are visual regression checks for the
// default electric rig, not universal anatomical constraints.
const photos = {
  // https://gitaarstarters.nl/welke-versie-en-vingerzetting-voor-het-open-g-majeur-akkoord/
  G: {
    height: 739,
    camera: [24.8985, 68.2587, 5.1464, -0.2129, 0.0868, -0.2986, 0.9145],
    joints: [
      [476, 291],
      [370, 191],
      [326, 406],
      [221, 281],
      [290, 620],
      [220, 489],
      [152, 655],
      [124, 533],
    ],
    limit: 48,
  },
  // https://akkordam.ru/images7/akkord_f.jpg
  F: {
    height: 404,
    camera: [-4.6869, 100.8844, 2.3625, -0.216, -0.1028, -0.3254, 1.1912],
    joints: [
      [551, 231],
      [511, 199],
      [458, 264],
      [427, 217],
      [401, 288],
      [356, 235],
      [384, 329],
      [357, 294],
    ],
    limit: 18,
  },
}

function comparePhoto(chord, f) {
  const { height, camera, joints, limit } = photos[chord]
  const [x, z, pixelsPerMm, dx, dz, roll, focalRatio] = camera
  const focal = height * focalRatio
  const view = new PerspectiveCamera(
    (360 / Math.PI) * Math.atan(height / (2 * focal)),
    640 / height,
    0.5,
    7000,
  )
  const center = new Vector3(x, 0, z)
  view.position
    .copy(center)
    .addScaledVector(new Vector3(dx, 1, dz).normalize(), focal / pixelsPerMm)
  view.up.set(-Math.cos(roll), 0, Math.sin(roll))
  view.lookAt(center)
  view.updateMatrixWorld()
  const points = [f.index, f.middle, f.ring, f.pinky].flatMap((chain) =>
    chain.slice(1, 3),
  )
  const errors = points.map((p, i) => {
    const v = new Vector3(...p).project(view)
    const [u, w] = joints[i]
    return Math.hypot(320 * (1 + v.x) - u, (height * (1 - v.y)) / 2 - w)
  })
  const rms = Math.hypot(...errors) / Math.sqrt(errors.length)
  console.log(chord, 'photo RMS in pixels', rms.toFixed(1))
  assert.ok(
    rms < limit,
    chord + ' projected joint drift ' + JSON.stringify(errors),
  )
}

function checkShape(chord, f, label) {
  if (chord !== 'G' && chord !== 'F') return
  const { index, middle, ring, pinky } = f
  // In these two voicings the little finger is free. It should curl
  // beside the ring, outside the high E, on the bridge side of its tip.
  const offset = pinky[3][2] - ring[3][2]
  assert.ok(offset > 3 && offset < 14, label + ' little finger trails ring')
  assert.ok(
    pinky[3][0] > 23,
    label + ' curled little finger clears treble edge',
  )
  if (chord === 'G') {
    assert.ok(ring[1][0] > middle[1][0] + 15, label + ' lifted ring knuckle')
  } else {
    assert.ok(
      index[1][2] < index[3][2] - 5,
      label + ' short barre bends toward nut',
    )
  }
}

for (const spec of Object.values(specs)) {
  for (const chord of 'C Dm D E Em Am A G G7 F A7 D7 E7'.split(' ')) {
    const { set } = voicing(chord, 'open')
    const take = phrase(spec, [
      { at: 0, set: process.env.GENERATED ? { frets: set.frets } : set },
      { at: 500 },
    ])
    const label = spec.id + ' ' + chord
    const fingers = check(take(0), label)
    checkShape(chord, fingers, label)
    if (spec.id === 'electric' && photos[chord]) comparePhoto(chord, fingers)
    holds++
  }
  for (const style of ['open', 'broken']) {
    const song = generatedSong(
      arrange(library.find((c) => c.style === style)),
      spec,
    )
    const take = phrase(spec, song.cues)
    let count = 0
    // Include the last chord's transition into the first downbeat.
    for (const cue of song.cues) {
      if (!cue.set || !cue.at || cue.at > song.duration) continue
      for (let ms = cue.at - 6; ms >= 0; ms -= 6) {
        const frame = take(ms)
        if (!frame.o.transition) break
        check(frame, spec.id + ' ' + style + ' ' + ms + ' ms')
        count++
      }
    }
    assert.ok(count > 0, 'Missing transitions in ' + style)
    moving += count
    console.log(spec.id, style, count, 'moving poses')
  }
}
rig.dispose()
console.log({ holds, moving, intersections: issues.length })
assert.equal(issues.length, 0, JSON.stringify(issues.slice(0, 6)))
