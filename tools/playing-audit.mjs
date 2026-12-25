// Watch both hands through whole pieces of music. Every few milliseconds,
// check that no part of a hand passes through the guitar or through itself,
// that each joint stays in the range a player has, that every written note
// sounds, and that nothing jumps. A finger that presses touches its string, one
// that holds a note stays on it, and one that waits stays low over the board.
// Looked at again in reverse order, every moment has to be the same.
//
// CLIPS=romance picks clips by name. REPORT=file.json keeps the worst moment of
// each fault, for the camera. PART=2/6 watches the second sixth of every piece,
// so the parts of a long song can run side by side.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three/webgpu'
import { Hands, phrase, models, shard } from './hand-fixture.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { measure, faults, digits } from './anatomy-measure.mjs'
import { wristUse } from './posture-lib.mjs'
import { clips } from './playing-clips.mjs'
const { perform } = await import('../src/hands.ts')
const { deform } = await import('../src/hands/deform.ts')
const { bladeRotation } = await import('../src/hands/picking-stroke.ts')
const { underside } = await import('../src/hands/joints.ts')
const { neckAt } = await import('../src/hands/fretting-hand.ts')
const { prepared } = await import('../src/hands/fretting-grip.ts')

const step = 5, // milliseconds between two looks at the joints
  look = Number(process.env.LOOK ?? 3) // joints steps between two looks at the skin
// The quickest fingers speed up at about 120 m/s². More than that between three
// looks, in millimetres, is a jump and not a movement.
const jump = 0.12 * step ** 2,
  fastest = 3 // metres a second
const only = process.env.CLIPS && new RegExp(process.env.CLIPS)
const light = (o) =>
  Object.values(o.rig?.fret?.fingers ?? {}).some(
    (f) => (f.pressure ?? 1) < 1 || f.lift,
  )
