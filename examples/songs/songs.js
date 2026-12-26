// Nine short pieces, three for each way of playing. Plain data in, public
// Fretroom cues out. The tunes are traditional or written for this SDK.
//
// Strings count 6 (low E) to 1. A shape lists frets from string 6 to string 1,
// with x for a silent string and an optional finger for each string after the
// slash. Leave the fingers out and the SDK chooses them.
const shape = (text) => {
  const [frets, ids] = text
    .split('/')
    .map((part) =>
      [...part.matchAll(/\((\d+)\)|[\dx]/g)].map(([all, n]) =>
        all === 'x' ? null : +(n ?? all),
      ),
    )
  const set = { frets }
  if (ids)
    set.fingers = Object.fromEntries(
      ids.flatMap((d, i) => (d ? [[6 - i, d]] : [])),
    )
  return set
}
const note = (s, fret, finger) => ({
  frets: [6, 5, 4, 3, 2, 1].map((n) => (n === s ? fret : null)),
  ...(finger ? { fingers: { [s]: finger } } : {}),
})
const pluck =
  (player, direction) =>
  (string, velocity = 0.74) => ({
    type: 'pluck',
    string,
    player,
    direction,
    velocity,
  })
const thumb = pluck('thumb', 'down'),
  index = pluck('index', 'up'),
  middle = pluck('middle', 'up'),
  ring = pluck('ring', 'up')
const pick = (string, up, velocity = 0.8) =>
  pluck('pick', up ? 'up' : 'down')(string, velocity)
const strum = (direction, strings, velocity = 0.76, spread = 20) => ({
  type: 'strum',
  direction,
  strings,
  spread,
  velocity,
})

// Collects cues in beats and turns them into milliseconds.
function score({ bpm, beats, swing = 0 }) {
  const cues = []
  const ms = (beat) => {
    const whole = Math.floor(beat + 1e-6),
      part = beat - whole
    // Swing delays the second eighth of each beat.
    const late =
      part < 0.5
        ? part * (1 + swing)
        : 0.5 * (1 + swing) + (part - 0.5) * (1 - swing)
    return Math.round(((whole + late) * 60000) / bpm)
  }
  const play = (beat, set, ...actions) => {
    const at = ms(beat)
    const last = cues.at(-1)
    if (last?.at === at) {
      Object.assign((last.set ??= {}), set)
      ;(last.actions ??= []).push(...actions)
    } else
      cues.push({
        at,
        ...(set ? { set } : {}),
        ...(actions.length ? { actions } : {}),
      })
  }
  // Move a bend or a slide on one string from one value to another.
  const glide = (kind, s, from, to, start, end) => {
    const at = ms(start),
      begin = cues.find((c) => c.at === at)
    if (begin) {
      begin.ease = 'smooth'
      begin.set = { ...begin.set, [kind]: { [s]: from } }
    } else cues.push({ at, ease: 'smooth', set: { [kind]: { [s]: from } } })
    cues.push({ at: ms(end), set: { [kind]: { [s]: to } } })
  }
  const shake = (beat, s, depth, hz) =>
    play(beat, { vibrato: { [s]: { depth, hz } } })
  return { cues, ms, play, glide, shake, duration: ms(beats) }
}

const rig = { body: { visible: true, follow: 1, support: 0.84, mass: 1 } }
const physics = { gravity: 1, inertia: 1, sweep: 0.95, resonance: 0.7 }
function finish(info, { cues, duration }) {
  cues.sort((a, b) => a.at - b.at)
  const first = cues[0]
  first.set = {
    bends: {},
    slides: {},
    vibrato: {},
    ...first.set,
    rig,
    physics,
  }
  // The next downbeat lets the hands get ready for the repeat.
  cues.push({ ...structuredClone(first), at: duration }, { at: duration + 200 })
  return { ...info, duration, cues }
}

/* ---------------------------------------------------------------- pick */

