// A player's hand is quiet. A finger that lifts, a passing note or an open string
// moves fingers and leaves the palm, wrist and thumb where they are, and in one
// position the thumb pivots on its spot. In a shift the arm arrives with the fingers, and
// so does the picture that follows it. MODEL and SHARD=n/m as elsewhere,
// ONLY=text picks pieces by name, SHOW=1 prints the worst moments of every piece.
import assert from 'node:assert/strict'
import { phrase, models, shard } from './hand-fixture.mjs'
import { handPath, songs } from '../examples/songs/songs.js'
import { voicing } from '../examples/performance-lab/scores.js'
const { perform } = await import('../src/hands.ts')

const limits = {
  // A grip whose fingers all belong to the grip beside it. Wrist and thumb tip.
  lift: 6,
  // Over 400 ms with the knuckles within 6 mm along the neck.
  thumb: 12,
  wrist: 18,
  // To or from a barre the whole hand turns. In film from fixed cameras one player's
  // wrist lies 16 to 43 mm further round in a barre than in arched chords at the same
  // frets (four pairs of held grips, measured in the picture), and laying down only
  // the index takes another player 14 mm. The limit is the largest of them. The thumb
  // goes from the edge of the board to the middle of the back, about 30 mm.
  barre: { wrist: 43, thumb: 30 },
  // While two fingers or more stay pressed where they are and others join or leave.
  // Past the natural span of the hand the wrist has to help, and the thumb rolls.
  held: 6,
  stretched: { wrist: 20, thumb: 12 },
  // Once the fingers are down after a shift of more than 25 mm, wrist and elbow only
  // settle, over the next half second or until the fingers leave.
  arrives: 4,
  // The camera of the songs page is there too. One that goes on moving slides the arm
  // along behind the fingers. Before and after a grip it may be on its way.
  camera: 3,
  // And the knuckles stay this near to where it looks, while they are held.
  middle: 32,
}
const names = ['index', 'middle', 'ring', 'pinky']
// Fingers further apart along the neck than an open hand falls: a finger for each
// fret, and a quarter more.
const fan = [-24, 0, 20, 38]
const stretched = (spec, down) => {
  const at = down.map((n) => {
    const [i, , fret] = n.split(':').map(Number)
    return [i, spec.scale * (1 - 2 ** (-fret / 12))]
  })
  return at.some(([i, z]) =>
    at.some(([j, y]) => i > j && z - y > 1.25 * (fan[i] - fan[j])),
  )
}
const progressions = {
  'C Am F G': ['C', 'Am', 'F', 'G', 'C'],
  'G D Em C': ['G', 'D', 'Em', 'C', 'G'],
  'A D E A': ['A', 'D', 'E', 'A'],
  'Dm Am E7 Am': ['Dm', 'Am', 'E7', 'Am'],
}
// One finger lifts out of a chord and comes back, then the next one does.
const lifted = (chord) => {
  const set = voicing(chord, 'open').set
  const down = Object.entries(set.fingers).filter(([s]) => set.frets[6 - s])
  const cues = [{ at: 0, set }]
  for (const [s] of down) {
    if (down.filter(([, d]) => d === set.fingers[s]).length > 1) continue
    const fingers = { ...set.fingers }
    delete fingers[s]
    const at = cues.at(-1).at + 400
    cues.push({
      at,
      set: { frets: set.frets.map((f, i) => (6 - i === +s ? 0 : f)), fingers },
    })
    cues.push({ at: at + 400, set })
  }
  return [...cues, { at: cues.at(-1).at + 600 }]
}
const clips = (spec) => [
  ...songs
    .filter(
      (s) => (s.instrument ?? spec.id) === spec.id || process.env.BOTH !== '0',
    )
    .map((s) => ({ name: s.id, cues: s.cues })),
  ...Object.entries(progressions).map(([name, chords]) => ({
    name,
    cues: [
      ...chords.map((c, i) => ({ at: 700 * i, set: voicing(c, 'open').set })),
      { at: 700 * chords.length },
    ],
  })),
  ...['C', 'Am', 'G', 'D', 'E', 'A', 'Dm'].map((c) => ({
    name: 'lift ' + c,
    cues: lifted(c),
  })),
]
const far = (p, q) => Math.hypot(...p.map((x, i) => x - q[i]))
const grip = (o) =>
  (o.motions ?? [])
    .filter((m) => m.fret > (o.capo ?? 0) && o.fingers?.[m.s])
    .map((m) => [m.s, m.fret, o.fingers[m.s]].join(':'))
