// A lesson as a file: what the page writes, what an agent writes, and what the README tells
// it. Everything survives the way into the page and back. Looks at the built site in dist/.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The page asks for its clips over the web, and here they are files.
globalThis.fetch = async (url) => new Response(await readFile(new URL(url)))
const page = await import('../dist/pieces.js')
const { content, emptyLesson, emptyTab, fromFile, named, toFile, variation, versionTitle } =
  await import('../dist/lesson-file.js')
const { arpeggios, scales } = await import('../dist/practice.js')
const { roots } = await import('../dist/scores.js')
const { choicesOf, refinger, withChoices } =
  await import('../dist/fingering.js')
const { parseTextTab, planFingerings: plan } =
  await import('../dist/sdk/guitar.js')
const { bentBack, plainTab } = await import('../dist/rhythm.js')
const { known } = await import('../dist/harmony.js')
const format = JSON.parse(readFileSync('dist/format.json', 'utf8'))
const readme = readFileSync('starter/lessons/README.md', 'utf8')

const checks = []
const check = (name, run) => checks.push([name, run])
const plays = async (piece) => {
  const { key, fields, style, kind, shapes, value } = piece
  if (value) return page.cuesOf(value).cues
  const made = await page.build(key, {
    ...page.defaults,
    ...fields,
    ...{ style, kind, shapes },
  })
  return page.cuesOf(made.value).cues
}
/** The same item, with whatever it did not say said out loud. */
const spelled = (item) => {
  const { way, guitar } = toFile(fromFile(item))
  return { way, guitar, ...item }
}

/* ---------------------------------------------- everything the README shows */

