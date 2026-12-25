// Scales, arpeggios and chord patterns in any key, played with a pick, with
// pick and fingers, or with bare fingers. Notes go in and ordinary Fretroom
// cues come out. The SDK chooses the fingering and the stroke for each note.
import { roots, tuning, voicing } from '../performance-lab/scores.js'

export const scales = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
}
export const arpeggios = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  7: [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
}
export const progressions = [
  'C Am F G',
  'Em D G A',
  'Am G F E',
  'Bb Gm Eb F',
  'Dm7 G7 Cmaj7 Am7',
  'Gmaj7 Em7 Am7 D7',
]
const mod = (n) => ((n % 12) + 12) % 12

// Every note of the set that one hand position reaches, low to high and back.
export function notesInPosition(root, steps) {
  const pitch = roots.indexOf(root)
  if (pitch < 0) throw Error('Unknown key ' + root)
  const home = mod(pitch - tuning[0])
  const wide = steps.includes(4) // Major shapes start with the second finger.
  // Keys rooted at the nut use the open strings, as a player would.
  const low = Math.max(0, wide ? home - 1 : home)
  const run = []
  for (let s = 6; s > 0; s--) {
    // The little finger stretches a fret for a note the next string can't give.
    const next = s > 1 ? tuning[7 - s] + low : Infinity
    for (let fret = low; fret < low + 5; fret++) {
      const note = tuning[6 - s] + fret
      if ((s === 6 && fret < home) || note >= next) continue
      if (steps.includes(mod(note - pitch)) && note > (run.at(-1)?.note ?? 0))
        run.push({ s, fret, note })
    }
  }
  return run
}

// Hybrid players give the top strings to the middle and ring fingers. Every
// other way of playing comes from the SDK's own planner.
function strokes(sdk, groups, style) {
  const plan = sdk.planPicking(groups, style === 'hybrid' ? 'pick' : style)
  if (style !== 'hybrid') return plan
  let turn = 0
  return groups.map(({ strings, velocity }, i) =>
    strings.length < 2 && strings[0] > 2
      ? plan[i]
      : strings.map((string) => ({
          type: 'pluck',
          string,
          player: (
            strings.length > 1 ? string === strings[0] : turn++ % 2 === 0
          )
            ? 'middle'
            : 'ring',
          direction: 'up',
          velocity,
        })),
  )
}

function finish(cues, duration) {
  // The next downbeat lets the hands get ready for the repeat.
  cues.push(
    { ...structuredClone(cues[0]), at: duration },
    { at: duration + 200 },
  )
  return { cues, duration }
}

/** One note at a time, up and down. `sdk` supplies planFingerings and planPicking. */
export function line(
  sdk,
  { root, steps, style, bpm = 100, instrument = 'acoustic', perBeat = 2 },
) {
  const up = notesInPosition(root, steps)
  const run = [...up, ...up.slice(1, -1).reverse()]
  const frets = run.map(({ s, fret }) =>
    [6, 5, 4, 3, 2, 1].map((n) => (n === s ? fret : null)),
  )
  const fingers = sdk.planFingerings(
    frets.map((frets) => ({ frets, instrument })),
  )
  const plan = strokes(
    sdk,
    run.map(({ s }, i) => ({ strings: [s], velocity: i % 4 ? 0.7 : 0.86 })),
    style,
  )
  const tick = 60000 / bpm / perBeat
  return finish(
    run.map(({ note }, i) => ({
      at: Math.round(i * tick),
      caption: roots[mod(note)],
      set: { frets: frets[i], fingers: fingers[i] },
      actions: plan[i],
    })),
    Math.round(run.length * tick),
  )
}

const jazz = /maj7|m7b5|dim7|7/
function shapeFor(name, near) {
  if (!jazz.test(name)) {
    try {
      return voicing(name, 'open')
    } catch {}
  }
  const style = jazz.test(name) ? 'seventh' : 'barre'
  const options = [6, 5].map((s) => voicing(name, style, s))
  const place = ({ set }) => Math.min(...set.frets.filter((f) => f !== null))
  return options.sort(
    (a, b) => Math.abs(place(a) - near) - Math.abs(place(b) - near),
  )[0]
}

/** A chord to a bar. Eighth notes under the fingers, strums under a pick. */
export function chords(
  sdk,
  { names, style, bpm = 92, instrument = 'acoustic' },
) {
  const words = names.trim().split(/[\s|,]+/)
  let near = 3
  const grips = words.map((name) => {
    const grip = shapeFor(name, near)
    near = Math.min(...grip.set.frets.filter((f) => f !== null))
    return grip
  })
  // Keep the usual fingering of each chord. Where this neck will not take it,
  // the planner finds another.
  const usual = ({ set: { frets, fingers } }) => {
    try {
      return sdk.planFingerings([{ frets, fingers, instrument }])[0]
    } catch {
      return undefined
    }
  }
  const fingers = sdk.planFingerings(
    grips.map((grip) => ({
      frets: grip.set.frets,
      fingers: usual(grip),
      instrument,
    })),
  )
  const tick = 30000 / bpm
  const cues = grips.flatMap(({ label, set: { frets } }, bar) => {
    const strings = frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
    const [bass, ...rest] = strings
    const top = strings.slice(-3)
    const next =
      rest.find((s) => s < bass && !top.slice(1).includes(s)) ?? top[0]
    const groups =
      style === 'pick'
        ? [
            { strings: [bass], velocity: 0.86 },
            [],
            { strings: rest, direction: 'down', velocity: 0.78 },
            { strings: [...top].reverse(), direction: 'up', velocity: 0.58 },
            { strings: [next], velocity: 0.76 },
            { strings: [...top].reverse(), direction: 'up', velocity: 0.56 },
            { strings: rest, direction: 'down', velocity: 0.8 },
            { strings: [...top].reverse(), direction: 'up', velocity: 0.6 },
          ]
        : (style === 'hybrid'
            ? [
                [bass],
                top.slice(1),
                [next],
                [top[1]],
                [bass],
                top.slice(1),
                [next],
                [top[2]],
              ]
            : [bass, top[0], top[1], top[2], next, top[2], top[1], top[0]].map(
                (s) => [s],
              )
          ).map((strings, i) => ({ strings, velocity: i % 4 ? 0.66 : 0.82 }))
    return strokes(sdk, groups, style).flatMap((actions, i) =>
      actions.length
        ? [
            {
              at: Math.round((8 * bar + i) * tick),
              caption: label,
              ...(i ? {} : { set: { frets, fingers: fingers[bar] } }),
              actions: actions.map((a) =>
                a.type === 'strum'
                  ? { ...a, spread: Math.min(a.spread ?? 20, 20) }
                  : a,
              ),
            },
          ]
        : [],
    )
  })
  return finish(cues, Math.round(8 * words.length * tick))
}