function whiskey() {
  const s = score({ bpm: 96, beats: 64 })
  // D major in open position, four eighths to a word.
  const at = {
    A: [5, 0],
    B: [5, 2],
    C: [5, 4],
    D: [4, 0],
    E: [4, 2],
    F: [4, 4],
    G: [3, 0],
    a: [3, 2],
    b: [2, 0],
    c: [2, 2],
    d: [2, 3],
    e: [1, 0],
    f: [1, 2],
    g: [1, 3],
    h: [1, 5],
  }
  const tune = `
    DEFG a-aa  abaG FEDF  b-bb a-aa  EFED CBA-
    DEFG a-aa  abaG FEDF  b-bb a-aa  EDCE D-D-
    DFac d-d-  dbaG FEDF  Gbe- e--f  gfed cba-
    f--f e-ee  bdbd aFDF  b--b a-aa  EDCE D-D-`
  let i = 0
  for (const c of tune.replace(/\s/g, '')) {
    if (c !== '-') {
      const [string, fret] = at[c]
      // Second position: the index finger lies at fret 2, the others follow.
      s.play(
        i / 2,
        note(string, fret, fret && fret - 1),
        pick(string, i % 2, i % 4 ? 0.68 : 0.88),
      )
    }
    i++
  }
  return finish(
    {
      id: 'whiskey',
      title: 'Whiskey Before Breakfast',
      credit: 'Traditional fiddle tune',
      style: 'pick',
      guitar: 'acoustic',
      bpm: 96,
      about: 'Alternate picking across five strings, one note at a time.',
    },
    s,
  )
}

function moonrise() {
  const s = score({ bpm: 92, beats: 32 })
  const G = '320033/210034',
    C = 'x32033/021034',
    Em = '022033/012034',
    D = 'xx0232/000132'
  const bars = [G, C, Em, D, G, C, 'x02210/x02310', 'xx0232/000132']
  const bass = [6, 5, 6, 4, 6, 5, 5, 4]
  bars.forEach((grip, bar) => {
    const top = shape(grip).frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
    const b = 4 * bar
    s.play(b, shape(grip), pick(bass[bar], 0, 0.86))
    s.play(b + 1, null, strum('down', top.slice(1), 0.8))
    s.play(b + 1.5, null, strum('up', [1, 2, 3], 0.58, 21))
    s.play(b + 2, null, pick(bass[bar] === 4 ? 3 : bass[bar] - 1, 0, 0.78))
    s.play(b + 2.5, null, strum('up', [1, 2, 3], 0.58, 21))
    s.play(b + 3, null, strum('down', top.slice(1), 0.84))
    s.play(b + 3.5, null, strum('up', [1, 2, 3, 4], 0.6, 30))
  })
  return finish(
    {
      id: 'moonrise',
      title: 'Paper Moonrise',
      credit: 'Original',
      style: 'pick',
      guitar: 'acoustic',
      bpm: 92,
      about: 'Bass notes and strums over open chords.',
    },
    s,
  )
}

