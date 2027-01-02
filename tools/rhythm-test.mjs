// TAB with a rhythm, bars and rests, and what the guitar makes of it. Looks at the built
// site in dist/.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
globalThis.fetch = async (url) => new Response(await readFile(new URL(url)))
const { marks, plainTab, quarters, ringing, timed } =
  await import('../dist/rhythm.js')
const { build, cuesOf, replay } = await import('../dist/pieces.js')
const { countAt, perBeat, put, readTab, slots, writeTab } =
  await import('../dist/grid.js')
const { parseTextTab } = await import('../dist/sdk/guitar.js')
const { chordsIn, follows, lengths, readSheet } =
  await import('../dist/harmony.js')

const checks = []
const check = (name, run) => checks.push([name, run])

check('how long a bar is', () => {
  assert.deepEqual(
    ['4/4', '3/4', '6/8', '2/2', '12/8'].map(quarters),
    [4, 3, 3, 4, 6],
  )
  assert.equal(quarters(), 4)
})
check('how long a note is', () => {
  assert.deepEqual(
    marks('w h q e s q. et rq').map((m) => m.beats),
    [4, 2, 1, 0.5, 0.25, 1.5, 1 / 3, 1],
  )
  assert.deepEqual(
    marks('q rq re.').map((m) => m.rest),
    [false, true, true],
  )
  // A line between bars is for whoever reads it.
  assert.equal(marks('q q | h').length, 3)
})
const column = (fret, string = 1) => ({ notes: [{ string, fret }] })
const four = [1, 2, 3, 4].map((fret) => column(fret))
check('a column for each mark', () => {
  const { events, beats } = timed(four, { rhythm: 'q e e rq q' })
  assert.deepEqual(
    events.map((e) => [e.at, e.duration]),
    [
      [0, 1],
      [1, 0.5],
      [1.5, 0.5],
      [3, 1],
    ],
  )
  assert.equal(beats, 4)
  assert.deepEqual(
    timed(four, { each: 'eighth' }).events.map((e) => e.at),
    [0, 0.5, 1, 1.5],
  )
  // Three triplets are as long as two eighths, however many there are.
  const many = Array.from({ length: 12 }, () => column(1))
  assert.equal(timed(many, { rhythm: 'et '.repeat(12) }).beats, 4)
})

/* ------------------------------------------------- TAB as somebody writes it */

const six = (...lines) => lines.map((l, i) => 'eBGDAE'[i] + '|' + l).join('\n')
const lick = six(
  '---------5---------------|------------------|',
  '------5-----8p5----------|------5-----------|',
  '-7b9-------------7p5-----|-5h6-----7p5------|',
  '----------------------7--|--------------7~--|',
  '-------------------------|------------------|',
  '-------------------------|------------------|',
)
const tunes = {
  lick: { tab: lick, rhythm: 'q et et et et et et q | et et et qt et h' },
  'chords, rests and strings that are muted': {
    tab: six('-3-x-', '-0-x-', '-0-x-', '-0-x-', '-2-x-', '-3-x-'),
    rhythm: 'rq q h',
  },
  'a waltz': {
    tab: six('-0-2-3-', '-------', '-------', '-------', '-------', '-------'),
    ...{ rhythm: 'q q q', meter: '3/4' },
  },
  'six eighths': {
    tab: six('-0-2-3-', '-------', '-------', '-------', '-------', '-------'),
    ...{ rhythm: 'q. e q', meter: '6/8' },
  },
  'a bar of silence at the end': {
    tab: six('-5-', '---', '---', '---', '---', '---'),
    rhythm: 'w | rw',
  },

  'a bend that is let down, and a slide': {
    tab: six(
      '-------------',
      '-8b10r8------',
      '---------5/7-',
      '-------------',
      '-------------',
      '-------------',
    ),
    rhythm: 'h h',
  },
  'only one of two is hammered': {
    tab: six('-------', '-5h7---', '-9-9---', '-------', '-------', '-------'),
    rhythm: 'h h',
  },
}
const played = async (fields) => {
  const { value, duration } = await build('tab', {
    ...{ bpm: 90, style: 'pick', kind: 'electric', ...fields },
  })
  return JSON.stringify({ value, duration })
}
for (const [name, fields] of Object.entries(tunes))
  check(
    'what somebody writes on the strings stays the same: ' + name,
    async () => {
      const again = writeTab(readTab(fields))
      assert.equal(again.rhythm, fields.rhythm)
      assert.equal(await played({ ...fields, ...again }), await played(fields))
      // And once more, word for word.
      assert.deepEqual(writeTab(readTab({ ...fields, ...again })), again)
    },
  )
