// Everything that can be played: the examples, and whatever somebody puts in a lesson. A
// song, a scale, a chord and a line of TAB are all the same kind of thing here: something
// with a title and with cues for the guitar.
import {
  parseTextTab,
  planFingerings,
  planPicking,
  pitchClass,
  resolveMusic,
  spell,
  tonicName,
  tuning,
} from './sdk/guitar.js'
import { songs } from './songs.js'
import { voicing } from './scores.js'
import { arpeggios, chords, line, progressions, scales } from './practice.js'
import {
  chordLabels,
  degreeOf,
  fretsOf,
  known,
  lengths,
  plain as inAscii,
  withHarmony,
} from './harmony.js'
import {
  bentBack,
  plainTab,
  quarters,
  ringing,
  strokesOf,
  timed,
} from './rhythm.js'
import { demos } from './demos-list.js'

export { songs, progressions }
const sdk = { planFingerings, planPicking }
export const songOf = (key) => songs.find((s) => s.id === key)
export const isBoard = (key) => key.startsWith('board.')

/* ----------------------------------------------------- the three ways to play */

export const ways = { pick: 'Pick', hybrid: 'Hybrid', fingerstyle: 'Fingers' }
const struck = ({ type }) =>
  type === 'pluck' || type === 'dead' || type === 'strum'

/**
 * The same notes at the same time, plucked another way. A pick sweeps the strings that
 * fingers would take together, and hybrid players give the top strings to two fingers.
 */
export function replay(cues, way) {
  const beats = cues.filter((c) => c.actions?.some(struck))
  const groups = beats.map(({ actions }) => {
    const hits = actions.filter(struck),
      sweep = hits.find((a) => a.type === 'strum')
    const strings = [
      ...new Set(hits.flatMap((a) => a.strings ?? [a.string])),
    ].sort((a, b) => b - a)
    return {
      strings,
      velocity: Math.max(...hits.map((a) => a.velocity ?? 0.75)),
      ...(sweep && {
        direction: sweep.direction ?? 'down',
        spread: sweep.spread ?? 20,
      }),
      // Two strings at once fall under one stroke of the pick, always down.
      ...(!sweep &&
        way === 'pick' &&
        strings.length > 1 && { direction: 'down' }),
    }
  })
  let turn = 0
  const plan = planPicking(groups, way).map((made, i) => {
    const { strings, velocity, direction } = groups[i]
    return way === 'hybrid' &&
      !direction &&
      strings.length === 1 &&
      strings[0] < 3
      ? [
          {
            type: 'pluck',
            string: strings[0],
            player: turn++ % 2 ? 'ring' : 'middle',
            direction: 'up',
            hybrid: true,
            velocity,
          },
        ]
      : made
  })
  const next = new Map(
    beats.map((cue, i) => {
      const was = cue.actions.filter(struck)
      // The plan assigns picking fingers and direction. Retain the touch
      // and damping of each string, even across a pinch / sweep change.
      const strings = new Map()
      for (const hit of was) {
        for (const s of hit.strings ?? [hit.string]) {
          strings.set(s, {
            velocity: hit.velocities?.[s] ?? hit.velocity,
            stop: hit.stops?.[s] ?? (hit.type === 'strum' ? undefined : hit.duration),
            articulation: hit.articulations?.[s] ?? (hit.type === 'dead' ? 'dead' : undefined),
          })
        }
      }
      const actions = plan[i].map((a) => {
        if (a.type !== 'strum') {
          const note = strings.get(a.string)
          return {
            ...a,
            velocity: note.velocity ?? a.velocity,
            ...(note.stop && { duration: note.stop }),
            ...(note.articulation && { type: note.articulation }),
          }
        }
        const stroke = { ...a }
        const prior = was.find(hit => hit.type === 'strum')
        if (prior?.duration) stroke.duration = prior.duration
        for (const s of a.strings) {
          const { velocity, stop, articulation } = strings.get(s)
          if (velocity !== undefined) (stroke.velocities ??= {})[s] = velocity
          if (stop !== undefined) {
            ;(stroke.stops ??= {})[s] = stop
            // An explicitly short note must still fit within the sweep.
            const j = a.strings.indexOf(s)
            if (j) stroke.spread = Math.min(stroke.spread, stop * 0.9 / j)
          }
          if (articulation) (stroke.articulations ??= {})[s] = articulation
        }
        return stroke
      })
      return [
        cue,
        {
          ...cue,
          actions: [...actions, ...cue.actions.filter((a) => !struck(a))],
        },
      ]
    }),
  )
  return cues.map((c) => next.get(c) ?? c)
}