function motor() {
  const s = score({ bpm: 104, beats: 48 })
  const power = {
    A: 'x022xx/x012xx',
    C: 'x355xx/x134xx',
    D: 'x577xx/x134xx',
    G: '355xxx/134xxx',
  }
  // Two bars of riff, played twice.
  for (const start of [0, 8]) {
    const riff = [
      [0, 'A'],
      [0.5, [5, 0]],
      [1, [5, 0]],
      [1.5, 'C'],
      [2.5, 'D'],
      [3.5, 'C'],
      [4, 'A'],
      [4.5, [5, 0]],
      [5, [5, 0]],
      [5.5, 'G'],
      [6.5, [5, 0]],
      [7, [6, 3]],
      [7.5, [5, 0]],
    ]
    for (const [beat, what] of riff) {
      if (typeof what === 'string') {
        const set = shape(power[what])
        const strings = set.frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
        s.play(start + beat, set, strum('down', strings, 0.9, 19))
      } else {
        const up = beat % 1 !== 0
        s.play(
          start + beat,
          note(...what, what[1] ? 2 : undefined),
          pick(what[0], up, 0.72),
        )
      }
    }
  }
  // The solo sits in the fifth position box.
  const solo = [
    [16, 3, 7, 3],
    [17.5, 3, 5, 1],
    [18, 4, 7, 3],
    [18.5, 3, 5, 1],
    [19, 3, 7, 3],
    [20, 2, 5, 1],
    [20.5, 2, 8, 4],
    [21, 1, 5, 1],
    [21.5, 2, 8, 4],
    [22, 2, 5, 1],
    [22.5, 3, 7, 3],
    [23, 3, 5, 1],
    [24, 2, 8, 3],
    [26, 1, 5, 1],
    [26.5, 1, 8, 4],
    [27, 1, 5, 1],
    [27.5, 2, 8, 4],
    [28, 2, 5, 1],
    [28.5, 3, 7, 3],
    [29, 3, 5, 1],
    [29.5, 4, 7, 3],
    [30, 4, 7, 3],
    [32, 3, 5, 1],
    [32.5, 3, 7, 3],
    [33, 2, 5, 1],
    [33.5, 2, 8, 4],
    [34, 1, 5, 1],
    [34.5, 1, 8, 4],
    [35, 1, 8, 3],
    [36, 1, 12, 3],
    [37, 1, 10, 1],
    [37.5, 2, 13, 4],
    [38, 2, 10, 1],
    [38.5, 3, 12, 3],
    [39, 3, 9, 1],
    [40, 3, 9, 1],
    [41, 3, 5, 1],
    [41.5, 4, 7, 3],
    [42, 4, 5, 1],
    [42.5, 5, 7, 3],
    [43, 5, 5, 1],
    [43.5, 6, 8, 4],
    [44, 6, 5, 1],
  ]
  solo.forEach(([beat, string, fret, finger], i) =>
    s.play(
      beat,
      { ...note(string, fret, finger), bends: {}, slides: {}, vibrato: {} },
      pick(string, i % 2, 0.84),
    ),
  )
  s.glide('bends', 3, 0, 2, 16.1, 16.6)
  s.glide('bends', 2, 0, 2, 24.1, 24.7)
  s.glide('bends', 2, 2, 0, 25.2, 25.7)
  s.glide('slides', 1, 8, 12, 35.5, 35.9)
  s.glide('slides', 3, 9, 5, 40.5, 40.95)
  s.shake(30.4, 4, 0.24, 5.4)
  s.shake(36.3, 1, 0.24, 5.6)
  s.shake(44.4, 6, 0.18, 5.2)
  // Let go, to be back at the riff in time.
  s.play(46.5, { frets: [null, null, null, null, null, null] })
  return finish(
    {
      id: 'motor',
      title: 'Midnight Motor',
      credit: 'Original',
      style: 'pick',
      guitar: 'electric',
      bpm: 104,
      about: 'A power chord riff, then a solo with bends, slides and vibrato.',
    },
    s,
  )
}

/* -------------------------------------------------------------- hybrid */

function risingSun() {
  const s = score({ bpm: 74, beats: 32 })
  const grips = {
    Am: ['x02210/002310', 5],
    C: ['x32010/032010', 5],
    D: ['xx0232/000132', 4],
    F: ['xx3211/003211', 4],
    E: ['022100/023100', 6],
  }
  const bars = 'Am C D F Am C E E Am C D F Am E Am E'.split(' ')
  bars.forEach((name, bar) => {
    const [grip, bass] = grips[name]
    const b = 2 * bar
    s.play(b, shape(grip), pick(bass, 0, 0.86))
    s.play(b + 1 / 3, null, pick(3, 0, 0.66))
    s.play(b + 2 / 3, null, middle(2, 0.68))
    s.play(b + 1, null, ring(1, 0.76))
    s.play(b + 4 / 3, null, middle(2, 0.66))
    s.play(b + 5 / 3, null, pick(3, 1, 0.62))
  })
  return finish(
    {
      id: 'rising-sun',
      title: 'House of the Rising Sun',
      credit: 'Traditional',
      style: 'hybrid',
      guitar: 'acoustic',
      bpm: 74,
      about:
        'The pick takes the bass, the middle and ring fingers the top strings.',
    },
    s,
  )
}

