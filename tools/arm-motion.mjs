// The arm behind the fretting hand works as a player's does. In film of five players, seen
// from the front, the elbow went 0.63 to 1.12 times as far as the wrist from grip to grip. It
// was half way 27 ms before the wrist to 29 after it, and took 0.6 to 2 times as long. In 6
// of 222 moves of 25 mm or more it went against the wrist, one player in 6 % of theirs. In
// 3.11.0 it went half as far, in step with the wrist, and each change of grip threw it at two
// g from a standstill. While a grip is held a real elbow is never still: in a second in which
// the wrist went 7 mm it wandered 11 to 16, body and all. It also stays clear of the guitar,
// and in reach of its own joints.
// MODEL and SHARD=n/m as elsewhere. SHOW=1 prints every piece.
import assert from 'node:assert/strict'
import { phrase, models, shard } from './hand-fixture.mjs'
import { clips } from './playing-clips.mjs'
const { perform } = await import('../src/hands/perform.ts')
const { outside } = await import('../src/hands/fretting-hand.ts')
const { wristUse } = await import('../src/hands/joints.ts')
const step = 1000 / 60
const span = Math.round(450 / step)
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1]
// Across the strings and along them, as a camera in front of the player sees it.
const front = ([x, , z]) => [x, z]
const less = (a, b) => a.map((v, i) => v - b[i])
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0)
const apart = (a, b) => Math.hypot(...less(a, b))
// When a part has made this share of its way.
function passes(path, share) {
  const way = less(path.at(-1), path[0])
  const at = (p) => dot(less(p, path[0]), way) / dot(way, way)
  const i = path.findIndex((p) => at(p) >= share)
  if (i < 1) return -span * step
  const [from, to] = [at(path[i - 1]), at(path[i])]
  return (i - 1 + (share - from) / (to - from) - span) * step
}
// Places along the forearm in millimetres from the wrist, and its half width.
const along = [
  [6, 27],
  [35, 30],
  [75, 33],
  [120, 37],
  [170, 40],
  [215, 43],
]
// How bent the wrist is, how far the forearm is turned, and how near it is to the guitar.
function limits(o, { fret }, clear) {
  const { shoulder, elbow, wrist } = fret.report,
    e = fret.bones[0].elements
  const [x, y, z] = [0, 4, 8].map((i) => [e[i], e[i + 1], e[i + 2]])
  const long = apart(elbow, wrist)
  const way = less(elbow, wrist).map((v) => v / long)
  const up = less(shoulder, elbow)
  const lies = dot(up, way)
  const upper = up.map((v, i) => v - lies * way[i])
  return {
    bend: wristUse(dot(way, x), dot(way, y), dot(way, z)),
    turn: Math.atan2(-dot(z, upper), -dot(y, upper)),
    room: Math.min(
      ...along.map(
        ([t, wide]) => clear(...wrist.map((v, i) => v + t * way[i])) - wide,
      ),
    ),
  }
}
const failed = []
for (const spec of models) {
  const must = (ok, words) => ok || failed.push(`${spec.id}: ${words}`)
  const moves = [],
    quiet = []
  let kick = [0, '']
  for (const { name, cues, loop } of shard(clips(spec))) {
    const at = phrase(spec, cues)
    const worst = { bend: 0, turn: 0, room: 99 }
    // Every piece keeps to the limits. How the arm moves shows in the songs and chords.
    const moving = /^song|^practice chords/.test(name)
    const elbow = [],
      wrist = []
    for (let t = 0, i = 0; t < Math.min(loop, 16000); t += step, i++) {
      if (i % 4 && !(moving && t < 12000)) continue
      const { o, rows } = at(t)
      const { fret } = perform(o, rows, 'fret')
      if (moving && t < 12000) {
        elbow.push(fret.report.elbow)
        wrist.push(fret.report.wrist)
      }
      if (i % 4) continue
      const { bend, turn, room } = limits(o, { fret }, outside(o))
      worst.bend = Math.max(worst.bend, bend)
      worst.turn = Math.max(worst.turn, turn)
      worst.room = Math.min(worst.room, room)
    }
    must(
      worst.bend < 1,
      `${name}: the wrist bends ${worst.bend.toFixed(2)} of its range`,
    )
    must(
      worst.turn < 1.6,
      `${name}: the forearm turns ${worst.turn.toFixed(2)}`,
    )
    must(
      worst.room > 4,
      `${name}: the forearm is ${worst.room.toFixed(1)} mm from the guitar`,
    )
    if (!moving) continue
    // At the last attack the hand settles for the end, or to start over. Nothing jumps.
    const last = Math.max(
      ...cues.filter((c) => c.actions?.length).map((c) => c.at),
    )
    let before
    for (let t = last - 10; t <= last + 10; t++) {
      const { o, rows } = at(t)
      const { elbow, wrist } = perform(o, rows, 'fret').fret.report
      if (before) {
        const jump = apart(elbow, before.elbow) - apart(wrist, before.wrist)
        must(
          jump < 0.5,
          `${name}: the elbow jumps ${jump.toFixed(1)} mm at the end`,
        )
      }
      before = { elbow, wrist }
    }
    const speeds = (path) =>
      path.slice(1).map((p, i) => less(p, path[i]).map((v) => v / step))
    const [e, w] = [speeds(elbow), speeds(wrist)]
    // How much harder the elbow is thrown than its own hand, in m/s².
    for (let i = 1; i < e.length; i++) {
      const hard =
        ((apart(e[i], e[i - 1]) - apart(w[i], w[i - 1])) * 1000) / step
      if (hard > kick[0]) kick = [hard, `${name} at ${Math.round(i * step)}`]
    }
    const second = Math.round(1000 / step)
    for (let i = 0; i + second < wrist.length; i += second >> 1) {
      const [arm, hand] = [elbow, wrist].map((l) => {
        const part = l.slice(i, i + second).filter((_, k) => k % 6 === 0)
        return Math.max(...part.flatMap((a) => part.map((b) => apart(a, b))))
      })
      if (hand < 9) quiet.push(arm)
    }
    const seen = [elbow, wrist].map((l) => l.map(front))
    const fast = seen[1].map((p, i) => (i ? apart(p, seen[1][i - 1]) : 0))
    const here = []
    for (let i = span; i < wrist.length - span; i++) {
      if (fast[i] < Math.max(...fast.slice(i - 12, i + 13))) continue
      const [arm, hand] = seen.map((l) => l.slice(i - span, i + span + 1))
      const far = apart(hand[0], hand.at(-1))
      if (far < 15) continue
      const goes = apart(arm[0], arm.at(-1))
      const lasts = (path) => passes(path, 0.9) - passes(path, 0.1)
      here.push({
        at: `${name} at ${Math.round(i * step)}`,
        share: goes / far,
        // How much of it is the wrist's way. Below zero it goes against the wrist.
        ...(far > 25 && {
          along:
            dot(less(arm.at(-1), arm[0]), less(hand.at(-1), hand[0])) /
            far ** 2,
        }),
        ...(goes > 8 && {
          late: passes(arm, 0.5) - passes(hand, 0.5),
          lasts: lasts(arm) / lasts(hand),
        }),
      })
      i += 12
    }
    if (process.env.SHOW && here.length)
      console.log(
        name.padEnd(48),
        here.map((m) => m.share.toFixed(2)).join(' '),
      )
    moves.push(...here)
  }
  // For whoever puts the parts together again.
  if (process.env.MOVES)
    console.log('MOVES', JSON.stringify({ model: spec.id, moves, quiet, kick }))
  // The elbow rests when it lands. Pieces that soon change again hardly let it wander,
  // some only 4 mm, so this counts for all of them together. The same goes for the moves.
  if (quiet.length > 80) {
    const wanders = median(quiet)
    must(
      wanders > 5 && wanders < 16,
      `the elbow wanders ${wanders.toFixed(1)} mm in a second of a held grip`,
    )
  }
  must(
    kick[0] < 9.8,
    `the elbow is thrown at ${kick[0].toFixed(1)} m/s², ${kick[1]}`,
  )
  if (moves.length < 40) continue
  const timed = moves.filter((m) => m.lasts)
  const long = moves.filter((m) => m.along !== undefined)
  const against = long.filter((m) => m.along < -0.1).length / long.length
  const share = median(moves.map((m) => m.share)),
    late = median(timed.map((m) => m.late)),
    lasts = median(timed.map((m) => m.lasts))
  console.log(
    `${spec.id}: in ${moves.length} moves the elbow goes ${share.toFixed(2)} as far as the wrist, is half way ${late.toFixed(0)} ms after it and takes ${lasts.toFixed(2)} times as long. It goes against it in ${(100 * against).toFixed(0)} % of the longer moves, and is thrown at ${kick[0].toFixed(1)} m/s² at most`,
  )
  must(
    share > 0.63 && share < 1.12,
    `the elbow goes ${share.toFixed(2)} as far as the wrist`,
  )
  must(
    against < 0.05,
    `the elbow goes against the wrist in ${(100 * against).toFixed(0)} % of the longer moves`,
  )
  must(
    late > -40 && late < 30,
    `the elbow is half way ${late.toFixed(0)} ms after the wrist`,
  )
  must(
    lasts > 0.6 && lasts < 2.1,
    `the elbow takes ${lasts.toFixed(2)} times as long as the wrist`,
  )
}
assert.ok(!failed.length, '\n' + failed.join('\n'))
console.log('PASS the arm goes along with the hand')
