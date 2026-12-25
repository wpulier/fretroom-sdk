// A grip can sound every string and still be one no player could hold. Check
// the wrist and every joint, playing or waiting, on each barre, single note
// and lab chord. A contact test cannot excuse a fault found here. Nor may any
// part of the hand pass through the guitar or through the hand itself.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { Hands, phrase, models, shard } from './hand-fixture.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { measure, faults, digits } from './anatomy-measure.mjs'
import { wristUse } from './posture-lib.mjs'
import { voicing } from '../examples/performance-lab/scores.js'
const { perform } = await import('../src/hands.ts')
const { barreTooHigh, lastBarre } = await import('../src/over-body.ts')
const { gripIssue } = await import('../src/grip-fit.ts')
const { anatomy } = await import('../src/hands/bind.ts')
// The body stands in the way of these fingers on the last frets of string 6.
// Automatic fingering refuses them, or the hand holds them within every limit below.
const outOfReach = {
  acoustic: ['string 6 fret 18 index'],
  electric: ['string 6 fret 22 pinky'],
}
const strings = [6, 5, 4, 3, 2, 1]
const roots = 'C Db D Eb E F Gb G Ab A Bb B'.split(' ')
const kinds = ['', 'm', '7', 'maj7', 'm7', 'm7b5', 'dim7']
// The first shapes anyone learns, low string to high: frets, then fingers.
const open = {
  C: ['x32010', '032010'],
  G: ['320003', '210003'],
  'G four fingers': ['320033', '210034'],
  D: ['xx0232', '000132'],
  Am: ['x02210', '002310'],
  A: ['x02220', '001230'],
  E: ['022100', '023100'],
  Em: ['022000', '023000'],
  Dm: ['xx0231', '000231'],
  C7: ['x32310', '032410'],
  D7: ['xx0212', '000213'],
  Dm7: ['xx0211', '000211'],
  G7: ['320001', '320001'],
  A7: ['x02020', '002030'],
  E7: ['020100', '020100'],
  B7: ['x21202', '021304'],
  Am7: ['x02010', '002010'],
  Cmaj7: ['x32000', '032000'],
  Fmaj7: ['xx3210', '003210'],
  Cadd9: ['x32033', '021034'],
  Asus2: ['x02200', '001200'],
  Dsus4: ['xx0233', '000134'],
}

// How far the forearm turns the palm up toward the shoulder, from thumb up. The
// joint gives about 90 degrees, and the wrist a few more.
const palmUp = 95
function forearm({ bones, report }) {
  const [wrist, elbow, shoulder] = ['wrist', 'elbow', 'shoulder'].map(
    (k) => new T.Vector3(...report[k]),
  )
  const along = wrist.sub(elbow).normalize()
  const up = shoulder.sub(elbow)
  up.addScaledVector(along, -up.dot(along))
  const thumb = new T.Vector3().setFromMatrixColumn(bones[0], 1),
    back = new T.Vector3().setFromMatrixColumn(bones[0], 2)
  return T.MathUtils.radToDeg(Math.atan2(-back.dot(up), -thumb.dot(up)))
}
// The drawn skin gives way to the wood, which can hide a hand that stands in it. So the
// palm as it is at rest is held against the body too. The heel of a hand that leans on an
// edge gives by 1.5 to 2 mm, so in a barre it may be this far inside, in millimetres.
const deepest = 1.7
const { p, id } = anatomy()
const palmSkin = Array.from({ length: p.length / 3 }, (_, k) => k)
  .filter((k) => id[4 * k] < 2 && p[3 * k] > -92 && p[3 * k] < 2)
  .map((k) => new T.Vector3().fromArray(p, 3 * k))
// Three ways out of a closed body cross its skin an odd number of times from inside.
const ways = [
  [0.13, 0.98, 0.15],
  [0.9, 0.1, -0.4],
  [-0.2, -0.95, 0.24],
].map((w) => new T.Vector3(...w).normalize())
function inBody({ bones }, parts) {
  const at = new T.Vector3()
  let deep = 0
  for (const { name, bvh, bounds } of parts) {
    if (!name.endsWith('.body')) continue
    for (const v of palmSkin) {
      if (!bounds.containsPoint(at.copy(v).applyMatrix4(bones[0]))) continue
      const odd = ways.filter(
        (w) => bvh.raycast(new T.Ray(at, w), T.DoubleSide).length % 2,
      )
      if (odd.length > 1)
        deep = Math.max(deep, bvh.closestPointToPoint(at).distance)
    }
  }
  return deep
}

