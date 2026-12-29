// Scales, arpeggios and chord patterns in any key, played with a pick, with
// pick and fingers, or with bare fingers. Notes go in and ordinary Fretroom
// cues come out. The SDK chooses the fingering and the stroke for each note.
import { roots, tuning, voicing } from './scores.js?v=f4b34b1c8583'
import { chordLabels } from './harmony.js?v=f4b34b1c8583'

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
      set: { root, frets: frets[i], fingers: fingers[i] },
      actions: plan[i],
    })),
    Math.round(run.length * tick),
  )
}

const jazz = /maj7|m7b5|dim7|7/
function shapeFor(name, near, shapes) {
  if (shapes[name]) return { label: name, set: { frets: shapes[name] } }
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

// What a bar of `eighths` sounds like over one chord. A bar in 6/8 has two beats, and a
// waltz has three.
function patternOf(strings, style, eighths, compound) {
  const [bass, ...rest] = strings
  const top = strings.slice(-3)
  const next = rest.find((s) => s < bass && !top.slice(1).includes(s)) ?? top[0]
  const threes = eighths === 6 || (compound && eighths % 3 === 0)
  let bar
  if (style === 'pick') {
    const down = { strings: rest, direction: 'down', velocity: 0.78 },
      up = { strings: [...top].reverse(), direction: 'up', velocity: 0.58 },
      low = (s, velocity) => ({ strings: [s], velocity })
    bar = !threes
      ? [
          low(bass, 0.86),
          [],
          down,
          up,
          low(next, 0.76),
          { ...up, velocity: 0.56 },
          { ...down, velocity: 0.8 },
          { ...up, velocity: 0.6 },
        ]
      : compound
        ? [low(bass, 0.86), [], up, down, [], up]
        : [low(bass, 0.86), [], down, up, { ...down, velocity: 0.74 }, up]
  } else {
    const [a, b, c] = top
    const plucked =
      style === 'hybrid'
        ? threes
          ? [[bass], [b], [c], top.slice(1), [c], [b]]
          : [[bass], [b, c], [next], [b], [bass], [b, c], [next], [c]]
        : (threes ? [bass, a, b, c, b, a] : [bass, a, b, c, next, c, b, a]).map(
            (s) => [s],
          )
    const accent = threes ? (compound ? 3 : 2) : 4
    bar = plucked.map((strings, i) => ({
      strings,
      velocity: i % accent ? 0.66 : 0.82,
    }))
  }
  return Array.from({ length: eighths }, (_, i) => bar[i % bar.length])
}
// One stroke of a strumming pattern: down through the whole chord, up through the top.
const strummed = (strings, mark, beat) =>
  mark === 'D'
    ? { strings, direction: 'down', velocity: beat ? 0.82 : 0.7 }
    : {
        strings: strings.slice(-4).reverse(),
        direction: 'up',
        velocity: beat ? 0.66 : 0.58,
      }

/**
 * Chords, one bar each. Eighth notes under the fingers, strums under a pick. `names` can
 * also be a list of `{ name, beats }`, in quarter notes. `strum` has a `D`, `U` or `-` for
 * every eighth of a bar, and goes on through the bar whatever the chord. `shapes` gives six
 * frets to a chord by its name.
 */
export function chords(
  sdk,
  {
    names,
    style,
    bpm = 92,
    instrument = 'acoustic',
    shapes = {},
    meter = '4/4',
    strum,
  },
) {
  const [over, under] = meter.split('/').map(Number)
  const eighths = (over * 8) / under
  const list = Array.isArray(names)
    ? names
    : names
        .trim()
        .split(/[\s|,]+/)
        .map((name) => ({ name, beats: eighths / 2 }))
  let near = 3
  const grips = list.map(({ name }) => {
    const grip = shapeFor(name, near, shapes)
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
  let start = 0
  const cues = grips.flatMap(({ label, set: { frets } }, n) => {
    const strings = frets.flatMap((f, i) => (f === null ? [] : [6 - i])),
      first = start,
      count = list[n].beats * 2
    start += count
    const own = patternOf(strings, style, eighths, under === 8)
    const groups = Array.from({ length: count }, (_, i) => {
      if (!strum) return own[i % eighths]
      const at = (first + i) % eighths
      return strum[at] === '-' ? [] : strummed(strings, strum[at], !(at % 2))
    })
    const plan = strum
      ? sdk.planPicking(groups, style === 'hybrid' ? 'pick' : style)
      : strokes(sdk, groups, style)
    // The hand changes with the first stroke, or in time when there is none.
    const change = plan.findIndex((actions) => actions.length)
    const silent = change < 0 || (change && !n)
    const grip = { ...chordLabels(label, frets), frets, fingers: fingers[n] },
      cue = { caption: label }
    return [
      ...(silent
        ? [{ at: Math.round(first * tick), ...cue, set: grip, actions: [] }]
        : []),
      ...plan.flatMap((actions, i) =>
        actions.length
          ? [
              {
                at: Math.round((first + i) * tick),
                ...cue,
                ...(i === change && !silent && { set: grip }),
                actions: actions.map((a) =>
                  a.type === 'strum'
                    ? { ...a, spread: Math.min(a.spread ?? 20, 20) }
                    : a,
                ),
              },
            ]
          : [],
      ),
    ]
  })
  return finish(cues, Math.round(start * tick))
}
