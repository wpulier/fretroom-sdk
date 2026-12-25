// A finger that keeps its string keeps it down. While a note is held or slides from one
// fret to another, the same finger never lifts off and lands again, whatever the next
// grip is. A slide that ends where the next grip presses is no change of grip.
// MODEL as elsewhere, ONLY=text picks pieces by name, SHOW=1 prints every one.
import assert from 'node:assert/strict'
import { phrase, models } from './hand-fixture.mjs'
import { clips } from './playing-clips.mjs'
import { studies } from '../examples/performance-lab/takes.js'

const step = 8
const names = ['thumb', 'index', 'middle', 'ring', 'pinky']
// Slides of every finger on every string, up and down, slow and quick, that end where
// the next grip begins: alone, with another finger beside it, and with a chord coming.
function* slides(spec) {
  const top = spec.id === 'electric' ? 19 : 14
  const ways = [
    [2, 420, 0],
    [4, 260, 60],
    [7, 380, 150],
    [-2, 200, 0],
    [-5, 320, 90],
  ]
  for (const [w, [far, time, rest]] of ways.entries())
    for (const s of [1, 2, 3, 4, 5, 6]) {
      const finger = 1 + ((s + w) % 4)
      const from =
        far > 0
          ? 3 + ((s * 5 + w) % (top - 3 - far))
          : 8 + ((s * 3 + w) % (top - 8))
      const beside = s > 1 && (s + w) % 3 === 0 && finger > 1 ? s - 1 : 0
      const grip = (fret) => ({
        frets: [6, 5, 4, 3, 2, 1].map((n) =>
          n === s ? fret : n === beside ? fret - 1 : null,
        ),
        fingers: { [s]: finger, ...(beside ? { [beside]: finger - 1 } : {}) },
      })
      const go = {
        [s]: from + far,
        ...(beside ? { [beside]: from + far - 1 } : {}),
      }
      const stay = { [s]: from, ...(beside ? { [beside]: from - 1 } : {}) }
      const pluck = [
        {
          type: 'pluck',
          string: s,
          player: 'pick',
          direction: 'down',
          velocity: 0.8,
        },
      ]
      const arrives = 500 + time
      yield {
        name: `slide ${finger} on ${s}, ${from} to ${from + far} in ${time} ms${beside ? ', two strings' : ''}`,
        cues: [
          { at: 0, set: { ...grip(from), slides: {} }, actions: pluck },
          { at: 500, set: { slides: stay } },
          { at: arrives, set: { slides: go }, ease: 'smooth' },
          {
            at: arrives + rest + 1,
            set: { ...grip(from + far), slides: {} },
            actions: pluck,
          },
          {
            at: arrives + rest + 700,
            set: { ...grip(from), slides: {} },
            actions: pluck,
          },
          { at: arrives + rest + 1300 },
        ],
      }
    }
}
let bad = 0
for (const spec of models) {
  const pieces = [
    ...clips(spec).filter((c) => c.name.startsWith('song ')),
    ...Object.entries(studies).map(([id, { cues }]) => ({
      name: 'study ' + id,
      cues,
    })),
    ...slides(spec),
  ].filter((c) => c.name.includes(process.env.ONLY ?? ''))
  for (const { name, cues } of pieces) {
    if (!cues?.length) continue
    const sample = phrase(spec, cues)
    const end = Math.max(...cues.map((c) => c.at))
    const held = {}
    const lifts = []
    for (let t = 0; t < end; t += step) {
      const { o, rows } = sample(t)
      for (const s of [1, 2, 3, 4, 5, 6]) {
        const m = o.motions?.find((m) => m.s === s)
        const row = rows.find((r) => r.string === s)
        const finger = o.fingers?.[s]
        const was = held[s]
        const goes = m && finger && m.fret > (o.capo ?? 0)
        if (
          !goes ||
          !was ||
          was.finger !== finger ||
          Math.abs(m.fret - was.fret) > 0.6
        ) {
          held[s] = goes ? { finger, fret: m.fret, down: false } : undefined
          if (!goes) continue
        }
        const now = held[s]
        now.fret = m.fret
        // Late in a change the row is already that of the grip to come.
        const same =
          row.finger === names[finger] && Math.abs(row.fret - m.fret) < 0.6
        const presses = same && row.contact === 'pressed'
        if (presses && now.off)
          lifts.push({ s, fret: m.fret, finger, from: now.off, to: t })
        if (presses) [now.down, now.off] = [true, undefined]
        else if (now.down) now.off ??= t
      }
    }
    if (lifts.length) bad++
    if (lifts.length || process.env.SHOW)
      console.log(spec.id, name, lifts.length ? '' : 'stays down')
    for (const { s, fret, finger, from, to } of lifts.slice(0, 4))
      console.log(
        `  finger ${finger} on string ${s} is off from ${from} to ${to}, back on fret ${fret.toFixed(1)}`,
      )
  }
}
assert.equal(bad, 0, bad + ' pieces lift a finger off a note it keeps')
console.log('PASS kept notes')
