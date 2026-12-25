// Small habits that tell a playing hand from a moved model. MODEL and SHARD=n/m as
// elsewhere, ONLY=text picks songs by name, SHOW=1 prints the figures of every song.
//  - The fingers of a new chord land one after another. The last is there on the beat.
//  - A held chord is never quite still, and never restless.
//  - Once it is down the fingers that wait let go of the effort, each in its own time.
//  - Every second or two one of them, or the thumb, finds itself a new place.
//  - Fingers that wait side by side do it differently, not like the teeth of a rake.
//  - A finger with nothing to play points down at the strings, inside the board. It is
//    never straight, and the index does not stay up on its own.
//  - In a stretch the fingers between the two that press take their share of it.
//  - A ring or little finger that bends a string has the free fingers behind it on the
//    same string.
//  - While nothing is fretted the fingers hang at different heights and go on moving, and
//    a hand with far to go sets off in good time.
//  - A move to the next chord takes its time. The hand is on its way while the last notes
//    still ring, and comes to rest after the new ones are down.
//  - The fingers that wait trail behind the hand in a shift, also after a slide.
//  - Nothing in the hand starts or ends at once, whatever moment a change or a helping
//    finger begins or lets go.
import assert from 'node:assert/strict'
import { phrase, models, shard } from './hand-fixture.mjs'
import { songs } from '../examples/songs/songs.js'
const { perform } = await import('../src/hands.ts')

