import { openShift } from '../site/camera.js'
import { crossing, handAt, lane, reachesOver } from './over-body.ts'
import type { Kind, Spec } from './music.ts'
import {
  crown,
  smooth,
  standing,
  type Helping,
  type Hold,
  type Motion,
  type Playing,
} from './performance.ts'
import {
  sounding,
  type Finger,
  type GuitarState,
  type timeline,
} from './program.ts'
import { minimumJerk } from './touch.ts'

type Sequence = ReturnType<typeof timeline>
type Key = Sequence['keys'][number]
type Move = {
  start: number
  land: number
  // The fingers stay on the strings all the way.
  glide?: boolean
  amount: (time: number) => number
}
// `eased` is how far a hand has relaxed into the grip since it arrived, from 0 to 1.
// `soon` is its weight a moment later, from which the arm that leads the hand takes its way.
// `sways` are the slow curves on which a held hand drifts, two for each finger from the
// index on, two for the hand and one for the thumb, and `nears` is how close a waiting
// finger is to its next note. `short` is how much of a long shift the palm still has to
// go when the fingertips are down, in mm. `rests` is how far a hand with nothing to hold
// has let go.
// `idle` is its weight for the fingers that wait, where they go at their own pace.
// `gives` is how the palm answers to a line of single notes at this moment: how far it has
// turned about the finger that plays, in radians across, up and along, and how far it has
// gone up and across, in mm. After that how far up the fingers that wait are, in mm too, from
// the middle one on.
export type Rested = Hold & {
  eased?: number
  // How much time there is for the shoulder to follow this position.
  settledIn?: number
  idle?: number
  soon?: number
  sways?: number[]
  // How much of the effort of a change each finger still has, and after them the hand,
  // and which way each finger, and the thumb before them, has found a new place.
  tense?: number[]
  finds?: number[]
  gives?: number[]
  short?: number
  nears?: Partial<Record<Finger, number>>
  rests?: number
  // The body, arm and gravity at the start of the grip.
  by?: Begun
}
type Begun = {
  body: GuitarState['rig']['body']
  arm: NonNullable<GuitarState['rig']['fret']>['arm']
  gravity: GuitarState['physics']['gravity']
}
type Stage = {
  by: Begun
  position?: { from: number; until: number }
  // When its notes are held, and when the palm arrives.
  from: number
  until: number
  start: number
  end: number
  arrive: (time: number) => number
  short?: (time: number) => number
  // How far the wrist goes past its place at the end of a shift, in mm along the neck.
  past?: (time: number) => number
  // The way along the neck, in mm, on which the fingers that wait trail behind the hand.
  trail: number
  motions: Motion[]
  open: number[]
  fingers: GuitarState['fingers']
  // Notes that slide have to be read again at every moment.
  sliding: boolean
  // Over the body at first, and each time it changes sides.
  over: boolean
  flips: { at: number; over: boolean }[]
  z: number
  // How far the hand comes across the neck.
  across: number
  single: boolean
  // The line of single notes it is part of, which has settled where the hand is.
  line?: number
  // The grips it shares a position with, itself included, and its place there.
  among: Pick<Hold, 'motions' | 'fingers' | 'open' | 'along' | 'kept'>[]
  kept?: Hold['kept']
  turn: number
}
const alongOf = ({ line, z }: Stage) => (line === undefined ? undefined : z)
// A finger coming down on a hammer-on, or leaving a pull-off.
type Tap = {
  string: number
  fret: number
  finger: Finger
  from: number
  to: number
  landing: boolean
  supports?: boolean
  release?: { fret: number; lead: number }
}
// A free finger that helps another push a string.
type Helper = Pick<Tap, 'string' | 'fret' | 'finger'> &
  Record<'from' | 'down' | 'up' | 'off', number>
// A finger that stays on its string in a line of single notes, after its own note. It leaves
// between `up` and `off`.
type Kept = Pick<Tap, 'string' | 'fret' | 'finger' | 'from'> &
  Record<'up' | 'off', number> & { wide: boolean }
const reach = 260
const wait = 130
// The arm is heavier than the hand and goes at its own pace. In film of five players the
// elbow sets off, is half way and arrives within some 40 ms of the wrist, and takes as long
// or a little longer. So it goes by where the hand is in all the moments from a little
// before now until a little later, most of all by those near `early`, in ms.
const slow = { early: 0, reach: 105, looks: 13 }
// Once it has arrived it rests, and begins to wander over this time.
const rested = 1200
const looks = Array.from({ length: slow.looks }, (_, i) => {
  const from = (2 * (i + 1)) / (slow.looks + 1) - 1
  return {
    by: slow.early + slow.reach * from,
    much: 1 + Math.cos(Math.PI * from),
  }
})
// A finger on a fret, from the moment it comes down until it leaves.
type Note = {
  from: number
  // How far behind the wire each grip would have it, and where it stands.
  wishes: number[]
  place: number
  alone: number
  space: number
  // The furthest behind the wire that it still presses.
  most: number
  barre?: boolean
  crowded?: boolean
}

// A finger that keeps its note through several grips keeps its place as well. It
// stands where the most crowded of them needs it, though not past the middle of
// the fret. The fingers that arrive beside it fit in around it.
function placeFingers(seq: Sequence, specs: Record<Kind, Spec>) {
  const grips: { from: number; notes: Map<string, Note> }[] = []
  const pairs: { back: Note; front: Note; apart: number }[] = []
  for (const [i, { at, state, actions }] of seq.keys.entries()) {
    const { capo, fingers, frets, slides, instrument } = state
    const spec = specs[instrument]
    const before = grips.at(-1)?.notes
    const notes = new Map<string, Note>()
    const down = [6, 5, 4, 3, 2, 1].flatMap((string) => {
      const fret = frets[6 - string]
      const finger = Number(fingers[string])
      // A slide carries its finger along the neck, away from any one place.
      if (!fret || fret <= capo || !finger || string in slides) return []
      const [x, , z] = crown(spec, string, fret)
      const space = z - crown(spec, string, fret - 1)[2]
      return [{ fret, finger, x, space, name: `${string}:${fret}:${finger}` }]
    })
    for (const fret of new Set(down.map((n) => n.fret))) {
      const here = down.filter((n) => n.fret === fret)
      const { space } = here[0]
      const touching = [1, 2, 3, 4]
        .map((d) => here.filter((n) => n.finger === d))
        .filter((on) => on.length)
      // A finger lying over several strings has its tip on the lowest one.
      const own = standing(
        touching.map((on) => Math.min(...on.map((n) => n.x))),
        space,
      )
      const group = touching.map((on, i) => {
        const kept = on.map((n) => before?.get(n.name)).find(Boolean)
        const alone = standing([0], space)[0]
        const most = space * 0.835
        const note = kept ?? {
          from: at,
          wishes: [],
          place: 0,
          alone,
          space,
          most,
        }
        note.wishes.push(own[i])
        // The index may need to make room for the middle finger on
        // the bass side, even if the barre widens later in the hold.
        if (on.length > 1) {
          note.barre = true
          if (
            on.length === 2 &&
            on[0].finger === 1 &&
            here.some((n) => n.finger === 2 && n.x < on[0].x - 10)
          )
            note.crowded = true
        }
        for (const { name } of on) notes.set(name, note)
        return note
      })
      group.slice(1).forEach((front, i) => {
        pairs.push({ back: group[i], front, apart: own[i] - own[i + 1] })
      })
    }
    // The fret below the hammer remains down. Keep its setback, including
    // the other end of a barre, until the lower finger can move again.
    if (before)
      for (const action of actions) {
        if (action.type !== 'hammer') continue
        const s = action.string,
          previous = seq.keys[i - 1].state
        const d = previous.fingers[s]
        if (!d || Object.values(fingers).includes(d)) continue
        const support = before.get(`${s}:${previous.frets[6 - s]}:${d}`)
        if (!support) continue
        for (const [name, note] of before)
          if (note === support) notes.set(name, note)
      }
    grips.push({ from: at, notes })
  }
  for (const note of grips.flatMap((g) => [...g.notes.values()])) {
    const near = Math.min(...note.wishes),
      far = Math.max(...note.wishes)
    // A flat finger usually needs to stay close to the wire. On a
    // wide fret, stagger the two pads by up to 5 mm. Keep this placement
    // through the whole hold so the strings and skin move together.
    if (note.barre) {
      const extra = note.crowded ? Math.max(0, Math.min(5, note.space - 20)) : 0
      note.most = note.space * 0.37 + extra
    }
    note.place = Math.min(
      note.most,
      far > note.alone ? Math.min(far, Math.max(near, note.space / 2)) : near,
    )
  }
  // Fingers that share a fret keep their distance in every grip they meet in.
  // Small steps in turn settle a note that is crowded from both sides between
  // its neighbours, not wherever the last of them pushed it.
  for (let pass = 0; pass < 40; pass++)
    for (const { back, front, apart } of pairs) {
      const lack = 0.5 * (apart - (back.place - front.place))
      if (lack <= 0) continue
      const closer = Math.max(
        0,
        front.place - Math.min(4.5, front.space * 0.15),
      )
      const further = Math.max(0, back.most - back.place)
      // The later one gives way first.
      const share = 0.5 + 0.4 * Math.sign(front.from - back.from)
      const pushed = Math.min((1 - share) * lack, further)
      const drawn = Math.min(lack - pushed, closer)
      front.place -= drawn
      back.place += Math.min(lack - drawn, further)
    }
  return function placesAt(time: number): Record<string, number> {
    const n = grips.findLastIndex((g) => g.from <= time)
    // The grips on either side are part of the move, and the present one decides.
    return Object.fromEntries(
      [grips[n - 1], grips[n + 1], grips[Math.max(0, n)]].flatMap((g) =>
        g ? [...g.notes].map(([name, { place }]) => [name, place]) : [],
      ),
    )
  }
}