const empty = { tab: '' }
const marksOf = (model) => writeTab(model).rhythm
const fret = (n, more) => ({ fret: n, ...more })
check('where a number stands is when it is played', () => {
  let t = readTab(empty)
  assert.equal(writeTab(t).rhythm, undefined)
  t = put(t, 0, 5, fret(3))
  assert.equal(marksOf(t), 'w')
  t = put(t, 480, 4, fret(2))
  assert.equal(marksOf(t), 'q h.')
  // On the second half of the third beat, and then two bars later.
  t = put(t, 1200, 4, fret(0))
  assert.equal(marksOf(t), 'q q. q.')
  t = put(t, 1920 * 2 + 960, 3, fret(0))
  assert.equal(marksOf(t), 'q q. q. | rw | rh h')
  assert.equal(writeTab(t).tab.split('\n')[3], 'D|---2-0-|---|---|')
  // Two at once are one stroke.
  t = put(t, 0, 6, fret(3))
  assert.equal(marksOf(t), 'q q. q. | rw | rh h')
})
check('a key that slipped leaves nothing behind', () => {
  const before = readTab(tunes.lick)
  for (const at of [240, 0, 1840, 1920 * 2])
    for (const string of [1, 6]) {
      const after = put(put(before, at, string, fret(3)), at, string)
      assert.deepEqual(writeTab(after), writeTab(before), `${at} ${string}`)
    }
  // The one who wrote it has not changed under anybody's hands.
  assert.deepEqual(before, readTab(tunes.lick))
})
check('whatever somebody writes, the bars add up', () => {
  let seed = 7
  const any = (n) => (seed = (seed * 16807) % 2147483647) % n
  for (const meter of ['4/4', '3/4', '6/8', '7/8'])
    for (const begun of [empty, { ...tunes.lick, meter }]) {
      let t = readTab({ ...begun, meter })
      for (let i = 0; i < 120; i++) {
        const free = slots(t, any(t.bars + 1), [480, 240, 160, 120][any(4)])
        const at = free[any(free.length)]
        t = put(t, at, 1 + any(6), any(4) ? fret(any(25)) : undefined)
        const { tab, rhythm } = writeTab(t)
        if (!t.notes.length) continue
        const { events } = timed(parseTextTab(tab), { rhythm, meter })
        assert.deepEqual(
          events.map((e) => Math.round(e.at * 480)),
          t.notes.map((n) => n.at),
        )
      }
    }
})
check('TAB that does not add up can still be corrected', () => {
  const tab = six('3----', '-----', '-----', '---2-', '-2-3-', '-3---')
  const t = readTab({ tab, rhythm: 'h h' })
  assert.equal(t.notes.length, 3)
  const mended = writeTab(put(t, t.notes[0].at, 1))
  timed(parseTextTab(mended.tab), mended)
  for (const rhythm of ['q q q q q', 'h. h q', 'nonsense']) {
    const now = writeTab(readTab({ tab, rhythm }))
    timed(parseTextTab(now.tab), now)
  }
  // Nothing that could be TAB at all is an empty sheet.
  assert.equal(readTab({ tab: 'Hello' }).notes.length, 0)
})
check('hammering on and pulling off', () => {
  const on = (t, string) =>
    writeTab(t).tab.split('\n')[string - 1].replaceAll('-', '')
  let t = put(readTab(empty), 0, 2, fret(5))
  t = put(t, 240, 2, fret(7, { link: true }))
  assert.equal(on(t, 2), 'B|5h7|')
  // It is the frets that say which one it is.
  assert.equal(on(put(t, 0, 2, fret(8)), 2), 'B|8p7|')
  assert.equal(
    on(put(t, 0, 2, fret(5, { move: 'slide', to: 9 })), 2),
    'B|5/9p7|',
  )
  assert.equal(
    on(put(t, 0, 2, fret(5, { move: 'slide', to: 3 })), 2),
    'B|5\\3h7|',
  )
  // Without a note before it there is nothing to hammer on from.
  assert.equal(on(put(t, 0, 2), 2), 'B|7|')
  assert.equal(on(put(t, 120, 1, fret(0)), 2), 'B|57|')
  // Beside a longer number the text still says so.
  t = put(t, 0, 1, fret(12))
  const [{ notes }] = parseTextTab(writeTab(t).tab)
  assert.deepEqual(
    notes.map((n) => n.fret),
    [12, 5],
  )
  assert.equal(parseTextTab(writeTab(t).tab)[1].notes[0].technique, 'hammer')
  assert.equal(readTab(writeTab(t)).notes[0].on[2].fret, 5)
})
check('where there is room for a number', () => {
  assert.deepEqual(slots(readTab(empty), 0, 480), [0, 480, 960, 1440])
  assert.deepEqual(slots(readTab(empty), 1, 960 / 2)[0], 1920)
  const t = readTab(tunes.lick)
  // The triplets of the piece stay, whatever else is asked for.
  assert.deepEqual(slots(t, 0, 480), [0, 480, 640, 800, 960, 1120, 1280, 1440])
  assert.equal(perBeat(t), 3)
  assert.equal(perBeat(readTab(empty)), 2)
  assert.equal(perBeat(put(readTab(empty), 120, 1, fret(3))), 4)
  assert.equal(perBeat(readTab(tunes['a waltz'])), 2)
})
check('counting aloud', () => {
  const count = (step, meter, end) => {
    const all = []
    for (let at = 0; at < end; at += step) all.push(countAt(at, meter))
    return all.join(' ')
  }
  assert.equal(count(240, '4/4', 1920), '1 & 2 & 3 & 4 &')
  assert.equal(count(120, '4/4', 960), '1 e & a 2 e & a')
  assert.equal(count(160, '4/4', 960), '1 · · 2 · ·')
  assert.equal(count(240, '6/8', 1440), '1 2 3 4 5 6')
})