function twang() {
  const s = score({ bpm: 100, beats: 32, swing: 0.18 })
  const sixth = (low, high) => ({
    frets: [null, null, null, low, null, high],
    fingers:
      low === high
        ? { 3: 2, 1: 3 }
        : low > high
          ? { 3: 3, 1: 2 }
          : { 3: 1, 1: 2 },
  })
  const pair = (beat, low, high) =>
    s.play(
      beat,
      { ...sixth(low, high), slides: {} },
      pick(3, 0, 0.82),
      ring(1, 0.78),
    )
  const G = '320003/210003'
  for (const start of [0, 16]) {
    s.play(start, { ...shape(G), bends: {} }, pick(6, 0, 0.88))
    s.play(start + 0.5, null, middle(3, 0.7), ring(2, 0.7))
    s.play(start + 1, null, pick(4, 0, 0.76))
    s.play(start + 1.5, null, middle(3, 0.7), ring(2, 0.7))
    pair(start + 2, 4, 3)
    pair(start + 2.5, 5, 5)
    pair(start + 3, 7, 7)
    s.play(start + 3.5, null, ring(1, 0.7))
    // A pedal steel bend under a held note.
    s.play(
      start + 4,
      {
        frets: [null, null, null, 7, 8, null],
        fingers: { 3: 3, 2: 4 },
        bends: { 3: 0 },
      },
      pick(3, 0, 0.86),
      middle(2, 0.72),
    )
    s.glide('bends', 3, 0, 2, start + 4.2, start + 4.75)
    s.play(start + 5.5, null, middle(2, 0.74))
    s.glide('bends', 3, 2, 0, start + 6, start + 6.45)
    s.play(start + 7, { ...note(3, 5, 1), bends: {} }, pick(3, 1, 0.74))
    s.play(start + 7.5, note(4, 5, 1), pick(4, 0, 0.74))
    s.play(start + 8, shape('x32010/032010'), pick(5, 0, 0.88))
    s.play(start + 8.5, null, middle(2, 0.7), ring(1, 0.7))
    s.play(start + 9, null, pick(4, 0, 0.76))
    s.play(start + 9.5, null, middle(2, 0.7), ring(1, 0.7))
    pair(start + 10, 9, 8)
    pair(start + 10.5, 7, 7)
    pair(start + 11, 5, 5)
    s.play(start + 11.5, null, ring(1, 0.7))
    s.play(start + 12, shape('xx0212/000213'), pick(4, 0, 0.88))
    s.play(start + 12.5, null, middle(2, 0.7), ring(1, 0.7))
    s.play(start + 13, null, pick(3, 0, 0.76))
    s.play(start + 13.5, null, middle(2, 0.7), ring(1, 0.7))
    pair(start + 14, 4, 3)
    s.play(start + 15, { ...shape(G), slides: {} }, pick(6, 0, 0.82))
    s.play(start + 15.5, null, middle(3, 0.68), ring(2, 0.68))
  }
  return finish(
    {
      id: 'twang',
      title: 'Redwood Twang',
      credit: 'Original',
      style: 'hybrid',
      guitar: 'electric',
      bpm: 100,
      about: 'Country sixths, snapped double stops and a pedal steel bend.',
    },
    s,
  )
}

function blueHour() {
  const s = score({ bpm: 96, beats: 32, swing: 0.28 })
  const Dm = 'x5x56x/x2x34x',
    G = '3x34xx/2x34xx',
    C = 'x3x45x/x2x34x',
    A = '5x56xx/2x34xx',
    Em = 'x7x78x/x2x34x',
    Eb = 'x6x68x/x1x24x'
  // A chord, its bass note, and the note that leads on, with its finger.
  const line = [
    [Dm, 5, [5, 8, 4]],
    [G, 6, [6, 4, 3]],
    [C, 5, [5, 2, 1]],
    [A, 6, [6, 4, 1]],
    [Em, 5, [5, 6, 1]],
    [A, 6, [6, 4, 1]],
    [Dm, 5, [5, 4, 3]],
    [G, 6, [6, 3, 2]],
  ]
  line.forEach(([grip, bass, [string, passing, finger]], bar) => {
    const set = shape(grip)
    const inner = set.frets.flatMap((f, i) =>
      f === null || 6 - i === bass ? [] : [6 - i],
    )
    const chord = (velocity) => [
      middle(inner[0], velocity),
      ring(inner[1], velocity),
    ]
    const b = 4 * bar
    s.play(b, set, pick(bass, 0, 0.88))
    s.play(b + 1, null, ...chord(0.76))
    s.play(b + 1.5, null, ...chord(0.6))
    s.play(b + 2, null, pick(bass, 0, 0.76))
    s.play(b + 2.5, null, ...chord(0.7))
    s.play(b + 3, note(string, passing, finger), pick(string, 0, 0.74))
  })
  return finish(
    {
      id: 'blue-hour',
      title: 'Blue Hour',
      credit: 'Original',
      style: 'hybrid',
      guitar: 'electric',
      bpm: 96,
      about: 'Jazz shells with a walking bass under the pick.',
    },
    s,
  )
}

