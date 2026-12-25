// In a scale one finger plays and the others stay over their frets. The palm hardly moves,
// and reaches a fret further with the fingers instead of going there itself. It does sink
// and rise a little, and those fingers with it.
// MODEL and SHARD=n/m as elsewhere, ONLY=text picks scales by name, SHOW=1 prints each one.
import assert from 'node:assert/strict'
import { phrase, models, shard } from './hand-fixture.mjs'
import { roots } from '../examples/performance-lab/scores.js'
import { line, scales } from '../examples/songs/practice.js'
import { songs } from '../examples/songs/songs.js'
const { planFingerings } = await import('../src/fingering.ts')
const { planPicking } = await import('../src/touch.ts')
const { perform } = await import('../src/hands.ts')

// In mm along the neck, from the middle of one note to the middle of the next. The usual
// change, and one in ten. Measured on a professional who played the major scales of A, C and
// G in eighth notes at 100 bpm: the highest of the three scales and a quarter more.
const limits = {
  // A finger that plays neither note, while the hand stays in position.
  idle: { usual: 5, tenth: 12 }, // 3.4 to 3.8, 8.8 to 9.2
  palm: { usual: 5, tenth: 13 }, // 2.9 to 3.7, 6.8 to 10.4
  // The same where the next note lies a fret further than its finger would fall.
  'idle, a fret on': { usual: 7, tenth: 23 }, // 5.0 to 5.5, 13.9 to 18.7
  'palm, a fret on': { usual: 5, tenth: 23 }, // 2.5 to 3.9, 13.5 to 18.6
}
// While any finger moves in the palm at more than 40 mm/s, how often all four do. The player
// had 3 to 5 %. This one is twice the highest.
const row = { speed: 40, all: 0.1 }
// Nor is it still. The hand sinks and rises over the strings with the notes, and the fingers
// that wait go down and up with it by this much, in mm. The player's usually went 4.6 to
// 4.7 from the middle of one note to the middle of the next. This is a third less. Two that
// wait at the same time do not go up and down as a row either: how far one is over the other
// changed by 7.2 to 7.4. This is half of it.
const least = { up: 3, apart: 3.6 }
// And it never comes to rest between two notes. How often the row of knuckles may go slower
// than this, in mm/s. The player's did in 4 % of the time, and usually went at 21.
const rests = { speed: 5, share: 0.2 }

// A finger holds its note until the next one is down. Then it stays on the string while a
// higher finger plays there, until it is needed itself. A finger this far above its string,
// in mm, has left it. The player's had left in 0 % of 733 notes 30 ms before the next one
// was down, and in 0 to 9 % of 269 while a higher finger played. This is how often it may.
const stays = { up: 2.5, share: 0.1 }

// How far behind its fret the tip of the finger that plays may be, in mm along the neck. A
// palm that stays must not leave a finger short. 21 is what the widest stretch here, frets 2
// 4 6 on the lowest string, took before the palm was held.
const short = 22

// How far the hand may be from the place its line of single notes has for it, in mm along
// the neck. Notes this close share one hand. In a song a line runs into chords, and a chord
// must not pull the hand away while a note of the line still sounds.
const astray = 8

// How far a fingertip may go in 5 ms, in mm, in a line that begins at once or after a pause,
// and in one that waits on a long note.
const jump = 2.5