const limits = {
  // Between the first and the last finger of a chord whose fingers go different ways,
  // in ms. The middle one of all the changes in a song, and the least of them.
  landing: 10,
  together: 8,
  // Fingertip and palm in a chord that has been down for more than 300 ms, in mm a
  // second. Tracked against the neck in a film from a fixed camera, in four held grips,
  // the middle speed of a wrist is 1.5 to 2.4 and hardly ever under 0.5, that of a tip
  // that waits 1.3 to 7.5, and a tip that presses stays within 0.5 mm.
  still: 1.3,
  idle: 2,
  restless: 3,
  // It sets off for the next chord this long before the fingers do, in ms.
  leaves: 360,
  // Nor may everything in a held hand that does not press be slower than this for a
  // quarter of a second. In the film a wrist hardly ever is.
  frozen: 0.5,
  // How far the tip of a finger that waits strays within a second and a half, in mm, seen
  // square to the board. The middle one of a song. Followed through a minute of film from
  // a fixed camera, the liveliest tenth of a held hand strays 2.2 to 3.3 mm, and the
  // middle of it 0.5 to 1.2.
  strays: 1.9,
  // In a gap of more than a second with nothing fretted: how far every tip goes within a
  // second, and from the lowest tip to the highest.
  hangs: 1,
  heights: 5,
  // Before a gap of more than 600 ms ends with a shift of more than 25 mm the hand is
  // half way there this long before the next note, in ms.
  early: 320,
  // How far a finger that waits has gone half a second after the others are down, in
  // mm, and the least time between the first and the last of them, in ms.
  relaxes: 1.5,
  apart: 40,
  // A new place is this far from the old one, in mm, and is found within 350 ms. So
  // often a second, over all the chords held for more than a second.
  moves: 1.8,
  settles: 0.3,
  // Two that wait side by side are alike while neither of their last two bones turns away
  // from the other's by this much, in degrees, and their tips are this near in height, in
  // mm. So much of the time, at most.
  turned: 12,
  higher: 3,
  alike: 0.2,
  // The last bone of a waiting finger, in degrees below the board's plane, and its tip
  // beyond the treble edge in mm. It may lie level, and half a fingertip may stand out
  // beside the first string.
  up: -5,
  // Its middle joint, in degrees. A hand at rest bends it by 45 and more. The index comes
  // down as the others do, its bone this far over the strings at most, in mm.
  straight: 30,
  index: 10,
  outside: 6,
  // Between two pressing fingers that are this far apart in degrees, the widest gap from
  // one finger to the next is at most so many times an even share.
  wide: 25,
  shares: 1.45,
  // The middle eight tenths of a move of 8 to 20 mm, in ms, where the chord before it was
  // held for half a second and more. The mean of a song. Followed through ten
  // minutes of film from a fixed camera, half of the moves of 4 to 10 mm take 171 to 392
  // ms, and of those of 10 to 20 mm 275 to 513. This hand is still quicker than that. The
  // limit only keeps it from going back to where it was, at 97 to 103.
  takes: 110,
  // From the pad of a helping finger to the string, in mm.
  helps: 3,
  // How far a fingertip goes in an instant, in mm.
  breaks: 0.3,
}
const names = ['index', 'middle', 'ring', 'pinky']
const far = (p, q) => Math.hypot(...p.map((x, i) => x - q[i]))
const angle = (a, b, c, d) => {
  const [p, q] = [b.map((v, i) => v - a[i]), d.map((v, i) => v - c[i])]
  const dot =
    p.reduce((sum, v, i) => sum + v * q[i], 0) /
    Math.hypot(...p) /
    Math.hypot(...q)
  return (Math.acos(Math.min(1, dot)) * 180) / Math.PI
}
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
let bad = 0
for (const spec of models)
  for (const { id, cues } of shard(songs).filter((s) =>
    s.id.includes(process.env.ONLY ?? ''),
  )) {
    const sample = phrase(spec, cues)
    const end = Math.max(...cues.map((c) => c.at))
    const at = (t) => {
      const { o, rows } = sample(t)
      const { fingers, wrist } = perform(o, rows, 'fret').fret.report
      const down = Object.fromEntries(
        rows
          .filter((r) => r.contact === 'pressed' && names.includes(r.finger))
          .map((r) => [r.finger, r]),
      )
      return { t, o, rows, fingers, wrist, down }
    }
    const faults = {
      landing: [],
      still: [],
      idle: [],
      restless: [],
      up: [],
      outside: [],
      helps: [],
      breaks: [],
      frozen: [],
      relaxes: [],
      settles: [],
      alike: [],
      straight: [],
      index: [],
      shares: [],
      strays: [],
      hangs: [],
      early: [],
      takes: [],
    }
    // When each finger of a chord comes to rest.
    const spreads = []
    for (const beat of [...new Set(cues.map((c) => c.at))].sort(
      (a, b) => a - b,
    )) {
      if (beat < 400 || beat + 30 >= end) continue
      const [a, b] = [at(beat - 330), at(beat + 30)]
      const moved = names.filter((n) => {
        const [p, q] = [a, b].map((m) =>
          m.rows
            .filter((r) => r.contact === 'pressed' && r.finger === n)
            .map((r) => r.string + ':' + r.fret),
        )
        // A barre that gives up a string stays where it is.
        return q.length && !q.some((r) => p.includes(r))
      })
      if (moved.length < 2) continue
      // A shape that moves as it is comes down as one, and so does a long shift.
      const way = moved.map((n) =>
        b.fingers[n][3].map((x, i) => x - a.fingers[n][3][i]),
      )
      if (
        way.every((w) => far(w, way[0]) < 12) ||
        way.some((w) => Math.hypot(...w) > 60)
      )
        continue
      const track = []
      for (let t = beat - 330; t <= beat + 40; t += 5) track.push(at(t).fingers)
      const landed = moved.map((n) => {
        const home = track.at(-1)[n][3]
        return track.findLastIndex((f) => far(f[n][3], home) > 2.5) * 5
      })
      spreads.push(Math.max(...landed) - Math.min(...landed))
      if (spreads.at(-1) < limits.together)
        faults.landing.push({
          t: beat,
          value: limits.together - spreads.at(-1),
          what: moved.join(' ') + ' at once',
        })
    }
    if (spreads.length && middle(spreads) < limits.landing)
      faults.landing.push({
        t: 0,
        value: limits.landing - middle(spreads),
        what: `${middle(spreads)} ms in ${spreads.length} changes`,
      })
    const speeds = [],
      waits = [],
      pairs = []
    const free = {}
    let before
    let since = 0
    for (let t = 0; t < end; t += 60) {
      const now = at(t)
      const grip = Object.values(now.down)
        .map((r) =>
          [r.string, r.fret, r.finger, (r.offset ?? 0).toFixed(1)].join(':'),
        )
        .join()
      // The arm sets off a moment before the fingers leave the strings.
      const soon = sample(Math.min(t + 60, end)).o.transition
      const moving =
        now.o.transition ||
        soon ||
        now.o.legato?.length ||
        !grip ||
        grip !== before?.grip
      since = moving ? 0 : since + 60
      if (since > 300) {
        const mm = (n, i) =>
          (1000 / 60) * far(now.fingers[n][i], before.fingers[n][i])
        const knuckle = mm('middle', 0)
        speeds.push((1000 / 60) * far(now.wrist, before.wrist))
        for (const n of names) if (free[n] > 4) waits.push(mm(n, 3))
        for (const [i, n] of names.slice(0, 3).entries()) {
          const [a, b] = [n, names[i + 1]].map((m) => now.fingers[m])
          if (free[n] < 5 || free[names[i + 1]] < 5 || a[0][2] > 330) continue
          const turn = Math.max(
            ...[1, 2].map((k) => angle(a[k], a[k + 1], b[k], b[k + 1])),
          )
          pairs.push(
            turn < limits.turned && Math.abs(a[3][1] - b[3][1]) < limits.higher,
          )
        }
        const [first, last] = [now.fingers.index[0], now.fingers.pinky[0]]
        const side = names.map(
          (n) => 90 - angle(...now.fingers[n].slice(0, 2), first, last),
        )
        const press = names.flatMap((n, i) => (now.down[n] ? [i] : []))
        for (const [k, to] of press.entries()) {
          const from = press[k - 1]
          const all = side[to] - side[from]
          if (!(to - from > 1 && all > limits.wide) || first[2] > 330) continue
          const gaps = side
            .slice(from + 1, to + 1)
            .map((a, i) => a - side[from + i])
          const widest = (Math.max(...gaps) * (to - from)) / all
          if (widest > limits.shares)
            faults.shares.push({
              t,
              value: widest,
              what: `${gaps.map(Math.round).join(' ')}, ${names[from]} to ${names[to]}`,
            })
        }
        const goes = [1, 2, 3, 4, 5, 6].some(
          (k) =>
            sample(Math.min(t + (k * limits.leaves) / 6, end)).o.transition,
        )
        // One that lies over several strings does not press with its tip.
        const tips = names.filter(
          (n) =>
            now.rows.filter((r) => r.finger === n && r.contact === 'pressed')
              .length === 1,
        )
        const fast = Math.max(goes ? 0 : knuckle, ...tips.map((n) => mm(n, 3)))
        if (fast > limits.restless)
          faults.restless.push({
            t,
            value: fast,
            what: `${fast === knuckle ? 'the knuckles' : 'a fingertip'} on ${grip}`,
          })
      }
      for (const n of names) {
        const busy =
          now.rows.some((r) => r.finger === n) ||
          now.o.legato?.length ||
          now.o.transition
        free[n] = busy || !grip ? 0 : (free[n] ?? 0) + 1
        if (free[n] < 4 || now.fingers.index[0][2] > 330) continue
        const [, , joint, tip] = now.fingers[n]
        const down =
          (Math.asin((joint[1] - tip[1]) / far(joint, tip)) * 180) / Math.PI
        const [nut, body] = spec.width
        const edge = nut / 2 + ((body - nut) / 2) * (tip[2] / spec.scale)
        const what = `${n}, holding ${Object.keys(now.down).join(' ')}`
        const [root, knee] = now.fingers[n]
        const bent = angle(root, knee, knee, joint)
        if (bent < limits.straight)
          faults.straight.push({ t, value: limits.straight - bent, what })
        if (n === 'index' && tip[1] - 6 > limits.index)
          faults.index.push({ t, value: tip[1] - 6, what })
        if (down < limits.up) faults.up.push({ t, value: -down, what })
        if (tip[0] - edge > limits.outside)
          faults.outside.push({ t, value: tip[0] - edge, what })
      }
      for (const lead of ['ring', 'pinky']) {
        const row = now.down[lead]
        // Vibrato stays under 7 mm, and one finger can do that.
        if (!row?.offset || Math.abs(row.offset) < 7 || now.o.transition)
          continue
        if (now.o.rig?.brace === false) continue
        for (const [j, n] of names.slice(0, names.indexOf(lead)).entries()) {
          const fret = row.fret - (names.indexOf(lead) - j)
          if (now.down[n] || fret <= (now.o.capo ?? 0)) continue
          // It pushes with its pad, which lies under the outer half of the last bone.
          const [, , joint, tip] = now.fingers[n]
          const pad = [0.5, 0.75, 1].map((k) =>
            tip.map((v, i) => joint[i] + k * (v - joint[i])),
          )
          const gap = Math.min(
            ...pad.flatMap(([x, , z]) =>
              row.points.map((p) => Math.hypot(p[0] - x, p[2] - z)),
            ),
          )
          // The bone ends some 6 mm above the string it presses.
          const off = Math.max(gap - 3, tip[1] - 9)
          if (off > limits.helps)
            faults.helps.push({
              t,
              value: off,
              what: `${n} behind the ${lead}`,
            })
        }
      }
      before = { ...now, grip }
    }
    if (speeds.length && middle(speeds) < limits.still)
      faults.still.push({
        t: 0,
        value: limits.still - middle(speeds),
        what: `${middle(speeds).toFixed(4)} mm a second`,
      })
    if (waits.length && middle(waits) < limits.idle)
      faults.idle.push({
        t: 0,
        value: limits.idle - middle(waits),
        what: `${middle(waits).toFixed(4)} mm a second`,
      })
    const alike = pairs.filter(Boolean).length / pairs.length
    if (alike > limits.alike)
      faults.alike.push({
        t: 0,
        value: alike,
        what: `of ${pairs.length} pairs`,
      })
    // The hand by itself, in holds and while nothing is fretted.
    const quiet = []
    for (let t = 0; t < end; t += 40) {
      const now = at(t)
      const grip = Object.values(now.down)
        .map((r) => [r.string, r.fret, r.finger].join(':'))
        .join()
      const moving =
        grip && (now.o.transition || Object.keys(now.o.slides ?? {}).length > 0)
      const last = quiet.at(-1)
      if (last?.grip === grip && !moving) last.list.push(now)
      else quiet.push({ grip: moving ? undefined : grip, list: [now] })
    }
    const strays = []
    for (const [k, { grip, list }] of quiet.entries()) {
      const next = quiet.slice(k + 1).find((q) => q.grip)?.list[0]
      const flat = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2])
      const knuckles = (m) =>
        names.reduce((sum, n) => sum + m.fingers[n][0][2] / 4, 0)
      for (let i = 0; grip && i + 37 < list.length; i += 19)
        for (const n of names) {
          const tips = list.slice(i, i + 38).map((m) => m.fingers[n][3])
          if (!list[i].down[n])
            strays.push(Math.max(...tips.map((p) => flat(p, tips[0]))))
        }
      if (grip !== '' || !next) continue
      const long = next.t - list[0].t
      const way = Math.abs(knuckles(next) - knuckles(list[0]))
      const half = quiet
        .slice(k)
        .flatMap((q) => q.list)
        .find((m) => Math.abs(knuckles(m) - knuckles(list[0])) >= way / 2)
      if (
        long > 600 &&
        way > 25 &&
        list.length > 15 &&
        next.t - half.t < limits.early
      )
        faults.early.push({
          t: list[0].t,
          value: limits.early - next.t + half.t,
          what: `${next.t - half.t} ms before, ${way.toFixed(0)} mm`,
        })
      // It has let go by then, and does not gather itself yet.
      for (let i = 15; i + 35 < list.length; i += 5) {
        const still = list.slice(i, i + 26)
        const ways = names.map((n) =>
          Math.max(
            ...still.map((m) => far(m.fingers[n][3], still[0].fingers[n][3])),
          ),
        )
        const least = Math.min(...ways)
        if (least < limits.hangs)
          faults.hangs.push({
            t: still[0].t,
            value: limits.hangs - least,
            what: ways.map((w) => w.toFixed(1)).join(' ') + ' mm in a second',
          })
      }
      if (list.length < 49) continue
      const high = names.map((n) => list[26].fingers[n][3][1])
      const spread = Math.max(...high) - Math.min(...high)
      if (spread < limits.heights)
        faults.hangs.push({
          t: list[0].t,
          value: limits.heights - spread,
          what: 'at heights ' + high.map(Math.round).join(' '),
        })
    }
    // A few say nothing.
    if (strays.length > 5 && middle(strays) < limits.strays)
      faults.strays.push({
        t: 0,
        value: limits.strays - middle(strays),
        what: `${middle(strays).toFixed(2)} mm in ${strays.length} waits`,
      })
    // Every grip from the moment it is down until the hand sets off again.
    const holds = []
    for (let t = 0, hold; t < end; t += 40) {
      const now = at(t)
      const grip = Object.values(now.down)
        .map((r) => [r.string, r.fret, r.finger].join(':'))
        .join()
      const goes =
        !grip ||
        now.o.transition ||
        now.o.legato?.length ||
        Object.keys(now.o.slides ?? {}).length
      if (goes || grip !== hold?.grip)
        hold = goes ? undefined : { grip, list: [] }
      if (hold && !hold.list.length) holds.push(hold)
      hold?.list.push(now)
    }
    // From one grip to the next.
    const times = []
    for (const [i, { list }] of holds.entries()) {
      const next = holds[i + 1]?.list
      if (!next || list.length < 13 || next.length < 8) continue
      const [a, b] = [list.at(-1).t, next[0].t]
      if (b - a > 450) continue
      const mean = (m, k) =>
        names.reduce((sum, n) => sum + m.fingers[n][0][k] / 4, 0)
      const track = []
      for (let t = a - 400; t <= b + 280; t += 10) track.push(at(t))
      const place = track.map((m) => [mean(m, 0), mean(m, 2)])
      const way = far(place[0], place.at(-1))
      if (way > 8 && way < 20) {
        const steps = place.map((v, k) => (k ? far(v, place[k - 1]) : 0))
        const all = steps.reduce((x, y) => x + y)
        let sum = 0
        const gone = steps.map((v) => (sum += v) / all)
        times.push(
          10 *
            (gone.findIndex((v) => v > 0.9) - gone.findIndex((v) => v > 0.1)),
        )
      }
    }
    const usual = times.reduce((a, b) => a + b, 0) / times.length
    if (times.length > 2 && usual < limits.takes)
      faults.takes.push({
        t: 0,
        value: limits.takes - usual,
        what: `${usual.toFixed(0)} ms in ${times.length} moves`,
      })
    const eased = [],
      gaps = []
    let long = 0,
      found = 0
    for (const { grip, list } of holds) {
      const waiting = names.filter(
        (n) => !list[0].down[n] && list[0].fingers[n][0][2] < 330,
      )
      const parts = ['thumb', ...waiting].map((n) =>
        list.map((f) => f.fingers[n][3]),
      )
      const all = [...parts, list.map((f) => f.wrist)]
      for (let k = 6, quiet = 0; k < list.length; k++) {
        const speed = Math.max(...all.map((p) => far(p[k], p[k - 6]) / 0.24))
        quiet = speed < limits.frozen ? quiet + 1 : 0
        if (quiet === 1)
          faults.frozen.push({
            t: list[k - 6].t,
            value: limits.frozen - speed,
            what: grip,
          })
      }
      if (list.length > 13 && waiting.length) {
        const ways = parts
          .slice(1)
          .map((p) => p.slice(0, 14).map((q) => far(q, p[0])))
        eased.push(...ways.map((w) => w[13]))
        // When it has gone half of its way.
        const half = ways.map((w) => 40 * w.findIndex((d) => d > w[13] / 2))
        if (half.length > 1) gaps.push(Math.max(...half) - Math.min(...half))
      }
      // Those of the first half second are its relaxing.
      if (list.length > 25) {
        long += (list.length - 15) * 0.04
        for (const p of parts)
          for (let k = 24; k < list.length; k++)
            if (far(p[k], p[k - 9]) > limits.moves)
              [found, k] = [found + 1, k + 9]
      }
    }
    if (eased.length && middle(eased) < limits.relaxes)
      faults.relaxes.push({
        t: 0,
        value: limits.relaxes - middle(eased),
        what: `${middle(eased).toFixed(2)} mm in ${eased.length} waits`,
      })
    if (gaps.length && middle(gaps) < limits.apart)
      faults.relaxes.push({
        t: 0,
        value: limits.apart - middle(gaps),
        what: `${middle(gaps)} ms from first to last`,
      })
    if (long > 5 && found / long < limits.settles)
      faults.settles.push({
        t: 0,
        value: limits.settles - found / long,
        what: `${found} in ${long.toFixed(0)} s`,
      })
    // Just before and just after the score adds or drops something.
    const parts = ({ o }) =>
      JSON.stringify([
        !!o.transition,
        o.fingers,
        o.legato?.map((l) => [l.string, l.finger]),
      ])
    for (let t = 4, old = parts(sample(0)); t < end; t += 4) {
      if (parts(sample(t)) === old) continue
      let [a, b] = [t - 4, t]
      for (let k = 0; k < 10; k++) {
        const half = (a + b) / 2
        if (parts(sample(half)) === old) a = half
        else b = half
      }
      old = parts(sample(t))
      const [p, q] = [at(a).fingers, at(b).fingers]
      for (const n of ['thumb', ...names]) {
        const value = far(p[n][3], q[n][3])
        if (value > limits.breaks)
          faults.breaks.push({ t: Math.round(b), value, what: n })
      }
    }
    const lines = []
    for (const [kind, list] of Object.entries(faults)) {
      if (!list.length) continue
      bad++
      list.sort((a, b) => b.value - a.value)
      lines.push(
        `  ${kind} ×${list.length}: ` +
          list
            .slice(0, 3)
            .map((m) => `@${m.t} ${m.value.toFixed(1)} (${m.what})`)
            .join(' | '),
      )
    }
    if (process.env.SHOW)
      lines.push(
        `  takes ${times.join(' ') || '-'} ms\n  landing ${spreads.join(' ') || '-'} ms | palm ${speeds.length ? middle(speeds).toFixed(2) : '-'}, waiting tips ${waits.length ? middle(waits).toFixed(2) : '-'} mm a second | relax ${eased.length ? middle(eased).toFixed(1) : '-'} mm, ${gaps.length ? middle(gaps) : '-'} ms apart | strays ${strays.length ? middle(strays).toFixed(1) : '-'} mm | ${found} moves in ${long.toFixed(0)} s`,
      )
    console.log(spec.id, id, lines.length ? '\n' + lines.join('\n') : 'alive')
  }
