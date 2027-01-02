// The same repeated fret can be two independent notes or an anchor
// for a moving voice. Exercise both decisions away from the recordings.
import assert from 'node:assert/strict'
import { Hands, models, specs, phrase } from './hand-fixture.mjs'
import { inspectHand } from './pick-intersections.mjs'
import { faults, measure } from './anatomy-measure.mjs'
const { resolveMusic } = await import('../src/authoring.ts')
const { initial, patchState } = await import('../src/program.ts')
const { score } = await import('../src/score.ts')
const { perform, pluckContacts } = await import('../src/hands.ts')
const { gripIssue } = await import('../src/grip-fit.ts')

const note = (string, fret, extras) => ({ string, fret, ...extras })
const mesh = new Hands(),
  inspect = inspectHand(mesh, 'left')
for (const spec of models) {
  const instrument = spec.id
  const base = patchState(initial(), { instrument, hands: 'both' }, specs)
  for (const [low, beat] of [
    [2, 290],
    [6, 181],
  ]) {
    const treble = [note(1, low), note(2, low)]
    const bass = note(6, low)
    const top = (delta) => [...treble, note(3, low + delta)]
    const chord = [...top(2), bass]
    const prepare = (events) => {
      const result = resolveMusic({
        kind: 'events',
        instrument,
        style: 'fingerstyle',
        timebase: 'ms',
        events: events.map((e, i) => ({
          at: i * beat,
          duration: beat,
          ...(Array.isArray(e) ? { notes: e } : e),
        })),
      })
      assert.equal(result.ok, true, JSON.stringify(result.issues))
      return result.arrangement.cues
    }
    const check = (pattern) => {
      const cues = prepare(pattern)
      const take = phrase(spec, cues)
      const plain = cues.map(({ restIndex, ...cue }) => cue)
      const reference = score(base, plain, specs, pluckContacts)
      const revised = score(
        base,
        JSON.parse(JSON.stringify(cues)),
        specs,
        pluckContacts,
      )
      assert.equal(revised.voices.length, pattern.flat().length)
      assert.deepEqual(revised.voices, reference.voices)
      for (const [i, notes] of pattern.entries()) {
        const at = i * beat
        const state = revised.sample(at)
        const expected = Array(6).fill(null)
        for (const n of notes) expected[6 - n.string] = n.fret
        assert.deepEqual(
          state.frets,
          expected,
          'silent support leaked into the music',
        )
        assert.equal(
          gripIssue(take(at).o),
          '',
          instrument + ' at ' + at + ' ms',
        )
      }
      return take
    }
    const alternation = [chord, top(2), [bass], top(1)]
    const take = check(alternation)
    for (const i of [2, 1, 0, 3, 2]) {
      const { rows } = take(i * beat)
      for (const s of [1, 2, 6])
        assert.equal(
          rows[6 - s].finger,
          'index',
          'index folded or traded places between voices',
        )
    }
    const open = check([chord, top(2), [note(6, 0)], top(1)])
    assert.equal(open(2 * beat).rows[0].finger, undefined)
    assert.equal(open(2 * beat).rows[0].fret, 0)
    const hammer = check([
      treble,
      top(1),
      [note(3, low + 2, { technique: 'hammer' })],
      top(2),
      top(1),
      top(2),
    ])
    const t = 2 * beat
    const fingerPose = (at) => {
      const { o, rows } = hammer(at)
      for (const s of [1, 2]) assert.equal(rows[6 - s].finger, 'index')
      return perform(o, rows, 'fret').fret.report.fingers
    }
    const before = fingerPose(t - 0.001),
      after = fingerPose(t)
    for (const d of Object.keys(before)) {
      const jump = Math.hypot(...before[d][3].map((x, j) => x - after[d][3][j]))
      assert.ok(
        jump < 2,
        instrument + ' ' + d + ' snapped ' + jump + ' mm at the hammer',
      )
    }
    assert.equal(hammer(t - beat).rows[3].finger, 'middle')
    assert.equal(hammer(t).rows[3].finger, 'ring')
    // The same notes separated by a mute, a rest or a different shape
    // do not give permission to extend the original grip.
    for (const breakAt of [{ rest: true }, { mute: true }, [note(4, 0)]]) {
      const cut = prepare([chord, top(2), breakAt, [bass], top(1)])
      assert.ok(cut.every((c) => !c.restIndex))
    }
    const split = prepare([
      top(1),
      [
        note(1, low, { finger: 2 }),
        note(2, low, { finger: 1 }),
        note(3, low + 2, { finger: 4 }),
      ],
      top(1),
    ])
    assert.deepEqual(split[1].set.fingers, { 1: 2, 2: 1, 3: 4 })
    const bad = prepare(alternation)
    bad[1].restIndex = [1]
    assert.throws(() => score(base, bad, specs), /index support/)
  }
  // A middle finger above a two-string barre can cut into the side of
  // the index on the way to a hammer. The index stays in its lane when
  // the barre widens. Check the actual mesh, including the last approach.
  const busy = phrase(spec, [
    {
      at: 0,
      set: {
        frets: [6, 8, 6, 6, null, null],
        fingers: { 6: 2, 5: 3, 4: 1, 3: 1 },
      },
    },
    {
      at: 210,
      set: { frets: [null, null, null, 8, null, null], fingers: { 3: 4 } },
      actions: [{ string: 3, type: 'hammer' }],
    },
    {
      at: 455,
      set: {
        frets: [null, null, 6, 6, 6, null],
        fingers: { 4: 1, 3: 1, 2: 1 },
      },
    },
    { at: 990 },
  ])
  const startPad = busy(0).rows[2].pad[2]
  for (const ms of [0, 175, 209.999, 210, 455]) {
    const { o, rows } = busy(ms)
    mesh.update({ ...o, hands: 'fret' }, rows)
    assert.deepEqual(
      inspect([], [], true),
      [],
      instrument + ' at ' + ms + ' ms',
    )
    if (ms === 455 || ms < 210) {
      const row = rows[2]
      assert.equal(row.finger, 'index')
      assert.equal(row.pad[2], startPad)
      assert.ok(
        row.wire[2] - row.pad[2] >
          0.45 * (row.wire[2] - spec.frames['4:5'].contact[2]),
      )
    }
  }
  for (const [fret, capo, beat] of [
    [1, 0, 375],
    [4, 1, 284],
    [7, 2, 119],
  ]) {
    const stack = [note(3, fret), note(2, fret), note(1, fret)]
    const pair = stack.slice(0, 2)
    const load = (pattern, style = 'fingerstyle') => {
      const result = resolveMusic({
        kind: 'events',
        instrument,
        style,
        capo,
        timebase: 'ms',
        events: pattern.map((notes, i) => ({
          notes,
          at: i * beat,
          duration: beat,
        })),
      })
      assert.equal(result.ok, true, JSON.stringify(result.issues))
      const cues = result.arrangement.cues
      const take = phrase(spec, cues)
      for (const [j, notes] of pattern.entries()) {
        const { o } = take(j * beat)
        assert.equal(gripIssue(o), '', instrument + ' at ' + j * beat + ' ms')
        assert.equal(cues[j].restIndex, undefined)
        for (const n of notes)
          assert.equal(
            cues[j].set.frets[6 - n.string],
            n.fret ? n.fret + capo : 0,
          )
      }
      return { cues, take }
    }
    // The index rolls across a pair and takes the third string. The
    // ring must already be free to strike, even at the shortest spacing.
    const { cues, take } = load(
      [pair, stack, [note(3, fret + 2, { technique: 'hammer' })], stack, stack],
      'pick',
    )
    assert.deepEqual(cues[0].set.fingers, { 2: 1, 3: 1 })
    for (const i of [1, 3, 4])
      assert.deepEqual(cues[i].set.fingers, { 1: 1, 2: 1, 3: 1 })
    assert.deepEqual(cues[2].set.fingers, { 3: 3 })
    const pose = (t) => {
      const { o, rows } = take(t)
      return perform(o, rows, 'fret').fret.report.fingers
    }
    const before = pose(2 * beat - 0.001),
      after = pose(2 * beat)
    for (const d of Object.keys(before)) {
      const movement = Math.hypot(
        ...before[d][3].map((v, j) => v - after[d][3][j]),
      )
      assert.ok(
        movement < 2,
        instrument + ' ' + d + ' jumps ' + movement + ' mm',
      )
    }
    const four = load([[note(4, fret), ...stack], [note(1, fret + 1)]])
    assert.deepEqual(four.cues[0].set.fingers, { 1: 1, 2: 1, 3: 1, 4: 1 })
    // The index is free to roll back onto the top pair after an
    // independent higher note leaves. The stationary finger stays put.
    const lift = load(
      [stack, [note(2, fret), note(1, fret + 2)], stack.slice(1)],
      'pick',
    )
    assert.equal(lift.cues[1].set.fingers[2], 1)
    assert.deepEqual(lift.cues[2].set.fingers, { 1: 1, 2: 1 })
    // A four-string barre already leaves the ring finger available.
    // Splitting the index and reaching over with the pinky twists the
    // knuckle at wide fret spacings.
    const wide = [note(4, fret), ...stack]
    const hammer = load([
      wide,
      [note(2, fret + 2, { technique: 'hammer' })],
      wide,
    ])
    assert.deepEqual(hammer.cues[0].set.fingers, { 1: 1, 2: 1, 3: 1, 4: 1 })
    assert.equal(hammer.cues[1].set.fingers[2], 3)
    for (const ms of [beat - 8, beat - 0.001, beat, beat + 8]) {
      const { o, rows } = hammer.take(ms)
      assert.deepEqual(faults(measure(perform(o, rows, 'fret').fret)), [])
    }
    // Lowering the index early would damp the open first string.
    const open = load([[...pair, note(1, 0)], stack])
    const fingers = open.cues[0].set.fingers
    assert.notEqual(fingers[2], fingers[3])
    const split = load([stack.map((n, i) => ({ ...n, finger: i + 1 }))])
    assert.deepEqual(split.cues[0].set.fingers, { 1: 3, 2: 2, 3: 1 })
  }
}
console.log(
  'PASS rolling, short and alternating barres, silent contacts, hammer, open bass and explicit choices',
)
