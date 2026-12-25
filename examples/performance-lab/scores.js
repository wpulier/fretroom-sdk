// Plain sheet data in, public Fretroom cues out. This example has no AI or audio dependency.
export const roots = 'C Db D Eb E F Gb G Ab A Bb B'.split(' ')
export const tuning = [40, 45, 50, 55, 59, 64]
export const names = ['thumb', 'index', 'middle', 'ring', 'pinky']
const mod = (n) => ((n % 12) + 12) % 12
const name = (n) => roots[mod(n)]
export const qualities = ['maj7', '7', 'm7', 'm7b5', 'dim7']
export const families = {
  major: [0, 2, 4, 5, 7, 9, 11, 12],
  minor: [0, 2, 3, 5, 7, 8, 10, 12],
  'major pentatonic': [0, 2, 4, 7, 9, 12],
  'minor pentatonic': [0, 3, 5, 7, 10, 12],
}
export const library = [
  {
    title: 'Paper Moonrise',
    prompt: 'C Am F G | Em Dm G7 C',
    bpm: 88,
    style: 'open',
    seed: 12,
  },
  {
    title: 'Last Train Homeward',
    prompt: 'Am G Dm Em | F C G Am',
    bpm: 112,
    style: 'broken',
    seed: 47,
  },
  {
    title: 'Night Ferry',
    prompt: 'Bb Gm Eb F | Dm Gm Cm F',
    bpm: 116,
    style: 'barre',
    seed: 27,
  },
  {
    title: 'After Hours',
    prompt: 'Dm7 G7 Cmaj7 Am7 | Bm7b5 E7 Am7 A7',
    bpm: 124,
    style: 'seventh',
    seed: 39,
  },
  {
    title: 'One note at a time',
    prompt: 'Amaj7 A7 Am7 Am7b5 Adim7',
    bpm: 95,
    style: 'cycle',
    seed: 32,
  },
  {
    title: 'Cross the strings',
    prompt: 'A minor pentatonic scale',
    bpm: 104,
    style: 'scale',
    seed: 20,
  },
  {
    title: 'Three steps ahead',
    prompt: 'Db major scale',
    bpm: 144,
    style: 'thirds',
    seed: 74,
  },
]
export const styles = {
  open: 'Open chords',
  broken: 'Broken chords',
  barre: 'Movable barres',
  seventh: 'Seventh chords',
  cycle: 'Three root strings',
  scale: 'Scale runs',
  thirds: 'Scale sequences',
}
const open = {
  C: ['x32010', '032010'],
  Dm: ['xx0231', '000231'],
  D: ['xx0232', '000132'],
  E: ['022100', '023100'],
  Em: ['022000', '023000'],
  Am: ['x02210', '002310'],
  A: ['x02220', '001230'],
  G: ['320003', '210003'],
  G7: ['320001', '320001'],
  F: ['xx3211', '003211'],
  A7: ['x02020', '002030'],
  D7: ['xx0212', '000213'],
  E7: ['020100', '020100'],
}
// Bass-to-treble fret offsets and explicit digits. Nulls are silent strings.
const seventh = [
  [[0, null, 1, 1, 0, null], '103420'],
  [[0, null, 0, 1, 0, null], '102430'],
  [[0, null, 0, 0, 0, null], '102340'],
  [[0, null, 0, 0, -1, null], '203410'],
  [[0, null, -1, 0, -1, null], '302410'],
  [[null, 0, 2, 1, 2, null], '013240'],
  [[null, 0, 2, 0, 2, null], '013240'],
  [[null, 0, 2, 0, 1, null], '013120'],
  [[null, 0, 1, 0, 1, null], '013240'],
  [[null, 0, 1, -1, 1, null], '023140'],
  [[null, null, 0, 2, 2, 2], '001234'],
  [[null, null, 0, 2, 1, 2], '001324'],
  [[null, null, 0, 2, 1, 1], '001423'],
  [[null, null, 0, 1, 1, 1], '001234'],
  [[null, null, 0, 1, 0, 1], '001324'],
]
function shape(label, frets, ids, rootString) {
  const fingers = {}
  for (let i = 0; i < 6; i++) if (+ids[i]) fingers[6 - i] = +ids[i]
  return { label, rootString, set: { frets, fingers } }
}
function parseRoot(token) {
  const m = /^([A-G])([b#]?)(maj7|m7b5|dim7|m7|m|7)?$/.exec(
    token.replaceAll('♭', 'b').replaceAll('♯', '#'),
  )
  if (!m) throw Error('Unknown chord ' + token + '. Try C, Am, Dm7 or Bbmaj7.')
  return [
    mod(roots.indexOf(m[1]) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)),
    m[3] || '',
  ]
}
export function voicing(token, style, string = 6) {
  const [root, q] = parseRoot(token)
  if (style === 'open' || style === 'broken') {
    const pair = open[token]
    if (!pair)
      throw Error(
        'No open shape for ' +
          token +
          '. Choose movable barres or use C Am F G.',
      )
    return shape(
      token,
      [...pair[0]].map((n) => (n === 'x' ? null : +n)),
      pair[1],
    )
  }
  const bass = 6 - string
  let fret = mod(root - tuning[bass])
  let pair
  if (style === 'barre') {
    if (![5, 6].includes(string) || !['', 'm'].includes(q))
      throw Error('Use major or minor chords for movable barres.')
    pair =
      string === 6
        ? [[0, 2, 2, q ? 0 : 1, 0, 0], q ? '134111' : '134211']
        : [[null, 0, 2, 2, q ? 1 : 2, 0], q ? '013421' : '012341']
  } else {
    if (![4, 5, 6].includes(string) || !qualities.includes(q))
      throw Error('Use maj7, 7, m7, m7b5 or dim7 shapes.')
    pair = seventh[bass * 5 + qualities.indexOf(q)]
  }
  if (fret + Math.min(...pair[0].filter((x) => x !== null)) < 1) fret += 12
  // As the frets narrow, move the index off the outside bass
  // string so the other pads can clear the edge of the neck.
  if (style !== 'barre' && string === 6) {
    const compact = { maj7: '203410', 7: '301420', m7: '203330' }
    if (fret >= 10 && compact[q]) pair = [pair[0], compact[q]]
    if (q === 'm7b5') pair = [pair[0], '302410']
  }
  // At the first fret the index lies down to spare the hand a stretch.
  if (style !== 'barre' && string === 5 && q === '7' && fret === 1)
    pair = [pair[0], '013140']
  return shape(
    token,
    pair[0].map((x) => (x === null ? null : x + fret)),
    pair[1],
    string,
  )
}
function random(seed) {
  let n = seed >>> 0
  return (size) => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0
    return Math.floor((n / 4294967296) * size)
  }
}
export function vary(sheet, seed) {
  const draw = random(seed),
    root = draw(12)
  const progression = [
    [0, 5, 3, 4, 2, 5, 1, 4],
    [5, 3, 0, 4, 1, 5, 4, 0],
    [0, 2, 3, 1, 5, 4, 3, 0],
  ][draw(3)]
  let prompt
  if (sheet.style === 'scale' || sheet.style === 'thirds') {
    prompt = name(root) + ' ' + Object.keys(families)[draw(4)] + ' scale'
  } else if (sheet.style === 'cycle') {
    prompt = qualities.map((q) => name(root) + q).join(' ')
  } else {
    const changes = progression.map((d) => {
      const jazz = sheet.style === 'seventh'
      const q = jazz
        ? ['maj7', 'm7', 'm7', 'maj7', '7', 'm7']
        : ['', 'm', 'm', '', '', 'm']
      return (
        name(
          (['broken', 'open'].includes(sheet.style) ? 0 : root) +
            [0, 2, 4, 5, 7, 9][d],
        ) + q[d]
      )
    })
    changes.splice(4, 0, '|')
    prompt = changes.join(' ')
  }
  return { ...sheet, title: 'Take ' + seed, seed, prompt }
}
function scaleLine(text, sequence, draw) {
  const match =
    /^(?:play\s+)?([a-g][#b♭♯]?)\s+(major|minor)( pentatonic)?(?: scale)?$/i.exec(
      text.trim(),
    )
  if (!match) throw Error('Try A minor pentatonic scale or Db major scale.')
  const [root] = parseRoot(match[1][0].toUpperCase() + match[1].slice(1))
  const type = (match[2] + (match[3] || '')).toLowerCase(),
    steps = families[type]
  const major = type.startsWith('major')
  let home = mod(root - 40)
  if (home < (major ? 2 : 1)) home += 12
  const ascending = steps.map((n, i) => {
    const rank = Math.floor((n + (major ? 1 : 0)) / 5)
    const pos = n - rank * 5
    const frets = Array(6).fill(null)
    frets[rank] = pos + home
    const finger = Math.min(4, 1 + pos + (major ? 1 : 0))
    return {
      ...shape(name(root + n), frets, '000000'),
      set: { frets, fingers: { [6 - rank]: finger } },
      degree: i + 1,
    }
  })
  const last = steps.length - 1
  const indexes = ascending.map((_, i) => i)
  const up = sequence
    ? indexes.slice(0, -2).flatMap((i) => [i, i + 2])
    : indexes
  const walk = [...up, ...up.slice(1, -1).reverse()]
  const motif = draw(3)
  const pattern = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    i === 7
      ? 0
      : motif === 1
        ? (i * 2) % last
        : motif === 2
          ? (i * 3) % last
          : i % last,
  )
  const path = [...walk, ...walk, ...pattern]
  // End the four-bar phrase on the tonic.
  return Array.from(
    { length: 32 },
    (_, i) => ascending[i === 31 ? 0 : path[i % path.length]],
  )
}
// Pick a root string for each chord by minimizing squared hand travel,
// including the return to bar one. Retain the written roots and qualities.
function compactLine(words, style, playable) {
  const allowed = style === 'barre' ? [6, 5] : [6, 5, 4]
  const choices = words.map((w) => {
    const options = allowed.map((s) => {
      const grip = voicing(w, style, s)
      const stops = grip.set.frets
        .filter(Boolean)
        .map((f) => 648 * (1 - 2 ** (-f / 12)))
      return { grip, z: stops.reduce((a, b) => a + b, 0) / stops.length }
    })
    if (typeof playable !== 'function') return options
    const clear = options.filter(({ grip }) => playable(grip.set.frets))
    if (!clear.length) throw Error('No clear position for ' + w)
    return clear
  })
  let winner
  const step = (a, b) =>
    (a.z - b.z) ** 2 + 36 * (a.grip.rootString - b.grip.rootString) ** 2
  for (const start of choices[0]) {
    let paths = [{ last: start, path: [start.grip], cost: 0 }]
    for (const options of choices.slice(1)) {
      paths = options.map(
        (last) =>
          paths
            .map((p) => ({
              last,
              path: [...p.path, last.grip],
              cost: p.cost + step(p.last, last),
            }))
            .sort((a, b) => a.cost - b.cost)[0],
      )
    }
    for (const p of paths) {
      const cost = p.cost + step(p.last, start)
      if (!winner || cost < winner.cost) winner = { cost, path: p.path }
    }
  }
  return winner.path
}
export function arrange(config, playable) {
  const { prompt, style, seed, bpm } = config
  if (
    !Object.hasOwn(styles, style) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 999999 ||
    !Number.isInteger(bpm) ||
    bpm < 50 ||
    bpm > 180
  )
    throw Error('Choose 50–180 BPM and a whole take number from 0 to 999999.')
  const draw = random(seed)
  const bars = [],
    events = [],
    cues = [],
    attacks = []
  const tick = 30000 / bpm
  function event(bar, slot, grip, strings, direction, kind, change, velocity) {
    const at = Math.round((bar * 8 + slot) * tick)
    const spread =
      kind === 'strum'
        ? Math.round(
            Math.min(23, (tick * 0.52) / Math.max(1, strings.length - 1)),
          )
        : 0
    const action =
      kind === 'strum'
        ? { type: kind, strings: [...strings], direction, spread, velocity }
        : { type: kind, string: strings[0], velocity, direction }
    const cue = { at, caption: grip.label, actions: [action] }
    if (change) cue.set = structuredClone(grip.set)
    const e = {
      at,
      bar,
      slot,
      grip,
      strings,
      direction,
      spread,
      index: events.length,
    }
    cues.push(cue)
    events.push(e)
    bars[bar].events.push(e)
    strings.forEach((s, i) => {
      const fret = grip.set.frets[6 - s]
      attacks.push({
        at: at + i * spread,
        s,
        fret,
        finger: names[grip.set.fingers[s]],
        midi: tuning[6 - s] + fret,
        event: e.index,
        bar,
      })
    })
  }
  if (style === 'scale' || style === 'thirds') {
    for (const [i, g] of scaleLine(
      prompt,
      style === 'thirds',
      draw,
    ).entries()) {
      const b = Math.floor(i / 8)
      if (i % 8 === 0) bars.push({ label: 'Bar ' + (b + 1), events: [] })
      event(
        b,
        i % 8,
        g,
        [6 - g.set.frets.findIndex((n) => n !== null)],
        i % 2 ? 'up' : 'down',
        'pluck',
        true,
        i % 4 ? 0.72 : 0.96,
      )
    }
  } else {
    const words = prompt
      .trim()
      .split(/[\s|,]+/)
      .filter(Boolean)
    if (!words.length || words.length > 16)
      throw Error('Enter 1–16 chords, one per bar.')
    const bassChoices = words.map((_, i) =>
      style === 'barre'
        ? 6 - ((i + seed) % 2)
        : style === 'cycle'
          ? 6
          : 6 - draw(3),
    )
    const line =
      config.compact && (style === 'seventh' || style === 'barre')
        ? compactLine(words, style, playable)
        : style === 'cycle'
          ? [6, 5, 4].flatMap((s) => words.map((w) => voicing(w, style, s)))
          : words.map((w, i) => voicing(w, style, bassChoices[i]))
    for (const [b, g] of line.entries()) {
      bars.push({ label: g.label, rootString: g.rootString, events: [] })
      const strings = g.set.frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
      const broken =
        style === 'broken' || style === 'seventh' || style === 'cycle'
      // Pick skipped strings separately so a strum never strikes through a silent interior wire.
      const slots = broken
        ? [0, 1, 2, 3, 4, 5, 6, 7]
        : [
            [0, 2, 3, 5, 6],
            [0, 1, 3, 4, 6, 7],
            [0, 2, 4, 5, 7],
          ][draw(3)]
      const n = strings.length - 1
      const motif = draw(2)
        ? [0, 1, n - 1, n, 1, n - 1, n, 1]
        : [0, n - 1, 1, n, 0, 2, 1, n - 1]
      for (const slot of slots) {
        const up = slot % 2 === 1
        const play = broken
          ? [strings[motif[slot]]]
          : up
            ? strings.slice(-3).reverse()
            : strings
        event(
          b,
          slot,
          g,
          play,
          up ? 'up' : 'down',
          broken ? 'pluck' : 'strum',
          slot === 0,
          slot === 0 ? 0.96 : up ? 0.63 : 0.83,
        )
      }
    }
  }
  const duration = Math.round(bars.length * 8 * tick)
  // Include the next downbeat so the solver prepares the wrap, even on a single bar.
  cues.push(
    { ...structuredClone(cues[0]), at: duration },
    { at: duration + 180 },
  )
  return { config: { ...config }, bars, cues, events, attacks, duration }
}