/* --------------------------------------------------------- fingerstyle */

function romance() {
  const s = score({ bpm: 84, beats: 48 })
  // Melody fret for each beat, the held notes on strings 3 and 2, and the bass.
  const E = [0, 0, 6, 0]
  const bars = [
    [[7, 7, 7], E],
    [[7, 5, 3], E],
    [[3, 2, 0], E],
    [[0, 3, 7], E],
    [[12, 12, 12], E],
    [[12, 10, 8], E],
    [
      [8, 7, 5],
      [5, 5, 5, 0],
    ],
    [
      [5, 7, 8],
      [5, 5, 5, 0],
    ],
    [
      [7, 8, 7],
      [8, 7, 6, 7],
    ],
    [
      [11, 8, 7],
      [8, 7, 6, 7],
    ],
    [[7, 5, 3], E],
    [[3, 2, 0], E],
    [
      [2, 2, 2],
      [2, 0, 5, 2],
    ],
    [
      [2, 3, 2],
      [2, 0, 5, 2],
    ],
    [[0, 3, 7], E],
    [[12, 7, 0], E],
  ]
  const finger = (melody, [three, two]) => {
    if (three === 8)
      return { 6: 1, 2: 1, 1: melody === 7 ? 1 : melody === 8 ? 2 : 4, 3: 2 }
    if (three === 5) return { 3: 1, 2: 1, 1: { 5: 1, 7: 3, 8: 4 }[melody] }
    if (three === 2) return { 5: 1, 3: 2, 1: melody === 2 ? 3 : 4 }
    return melody
      ? { 1: { 2: 1, 3: 2, 5: 4, 7: 4, 8: 1, 10: 3, 12: 4 }[melody] }
      : {}
  }
  bars.forEach(([melody, held], bar) => {
    const [three, two, bass, low] = held
    melody.forEach((fret, beat) => {
      const b = 3 * bar + beat
      const frets = [null, null, null, three, two, fret]
      frets[6 - bass] = low
      const fingers = finger(fret, held)
      if (three === 8 && fret === 8) fingers[3] = 3
      s.play(
        b,
        { frets, fingers },
        ring(1, 0.84),
        ...(beat ? [] : [thumb(bass, 0.78)]),
      )
      s.play(b + 1 / 3, null, middle(2, 0.52))
      s.play(b + 2 / 3, null, index(3, 0.5))
    })
  })
  return finish(
    {
      id: 'romance',
      title: 'Romance',
      credit: 'Anonymous, 19th century',
      style: 'fingerstyle',
      guitar: 'acoustic',
      bpm: 84,
      about: 'A singing top string over triplets, up to a stretch at fret 11.',
    },
    s,
  )
}

