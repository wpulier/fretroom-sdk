// Everything the Playground can show. A song, an exercise, a technique and a diagram are
// all the same kind of thing here: something with a title and with cues for the guitar.
import { fromCell, planFingerings, planPicking } from './sdk/guitar.js?v=119e95d1fa68'
import { songs, styles } from './songs.js?v=119e95d1fa68'
import { roots } from './scores.js?v=119e95d1fa68'
import { arpeggios, chords, line, progressions, scales } from './practice.js?v=119e95d1fa68'
import { lessonFor } from './example.js?v=119e95d1fa68'

export { songs, styles, progressions }
const sdk = { planFingerings, planPicking }

/* ------------------------------------------------------------- practice */

// `needs` names the fields under the guitar that belong to a piece.
export const drills = {
  scale: {
    title: 'Scale',
    small: 'Two octaves, up and down',
    needs: ['line', 'tempo'],
    kinds: scales,
  },
  arpeggio: {
    title: 'Arpeggio',
    small: 'The notes of a chord, one by one',
    needs: ['line', 'tempo'],
    kinds: arpeggios,
  },
  chords: {
    title: 'Chords',
    small: 'Type any chords',
    needs: ['chords', 'tempo'],
  },
  pattern: {
    title: 'Picking pattern',
    small: 'Write your own',
    needs: ['pattern', 'tempo'],
  },
}

// Strings in eighth notes, the tempo, and the frets from the low E string.
export const patterns = {
  Travis: ['Travis picking', '6 3 4 1 6+2 3 4 2', 92, '0 2 2 1 0 0'],
  Fingerstyle: ['Fingerstyle', '6+1 3 2 3 5+1 3 2 3', 88, '0 2 2 0 0 0'],
  Strum: ['Strumming', 'D - D U - U D U', 96, '0 2 2 0 0 0'],
  Flatpick: ['Flatpicking', '6 5 4 3 2 1 2 3', 112, '0 2 2 0 0 0'],
  Hybrid: ['Hybrid picking', '6+2 3 4+1 3 5+2 3 4+1 3', 90, '0 2 2 0 0 0'],
}
const said = { thumb: 'Thumb', index: 'Index', middle: 'Middle', ring: 'Ring' }
function pickingPattern(name, { rhythm, bpm, voicing, bassOnly }) {
  const raw = voicing.trim().split(/\s+/)
  if (raw.length !== 6 || raw.some((x) => !/^(?:[xX]|\d|1\d|20)$/.test(x)))
    throw Error('Enter six frets from string 6 to 1. Use x for a muted string.')
  const frets = raw.map((x) => (/^x$/i.test(x) ? null : Number(x)))
  const strings = frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
  const tokens = rhythm.trim().toUpperCase().split(/\s+/)
  if (tokens.length > 64)
    throw Error('Use up to 64 eighth notes here, or edit the JSON for more.')
  const tick = 30000 / bpm
  const groups = tokens.map((token, i) => {
    if (token === '-') return []
    const m = /^([DU])?([1-6](?:\+?[1-6]){0,5})?$/.exec(token)
    if (!m || !token)
      throw Error(
        'Use string numbers, + for a pinch, D or U for a strum, and - to rest.',
      )
    const direction = m[1] && (m[1] === 'D' ? 'down' : 'up')
    const struck = m[2]
      ? m[2].replaceAll('+', '').split('').map(Number)
      : strings
    if (!struck.length || new Set(struck).size !== struck.length)
      throw Error('Choose distinct sounding strings for each stroke.')
    const muted = struck.find((s) => !strings.includes(s))
    if (muted)
      throw Error(
        `String ${muted} is muted. Change its fret or take it out of the pattern.`,
      )
    const sweeps = direction || (name === 'Strum' && struck.length > 1)
    return {
      strings: struck,
      direction,
      velocity: i % 4 === 0 ? 0.84 : i % 2 === 0 ? 0.72 : 0.62,
      ...(sweeps && {
        spread: Math.min(
          direction === 'up' ? 16 : 21,
          (tick * 0.55) / struck.length,
        ),
      }),
    }
  })
  const how =
    { Fingerstyle: 'fingerstyle', Travis: 'fingerstyle', Hybrid: 'hybrid' }[
      name
    ] ?? 'pick'
  let strokes = planPicking(groups, how)
  if (bassOnly && name === 'Travis')
    strokes = strokes.map((all) =>
      all.filter((a) => a.player === 'thumb' && a.type === 'pluck'),
    )
  if (!strokes.some((all) => all.length))
    throw Error('Give the pattern at least one note.')
  const caption = (a) =>
    a.type === 'strum'
      ? a.direction === 'up'
        ? 'Upstroke'
        : 'Downstroke'
      : `${said[a.player] ?? (a.direction === 'up' ? 'Up' : 'Down')}, string ${a.string}`
  return [
    {
      at: 0,
      set: {
        frets,
        rig: { plectrum: { openness: name === 'Strum' ? 0.77 : 0 } },
        physics: { sweep: 0.45 },
      },
    },
    // The loop starts and ends halfway between beats.
    ...strokes.flatMap((actions, i) =>
      actions.length
        ? [
            {
              at: Math.round((i + 0.5) * tick),
              caption: actions.map(caption).join(' and '),
              actions,
            },
          ]
        : [],
    ),
    { at: Math.round(tokens.length * tick) },
  ]
}