// The grips that bend a string by a whole step or so. For those the thumb comes over the
// edge of the neck to pull against.
export const bends = new WeakSet<Stage['among'][number]>()
// Where the last grip of a position is the one the piece began with.
export const homes = new WeakMap<
  Stage['among'],
  Pick<Stage, 'among' | 'turn'>
>()
// Where a line of single notes goes on from one position into the next, the first grips
// there. The fingers that wait look ahead to those as well.
export const onward = new WeakMap<Stage['among'], Stage['among']>()
const notesOf = ({ motions, fingers }: Pick<Hold, 'motions' | 'fingers'>) =>
  motions.map((m) => `${m.s}:${m.fret}:${fingers[m.s]}`)
type Fingered = Pick<Hold, 'motions' | 'fingers'>
// Two fingers that stay where they are anchor the hand, and so does a barre.
export function staying(a: Fingered, b: Fingered) {
  const other = notesOf(b)
  const stay = a.motions.filter((_, n) => other.includes(notesOf(a)[n]))
  const strings = stay.map((m) => m.s)
  return (
    new Set(stay.map((m) => a.fingers[m.s])).size > 1 ||
    Math.max(...strings) - Math.min(...strings) > 2
  )
}
// Where a grip has the hand along the neck.
const placed = (spec: Spec, motions: Motion[], fingers: Hold['fingers']) =>
  handAt(
    spec,
    motions.map((m) => [
      Number(fingers?.[m.s]) || 1,
      { z: spec.scale * (1 - 2 ** (-m.fret / 12)) - 5, amount: 1 },
    ]),
  )