function porchLight() {
  const s = score({ bpm: 104, beats: 32, swing: 0.1 })
  const grips = {
    C: ['332010/342010', 5, 4, 6],
    Am: ['x02210/002310', 5, 4, 5],
    F: ['xx3211/003211', 4, 3, 4],
    G: ['320003/210003', 6, 4, 6],
    E: ['020100/020100', 6, 4, 6],
  }
  // Treble notes for the eight eighths of a bar: string, or string and fret.
  const bars = [
    ['C', '1..2.3.2'],
    ['Am', '1..2.3.2'],
    ['F', '1..2.1.2'],
    ['G', '1..2.3.2'],
    ['C', '1.2..3.2'],
    ['E', '1.2..3.2'],
    ['Am', '1..2.3.1'],
    ['G', '1.2.1.2.'],
  ]
  bars.forEach(([name, top], bar) => {
    const [grip, one, two, three] = grips[name]
    const bass = [one, two, three, two]
    const b = 4 * bar
    for (let i = 0; i < 8; i++) {
      const string = +top[i]
      const treble = string
        ? [(string === 1 ? middle : index)(string, i ? 0.7 : 0.82)]
        : []
      const low = i % 2 ? [] : [thumb(bass[i / 2], i % 4 ? 0.62 : 0.76)]
      if (treble.length || low.length)
        s.play(b + i / 2, i ? null : shape(grip), ...low, ...treble)
    }
  })
  return finish(
    {
      id: 'porch-light',
      title: 'Porch Light',
      credit: 'Original',
      style: 'fingerstyle',
      guitar: 'acoustic',
      bpm: 104,
      about: 'Travis picking. The thumb keeps the bass going by itself.',
    },
    s,
  )
}

function greensleeves() {
  const s = score({ bpm: 66, beats: 32 })
  const Am = 'x02210/002310',
    G = '320000/210000',
    E = '022100/023100'
  // Shape, bass string, then [eighth, string, new shape] for the tune. A
  // beat is three eighths and a bar is two beats.
  const D = [
      '320030/210040',
      6,
      [
        [0, 2],
        [2, 2, G],
        [3, 3],
        [4.5, 3, '3x02xx/3x01xx'],
        [5, 2, G],
      ],
    ],
    C = [
      Am,
      5,
      [
        [0, 2],
        [2, 3],
        [3, 3],
        [4.5, 3, 'x02110/002110'],
        [5, 3, Am],
      ],
    ],
    verse = [
      Am,
      5,
      [
        [0, 2],
        [2, 2, 'x02230/002340'],
        [3, 1, Am],
        [4.5, 1, 'x02211/002311'],
        [5, 1, Am],
      ],
    ],
    refrain = [
      'x3x013/030014',
      5,
      [
        [0, 1],
        [1, 3],
        [2, 2],
        [3, 1],
        [4.5, 1, 'x3x012/030012'],
        [5, 1, 'x3x010/030010'],
      ],
    ],
    turn = [
      Am,
      5,
      [
        [0, 2],
        [1.5, 2, 'x0220x/00120x'],
        [2, 3],
        [3, 3, E],
        [4.5, 4, '0x410x/0x410x'],
        [5, 3, E],
      ],
    ],
    home = [
      Am,
      5,
      [
        [0, 3],
        [1, 2],
        [2, 1],
        [3, 2],
        [4, 3],
      ],
    ]
  const bars = [
    verse,
    D,
    C,
    [
      E,
      6,
      [
        [0, 2],
        [2, 3],
        [3, 4],
        [5, 3, Am],
      ],
    ],
    verse,
    D,
    turn,
    home,
    refrain,
    D,
    C,
    [
      E,
      6,
      [
        [0, 2],
        [2, 3],
        [3, 4],
        [4, 3],
        [5, 2],
      ],
    ],
    refrain,
    D,
    turn,
    home,
  ]
  bars.forEach(([grip, bass, melody], bar) => {
    const b = 2 * bar
    for (const [eighth, string, change] of melody) {
      const low = grip === E ? bass : bass === 6 ? 4 : bass
      s.play(
        b + eighth / 3,
        eighth ? (change ? shape(change) : null) : shape(grip),
        ...(eighth === 0 ? [thumb(bass, 0.74)] : []),
        ...(eighth === 3 ? [thumb(low, 0.56)] : []),
        // The thumb takes the fourth string when no bass note keeps it busy.
        { 1: ring, 2: middle, 3: index, 4: eighth % 3 ? thumb : index }[string](
          string,
          0.8,
        ),
      )
    }
  })
  return finish(
    {
      id: 'greensleeves',
      title: 'Greensleeves',
      credit: 'Traditional, 16th century',
      style: 'fingerstyle',
      guitar: 'acoustic',
      bpm: 66,
      about: 'Melody and bass together, with the chord held under the tune.',
    },
    s,
  )
}

