// Measure the free return of the blade beyond the last wire. This is
// independent of the string deflection frames and the fretting solver.
import assert from 'node:assert/strict'
import { models, phrase, specs } from './hand-fixture.mjs'
const { pickStroke } = await import('../src/hands/picking-stroke.ts')
const { score } = await import('../src/score.ts')
const { initial } = await import('../src/program.ts')
const { pluckContacts } = await import('../src/hands.ts')
const { perform } = await import('../src/hands/perform.ts')

let checks = 0
for (const spec of models)
  for (const direction of ['up', 'down'])
    for (const spread of [10, 18, 33]) {
      const sign = direction === 'up' ? -1 : 1
      const brush = (strings, silent = []) => {
        const frets = Array.from({ length: 6 }, (_, i) =>
          silent.includes(6 - i) ? null : 0,
        )
        const order = sign > 0 ? strings : [...strings].reverse()
        const cues = [
          { at: 0, set: { frets } },
          {
            at: 400,
            actions: [
              { type: 'strum', strings: order, player: 'pick', direction, spread },
            ],
          },
          { at: 1500 },
        ]
        const sample = phrase(spec, cues)
        const plan = score(
          { ...initial(), instrument: spec.id },
          cues,
          specs,
          pluckContacts,
        )
        const active = order.filter((s) => !silent.includes(s))
        const span = Math.max(...active) - Math.min(...active)
        assert.ok(plan.voices.every((v) => v.sweep?.span === span))
        assert.deepEqual(
          plan.voices.map((v) => [v.s, v.at, !!v.missed]),
          active.map((s, i) => [s, 400 + i * spread, false]),
        )
        const blade = (ms) => {
          const { o, rows } = sample(ms)
          return pickStroke(o, rows).point.x
        }
        const end = plan.voices.at(-1).at
        const last = blade(end)
        const path = Array.from({ length: 71 }, (_, i) =>
          sign * (blade(end + 4 * i) - last),
        )
        assert.ok(path[1] > 0 && Math.min(...path) >= -0.01)
        assert.equal(blade(end), last)
        checks++
        return Math.max(...path)
      }
      const wide = brush([6, 5, 4, 3, 2, 1])
      const three = brush([4, 3, 2])
      const context = [spec.id, direction, spread].join(' ')
      assert.ok(wide > 20, context)
      for (const pair of [[6, 5], [4, 3], [2, 1]]) {
        const two = brush(pair)
        assert.ok(
          two > 5 && two < 20 && two < three && three < wide,
          context + ' travel beyond two, three and six wires ' + [two, three, wide],
        )
      }
      // Count the space between the outer sounded wires. A skipped string
      // spans as much room as a sounding one. A muted edge adds no travel.
      // Skipping the middle wire changes the angle of the blade at
      // release slightly. Compare its travel within one wire diameter.
      assert.ok(Math.abs(brush([4, 2]) - three) < 0.25, context)
      assert.equal(brush([6, 5, 4, 3, 2], [6, 5, 4]), brush([3, 2]), context)
    }
console.log('PASS', checks, 'narrow and wide brush paths, contacts and onset times')

// The fingers can turn a small brush without carrying the wrist across
// the whole neck. Measure real joints through the return as well as the hit.
for (const spec of models)
  for (const gap of [156, 282, 422])
    for (const bass of [2, 4, 6]) {
      const sample = phrase(spec, [
        { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] } },
        ...Array.from({ length: 5 }, (_, i) => ({
          at: 240 + i * gap,
          actions: [
            {
              type: 'strum',
              direction: i % 2 ? 'up' : 'down',
              strings: i % 2 ? [bass - 1, bass] : [bass, bass - 1],
              player: 'pick',
              spread: 23,
            },
          ],
        })),
        { at: 240 + 6 * gap },
      ])
      const palm = []
      const wrist = []
      for (let t = 190 + gap; t <= 290 + 3 * gap; t += 10) {
        const { o, rows } = sample(t)
        const { pick } = perform(o, rows, 'pick').report
        const { index, middle, ring, pinky } = pick.fingers
        palm.push(
          (index[0][0] + middle[0][0] + ring[0][0] + pinky[0][0]) / 4,
        )
        wrist.push(pick.wrist[0])
      }
      const travel = (a) => Math.max(...a) - Math.min(...a)
      const sweep = travel(palm)
      const arm = travel(wrist)
      assert.ok(
        arm > 0 && arm < sweep && sweep > 10 && sweep < 35,
        [spec.id, gap, bass, 'wrist and palm travel in mm', arm, sweep].join(' '),
      )
    }
console.log('PASS alternating pairs on the bass, middle and treble strings')
