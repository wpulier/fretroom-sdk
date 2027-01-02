import {
  digits,
  pressedBy,
  smooth,
  stringsAt,
  tapHold,
  type Playing,
  type StringPose,
  type Digit,
  type Helping,
} from '../performance.ts'
import { V, type Vec } from './math.ts'

export type Grip = {
  point: Vec
  bar: number
  span: number
  amount: number
  pressure: number
  // In a line of single notes it stays where it is after the next note has come.
  kept?: number
  // How high it is over the strings, in mm, on a step from one to another.
  hop?: number
}
export function grips(o: Playing, strings: StringPose[]) {
  const map = new Map<Digit, Grip>()
  for (const row of strings)
    if (row.finger) {
      const d = row.finger,
        prev = map.get(d)
      const point = V(row.pad)
      point.y += row.radius
      if (prev && Math.abs(point.z - prev.point.z) < 1) {
        prev.bar = 1
        prev.span = Math.max(prev.span, Math.abs(point.x - prev.point.x))
        if (point.x < prev.point.x) prev.point = point
        continue
      }
      const hit = o.strokes?.find(
        (h) => h.string === row.string && h.age >= 0 && !h.ended,
      )
      if (hit && (hit.articulation ?? hit.type) === 'harmonic')
        point.y += 10 * smooth((hit.age - 75) / 180)
      map.set(d, { point, bar: 0, span: 0, amount: 1, pressure: row.pressure })
      if (hit?.hold) {
        const { fret, finger } = hit.hold
        const name = digits[finger === 'T' ? 0 : finger]
        // An explicitly targeted right-hand hammer can sound a note
        // above a held left-hand finger. Keep the original support.
        const tap = tapHold(o, hit, row.fret)
        if (tap) map.delete(d)
        if (tap || name !== d) {
          const { point } = staying(o, { string: row.string, fret, finger })
          map.set(name, { point, bar: 0, span: 0, amount: 1, pressure: 1 })
        }
      }
    }
  for (const [d, grip] of helping(o, strings)) {
    // In a fast trill the same finger starts to come down again while
    // its previous release is still fading. The live grip always wins.
    const own = map.get(d)
    if (
      !own ||
      (own.amount < grip.amount &&
        o.legato?.some((n) => n.release && digits[Number(n.finger)] === d))
    )
      map.set(d, grip)
  }
  // Brace the bending digit with the free fingers immediately behind it.
  if (o.rig?.brace)
    for (const row of strings) {
      if (!row.finger) continue
      const id = digits.indexOf(row.finger)
      for (let j = 1; j < id; j++) {
        const d = digits[id - j],
          f = row.fret - j
        if (map.has(d) || f <= (o.capo ?? 0)) continue
        const z = o.spec.scale * (1 - 2 ** (-f / 12)) - 4
        const k = row.points.findIndex((p) => p[2] >= z)
        if (k < 1) continue
        const a = V(row.points[k - 1]),
          b = V(row.points[k])
        const point = a.lerp(b, (z - a.z) / (b.z - a.z))
        point.y += row.radius
        map.set(d, {
          point,
          bar: 0,
          span: 0,
          amount: 1,
          pressure: row.pressure,
        })
      }
    }
  return map
}
// The contact of a finger that stays on its string while the next ones play.
export function staying(o: Playing, note: Omit<Helping, 'amount'>): Grip {
  const { pad, radius } = pressedBy(o, note)
  const point = V(pad)
  point.y += radius
  return { point, bar: 0, span: 0, amount: 1, pressure: 1, kept: 1 }
}
// Fingers that come down for a hammer, wait behind a pull or help to bend a string, or stay
// on it while the next ones play.
function helping(o: Playing, strings: StringPose[]) {
  const there = (o.legato ?? []).filter(
    ({ amount, roll, across }) => amount && !roll && !across,
  )
  return there.map((note): [Digit, Grip] => {
    const { string, fret, finger, amount, kept } = note
    const d = digits[finger === 'T' ? 0 : finger]
    if (kept) return [d, { ...staying(o, note), amount }]
    if (note.supports) {
      const { point } = staying(o, note)
      return [d, { point, amount, pressure: smooth(amount), span: 0, bar: 0 }]
    }
    const point = V(o.spec.frames[string + ':' + Math.round(fret)].contact)
    point.z -= 5
    if (note.release) {
      const { age } = note.release
      const row = strings[6 - string]
      point.z = pressedBy(o, note).pad[2]
      const [wire, end] = [row.wire, row.saddle]
      const y =
        wire[1] +
        ((end[1] - wire[1]) * (point.z - wire[2])) / (end[2] - wire[2])
      point.y +=
        Math.max(0, y - point.y + 0.14) * (1 - smooth(age / 70)) +
        1.3 * smooth(age / 18) * (1 - smooth(age / 65))
    }
    // Behind a finger that bends the string it goes along with the string.
    const row = strings[6 - string]
    const k =
      row.offset && fret < row.fret
        ? row.points.findIndex((p) => p[2] >= point.z)
        : 0
    if (k > 0) {
      const [a, b] = [V(row.points[k - 1]), V(row.points[k])]
      point.copy(a.lerp(b, (point.z - a.z) / (b.z - a.z)))
      // It pushes from the side, with the string against its pad.
      const by = Math.min(1, Math.abs(row.offset) / 8)
      point.x -= Math.sign(row.offset) * 3 * by * by * (3 - 2 * by)
    }
    point.y += row.radius
    return [d, { point, bar: 0, span: 0, amount, pressure: 0 }]
  })
}
const eased = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t ** 3 * (10 - 15 * t + 6 * t * t)
}
// The score eases a change. This is how much of its time has gone by.
function elapsed(u: number) {
  let low = 0,
    high = 1
  for (let k = 0; k < 24; k++) {
    const mid = (low + high) / 2
    if (eased(mid) < u) low = mid
    else high = mid
  }
  return (low + high) / 2
}
function rollPads(o: Playing, strings: StringPose[], map: Map<Digit, Grip>) {
  // Under a hammer the index bears the load across its pad. On a
  // two-string barre, bring the tip a little towards the second wire.
  const share = 0.15
  for (const note of o.legato ?? []) {
    if (note.supports) {
      const lower = strings[6 - note.string]
      if (lower.finger === 'index' && lower.fret < note.fret) {
        const grip = map.get('index')
        if (grip?.bar && grip.span < 11)
          grip.point.x += share * grip.span * note.amount
      }
    }
    if (!note.across && !note.roll) continue
    const d = digits[Number(note.finger)],
      g = map.get(d)
    if (!g || g.bar) continue
    const { amount } = note
    if (note.across) {
      const [bass, treble] = note.across
      const tip = staying(o, { ...note, string: bass }).point
      const far = staying(o, { ...note, string: treble }).point
      g.point.lerp(tip, amount)
      g.span = Math.abs(tip.x - far.x) * amount
      if (bass - treble === 1) g.point.x += share * g.span
      g.bar = amount
    } else if (note.roll) {
      const target = staying(o, note).point
      const origin = staying(o, { ...note, string: note.roll }).point
      // The fingertip flattens only part way across a neighbouring wire.
      g.point.lerp(
        strings[6 - note.roll].finger === d ? target : origin,
        0.5 * amount,
      )
      g.span = Math.abs(target.x - origin.x) * amount
      g.bar = 0.75 * amount
    }
  }
  return map
}
export function prepared(o: Playing, strings: StringPose[]) {
  const t = o.transition
  if (!t) return rollPads(o, strings, grips(o, strings))
  const helps = helping(o, strings)
  // It is a line as far as the hand is in one, whether or not a finger still holds a note.
  const line = (o.palm ?? []).reduce(
    (sum, { along, weight }) => (along === undefined ? sum : sum + weight),
    0,
  )
  const map = changed({ ...o, legato: [] }, t, strings, line)
  // Whether a finger plays, before the change and after it.
  const plays = (d: Digit, { motions, fingers }: Playing | Change) =>
    !!motions?.some(({ s }) => digits[Number(fingers?.[s])] === d)
  // A helping finger keeps its own time. It takes over as far as the change leaves it
  // free, so it can begin or end at any moment without a start.
  for (const [d, help] of helps) {
    const own = map.get(d)
    if (!own) map.set(d, help)
    else if (help.kept)
      map.set(d, onward(help, own, t, plays(d, o), plays(d, t)))
    else {
      const more = (1 - own.amount) * help.amount
      own.amount += more
      const part = more / (own.amount || 1)
      own.point.lerp(help.point, part)
      for (const k of ['bar', 'span', 'pressure'] as const)
        own[k] += (help[k] - own[k]) * part
    }
  }
  return rollPads(o, strings, map)
}
type Change = NonNullable<Playing['transition']>
// A finger that has stayed on its string through other notes, and what it plays next.
function onward(
  kept: Grip,
  own: Grip,
  t: Change,
  plays: boolean,
  next: boolean,
): Grip {
  const { point, amount } = kept
  const both = amount + (1 - amount) * own.amount
  // The note that still sounds becomes one that is kept as the change sets off, and one
  // that was kept sounds again at the end of it.
  if (point.distanceTo(own.point) < 3) {
    const w = 3 * elapsed(t.amount)
    const from = plays ? smooth(w) : 1
    return {
      ...kept,
      amount: both,
      kept: next ? from * (1 - smooth(w - 2)) : from,
    }
  }
  // It was let go, and sets out again before it is all the way up.
  if (amount < 1) {
    const share = own.amount ** 2 / (amount ** 2 + own.amount ** 2 || 1)
    return {
      ...own,
      kept: 1 - share,
      point: point.clone().lerp(own.point, share),
      amount: Math.max(amount, own.amount),
    }
  }
  // It steps over in the time of the change, no higher than it must.
  const w = elapsed(t.amount)
  const hop = 6.5 * eased((w - 0.04) / 0.45) * eased((0.88 - w) / 0.39)
  const over = eased((w - 0.1) / 0.84)
  const at = point.clone().lerp(own.point, over)
  at.y += hop
  return {
    ...own,
    kept: 1 - over,
    hop,
    point: at,
    amount: 1,
    pressure: 1 - smooth(Math.min(t.amount, 1 - t.amount) * 7),
  }
}
function changed(o: Playing, t: Change, strings: StringPose[], line = 0) {
  const start = { ...o, transition: undefined }
  const end = {
    ...start,
    barre: undefined,
    motions: t.motions,
    fingers: t.fingers,
    strokes: [],
  }
  const before = stringsAt(start),
    after = stringsAt(end)
  const from = grips(start, before),
    to = grips(end, after)
  const u = t.amount
  if (u >= 1) return to
  const changingShape = from.size > 1 || to.size > 1
  // When two fingers trade strings, fan their trajectories out along
  // the neck. Leave planted fingers and one-note releases untouched.
  // A finger that keeps one of its strings rolls onto the next one, or back.
  // It does not let go of the note it holds.
  const rolling = (d: Digit) =>
    before.some(
      (a) =>
        a.finger === d &&
        after.some(
          (b) => b.finger === d && b.string === a.string && b.fret === a.fret,
        ),
    )
  const changes = [...from].filter(([d, g]) => {
    const next = to.get(d)
    return next && g.point.distanceToSquared(next.point) > 0.01 && !rolling(d)
  })
  const spreading = changes.length > 1
  // The entire hand translates on a moving barre. Keep the fingers just
  // clear of the wires so they travel together with the index.
  const glide =
    (from.get('index')?.span ?? 0) > 12 && (to.get('index')?.span ?? 0) > 12
  const outerLane = (shape: Map<Digit, Grip>) => {
    const outer = shape.get('pinky'),
      inner = shape.get('ring')
    return outer && inner ? smooth((outer.point.x - inner.point.x + 1) / 6) : 0
  }
  const paired = outerLane(from) * outerLane(to)
  // The fingers of a chord do not leave and land as one. The one with the furthest
  // to go sets out first and lands on the beat. Each of the others starts a little
  // later and is down a little sooner, but only rests on its string until all press.
  // In a long shift the hand carries them all. Where the whole shape moves along they
  // are only a few milliseconds apart.
  // In a quick change there is only as much time for it as the finger's own way leaves.
  const time = elapsed(u)
  const span = t.duration || 1
  const move = ([d, g]: [Digit, Grip]) => to.get(d)!.point.clone().sub(g.point)
  const ways = new Map(
    changes.map((change) => [change[0], move(change).length()]),
  )
  // Letting go or coming down is a short way.
  for (const d of [...from.keys(), ...to.keys()])
    if (from.has(d) !== to.has(d)) ways.set(d, 12)
  const order = [...ways].sort(([, a], [, b]) => b - a).map(([d]) => d)
  const carried = changes
    .reduce((sum, change) => sum.add(move(change)), V([0, 0, 0]))
    .divideScalar(changes.length || 1)
  const apart =
    changes.length > 1
      ? Math.max(...changes.map((change) => move(change).distanceTo(carried)))
      : 9
  const furthest = Math.max(0, ...changes.map(([d]) => ways.get(d)!))
  // Where the hand is along the neck, with one finger to a fret.
  const place = (shape: Map<Digit, Grip>) =>
    [...shape].reduce(
      (sum, [d, g]) => sum + g.point.z - 22 * digits.indexOf(d),
      0,
    ) / shape.size
  const shift = from.size && to.size ? Math.abs(place(to) - place(from)) : 0
  const freely =
    changingShape && !glide && order.length > 1
      ? (0.5 + 0.5 * smooth((apart - 1) / 3)) *
        (1 - smooth((furthest - 40) / 40)) *
        (1 - smooth((shift - 30) / 30))
      : 0
  const quick = (d: Digit, far = 0.34) =>
    Math.min(1, Math.max(0, 1 - ways.get(d)! / (far * span)) / 0.35)
  const early = (d: Digit) =>
    freely *
    quick(d) *
    (Math.max(0, order.indexOf(d)) / (order.length - 1 || 1))
  // How far along each finger is on its own clock. One that has been waiting is free to
  // set out at once, and one that has done its part need not hurry away.
  // It waits a little for one that has to pass beside it on the way.
  const beside = new Map<Digit, number>()
  const across = new Map(
    [...to].map(([d, { point }]) => {
      const passes = changes.some(([c, g]) => {
        const side = Math.sign(digits.indexOf(c) - digits.indexOf(d))
        return side && side * (g.point.z - point.z) < 10
      })
      // Where it takes the place of another finger it gives that one all the time.
      const places = [...from].flatMap(([c, g]) =>
        c !== d && !to.has(c) ? [g.point.distanceTo(point)] : [],
      )
      const instead = smooth((18 - Math.min(...places)) / 8)
      beside.set(d, !from.has(d) && passes ? 0.5 : 1)
      return [d, beside.get(d)! * (1 - instead)]
    }),
  )
  // Even a shape that moves as one lands finger by finger, the bass side first where they
  // have as far to go. One that takes another's place comes after it, and a hand that has
  // a long way to go puts them down together.
  const late = (d: Digit) =>
    ways.get(d)! + 30 * (1 - across.get(d)!) + 0.7 * to.get(d)!.point.x
  const landing = order
    .filter((d) => to.has(d))
    .sort((a, b) => late(b) - late(a))
  const one = glide || !changingShape ? 0 : 1 - smooth((shift - 45) / 35)
  const clock = (d: Digit) => {
    if (!ways.has(d)) return time
    const turn = landing.indexOf(d) / (landing.length - 1 || 1)
    const a = from.has(d) ? Math.min(0.2, 60 / span) * early(d) : 0,
      b = to.has(d)
        ? Math.max(
            Math.min(0.25, 70 / span) * early(d) * across.get(d)!,
            Math.min(0.25, 30 / span) *
              one *
              quick(d, 0.5) *
              beside.get(d)! *
              turn,
          )
        : 0
    return Math.min(1, Math.max(0, (time - a) / (1 - a - b)))
  }
  const along = (d: Digit) => eased(clock(d))
  // On a long way the hand carries the finger, so it goes as the palm does.
  const carriedBy = (d: Digit) => {
    const i = digits.indexOf(d)
    const next = t.motions.find((m) => Number(t.fingers[m.s]) === i)
    if (!o.palm || !next) return along(d)
    return o.palm.reduce((sum, { motions, fingers, weight }) => {
      const there = motions.some(
        (m) =>
          m.s === next.s && m.fret === next.fret && Number(fingers[m.s]) === i,
      )
      return there ? sum + weight : sum
    }, 0)
  }
  const rests = (d: Digit) =>
    ways.has(d)
      ? 1.5 * smooth(8 * early(d)) * smooth((Math.min(u, 1 - u) - 0.02) * 10)
      : 0
  for (const [d, grip] of from) {
    const dest = to.get(d)
    if (!dest) {
      // The hand takes it along from here, and one that comes down brings with it.
      // It makes way sooner for one that comes down in its place.
      const near = Math.min(
        ...[...to.values()].map((g) => g.point.distanceTo(grip.point)),
      )
      const long = 0.75 - 0.3 * smooth((18 - near) / 8)
      grip.amount =
        1 -
        (changingShape && to.size ? eased((clock(d) - 0.1) / long) : smooth(u))
      continue
    }
    grip.bar += (dest.bar - grip.bar) * u
    grip.span += (dest.span - grip.span) * u
    if (rolling(d)) {
      grip.point.lerp(dest.point, u)
      continue
    }
    if (grip.point.distanceToSquared(dest.point) < 0.01) continue
    // Release pressure vertically, travel above neighbouring strings, settle. It is on
    // its way all the time the string is not pressed, not only in the middle of it.
    const w = clock(d)
    const arc = eased((w - 0.1) / 0.39) * eased((0.88 - w) / 0.39)
    const travel = grip.point.distanceTo(dest.point)
    grip.point.lerp(
      dest.point,
      glide ? along(d) : travel > 65 ? carriedBy(d) : eased((w - 0.1) / 0.84),
    )
    // One finger beside planted neighbours needs only enough height to clear the next
    // fret, not a whole hand lift. No finger goes higher than it must.
    const whole =
      changingShape && (spreading || travel >= 40 || from.size !== to.size)
    const high = whole ? 5 + 2.8 * digits.indexOf(d) : 6.5
    grip.point.y += (glide ? 3 + 1.25 * digits.indexOf(d) : high) * arc
    grip.point.x += (d === 'ring' ? 2 : -1) * arc
    if (spreading && !glide) {
      const lane = (digits.indexOf(d) - 2.5) * 8
      grip.point.z += lane * arc * (1 - smooth((travel - 60) / 85))
    }
    // The string rises as the chord lets go, and goes down as all fingers press.
    grip.point.y += rests(d) * (1 - arc)
    grip.pressure = 1 - smooth(Math.min(u, 1 - u) * 7)
  }
  if (spreading) {
    // Open the little finger toward the treble edge when its pad
    // travels past the ring finger's distal segment. Preserve anchors.
    const outer = from.get('pinky'),
      inner = from.get('ring')
    if (
      outer &&
      inner &&
      changes.some(([d]) => d === 'pinky') &&
      changes.some(([d]) => d === 'ring')
    ) {
      outer.point.x += 8 * paired * Math.sin(Math.PI * u) ** 2
    }
    // Give crossing fingertips vertical clearance while both are airborne.
    // The trajectories, including both contact endpoints, are seekable.
    const airborne = changes.sort(
      ([a], [b]) => digits.indexOf(a) - digits.indexOf(b),
    )
    for (const [i, [, g]] of airborne.entries()) {
      for (let j = 0; j < i; j++) {
        const earlier = airborne[j][1]
        const gap = earlier.point.distanceTo(g.point)
        g.point.y += 9 * smooth((13 - gap) / 9) * Math.sin(Math.PI * u) ** 2
      }
    }
  }
  for (const [d, grip] of to) {
    if (from.has(d)) continue
    grip.point.y += rests(d)
    const amount = changingShape ? eased((clock(d) - 0.05) / 0.83) : smooth(u)
    // In a line of single notes the last finger still holds its note, and this one comes
    // down just in time.
    const soon = eased((clock(d) - 0.33) / 0.55)
    from.set(d, { ...grip, amount: amount + line * (soon - amount) })
  }
  if (o.motions?.length === 1 && t.motions.length === 1) {
    // On a scale the wire rises as the pad unloads. The incoming and
    // outgoing fingers must follow that height before the free travel.
    for (const row of strings) {
      if (!row.finger) continue
      const grip = from.get(row.finger)
      if (!grip || grip.amount === 1) continue
      grip.point.y = row.pad[1] + row.radius
      grip.pressure = row.pressure
    }
  }
  return from
}
