// Contact tests can pass while a thumb slides out of the palm. Check the
// joints themselves: seated bases, sourced ranges, hinges that only hinge,
// the thumb in front of the index, and smooth joint angles at 1 ms.
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { phrase, models } from './hand-fixture.mjs'
import {
  measure,
  faults,
  digits,
  table,
  playing,
  hingeFrames,
} from './anatomy-measure.mjs'
import { verifyHandAsset } from './check-hand-asset.mjs'
import { studies } from '../examples/performance-lab/takes.js'
import { library, arrange } from '../examples/performance-lab/scores.js'
const { perform } = await import('../src/hands.ts')
const { anatomy } = await import('../src/hands/bind.ts')
const { rig } = await import('../src/hands/assets/rig.ts')
const only = process.env.HAND
assert.ok(!only || ['pick', 'fret'].includes(only), 'HAND is pick or fret')
const open = { frets: [0, 0, 0, 0, 0, 0] }
const pluck = (player, string, velocity = 0.8) => ({
  type: 'pluck',
  player,
  string,
  velocity,
})
const names = { T: 'thumb', I: 'index', M: 'middle', R: 'ring' }
// "T6+M1 . T4 I2" is a pinch, a rest and two single notes.
export function passage(text, step = 170, velocity) {
  return [
    { at: 0, set: open },
    ...text.split(' ').flatMap((beat, i) =>
      beat === '.'
        ? []
        : [
            {
              at: 400 + i * step,
              actions: beat
                .split('+')
                .map((x) => pluck(names[x[0]], Number(x[1]), velocity)),
            },
          ],
    ),
    { at: 1400 + text.split(' ').length * step },
  ]
}
const strum = (at, direction, strings) => ({
  at,
  actions: [
    { type: 'strum', direction, spread: 24, ...(strings && { strings }) },
  ],
})
export const passages = {
  travis: passage(
    'T6+M1 . T4 I2 T6 M1 T4 I2 T5+M2 . T4 I3 T5 M2 T4 I3 T6+I2+M1 T4 T5 T4',
  ),
  'travis, slow and soft': passage('T6 T4 I2 T6 M1 T5 T4', 420, 0.35),
  'travis, fast': passage(
    'T6 I2 T4 M1 T6 I2 T4 M1 T5 I3 T4 M1 T5 I2 T4 M1',
    108,
  ),
  pinches: passage('T6+I1 T6+I3+M2 T5+I2+M1 T4+I3+M2+R1 T6+M1 T4+M2', 330),
  arpeggio: passage('T5 I3 M2 R1 M2 I3 T6 I3 M2 R1 M2 I3', 190),
  flatpick: [
    { at: 0, set: open },
    ...[6, 5, 4, 3, 2, 1, 2, 4, 6].map((string, i) => ({
      at: 300 + 160 * i,
      actions: [{ type: 'pluck', string, direction: i % 2 ? 'up' : 'down' }],
    })),
    { at: 2400 },
  ],
  strums: [
    { at: 0, set: open },
    ...[0, 1, 2, 3, 4, 5].map((i) =>
      strum(300 + 260 * i, i % 2 ? 'up' : 'down'),
    ),
    { at: 2400 },
  ],
  hybrid: studies()[6].cues,
}
// Moving the palm by hand must not pull a digit off it.
const nudge = { offset: [2, 3, -3], rotation: [0, 6, 0] }
passages['flatpick, palm moved'] = passages.flatpick.map((cue) =>
  cue.at ? cue : { ...cue, set: { ...open, rig: { pick: nudge } } },
)
// A steady gesture changes speed gradually. This is the largest change in
// joint speed allowed between two frames that are 1 ms apart, in degrees.
const jerk = 1.5
const problems = []
const peaks = {}
const vec = (p) => new T.Vector3(...p)
function record(where, list) {
  for (const f of list) {
    const key = [...where.slice(0, 2), f.digit, f.joint].join(' · ')
    const old = peaks[key]
    if (!old) problems.push(key)
    if (!old || Math.abs(f.value) > Math.abs(old.value))
      peaks[key] = {
        value: +f.value.toFixed(1),
        at: where[2],
        count: (old?.count ?? 0) + 1,
      }
    else old.count++
  }
}
// The thumb works on the neck side of the index. Compare the last links as
// tapered capsules, with radii measured on the rest mesh.
const girth = { thumb: [10, 8.8, 6.6], index: [8.3, 7.2, 5.6] }
export function crossing(fingers) {
  const [a, b] = [fingers.thumb, fingers.index].map((p) => p.map(vec))
  let gap = Infinity
  const n = 12
  for (let i = 1; i < 3; i++)
    for (let j = 1; j < 3; j++)
      for (let u = 0; u <= n; u++)
        for (let v = 0; v <= n; v++) {
          const radius =
            T.MathUtils.lerp(girth.thumb[i - 1], girth.thumb[i], u / n) +
            T.MathUtils.lerp(girth.index[j - 1], girth.index[j], v / n)
          const p = a[i].clone().lerp(a[i + 1], u / n)
          const q = b[j].clone().lerp(b[j + 1], v / n)
          gap = Math.min(gap, p.distanceTo(q) - radius)
        }
  return { gap, ahead: b[3].z - a[3].z }
}
function check(spec, name, cues, side) {
  const right = side === 'pick'
  const sample = phrase(spec, cues)
  const end = cues.at(-1).at
  for (let t = 0; t <= end; t += 12) {
    const { o, rows } = sample(t)
    const pose = perform(o, rows, right ? 'pick' : 'fret')[
      right ? 'right' : 'fret'
    ]
    const found = faults(measure(pose))
    if (right && !/flatpick|strums|hybrid/.test(name)) {
      const { gap, ahead } = crossing(pose.report.fingers)
      const pinched = o.strokes?.filter((h) => h.player && Math.abs(h.age) < 30)
      if (pinched?.some((h) => h.player === 'thumb') && ahead < 4)
        found.push({
          digit: 'thumb',
          joint: 'behind the index (mm)',
          value: ahead,
        })
      if (gap < -1)
        found.push({
          digit: 'thumb',
          joint: 'overlaps the index (mm)',
          value: gap,
        })
    }
    record([spec.id, side + ' ' + name, t], found)
  }
  if (right && !/flatpick|strums|hybrid/.test(name))
    for (const { at, actions } of cues) {
      if (!actions) continue
      const { o, rows } = sample(at)
      const angles = measure(perform(o, rows, 'pick').right)
      const found = []
      for (const { player } of actions)
        for (const [joint, band] of Object.entries(playing)) {
          const value = angles[player][joint]
          if (value !== undefined && (value < band.min || value > band.max))
            found.push({
              digit: player,
              joint: joint + ' at the attack',
              value,
            })
        }
      record([spec.id, side + ' ' + name, at], found)
    }
  // One full gesture at 1 ms. The step between frames may grow or shrink,
  // but it may not jump.
  let last, step
  for (let t = 380; t <= Math.min(end, 1180); t++) {
    const { o, rows } = sample(t)
    const now = measure(
      perform(o, rows, right ? 'pick' : 'fret')[right ? 'right' : 'fret'],
    )
    const next = {}
    for (const d of digits)
      for (const [k, v] of Object.entries(now[d])) {
        if (!last) continue
        const delta = v - last[d][k]
        next[d + k] = delta
        if (step && Math.abs(delta - step[d + k]) > jerk)
          record(
            [spec.id, side + ' ' + name, t],
            [
              {
                digit: d,
                joint: k + ' jumps (°/ms)',
                value: delta - step[d + k],
              },
            ],
          )
      }
    if (last) step = next
    last = now
  }
}
// Blender is the only source of joint axes and limits. Its hinges must sit
// square to their bones, and its limits inside the published ranges.
verifyHandAsset()
{
  const { hinge, limits } = rig
  const { rest } = anatomy()
  const bones = Array.from({ length: 17 }, () => new T.Matrix4())
  const fingers = Object.fromEntries(
    digits.map((d, i) => [d, rest[i].map((p) => p.toArray())]),
  )
  const still = measure({ bones, report: { fingers } })
  const inside = ([low, high], { min, max }, name) =>
    assert.ok(
      low >= (min ?? -max) - 0.01 && high <= max + 0.01,
      name + ' exceeds its source: ' + [low, high],
    )
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 3; j++) {
      const axis = vec(hinge[i][j])
      const along = rest[i][j + 1].clone().sub(rest[i][j]).normalize()
      assert.ok(Math.abs(axis.length() - 1) < 1e-4)
      assert.ok(Math.abs(axis.dot(along)) < 1e-3, digits[i] + j + ' hinge')
      const [flex, roll, side] = limits[i][j]
      const name = digits[i] + ' ' + j
      if (j) {
        // Blender limits are measured from the rest pose.
        const bend =
          still[digits[i]][
            i ? ['', 'pip', 'dip'][j] : ['', 'thumbMcp', 'thumbIp'][j]
          ]
        inside(
          flex.map((v) => v + bend),
          table[i ? ['', 'pip', 'dip'][j] : ['', 'thumbMcp', 'thumbIp'][j]],
          name,
        )
        assert.deepEqual(
          [roll, side],
          [
            [0, 0],
            [0, 0],
          ],
          name + ' is a hinge',
        )
      } else if (i) {
        inside(flex, table.mcp, name)
        inside(roll, table.mcpTwist, name)
        inside(side, table.mcpSide, name)
      } else inside(roll, table.cmcTwist, name)
    }
  assert.deepEqual(faults(still), [], 'The rest pose is not neutral')
  assert.ok(hingeFrames()[0][2].pad.dot(vec([0.18, 0.8, -0.57])) > 0.95)
}
// The checks must catch a hand that is wrong in each way they describe.
{
  const { o, rows } = phrase(models[0], passages.travis)(400)
  const healthy = perform(o, rows, 'pick').right
  const damage = (edit) => {
    const copy = {
      bones: healthy.bones.map((m) => m.clone()),
      report: structuredClone(healthy.report),
    }
    edit(copy)
    return faults(measure(copy)).map((f) => f.digit + '.' + f.joint)
  }
  const spin = (pose, digit, joint, axis, angle) => {
    const p = pose.report.fingers[digit].map(vec)
    const i = digits.indexOf(digit)
    const q = new T.Matrix4().makeRotationAxis(axis(p), angle)
    const turn = new T.Matrix4()
      .makeTranslation(p[joint])
      .multiply(q)
      .multiply(new T.Matrix4().makeTranslation(p[joint].clone().negate()))
    for (let j = joint; j < 3; j++) pose.bones[2 + 3 * i + j].premultiply(turn)
    for (let j = joint + 1; j < 4; j++)
      pose.report.fingers[digit][j] = p[j].applyMatrix4(turn).toArray()
  }
  const along = (k) => (p) => p[k + 1].clone().sub(p[k]).normalize()
  const upright = () => vec([0, 1, 0])
  assert.ok(
    damage((p) => (p.report.fingers.thumb[0][0] += 6)).includes('thumb.socket'),
  )
  assert.ok(
    damage((p) => spin(p, 'index', 1, along(1), 0.35)).includes(
      'index.pipTwist',
    ),
  )
  assert.ok(
    damage((p) => spin(p, 'index', 1, upright, 0.5)).some((f) =>
      /index.pip/.test(f),
    ),
  )
  assert.ok(
    damage((p) => spin(p, 'thumb', 0, along(0), 1.2)).includes(
      'thumb.cmcTwist',
    ),
  )
  // Lay the thumb tip over the index, then behind it.
  const fingers = structuredClone(healthy.report.fingers)
  assert.ok(crossing(fingers).gap > 0)
  const shift = fingers.index[3].map((v, k) => v - fingers.thumb[3][k])
  for (const p of fingers.thumb) p.forEach((v, k) => (p[k] = v + shift[k]))
  assert.ok(crossing(fingers).gap < -1)
  for (const p of fingers.thumb) p[2] += 9
  assert.ok(crossing(fingers).ahead < 4)
}
for (const spec of models) {
  if (only !== 'fret')
    for (const [name, cues] of Object.entries(passages))
      check(spec, name, cues, 'pick')
  if (only !== 'pick')
    for (const song of [library[0], library[1], library[4]])
      check(
        spec,
        song.title,
        arrange(song)
          .cues.slice(0, 14)
          .concat({ at: arrange(song).cues[14].at + 200 }),
        'fret',
      )
}
const rows = Object.entries(peaks).sort((a, b) => a[0].localeCompare(b[0]))
if (process.env.VERBOSE || rows.length)
  for (const [key, p] of rows)
    console.log(
      key.padEnd(74),
      String(p.value).padStart(8),
      'at',
      p.at,
      'ms ·',
      p.count,
      'frames',
    )
assert.equal(problems.length, 0, problems.length + ' anatomical faults')
console.log(
  'Joints seated, in range and continuous in',
  Object.keys(passages).length,
  'passages',
)
