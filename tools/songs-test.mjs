// The songs page is an example of writing music for the SDK. Check what it
// writes, and the planning under it, from the notes alone. No skin is drawn, so
// this is quick. tools/playing-audit.mjs watches the hands play the same pieces.
import assert from 'node:assert/strict'
import { models, phrase } from './hand-fixture.mjs'
import { songs, styles } from '../examples/songs/songs.js'
import {
  arpeggios,
  chords,
  line,
  notesInPosition,
  progressions,
  scales,
} from '../examples/songs/practice.js'
import { roots, tuning } from '../examples/performance-lab/scores.js'
const { planFingerings } = await import('../src/fingering.ts')
const { planPicking, attackDistance } = await import('../src/touch.ts')
const { pluckPlace } = await import('../src/performance.ts')
const sdk = { planFingerings, planPicking }
const kinds = models.map((s) => s.id)
const held = (cues) => cues.filter((c) => c.set?.frets)

// Every fretted note has a finger, and the planner agrees the grip can be held
// without touching a string that is struck. Each grip is looked at once.
const known = new Map()
function plan(step, where) {
  const key = JSON.stringify(step)
  if (!known.has(key))
    try {
      known.set(key, planFingerings([step])[0])
    } catch (cause) {
      throw Error(where, { cause })
    }
  return known.get(key)
}
function playable(cues, instrument, name) {
  for (const [i, { at, set }] of cues.entries()) {
    if (!set?.frets) continue
    const where = [name, instrument, at, 'ms'].join(' ')
    const next = cues.findIndex((c, k) => k > i && c.set?.frets)
    const struck = new Set(
      cues
        .slice(i, next < 0 ? undefined : next)
        .flatMap(({ actions = [] }) =>
          actions.flatMap((a) => a.strings ?? a.string ?? [6, 5, 4, 3, 2, 1]),
        ),
    )
    const frets = set.frets.map((f, k) => (f || struck.has(6 - k) ? f : null))
    const fingers = plan(
      { frets, fingers: set.fingers, instrument, requireBodyClearance: true },
      where,
    )
    for (const [k, fret] of set.frets.entries())
      if (fret)
        assert.ok(fingers[6 - k], where + ' leaves a note without a finger')
    // Trying a grip on the hand takes time, and a demo should start at once.
    for (const [k, fret] of frets.entries())
      if (fret)
        assert.ok(
          set.fingers?.[6 - k],
          where + ' leaves the finger to the planner',
        )
    if (set.fingers)
      for (const [s, finger] of Object.entries(set.fingers))
        assert.equal(fingers[s], finger, where + ' is played another way')
  }
}

assert.equal(songs.length, 9)
assert.equal(new Set(songs.map((s) => s.id)).size, 9)
for (const style of Object.keys(styles))
  assert.equal(
    songs.filter((s) => s.style === style).length,
    3,
    'three pieces with ' + style,
  )
let notes = 0
for (const { id, style, guitar, cues, duration } of songs) {
  if (kinds.includes(guitar)) playable(cues, guitar, id)
  assert.ok(
    cues.every((c, i) => !i || c.at > cues[i - 1].at),
    id + ' runs forward',
  )
  assert.ok(
    held(cues).some((c) => c.at === duration),
    id + ' leads into its repeat',
  )
  for (const { at, actions = [] } of cues)
    for (const a of actions) {
      const bare = a.type === 'pluck' && a.player !== 'pick'
      if (style === 'fingerstyle' && ['pluck', 'strum'].includes(a.type))
        assert.notEqual(
          a.player ?? 'pick',
          'pick',
          `${id} needs a pick at ${at} ms`,
        )
      if (style === 'pick')
        assert.ok(!bare, `${id} needs a free finger at ${at} ms`)
      notes++
    }
}

let exercises = 0
for (const instrument of kinds)
  for (const style of Object.keys(styles)) {
    for (const [family, steps] of Object.entries({ ...scales, ...arpeggios }))
      for (const [pitch, root] of roots.entries()) {
        const name = [root, family, style].join(' ')
        const { cues, duration } = line(sdk, { root, steps, style, instrument })
        const run = cues.filter((c) => c.at < duration)
        const played = run.map(({ set: { frets } }) => {
          const at = frets.findIndex((f) => f !== null)
          return {
            string: 6 - at,
            fret: frets[at],
            midi: tuning[at] + frets[at],
          }
        })
        const midi = played.map((n) => n.midi)
        const allowed = new Set(steps.map((s) => (pitch + s) % 12))
        assert.equal(midi[0] % 12, pitch, name + ' starts on its root')
        assert.ok(
          midi.every((m) => allowed.has(m % 12)),
          name + ' has a wrong note',
        )
        const top = midi.indexOf(Math.max(...midi))
        assert.ok(
          midi.every(
            (m, i) => !i || (i <= top ? m > midi[i - 1] : m < midi[i - 1]),
          ),
          name + ' goes up, then down',
        )
        assert.ok(midi[top] - midi[0] >= 17, name + ' is too short')
        // Nothing is skipped on the way up.
        for (let m = midi[0]; m <= midi[top]; m++)
          if (allowed.has(m % 12))
            assert.ok(midi.includes(m), `${name} skips ${m}`)
        const frets = played.map((n) => n.fret)
        assert.ok(
          Math.max(...frets) - Math.min(...frets) <= 5,
          name + ' leaves its position',
        )
        for (const [i, { actions }] of run.entries()) {
          assert.equal(actions.length, 1)
          assert.equal(actions[0].string, played[i].string, name)
          if (style === 'pick')
            assert.equal(actions[0].player ?? 'pick', 'pick')
          if (style === 'fingerstyle')
            assert.notEqual(actions[0].player, 'pick')
          if (style === 'hybrid')
            assert.equal(
              ['middle', 'ring'].includes(actions[0].player),
              played[i].string < 3,
              name + ' gives the top two strings to the free fingers',
            )
        }
        playable(cues, instrument, name)
        exercises++
      }
    for (const names of progressions) {
      const { cues, duration } = chords(sdk, { names, style, instrument })
      assert.equal(
        held(cues).filter((c) => c.at < duration).length,
        names.split(' ').length,
      )
      playable(cues, instrument, names + ' ' + style)
      exercises++
    }
  }
