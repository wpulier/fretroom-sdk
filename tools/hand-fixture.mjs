import './hand-data.mjs'
import { automaticSong } from '../examples/performance-lab/scores.js'
import fs from 'node:fs'
const { initial, patchState, sounding } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
import { stringsAt } from '../src/performance.ts'
export const { Hands } = await import('../src/hands.ts')
const read = (name) => JSON.parse(fs.readFileSync('public/' + name + '.json'))
export const specs = {
  electric: read('models/electric'),
  acoustic: read('models/acoustic'),
}
// Long checks can run one guitar or one slice per process: MODEL=acoustic,
// SHARD=2/4. The default still covers everything in a single run.
if (process.env.MODEL && !specs[process.env.MODEL])
  throw Error('MODEL must be electric or acoustic')
export const models = Object.values(specs).filter(
  (s) => !process.env.MODEL || s.id === process.env.MODEL,
)
const [part, parts] = (process.env.SHARD ?? '1/1').split('/').map(Number)
if (!(part >= 1 && part <= parts)) throw Error('SHARD must look like 1/4')
export const shard = (list) => list.filter((_, i) => i % parts === part - 1)
const C = { frets: [null, 3, 2, 0, 1, 0], fingers: { 5: 3, 4: 2, 2: 1 } }
const Am = { frets: [null, 0, 2, 2, 1, 0], fingers: { 3: 3, 4: 2, 2: 1 } }
export function phrase(spec, cues, loop = false) {
  const base = patchState(
    initial(),
    {
      instrument: spec.id,
      hands: 'both',
      rig: { body: { visible: true, follow: 1 } },
    },
    specs,
  )
  const seq = score(
    base,
    cues ??
      [C, Am, C]
        .flatMap((set, i) => [
          {
            at: i * 1000,
            set,
            actions: [{ type: 'strum', direction: 'down', spread: 22 }],
          },
          {
            at: i * 1000 + 510,
            actions: [
              {
                type: 'strum',
                direction: 'up',
                strings: [1, 2, 3, 4],
                spread: 19,
              },
            ],
          },
        ])
        // Include the next downstroke so the last return swings through loop zero.
        .concat(
          {
            at: 3000,
            set: C,
            actions: [{ type: 'strum', direction: 'down', spread: 22 }],
          },
          { at: 3100 },
        ),
    specs,
  )
  return function sample(time) {
    const state = seq.sample(time)
    const motions = sounding(state, spec.scale).map((n) => ({
      s: n.s,
      fret: n.actual,
      bend: state.bends[n.s] ?? 0,
      hz: 440 * 2 ** ((n.midi + n.cents / 100 - 69) / 12),
    }))
    const o = { spec, ...state, motions, ...seq.gestures(time, loop) }
    const rows = stringsAt(o)
    return { o, rows }
  }
}

const { planFingerings } = await import('../src/fingering.ts')
export function generatedSong(song, spec) {
  return process.env.GENERATED
    ? automaticSong(song, spec.id, planFingerings)
    : song
}