// Keep notes, timestamps, mutes, and strokes identical. The actual score
// receives no fingering hints. Update the printed fingering and expected
// attack labels separately, so the audit can detect a playback fallback.
export function automaticSong(song, instrument, planFingerings) {
  const steps = []
  for (const cue of song.cues) {
    if (!cue.set?.frets) continue
    delete cue.set.fingers
    steps.push({ frets: cue.set.frets, instrument })
  }
  const maps = planFingerings(steps)
  let j = -1
  for (const e of song.events) {
    if (song.cues[e.index].set?.frets) j++
    e.grip = { ...e.grip, set: { ...e.grip.set, fingers: maps[j] } }
  }
  for (const a of song.attacks)
    a.finger = names[song.events[a.event].grip.set.fingers[a.s]]
  return song
}

// Only the Short shifts option authorizes a different root string. Keep
// exact-position requests intact and report the affected bars to the host.
export function arrangeAutomatic(config, instrument, planFingerings) {
  function clear(frets, fingers) {
    try {
      planFingerings([
        { frets, fingers, instrument, requireBodyClearance: true },
      ])
      return true
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      return false
    }
  }
  const song = automaticSong(arrange(config, clear), instrument, planFingerings)
  song.reachWarnings = song.bars.flatMap((bar, i) => {
    return bar.events.some(
      ({ grip: { set } }) => !clear(set.frets, set.fingers),
    )
      ? [i + 1]
      : []
  })
  return song
}