assert.throws(() => notesInPosition('H', scales.major), /Unknown key/)

// The palm follows a plan. Its grips always add up to one hand, it is there when
// the finger lands, and it arches over the strings left ringing.
for (const spec of models) {
  const play = phrase(spec, [
    {
      at: 0,
      set: { frets: [null, 3, 2, 0, 1, 0], fingers: { 5: 3, 4: 2, 2: 1 } },
    },
    {
      at: 1000,
      set: {
        frets: [null, 7, 9, 9, 8, 7],
        fingers: { 5: 1, 4: 3, 3: 4, 2: 2, 1: 1 },
      },
    },
    { at: 1800 },
  ])
  for (let t = 0; t <= 1800; t += 5) {
    const { palm } = play(t).o
    const sum = palm.reduce((s, h) => s + h.weight, 0)
    assert.ok(
      Math.abs(sum - 1) < 1e-9,
      `${spec.id} palm weighs ${sum} at ${t} ms`,
    )
  }
  const share = (t, fret) =>
    play(t).o.palm.find((h) => h.motions.some((m) => m.fret === fret))
      ?.weight ?? 0
  assert.equal(share(300, 3), 1)
  assert.ok(share(1000, 7) > 0.999, spec.id + ' palm comes late')
  // It gives up the old chord in one movement, in the last third of a second.
  assert.equal(share(660, 3), 1, spec.id + ' palm leaves early')
  for (let t = 660; t < 1000; t += 5)
    assert.ok(
      share(t + 5, 7) >= share(t, 7) - 1e-9,
      spec.id + ' palm turns back',
    )
  assert.deepEqual(play(300).o.palm[0].open.sort(), [1, 3])

  // A fingertip stands close behind its fret wire, further back on a wide fret,
  // and never on the wire. Three on one fret line up, the first one furthest back.
  let last = 0
  for (let fret = 1; fret <= 15; fret++) {
    const frets = [null, null, null, fret, null, null]
    const row = phrase(spec, [
      { at: 0, set: { frets, fingers: { 3: 2 } } },
      { at: 100 },
    ])(0).rows[3]
    const at = (f) => spec.scale * (1 - 2 ** (-f / 12))
    const behind = at(fret) - row.pad[2],
      space = at(fret) - at(fret - 1)
    assert.ok(
      behind > 4.5 && behind < 8.6,
      `${spec.id} fret ${fret}: ${behind} mm behind the wire`,
    )
    assert.ok(
      behind < 0.62 * space,
      `${spec.id} fret ${fret}: too close to the last wire`,
    )
    if (last) assert.ok(behind <= last + 1e-9)
    last = behind
  }
  const { rows } = phrase(spec, [
    {
      at: 0,
      set: { frets: [null, 0, 2, 2, 2, 0], fingers: { 4: 1, 3: 2, 2: 3 } },
    },
    { at: 100 },
  ])(0)
  const [first, second, third] = [rows[2], rows[3], rows[4]].map(
    (r) => r.pad[2],
  )
  assert.ok(
    first < second && second < third,
    spec.id + ' fingertips share a fret in order',
  )
}

// In a hybrid grip the free fingers are seen to pluck beside the pick. What is
// heard keeps the place it always had.
for (const kind of kinds)
  for (const player of ['middle', 'ring', 'pinky']) {
    const seen = pluckPlace(kind, player, undefined, true),
      heard = attackDistance(kind, player, undefined, true),
      pick = attackDistance(kind, 'pick', undefined)
    assert.ok(seen < pick, player + ' plucks behind the pick')
    assert.notEqual(seen, heard)
    assert.ok(pluckPlace(kind, player, undefined, true, true) <= seen)
  }
// A bare fingertip is seen a few millimetres from where it sounds, no more, and the
// digits keep their order along the string.
for (const kind of kinds) {
  const places = ['thumb', 'index', 'middle', 'ring', 'pinky'].map((player) => {
    const seen = pluckPlace(kind, player, undefined, false),
      off = seen - attackDistance(kind, player)
    assert.ok(
      Math.abs(off) < 4,
      `${kind} ${player} plucks ${off.toFixed(1)} mm from where it sounds`,
    )
    return seen
  })
  const low =
    pluckPlace(kind, 'thumb', undefined, false, false, 6) -
    attackDistance(kind, 'thumb')
  assert.ok(
    low > 0 && low < 5,
    `${kind} thumb on string 6 plucks ${low} mm off`,
  )
  assert.deepEqual(
    places,
    places.toSorted((a, b) => b - a),
    kind + ' digits keep their order along the string',
  )
}
console.log(
  'PASS songs:',
  songs.length,
  'pieces,',
  notes,
  'strokes and',
  exercises,
  'exercises',
)
