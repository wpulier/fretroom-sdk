// Contact has two independent witnesses. The pick must meet the moving
// wire at the pluck, while the outside of the hand rests by the saddle.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import * as T from 'three/webgpu'
import { Hands, phrase, models, specs } from './hand-fixture.mjs'
import { inspectHand, guitarParts } from './pick-intersections.mjs'
import { pickGap, pickIssue } from '../examples/performance-lab/measure.js'
import { wristUse } from './posture-lib.mjs'
import { faults, measure } from './anatomy-measure.mjs'
const { resolveMusic } = await import('../src/authoring.ts')
const { perform } = await import('../src/hands.ts')
const { kernels } = await import('../src/hands/kernels.ts')
const { excitation } = await import('../src/touch.ts')
const { score } = await import('../src/score.ts')
const { initial } = await import('../src/program.ts')
const { palmRest } = await import('../src/hands/picking-stroke.ts')
const mode = process.argv[2]
if (!mode) {
  const run = (backend) =>
    execFileSync(process.execPath, [process.argv[1], backend], {
      encoding: 'utf8',
    })
  const js = run('js')
  assert.equal(run('wasm'), js)
  console.log(
    'PASS palm contact, blade clearance, pitch damping, seek and skin parity',
  )
} else {
  if (mode === 'js')
    WebAssembly.Module = class {
      constructor() {
        throw new WebAssembly.CompileError('JS fallback')
      }
    }
  assert.equal(!!kernels(), mode === 'wasm')
  const hands = new Hands(),
    inspect = inspectHand(hands)
  const mute = { type: 'palmMute', string: 6 }
  const pluck = { type: 'pluck', string: 5 }
  const frets = [0, 0, 0, 0, 0, 0]
  for (const actions of [
    [mute, pluck],
    [pluck, mute],
    [{ ...mute, player: 'thumb' }],
    [{ ...mute, hybrid: true }],
  ]) {
    assert.throws(
      () =>
        score(
          initial(),
          [{ at: 0, set: { frets }, actions }, { at: 700 }],
          specs,
        ),
      /palm mute/,
    )
  }
  const note = { string: 5, fret: 3, technique: 'palmMute' }
  const song = (notes, style, stroke) =>
    resolveMusic({
      kind: 'tab',
      style,
      bpm: 128,
      events: [{ notes, duration: 1, ...(stroke && { stroke }) }],
    })
  assert(!song([note], 'hybrid').ok)
  assert(!song([note], 'fingerstyle').ok)
  assert(!song([note, { string: 4, fret: 0 }], 'pick').ok)
  assert(!song([note], 'pick', 'down').ok)
  assert(!song([{ ...note, player: 'index' }], 'pick').ok)
  const parsed = song([note])
  assert(parsed.ok, JSON.stringify(parsed.issues))
  const action = parsed.arrangement.cues.flatMap((c) => c.actions ?? [])[0]
  assert.equal(action.type, 'palmMute')
  assert.equal(action.player, 'pick')
  for (const spec of models) {
    const solids = await guitarParts(spec.id)
    const pitch = {
      kind: spec.id,
      player: 'pick',
      string: 6,
      fret: 0,
      contact: 'free',
      velocity: 0.86,
      hz: 82.4,
    }
    const dry = excitation({ ...pitch, technique: 'pluck' })
    const damp = excitation({ ...pitch, technique: 'palmMute' })
    const dead = excitation({ ...pitch, technique: 'dead', contact: 'touch' })
    assert(dead.decay < damp.decay && damp.decay < dry.decay)
    assert(dead.cutoff < damp.cutoff && damp.cutoff < dry.cutoff)
    assert(damp.amplitude >= 0.85 * dry.amplitude && damp.attack === dry.attack)
    const imprint = () =>
      createHash('sha256')
        .update(hands.right.geometry.attributes.position.array)
        .digest('hex')
    for (const direction of ['down', 'up'])
      for (let string = 1; string <= 6; string++) {
        const play = phrase(spec, [
          { at: 0, set: { frets } },
          { at: 240, actions: [{ type: 'palmMute', string, direction }] },
          { at: 800 },
        ])
        const poseAt = (t) => {
          const { o, rows } = play(t)
          hands.update({ ...o, hands: 'pick' }, rows)
          return rows
        }
        const rows = poseAt(240)
        assert.equal(pickIssue(pickGap(T, hands.pick, rows[6 - string])), null)
        const hits = inspect(solids, rows, true)
        assert.deepEqual(
          hits.map((hit) => hit.pair),
          ['palm/string.' + string],
          spec.id + ' ' + string + ' ' + direction,
        )
        const fromBridge = rows[6 - string].saddle[2] - hits[0].at[2]
        assert(fromBridge > 0 && fromBridge < 35, fromBridge)
        // Check both sides of the stroke. The folded ring finger sweeps
        // past the selector on approach and again as the heel comes up.
        const before = imprint()
        if (spec.id === 'electric') {
          for (const t of [130, 390]) {
            const at = poseAt(t)
            assert.deepEqual(
              inspect(solids, at, false).filter((hit) =>
                /selector|lever/.test(hit.pair),
              ),
              [],
              [string, direction, t].join(' '),
            )
          }
        }
        poseAt(620)
        poseAt(80)
        poseAt(240)
        assert.equal(imprint(), before)
        console.log(before)
        for (let t = 100; t <= 540; t += 8) {
          const { o, rows } = play(t)
          const { right, report } = perform(
            { ...o, hands: 'pick' },
            rows,
            'pick',
          )
          if (t === 236 && string >= 5) {
            // The ring finger should stay curled when the heel is loaded.
            // Compare reach to the sum of the three links for any hand size.
            const [a, b, c, d] = report.pick.fingers.ring.map(
              (p) => new T.Vector3(...p),
            )
            const length = a.distanceTo(b) + b.distanceTo(c) + c.distanceTo(d)
            assert(
              a.distanceTo(d) < 0.86 * length,
              'extended ring finger during palm mute',
            )
          }
          assert(
            wristUse(right) <= 1,
            spec.id + ' ' + string + ' ' + direction + ' ' + t,
          )
          assert.deepEqual(faults(measure(right)), [])
        }
      }
    // Direction changes, two skipped strings and heel lift on the next
    // unmuted stroke. Cover the late-upstroke wrist peak between attacks.
    for (const spacing of [95, 150, 250, 340]) {
      const sequence = [
        [6, 0],
        [6, 1],
        [5, 1],
        [6, 1],
        [4, 1],
        [2, 1],
        [1, 1],
        [2, 1],
        [3, 0],
        [2, 1],
        [5, 1],
        [2, 0],
        [6, 0],
      ]
      const events = sequence.map(([string, rest], i) => ({
        at: 300 + i * spacing,
        actions: [
          {
            type: rest ? 'palmMute' : 'pluck',
            string,
            player: 'pick',
            direction: i % 2 ? 'up' : 'down',
          },
        ],
      }))
      const at = phrase(spec, [
        { at: 0, set: { frets } },
        ...events,
        { at: events.at(-1).at + 400 },
      ])
      for (let t = events[8].at; t <= events[11].at + 60; t += 6) {
        const { o, rows } = at(t)
        const { right } = perform({ ...o, hands: 'pick' }, rows, 'pick')
        assert(
          wristUse(right) <= 1,
          [spec.id, spacing, t, wristUse(right)].join(' '),
        )
        assert.deepEqual(faults(measure(right)), [])
      }
    }
    for (const gap of [48, 110, 230, 320, 550]) {
      const actions = [pluck, mute, { ...mute, string: 3 }, pluck]
      const at = phrase(spec, [
        { at: 0, set: { frets } },
        ...actions.map((a, i) => ({ at: 240 + i * gap, actions: [a] })),
        { at: 720 + gap * 3 },
      ])
      for (const [i, a] of actions.entries()) {
        const t = 240 + i * gap,
          load = (t) => palmRest(at(t).o)?.amount ?? 0
        assert.equal(load(t), Number(a.type === 'palmMute'))
        assert(Math.abs(load(t - 0.0001) - load(t + 0.0001)) < 0.0001)
      }
    }
  }
}