export const styles = {
  pick: 'Pick',
  hybrid: 'Hybrid',
  fingerstyle: 'Fingerstyle',
}
export const songs = [
  moonrise(),
  whiskey(),
  motor(),
  risingSun(),
  twang(),
  blueHour(),
  porchLight(),
  romance(),
  greensleeves(),
]

// How far beyond the middle of the knuckles each finger's fret lies, in every grip here.
const beside = [0, -24, 18, 30, 48]
/**
 * A path along the neck for a camera that watches the fretting hand, in millimetres from
 * the nut. The knuckles may be up to `room` away from where it looks. While they are, it
 * stands still, and otherwise it goes no further than it must: of all paths that keep the
 * hand in sight it is the shortest, like a string pulled tight. The notes are known
 * beforehand, so it sets off early and drifts. Round and round it ends where it began.
 */
export function handPath(cues, duration, scale) {
  let state = { frets: [], fingers: {}, slides: {} }
  const grips = []
  for (const { at, set } of cues) {
    if (at >= duration) break
    state = { ...state, ...set }
    const held = state.frets.flatMap((fret, i) => {
      const stopped = state.slides?.[6 - i] ?? fret
      if (!stopped) return []
      return (
        scale * (1 - 2 ** (-stopped / 12)) -
        (beside[state.fingers?.[6 - i]] ?? 18)
      )
    })
    const z = held.reduce((a, b) => a + b, 0) / held.length
    const last = grips.at(-1)
    if (!held.length || z === last?.z) continue
    if (last?.at === at) last.z = z
    else grips.push({ at, z })
  }
  if (!grips.length) return () => 80
  const places = grips.map(({ z }) => z),
    low = Math.min(...places),
    high = Math.max(...places),
    first = places.indexOf(high),
    count = grips.length
  // From the hold nearest the bridge once round to the same place. There the string
  // touches the edge of its room, however wide that is. A hand leaves for the next
  // grip a quarter of a second before its notes.
  const comes = (i) => grips[i % count].at + Math.floor(i / count) * duration
  const holds = []
  for (let i = first; i < first + count; i++) {
    const { z } = grips[i % count],
      leaves = comes(i + 1) - 240
    holds.push({ at: comes(i), z })
    if (leaves > comes(i)) holds.push({ at: leaves, z })
  }
  let width, knots
  function pull(room) {
    width = room
    const end = high - room
    knots = [{ at: holds[0].at, z: end }]
    const gates = [
      ...holds.map(({ at, z }) => ({ at, from: z - room, to: z + room })),
      { at: holds[0].at + duration, from: end, to: end },
    ]
    // Look on from the last bend for as long as one straight line passes every gate.
    for (let bend = 0; bend < gates.length - 1; ) {
      const { at, z } = knots.at(-1)
      let below = { slope: -Infinity },
        above = { slope: Infinity },
        next
      for (let i = bend + 1; i < gates.length && !next; i++) {
        const far = gates[i].at - at
        const least = (gates[i].from - z) / far,
          most = (gates[i].to - z) / far
        if (least > above.slope) next = above
        else if (most < below.slope) next = below
        else {
          if (most <= above.slope) above = { slope: most, i, z: gates[i].to }
          if (least >= below.slope)
            below = { slope: least, i, z: gates[i].from }
        }
      }
      next ??= below
      knots.push({ at: gates[next.i].at, z: next.z })
      bend = next.i
    }
  }
  const line = (time) => {
    const past = (time - knots[0].at) % duration
    const t = knots[0].at + (past < 0 ? past + duration : past)
    const i = knots.findIndex((k) => k.at > t)
    const a = knots[i - 1],
      b = knots[i]
    return a.z + ((b.z - a.z) * (t - a.at)) / (b.at - a.at)
  }
  return (time, room = 16) => {
    if (high - low <= 2 * room) return (low + high) / 2
    if (room !== width) pull(room)
    // It gathers way and slows down over a second or so.
    const ease = 600
    let sum = 0,
      all = 0
    for (let i = -16; i <= 16; i++) {
      const weight = (1 - (i / 17) ** 2) ** 2
      sum += weight * line(time + (i / 17) * ease)
      all += weight
    }
    return sum / all
  }
}