check('what does not fit is said', () => {
  const says = (o, message) => assert.throws(() => timed(four, o), { message })
  says({ rhythm: 'q q q' }, 'The rhythm has 3 marks for 4 columns of TAB.')
  says({ rhythm: 'h' }, 'The rhythm has 1 mark for 4 columns of TAB.')
  says(
    { rhythm: 'q q q z' },
    '“z” is not a length. Use w, h, q, e or s, with a dot or t after it and r before it.',
  )
  says(
    { rhythm: 'h q h q' },
    'Bar 1 does not add up. A note goes on over its end.',
  )
  says(
    { rhythm: 'h q h q', meter: '2/4' },
    'Bar 2 does not add up. A note goes on over its end.',
  )
  for (const meter of ['5', '4/5', '0/4', '4/4/4', 'waltz'])
    says({ meter }, `“${meter}” is not a meter. Write it like 4/4 or 6/8.`)
})

const row = (first) => [
  `e|${first}|`,
  ...[...'BGDAE'].map((s) => s + '|' + '-'.repeat(first.length) + '|'),
]
check('TAB from a website', () => {
  const lines = ['Verse', ...row('-0-2-'), '', 'Chorus x2', ...row('-3-5-')]
  const text = plainTab(lines.join('\n'))
  assert.equal(text.split('\n').filter(Boolean).length, 12)
  // A line is still the line that somebody counts.
  assert.equal(text.split('\n')[9], lines[9])
})

const tab = (lines, more = {}) =>
  build('tab', {
    ...{ tab: lines.join('\n'), each: 'eighth', bpm: 120 },
    ...{ style: 'pick', kind: 'acoustic', ...more },
  })
const struck = (made) =>
  cuesOf(made.value).cues.filter(
    (c) => c.at < made.duration && c.actions?.length,
  )
