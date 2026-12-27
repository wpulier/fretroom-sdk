// What shows developers one part of the SDK each. The list of examples leaves them out. The
// Docs link to them, and so do links from before. `guide` is where the Docs explain it.
import { planFingerings, planPicking } from './sdk/guitar.js?v=4f46da473821'
import { line, scales } from './practice.js?v=4f46da473821'
import { lessonFor } from './example.js?v=4f46da473821'

const sdk = { planFingerings, planPicking }
const at = (string, fret) => ({ string, fret })

export const demos = {
  'board.barre': {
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
  'board.scale': {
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
  'board.midi': {
    title: 'MIDI input',
    about: 'Notes from a keyboard or an app. These four keys stand in for one.',
    guide: 'midi',
    input: 'select',
    make: () => ({
      labels: 'note',
      fingers: { 2: 1 },
      camera: { range: [4, 11] },
    }),
  },
  'board.parts': {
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
  'board.bend': {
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
  'board.studio': {
    title: 'Camera and bridge',
    about: 'From the whole guitar to a close look at its bridge.',
    guide: 'api',
    view: 'neck',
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
  'board.lesson': {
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
  // The cues are the ones that come with the SDK, in lessons/movement.json.
  'technique.Fingerstyle': {
    title: 'Thumb and three fingers',
    guide: 'motions',
    style: 'fingerstyle',
  },
}