const names = ['index', 'middle', 'ring', 'pinky']
const tuning = [40, 45, 50, 55, 59, 64]
const beat = 300
// Notes by string, fret and finger, up and back down again.
const drill = (up) => {
  const run = [...up, ...up.slice(1, -1).reverse()]
  const plan = planPicking(
    run.map(([s]) => ({ strings: [s], velocity: 0.75 })),
    'pick',
  )
  const cues = run.map(([s, fret, finger], i) => ({
    at: i * beat,
    set: {
      frets: [6, 5, 4, 3, 2, 1].map((n) => (n === s ? fret : null)),
      fingers: { [s]: finger },
    },
    actions: plan[i],
  }))
  return [...cues, { at: run.length * beat }]
}
// Three notes to a string, the way players cross the whole neck in one hand. The fingers
// follow the steps: two whole steps take 1 2 4, and so does a half step before a whole one.
const threes = (low, steps) => {
  const notes = []
  for (let n = 0; notes.length < 18; n++)
    notes.push(tuning[0] + low + 12 * Math.floor(n / 7) + steps[n % 7])
  return notes.map((note, n) => {
    const on = Math.floor(n / 3)
    const [a, b] = notes.slice(3 * on)
    return [
      6 - on,
      note - tuning[on],
      [1, b - a === 2 && notes[3 * on + 2] - b === 1 ? 3 : 2, 4][n % 3],
    ]
  })
}
const clips = (spec) => [
  ...roots.flatMap((root) =>
    ['major', 'minor pentatonic'].map((kind) => ({
      kind,
      name: `${root} ${kind}`,
      cues: line(
        { planFingerings, planPicking },
        {
          root,
          steps: scales[kind],
          style: 'pick',
          bpm: 100,
          instrument: spec.id,
        },
      ).cues,
    })),
  ),
  ...[2, 3, 5, 7, 8].map((low) => ({
    kind: 'three to a string',
    name: `three to a string from fret ${low}`,
    cues: drill(threes(low, scales.major)),
  })),
  ...[6, 4, 1].map((s) => ({
    kind: 'one finger at a time',
    name: `frets 5 6 7 8 on string ${s}`,
    cues: drill([1, 2, 3, 4, 1, 2, 3, 4].map((f) => [s, f + 4, f])),
  })),
]
const middle = (all) => [...all].sort((a, b) => a - b)[all.length >> 1]
const tenth = (all) =>
  [...all].sort((a, b) => a - b)[Math.floor(0.9 * all.length)]
const reach = (all) => Math.max(...all) - Math.min(...all)