/* ------------------------------------------------------------- what there is */

const names = {
  major: 'Major',
  minor: 'Minor',
  'major pentatonic': 'Major pentatonic',
  'minor pentatonic': 'Minor pentatonic',
  maj7: 'Major 7',
  7: 'Dominant 7',
  m7: 'Minor 7',
}
const kindsOf = (key, kinds) =>
  kinds.map((type) => ({
    id: key + '.' + type,
    title: names[type],
    key,
    fields: { type },
  }))
export const techniques = {
  Bend: 'Bend',
  Slide: 'Slide',
  Legato: 'Hammer-on and pull-off',
  Fret: 'Press and release',
  Pick: 'Alternate picking',
  Anchor: 'G to C · Keep one finger',
}
// Strings in eighth notes, the tempo, and the frets from the low E string.
export const patterns = {
  Travis: ['Travis picking', '6 3 4 1 6+2 3 4 2', 92, '0 2 2 1 0 0'],
  Ballad: ['Ballad', '6+1 3 2 3 5+1 3 2 3', 88, '0 2 2 0 0 0'],
  Country: ['Country', '6+2 3 4+1 3 5+2 3 4+1 3', 90, '0 2 2 0 0 0'],
  Roll: ['Across the strings', '6 5 4 3 2 1 2 3', 112, '0 2 2 0 0 0'],
}
const strumming = ['Strumming', 'D - D U - U D U', 96, '0 2 2 0 0 0']
const byPattern = ([, strings, bpm, frets]) => ({ strings, bpm, frets })

export const catalog = [
  {
    id: 'songs',
    title: 'Songs',
    items: songs.map(({ id, title, credit }) => ({
      id,
      key: id,
      title,
      note: credit,
    })),
  },
  {
    id: 'chords',
    title: 'Chords',
    items: [
      {
        id: 'shape',
        key: 'board.chord',
        title: 'Chord shapes',
        note: 'Any chord, on the neck',
      },
      {
        id: 'changes',
        key: 'chords',
        title: 'Chord changes',
        note: 'Type the chords you want',
      },
    ],
  },
  {
    id: 'scales',
    title: 'Scales',
    items: kindsOf('scale', Object.keys(scales)),
  },
  {
    id: 'arpeggios',
    title: 'Arpeggios',
    items: kindsOf('arpeggio', ['major', 'minor', 'maj7', '7', 'm7']),
  },
  {
    id: 'techniques',
    title: 'Techniques',
    items: [
      ...Object.entries(techniques).map(([name, title]) => ({
        id: 'technique.' + name,
        key: 'technique.' + name,
        title,
      })),
      {
        id: 'strum',
        key: 'strum',
        title: 'Strumming',
        fields: byPattern(strumming),
      },
      {
        id: 'pattern',
        key: 'pattern',
        title: 'Picking pattern',
        fields: { pattern: 'Travis', ...byPattern(patterns.Travis) },
      },
    ],
  },
]
/** What a lesson can also hold, made from nothing. */
export const own = [
  {
    id: 'tab',
    key: 'tab',
    title: 'Write TAB',
    note: 'Numbers on the strings, played for you',
  },
  {
    id: 'sheet',
    key: 'chords',
    title: 'Write chords and lyrics',
    note: 'Words with the chords over them',
    sheet:
      '[Verse]\n[G]Write your own words [D]here\nand [Em]put a chord where it [C]falls',
  },
  {
    id: 'free',
    key: 'board.free',
    title: 'Make a chord',
    note: 'Tap notes on the neck',
  },
  {
    id: 'music',
    key: 'music',
    title: 'Music loop',
    note: 'Try a C major scale in two sections',
    fields: {
      music: {
        kind: 'scale',
        root: 'C',
        family: 'major',
        octaves: 1,
        direction: 'up',
        bpm: 80,
        subdivision: 'quarter',
        style: 'pick',
      },
      phrases: [
        {
          id: 'lower',
          title: 'First four notes',
          from: 0,
          to: { beat: 5 },
        },
        {
          id: 'upper',
          title: 'Last four notes',
          from: { beat: 5 },
          to: { beat: 9 },
        },
      ],
    },
  },
]