// A finger that lies over two strings or more.
const barred = (grip) => new Set(grip.map((n) => n.slice(2))).size < grip.length
const within = (a, b) => a.length && a.every((n) => b.includes(n))
let bad = 0
for (const spec of models)
  for (const { name, cues } of shard(clips(spec)).filter((c) =>
    c.name.includes(process.env.ONLY ?? ''),
  )) {
    const sample = phrase(spec, cues)
    const end = Math.max(...cues.map((c) => c.at))
    const at = (t) => {
      const { o, rows } = sample(t)
      const { wrist, elbow, fingers } = perform(o, rows, 'fret').fret.report
      return {
        t,
        grip: grip(o),
        sliding: Object.keys(o.slides ?? {}).length > 0,
        // Still on its way, or bending a string, which takes the hand along.
        moving:
          !!o.transition ||
          rows.some((r) => r.finger && Math.abs(r.offset ?? 0) > 0.5),
        down: rows
          .filter((r) => r.contact === 'pressed' && names.includes(r.finger))
          .map((r) => [names.indexOf(r.finger), r.string, r.fret].join(':')),
        thumb: fingers.thumb[3],
        wrist,
        elbow,
        along: (fingers.index[0][2] + fingers.pinky[0][2]) / 2,
      }
    }
    const moments = []
    for (let t = 0; t < end; t += 20) moments.push(at(t))
    const worst = {
      lift: [],
      thumb: [],
      wrist: [],
      barre: [],
      held: [],
      stretched: [],
      arrives: [],
      camera: [],
      middle: [],
    }
    const sees = handPath(cues, end, spec.scale)
    moments.forEach((a, i) => {
      const last = moments[i - 1]
      if (
        !a.down.length ||
        a.moving ||
        !last ||
        (last.down.join() === a.down.join() && !last.moving)
      )
        return
      let k = i
      while (
        moments[k + 1]?.down.join() === a.down.join() &&
        !moments[k + 1].moving
      )
        k++
      const span = moments.slice(i, Math.min(k, i + 25) + 1)
      const way = Math.abs(a.along - moments[Math.max(0, i - 20)].along)
      const what = `${a.grip}, ${way.toFixed(0)} mm on`
      if (way > 25 && k > i + 6)
        worst.arrives.push({
          t: a.t,
          mm: Math.max(
            ...span.flatMap((m) => [
              far(a.wrist, m.wrist),
              far(a.elbow, m.elbow),
            ]),
          ),
          what,
        })
      // The picture leaves with the hand, a quarter of a second before the next notes.
      const rest = moments.slice(i + 2, k - 13)
      const seen = rest.map((m) => sees(m.t))
      if (rest.length > 1)
        worst.camera.push({
          t: a.t,
          mm: Math.max(...seen) - Math.min(...seen),
          what,
        })
      if (rest.length > 1)
        worst.middle.push({
          t: a.t,
          mm: Math.max(...rest.map((m) => Math.abs(m.along - sees(m.t)))),
          what,
        })
    })
    // The grips in turn, each seen as its notes sound.
    const grips = []
    for (const t of [...new Set(cues.map((c) => c.at))].sort((a, b) => a - b)) {
      if (t >= end) continue
      const now = at(t)
      if (!grips.length || grips.at(-1).grip.join() !== now.grip.join())
        grips.push(now)
    }
    grips.slice(1).forEach((b, i) => {
      const a = grips[i]
      if (
        a.sliding ||
        b.sliding ||
        !(within(a.grip, b.grip) || within(b.grip, a.grip))
      )
        return
      worst.lift.push({
        t: b.t,
        mm: Math.max(far(a.wrist, b.wrist), far(a.thumb, b.thumb)),
        what: `${a.grip} → ${b.grip} wrist ${far(a.wrist, b.wrist).toFixed(1)} thumb ${far(a.thumb, b.thumb).toFixed(1)}`,
      })
    })
    moments.slice(0, -20).forEach((a, i) => {
      const b = moments[i + 20]
      const span = moments.slice(i, i + 21)
      const kept = a.down.filter((n) => span.every((m) => m.down.includes(n)))
      if (
        new Set(kept.map((n) => n[0])).size > 1 &&
        !span.some((m) => m.sliding)
      ) {
        const wrist = Math.max(...span.map((m) => far(a.wrist, m.wrist)))
        const thumb = Math.max(...span.map((m) => far(a.thumb, m.thumb)))
        const what = `${a.grip} → ${b.grip} wrist ${wrist.toFixed(1)} thumb ${thumb.toFixed(1)}`
        if (span.some((m) => stretched(spec, m.down))) {
          const { wrist: w, thumb: h } = limits.stretched
          worst.stretched.push({
            t: a.t,
            mm: Math.max(wrist - w, thumb - h),
            what,
          })
        } else worst.held.push({ t: a.t, mm: Math.max(wrist, thumb), what })
      }
      const z = span.map((m) => m.along)
      if (Math.max(...z) - Math.min(...z) > 6) return
      // The hand is there shortly before its notes sound.
      const lying = moments.slice(i, i + 26).map((m) => barred(m.grip))
      const turns = lying.includes(true) && lying.includes(false)
      for (const part of ['thumb', 'wrist']) {
        const mm = far(a[part], b[part])
        const what = `${a.grip} → ${b.grip}`
        if (turns)
          worst.barre.push({
            t: a.t,
            mm: mm - limits.barre[part],
            what: `${what} ${part} ${mm.toFixed(1)}`,
          })
        else worst[part].push({ t: a.t, mm, what })
      }
    })
    const lines = []
    for (const [kind, list] of Object.entries(worst)) {
      const top = []
      for (const m of list.sort((a, b) => b.mm - a.mm))
        if (top.length < 4 && top.every((p) => Math.abs(p.t - m.t) > 600))
          top.push(m)
      const over = list.filter(
        (m) => m.mm > (typeof limits[kind] === 'object' ? 0 : limits[kind]),
      )
      if (over.length) bad++
      const mid = list[list.length >> 1]?.mm ?? 0
      if (over.length || process.env.SHOW)
        lines.push(
          `  ${kind} ×${over.length} of ${list.length}, median ${mid.toFixed(1)}: ` +
            top
              .map((m) => `@${m.t} ${m.mm.toFixed(1)} (${m.what})`)
              .join(' | '),
        )
    }
    console.log(spec.id, name, lines.length ? '\n' + lines.join('\n') : 'quiet')
  }
assert.equal(bad, 0, bad + ' restless pieces')