const blocks = [...readme.matchAll(/```json\n([^]*?)```/g)].map(([, text]) =>
  JSON.parse(text),
)
const shown = blocks.filter((b) => !b.edits).flatMap((b) => b.items ?? [b])
for (const command of blocks.filter((b) => b.edits)) {
  check('the assistant can adapt the documented item', async () => {
    const { editPerformance } = await import('../dist/sdk/guitar.js')
    const item = shown.find((x) => x.id === (command.pieceId ?? command.itemId))
    const copy = { ...editPerformance(item, command.edits), ...command.saveAs }
    assert.notEqual(copy.id, item.id)
    assert.equal(copy.music.events[0].velocity, 0.4)
    assert.equal(item.music.kind, 'scale')
    assert.ok((await plays(fromFile(copy))).length)
  })
}
// Each row of the table says in JSON what a piece of that kind has.
const rows = [...readme.matchAll(/^\| `"play": "([a-z]+)"` +\|(.*)$/gm)].map(
  ([, play, rest]) => ({
    ...shown.find((x) => x.play === play),
    play,
    ...JSON.parse(
      `{${[...rest.matchAll(/`("[a-z]+": [^`]+)`/g)].map(([, x]) => x)}}`,
    ),
  }),
)
check('only an untouched blank lesson is an automatic save target', () => {
  const blank = { play: 'notes', draft: true, frets: Array(6).fill(null) }
  assert.ok(emptyLesson(toFile(fromFile(blank))))
  for (const change of [
    { draft: false }, { frets: [] }, { frets: [0, null, null, null, null, null] },
    { notes: 'Keep me' }, { cues: {} }, { sheet: ['Keep me'] },
  ]) assert.ok(!emptyLesson({ ...blank, ...change }))
})

check('older blank TABs can be filled explicitly without making them automatic save targets', () => {
  const frets = Array(6).fill(null)
  for (const pose of [{ frets }, { cues: { frets, camera: { range: [0, 5] } } }]) {
    const item = toFile(fromFile({ play: 'notes', ...pose, variationOf: 'root' }))
    assert.ok(emptyTab(item))
    assert.ok(!emptyLesson(item))
    assert.ok(emptyLesson({ ...item, draft: true }))
    assert.ok(!emptyTab({ ...item, notes: 'Keep this' }))
    assert.ok(!emptyTab({ ...item, sheet: ['Verse'] }))
    assert.ok(!emptyTab({ ...item, music: { kind: 'scale' } }))
  }
  for (const cues of [[], {}, { frets: [0, null, null, null, null, null] },
    { frets, actions: [{ type: 'pluck', string: 1 }] }])
    assert.ok(!emptyTab({ play: 'notes', cues }))
})

check('older numbered versions keep their saved titles and numbering', () => {
  const root = { id: 'scale', title: 'Major scale' }
  const old = { id: 'slow', variationOf: root.id, title: 'Major scale · Variation 1' }
  assert.equal(versionTitle(old.title), 'Major scale · Version 1')
  assert.equal(versionTitle('Slower ending'), 'Slower ending')
  const next = variation([root, old], old, {})
  assert.equal(next.title, 'Major scale · Version 2')
  assert.equal(next.variationOf, root.id)
  assert.equal(old.title, 'Major scale · Variation 1')
})

check('the README names every kind of piece', () => {
  assert.ok(shown.length > 3)
  assert.deepEqual(
    rows.map((x) => x.play).sort(),
    Object.keys(format.plays)
      .filter((play) => play !== 'notes')
      .sort(),
  )
})
for (const item of [...shown, ...rows])
  check(`README: ${item.play} ${item.title ?? ''}`, async () => {
    assert.ok((await plays(fromFile(item))).length)
    const { id, bpm, ...back } = toFile(fromFile(item))
    const { id: expectedId, bpm: asked, ...said } = spelled(item)
    assert.equal(id, expectedId)
    assert.deepEqual(back, said)
    if (asked) assert.equal(bpm, asked)
    const known = [
      ...format.common,
      ...format.plays[item.play].needs,
      ...format.plays[item.play].takes,
    ]
    for (const field of Object.keys(item))
      assert.ok(known.includes(field), field + ' is not in format.json')
  })
check('every song, technique and quality of the README is there', () => {
  for (const id of [
    ...page.songs.map((s) => s.id),
    ...Object.keys(page.techniques),
    ...page.qualities.map(([q]) => q).filter(Boolean),
  ])
    assert.ok(readme.includes('`' + id + '`') || readme.includes(`"${id}"`), id)
})

/* ------------------------------------------------------ nothing gets dropped */

const tab = ['e|-0-|', 'B|---|', 'G|---|', 'D|---|', 'A|---|', 'E|---|']
check('a field that this page does not know stays', () => {
  const item = { play: 'tab', tab, mood: 'slow', capo: { fret: 2 } }
  const back = toFile(fromFile(item))
  assert.equal(back.mood, 'slow')
  assert.deepEqual(back.capo, { fret: 2 })
  // Nor one that belongs to another kind of piece.
  assert.equal(toFile(fromFile({ play: 'tab', tab, root: 'A' })).root, 'A')
  assert.equal(
    toFile(fromFile({ play: 'song', song: 'romance', bpm: 60 })).bpm,
    60,
  )
})
check('a piece that this page does not know stays whole', () => {
  for (const item of [
    { play: 'drums', beat: [1, 2] },
    { play: 'song', song: 'nobody-knows' },
    { play: 'technique', technique: 'Teeth' },
    { words: 'no play at all' },
  ]) {
    assert.deepEqual(toFile(fromFile({ id: 'a', ...item })), {
      id: 'a',
      ...item,
    })
    const piece = fromFile({ id: 'a', ...item })
    piece.title = 'Mine'
    assert.deepEqual(toFile(piece), { id: 'a', ...item, title: 'Mine' })
  }
})
check('what makes no sense does not stop the page', () => {
  for (const item of [
    { play: 'tab', tab: 5 },
    { play: 'chords', sheet: 7, notes: 8 },
    { play: 'tab', tab, show: 'tab', layers: 'none', title: 9 },
    { play: 'chords', chords: ['G', 'D'] },
  ]) {
    const piece = fromFile(item)
    page.titleOf(piece)
    toFile(piece)
  }
})
check('what is on the sheet, in the words of a file', () => {
  const chords = ['G', 'C']
  for (const [item, view, show] of [
    [{ play: 'tab', tab }, 'tab', undefined],
    [{ play: 'chords', chords }, 'chords', undefined],
    [{ play: 'chords', chords, show: ['tab'] }, 'tab', ['tab']],
    [{ play: 'tab', tab, show: 'chords' }, 'chords', ['chords']],
    [
      { play: 'tab', tab, show: ['tab', 'fingers'] },
      ...['tab', ['tab', 'fingers']],
    ],
    // Lessons from the time when several of them could be on.
    [{ play: 'tab', tab, show: ['tab', 'notes'] }, 'tab', ['tab']],
    [{ play: 'tab', tab, show: ['sheet'] }, 'chords', ['chords']],
    [{ play: 'tab', tab, show: ['notes'] }, 'notes', ['notes']],
    [
      { play: 'chords', chords, show: ['tab', 'chords', 'notes'] },
      ...['chords', undefined],
    ],
  ]) {
    const piece = fromFile(item)
    assert.equal(page.viewOf(piece), view, JSON.stringify(item))
    assert.deepEqual(toFile(piece).show, show, JSON.stringify(item))
  }
})
check('a way or a guitar that nobody knows is an ordinary one', () => {
  const piece = fromFile({ play: 'tab', tab, way: 'slide', guitar: 'banjo' })
  assert.deepEqual([piece.style, piece.kind], ['pick', 'acoustic'])
})
check('a root with a sharp is the flat that the page writes', async () => {
  const piece = fromFile({ play: 'scale', root: 'F#', type: 'minor' })
  assert.equal(piece.fields.root, 'Gb')
  assert.ok((await plays(piece)).length)
})
check(
  'frets and chords can also be a list, or stand close together',
  async () => {
    const strum = { play: 'strum', strings: 'D U' }
    const [a, b, c] = await Promise.all(
      ['x 3 2 0 1 0', 'x32010', [null, 3, 2, 0, 1, 0]].map((frets) =>
        plays(fromFile({ ...strum, frets })),
      ),
    )
    assert.deepEqual([b, c], [a, a])
    assert.equal(
      fromFile({ play: 'chords', chords: ['G', 'D'] }).fields.chords,
      'G D',
    )
  },
)
check('a song without a way is played the way it was written', () => {
  assert.equal(fromFile({ play: 'song', song: 'romance' }).style, 'fingerstyle')
  assert.equal(fromFile({ play: 'song', song: 'twang' }).style, 'hybrid')
  assert.equal(
    fromFile({ play: 'song', song: 'twang', way: 'pick' }).style,
    'pick',
  )
})
check('the page writes the same thing twice', () => {
  for (const item of [...shown, ...rows]) {
    const once = toFile(fromFile(item))
    assert.deepEqual(toFile(fromFile(once)), once)
  }
})

/* ------------------------------------- what `start.py check` says about them */

const cases = JSON.parse(readFileSync('tools/lesson-cases.json', 'utf8'))
const inside = ({ piece, lesson }) =>
  piece ? [piece] : (lesson?.items ?? []).filter((x) => x?.play)
const right = cases.filter((c) => !c.says.length).flatMap(inside)
const python = process.platform === 'win32' ? 'python' : 'python3'
/** The lines that the check says about these pieces, as [number, line]. */
function checked(items) {
  const folder = mkdtempSync(join(tmpdir(), 'fretroom-check-'))
  try {
    writeFileSync(
      join(folder, 'x.json'),
      JSON.stringify({ name: 'X', items: items }),
    )
    const more = ['--page', 'dist', '--lessons', folder]
    const { stdout, stderr } = spawnSync(
      python,
      ['starter/start.py', 'check', ...more],
      { encoding: 'utf8' },
    )
    assert.equal(stderr, '')
    return [
      ...stdout.matchAll(/^x\.json, piece (\d+)(?: “[^”]*”)?: (.*)$/gm),
    ].map(([, n, line]) => [+n, line])
  } finally {
    rmSync(folder, { recursive: true })
  }
}
check('the page plays whatever the check finds right', async () => {
  assert.ok(right.length > 20)
  for (const item of right)
    assert.ok((await plays(fromFile(item))).length, JSON.stringify(item))
})
check('an x in a chord is a string that stays silent', async () => {
  const item = cases.find((c) => c.name === 'dead notes').piece
  const { fields, style, kind } = fromFile(item)
  const made = await page.build('tab', {
    ...{ ...page.defaults, ...fields, style, kind },
  })
  assert.deepEqual(made.value[0].actions, [
    { ...made.value[0].actions[0], type: 'pluck', string: 4 },
  ])
  // It still stands on the sheet.
  assert.deepEqual(made.muted, [
    { at: 0, string: 2 },
    { at: 0, string: 3 },
  ])
})
check('a chord of nothing but x is one dead stroke', async () => {
  const item = cases.find((c) => c.name === 'nothing but dead notes').piece
  const { fields, kind } = fromFile(item)
  for (const style of Object.keys(page.ways)) {
    const made = await page.build('tab', {
      ...{ ...page.defaults, ...fields, style, kind },
    })
    const struck = made.value.flatMap((c) => c.actions ?? [])
    assert.deepEqual(
      struck.map((a) => [a.type, a.string]),
      [
        ['dead', 3],
        ['dead', 3],
      ],
    )
    assert.equal(made.muted.length, 4)
  }
})
check('a hammer-on while another string is struck', async () => {
  const item = cases.find((c) => /over a bass/.test(c.name)).piece
  for (const way of ['pick', 'hybrid', 'fingers']) {
    const cues = await plays(fromFile({ ...item, way }))
    const at = (type) =>
      cues.filter((c) => c.actions?.some((a) => a.type === type))
    for (const type of ['hammer', 'pull']) {
      const [{ actions }] = at(type)
      assert.deepEqual(
        actions.map((a) => [a.type, a.string]).sort(),
        [
          ['pluck', 6],
          [type, 1],
        ].sort(),
      )
    }
  }
})
check('the page does not play what the check finds wrong', async () => {
  for (const { name, piece, plays: still } of cases) {
    if (!piece || right.includes(piece)) continue
    const played = fromFile(piece).raw
      ? false
      : await plays(fromFile(piece)).then(
          () => true,
          () => false,
        )
    assert.equal(played, !!still, name)
  }
})
check('the check finds nothing wrong with what the page writes', () => {
  const all = [...shown, ...rows, ...right]
  assert.deepEqual(
    // A fixture can appear in the table and again in a file example. Give
    // these independent copies distinct IDs inside this synthetic lesson.
    checked([...all, ...all.map((x) => toFile(fromFile(x)))].map((x,i) =>
      x.id ? {...x,id:x.id+'-'+i} : x
    )),
    [],
  )
})
check('both count the same columns', () => {
  const tabs = [...shown, ...rows, ...right].filter(
    (x) => x.play === 'tab' && /\d/.test([x.tab].flat().join('')),
  )
  const count = ({ tab }) => {
    const text = [tab].flat().join('\n')
    return parseTextTab(bentBack(plainTab(text)).text).length
  }
  assert.ok(tabs.length > 10)
  // It says how many there are when the rhythm has another number.
  assert.deepEqual(
    checked(tabs.map((x) => ({ ...x, meter: '4/4', rhythm: 'q '.repeat(99) }))),
    tabs.map((x, i) => [
      i + 1,
      `The rhythm has 99 marks for ${count(x)} column${count(x) === 1 ? '' : 's'} of TAB.`,
    ]),
  )
})

/* ------------------------------------------------------- which piece is which */

const lick = (id, frets) => ({
  ...(id && { id }),
  ...{ play: 'tab', title: 'Lick', tab: [frets, ...tab.slice(1)] },
})
check('a piece without an id is the one that it was', () => {
  const versions = [{ by: 'page', items: [lick('item-abc', 'e|-1-|')] }]
  assert.equal(named([lick(undefined, 'e|-2-|')], versions)[0].id, 'item-abc')
  // The same music comes before the same title.
  const two = [
    {
      by: 'other',
      items: [lick('item-a', 'e|-1-|'), lick('item-b', 'e|-2-|')],
    },
  ]
  assert.deepEqual(
    named([lick(undefined, 'e|-2-|'), lick(undefined, 'e|-3-|')], two).map(
      (x) => x.id,
    ),
    ['item-b', 'item-a'],
  )
  // The newest version counts.
  assert.equal(
    named(
      [lick(undefined, 'e|-9-|')],
      [
        { by: 'page', items: [lick('old', 'e|-1-|')] },
        { by: 'page', items: [lick('new', 'e|-1-|')] },
      ],
    )[0].id,
    'new',
  )
})
check('no two pieces have the same id', () => {
  const items = named([lick('a', 'e|-1-|'), lick('a', 'e|-2-|'), lick()])
  assert.equal(new Set(items.map((x) => x.id)).size, 3)
  assert.equal(items[0].id, 'a')
  // An id that a piece had once is not given to another one.
  const versions = [{ by: 'page', items: [{ id: 'item-1', play: 'scale' }] }]
  assert.notEqual(named([{ play: 'chord' }], versions)[0].id, 'item-1')
  // And it is the same one each time that the file is read.
  assert.deepEqual(named([lick(), lick()]), named([lick(), lick()]))
})
check('the same music is the same, however it is written down', () => {
  const lines = lick('a', 'e|-1-|')
  const text = {
    title: 'Lick',
    tab: lines.tab.join('\n'),
    play: 'tab',
    id: 'b',
  }
  assert.equal(content(lines), content(text))
  assert.equal(content(lines), content({ ...lines, way: 'pick' }))
  assert.notEqual(content(lines), content({ ...lines, way: 'hybrid' }))
  assert.notEqual(content(lines), content({ ...lines, title: 'Other' }))
})

/* ------------------------------------------------------------- format.json */

check('format.json says what the page knows', () => {
  const { plays, values } = format
  assert.equal(format.version, 1)
  assert.deepEqual(
    values.song,
    page.songs.map((s) => s.id),
  )
  assert.deepEqual(values.technique, Object.keys(page.techniques))
  assert.deepEqual(
    values.quality,
    page.qualities.map(([q]) => q),
  )
  assert.deepEqual(values.show.slice(0, 3), ['tab', 'chords', 'fingers'])
  assert.deepEqual(values.root, [...roots, ...['C#', 'D#', 'F#', 'G#', 'A#']])
  assert.deepEqual(values.pattern, Object.keys(page.patterns))
  assert.deepEqual(format.shapes, Object.keys(known))
  assert.deepEqual(values['type.scale'].sort(), Object.keys(scales).sort())
  assert.deepEqual(
    values['type.arpeggio'].sort(),
    Object.keys(arpeggios).sort(),
  )
  for (const play of Object.keys(plays))
    for (const field of [...plays[play].needs, ...plays[play].takes])
      assert.ok(!format.common.includes(field), play + ' ' + field)
  // Whatever stands in it is read, and not only put aside.
  for (const [play, { needs, takes }] of Object.entries(plays)) {
    const item = Object.fromEntries(
      [...needs, ...takes].map((name) => [
        name,
        (values[name + '.' + play] ?? values[name])?.[0] ??
          { bpm: 90, cues: [{ at: 0 }], frets: [0, 2, 2, 0, 0, 0] }[name] ??
          'G',
      ]),
    )
    const { rest, raw } = fromFile({ play, ...item })
    assert.deepEqual([rest, raw], [undefined, undefined], play)
  }
})

/* ------------------------------------------------- fingers somebody has chosen */

const onB = (notes, more) =>
  fromFile({
    ...{ play: 'tab', title: 'Lick', bpm: 90, each: 'eighth', way: 'pick' },
    tab: [...'eBGDAE'].map(
      (s) => s + '|' + (s === 'B' ? notes : '-'.repeat(notes.length)) + '|',
    ),
    ...more,
  })
// The notes as somebody hears them, with the fingers of the left hand.
const heard = (cues) =>
  cues
    .filter((c) => c.actions?.length)
    .map(({ at, set, actions: [{ string: s }] }) => ({
      ...{ at, fret: set.frets[6 - s], finger: set.fingers[s] },
    }))
const hand = { duration: 8 * 333, instrument: 'acoustic', plan }
// Another finger than the usual one on the note in this column.
function chosenAt(cues, column, chosen) {
  const index = cues.indexOf(cues.filter((c) => c.actions?.length)[column - 1]),
    was = cues[index].set.fingers[2]
  for (const finger of [4, 3, 2, 1]) {
    const wish = { index, strings: [2], finger, everywhere: false, chosen }
    const made = finger !== was && refinger(cues, { ...hand, ...wish })
    if (made) return { ...made, finger }
  }
  assert.fail('No other finger is possible')
}
check('chosen fingers survive in a file', async () => {
  const cues = await plays(onB('5-6-8-6-5-3-5-6'))
  const one = chosenAt(cues, 5),
    two = chosenAt(one.cues, 3, one.chosen)
  const choices = choicesOf(two.cues, two.chosen)
  assert.deepEqual(choices, [
    { column: 3, string: 2, fret: 8, finger: two.finger },
    { column: 5, string: 2, fret: 5, finger: one.finger },
  ])
  const file = toFile({ ...onB('5-6-8-6-5-3-5-6'), fingers: choices })
  assert.deepEqual(file.fingers, choices)
  assert.equal(file.cues, undefined)
  const back = fromFile(JSON.parse(JSON.stringify(file)))
  assert.deepEqual(
    withChoices(await plays(back), back.fingers, hand).cues,
    two.cues,
  )
  // At another tempo they are all there.
  const slow = withChoices(
    await plays(onB('5-6-8-6-5-3-5-6', { bpm: 60 })),
    choices,
    { ...hand, duration: 4000 },
  )
  assert.deepEqual(choicesOf(slow.cues, slow.chosen), choices)
  assert.equal(heard(slow.cues)[2].finger, two.finger)
  // A note that moves takes only its own finger along.
  const moved = withChoices(await plays(onB('5-6-8-6-7-3-5-6')), choices, hand)
  assert.deepEqual(choicesOf(moved.cues, moved.chosen), [choices[0]])
  // With a note before them, nothing lands on another note.
  const later = withChoices(
    await plays(onB('10-5-6-8-6-5-3-5-6')),
    choices,
    hand,
  )
  for (const c of choicesOf(later.cues, later.chosen))
    assert.equal(heard(later.cues)[c.column - 1].fret, c.fret)
  assert.deepEqual(later.chosen, {})
})
check(
  'a chord takes what stands on its first stroke, also a bass note',
  async () => {
    const easy = shown.find((x) => x.fingers && x.play === 'chords')
    const cues = await plays(fromFile(easy))
    assert.equal(cues.find((c) => c.actions).actions.length, 1)
    const duration = cues.at(-1).at,
      made = withChoices(cues, easy.fingers, { ...hand, duration })
    assert.deepEqual(made.cues[0].set.fingers, { 6: 3, 5: 2, 1: 4 })
  },
)
check('a chosen finger in a chord, and one over several strings', async () => {
  const cues = await plays(
    fromFile({ play: 'chords', chords: 'Am C', bpm: 60, way: 'fingers' }),
  )
  const duration = 8000,
    wish = { index: 0, strings: [4, 3], finger: 3 }
  const barre = refinger(cues, { ...hand, ...wish, duration })
  assert.ok(barre, 'Am with one finger over two strings')
  const choices = choicesOf(barre.cues, barre.chosen, duration)
  // Each stands where its string is first struck, and once.
  assert.deepEqual(choices.map((c) => [c.string, c.fret, c.finger]).sort(), [
    [3, 2, 3],
    [4, 2, 3],
  ])
  assert.deepEqual(
    withChoices(cues, choices, { ...hand, duration }).cues,
    barre.cues,
  )
})
check('a choice that makes no sense is left out', async () => {
  const cues = await plays(onB('5-6-8-6-5-3-5-6'))
  const odd = [
    ...[null, 7, {}, { column: 3, string: 2, fret: 8, finger: 9 }],
    ...[
      { column: 0, string: 2, fret: 5, finger: 1 },
      { column: 99, string: 2, fret: 5, finger: 1 },
      { column: 1, string: 7, fret: 5, finger: 1 },
    ],
  ]
  const made = withChoices(cues, odd, hand)
  assert.deepEqual(made, { cues, chosen: {} })
})
check('raw code turns a piece into cues, and an old one still opens', () => {
  const cues = [
    { at: 0, set: { frets: [null, 3, 2, 0, 1, 0] }, actions: [] },
    { at: 500 },
  ]
  const old = fromFile({ ...toFile(onB('5-6')), cues })
  assert.deepEqual([old.key, old.value], ['tab', cues])
  const { play, tab, bpm, ...file } = toFile(old)
  assert.deepEqual(
    [play, tab, bpm, file.cues],
    ['cues', undefined, undefined, cues],
  )
  assert.equal(file.title, 'Lick')
  assert.equal(fromFile({ play, ...file }).value.length, 2)
  const song = toFile({
    ...fromFile({ play: 'song', song: 'whiskey' }),
    value: cues,
  })
  assert.deepEqual([song.play, song.song], ['cues', undefined])
  // Notes that somebody has tapped into a chord are not code.
  const pose = { frets: [null, 3, 2, 0, 1, 3], labels: 'note', root: 'C' }
  const chord = fromFile({ play: 'chord', root: 'C', quality: 'major' })
  assert.equal(toFile({ ...chord, value: pose }).play, 'chord')
})

for (const [name, run] of checks) {
  await run()
  if (process.env.SHOW) console.log('ok', name)
}
console.log(`PASS ${checks.length} checks of lessons as files`)
process.exit()