/* ----------------------------------------------------------- techniques */

// The cues are the ones that come with the SDK, in lessons/movement.json.
export const techniques = {
  Bend: 'Bend',
  Slide: 'Slide',
  Legato: 'Hammer-on and pull-off',
  Fret: 'Press and release',
  Pick: 'Alternate picking',
  Fingerstyle: 'Thumb and three fingers',
}
const clips = fetch(new URL('./sdk/lessons/movement.json', import.meta.url))
  .then((r) => r.json())
  .catch(() => [])

/* ------------------------------------------------------------ fretboard */

const at = (string, fret) => ({ string, fret })
// Every place that a scale uses, named by its degree. They are grey, and the root is
// black. The note that sounds is the one in colour.
const degrees = '1 ♭2 2 ♭3 3 4 ♭5 5 ♭6 6 ♭7 7'.split(' ')
export function mapOf(cues, root) {
  const home = typeof root === 'string' ? roots.indexOf(root) : root
  const places = new Map()
  for (const { set } of cues)
    set?.frets?.forEach((fret, i) => {
      if (fret === null) return
      const pitch = [40, 45, 50, 55, 59, 64][i] + fret
      const degree = degrees[(pitch - home + 12) % 12]
      places.set(i + ':' + fret, {
        ...at(6 - i, fret),
        text: degree,
        color: degree === '1' ? '#15171b' : '#5b616b',
        hideOnNote: true,
      })
    })
  return [...places.values()]
}
/** Diagrams. `input` says what a tap on the strings does. */
export const boards = {
  chord: {
    title: 'Chord shapes',
    about: 'Every shape of a chord, on three root strings. Tap a string.',
    guide: 'shape',
    needs: ['chord'],
    make: ({ shape }) => ({
      ...fromCell(shape),
      camera: { range: shape.range },
    }),
    name: ({ shape }) => shape.title,
  },
  barre: {
    title: 'Barre',
    about: 'One guide draws a barre across all six strings.',
    guide: 'shape',
    make: () => ({
      root: 'F',
      frets: [1, 3, 3, 2, 1, 1],
      guides: [{ kind: 'barre', from: at(6, 1), to: at(1, 1) }],
      camera: { range: [1, 4] },
    }),
  },
  scale: {
    title: 'Minor pentatonic',
    about: 'Every note in one position, by its degree, up and down.',
    guide: 'shape',
    mapped: true,
    root: 'A',
    make({ kind }) {
      const { cues } = line(sdk, {
        root: 'A',
        steps: scales['minor pentatonic'],
        style: 'pick',
        bpm: 84,
        instrument: kind,
      })
      const [first, ...rest] = cues.slice(0, -1)
      const set = { ...first.set, camera: { range: [4, 8] } }
      // The last note rings.
      return [{ ...first, set }, ...rest, { at: rest.at(-1).at + 1500 }]
    },
  },
  free: {
    title: 'Free play',
    about: 'Tap a fret to add a note, tap its dot to mute it, then strum.',
    guide: 'api',
    needs: ['free'],
    input: 'fret',
    make: () => ({
      root: 'C',
      labels: 'note',
      frets: [null, 3, 2, 0, 1, 0],
      camera: { range: [0, 5], orbit: null },
    }),
  },
  midi: {
    title: 'MIDI input',
    about: 'Notes from a keyboard or an app. These four keys stand in for one.',
    guide: 'midi',
    needs: ['midi'],
    input: 'select',
    make: () => ({
      labels: 'note',
      fingers: { 2: 1 },
      camera: { range: [4, 11] },
    }),
  },
  parts: {
    title: 'Guitar parts',
    about: 'Light up a fret, hide a string or change its color.',
    guide: 'api',
    view: 'neck',
    make: () => ({
      parts: {
        'fret.03': { lit: true },
        'string.3': { hidden: true },
        'string.6': { tint: '#fb9b5c' },
      },
      camera: { orbit: [0.3, 0.14], range: [2, 9] },
    }),
  },
  bend: {
    title: 'Moving diagram',
    about: 'A bend, an arrow and a slide, with a camera that moves along.',
    guide: 'movement',
    view: 'neck',
    make: () => [
      {
        at: 0,
        actions: [{ type: 'pluck', string: 2 }],
        set: {
          root: 'E',
          frets: [null, null, null, null, 5, null],
          fingers: { 2: 3 },
          labels: 'note',
          camera: { range: [2, 10], orbit: [0.34, 0.09], light: -0.45 },
        },
      },
      {
        at: 980,
        set: { bends: { 2: 2 }, camera: { light: 0.18, zoom: 1.12 } },
      },
      { at: 1760, set: { bends: {}, camera: { zoom: 1 } } },
      {
        at: 2100,
        actions: [{ type: 'pluck', string: 2 }],
        set: {
          guides: [
            { kind: 'arrow', from: at(2, 5), to: at(2, 7), color: '#c66c2b' },
          ],
        },
      },
      {
        at: 3140,
        set: { slides: { 2: 7 }, camera: { light: 0.65, orbit: [0.1, -0.16] } },
      },
      { at: 3900, set: { slides: {}, camera: { light: 0 } } },
    ],
  },
  studio: {
    title: 'Camera and bridge',
    about: 'From the whole guitar to a close look at its bridge.',
    guide: 'api',
    view: 'neck',
    needs: [],
    make({ kind }) {
      const bridge = (value) =>
        kind === 'electric' ? { bridge: { value } } : {}
      return [
        {
          at: 0,
          set: {
            camera: { whole: true, orbit: [0.1, 0.04], light: -0.6 },
            callouts: [{ part: 'bridge', text: 'Bridge', offset: [0, 3, 0] }],
          },
        },
        { at: 1800, set: { camera: { light: 0.6, orbit: [-0.35, 0.06] } } },
        {
          at: 1810,
          set: {
            camera: { whole: false, target: [0, 0, 624], zoom: 0.3 },
            parts: bridge(0),
          },
        },
        {
          at: 3100,
          set: { parts: bridge(4), camera: { orbit: [0.42, 0.1] } },
        },
        { at: 4050, set: { parts: bridge(0), camera: { light: 0 } } },
      ]
    },
  },
  lesson: {
    title: 'Short lesson',
    about: 'Captions, a finger and a slide, in steps that an app can open.',
    guide: 'lessons',
    make: () =>
      lessonFor('Pick and slide', [
        {
          at: 0,
          caption: 'Place your index finger',
          set: {
            frets: [null, null, null, null, 5, null],
            fingers: { 2: 1 },
            labels: 'interval',
            root: 'E',
            camera: { horizontal: true, range: [4, 9] },
          },
          actions: [{ type: 'pluck', string: 2 }],
        },
        { at: 750, caption: 'Slide up two frets' },
        { at: 1450, ease: 'smooth', set: { slides: { 2: 7 } } },
        { at: 2200, actions: [{ type: 'mute' }] },
      ]),
  },
}

