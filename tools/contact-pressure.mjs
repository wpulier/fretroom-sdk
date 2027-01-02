// Check skin, the actual wire and the audio schedule independently. A hand can
// have enough energy to pluck and still be on the wrong side of the wire.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { Hands, models, specs } from './hand-fixture.mjs'
const { score, scheduleAudio } = await import('../src/score.ts')
const { initial, patchState, sounding } = await import('../src/program.ts')
const { pluckContacts } = await import('../src/hands.ts')
const { stringsAt } = await import('../src/performance.ts')
const { kernels } = await import('../src/hands/kernels.ts')

const backend = process.argv[2]
if (!backend) {
  const run = (mode) =>
    execFileSync(process.execPath, [process.argv[1], mode], {
      encoding: 'utf8',
    })
  const js = run('js')
  assert.equal(run('wasm'), js)
  console.log('PASS contact, nail recovery, audio scheduling and CPU parity')
} else {
  if (backend === 'js')
    WebAssembly.Module = class {
      constructor() {
        throw new WebAssembly.CompileError('JS fallback')
      }
    }
  assert.equal(!!kernels(), backend === 'wasm')
  const hand = new Hands()
  for (const spec of models) {
    const base = patchState(
      initial(),
      { instrument: spec.id, hands: 'both' },
      specs,
    )
    // The thumb has left the treble strings when the next bass draw begins.
    // Check both ends of that draw against the complete rendered fingertip.
    for (const [string, gap, spread] of [
      [6, 80, 12],
      [5, 90, 10],
      [4, 95, 15],
      [6, 120, 9],
      [5, 100, 5],
    ]) {
      const at = 400 + 3 * spread + gap
      const where = `${spec.id} brush to string ${string} in ${gap} ms`
      let checks = 0
      const seq = score(
        base,
        [
          { at: 0, set: { frets: [0, 0, 0, 0, 0, 0] } },
          {
            at: 400,
            actions: [
              {
                type: 'strum',
                player: 'thumb',
                direction: 'down',
                strings: [4, 3, 2, 1],
                spread,
              },
            ],
          },
          { at, actions: [{ type: 'pluck', player: 'thumb', string }] },
          { at: at + 450 },
        ],
        specs,
        (o, hits) => {
          const result = pluckContacts(o, hits)
          if (hits[0].at === at) {
            assert.deepEqual(pluckContacts(o, hits, true), [true], where)
            assert.deepEqual(result, [true], where)
            checks++
          }
          return result
        },
      )
      assert.equal(checks, 2, where)
      const calls = []
      scheduleAudio(
        {
          note(...args) {
            calls.push(args[4])
          },
        },
        seq,
        0,
        at + 450,
        0,
        1,
      )
      assert.equal(calls.length, 5, where)
      assert.equal(calls.at(-1), at / 1000, where)
      console.log(where, calls)
    }
    for (const [i, player] of [
      'thumb',
      'index',
      'middle',
      'ring',
      'pinky',
    ].entries()) {
      const string = [6, 3, 2, 1, 1][i]
      function stroke(control, hit) {
        const where = [spec.id, player, JSON.stringify(control)].join(' ')
        const seq = score(
          base,
          [
            {
              at: 0,
              set: {
                frets: [0, 0, 0, 0, 0, 0],
                rig: { pick: { fingers: { [player]: control } } },
              },
            },
            {
              at: 800,
              actions: [{ type: 'pluck', string, player, velocity: 0.85 }],
            },
            { at: 2400 },
          ],
          specs,
          pluckContacts,
        )
        const calls = []
        scheduleAudio(
          {
            note(...args) {
              calls.push(args[4])
            },
          },
          seq,
          0,
          2400,
          0,
          1,
        )
        assert.deepEqual(calls, hit ? [0.8] : [], where)
        const state = seq.sample(800)
        const motions = sounding(state, spec.scale).map((n) => ({
          s: n.s,
          fret: n.actual,
          hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
        }))
        function sample(age) {
          const o = { spec, ...state, motions, ...seq.gestures(800 + age) }
          const rows = stringsAt(o)
          if (age === 0) {
            const energy = o.strokes[0].release.energy
            assert.equal(energy > 0, !control.lift, where)
            assert.equal(
              pluckContacts(o, [{ s: string, player }], true)[0],
              hit,
              where,
            )
            assert.equal(
              Math.abs(
                rows[6 - string].pick[0] - rows[6 - string].pickRest[0],
              ) > 0.01,
              hit,
              where,
            )
          }
          hand.update(o, rows)
          return hand.right.userData.bends.array[i + 1].z
        }
        const times = [-12, 0, 4, 20, 85]
        const z = times.map(sample)
        assert.deepEqual(
          times.slice().reverse().map(sample).reverse(),
          z,
          where,
        )
        if (!hit)
          assert.ok(
            z.every((p) => p === 0),
            where + ' phantom nail pressure ' + z,
          )
        else {
          assert.ok(
            z[0] > 0 &&
              z[0] < z[1] &&
              z[1] > z[2] &&
              z[2] > z[3] &&
              z[3] > 0 &&
              z[4] === 0,
            where + ' pressure ' + z,
          )
        }
        console.log(where, z)
      }
      stroke({ lift: 7 }, false)
      stroke({ offset: [0, 12, 0] }, false)
      stroke({}, true)
    }
  }
  hand.dispose()
}