const sameGrip = (a: Stage, b: Stage) => notesOf(a).join() === notesOf(b).join()
// How many of the grips are not simply part of another one.
function differ(grips: Pick<Hold, 'motions' | 'fingers'>[]) {
  const all = grips.map(notesOf)
  const full = all.filter(
    (a, i) =>
      !all.some(
        (b, j) =>
          i !== j &&
          a.every((n) => b.includes(n)) &&
          (b.length > a.length || j < i),
      ),
  )
  return full.length
}
// It speeds up over the first part of the time, `start`, slows down over the last, `stop`,
// and goes at the same pace between them.
function evenly(u: number, start = 1 / 14, stop = start) {
  if (u <= 0 || u >= 1) return u <= 0 ? 0 : 1
  const pace = 1 / (1 - (start + stop) / 2)
  if (u < start) return (pace * u * u) / (2 * start)
  if (u > 1 - stop) return 1 - (pace * (1 - u) ** 2) / (2 * stop)
  return pace * (u - start / 2)
}
// A palm on its arm is never at rest while the fingers play. It has a slightly different
// place for every note, sets off for it a little before the note, goes past it and settles.
// Each way it can go has a pace of its own, so they never all stop at once. `lead` is in
// ms, `pace` in turns a second, and `damp` says how soon it settles.
// `with` is where it goes for each finger, from the index on, and `far` how much that
// differs from one note to the next. First three turns, in degrees across, up and along the
// neck, and then two ways in mm, up and across. A professional's palm turned by 1.4 to 2.4
// degrees and went 1.5 to 2.9 mm from one note to the next in the same place.
const answers = [
  { lead: 130, pace: 1.7, damp: 0.6, with: [-0.2, 0.1, 0.2, -0.4], far: 0.95 },
  { lead: 200, pace: 1.3, damp: 0.6, with: [-0.7, 0.25, 1, -0.2], far: 2 },
  { lead: 160, pace: 1.5, damp: 0.6, with: [0, -0.25, -0.4, 0.5], far: 1.95 },
  { lead: 100, pace: 2, damp: 0.55, with: [0, -0.5, 0.1, 0.35], far: 0.35 },
  { lead: 150, pace: 1.2, damp: 0.6, with: [0, 0, 0, 0], far: 2.5 },
]
// The fingers that wait, from the middle one on, go up and down as well. They rise as
// another one lands and then sink back over their strings, slowly, until the next one does.
// `lands` is how far they rise for each finger. In mm, and the way a professional's went in
// three scales.
const waits = [
  {
    lead: 160,
    pace: 1.5,
    damp: 0.55,
    with: [-1.9, 0, -6.7, -6.3],
    lands: [-1.7, 0, 7.7, 6.5],
    far: 7,
  },
  {
    lead: 100,
    pace: 1.5,
    damp: 0.55,
    with: [2.9, -0.1, 0, -2.6],
    lands: [1.4, -0.5, 0, 2.2],
    far: 7,
  },
  {
    lead: 220,
    pace: 2.6,
    damp: 0.55,
    with: [-3.2, -8.2, -4.7, 0],
    lands: [4, 3.8, 8.4, 0],
    far: 7,
  },
]
const ways = [...answers.map((a) => ({ ...a, lands: [0, 0, 0, 0] })), ...waits]
// How far something on a spring has come `time` ms after it was let go.
function springs(time: number, pace: number, damp: number) {
  if (time <= 0) return 0
  const turn = (2 * Math.PI * pace * time) / 1000
  const rings = Math.sqrt(1 - damp * damp)
  return (
    1 -
    Math.exp(-damp * turn) *
      (Math.cos(rings * turn) + (damp / rings) * Math.sin(rings * turn))
  )
}
// A finger that goes along with another one: quick to go and slow to come back.
const along = (time: number) => {
  const u = Math.max(0, 1 + time / 200)
  return u * u * Math.exp(2 - 2 * u)
}
// The arm throws the hand along the neck. It speeds up and slows down evenly, like any
// reach. When time is short it speeds up sooner and keeps its top speed, so that it never
// goes faster than a hand can.
function shift(way: number, start: number, end: number) {
  const time = Math.max(1, end - start)
  const round = Math.min(
    0.6,
    Math.max(0, ((1.05 * time) / Math.max(1, way) - 1.2) / 0.675),
  )
  return (t: number) => {
    const u = Math.min(1, Math.max(0, (t - start) / time))
    const even = evenly(u, 1 / 6)
    return even + round * (minimumJerk(u) - even)
  }
}
// Where the hand lies along the neck in a line of single notes, from where each note alone
// would have it. A player keeps to one place and reaches for the notes around it, and goes
// on when more than a note or two asks for that. A finger 26 mm behind its place in the row
// costs as much as moving the hand by 8 mm, and soon far more, so a stretch is shared
// between the fingers at its ends. Ahead of it 21.5 mm cost as much: the index reaches back
// further than the little finger reaches out. To set off costs as much again as 6 mm, so
// the hand goes once and not a little with every note. A chord beside the line gives way
// much less.
const row = { back: 26, out: 21.5, chord: 6, move: 8, start: 0.8 }
type Want = { z: number; chord?: boolean }
function quietest(wants: Want[]) {
  const low = Math.min(...wants.map(({ z }) => z))
  const high = Math.max(...wants.map(({ z }) => z))
  const spots = Array.from(
    { length: Math.ceil((high - low) / 2) + 1 },
    (_, n) => low + 2 * n,
  )
  const step = 2 / row.move
  let costs = spots.map(() => 0)
  const came = wants.map(({ z, chord }) => {
    // The cheapest way to each spot from wherever the hand was, or to stay there.
    const from = spots.map((_, n) => n)
    const moved = [...costs]
    for (let n = 1; n < spots.length; n++)
      if (moved[n - 1] + step < moved[n]) {
        moved[n] = moved[n - 1] + step
        from[n] = from[n - 1]
      }
    for (let n = spots.length - 2; n >= 0; n--)
      if (moved[n + 1] + step < moved[n]) {
        moved[n] = moved[n + 1] + step
        from[n] = from[n + 1]
      }
    costs = costs.map((stays, n) => {
      const goes = moved[n] + row.start
      if (goes >= stays) from[n] = n
      const far = spots[n] - z
      const reach = chord ? row.chord : far > 0 ? row.back : row.out
      return Math.min(stays, goes) + (far / reach) ** 4
    })
    return from
  })
  let at = costs.indexOf(Math.min(...costs))
  const out: number[] = []
  for (const from of came.reverse()) {
    out.push(spots[at])
    at = from[at]
  }
  return out.reverse()
}
// Plan where the palm goes. It holds one grip for each chord, and moves as the
// fingers change. In a line of single notes it stays in position and drifts
// with the phrase. Open strings leave it time for the next grip.
export function planPalm(
  seq: Sequence,
  specs: Record<Kind, Spec>,
  moveTo: (key: Key) => Move | undefined,
) {
  const placesAt = placeFingers(seq, specs)
  const stages: Stage[] = []
  const taps: Tap[] = []
  const bars: (Omit<Helping, 'amount'> & {
    from: number
    at: number
    to: number
  })[] = []
  const pressed = (st: GuitarState): Motion[] =>
    sounding(st, specs[st.instrument].scale).flatMap((n) =>
      n.actual > st.capo ? [{ s: n.s, fret: n.actual, bend: 0 }] : [],
    )
  const same = (a: GuitarState, b: GuitarState) =>
    a.instrument === b.instrument &&
    a.capo === b.capo &&
    a.frets.every(
      (f, i) =>
        f === b.frets[i] && (!f || a.fingers[6 - i] === b.fingers[6 - i]),
    )
  // A line goes on until a slide or a leap. A leap is a note more than one string or one
  // position away with less than 450 ms to get there, where the whole hand goes. After an
  // open string there is time, unless it is in another part of the neck. For a chord in
  // it the hand is already near. In a passage where strings are bent the whole hand works,
  // and goes with the notes.
  const lines = new Map<Key, { line: number; z: number }>()
  {
    type Note = Want & {
      key: Key
      passage: { bends: boolean }
      note?: { s: number; finger: number; position: number }
    }
    const all: Note[][] = [[]]
    let passage = { bends: false }
    let before: GuitarState | undefined
    let free = false
    for (const key of seq.keys) {
      const { state } = key
      const motions = pressed(state)
      const still = before && same(before, state)
      const cut =
        before &&
        (before.instrument !== state.instrument || before.capo !== state.capo)
      before = state
      const chord = motions.length > 1
      if (cut || chord) passage = { bends: false }
      if (Object.values(state.bends).some((v) => v > 1.5)) passage.bends = true
      if (still) continue
      if (!motions.length) {
        free = true
        continue
      }
      const z = placed(specs[state.instrument], motions, state.fingers)
      const slides = Object.keys(state.slides).length > 0
      const last = all.at(-1)!.at(-1)
      const [{ s, fret }] = motions
      const finger = Number(state.fingers[s] ?? 0)
      const note = chord ? undefined : { s, finger, position: fret - finger }
      const [a, b] = [last?.note, note]
      const leaps =
        !free &&
        a &&
        b &&
        key.at - last!.key.at < 450 &&
        (Math.abs(a.s - b.s) > 1 || Math.abs(a.position - b.position) > 1)
      const far = last && Math.abs(z - last.z) > 60
      if (last && (cut || slides || leaps || far)) all.push([])
      all.at(-1)!.push({ key, z, chord: chord || slides, passage, note })
      free = false
    }
    for (const line of all) {
      // One note on its own is no line, nor one between two chords. The hand is there
      // for that note. Nor does it settle for two between leaps.
      if (line.length < 3) continue
      const notes = line.filter(
        ({ chord, passage }, n) =>
          !chord &&
          !passage.bends &&
          [line[n - 1], line[n + 1]].some((next) => next && !next.chord),
      )
      if (new Set(notes.map(({ z }) => z)).size < 2) continue
      // One finger that goes on along its string takes the hand with it.
      const parts: Note[][] = [[]]
      line.forEach((note, n) => {
        const last = line[n - 1]
        const [a, b] = [last?.note, note.note]
        const carries = a && b && a.s === b.s && a.finger === b.finger
        if (carries && Math.abs(note.z - last.z) > 20) parts.push([])
        parts.at(-1)!.push(note)
      })
      const where = parts.flatMap(quietest)
      line.forEach((note, n) => {
        if (notes.includes(note))
          lines.set(note.key, { line: line[0].key.at, z: where[n] })
      })
    }
  }
  let release: Key | undefined
  let fingersClear = 0
  seq.keys.forEach((key, i) => {
    const { at, state } = key
    const prior = seq.keys[i - 1]?.state
    const last = stages.at(-1)
    if (prior && same(prior, state)) return
    const spec = specs[state.instrument]
    const cut = !prior || prior.instrument !== state.instrument
    let motions = pressed(state)
    if (last && last.until > at) {
      last.until = at
      release = key
      const lift = !motions.length && moveTo(key)
      // A chord releases together. Give a line more time to get clear,
      // or the wrist has to catch up to a finger still holding its note.
      const fraction =
        last.line !== undefined ? 0.46 : last.single ? 0.37 : 0.24
      fingersClear = lift
        ? lift.start + fraction * (lift.land - lift.start)
        : at
    }
    const { fingers } = state
    const legato = key.actions.find(
      (a) => a.type === 'hammer' || a.type === 'pull',
    )
    if (legato && prior) {
      const pull = legato.type === 'pull'
      const before = pressed(prior).map((m) => ({
        string: m.s,
        fret: m.fret,
        finger: prior.fingers[m.s],
      }))
      const after = motions.map((m) => ({
        string: m.s,
        fret: m.fret,
        finger: fingers[m.s],
      }))
      const { player } = legato
      const tapped = 'string' in legato ? legato.string : undefined
      if (
        player &&
        player !== 'pick' &&
        state.rig.pick?.fingers?.[player]?.target
      )
        // The picking hand taps this note. The fretting hand stays where it is.
        motions = [
          ...motions.filter((m) => m.s !== tapped),
          ...pressed(prior).filter((m) => m.s === tapped),
        ]
      else {
        const plays = (type: 'pull' | 'hammer', s: number) =>
          key.actions.some((a) => a.type === type && a.string === s)
        const prev = seq.keys[i - 1].at
        const next = seq.keys[i + 1]?.at ?? Infinity
        for (const n of before) {
          if (!n.finger || after.some((m) => m.finger === n.finger)) continue
          if (plays('hammer', n.string)) {
            // The stroke keeps the underlying pad. Let the rest of a
            // partial barre curl away instead of snapping to a single tip.
            const held = before
              .filter((m) => m.finger === n.finger && m.fret === n.fret)
              .map((m) => m.string)
            if (n.finger === 1 && held.length > 1)
              bars.push({
                ...n,
                from: at,
                at,
                to: Math.min(at + 110, next),
                across: [Math.max(...held), Math.min(...held)],
              })
            continue
          }
          // Unload over the end of the old note, reserving at least 60%
          // of even a fast ornament for the preceding press.
          const release = plays('pull', n.string)
            ? {
                fret: state.frets[6 - n.string] || state.capo,
                lead: Math.min(21, (at - prev) * 0.4),
              }
            : undefined
          taps.push({
            ...n,
            from: at,
            to: at + 110,
            landing: false,
            release,
            supports: !release,
          })
        }
        for (const n of after) {
          if (!n.finger) continue
          const old = before.filter((m) => m.finger === n.finger)
          if (old.length) {
            // One finger transfers between neighbouring strings at the
            // same fret. Centre its pad between them at the handoff.
            const [from] = old
            if (
              n.finger !== 'T' &&
              old.length === 1 &&
              !after.some((m) => m !== n && m.finger === n.finger) &&
              plays('pull', n.string) &&
              from.fret === n.fret &&
              Math.abs(from.string - n.string) === 1
            )
              bars.push({
                ...n,
                from: Math.max(at - 88, prev),
                at,
                to: Math.min(at + 78, next),
                roll: from.string,
              })
            continue
          }
          // Land the supporting finger before the higher one flicks off.
          taps.push({
            ...n,
            from: Math.max(at - (pull ? 140 : 84), last?.from ?? -Infinity),
            to: at - (pull ? 34 : 0),
            landing: true,
            supports: true,
          })
        }
      }
    }
    if (!motions.length) return
    const single = motions.length === 1
    const inLine = single ? lines.get(key) : undefined
    const z = inLine?.z ?? placed(spec, motions, fingers)
    // The outer fingers bring the hand further over for a low string.
    const across = 5 * motions[0].s + 0.6 * crossing(motions, fingers)
    const move = moveTo(key)
    // A slide has taken the hand with it. It stays on that until the finger is there.
    const slid =
      prior &&
      last &&
      !cut &&
      last.until === at &&
      Object.keys(prior.slides).length > 0
    const was = slid ? pressed(prior) : []
    const there = was.length
      ? placed(spec, was, prior!.fingers)
      : (last?.z ?? z)
    const barred = (list: Motion[], by: GuitarState['fingers']) =>
      new Set(list.map((m) => by[m.s])).size < list.length
    // To or from a barre the hand turns as well, and that waits for the fingers.
    const turns =
      last && barred(motions, fingers) !== barred(last.motions, last.fingers)
    const between = last && !cut && !single && !last.single
    const inPosition =
      last && !cut && single && last.single && Math.abs(z - there) < 36
    let start = move?.start ?? at - wait,
      end = move?.land ?? at
    let arrive = move?.amount
    let pace = smooth
    let short: Stage['short'], past: Stage['past']
    if (arrive && last) {
      // A long shift is led by the hand. A waiting finger that got there first
      // would lean over its neighbour. Fingers that go from one grip to the
      // next travel with the hand. It sets off with them, not while they still press,
      // and gets ahead on the way.
      const down = new Set(last.motions.map((m) => last.fingers[m.s]))
      const fresh = motions.some((m) => !down.has(fingers[m.s]))
      const lead = fresh ? 14 * smooth((Math.abs(z - there) - 20) / 60) : 0
      const amount = arrive
      arrive = (t) => amount(t + lead * amount(t))
      if (move && !move.glide) {
        const way = Math.abs(z - there)
        const far = smooth((way - 20) / 60)
        const travel = shift(way, start, end)
        // Where the fingers can reach across, the palm does not wait for them. It is on its
        // way while the last notes still ring, and comes to rest after the new ones are down.
        const landed = stages.findLast(({ motions, fingers }, n) => {
          const before = stages[n - 1]
          return (
            !before ||
            !notesOf({ motions, fingers }).every((v) =>
              notesOf(before).includes(v),
            )
          )
        })!
        const [from, to] = [start, end]
        const sets = Math.max(from - 340, Math.min(from, landed.from + 60)),
          rests = to + 30
        const part = (t: number) => minimumJerk(Math.min(1, Math.max(0, t)))
        // Only from one chord to the next. A line of single notes keeps its own pace.
        const near = single || last.single ? 0 : 1 - smooth((way - 20) / 15)
        const quick = arrive
        const most = turns ? 0 : 0.12
        const leaves = turns ? from : Math.max(from - 35, sets)
        arrive = (t) => {
          const ahead = most * smooth((t - sets) / (to + 110 - sets))
          const slow =
            ahead + (1 - ahead) * part((t - leaves) / (rests - leaves))
          const fast = quick(t) + far * (travel(t) - quick(t))
          return fast + near * (slow - fast)
        }
        short = (t) =>
          1.8 *
          far *
          Math.sign(there - z) *
          (part((t - from) / (to - from)) - part((t - to) / 100))
      }
    }
    // One finger that goes to another fret takes the hand along.
    const played = last?.motions[0]
    const carries =
      played &&
      motions[0] &&
      played.fret !== motions[0].fret &&
      last.fingers[played.s] === fingers[motions[0].s]
    // A line begins with the hand already in position for the notes to come.
    if (cut) start = end = prior ? at : -Infinity
    else if (
      inPosition &&
      inLine &&
      inLine.line === last.line &&
      !slid &&
      !carries
    ) {
      // It crosses over as one finger lets go and the next one lands, and is on its way
      // for about as long before the note as after it, slowly and at one pace. A trained
      // player's was half across just before the note. After an open string no finger holds
      // it back, and it is there in time.
      const next = seq.keys.slice(i + 1).find((k) => !same(k.state, state))
      start = at - Math.min(260, 0.9 * (at - last.from))
      end =
        at +
        Math.min(
          last.until < at ? 60 : 240,
          0.8 * (at - start),
          0.7 * ((next?.at ?? Infinity) - at),
        )
      arrive = undefined
      pace = evenly
    } else if (inPosition) {
      // A finger can wait for the hand over a fret or so. Further than that it
      // would land first and drag the hand after it, or hold on too long.
      const far = smooth((Math.hypot(z - there, across - last.across) - 4) / 12)
      // Nor does it set off for the next note before the last finger is down.
      start = at - reach * (1 - 0.2 * far)
      start += far * Math.max(0, last.from - start)
      end = at + reach * 0.7 * (1 - far)
      arrive = undefined
    } else if (release && last && last.until < start) {
      // Once the strings are open, a large shift belongs to the release
      // of the old grip. Carry the relaxed hand in one reach and let the
      // fingers wait over the new position until their actual attack.
      // Keep small changes local and leave tight passages at their old pace.
      const way = Math.abs(z - there)
      const released = release.at
      const room = end - released
      const free = openShift(room, way, release.actions)
      const delay = Math.max(0, room - 640) * (1 - free)
      const span = room - delay
      const pace = last.single ? 1 : 1 - 0.14 * free
      const travel = Math.min(540, (165 + 0.78 * way) * pace)
      start = released + delay - free * (released - fingersClear)
      end = start + Math.min(0.82 * span, travel + (1 - free) * span)
      arrive = undefined
    }
    // There it settles into the hand for the notes to come, in the time they leave it.
    const names = (list: Motion[], by: Hold['fingers']) =>
      notesOf({ motions: list, fingers: by }).join()
    if (slid && names(was, prior.fingers) === names(motions, fingers)) {
      start = seq.keys[i - 1].at
      const next = seq.keys.slice(i + 1).find((k) => !same(k.state, state))
      end = Math.min(
        start + 2 * reach,
        Math.max(at, (next?.at ?? Infinity) - wait),
      )
      arrive = undefined
    }
    if (last && !cut) {
      start = Math.max(start, last.start + 1)
      end = Math.max(end, last.end + 1, start + 1)
    }
    // The forearm is heavy. After a shift it goes a little past its place and comes back.
    if (between) {
      const swing =
        0.8 * smooth((Math.abs(z - there) - 5) / 25) * Math.sign(z - there)
      const to = end
      past = (t) =>
        swing * smooth((t - to + 60) / 90) * (1 - smooth((t - to - 30) / 130))
    }
    const over = reachesOver(spec, motions, fingers, state.capo)
    stages.push({
      from: at,
      until: Infinity,
      start,
      end,
      arrive:
        arrive ??
        (cut
          ? (t) => (t >= at ? 1 : 0)
          : (t) => pace((t - start) / (end - start))),
      short,
      by: {
        body: state.rig.body,
        arm: state.rig.fret?.arm,
        gravity: state.physics.gravity,
      },
      past,
      trail: between && !turns ? z - there : 0,
      motions,
      open: sounding(state, spec.scale).flatMap((n) =>
        n.actual > state.capo ? [] : [n.s],
      ),
      fingers,
      sliding: false,
      over,
      flips: [],
      z,
      across,
      single,
      line: inLine?.line,
      among: [],
      turn: 0,
    })
  })
  // Follow every slide, and note where the hand has to come out over the body.
  const at = (stage: Stage, time: number) => {
    const state = seq.sample(
      Math.min(Math.max(time, stage.from), stage.until - 1e-3),
    )
    return { state, motions: pressed(state) }
  }
  for (const stage of stages) {
    const keys = seq.keys.filter(
      (k) => k.at >= stage.from && k.at < stage.until,
    )
    stage.sliding = keys.some((k) => Object.keys(k.state.slides).length > 0)
    if (!stage.sliding) continue
    const end = Math.min(stage.until, seq.duration)
    let last = stage.over
    for (let t = stage.from; t < end; t += 12) {
      const { state, motions } = at(stage, t)
      const over = reachesOver(
        specs[state.instrument],
        motions,
        stage.fingers,
        state.capo,
      )
      if (over !== last) stage.flips.push({ at: t, over })
      last = over
    }
  }
  // A ring or little finger does not bend a string on its own. The free fingers behind
  // it come down on the same string before it moves, push with it, and let go after it
  // is back, or with the chord. One that plays the next note stays down until then. A
  // program that sets `brace` decides for itself.
  const helpers: Helper[] = []
  for (const [i, stage] of stages.entries()) {
    const end = Math.min(stage.until, seq.duration)
    const after = Object.values(stages[i + 1]?.fingers ?? {}).map(Number)
    const { rig, capo } = at(stage, stage.from).state
    const bent = (t: number) => at(stage, t).state.bends
    if (
      !seq.keys.some(
        (k) =>
          k.at >= stage.from &&
          k.at <= end &&
          Object.keys(k.state.bends).length,
      )
    )
      continue
    for (const { s, fret } of stage.motions) {
      const lead = Number(stage.fingers[s])
      if (!(lead > 2) || rig.brace !== undefined) continue
      const times: number[] = []
      for (let t = stage.from; t < end; t += 12)
        if (Math.abs(bent(t)[s] ?? 0) > 0.02) times.push(t)
      if (!times.length) continue
      const busy = new Set(stage.motions.map((m) => Number(stage.fingers[m.s])))
      const [first, last] = [times[0], times.at(-1)!]
      for (let n = 1; n < lead; n++) {
        const finger = lead - n
        if (busy.has(finger) || fret - n <= capo) continue
        // With too little time to come down by itself it lands with the chord.
        const own = first - 12 - 25 * (n - 1)
        const down = own - 130 < stage.from ? stage.from : own
        const stays = after.includes(finger) && last + 170 > end
        helpers.push({
          string: s,
          fret: fret - n,
          finger: finger as Finger,
          from: down - 130,
          down,
          up: stays ? end : Math.min(last + 40, end - 130),
          off: stays ? end + 1 : Math.min(last + 170, end),
        })
      }
    }
  }
  // A finger that comes from its own last note and goes on to its own next one, somewhere
  // else along the neck, takes the hand with it. That is no position, and so no line. Nor is
  // a note by itself, after a long pause.
  const alone = stages.filter((stage, i) => {
    if (stage.line === undefined) return false
    const [m, finger] = [stage.motions[0], stage.fingers[stage.motions[0].s]]
    const beside = [stages[i - 1], stages[i + 1]].filter(
      (b) =>
        b?.line === stage.line &&
        Math.max(b.from - stage.until, stage.from - b.until) < 1600,
    )
    return (
      beside.every((b) => b.fingers[b.motions[0].s] === finger) &&
      (!beside.length || beside.some((b) => b.motions[0].fret !== m.fret))
    )
  })
  for (const stage of alone) stage.line = undefined
  // In a line of single notes a finger holds its note until the next one is down. It stays
  // there while higher fingers play the same string, and leaves for its own next note.
  type Reached = { string: number; fret: number; finger: Finger }
  const changes = new Map(seq.keys.map((key) => [key.at, key]))
  const kept: Kept[] = []
  for (const [i, stage] of stages.entries()) {
    const { motions, fingers, line, from } = stage
    const [{ s, fret }] = motions
    const finger = Number(fingers[s])
    if (line === undefined || stage.sliding || !finger) continue
    const playing = (n: number) =>
      Number(stages[n].fingers[stages[n].motions[0].s])
    let n = i + 1
    const goesOn = (n: number) =>
      stages[n]?.line === line && stages[n - 1].until >= stages[n].from
    // How much further apart it is from the finger that plays then than in an open hand.
    const { scale } = specs[at(stage, from).state.instrument]
    const along = (fret: number) => scale * (1 - 2 ** (-fret / 12))
    const stretch = (n: number) =>
      Math.abs(along(stages[n].motions[0].fret) - along(fret)) -
      Math.abs(lane[playing(n)] - lane[finger])
    while (
      goesOn(n) &&
      stretch(n) < 42 &&
      playing(n) > finger &&
      stages[n].motions[0].s === s &&
      stages[n].motions[0].fret > fret
    )
      n++
    const next = goesOn(n) ? stages[n] : undefined
    if (!next && stages[n]?.from <= stages[n - 1].until) continue
    const end = stages[n - 1].until
    let up = end,
      off = end + 100
    // A lower note on its string, or the open string, cannot sound while it is there.
    let clears = false
    if (next && playing(n) === finger) {
      // Its own next note takes it from there.
      if (n === i + 1) continue
      off = end
    } else if (next && next.motions[0].s !== s) {
      // One that a longer finger reaches past is in no hurry. One that reaches over the
      // next string is on its way as that starts to ring, or its underside would touch it.
      if (playing(n) > finger) up += 40
      else if (next.motions[0].s < s) up -= 12
      off = up + 120
    } else if (next && stages[n].motions[0].fret < fret) {
      ;[up, off] = [end - 25, end + 55]
      clears = true
    }
    // The same string rings open next, so it is nearly off by then.
    else if (end < Infinity && seq.sample(end).frets[6 - s] === 0) {
      ;[up, off] = [end - 50, end + 30]
      clears = true
    }
    // It has to be back in time for the next note that it plays.
    const again = stages.findIndex(
      ({ fingers }, k) =>
        k >= n && Object.values(fingers).map(Number).includes(finger),
    )
    // In a stretch it leaves as another finger comes down, whatever that plays.
    // Across the strings there is less room for one.
    const room = next?.motions[0].s === s ? 38 : 26
    const wide =
      next && playing(n) !== finger ? smooth((stretch(n) - room) / 10) : 0
    up += wide * (Math.min(up, end - 95) - up)
    off += wide * (Math.min(off, end + 20) - off)
    // Open notes between two fretted positions have no stage of their
    // own. A retiring pad can reach two strings across. Give it room to
    // clear the sounding wire, except when it makes the sound by pulling off.
    const change = changes.get(end)
    if (change && !change.actions.some((a) => a.type === 'pull')) {
      const { frets } = change.state
      const onString = frets[6 - s]
      const nearby = frets.some((f, j) => f === 0 && Math.abs(6 - j - s) <= 2)
      if (onString === null ? nearby : onString < fret) {
        const lead = Math.min(65, 0.55 * (end - from))
        up = Math.min(up, end - lead)
        off = Math.min(off, end + 0.32 * lead)
        clears = true
      }
    }
    const then = stages[again]
    const time = (then?.from ?? Infinity) - end
    if (time < 280 && then.line === line && !wide && !clears) {
      // With so little time it goes straight there.
      up = off = then.from
    } else if (off > end + 0.4 * time) {
      off = end + 0.4 * time
      up = Math.min(up, off - 0.28 * time)
    }
    kept.push({
      string: s,
      fret,
      finger: finger as Finger,
      from,
      up,
      off,
      wide: wide > 0.5,
    })
  }
  for (const [i, stage] of stages.entries()) {
    if (stage.line === undefined) continue
    const before = kept.filter(
      ({ from, up, finger }) =>
        from < stage.from &&
        up > stage.from - 200 &&
        finger !== Number(stage.fingers[stage.motions[0].s]),
    )
    const down = before.filter(({ up }) => up > stage.from - 30)
    // One hand holds the notes that the line has on a string, each finger at the place it
    // plays next or played last. It moves with the strings, not with the fingers. A note
    // that is more than 800 ms away can wait.
    const { scale } = specs[at(stage, stage.from).state.instrument]
    const [{ s, fret }] = stage.motions
    const own = { string: s, fret, finger: stage.fingers[s] as Finger }
    const row: Reached[] = [own]
    const near = (b: number) =>
      b === i ||
      (b > i
        ? stages[b].from - stages[i + 1].from
        : stage.from - stages[b + 1].from) < 800
    const others = stages
      .filter(
        (b, n) => b.line === stage.line && b.motions[0].s === s && near(n),
      )
      .sort(
        (a, b) => Math.abs(a.from - stage.from) - Math.abs(b.from - stage.from),
      )
      .map(({ motions: [{ fret }], fingers }) => ({
        string: s,
        fret,
        finger: fingers[s] as Finger,
      }))
    // The index marks its own fret there, whether it plays on that string or not.
    const { capo } = at(stage, stage.from).state
    const first = fret - Number(own.finger) + 1
    if (first > capo) others.push({ string: s, fret: first, finger: 1 })
    // The index and the little finger part furthest. The ring and the little finger go
    // together.
    const most = (a: number, b: number) =>
      a + b === 7 ? 16 : a * b === 4 ? 50 : 42
    const place = (fret: number) => scale * (1 - 2 ** (-fret / 12))
    for (const note of others) {
      const n = Number(note.finger)
      if (!n || row.some((b) => Number(b.finger) === n)) continue
      let z = place(note.fret)
      for (const b of row) {
        const m = Number(b.finger)
        const far = most(m, n) + Math.abs(lane[m] - lane[n])
        z = Math.min(Math.max(z, place(b.fret) - far), place(b.fret) + far)
      }
      // In a stretch the index leaves its fret, but only as far as it has to.
      const near = -12 * Math.log2(1 - z / scale)
      if (Math.abs(near - note.fret) > (n === 1 ? 1 : 0.3)) continue
      const fret = Math.round(near * 20) / 20
      row.push({ string: note.string, fret, finger: note.finger })
    }
    stage.kept = row
      .slice(1)
      .sort((a, b) => Number(a.finger) - Number(b.finger))
    const last = stages[i - 1]
    if (
      before.some(({ up, wide }) => wide && up <= stage.from - 30) &&
      last?.line === stage.line &&
      !last.sliding
    ) {
      // From a stretch the hand comes along with the finger that lands.
      const gap = stage.from - last.from
      // It takes a quarter of the way to get up to speed. It sets off earlier for that,
      // because the thumb cannot follow a faster palm.
      const lead = Math.min(140, 0.5 * gap),
        rest = Math.min(20, 0.1 * gap),
        way = lead + rest
      const start = Math.max(
        last.start + 1,
        stage.from - lead - way * (1 / 8 - 1 / 28),
      )
      const end = Math.max(last.end + 1, stage.from + rest)
      stage.start = start
      stage.end = end
      stage.arrive = (t) =>
        evenly(
          (t - start) / (end - start),
          way / 4 / (end - start),
          way / 14 / (end - start),
        )
    }
  }
  // Grips that follow each other in one position are offered to one hand. It
  // finds out for itself whether it can hold them all.
  let group: Stage[] = []
  const instruments = new Map(stages.map((s) => [s, seq.sample(s.from)]))
  for (const stage of stages) {
    const { motions, fingers, open } = stage
    const last = group.at(-1)
    const a = last && instruments.get(last)!,
      b = instruments.get(stage)!
    const near = [...group, stage].map((s) => s.z)
    // A line of single notes has a hand of its own, also beside a chord.
    const room =
      stage.line !== last?.line ? 0 : stage.line === undefined ? 40 : 8
    const together =
      last &&
      a!.instrument === b.instrument &&
      a!.capo === b.capo &&
      !last.sliding &&
      !stage.sliding &&
      last.over === stage.over &&
      ((Math.max(...near) - Math.min(...near) < room &&
        differ([...last.among, stage]) <= 12) ||
        staying(last, stage))
    if (!together) group = []
    group.push(stage)
    stage.among = together ? last.among : []
    const grip = {
      motions,
      fingers,
      open,
      along: alongOf(stage),
      kept: stage.kept,
    }
    stage.turn = stage.among.push(grip) - 1
    const wide = seq.keys.some(
      ({ at, state }) =>
        at >= stage.from &&
        at <= stage.until &&
        motions.some(({ s }) => (state.bends[s] ?? 0) > 1.5),
    )
    if (wide) bends.add(grip)
  }
  stages.forEach(({ line, among }, i) => {
    const next = stages[i + 1]
    if (line === undefined || next?.line !== line || next.among === among)
      return
    const then = stages.slice(i + 1, i + 4).filter((b) => b.line === line)
    onward.set(
      among,
      then.map((b) => b.among[b.turn]),
    )
  })
  // A piece that ends on the grip it began with comes home to the same hand, so
  // it can go round again without a jump.
  const [first, home] = [stages[0], stages.at(-1)]
  if (
    first &&
    home &&
    sameGrip(first, home) &&
    !home.sliding &&
    first.over === home.over
  ) {
    const { among, turn } = first
    const ends = home.turn === home.among.length - 1
    if (ends && (home.among !== among || home.turn !== turn))
      homes.set(home.among, { among, turn })
    Object.assign(home, { among, turn })
  }
  // A position held long enough for the shoulder to come along. Leave
  // the last part of the hold free to prepare the following position.
  for (let i = 0; i < stages.length; ) {
    const first = stages[i]
    let end = i + 1
    while (stages[end]?.among === first.among) end++
    const from = Math.max(0, first.start)
    const until = Math.min(seq.duration, stages[end]?.start ?? seq.duration)
    if (first.among.length > 1 && until - from > 500) {
      const span = { from, until }
      for (let j = i; j < end; j++) stages[j].position = span
    }
    i = end
  }
  // Bringing the hand round takes about a quarter of a second.
  const overAt = (stage: Stage, time: number) => {
    let u = stage.over ? 1 : 0
    for (const { at, over } of stage.flips)
      u += (over ? 1 : -1) * smooth((time - at) / reach + 0.5)
    return Math.min(1, Math.max(0, u))
  }
  // It takes hold and then lets the weight of the arm do the work. That goes on for a
  // few seconds, and in a long note the grip gives a little and is renewed. Both are too
  // slow to see as a movement.
  const easing = (since: number) => {
    const u = Math.max(0, since) / 1000
    return (
      (1 - (1 + u) * Math.exp(-u)) *
      (1 + 0.25 * Math.sin((2 * Math.PI * u) / 4.1))
    )
  }
  // Practised round and round, a passage meets its own beginning at its last stroke. If
  // the hand still holds the same grip there it gathers itself for it and settles anew.
  const final = seq.keys.findLast((key) => key.actions.length)?.at ?? 0
  const opening = stages.length ? Math.max(stages[0].end, stages[0].from) : 0
  const settled = (stage: Stage, time: number) => {
    const since = Math.max(stage.end, stage.from)
    if (stage !== stages.at(-1) || final <= since) return { since, still: 1 }
    if (time >= final) return { since: final, still: 1, first: opening }
    return { since, still: 1 - smooth((time - final) / 1500 + 1) }
  }
  // No finger that waits is ever quite still, and neither is the hand. Each part goes its
  // own slow way, a different one in every grip.
  const chance = (seed: number, k: number, n: number) => {
    const x = Math.sin(0.0137 * seed + 12.9898 * k + 78.233 * n) * 43758.5453
    return x - Math.floor(x)
  }
  const swaying = (since: number, seed: number) => {
    const u = since / 1000
    return Array.from({ length: 13 }, (_, k) => {
      if (k === 11) return smooth(u / 0.5)
      // The hand goes round rather than to and fro, so that it never stops to turn back.
      const round = k === 9 ? 0.25 : 0
      const [a, b, c, d] = [1, 2, 3, 4].map((n) =>
        chance(seed, round ? 8 : k, n),
      )
      const wave = (turns: number, from: number) =>
        Math.sin(2 * Math.PI * (turns * u + from))
      // A finger is quicker than the arm, and goes further, more up and down than aside.
      const pace = k < 8 ? 1.7 : k === 12 ? 1.4 : 1
      const [far, more] = k < 8 ? (k % 2 ? [1, 0.5] : [1.5, 0.6]) : [1, 0.3]
      return (
        far * wave(pace / (2.6 + 1.4 * a), b + round) +
        more * wave(pace / (1.2 + 0.7 * c), d + round)
      )
    })
  }
  const living = (stage: Stage, time: number) => {
    const { since, still, first = since } = settled(stage, time)
    const sways = swaying(time - since, first)
    const ahead = still < 1 ? swaying(time - final, opening) : sways
    return sways.map((v, k) => v * still + ahead[k] * (1 - still))
  }
  // A change takes some effort, and the fingers that wait show it. Once the others are
  // down they let go of it, each in its own time.
  const tensing = (since: number, seed: number) => {
    const fingers = [1, 2, 3, 4].map((k) => {
      const [late, long] = [chance(seed, k, 5), chance(seed, k, 6)]
      return 1 - smooth((since - 200 * late) / (260 + 160 * long))
    })
    return [...fingers, 1 - smooth((since + 60) / 460)]
  }
  // In a longer hold one of them, or the thumb, finds itself a new place every second or
  // two. In between it stays there.
  const finding = (time: number, seed: number, { fingers, motions }: Stage) => {
    // After an hour it has found all its places.
    const since = Math.min(time, 36e5)
    const busy = motions.map((m) => Number(fingers[m.s]))
    const free = [0, 1, 2, 3, 4].filter((k) => !busy.includes(k))
    const finds = [0, 0, 0, 0, 0]
    let last = -1
    for (let n = 0; ; n++) {
      const from = 450 + 1200 * n + 600 * chance(seed, n, 7)
      if (since <= from) return finds
      const others = free.filter((k) => k !== last)
      const k = others[Math.floor(chance(seed, n, 8) * others.length)] ?? 0
      const side = finds[k] ? -Math.sign(finds[k]) : chance(seed, k, 9) - 0.5
      const next = Math.sign(side) * (0.6 + 0.4 * chance(seed, n, 10))
      finds[k] += (next - finds[k]) * smooth((since - from) / 320)
      last = k
    }
  }
  // Where the palm would come to rest for each note of a line. A chord holds it still.
  const playing = ({ line, fingers, motions }: Stage) =>
    line === undefined ? 0 : Number(fingers[motions[0]?.s] ?? 0)
  // A hand that stretches from one note to the next is taut, and hardly gives at all.
  const taut = (a: Stage | undefined, b: Stage | undefined) => {
    if (!a || !b || a.line !== b.line || !playing(a) || !playing(b)) return 0
    const { scale } = specs[instruments.get(b)!.instrument]
    const [from, to] = [a, b].map(({ motions: [{ fret }] }) => fret)
    const far = scale * Math.abs(2 ** (-from / 12) - 2 ** (-to / 12))
    return smooth(
      (far - Math.abs(lane[playing(a)] - lane[playing(b)]) - 16) / 20,
    )
  }
  const spots: number[][] = []
  stages.forEach((stage, i) => {
    const finger = playing(stage)
    const last = stages[i - 1]
    const gives =
      1 - 0.7 * Math.max(taut(last, stage), taut(stage, stages[i + 1]))
    // On its way to another string the hand moves enough, and the palm goes only half as far.
    const over =
      last && playing(last) && last.motions[0].s !== stage.motions[0].s
    spots.push(
      ways.map(({ with: goes, far }, k) => {
        if (!finger) return 0
        const at = goes[finger - 1] + far * (2 * chance(stage.from, k, 11) - 1)
        if (k >= answers.length) return at
        return over ? (gives * at + spots[i - 1][k]) / 2 : gives * at
      }),
    )
  })
  // A piece that comes home goes round again, and the palm goes on as if it had.
  const ends = stages.at(-1)
  const round =
    ends && stages.length > 1 && sameGrip(stages[0], ends)
      ? ends.from - stages[0].from
      : 0
  if (round) spots[spots.length - 1] = spots[0]
  const beats = stages.map(({ from }, i) => ({ from, i }))
  const rounds = round
    ? [
        ...beats.slice(0, -1).map(({ from, i }) => ({ from: from - round, i })),
        ...beats,
        ...beats.slice(1).map(({ from, i }) => ({ from: from + round, i })),
      ]
    : beats
  const giving = (time: number) => {
    // From the last note that it has settled for to the one it sets off for.
    const last = (at: number) => rounds.findLastIndex(({ from }) => from <= at)
    const recent = rounds.slice(
      Math.max(0, last(time - 1600)),
      last(time + 250) + 1,
    )
    return ways.map(({ lead, pace, damp, lands }, k) => {
      let at = spots[recent[0]?.i ?? 0]?.[k] ?? 0
      recent.forEach(({ from, i }, n) => {
        // From its place for one note to that for the next, and what the landing adds.
        if (n)
          at +=
            (spots[i][k] - spots[recent[n - 1].i][k]) *
            springs(time - from + lead, pace, damp)
        at += (lands[playing(stages[i]) - 1] ?? 0) * along(time - from)
      })
      return k < 3 ? (at * Math.PI) / 180 : at
    })
  }
  // While only open strings ring the hand lets go. It gathers itself as it sets off for the
  // next grip, and is back in shape when the next finger comes down.
  const resting = (time: number) =>
    stages.reduce((sum, { until }, i) => {
      const next = stages[i + 1]
      const from = next?.from ?? Infinity
      if (time <= until || time >= from || from - until < 500) return sum
      // When the arm arrives early its fingers can stay relaxed.
      // They gather again on the approach to the next stopped note.
      const stays = next
        ? 1 -
          smooth(2 * next.arrive(time)) *
            (1 - smooth((from - next.end - 180) / 320))
        : 1
      const lets =
        smooth((time - until - 40) / 450) *
        (1 - smooth((time - from + 420) / 300))
      return sum + stays * lets
    }, 0)
  // Before the next grip the hand gathers itself. A finger that plays there comes down a
  // little before its turn, or the hand comes to rest because it has far to go.
  const nearing = (
    stage: Stage,
    next: Stage | undefined,
    time: number,
    rests: number,
  ) => {
    const nears: NonNullable<Rested['nears']> = {}
    for (const i of Object.values(stage.fingers)) nears[i] = 1 - rests
    if (!next) return { nears, calm: 1 }
    const near = smooth((time - next.start) / 350 + 1)
    const far = smooth((Math.abs(next.z - stage.z) - 15) / 30)
    for (const i of Object.values(next.fingers))
      nears[i] = Math.max(nears[i] ?? 0, near * (1 - far) + rests * (1 - near))
    return { nears, calm: 1 - far * smooth((time - next.start) / 700 + 1) }
  }
  // How much of a change of position it is: every finger that has a fret in both grips has
  // another one there, about a fret further on.
  const rowOf = ({ motions: [{ s, fret }], fingers, kept = [] }: Stage) =>
    new Map([
      [Number(fingers[s]), fret],
      ...kept.map((n): [number, number] => [Number(n.finger), n.fret]),
    ])
  const shifted = (a: Stage, b: Stage) => {
    const [from, to] = [rowOf(a), rowOf(b)]
    const { scale } = specs[instruments.get(b)!.instrument]
    const along = (fret: number) => scale * 2 ** (-fret / 12)
    const ways = [...from].flatMap(([finger, fret]) =>
      to.has(finger) ? [Math.abs(along(to.get(finger)!) - along(fret))] : [],
    )
    return ways.length ? smooth((Math.min(...ways) - 8) / 10) : 0
  }
  // In a line of single notes only the finger that plays hurries. The others go over to
  // the next note evenly, from the middle of the one before it on. In 773 notes of three
  // scales half of their way falls in the middle half of that time.
  // Where the whole row goes on to other frets they cannot, since some still hold a note
  // until the next one is down. Then they all go together, right after it.
  // The distance between two settled positions is constant across all frames
  // and contact probes. Build it only once for each adjacent pair.
  const shifts = new Map<Stage, number>()
  for (let i = 1; i < stages.length; i++) {
    const a = stages[i - 1],
      b = stages[i]
    if (a.line !== undefined && a.line === b.line) shifts.set(b, shifted(a, b))
  }
  const drifting = (a: Stage, b: Stage, time: number) => {
    if (a.line === undefined || a.line !== b.line) return b.arrive(time)
    const goes = shifts.get(b)!
    const lead = (1 - goes) * Math.min(200, (b.from - a.from) / 2),
      lag = (1 - 0.25 * goes) * Math.min(200, (b.until - b.from) / 2)
    const u = evenly((time - b.from + lead) / (lead + lag), 1 / 8)
    return u + goes * (smooth(u) - u)
  }
  // The grip of a stage at that moment.
  const held = (stage: Stage, time: number) => ({
    by: stage.by,
    motions: stage.sliding ? at(stage, time).motions : stage.motions,
    open: stage.open,
    fingers: stage.fingers,
    along: alongOf(stage),
    kept: stage.kept,
    over: overAt(stage, time),
    ...(stage.sliding ? {} : { among: stage.among, turn: stage.turn }),
  })
  // Each transition is clamped at both ends. Include its anticipation, the
  // free fingers (up to 200 ms either way) and any overlap with neighbours.
  // Prefix / suffix bounds also work for cuts and dense, overlapping grips.
  const starts = stages.map((s) => Math.min(s.start, s.from) - 400)
  const settledBy = stages.map((s) => Math.max(s.end, s.from) + 400)
  for (let i = 1; i < stages.length; i++) {
    if (stages[i].arrive(starts[i]) !== 0) starts[i] = -Infinity
    if (stages[i].arrive(settledBy[i]) !== 1) settledBy[i] = Infinity
    if (i > 1) settledBy[i] = Math.max(settledBy[i], settledBy[i - 1])
  }
  for (let i = starts.length - 2; i > 0; i--)
    starts[i] = Math.min(starts[i], starts[i + 1])
  // Index 0 is the starting pose. Never discard the grip before a transition.
  const upper = (bounds: number[], time: number) => {
    let lo = 1,
      hi = bounds.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (bounds[mid] <= time) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  function nearby(
    first: number,
    last: number,
    visit: (stage: Stage, i: number) => void,
  ) {
    const stop = Math.min(upper(starts, last), stages.length)
    for (let i = upper(settledBy, first) - 1; i < stop; i++) visit(stages[i], i)
  }
  // The grips that the arm is between. It never goes from one guitar to another.
  const cuts = seq.keys.flatMap((key, i) =>
    i && seq.keys[i - 1].state.instrument !== key.state.instrument
      ? [key.at]
      : [],
  )
  function carrying(time: number) {
    const from = cuts.findLast((at) => at <= time) ?? -Infinity,
      until = cuts.find((at) => at > time) ?? Infinity
    const within = (by: number) =>
      Math.max(from, Math.min(until - 1e-3, time + by))
    const [first, last] = [looks[0].by, looks.at(-1)!.by].map(within)
    const arm: Rested[] = []
    let sum = 0
    nearby(first, last, (stage, i) => {
      const next = stages[i + 1]
      if ((i && stage.arrive(last) <= 0) || (next && next.arrive(first) >= 1))
        return
      const weight = looks.reduce((all, { by, much }) => {
        const t = within(by)
        const share = (i ? stage.arrive(t) : 1) - (next ? next.arrive(t) : 0)
        return all + much * Math.max(0, share)
      }, 0)
      if (!weight) return
      sum += weight
      // Towards the end it comes to rest again, where the piece may start over.
      const { since, still } = settled(stage, time)
      const rest = smooth((time - since) / rested) * still
      const sways = living(stage, time).map((v) => v * rest)
      // It takes close to half a second to turn the shoulders. Scale
      // down the movement when a change would cut it short.
      const span = stage.position
      const settledIn = span
        ? smooth((time - span.from) / 460) *
          smooth((span.until - time) / 460) *
          smooth((span.until - span.from - 500) / 500)
        : 0
      arm.push({ ...held(stage, time), weight, sways, settledIn })
    })
    for (const hold of arm) hold.weight /= sum
    return arm
  }
  return function plan(
    time: number,
  ): Pick<Playing, 'palm' | 'arm' | 'legato' | 'places'> {
    const palm: (Rested & { soon: number })[] = []
    const arm = carrying(time)
    let sum = 0,
      later = 0,
      all = 0,
      past = 0,
      lined = 0,
      // How fast the hand goes along the neck, in mm per ms.
      speed = 0
    const rests = resting(time)
    const gives = giving(time)
    nearby(time - 40, time + 900, (stage, i) => {
      const next = stages[i + 1]
      const share = (time: number) =>
        Math.max(
          0,
          (i ? stage.arrive(time) : 1) - (next ? next.arrive(time) : 0),
        )
      const weight = share(time),
        lead = share(time + 40),
        idle = Math.max(
          0,
          (i ? drifting(stages[i - 1], stage, time) : 1) -
            (next ? drifting(stage, next, time) : 0),
        )
      // The grip after this one can be worked out before it is needed.
      const soon =
        weight === 0 && stage.start > time && stage.start < time + 900
      if (stage.trail)
        speed +=
          (stage.trail * (stage.arrive(time) - stage.arrive(time - 40))) / 40
      if (!weight && !lead && !soon && !idle) return
      past += weight * (stage.past?.(time) ?? 0)
      sum += weight
      if (stage.line !== undefined) lined += weight
      all += idle
      later += lead
      const { since, still, first = since } = settled(stage, time)
      const { nears, calm } = nearing(stage, next, time, rests)
      const sways = living(stage, time)
      palm.push({
        ...held(stage, time),
        weight,
        idle,
        soon: lead,
        short: stage.short?.(time),
        eased: easing(time - since) * still,
        sways: sways.map((v) => v * calm),
        tense: tensing(time - since, first).map((v) => 1 - still * (1 - v)),
        finds: finding(time - since, first, stage).map((v) => v * still * calm),
        nears,
        rests,
      })
    })
    // The fingers that wait trail behind in a shift, and swing back to their places as the
    // hand stops. The wrist goes a little further, and comes back.
    const trails = 2 * Math.tanh(speed / 0.2)
    for (const hold of palm) {
      hold.weight /= sum
      hold.idle! /= all
      hold.soon /= later
      for (const k of [1, 3, 5, 7]) hold.sways![k] += trails
      hold.sways![9] -= past / (0.75 * sum)
      // What is left of a line dies out on the way to a chord, not as that is held.
      hold.gives = gives?.map((v) => (v * lined) / sum)
    }
    const legato: Helping[] = taps.flatMap(
      ({ from, to, landing, release, ...note }) => {
        if (release && time >= from - release.lead && time < to) {
          const age = time - from
          const amount = 1 - smooth(age / (to - from))
          return [
            {
              ...note,
              amount: age >= 0 ? amount : 0,
              release: { ...release, age },
            },
          ]
        }
        const held = landing && time >= to && time < to + 34
        if (time < from || (time >= to && !held)) return []
        // Right after another change it has no time to come down, and is there at once.
        const t = to > from ? Math.min(1, (time - from) / (to - from)) : 1
        return [{ ...note, amount: landing ? t ** 1.6 : 1 - smooth(t) }]
      },
    )
    for (const { from, down, up, off, ...note } of helpers) {
      const amount = Math.min(
        smooth((time - from) / (down - from)),
        1 - smooth((time - up) / (off - up)),
      )
      if (amount > 0) legato.push({ ...note, amount })
    }
    for (const { from, at, to, ...note } of bars) {
      if (time < from || time >= to) continue
      const amount =
        time < at
          ? smooth((time - from) / (at - from))
          : 1 - smooth((time - at) / (to - at))
      if (amount) legato.push({ ...note, amount })
    }
    const places = placesAt(time)
    for (const { string, fret, finger, from, up, off } of kept) {
      if (time < from || time >= off) continue
      const amount = up < off ? 1 - smooth((time - up) / (off - up)) : 1
      if (
        legato.some(
          (note) =>
            note.release &&
            note.finger === finger &&
            note.string === string &&
            note.fret === fret,
        )
      )
        continue
      legato.push({ string, fret, finger, amount, kept: true })
      const name = `${string}:${fret}:${finger}`
      places[name] ??= placesAt(from)[name]
    }
    return {
      palm: palm.length ? palm : undefined,
      arm: arm.length ? arm : undefined,
      legato,
      places,
    }
  }
}
