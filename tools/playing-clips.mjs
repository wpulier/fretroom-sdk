// What the playing audit listens to: the demo songs, then scales, chords,
// arpeggios and single notes in each way of playing, all over the neck.
import { songs } from '../examples/songs/songs.js'
import { arrange, roots, families } from '../examples/performance-lab/scores.js'
import { studies } from '../examples/performance-lab/takes.js'
import {
  arpeggios,
  chords,
  line,
  progressions,
  scales,
} from '../examples/songs/practice.js'
const { planPicking } = await import('../src/touch.ts')
const { planFingerings } = await import('../src/fingering.ts')
const sdk = { planPicking, planFingerings }

const players = {
  pick: (s, i) => ({ player: 'pick', direction: i % 2 ? 'up' : 'down' }),
  // Bass strings go to the thumb or the pick, and repeated notes alternate.
  fingerstyle: (s, i) =>
    s > 3
      ? { player: 'thumb', direction: 'down' }
      : { player: i % 2 ? 'middle' : 'index', direction: 'up' },
  hybrid: (s, i) =>
    s > 2
      ? { player: 'pick', direction: i % 2 ? 'up' : 'down' }
      : { player: i % 2 ? 'ring' : 'middle', direction: 'up' },
}
// The same written notes, played another way.
function replay(cues, way) {
  let i = 0
  return cues.map((cue) => ({
    ...cue,
    actions: cue.actions?.map((a) =>
      a.type === 'pluck' ? { ...a, ...players[way](a.string, i++) } : a,
    ),
  }))
}
const ways = Object.keys(players)
const one = (at, s, fret, way, i, velocity = 0.8) => ({
  at,
  set: { frets: [6, 5, 4, 3, 2, 1].map((n) => (n === s ? fret : null)) },
  actions: [{ type: 'pluck', string: s, velocity, ...players[way](s, i) }],
})
function random(seed) {
  let n = seed >>> 0
  return (size) => {
    n = (Math.imul(1664525, n) + 1013904223) >>> 0
    return Math.floor((n / 2 ** 32) * size)
  }
}
// Planning a piece takes far longer than naming it, so a piece is planned when
// its notes are first asked for: a check of one song never plans the others.
function later(name, plan) {
  let made
  const get = () => (made ??= plan())
  return {
    name,
    get cues() {
      return get().cues
    },
    get loop() {
      return get().loop
    },
  }
}
export function clips(spec) {
  const list = songs.map(({ id, cues, duration }) => ({
    name: 'song ' + id,
    cues,
    loop: duration,
  }))
  // The exercises beside the songs, two octaves in every key.
  const instrument = spec.id
  for (const [what, all] of [
    ['practice scale', scales],
    ['practice arpeggio', arpeggios],
  ])
    roots.forEach((root, r) =>
      Object.entries(all).forEach(([kind, steps], k) => {
        const style = ways[(r + k) % 3]
        const bpm = [84, 100, 116, 132][(r + 2 * k) % 4]
        list.push(
          later(`${what} ${root} ${kind}, ${style}`, () => {
            const { cues, duration } = line(sdk, {
              root,
              steps,
              style,
              bpm,
              instrument,
            })
            return { cues, loop: duration }
          }),
        )
      }),
    )
  for (const names of progressions)
    for (const style of ways)
      list.push(
        later(`practice chords ${names.replaceAll(' ', '-')}, ${style}`, () => {
          const { cues, duration } = chords(sdk, { names, style, instrument })
          return { cues, loop: duration }
        }),
      )
  const kinds = Object.keys(families)
  roots.forEach((root, r) =>
    kinds.forEach((kind, k) => {
      const way = ways[(r + k) % 3]
      list.push(
        later(`scale ${root} ${kind}, ${way}`, () => {
          const { cues, duration } = arrange({
            prompt: `${root} ${kind} scale`,
            style: (r + k) % 2 ? 'thirds' : 'scale',
            bpm: [84, 100, 120, 138][(r + 2 * k) % 4],
            seed: 7 * r + k,
          })
          return { cues: replay(cues, way), loop: duration / 2 }
        }),
      )
    }),
  )
  const sheets = [
    ['C Am F G', 'open', 92, 3],
    ['Em D G A', 'open', 120, 8],
    ['Am G Dm Em', 'broken', 96, 47],
    ['C G Am F', 'broken', 126, 5],
    ['Bb Gm Eb F', 'barre', 104, 27],
    ['Db Abm B Gb', 'barre', 132, 14],
    ['Dm7 G7 Cmaj7 Am7', 'seventh', 100, 39],
    ['Bm7b5 E7 Am7 A7', 'seventh', 128, 6],
    ['Ebmaj7 Cm7 Fm7 Bb7', 'seventh', 110, 71],
    ['Gmaj7 Gbm7 B7 Edim7', 'seventh', 90, 22],
  ]
  for (const [prompt, style, bpm, seed] of sheets)
    for (const way of style === 'broken' || style === 'seventh'
      ? ways
      : ['pick'])
      list.push(
        later(`chords ${prompt.replaceAll(' ', '-')}, ${way}`, () => {
          const { cues, duration } = arrange({ prompt, style, bpm, seed })
          return { cues: replay(cues, way), loop: duration }
        }),
      )
  // Arpeggios across three or more strings, one note to a string.
  const shapes = {
    'A minor': [
      [5, 12],
      [4, 10],
      [3, 9],
      [2, 10],
      [1, 8],
      [1, 12],
    ],
    'D major': [
      [5, 5],
      [4, 4],
      [3, 2],
      [2, 3],
      [1, 2],
      [1, 5],
    ],
    'E major': [
      [6, 0],
      [5, 7],
      [4, 6],
      [3, 4],
      [2, 5],
      [1, 4],
      [1, 7],
    ],
    'G seventh': [
      [6, 3],
      [5, 2],
      [5, 5],
      [4, 3],
      [3, 4],
      [2, 3],
      [1, 1],
      [1, 3],
    ],
  }
  Object.entries(shapes).forEach(([name, notes], n) =>
    ways.forEach((way, w) => {
      const run = [...notes, ...notes.slice(1, -1).reverse(), notes[0]]
      const tick = [150, 210, 280][(n + w) % 3]
      const cues = run.map(([s, f], i) => one(i * tick, s, f, way, i))
      list.push({
        name: `arpeggio ${name}, ${way}`,
        cues: [...cues, { at: run.length * tick + 300 }],
      })
    }),
  )
  // Single notes anywhere on the neck, with time to get there.
  for (const [w, way] of ways.entries())
    for (let part = 0; part < 2; part++) {
      const draw = random(31 * w + part + 5)
      let at = 0,
        fret = 5
      const top = spec.id === 'electric' ? 20 : 16
      const cues = Array.from({ length: 18 }, (_, i) => {
        const next = Math.max(1, Math.min(top, fret + draw(11) - 5))
        at += i ? 220 + 28 * Math.abs(next - fret) : 0
        fret = next
        return one(at, 1 + draw(6), fret, way, i)
      })
      list.push({
        name: `notes ${part + 1}, ${way}`,
        cues: [...cues, { at: at + 500 }],
      })
    }
  // A barre and the middle finger stay down while the little finger reaches four
  // frets up and comes back.
  for (const [n, way] of ways.entries()) {
    const barre = 7 + n
    const cues = [0, 4, 0, 1].map((up, i) => ({
      at: 700 * i,
      set: {
        frets: [barre, null, null, barre + 1, barre, barre + up],
        fingers: {
          6: 1,
          3: up === 1 ? 3 : 2,
          2: 1,
          1: { 0: 1, 1: 2, 4: 4 }[up],
        },
      },
      actions: [
        { type: 'pluck', string: 1, velocity: 0.8, ...players[way](1, i) },
      ],
    }))
    list.push({
      name: `stretch at fret ${barre}, ${way}`,
      cues: [...cues, { at: 2600 }],
    })
  }
  for (const { title, cues, duration } of studies())
    list.push({ name: 'study ' + title, cues, loop: duration })
  return list
}