/** The fields over the guitar that belong to a piece. */
export const needs = (key) =>
  ({
    scale: ['root', 'bpm'],
    arpeggio: ['root', 'bpm'],
    chords: ['chords', 'bpm'],
    strum: ['strings', 'frets', 'bpm'],
    pattern: ['pattern', 'thumb', 'strings', 'frets', 'bpm'],
    tab: ['tab', 'each', 'bpm'],
    'board.chord': ['chord', 'quality', 'place'],
    'board.free': ['window'],
    'board.midi': ['midi'],
  })[key] ?? (songOf(key) ? ['bpm'] : [])
/** Everything that somebody can say about a piece, also what has no field on the page. */
export const fieldsOf = (key) => [
  ...needs(key),
  ...({
    scale: ['type'],
    arpeggio: ['type'],
    music: ['music', 'directions', 'phrases'],
    tab: ['rhythm', 'meter', 'ring'],
    chords: ['strum', 'meter'],
  }[key] ?? []),
]
export const defaults = {
  root: 'A',
  type: 'major',
  chords: 'C Am F G',
  chord: 'C',
  quality: '',
  place: '',
  each: 'eighth',
  pattern: 'Travis',
  ...byPattern(patterns.Travis),
  tab: [...'eBGDAE'].map((s) => s + '|' + '-'.repeat(40) + '|').join('\n'),
}
/** Six strings that wait for the first number, or nothing at all. */
export const isBlank = (tab) => {
  const lines = plainTab(tab).split('\n').filter(Boolean)
  return (
    (lines.length > 0 || !tab.trim()) &&
    lines.length % 6 === 0 &&
    !/[\dx]/i.test(lines.join('\n'))
  )
}
export const tempoOf = (key) =>
  ({ scale: 96, arpeggio: 96, chords: 92, tab: 84 })[key] ?? songOf(key)?.bpm

const qualityNames = {
  '': '',
  m: 'm',
  7: '7',
  maj7: 'maj7',
  m7: 'm7',
  m7b5: 'm7♭5',
  dim7: 'dim7',
}
export const qualities = [
  ['', 'Major'],
  ['m', 'Minor'],
  ['7', '7'],
  ['maj7', 'Major 7'],
  ['m7', 'Minor 7'],
  ['m7b5', 'Minor 7♭5'],
  ['dim7', 'Diminished 7'],
]
const pretty = (name) => name.replace(/^([A-G])b/, '$1♭')
const places = {
  open: 'Open',
  6: '6th string',
  5: '5th string',
  4: '4th string',
}
/** Every place on the neck where the SDK knows this chord, the easiest one first. */
export function shapes(chord, quality) {
  const name = chord + quality,
    out = []
  const attempt = (id, ...how) => {
    try {
      out.push([id, places[id], voicing(name, ...how).set])
    } catch {}
  }
  attempt('open', 'open')
  const style = quality && quality !== 'm' ? 'seventh' : 'barre'
  for (const s of [6, 5, 4]) attempt(String(s), style, s)
  const low = ([id, , { frets }]) =>
    id === 'open' ? -1 : Math.min(...frets.filter((f) => f !== null))
  return out.sort((a, b) => low(a) - low(b))
}