const kinds = new Map()
let bad = 0
for (const spec of models)
  for (const { kind, name, cues } of shard(clips(spec)).filter((c) =>
    c.name.includes(process.env.ONLY ?? ''),
  )) {
    const sample = phrase(spec, cues)
    const look = (t) => {
      const { o, rows } = sample(t)
      const { report, bones } = perform(o, rows, 'fret').fret
      const palm = bones[0].clone().invert()
      const chain = names.map((n) => report.fingers[n])
      return {
        t,
        along: chain.map((p) => p[3][2]),
        up: chain.map((p) => p[3][1]),
        // The tips as the palm sees them.
        own: chain.map((p) => {
          const [x, y, z] = p[3]
          const e = palm.elements
          return [0, 1, 2].map(
            (r) => e[r] * x + e[r + 4] * y + e[r + 8] * z + e[r + 12],
          )
        }),
        palm: chain.reduce((sum, p) => sum + p[0][2] / 4, 0),
        row: [0, 1, 2].map((c) =>
          chain.reduce((sum, p) => sum + p[0][c] / 4, 0),
        ),
      }
    }
    const notes = cues.flatMap(({ at, set }) => {
      const [string, finger] = Object.entries(set?.fingers ?? {})[0] ?? []
      return finger
        ? [{ at, finger, string, fret: set.frets[6 - string] }]
        : [{ at }]
    })
    const found = Object.fromEntries(Object.keys(limits).map((k) => [k, []]))
    const behind = notes
      .filter(({ finger }) => finger)
      .map(({ at, finger, fret }) => ({
        mm:
          spec.scale * (1 - 2 ** (-fret / 12)) -
          look(at + beat / 2).along[finger - 1],
        what: `@${at} fret ${fret} (${finger})`,
      }))
      .sort((a, b) => b.mm - a.mm)[0]
    const together = [0, 0, 0, 0, 0]
    const paces = []
    const bobs = [],
      apart = []
    const worst = []
    const left = { 'lifts too soon': [], 'does not stay down': [] }
    notes.slice(1).forEach((b, n) => {
      const a = notes[n]
      if (!a.finger || !b.finger || a.finger === b.finger) return
      const further = Math.abs(b.fret - b.finger - (a.fret - a.finger))
      if (further > 1) return
      const f = a.finger - 1
      const pressed = look(a.at + 40).up[f]
      const down = pressed + stays.up
      left['lifts too soon'].push(look(b.at - 30).up[f] > down)
      if (
        a.string === b.string &&
        b.finger > a.finger &&
        notes[n + 2]?.finger !== a.finger
      )
        left['does not stay down'].push(
          look(b.at + (b.at - a.at) / 2).up[f] > down,
        )
      const half = (b.at - a.at) / 2
      const span = []
      for (let t = a.at + half; t <= b.at + half; t += 10) span.push(look(t))
      const more = further ? ', a fret on' : ''
      found['palm' + more].push(reach(span.map((m) => m.palm)))
      const waiting = []
      for (const f of [1, 2, 3, 4]) {
        if (f === a.finger || f === b.finger) continue
        const mm = reach(span.map((m) => m.along[f - 1]))
        found['idle' + more].push(mm)
        // One that stays on its string is not waiting.
        const up = span.map((m) => m.up[f - 1])
        if (Math.max(...up) > pressed + stays.up) waiting.push(up)
        worst.push({
          mm,
          what: `@${b.at} fret ${a.fret} (${a.finger}) → ${b.fret} (${b.finger}), finger ${f}`,
        })
      }
      bobs.push(...waiting.map(reach))
      const [one, two] = waiting
      if (two) apart.push(reach(one.map((y, k) => y - two[k])))
      for (let k = 0; k + 5 < span.length; k += 2) {
        paces.push(
          Math.hypot(...span[k + 5].row.map((v, c) => v - span[k].row[c])) /
            0.05,
        )
        const moving = [0, 1, 2, 3].filter(
          (f) =>
            Math.hypot(
              ...span[k + 5].own[f].map((v, c) => v - span[k].own[f][c]),
            ) >
            row.speed * 0.05,
        )
        together[moving.length]++
      }
    })
    // Beside open strings one finger may do it all, and there is nothing to compare.
    if (!worst.length) continue
    const all = kinds.get(spec.id + ' ' + kind) ?? {
      found: {},
      together: [0, 0, 0, 0, 0],
      paces: [],
      left: {},
    }
    kinds.set(spec.id + ' ' + kind, all)
    for (const [k, list] of Object.entries(found))
      (all.found[k] ??= []).push(...list)
    together.forEach((v, k) => (all.together[k] += v))
    all.paces.push(...paces)
    for (const [k, list] of Object.entries(left))
      (all.left[k] ??= []).push(...list)
    const over = Object.entries(found).filter(
      ([k, list]) => list.length > 5 && middle(list) > limits[k].usual,
    )
    const still = [
      ['go only', bobs, least.up],
      ['part by only', apart, least.apart],
    ].filter(([, list, mm]) => list.length > 5 && middle(list) < mm)
    if (over.length || behind.mm > short || still.length) bad++
    for (const [what, list, mm] of still)
      console.log(
        `✗ ${spec.id} ${name}: the fingers that wait ${what} ${middle(list).toFixed(1)} mm up and down, at least ${mm}`,
      )
    if (behind.mm > short)
      console.log(
        `✗ ${spec.id} ${name}: ${behind.mm.toFixed(1)} mm behind the fret, limit ${short} ${behind.what}`,
      )
    if (process.env.SHOW)
      console.log(
        ` ${spec.id} ${name}: ` +
          Object.entries(found)
            .filter(([, list]) => list.length)
            .map(([k, list]) => `${k} ${middle(list).toFixed(1)}`)
            .join(', ') +
          `, up and down ${middle(bobs).toFixed(1)}, apart ${middle(apart)?.toFixed(1)} | ` +
          worst
            .sort((a, b) => b.mm - a.mm)
            .slice(0, 2)
            .map(({ mm, what }) => `${mm.toFixed(1)} ${what}`)
            .join(' | '),
      )
    for (const [k, list] of over)
      console.log(
        `✗ ${spec.id} ${name}: ${k} usually ${middle(list).toFixed(1)} mm, limit ${limits[k].usual}`,
      )
  }