export function grips(spec) {
  const list = []
  // Automatic fingering refuses the barres past these. See automatic-fingering.
  const barres = lastBarre[spec.id],
    notes = spec.id === 'electric' ? 22 : 18
  for (let hi = 2; hi <= 6; hi++)
    for (let lo = 1; lo < hi; lo++)
      for (let fret = 1; fret <= barres; fret++) {
        const held = strings.filter((s) => s <= hi && s >= lo)
        list.push({
          name: `barre ${hi}-${lo} fret ${fret}`,
          set: {
            frets: strings.map((s) => (held.includes(s) ? fret : null)),
            fingers: Object.fromEntries(held.map((s) => [s, 1])),
          },
        })
      }
  for (const string of strings)
    for (let finger = 1; finger <= 4; finger++)
      for (let fret = 1; fret <= notes; fret++)
        list.push({
          name: `string ${string} fret ${fret} ${digits[finger]}`,
          set: {
            frets: strings.map((s) => (s === string ? fret : null)),
            fingers: { [string]: finger },
          },
        })
  for (const root of roots)
    for (const kind of kinds)
      for (const bass of [5, 6])
        list.push({
          name: `${root + kind}/${bass}`,
          set: voicing(
            root + kind,
            kind && kind !== 'm' ? 'seventh' : 'barre',
            bass,
          ).set,
        })
  for (const [name, [frets, fingers]] of Object.entries(open))
    list.push({
      name: 'open ' + name,
      set: {
        frets: [...frets].map((f) => (f === 'x' ? null : +f)),
        fingers: Object.fromEntries(
          [...fingers].flatMap((d, i) => (+d ? [[6 - i, +d]] : [])),
        ),
      },
    })
  // A chord with a barre meets the body as well.
  return list.filter(({ set: { frets, fingers } }) => {
    const motions = frets.flatMap((fret, i) =>
      fret === null ? [] : [{ s: 6 - i, fret }],
    )
    return !barreTooHigh(spec, motions, fingers)
  })
}
const hands = new Hands()
let bad = 0,
  inspect
for (const spec of models) {
  const list = shard(grips(spec))
  const parts = await guitarParts(spec.id)
  for (const { name, set } of list) {
    const { o, rows } = phrase(spec, [{ at: 0, set }, { at: 500 }])(0)
    if (outOfReach[spec.id].includes(name) && gripIssue(o)) continue
    const pose = perform(o, rows, 'fret').fret
    const joints = measure(pose)
    const found = faults(joints)
    // Pressing down, a folded finger works from a knuckle that bends forward.
    // Bent back at the knuckle it is a claw, with nothing behind the fingertip.
    for (const d of new Set(Object.values(set.fingers))) {
      const { mcp, pip } = joints[digits[d]]
      if (pip > 60 && mcp < -12)
        found.push({ digit: digits[d], joint: 'claw', value: mcp })
    }
    const wrist = wristUse(pose)
    // The back of the hand faces out from the strings or the neck. Facing the
    // headstock, the whole hand is inside out.
    const facing = new T.Vector3()
      .setFromMatrixColumn(pose.bones[0], 2)
      .normalize()
    if (facing.x * 0.5 + facing.y < 0.1 || facing.z < -0.7)
      found.push({ digit: 'hand', joint: 'insideOut', value: facing.z })
    const turned = forearm(pose)
    if (turned > palmUp)
      found.push({ digit: 'hand', joint: 'forearm', value: turned })
    if (wrist > 1) found.push({ digit: 'hand', joint: 'wrist', value: wrist })
    const deep = name.startsWith('barre') ? inBody(pose, parts) : 0
    if (deep > deepest)
      found.push({ digit: 'palm', joint: 'inside the body', value: deep })
    hands.update(o, rows)
    inspect ??= inspectHand(hands, 'left')
    for (const { pair } of inspect(parts))
      found.push({ digit: 'through', joint: pair, value: 0 })
    if (!found.length) continue
    bad++
    console.log(
      spec.id,
      name + ':',
      found
        .map((f) =>
          f.digit === 'through'
            ? 'through ' + f.joint
            : `${f.digit} ${f.joint} ${f.value.toFixed(1)}`,
        )
        .join(', '),
    )
  }
  console.log(spec.id, list.length, 'grips checked')
}
assert.equal(bad, 0, bad + ' grips no player could hold')