// Air under a pressed fingertip, its height while it holds a note as its finger
// turns, and how far and how high a waiting fingertip may go and how near the wood its
// bone may come, in millimetres. The flesh around it is some six thick.
const limits = { air: 0.1, lift: 4, place: 0.05, past: 5, high: 24, near: 5 }
const [part, of] = (process.env.PART ?? '1/1').split('/').map(Number)
if (!(part >= 1 && part <= of)) throw Error('PART must look like 1/4')
const report = []
let bad = 0
for (const spec of models) {
  const parts = await guitarParts(spec.id)
  const hands = new Hands()
  let inspect
  for (const { name, cues, loop } of shard(clips(spec)).filter(
    (c) => !only || only.test(c.name),
  )) {
    const sample = phrase(spec, cues)
    const end = Math.min(loop ?? cues.at(-1).at, cues.at(-1).at)
    const found = new Map()
    const note = (kind, t, value = 1) => {
      const f = found.get(kind)
      if (!f) found.set(kind, { count: 1, at: t, value })
      else {
        f.count++
        if (Math.abs(value) > Math.abs(f.value))
          Object.assign(f, { at: t, value })
      }
    }
    const trail = []
    const stills = []
    let held = new Map()
    const looks = Math.floor(end / step) + 1
    const from = Math.floor(((part - 1) * looks) / of),
      to = Math.floor((part * looks) / of)
    // The two looks before a part belong to the part before it. They only tell
    // this one how fast the hands are already moving.
    for (let i = Math.max(0, from - 2); i < to; i++) {
      const t = i * step
      const { o, rows } = sample(t)
      const { fret, right, pick, report: sides } = perform(o, rows, 'both')
      const place = {}
      for (const [side, pose] of [
        ['fret', fret],
        ['pick', right],
      ]) {
        if (i >= from) {
          for (const f of faults(measure(pose)))
            note(`${side} ${f.digit} ${f.joint}`, t, f.value)
          const use = wristUse(pose)
          if (use > 1) note(`${side} wrist`, t, use)
        }
        for (const d of digits)
          place[`${side} ${d}`] = pose.report.fingers[d][3]
        place[side + ' wrist'] = pose.report.wrist
        place[side + ' elbow'] = pose.report.elbow
      }
      trail.push(place)
      if (trail.length > 3) trail.shift()
      if (i >= from && trail.length > 1)
        for (const [who, now] of Object.entries(place)) {
          const last = trail.at(-2)[who]
          const speed = Math.hypot(...now.map((v, k) => v - last[k])) / step
          if (speed > fastest) note(who + ' too fast', t, speed)
          if (trail.length < 3) continue
          const kick = Math.hypot(
            ...now.map((v, k) => v - 2 * last[k] + trail[0][who][k]),
          )
          if (kick > jump) note(who + ' jumps', t - step, kick)
        }
      if (i < from || i % look) continue
      held = fingertips(o, rows, fret, held, (kind, v) =>
        note('fret ' + kind, t, v),
      )
      if (i % (40 * look) === 0) stills.push([t, JSON.stringify(sides)])
      // Only the shape of the skin matters here, so its colour is not worked out.
      deform(hands.left, fret, false, o, rows, undefined, true)
      hands.pick.visible = !!sides.plectrum
      if (hands.pick.visible) {
        hands.pick.position.copy(pick.point)
        hands.pick.quaternion.copy(bladeRotation(o, pick))
        for (const [d, digit] of ['thumb', 'index'].entries()) {
          const { root, tip } = hands.pick.userData.pads[d]
          root.value.fromArray(right.report.fingers[digit][2])
          tip.value.fromArray(right.report.fingers[digit][3])
        }
      }
      deform(
        hands.right,
        right,
        true,
        o,
        rows,
        hands.pick.visible ? hands.pick : undefined,
        true,
        pick.hybrid,
      )
      inspect ??= {
        fret: inspectHand(hands, 'left'),
        pick: inspectHand(hands, 'right'),
      }
      for (const side of ['fret', 'pick'])
        for (const { pair, at } of inspect[side](parts))
          note(`${side} ${pair.replace(/(studio|base)\./, '')}`, t, 1, at)
    }
    for (const [t, was] of stills.reverse()) {
      const { o, rows } = sample(t)
      if (JSON.stringify(perform(o, rows, 'both').report) !== was)
        note('not the same twice', t)
    }
    // Every struck string has to sound: held down, or open and left alone.
    for (const { at, set, actions = [] } of cues) {
      if (at > end || at >= to * step) break
      if (at < from * step) continue
      for (const a of actions)
        for (const s of a.strings ?? (a.string ? [a.string] : [])) {
          const { o, rows } = sample(at + 1)
          const row = rows[6 - s]
          const written = o.frets?.[6 - s]
          if (written == null) note('string ' + s + ' struck but muted', at)
          // An authored pressure can ask for a mute or a near miss.
          else if (
            written > (o.capo ?? 0) &&
            row.contact !== 'pressed' &&
            !light(o)
          )
            note(`string ${s} not pressed (${row.contact})`, at)
        }
    }
    const list = [...found].sort((a, b) => b[1].count - a[1].count)
    if (list.length) bad++
    for (const [kind, f] of list)
      report.push({ model: spec.id, clip: name, kind, ...f })
    console.log(
      `${spec.id} ${name} (${Math.round(end / 100) / 10} s)`,
      list.length
        ? list
            .map(
              ([k, f]) =>
                `${k} ×${f.count} at ${f.at}` +
                (f.value === 1 ? '' : ` [${f.value.toFixed(2)}]`),
            )
            .join(' | ')
        : 'clean',
    )
  }
}
// What each fingertip of the fretting hand does at one moment. Returns the notes
// that are held without a break, for the next look.
function fingertips(o, rows, pose, held, note) {
  const next = o.transition,
    now = new Map(),
    ready = prepared(o, rows)
  const busy = new Set((o.legato ?? []).map((l) => digits[l.finger]))
  for (const row of rows) {
    const { string, fret, finger, pad, pressure } = row
    if (!finger || finger === 'thumb') continue
    const i = digits.indexOf(finger)
    const tip = pose.report.fingers[finger][3]
    const flat = rows.filter((r) => r.finger === finger).length > 1
    if (row.contact === 'pressed' && pressure > 0.95 && !flat) {
      const gap =
        tip[1] + underside(i, pose.bones[4 + 3 * i]).y - pad[1] - row.radius
      if (gap > limits.air) note(`${finger} in the air`, gap)
    }
    const kept =
      !next ||
      next.motions.some(
        (m) =>
          m.s === string &&
          m.fret === fret &&
          next.fingers[m.s] === o.fingers[m.s],
      )
    // A finger that a program lifts or lightens is not holding its note.
    const asked = o.rig?.fret?.fingers?.[finger]
    if (asked?.lift || (asked?.pressure ?? 1) < 1) continue
    if (!kept || o.slides?.[string] || fret % 1 || Math.abs(row.offset) > 0.05)
      continue
    const key = [string, fret, finger].join()
    const from =
      held.get(key) ?? (pressure > 0.95 && { high: tip[1], along: pad[2] })
    if (!from) continue
    now.set(key, from)
    // A barre that rolls up onto its tip gets lower. A lift counts from the lowest point.
    from.high = Math.min(from.high, tip[1])
    if (tip[1] - from.high > limits.lift)
      note(`${finger} lifts off a held note`, tip[1] - from.high)
    if (Math.abs(pad[2] - from.along) > limits.place)
      note(`${finger} slides along a held note`, pad[2] - from.along)
  }
  // Up by the body there is no room to wait over the board.
  if (pose.report.fingers.index[0][2] < 330)
    for (const finger of digits.slice(1)) {
      if (
        ready.has(finger) ||
        busy.has(finger) ||
        o.rig?.fret?.fingers?.[finger]
      )
        continue
      const [x, y, z] = pose.report.fingers[finger][3]
      const { half } = neckAt(o, z),
        past = x - half
      if (past > limits.past) note(`${finger} waits past the edge`, past)
      if (y > limits.high) note(`${finger} waits high`, y)
      // One that is on its way up from a string or down to one is that near.
      const near = Math.hypot(
        Math.max(0, Math.abs(x) - half),
        Math.max(0, y - 0.5),
      )
      if (near < limits.near && !rows.some((r) => r.finger === finger))
        note(`${finger} waits in the wood`, limits.near - near)
    }
  return now
}
if (process.env.REPORT)
  fs.writeFileSync(process.env.REPORT, JSON.stringify(report))
assert.equal(bad, 0, bad + ' pieces with something no player would do')