const simple = row('0-2-3-5')
check('it is played as it is written', async () => {
  const made = await tab(simple, { rhythm: 'q e e rq q' })
  assert.deepEqual(
    struck(made).map((c) => c.at),
    [0, 500, 750, 1500],
  )
  assert.deepEqual(
    struck(made).map((c) => c.actions[0].duration),
    [500, 250, 250, 500],
  )
  assert.equal(made.duration, 2000)
  assert.equal(made.bar, 2000)
  assert.deepEqual(
    made.rhythm.map(({ at, mark }) => at + mark),
    ['0q', '500e', '750e', '1000rq', '1500q'],
  )
})
check('practice rhythm ends at the last column', async () => {
  const made = await tab(simple)
  assert.deepEqual(
    struck(made).map((c) => c.at),
    [0, 250, 500, 750],
  )
  assert.equal(made.duration, 1000)
  assert.equal(made.rhythm, undefined)
})
check('other bars', async () => {
  const waltz = await tab(simple, { rhythm: 'q q q h', meter: '3/4' })
  assert.equal(waltz.bar, 1500)
  // A short final bar has no unwritten rest.
  assert.equal(waltz.duration, 2500)
  assert.equal((await tab(simple, { meter: '6/8' })).bar, 1500)
})
check('it can start with a rest', async () => {
  const made = await tab(simple, { rhythm: 'rq q q e e' })
  const { cues } = cuesOf(made.value)
  assert.equal(cues[0].set.frets.length, 6)
  assert.equal(struck(made)[0].at, 500)
})
check('the rows go on one after the other', async () => {
  const second = simple.map((line) => line.replace(/\d/g, '7'))
  const made = await tab(['Verse', ...simple, 'Chorus x2', ...second])
  const frets = struck(made).map((c) => Math.max(...c.set.frets))
  assert.equal(frets.length, 8)
  assert.ok(!frets.slice(0, 4).includes(7), frets.join())
  assert.deepEqual(frets.slice(4), [7, 7, 7, 7])
})
check('a mistake says where it is', async () => {
  const wrong = ['Verse', ...simple]
  wrong[3] = 'G|--z----|'
  await assert.rejects(tab(wrong), /^Error: Line 4, column 5\. /)
  await assert.rejects(tab(simple.slice(0, 5)), /six strings/)
})

// C, one note after the other, as fingers pick it.
const picked = [
  'e|--------0-------|',
  'B|------1---1-----|',
  'G|----0-------0---|',
  'D|--2-------------|',
  'A|3-------------3-|',
  'E|----------------|',
]
check('notes that ring on', async () => {
  const made = await tab(picked, { ring: true, style: 'fingerstyle' })
  const all = struck(made).flatMap((c) => c.actions)
  assert.ok(all.every((a) => a.duration === undefined))
  // The fingers stay where they are, or the string would stop.
  const { set } = struck(made)[4]
  assert.deepEqual(set.frets, [null, 3, 2, 0, 1, 0])
  const short = await tab(picked, { style: 'fingerstyle' })
  assert.deepEqual(struck(short)[4].set.frets, [
    null,
    null,
    null,
    null,
    null,
    0,
  ])
})
check('a hand lets go of what it cannot reach any more', async () => {
  const far = ['e|----12-|', 'B|-------|', 'G|-------|', 'D|-------|']
  const made = await tab([...far, 'A|--3----|', 'E|1------|'], { ring: true })
  const grips = struck(made).map((c) => c.set.frets.filter((f) => f))
  assert.deepEqual(grips, [[1], [1, 3], [12]])
  // Five notes that no hand holds at once still play.
  const wide = [
    'e|--------4-|',
    'B|------1---|',
    'G|----4-----|',
    'D|--1-------|',
    'A|4---------|',
    'E|--------1-|',
  ]
  assert.equal(struck(await tab(wide, { ring: true })).length, 5)
})
check('a note that ends when it slides, bends or is struck again', () => {
  const { events } = timed(
    [
      { notes: [{ string: 1, fret: 3, slideTo: 5 }] },
      { notes: [{ string: 2, fret: 3 }] },
      { notes: [{ string: 2, fret: 5 }] },
      { notes: [{ string: 3, fret: 0 }] },
    ],
    { each: 'quarter' },
  )
  assert.deepEqual(
    ringing(events, 4).map((e) => e.notes[0].duration),
    [1, 1, 2, 1],
  )
})
check('the TAB editor plays a pinch with independent fingers and a sweep with a pick', async () => {
  const pinch = ['e|0--|', 'B|---|', 'G|0--|', 'D|---|', 'A|---|', 'E|0--|']
  for (const [style, players] of [
    ['fingerstyle', ['thumb', 'index', 'ring']],
    ['hybrid', ['pick', 'middle', 'ring']],
  ]) {
    const hits = struck(await tab(pinch, { style }))[0].actions
    assert.deepEqual(hits.map(a => a.player), players)
    assert.ok(hits[2].velocity > hits[0].velocity && hits[0].velocity > hits[1].velocity)
  }
  const pick = struck(await tab(pinch, { style: 'pick' }))[0].actions
  assert.equal(pick.length, 1)
  assert.equal(pick[0].type, 'strum')
  assert.ok(pick[0].velocities[1] > pick[0].velocities[3])
})
check('changing picking style preserves individual string levels and stops', () => {
  const input = [{ at: 0, actions: [
    { type: 'pluck', string: 6, velocity: 0.48, duration: 1200 },
    { type: 'pluck', string: 3, velocity: 0.29, duration: 250 },
    { type: 'pluck', string: 1, velocity: 0.91, duration: 500 },
  ] }]
  for (const way of ['fingerstyle', 'hybrid'])
    assert.deepEqual(replay(input, way)[0].actions.map(a => a.velocity), [0.48, 0.29, 0.91])
  const sweep = replay(input, 'pick')[0].actions[0]
  assert.deepEqual(sweep.velocities, { 6: 0.48, 3: 0.29, 1: 0.91 })
  assert.deepEqual(sweep.stops, { 6: 1200, 3: 250, 1: 500 })
  assert.deepEqual(replay([{ at: 0, actions: [sweep] }], 'pick')[0].actions[0].velocities,
    sweep.velocities)
})