/** What lies under the guitar: `tab`, `chords` or `notes`, as somebody wants it or as it fits. */
export function viewOf({ key, sheet, paper }) {
  const chords = sheet || ['chords', 'board.chord', 'board.free'].includes(key)
  return paper?.view ?? (chords ? 'chords' : 'tab')
}

/** What a piece is called, unless somebody has given it a name. */
export function titleOf({ key, fields = {}, sheet }) {
  if (sheet !== undefined && key === 'chords') return 'My song'
  const set = { ...defaults, ...fields }
  const song = songOf(key)
  if (song) return song.title
  if (demos[key]) return demos[key].title
  if (key.startsWith('technique.')) return techniques[key.split('.')[1]] ?? key
  const root = pretty(set.root)
  switch (key) {
    case 'scale':
      return `${root} ${set.type} scale`
    case 'arpeggio':
      return `${root} ${names[set.type]?.toLowerCase() ?? set.type} arpeggio`
    case 'chords':
      return set.chords
        .trim()
        .split(/[\s|,]+/)
        .map((word) => pretty(word.split(':')[0]))
        .join(' ')
    case 'strum':
      return 'Strumming'
    case 'pattern':
      return patterns[set.pattern]?.[0] ?? 'Picking pattern'
    case 'tab':
      return 'My TAB'
    case 'board.chord':
      return pretty(set.chord) + (qualityNames[set.quality] ?? set.quality)
    case 'board.free':
      return 'My chord'
    case 'board.empty':
      return 'Empty set'
    case 'music':
      return 'Music loop'
    case 'unknown':
      return 'Something unknown'
  }
  return 'Something new'
}
/** The row of the list that a piece came from. */
export const rowOf = ({ key, fields = {} }) =>
  key === 'scale' || key === 'arpeggio'
    ? key + '.' + (fields.type ?? defaults.type)
    : ({ 'board.chord': 'shape', chords: 'changes', 'board.free': 'free' }[
        key
      ] ?? key)

/* ------------------------------------------------------------------ patterns */

function pickingPattern(
  { strings: rhythm, bpm, frets: voicing, style, thumb },
  sweeping,
) {
  const frets = fretsOf(voicing)
  const strings = frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
  const tokens = rhythm.trim().toUpperCase().split(/\s+/)
  if (tokens.length > 64) throw Error('Use up to 64 eighth notes.')
  const tick = 30000 / bpm
  const groups = tokens.map((token, i) => {
    if (token === '-') return []
    const m = /^([DU])?([1-6](?:\+?[1-6]){0,5})?$/.exec(token)
    if (!m || !token)
      throw Error(
        'Use string numbers, + for two at once, D or U to strum, and - to rest.',
      )
    const direction = m[1] && (m[1] === 'D' ? 'down' : 'up')
    const hit = m[2] ? m[2].replaceAll('+', '').split('').map(Number) : strings
    if (!hit.length || new Set(hit).size !== hit.length)
      throw Error('Choose different strings for each stroke.')
    const muted = hit.find((s) => !strings.includes(s))
    if (muted)
      throw Error(`String ${muted} is silent in this chord. Change its fret.`)
    const sweeps = direction || (sweeping && hit.length > 1)
    return {
      type: sweeps ? 'strum' : 'pluck',
      strings: hit,
      direction,
      velocity: i % 4 === 0 ? 0.84 : i % 2 === 0 ? 0.72 : 0.62,
      ...(sweeps && {
        spread: Math.min(
          direction === 'up' ? 16 : 21,
          (tick * 0.55) / hit.length,
        ),
      }),
    }
  })
  if (!groups.some((g) => g.strings)) throw Error('Give it at least one note.')
  // The loop starts and ends halfway between beats.
  let cues = groups.flatMap((g, i) =>
    g.strings
      ? [
          {
            at: Math.round((i + 0.5) * tick),
            actions:
              g.type === 'strum'
                ? [g]
                : g.strings.map((string) => ({
                    type: 'pluck',
                    string,
                    velocity: g.velocity,
                  })),
          },
        ]
      : [],
  )
  cues = replay(cues, style)
  if (thumb && style === 'fingerstyle')
    cues = cues.flatMap(({ actions, ...cue }) => {
      const own = actions.filter((a) => a.player === 'thumb')
      return own.length ? [{ ...cue, actions: own }] : []
    })
  if (!cues.length) throw Error('Give the thumb at least one note.')
  groups.forEach((g, i) => {
    if (!g.strings) cues.push({ at: Math.round((i + .5) * tick), rest: true })
  })
  cues.sort((a,b) => a.at - b.at)
  return [
    {
      at: 0,
      set: {
        frets,
        rig: { plectrum: { openness: sweeping ? 0.77 : 0 } },
        physics: { sweep: 0.45 },
      },
    },
    ...cues,
    { at: Math.round(tokens.length * tick) },
  ]
}