/* -------------------------------------------------------- where they live */

// Pieces are named as they stand in an address: `?play=` for what the Songs page had,
// `?program=` with its `clip` for the rest. Links to the pages before this one work on.
export function named(query) {
  const program = query.get('program')
  if (program === 'motion') {
    const clip = query.get('clip')?.toLowerCase() ?? 'bend'
    if (clip === 'pattern') return 'pattern'
    const name = Object.keys(techniques).find((n) => n.toLowerCase() === clip)
    return 'technique.' + (name ?? 'Bend')
  }
  if (Object.hasOwn(boards, program)) return 'board.' + program
  const play = query.get('play')
  if (Object.hasOwn(drills, play) || songs.some((s) => s.id === play))
    return play
}
export function address(key, { style, pattern }) {
  const [group, name] = key.split('.')
  if (group === 'board') return { program: name }
  if (group === 'technique') return { program: 'motion', clip: name }
  if (key === 'pattern')
    return { program: 'motion', clip: 'Pattern', style: pattern.toLowerCase() }
  return { style, play: key }
}
export const isBoard = (key) => key.startsWith('board.')
export const songOf = (key) => songs.find((s) => s.id === key)

/** Works out a piece. `set` holds what stands in the fields under the guitar. */
export async function build(key, set) {
  const song = songOf(key)
  if (song) return { ...song, value: song.cues }
  const [group, name] = key.split('.')
  if (group === 'board') {
    const board = boards[name]
    const value = board.make(set)
    return {
      ...board,
      title: board.name?.(set) ?? board.title,
      value,
      board: true,
    }
  }
  if (group === 'technique') {
    const clip = (await clips).find((c) => c.name === name)
    if (!clip) throw Error('This technique could not be loaded. Try again.')
    return {
      title: clip.title,
      about: clip.description,
      value: clip.cues,
      duration: clip.cues.at(-1).at,
      view: clip.view,
      guide: 'motions',
      captions: true,
    }
  }
  const { style, bpm, kind: instrument } = set
  if (key === 'pattern') {
    const value = pickingPattern(set.pattern, set)
    return {
      title: patterns[set.pattern][0],
      about:
        'Numbers are strings. Use + for a pinch, D or U to strum, - to rest.',
      value,
      duration: value.at(-1).at,
      view: set.pattern === 'Travis' ? 'thumb' : 'pick',
      guide: 'motions',
    }
  }
  if (key === 'chords') {
    const names = set.names.trim()
    const { cues, duration } = chords(sdk, { names, style, bpm, instrument })
    return {
      title: names,
      about: styles[style] + ', one bar to each chord.',
      value: cues,
      duration,
    }
  }
  const { root, type } = set
  const steps = drills[key].kinds[type]
  const { cues, duration } = line(sdk, { root, steps, style, bpm, instrument })
  return {
    title: `${root} ${type} ${drills[key].title.toLowerCase()}`,
    mapped: true,
    root,
    about: styles[style] + ', two octaves in one position.',
    value: cues,
    duration,
  }
}

/** The cues in what somebody wrote: a list of cues, one pose, or a lesson. */
export function cuesOf(value, step) {
  if (value?.version === 2) {
    const steps = value.steps ?? []
    const { id, cues } = steps.find((s) => s.id === step) ?? steps[0] ?? {}
    return { cues, step: id, steps }
  }
  if (!value || typeof value !== 'object')
    throw Error('Use a list of cues, one pose or a lesson.')
  const cues = Array.isArray(value) ? value : [{ at: 0, set: value }]
  if (cues[0]?.at !== 0) throw Error('Start at time 0.')
  return { cues, steps: [] }
}