// The fingers that wait trail behind the hand, whichever way it goes, also when a slide has
// taken it to another place than the grip it started from.
for (const spec of models) {
  const grip = (f) => ({
    frets: [null, f, f + 2, f + 2, null, null],
    fingers: { 5: 1, 4: 3, 3: 4 },
    slides: {},
  })
  const waits = (fret) =>
    phrase(spec, [
      { at: 0, set: grip(3) },
      { at: 400, set: { slides: { 5: 3, 4: 5, 3: 5 } } },
      { at: 800, set: { slides: { 5: 8, 4: 10, 3: 10 } }, ease: 'smooth' },
      { at: 1500, set: grip(fret) },
      { at: 2600 },
    ])
  const [down, up] = [5, 11].map(waits)
  // How far the free fingers lean along the neck, in the grip that counts most.
  const lean = (sample, t) => {
    const { sways } = sample(t).o.palm.reduce((a, b) =>
      b.weight > a.weight ? b : a,
    )
    return (sways[1] + sways[3] + sways[5] + sways[7]) / 4
  }
  let apart = 0
  for (let t = 1300; t <= 1600; t += 10)
    apart = Math.min(apart, lean(down, t) - lean(up, t))
  assert.ok(apart < -2, `${spec.id} waiting fingers lead after a slide`)
}
assert.equal(bad, 0, bad + ' habits missing')
