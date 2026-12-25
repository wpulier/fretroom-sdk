// No hand is ever quite still. While a chord is held the bones carry the skin of the
// fretting hand in every frame, and it stays on its strings and out of the wood. Only
// how its fingers push each other aside is worked out again now and then. Check that
// the skin on screen stays with the one the same frame would get from nothing, that it
// lies as exactly on the strings and the neck, and that this saves the work it is
// there to save, however slowly the frames come.
import assert from 'node:assert/strict'
import { Hands, phrase, models, specs } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const { anatomy } = await import('../src/hands/bind.ts')
const { fitFingerboard, fitHeadstock, fitBody } =
  await import('../src/hands/pad-spacing.ts')

const { n, front } = anatomy()
// So many points in a thousand may be off by more than a tenth of a millimetre, and
// none by more than one. The front of a fingertip hardly ever is.
const few = 0.7,
  off = 0.1,
  most = 0.8,
  tip = 0.05,
  // A skin that has just been fitted to the wood moves this far if it is fitted again.
  wood = 0.01
// A held hand still moves a few millimetres a second, so its fingers are pushed aside
// anew so many times a second at most, however many frames there are.
const often = 12
// Shorter than this in a frame counts as holding, in millimetres.
const calm = (gap) => gap * 0.008

const takes = models.map((spec) => [
  spec.id + ' chords',
  spec,
  undefined,
  60,
  2900,
])
for (const [id, from] of [
  ['greensleeves', 2000],
  ['porch-light', 2600],
  ['blue-hour', 3000],
]) {
  const song = songs.find((s) => s.id === id)
  if (models.some((m) => m.id === song.guitar))
    takes.push([id, specs[song.guitar], song.cues, from, from + 4000])
}
for (const [name, spec, cues, from, to] of takes)
  for (const gap of [1000 / 60, 45]) {
    const sample = phrase(spec, cues, !!cues)
    const kept = new Hands()
    let made = 0,
      held = 0,
      looked = 0,
      astray = 0,
      worst = 0,
      pads = 0,
      deep = 0,
      version = -1,
      last
    for (let t = from, i = 0; t < to; t += gap, i++) {
      const { o, rows } = sample(t)
      o.hands = 'fret'
      const report = kept.update(o, rows)
      const joints = Object.values(report.fret.fingers).flat(2)
      const still = last?.every((x, k) => Math.abs(x - joints[k]) < calm(gap))
      last = joints
      const { position, normal } = kept.left.geometry.attributes
      // Only a skin worked out anew gets new normals.
      if (still) {
        held++
        if (normal.version !== version) made++
      }
      version = normal.version
      if (i % (gap > 20 ? 4 : 9)) continue
      const hands = new Hands()
      hands.update({ ...o, hands: 'fret' }, rows)
      const { array } = hands.left.geometry.attributes.position,
        skin = position.array
      looked++
      for (let k = 0; k < n; k++) {
        const by = Math.hypot(
          skin[3 * k] - array[3 * k],
          skin[3 * k + 1] - array[3 * k + 1],
          skin[3 * k + 2] - array[3 * k + 2],
        )
        if (by > off) astray++
        worst = Math.max(worst, by)
        if (front[k] > 0.5) pads = Math.max(pads, by)
      }
      const sunk = (skin) => {
        const out = skin.slice()
        for (const fit of [fitFingerboard, fitHeadstock, fitBody])
          fit(out, spec)
        return out.map((x, k) => Math.abs(x - skin[k]))
      }
      const now = sunk(skin),
        then = sunk(array)
      now.forEach((by, k) => (deep = Math.max(deep, by - then[k])))
    }
    const share = (1000 * astray) / looked / n
    const said = `${name}, ${Math.round(1000 / gap)} a second: ${made} skins for ${held} held frames, ${share.toFixed(2)} points in a thousand astray, at most ${worst.toFixed(2)} mm, a fingertip ${pads.toFixed(2)}, in the wood ${deep.toFixed(2)}`
    assert.ok(share < few && worst < most && pads < tip && deep < wood, said)
    assert.ok(held > 9 && made < (often * held * gap) / 1000, said)
    console.log('PASS held skin:', said)
  }
// A paused picture shows one moment, and always the same, whether the music played up
// to it, somebody stepped there, or it is the first thing the page shows.
for (const [name, spec, cues, from] of takes) {
  const sample = phrase(spec, cues, !!cues)
  const show = (hands, t, shutter) => {
    const { o, rows } = sample(t)
    hands.update({ ...o, hands: 'fret', shutter }, rows)
  }
  const played = new Hands(),
    stepped = new Hands()
  for (let t = from; t < from + 1500; t += 1000 / 60) show(played, t, 1000 / 60)
  for (const [i, back] of [0, 40, 90, 300].entries()) {
    const at = from + 1500 - back
    if (i) for (let t = at - 120; t < at; t += 30) show(played, t, 30)
    const first = new Hands()
    show(first, at, 0)
    show(played, at, 0)
    show(stepped, at, 0)
    for (const [way, hands] of Object.entries({ played, stepped }))
      for (const key of ['position', 'normal', 'color']) {
        const a = hands.left.geometry.attributes[key].array,
          b = first.left.geometry.attributes[key].array
        let far = 0
        for (let k = 0; k < a.length; k++)
          far = Math.max(far, Math.abs(a[k] - b[k]))
        assert.equal(
          far,
          0,
          `${name}, paused at ${at}: ${key} differs by ${far} when ${way}`,
        )
      }
  }
  console.log('PASS paused skin:', name)
}
