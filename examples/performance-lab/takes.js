// Original study phrases. All times in milliseconds and all positions in
// conventional string numbers. Uses only the published Three.js entry point.
import { voicing } from './scores.js'

const shape = (...f) => [...Array(6 - f.length).fill(null), ...f]
const single = (s, f, d) => ({
  frets: Array.from({ length: 6 }, (_, i) => (6 - i === s ? f : null)),
  fingers: { [s]: d },
})
const down = (string, player = 'pick', direction = 'down') => ({
  type: 'pluck',
  string,
  player,
  direction,
})
const sweep = (direction, spread = 24) => ({ type: 'strum', direction, spread })

export function studies({
  mass = 1,
  gravity = 1,
  support = 0.84,
  attack = 0.85,
} = {}) {
  const rig = { body: { visible: true, follow: 1, support, mass } }
  const physics = { gravity, inertia: 1, sweep: 0.95, resonance: 0.7 }
  const press = (at, lift, pressure, caption, pluck = false) => ({
    at,
    caption,
    ease: 'smooth',
    set: {
      ...(!at ? single(3, 7, 1) : {}),
      rig: { ...rig, fret: { fingers: { index: { lift, pressure } } } },
    },
    actions: pluck ? [down(3)] : [],
  })
  const grips = ['C', 'Am', 'F', 'G'].map((s) => voicing(s, 'open'))
  const chords = grips.flatMap(({ label, set }, i) => [
    {
      at: i * 1380,
      caption: label + ' · Downstroke',
      set,
      actions: [sweep('down')],
    },
    {
      at: i * 1380 + 660,
      caption: label + ' · Upstroke',
      actions: [sweep('up', 18)],
    },
  ])
  // Three adjacent voices in root position and inversions.
  const triads = [
    shape(5, 5, 3),
    shape(5, 5, 5),
    shape(5, 6, 5),
    shape(4, 3, 3),
  ].map((frets) => ({ frets }))
  const arpeggio = triads.flatMap(({ frets }, i) =>
    [3, 2, 1, 2].map((s, j) => ({
      at: 1440 * i + 330 * j,
      caption:
        ['C', 'Am', 'F', 'G'][i] +
        ' · ' +
        ['Thumb', 'Index', 'Middle', 'Index'][j],
      ...(j ? {} : { set: { frets } }),
      actions: [
        down(s, ['thumb', 'index', 'middle', 'index'][j], j ? 'up' : 'down'),
      ],
    })),
  )
  const lead = { ...rig, brace: true }
  const phrase = [
    {
      at: 0,
      caption: 'Set the ring finger',
      set: { ...single(2, 8, 3), rig: lead, bends: { 2: 0 } },
      actions: [down(2)],
    },
    {
      at: 500,
      caption: 'Brace with two fingers',
      ease: 'smooth',
      set: { bends: { 2: 0 } },
    },
    { at: 1030, caption: 'Bend a whole step', set: { bends: { 2: 2 } } },
    {
      at: 1710,
      caption: 'Control the return',
      ease: 'smooth',
      set: { bends: { 2: 2 } },
    },
    {
      at: 2130,
      caption: 'Release',
      set: { bends: { 2: 0 }, slides: { 2: 8 } },
      actions: [down(2, 'pick', 'up')],
    },
    {
      at: 2470,
      caption: 'Slide up',
      ease: 'smooth',
      set: { slides: { 2: 8 } },
    },
    {
      at: 2970,
      caption: 'Vibrato',
      set: { slides: { 2: 10 }, vibrato: { 2: { depth: 0.29, hz: 5.45 } } },
    },
    {
      at: 4070,
      caption: 'Slide down',
      ease: 'smooth',
      set: { slides: { 2: 10 }, vibrato: {} },
    },
    { at: 4530, caption: 'Return', set: { slides: { 2: 8 } } },
  ]
  const sevenths = ['Amaj7', 'A7', 'Am7', 'Am7b5', 'Adim7'].map((name, i) => ({
    at: 1300 * i,
    caption: name,
    set: voicing(name, 'seventh', 6).set,
    actions: [sweep('down', 29)],
  }))
  const runs = [
    [3, 5],
    [3, 7],
    [3, 9],
    [2, 6],
    [2, 8],
    [2, 10],
    [1, 7],
    [1, 8],
    [1, 7],
    [2, 10],
    [2, 8],
    [2, 6],
    [3, 9],
    [3, 7],
    [3, 5],
  ]
  const runShapes = runs.map(([s, f]) => ({ frets: single(s, f, 1).frets }))
  const scale = runs.map(([s, f], i) => ({
    at: 270 * i,
    caption: 'C major · String ' + s + ' · Fret ' + f,
    set: runShapes[i],
    actions: [down(s, 'pick', i % 2 ? 'up' : 'down')],
  }))
  // The same bass line with a held pick and with a free thumb.
  // Singleton upper notes between the pinches exercise the recovery.
  const picking = (hybrid) => {
    const bass = hybrid ? 'pick' : 'thumb'
    const pinch = (s) => [
      down(s, bass),
      down(2, 'middle', 'up'),
      down(1, 'ring', 'up'),
    ]
    const changes = [
      [0, 'Bass and two treble strings', pinch(6)],
      [310, 'Middle finger', [down(2, 'middle', 'up')]],
      [530, 'Inside bass', [down(4, bass)]],
      [765, 'Ring finger', [down(1, 'ring', 'up')]],
      [1010, 'Pinch', pinch(5)],
      [1380, 'Low E', [down(6, bass)]],
      [
        1570,
        hybrid ? 'Upstroke' : 'Index',
        [down(3, hybrid ? 'pick' : 'index', 'up')],
      ],
      [1760, 'Middle finger', [down(2, 'middle', 'up')]],
      [1950, 'Ring finger', [down(1, 'ring', 'up')]],
      [2240, 'Change to G', pinch(6)],
      [2580, 'Inside strings', [down(5, bass), down(3, 'middle', 'up')]],
      [
        2890,
        'Two free fingers',
        [down(2, 'middle', 'up'), down(1, 'ring', 'up')],
      ],
      [3200, 'Bass and melody', [down(4, bass), down(1, 'ring', 'up')]],
      [3640, 'Brush down', [{ ...sweep('down', 26), player: bass }]],
      [
        4130,
        'Brush up',
        [
          {
            ...sweep('up', 24),
            strings: [1, 2, 3],
            player: hybrid ? 'pick' : 'index',
          },
        ],
      ],
      [4520, 'Resolve', pinch(6)],
    ]
    return changes.map(([at, caption, actions]) => ({
      at,
      caption,
      actions,
      ...(at === 0 || at === 4520
        ? { set: { frets: [0, 2, 2, 0, 0, 0] } }
        : at === 2240
          ? { set: { frets: [3, 2, 0, 0, 0, 3] } }
          : {}),
    }))
  }
  return [
    [
      'Pressure',
      'pad',
      7,
      5200,
      'Follow the index finger on string 3. Compare the open string, a damped touch and the fretted note. Drag the timeline to study the pad as it compresses.',
      [
        press(0, 13, 0, 'Hover above the string'),
        press(260, 13, 0, 'Open string', true),
        press(850, 13, 0, 'Approach'),
        press(1450, 0, 0, 'Rest on the string'),
        press(1680, 0, 0.12, 'Muted touch', true),
        press(2280, 0, 0.12, 'Increase pressure'),
        press(2860, 0, 1, 'String on fret 7'),
        press(3060, 0, 1, 'Fretted note', true),
        press(4070, 0, 1, 'Release the pressure'),
        press(4350, 0, 0, 'Damp the string'),
        press(4750, 13, 0, 'Return to hover'),
      ],
    ],
    [
      'Chord changes',
      'hands',
      2,
      5520,
      'The index stays planted from C to Am. Follow the wrist into the F barre, then watch the elbow carry the hand to G. Compare the two stroke directions at quarter speed.',
      chords,
    ],
    [
      'Bend & slide',
      'board',
      8,
      5000,
      'The middle and index fingers help the ring finger push the B string. Listen for a continuous pitch change across the slide and the vibrato.',
      phrase,
    ],
    [
      'Fingerstyle triads',
      'pick',
      5,
      5760,
      'Thumb, index and middle alternate across three strings. Switch to Fretboard to inspect the four triad shapes.',
      arpeggio,
    ],
    [
      'Scale',
      'board',
      7,
      4120,
      'The fingering planner chooses a path for this C major scale. Watch the idle fingers prepare for the next string.',
      scale,
    ],
    [
      'Sevenths',
      'board',
      5,
      6500,
      'Follow the descending chord tones from Amaj7 through A diminished seventh. The root stays on string 6.',
      sevenths,
    ],
    [
      'Hybrid picking',
      'pick',
      2,
      5180,
      'Thumb and index hold the pick. Watch the middle and ring fingers pluck independently, then clear the pick for the brush. Try String level at quarter speed.',
      picking(true),
    ],
    [
      'Fingerstyle pinches',
      'pick',
      2,
      5180,
      'Play the same phrase with a free thumb. Compare the bass and treble releases with Hybrid picking. Use the step buttons to inspect one frame at a time.',
      picking(false),
    ],
    [
      'Grip changes',
      'pick',
      2,
      2940,
      'Follow the wrist as the grip opens and closes. The pick stays visible between flatpicking and hybrid picking. During the switch to bare fingers, the study shows the hand motion and hides the pick.',
      [
        {
          at: 0,
          caption: 'Flatpick',
          set: { frets: [0, 0, 0, 0, 0, 0] },
          actions: [down(6)],
        },
        {
          at: 420,
          caption: 'Free thumb and fingers',
          actions: [
            down(5, 'thumb'),
            down(3, 'index', 'up'),
            down(2, 'middle', 'up'),
            down(1, 'ring', 'up'),
          ],
        },
        {
          at: 840,
          caption: 'Pick and two fingers',
          actions: [down(4), down(2, 'middle', 'up'), down(1, 'ring', 'up')],
        },
        { at: 1260, caption: 'Flatpick', actions: [down(3)] },
        {
          at: 1680,
          caption: 'Pick and middle finger',
          actions: [down(6), down(1, 'middle', 'up')],
        },
        {
          at: 2100,
          caption: 'Thumb and index',
          actions: [down(4, 'thumb'), down(3, 'index', 'up')],
        },
        { at: 2520, caption: 'Flatpick', actions: [down(5)] },
      ],
    ],
  ].map(([title, view, fret, duration, note, cues]) => {
    cues[0].set = { rig, physics, ...cues[0].set }
    for (const c of cues) for (const a of c.actions ?? []) a.velocity = attack
    // The extra downbeat gives the solver time to prepare the loop return.
    cues.push(
      { ...structuredClone(cues[0]), at: duration },
      { at: duration + 210 },
    )
    return { title, view, fret, duration, note, cues }
  })
}