check('a bend that is let down again', async () => {
  const lick = ['e|-------------|', 'B|--8b10r8--5--|']
  for (const s of 'GDAE') lick.push(s + '|' + '-'.repeat(13) + '|')
  const made = await tab(lick, { rhythm: 'h h' })
  const bends = cuesOf(made.value)
    .cues.filter((c) => c.at < 1000 && c.set?.bends)
    .map((c) => c.set.bends[2] ?? 0)
  assert.deepEqual(bends, [0, 2, 2, 0])
  const moves = cuesOf(made.value).cues.filter(c => c.at < 1000 && c.set?.bends)
  assert.ok(moves[1].at < 400 && moves[2].at - moves[1].at > 200)
  assert.ok(moves[3].at - moves[2].at <= 166)
})

const shown = (list) => list.map(({ name, at, beats }) => [name, at, beats])
check('how long a chord is', () => {
  assert.deepEqual(shown(lengths('G D:2 Em:2 C', 4)), [
    ['G', 0, 4],
    ['D', 4, 2],
    ['Em', 6, 2],
    ['C', 8, 4],
  ])
  // Two bars, a bass note and a chord over the bar line.
  assert.deepEqual(shown(lengths('G:8 | D/F#:1.5 C:4.5 Am:2', 4)), [
    ['G', 0, 8],
    ['D/F#', 8, 1.5],
    ['C', 9.5, 4.5],
    ['Am', 14, 2],
  ])
  assert.deepEqual(shown(lengths('G D', 3)), [
    ['G', 0, 3],
    ['D', 3, 3],
  ])
  const says = (names, message, bar = 4) =>
    assert.throws(() => lengths(names, bar), { message })
  says('G:3 D', 'Bar 1 does not add up. G:3 leaves 1 beat over.')
  says('G D:2', 'Bar 2 does not add up. D:2 leaves 2 beats over.')
  says('G:2 D:2 Em:2.5', 'Bar 2 does not add up. Em:2.5 leaves 1.5 beats over.')
  for (const word of ['G:', 'G:0', 'G:x', 'G:0.3', 'G:2:1'])
    says(word, `“${word}” is not a length. Write G:2 for two beats.`)
})
check('lengths on a sheet', () => {
  assert.deepEqual(chordsIn('[G:2]one [D:2]two'), ['G:2', 'D:2'])
  assert.deepEqual(chordsIn('G:2  D:2\none  two'), ['G:2', 'D:2'])
  const [{ parts }] = readSheet('[G:2]one [D:2]two')
  assert.deepEqual(
    parts.map(({ chord, beats, text }) => [chord, beats, text]),
    [
      ['G', '2', 'one '],
      ['D', '2', 'two'],
    ],
  )
})
const strummed = (chords, more = {}) =>
  build('chords', {
    ...{ chords, bpm: 120, style: 'pick', kind: 'acoustic', ...more },
  })
const times = (made) => struck(made).map((c) => c.at)
const grips = (made) =>
  cuesOf(made.value)
    .cues.filter((c) => c.set && c.at < made.duration)
    .map((c) => [c.at, c.caption])