for (const spec of models)
  for (const { id, cues } of shard(songs).filter((c) =>
    c.id.includes(process.env.ONLY ?? ''),
  )) {
    const sample = phrase(spec, cues)
    const far = []
    let last
    for (let t = 0; t < cues.at(-1).at; t += 60) {
      const hold = sample(t).o.palm?.find((h) => h.weight > 0.99)
      const note = hold && JSON.stringify([hold.motions, hold.along])
      if (!note || hold.along === undefined || note === last) continue
      last = note
      const { o, rows } = sample(t)
      const { fingers } = perform(o, rows, 'fret').fret.report
      const z = names.reduce((sum, n) => sum + fingers[n][0][2] / 4, 0)
      far.push({
        mm: Math.abs(z - hold.along),
        what: `@${t} string ${hold.motions[0].s} fret ${hold.motions[0].fret}`,
      })
    }
    const worst = far.sort((a, b) => b.mm - a.mm)[0]
    if (!worst) continue
    if (worst.mm > astray) bad++
    if (worst.mm > astray || process.env.SHOW)
      console.log(
        `${worst.mm > astray ? '✗' : ' '} ${spec.id} ${id}: the hand up to ${worst.mm.toFixed(1)} mm from its line in ${far.length} notes, limit ${astray} ${worst.what}`,
      )
  }
for (const spec of shard(models))
  for (const [name, before, held] of [
    ['a line', 0, 0],
    ['a line after a pause', 1500, 0],
    ['a line with a long note', 0, 2500],
  ]) {
    const cues = drill(threes(5, scales.major)).slice(0, 8)
    cues.push({ at: 8 * beat })
    cues.forEach((cue, i) => (cue.at += before + (i > 4 ? held : 0)))
    if (before)
      cues.unshift({
        at: 0,
        set: { frets: [null, null, null, null, null, null], fingers: {} },
        actions: [],
      })
    const sample = phrase(spec, cues)
    let last
    for (let t = 0; t < cues.at(-1).at; t += 5) {
      const { o, rows } = sample(t)
      const { fingers } = perform(o, rows, 'fret').fret.report
      const tips = names.map((n) => fingers[n][3])
      const far = last?.map((p, f) =>
        Math.hypot(...p.map((v, c) => v - tips[f][c])),
      )
      if (far && Math.max(...far) > jump) {
        bad++
        console.log(
          `✗ ${spec.id} ${name}: a finger jumps ${Math.max(...far).toFixed(1)} mm at ${t}`,
        )
        break
      }
      last = tips
    }
  }
for (const [name, { found, together, paces, left }] of kinds) {
  const moving = together.slice(1).reduce((a, b) => a + b, 0)
  const all = together[4] / moving
  const parts = Object.entries(found)
    .filter(([, list]) => list.length)
    .map(([k, list]) => {
      const fails = list.length > 20 && tenth(list) > limits[k].tenth
      if (fails) bad++
      return `${k} ${middle(list).toFixed(1)}, one in ten ${tenth(list).toFixed(1)}${fails ? ` ✗ limit ${limits[k].tenth}` : ''} (${list.length})`
    })
  if (all > row.all) bad++
  const still = paces.filter((v) => v < rests.speed).length / paces.length
  if (still > rests.share) bad++
  parts.push(
    `the palm usually ${middle(paces).toFixed(0)} mm/s, at rest ${(100 * still).toFixed(0)} %${still > rests.share ? ` ✗ limit ${100 * rests.share}` : ''}`,
  )
  for (const [k, list] of Object.entries(left)) {
    if (!list.length) continue
    const share = list.filter(Boolean).length / list.length
    if (share > stays.share) bad++
    parts.push(
      `the last finger ${k} in ${(100 * share).toFixed(0)} %${share > stays.share ? ` ✗ limit ${100 * stays.share}` : ''} (${list.length})`,
    )
  }
  console.log(
    `${name}: ${parts.join(' | ')} | all four fingers ${(100 * all).toFixed(0)} %${all > row.all ? ` ✗ limit ${100 * row.all}` : ''}, one alone ${((100 * together[1]) / moving).toFixed(0)} %, none ${((100 * together[0]) / (moving + together[0])).toFixed(0)} % of the time`,
  )
}
assert.equal(
  bad,
  0,
  bad +
    ' scales or kinds of scale in which the hand moves more or less than a player’s',
)