/* ---------------------------------------------------------------------- TAB */

const located = ({ message, location }) =>
  (location ? `Line ${location.line}, column ${location.column}. ` : '') +
  message
function written({ tab, bpm, each, rhythm, meter, ring, style, kind }) {
  const { text, notes: letDown } = bentBack(plainTab(tab))
  if (!text.trim())
    throw Error('The TAB has no line with a string. Write each like e|--5--|.')
  let columns
  try {
    columns = parseTextTab(text)
  } catch (e) {
    throw Error(located(e.issue ?? e))
  }
  // An x in a chord is a string that stays silent. By itself it is a stroke of its own,
  // and a whole chord of them is one on the lowest string.
  const dead = (n) => n.technique === 'dead',
    silent = columns.map(({ notes }) => {
      const all = notes.filter(dead).map((n) => n.string)
      return all.length === notes.length ? all.slice(0, -1) : all
    })
  columns = columns.map((column, i) => ({
    ...column,
    notes: column.notes.filter((n) => !silent[i].includes(n.string)),
  }))
  // A stroke over several strings cannot take a note along that the left hand makes. Then
  // every string is struck by itself, and `replay` puts together what goes together.
  const apart = columns.some(
    ({ notes }) =>
      notes.length > 1 && notes.some((n) => /hammer|pull/.test(n.technique)),
  )
  const { events, beats, written } = timed(columns, { rhythm, each, meter }),
    beat = 60000 / bpm,
    muted = events.flatMap(({ at }, i) =>
      silent[i].map((string) => ({ at: Math.round(at * beat), string })),
    )
  // A hand that could not hold what still rings lets go of it.
  const cuts = new Set()
  let made
  while (!made?.ok) {
    made = resolveMusic({
      kind: 'events',
      timebase: 'beats',
      beatUnit: 4,
      bpm,
      instrument: kind,
      // Choose the grip and attack together. Forcing a pick here turned
      // an ordinary fingerstyle pinch into a brush even after replay.
      style: apart ? 'fingerstyle' : style,
      events: ring ? ringing(events, beats, cuts) : events.map(e => ({
        ...e,
        // The editor's ring switch also controls inferred bass sustain.
        notes: e.notes.map(n => n.string >= 4 ? { ...n, duration: e.duration } : n),
      })),
    })
    if (made.ok) break
    const [issue] = made.issues,
      at = Number(issue.eventId?.split('-')[1]) - 1
    if (!ring || issue.code !== 'GRIP' || cuts.has(at))
      // Whoever writes on the strings sees which notes they are.
      throw Object.assign(Error(located(issue)), {
        event: at,
        plain:
          columns[at]?.notes.length > 1
            ? 'No hand can hold these notes together.'
            : issue.message,
      })
    cuts.add(at)
  }
  const { cues, duration } = made.arrangement
  const end = Math.round(beats * beat)
  const plain = cues
    .filter((c) => c.at < duration)
    .map(({ at, set, ...cue }) => {
      const { instrument, tuning, capo, ...rest } = set ?? {}
      return { at: Math.round(at), ...cue, ...(set && { set: rest }) }
    })
  const list = replay(letGo(plain, events, letDown, beat), style)
  for (const mark of written ?? []) {
    if (!mark.mark.startsWith('r')) continue
    const at = Math.round(mark.at * beat)
    const cue = list.find(c => c.at === at)
    if (cue) cue.rest = true
    else list.push({ at, rest: true })
  }
  list.sort((a,b) => a.at - b.at)
  // Before the first note the hand is ready for it.
  if (!list[0].set) list[0] = { ...list[0], set: list.find((c) => c.set).set }
  if (ring)
    for (const { actions } of list)
      for (const a of actions ?? []) if (a.type !== 'dead') delete a.duration
  list.push(
    { ...structuredClone(list[0]), actions: [], at: end },
    { at: end + 200 },
  )
  return {
    value: list,
    duration: end,
    ...(muted.length && { muted }),
    ...(written && {
      rhythm: written.map(({ at, ...mark }) => ({
        at: Math.round(at * beat),
        ...mark,
      })),
    }),
  }
}
// A written release adds a return to the resolved bend. Keep its attack
// and arrival time, then hold the pitch before relaxing the string.
function letGo(cues, events, notes, beat) {
  if (!notes.size) return cues
  const out = [...cues]
  for (const { at, duration, notes: struck } of events)
    for (const { string, location } of struck) {
      if (!notes.has(location.line + ':' + location.column)) continue
      const start = Math.round(at * beat)
      const length = duration * beat
      const target = cues.find(c =>
        c.at > start && c.at < start + length && c.set?.bends?.[string])
      if (!target) continue
      const end = Math.round(start + length * 0.85)
      const release = Math.round(end - Math.min(165, length * 0.24))
      for (const time of [release, end]) {
        if (time <= target.at) continue
        const i = out.findIndex(c => c.at === time)
        const cue = i < 0 ? { at: time, ease: 'smooth' } : out[i]
        const bends = { ...target.set.bends, ...cue.set?.bends }
        if (time === end) bends[string] = 0
        const next = { ...cue, set: { ...cue.set, bends } }
        if (i < 0) out.push(next)
        else out[i] = next
      }
    }
  return out.sort((a, b) => a.at - b.at)
}