check('a strumming pattern', async () => {
  const strum = 'D - D U - U D U',
    bar = [0, 500, 750, 1250, 1500, 1750]
  for (const style of ['pick', 'hybrid', 'fingerstyle']) {
    const made = await strummed('G C', { strum, style })
    assert.deepEqual(times(made), [...bar, ...bar.map((t) => t + 2000)], style)
    assert.ok(
      struck(made).every((c) => c.actions[0].type === 'strum'),
      style,
    )
    assert.deepEqual(
      struck(made)
        .slice(0, 3)
        .map((c) => c.actions[0].direction),
      ['down', 'down', 'up'],
    )
    assert.equal(made.duration, 4000)
  }
  // It goes on when the chord changes, and the hand changes at the next stroke.
  const half = await strummed('G:2 C:2', { strum })
  assert.deepEqual(times(half), bar)
  assert.deepEqual(grips(half), [
    [0, 'G'],
    [1250, 'C'],
  ])
  assert.equal(half.duration, 2000)
})
check('a strumming pattern that starts with a rest', async () => {
  const made = await strummed('G C', { strum: '- D - D - D - D' })
  assert.deepEqual(times(made).slice(0, 2), [250, 750])
  assert.deepEqual(grips(made), [
    [0, 'G'],
    [2250, 'C'],
  ])
  // A chord that nobody strikes is still held.
  const quiet = await strummed('G:2 C:2', { strum: 'D D D D - - - -' })
  assert.deepEqual(grips(quiet), [
    [0, 'G'],
    [1000, 'C'],
  ])
})
check('a pattern that does not fit is said', async () => {
  const says = (more, message) =>
    assert.rejects(strummed('G C', more), { message })
  await says(
    { strum: 'D - D' },
    'The strumming pattern has 3 eighths. A bar of 4/4 has 8.',
  )
  await says(
    { strum: 'D' },
    'The strumming pattern has 1 eighth. A bar of 4/4 has 8.',
  )
  await says(
    { strum: 'D - D U - U D U', meter: '3/4' },
    'The strumming pattern has 8 eighths. A bar of 3/4 has 6.',
  )
  await says(
    { strum: 'D - D x - U D U' },
    '“x” is not a stroke. Use D for down, U for up and - for a rest.',
  )
  await says(
    { strum: '- - - - - - - -' },
    'Give the strumming pattern at least one stroke.',
  )
})
check('the pattern of the page in other bars', async () => {
  for (const style of ['pick', 'hybrid', 'fingerstyle'])
    for (const meter of ['3/4', '6/8']) {
      const made = await strummed('G C', { meter, style })
      assert.equal(made.bar, 1500)
      assert.equal(made.duration, 3000)
      assert.ok(times(made).every((t) => t % 250 === 0))
      // The bass comes first, with every chord.
      for (const [at, string] of [
        [0, 6],
        [1500, 5],
      ]) {
        const [a] = struck(made).find((c) => c.at === at).actions
        assert.deepEqual(a.strings ?? [a.string], [string], style + meter)
      }
    }
  const half = await strummed('G:2 C:2 D')
  assert.deepEqual(grips(half), [
    [0, 'G'],
    [1000, 'C'],
    [2000, 'D'],
  ])
  const [a] = struck(half).find((c) => c.at === 1000).actions
  assert.equal(a.string, 5)
  // Every bar there is has a pattern.
  for (const meter of ['2/4', '5/4', '7/8', '9/8', '12/8', '2/2'])
    await strummed('G C', { meter })
})
check('a sheet goes along with the chords that sound', () => {
  const sounding = (...names) => names.map((name) => ({ name }))
  const sheet = '[Bb]one [Gm:2]two [F/A:2]three'
  assert.equal(follows(sheet, sounding('B♭', 'Gm', 'F/A')), true)
  assert.equal(follows(sheet, sounding('B♭', 'G', 'F/A')), false)
  assert.equal(follows(sheet, sounding('B♭', 'Gm')), false)
  assert.equal(follows('no chords', []), false)
  // One chord has more than one name.
  assert.equal(follows('[A#]a [CM7]b', sounding('B♭', 'Cmaj7')), true)
})

for (const [name, run] of checks) {
  await run()
  if (process.env.SHOW) console.log('ok', name)
}
console.log(`PASS ${checks.length} checks of rhythm`)
process.exit()
