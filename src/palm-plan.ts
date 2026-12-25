import { crossing, handAt, reachesOver } from './over-body.ts'
import type { Kind, Spec } from './music.ts'
import {
  crown,
  smooth,
  standing,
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
export type Rested = Hold & {
  eased?: number
  soon?: number
  sways?: number[]
  // How much of the effort of a change each finger still has, and after them the hand,
  // and which way each finger, and the thumb before them, has found a new place.
  tense?: number[]
  finds?: number[]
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
  // The grips it shares a position with, itself included, and its place there.
  among: Pick<Hold, 'motions' | 'fingers' | 'open'>[]
  turn: number
}
// A finger coming down on a hammer-on, or leaving a pull-off.
type Tap = {
  string: number
  fret: number
  finger: Finger
  from: number
  to: number
  landing: boolean
}
// A free finger that helps another push a string.
type Helper = Pick<Tap, 'string' | 'fret' | 'finger'> &
  Record<'from' | 'down' | 'up' | 'off', number>
const reach = 260
const wait = 130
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
}

// A finger that keeps its note through several grips keeps its place as well. It
// stands where the most crowded of them needs it, though not past the middle of
// the fret. The fingers that arrive beside it fit in around it.
function placeFingers(seq: Sequence, specs: Record<Kind, Spec>) {
  const grips: { from: number; notes: Map<string, Note> }[] = []
  const pairs: { back: Note; front: Note; apart: number }[] = []
  for (const { at, state } of seq.keys) {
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
        // Flat over several strings it only presses them all close to the wire.
        if (on.length > 1) note.most = Math.min(note.most, space * 0.37)
        for (const { name } of on) notes.set(name, note)
        return note
      })
      group.slice(1).forEach((front, i) => {
        pairs.push({ back: group[i], front, apart: own[i] - own[i + 1] })
      })
    }
    grips.push({ from: at, notes })
  }
  for (const note of grips.flatMap((g) => [...g.notes.values()])) {
    const near = Math.min(...note.wishes),
      far = Math.max(...note.wishes)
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
// The arm throws the hand along the neck. It speeds up and slows down evenly, like any
// reach. When time is short it speeds up sooner and keeps its top speed, so that it never
// goes faster than a hand can.
function shift(way: number, start: number, end: number) {
  const time = Math.max(1, end - start)
  const round = Math.min(
    0.6,
    Math.max(0, ((1.05 * time) / Math.max(1, way) - 1.2) / 0.675),
  )
  const ramp = 1 / 6
  const even = (u: number) =>
    u < ramp
      ? (u * u) / (2 * ramp * (1 - ramp))
      : u > 1 - ramp
        ? 1 - (1 - u) ** 2 / (2 * ramp * (1 - ramp))
        : (u - ramp / 2) / (1 - ramp)
  return (t: number) => {
    const u = Math.min(1, Math.max(0, (t - start) / time))
    return even(u) + round * (minimumJerk(u) - even(u))
  }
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
  let released = -Infinity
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
      released = at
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
        // The lower finger holds on under a hammer-on. In a pull-off it is down
        // before the upper one flicks away.
        if (pull)
          for (const n of before)
            if (n.finger && !after.some((m) => m.finger === n.finger))
              taps.push({ ...n, from: at, to: at + 110, landing: false })
        for (const n of after)
          if (n.finger && !before.some((m) => m.finger === n.finger))
            taps.push({
              ...n,
              from: Math.max(at - (pull ? 140 : 84), last?.from ?? -Infinity),
              to: at - (pull ? 34 : 0),
              landing: true,
            })
      }
    }
    if (!motions.length) return
    const z = placed(spec, motions, fingers)
    const single = motions.length === 1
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
    // A line begins with the hand already in position for the notes to come.
    if (cut) start = end = prior ? at : -Infinity
    else if (inPosition) {
      // A finger can wait for the hand over a fret or so. Further than that it
      // would land first and drag the hand after it, or hold on too long.
      const far = smooth((Math.hypot(z - there, across - last.across) - 4) / 12)
      // Nor does it set off for the next note before the last finger is down.
      start = at - reach * (1 - 0.2 * far)
      start += far * Math.max(0, last.from - start)
      end = at + reach * 0.7 * (1 - far)
      arrive = undefined
    } else if (last && last.until < start) {
      // Nothing is held. Leave early and take the time there is, and be there before the
      // fingers come down.
      start = Math.max(released, end - 640)
      end -= 0.18 * (end - start)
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
          : (t) => smooth((t - start) / (end - start))),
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
    const together =
      last &&
      a!.instrument === b.instrument &&
      a!.capo === b.capo &&
      !last.sliding &&
      !stage.sliding &&
      last.over === stage.over &&
      ((Math.max(...near) - Math.min(...near) < 40 &&
        differ([...last.among, stage]) <= 12) ||
        staying(last, stage))
    if (!together) group = []
    group.push(stage)
    stage.among = together ? last.among : []
    const grip = { motions, fingers, open }
    stage.turn = stage.among.push(grip) - 1
    const wide = seq.keys.some(
      ({ at, state }) =>
        at >= stage.from &&
        at <= stage.until &&
        motions.some(({ s }) => (state.bends[s] ?? 0) > 1.5),
    )
    if (wide) bends.add(grip)
  }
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
  // While only open strings ring the hand lets go. It gathers itself as it sets off for the
  // next grip, and is back in shape when the next finger comes down.
  const resting = (time: number) =>
    stages.reduce((sum, { until }, i) => {
      const next = stages[i + 1]
      const from = next?.from ?? Infinity
      if (time <= until || time >= from || from - until < 500) return sum
      const stays = next ? 1 - smooth(2 * next.arrive(time)) : 1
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
  return function plan(
    time: number,
  ): Pick<Playing, 'palm' | 'legato' | 'places'> {
    const palm: (Rested & { soon: number })[] = []
    let sum = 0,
      later = 0,
      past = 0,
      // How fast the hand goes along the neck, in mm per ms.
      speed = 0
    const rests = resting(time)
    stages.forEach((stage, i) => {
      const next = stages[i + 1]
      const share = (time: number) =>
        Math.max(
          0,
          (i ? stage.arrive(time) : 1) - (next ? next.arrive(time) : 0),
        )
      const weight = share(time),
        lead = share(time + 40)
      // The grip after this one can be worked out before it is needed.
      const soon =
        weight === 0 && stage.start > time && stage.start < time + 900
      if (stage.trail)
        speed +=
          (stage.trail * (stage.arrive(time) - stage.arrive(time - 40))) / 40
      if (!weight && !lead && !soon) return
      past += weight * (stage.past?.(time) ?? 0)
      sum += weight
      later += lead
      const { since, still, first = since } = settled(stage, time)
      const { nears, calm } = nearing(stage, next, time, rests)
      const sways = swaying(time - since, first)
      const ahead = still < 1 ? swaying(time - final, opening) : sways
      palm.push({
        by: stage.by,
        motions: stage.sliding ? at(stage, time).motions : stage.motions,
        open: stage.open,
        fingers: stage.fingers,
        weight,
        soon: lead,
        short: stage.short?.(time),
        over: overAt(stage, time),
        eased: easing(time - since) * still,
        sways: sways.map((v, k) => (v * still + ahead[k] * (1 - still)) * calm),
        tense: tensing(time - since, first).map((v) => 1 - still * (1 - v)),
        finds: finding(time - since, first, stage).map((v) => v * still * calm),
        nears,
        rests,
        ...(stage.sliding ? {} : { among: stage.among, turn: stage.turn }),
      })
    })
    // The fingers that wait trail behind in a shift, and swing back to their places as the
    // hand stops. The wrist goes a little further, and comes back.
    const trails = 2 * Math.tanh(speed / 0.2)
    for (const hold of palm) {
      hold.weight /= sum
      hold.soon /= later
      for (const k of [1, 3, 5, 7]) hold.sways![k] += trails
      hold.sways![9] -= past / (0.75 * sum)
    }
    const legato = taps.flatMap(({ from, to, landing, ...note }) => {
      const held = landing && time >= to && time < to + 34
      if (time < from || (time >= to && !held)) return []
      // Right after another change it has no time to come down, and is there at once.
      const t = to > from ? Math.min(1, (time - from) / (to - from)) : 1
      return [{ ...note, amount: landing ? t ** 1.6 : 1 - smooth(t) }]
    })
    for (const { from, down, up, off, ...note } of helpers) {
      const amount = Math.min(
        smooth((time - from) / (down - from)),
        1 - smooth((time - up) / (off - up)),
      )
      if (amount > 0) legato.push({ ...note, amount })
    }
    return {
      palm: palm.length ? palm : undefined,
      legato,
      places: placesAt(time),
    }
  }
}
