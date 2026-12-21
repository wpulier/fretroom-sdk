// Standalone composition examples. Only the public host API is used.
// The text entry points deliberately support a small, inspectable vocabulary.
export const requests = [
  'Play an A minor pentatonic scale with alternate picking',
  'Fingerpick an Am arpeggio down the neck',
  'Tap a two-hand pattern at fret 12',
  'Strum C to Am and back',
  'Play a quick E minor scale in a wide view',
]
const notes = 'C C# D D# E F F# G G# A A# B'.split(' ')
const body = { visible: true, follow: 1 }
const C = { frets: [null, 3, 2, 0, 1, 0], fingers: { 5: 3, 4: 2, 2: 1 } }
const Am = { frets: [null, 0, 2, 2, 1, 0], fingers: { 3: 3, 4: 2, 2: 1 } }
function single(s, f, d) {
  const frets = Array(6).fill(null)
  frets[6 - s] = f
  return { frets, fingers: { [s]: d } }
}
function alternate(text) {
  const root = text.match(
    /\b([a-g])([#b]?)(?=\s+(?:minor|major|pentatonic|scale)\b|m\b)/i,
  )
  const tonic = root
    ? (notes.indexOf(root[1].toUpperCase()) +
        (root[2] === '#' ? 1 : root[2] === 'b' ? -1 : 0) +
        12) %
      12
    : 9
  const major = /major/i.test(text),
    pent = /pentatonic/i.test(text)
  const offsets = pent
    ? major
      ? [0, 2, 4, 7, 9, 12]
      : [0, 3, 5, 7, 10, 12]
    : major
      ? [0, 2, 4, 5, 7, 9, 11, 12]
      : [0, 2, 3, 5, 7, 8, 10, 12]
  const start = (tonic + 8) % 12 || 12
  const path = offsets.map((n) => {
    // Strings 6–4 are tuned in fourths. Put the major third one fret
    // behind the root position on the next string when possible.
    const rank = Math.floor((n + (major && start > 1 ? 1 : 0)) / 5)
    const fret = start + n - 5 * rank
    return [
      6 - rank,
      fret,
      Math.max(1, Math.min(4, fret - start + (major && start > 1 ? 2 : 1))),
      notes[(tonic + n) % 12],
    ]
  })
  const line = [...path, ...path.slice(1, -1).reverse()]
  const steps = /quick|fast/i.test(text) ? [...line, ...line] : line
  const cues = [...steps, steps[0]].map(
    ([string, fret, digit, caption], i) => ({
      at: Math.round((i * 3000) / steps.length),
      set: single(string, fret, digit),
      caption,
      actions: [
        {
          type: 'pluck',
          string,
          direction: i % 2 ? 'up' : 'down',
          velocity: i % 4 === 0 ? 0.92 : 0.76,
        },
      ],
    }),
  )
  return {
    title:
      notes[tonic] +
      (major ? ' major' : ' minor') +
      (pent ? ' pentatonic' : ' scale'),
    cues,
    view: /wide/i.test(text) ? 'stage' : 'lead',
    focus: start,
  }
}
export function generate(text, anchor) {
  if (/scale|pentatonic/i.test(text)) return alternate(text)
  if (/tap/i.test(text)) {
    const fret = Number(text.match(/fret\s+(\d+)/i)?.[1] ?? 12)
    if (fret < 10 || fret > 17)
      throw RangeError('Choose a tapping fret between 10 and 17.')
    const cues = []
    const string = 2
    for (let n = 0; n <= 6; n++) {
      const at = n * 500,
        high = fret + [0, 2, 0, 0, 2, 0, 0][n]
      const [x, y, z] = anchor(string, high)
      const rig = (height) => ({
        body,
        plectrum: { player: 'index' },
        pick: {
          origin: [x - 18, y + 43 + height * 0.25, z + 29],
          rotation: [0, 50, 9],
          fingers: {
            index: { target: [x + 1, y + height - 0.92, z - 5] },
            thumb: { target: [x - 49, y + 20, z - 1] },
            middle: { curl: [-12, 51, 30] },
            ring: { curl: [-9, 46, 32], spread: -2 },
            pinky: { curl: [1, 38, 23], spread: -5 },
          },
        },
      })
      cues.push({
        at,
        caption: 'Hold · 5',
        set: { ...single(string, 5, 1), rig: rig(18) },
        actions: n ? [{ type: 'pull', string }] : [],
      })
      if (n === 6) break
      cues.push(
        { at: at + 135, set: { rig: rig(12) } },
        {
          at: at + 215,
          caption: 'Tap · ' + high,
          set: { ...single(string, high, 1), rig: rig(0) },
          actions: [{ type: 'hammer', string, player: 'index' }],
        },
        { at: at + 391, set: { rig: rig(0) } },
      )
    }
    return { title: 'Two-hand tapping', cues, view: 'tap', focus: 5 }
  }
  if (/fingerpick|arpeggio|fingerstyle/i.test(text)) {
    const order = [
      [5, 'thumb'],
      [3, 'index'],
      [2, 'middle'],
      [1, 'ring'],
      [2, 'middle'],
      [3, 'index'],
      [4, 'thumb'],
      [3, 'index'],
      [2, 'middle'],
      [1, 'ring'],
      [2, 'middle'],
      [3, 'index'],
      [5, 'thumb'],
    ]
    return {
      title: 'Am arpeggio',
      view: 'neck',
      focus: 1,
      cues: order.map(([string, player], i) => ({
        at: i * 250,
        ...(!i
          ? { set: { ...Am, rig: { body, plectrum: { player: 'thumb' } } } }
          : {}),
        caption: player + ' · string ' + string,
        actions: [
          {
            type: 'pluck',
            string,
            player,
            direction: player === 'thumb' ? 'down' : 'up',
          },
        ],
      })),
    }
  }
  if (!/strum|chord|C to Am/i.test(text))
    throw RangeError(
      'Try a major, minor or pentatonic scale, an arpeggio, tapping or C to Am.',
    )
  const cues = [C, Am, C, C].flatMap((set, i) => [
    {
      at: 1000 * i,
      set,
      caption: i === 1 ? 'Am' : 'C',
      actions: [{ type: 'strum', direction: 'down', spread: 22 }],
    },
    ...(i === 3
      ? []
      : [
          {
            at: 1000 * i + 510,
            actions: [
              {
                type: 'strum',
                direction: 'up',
                strings: [1, 2, 3, 4],
                spread: 19,
              },
            ],
          },
        ]),
  ])
  return { title: 'Chord change', cues, view: 'seated', focus: 1 }
}