/* --------------------------------------------------------------- techniques */

const clips = fetch(new URL('./sdk/lessons/movement.json', import.meta.url))
  .then((r) => r.json())
  .catch(() => [])

/* ------------------------------------------------------------- the diagrams */

// The hand that rests over the strings holds a pick, or it does not.
export const resting = {
  pick: { player: 'pick' },
  hybrid: { player: 'pick', hybrid: true },
  fingerstyle: { player: 'thumb' },
}

/* ---------------------------------------------------------------- the chords */

// Shapes for the chords that the examples do not know: the ones that somebody has written
// down, and a few that everybody uses.
function shapesFor(names, own = {}) {
  const shapes = {}
  for (const name of new Set(names)) {
    const shape = own[name] ?? known[name]
    if (shape) shapes[name] = fretsOf(shape)
    else if (
      !qualities.some(([q]) => /^[A-G][b#]?/.exec(name)?.[0] + q === name)
    )
      throw Error(
        `There is no shape for ${name} yet. Its six frets in "shapes" add it.`,
      )
  }
  return shapes
}

/* -------------------------------------------------------------- in one piece */

// Beats to a bar, where it is not four.
const meters = { 'rising-sun': 2, romance: 3, greensleeves: 2 }
/** How long a bar of a piece is. A technique and somebody's own cues have none. */
function barOf(key, { bpm, meter }) {
  const song = songOf(key)
  if (song) return ((meters[song.id] ?? 4) * 60000) / song.bpm
  if (key.startsWith('technique.') || key === 'cues' || key === 'music' || !bpm)
    return
  const own = key === 'tab' || key === 'chords'
  return (quarters(own ? meter : undefined) * 60000) / bpm
}
/**
 * Works out a piece. `set` holds the fields over the guitar, the way and the guitar. A song
 * comes in its own `tempo`, whatever it is played at, and everything else in the asked one.
 */
export const build = async (key, set) => ({
  ...(await make(key, set)),
  bar: barOf(key, set),
  tempo: key === 'technique.Anchor' ? 80 : songOf(key)?.bpm ?? (needs(key).includes('bpm') ? set.bpm : undefined),
})
async function make(key, set) {
  const { style, kind: instrument, bpm } = set
  const title = titleOf({ key, fields: set })
  if (key === 'music') {
    let a = set.arrangement
    if (!a) {
      const result = resolveMusic(set.music)
      if (!result.ok) throw Error(result.issues[0].message)
      a = result.arrangement
    }
    return {
      title,
      value: a.cues,
      events: a.events,
      duration: a.duration,
      captions: true,
      directed: true,
    }
  }
  const song = songOf(key)
  if (song) {
    if (style === song.style) return { ...song, value: song.cues }
    // What is said about a song is about the way it was written for.
    return { ...song, about: undefined, value: replay(song.cues, style) }
  }
  if (key === 'technique.Anchor') {
    const bpm = 80, tick = 30000 / bpm
    const grips = [
      { frets:[null,null,null,4,3,3], fingers:{3:2,2:1,1:1}, root:'G' },
      { frets:[null,null,null,5,5,3], fingers:{3:2,2:3,1:1}, root:'C' },
    ]
    const value = [3,2,1,2,3,2,1,2].map((string,i) => ({
      at: i*tick, ...(i % 4 === 0 && { set:grips[i/4], caption:grips[i/4].root }),
      actions:[{ type:'pluck', string }],
    }))
    value.push({ at:8*tick })
    return { title, value:replay(value,style), duration:8*tick, tempo:bpm,
      about:'Keep the index on the first string as the other fingers move.' }
  }
  if (key.startsWith('technique.')) {
    const clip = (await clips).find((c) => c.name === key.split('.')[1])
    if (!clip) throw Error('This technique could not be loaded. Try again.')
    // One clip is written for the fingers, the others for a pick.
    const written = demos[key]?.style ?? 'pick'
    return {
      title,
      about: clip.description,
      guide: demos[key]?.guide,
      value: style === written ? clip.cues : replay(clip.cues, style),
      duration: clip.cues.at(-1).at,
      view: clip.view,
      captions: true,
    }
  }
  if (demos[key])
    return { ...demos[key], board: true, value: demos[key].make(set) }
  const rig = { plectrum: resting[style] }
  switch (key) {
    case 'scale':
    case 'arpeggio': {
      const steps = (key === 'scale' ? scales : arpeggios)[set.type]
      if (!steps)
        throw Error('There is no ' + key + ' called ' + set.type + '.')
      const { cues, duration } = line(sdk, {
        root: set.root,
        steps,
        style,
        bpm,
        instrument,
      })
      const about =
        key === 'scale'
          ? 'Two octaves in one position, up and down.'
          : 'The notes of a chord, one by one.'
      return {
        title,
        about,
        mapped: true,
        root: set.root,
        value: cues,
        duration,
      }
    }
    case 'chords': {
      const { meter, strum } = set
      const bar = quarters(meter)
      if (bar % 0.5)
        throw Error('Chords go in eighths. Use a meter like 4/4, 3/4 or 6/8.')
      const names = lengths(inAscii(set.chords), bar)
      if (!names.length) throw Error('Put a chord in the words, like [G]this.')
      const { cues, duration } = chords(sdk, {
        names,
        style,
        bpm,
        instrument,
        shapes: shapesFor(
          names.map((c) => c.name),
          set.shapes,
        ),
        meter,
        strum: strum?.trim() ? strokesOf(strum, meter) : undefined,
      })
      return {
        title,
        about: names.every((c) => c.beats === bar)
          ? 'One bar for each chord.'
          : undefined,
        value: cues,
        duration,
      }
    }
    case 'strum':
    case 'pattern': {
      const value = withHarmony(pickingPattern(set, key === 'strum'))
      return {
        title,
        about:
          key === 'strum'
            ? 'D is down, U is up, - is a rest.'
            : 'Numbers are strings. + plays two at once, - is a rest.',
        value,
        duration: value.at(-1).at,
      }
    }
    case 'tab':
      // Six empty strings wait for the first number.
      if (isBlank(set.tab))
        return {
          title,
          about: 'Six strings, waiting for your notes.',
          board: true,
          view: 'front',
          value: { frets: Array(6).fill(null), rig },
        }
      return {
        title,
        about: 'Written in TAB.',
        ...written(set),
      }
    case 'board.chord': {
      const all = shapes(set.chord, set.quality)
      if (!all.length) throw Error('There is no shape for ' + title + ' yet.')
      const [, , { frets, fingers }] =
        all.find(([id]) => id === String(set.place)) ?? all[0]
      const held = frets.filter((f) => f)
      const low = Math.max(0, Math.min(...held) - 1)
      return {
        title,
        about: 'Tap a string to hear it, or strum.',
        board: true,
        value: {
          ...chordLabels(set.chord + set.quality, frets),
          labels: 'note',
          frets,
          fingers,
          rig,
          camera: { range: [low, Math.max(low + 4, ...held)] },
        },
      }
    }
    case 'board.free':
      return {
        title,
        about: 'Tap a fret to add a note. Tap its dot to take it away.',
        board: true,
        input: 'fret',
        value: {
          labels: 'note',
          frets: Array(6).fill(null),
          rig,
          camera: { range: [0, 5], orbit: null },
        },
      }
    case 'board.empty':
      return {
        title,
        board: true,
        view: 'front',
        value: { frets: Array(6).fill(null), labels: 'none', rig },
      }
    case 'cues':
      return { title, value: [{ at: 0 }] }
  }
  throw Error('This page does not know how to play that yet.')
}

/* ------------------------------------------------------------------ helpers */

/** What a pitch is called over this root, as on the guitar: G, or G3 with its octave. */
export function noteName(pitch, root = 0, octaves, degree) {
  const name = spell(
    pitch,
    tonicName(root),
    degree ?? degreeOf(pitch - pitchClass(root)),
  )
  return octaves ? name : name.replace(/-?\d+$/, '')
}
// Every place that a scale uses, with the same words as the note that sounds: its name, its
// degree or its finger. They are grey, and the root is black. The one that sounds has the
// colour.
export function mapOf(cues, root = 0, { words, octaves } = {}) {
  let open = tuning,
    capo = 0
  const places = new Map()
  for (const { set } of cues) {
    root = set?.root ?? root
    open = set?.tuning ?? open
    capo = set?.capo ?? capo
    set?.frets?.forEach((fret, i) => {
      if (fret === null) return
      const pitch = open[i] + (fret || capo)
      const degree = set.roles?.[6 - i] ?? degreeOf(pitch - pitchClass(root))
      places.set(i + ':' + fret, {
        string: 6 - i,
        fret,
        text:
          words === 'note'
            ? noteName(pitch, root, octaves, degree)
            : words === 'finger'
              ? String(fret ? (set.fingers?.[6 - i] ?? '·') : 'O')
              : degree,
        color: degree === '1' ? '#15171b' : '#5b616b',
        hideOnNote: true,
      })
    })
  }
  return [...places.values()]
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
