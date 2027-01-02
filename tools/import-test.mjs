import assert from 'node:assert/strict'
import { parseTextTab, resolveMusic } from '../sdk/guitar.js'
import {
  importMusic,
  strictMusic,
  checkBudget,
  suggestPosition,
  sheetTiming,
} from '../site/import-music.js'

const compile = (music) => {
  const result = resolveMusic(music)
  assert.ok(result.ok, JSON.stringify(result.issues))
  return result.arrangement
}
const close = (a, b) =>
  assert.ok(Math.abs(a - b) <= 0.5, JSON.stringify([a, b]))
const tab = (top, low = '-') =>
  [...'eBGDAE']
    .map(
      (s, i) =>
        s +
        '|' +
        (i === 0
          ? top
          : i === 5
            ? low.padEnd(top.length, '-')
            : '-'.repeat(top.length)) +
        '|',
    )
    .join('\n')
const simple = tab('0--2-3--')
const read = (text) => importMusic(text, parseTextTab)
const imported = read(
  'Title: Audit\n80 BPM\nCapo: 2nd fret\nStyle: fingerpicking\n' + simple,
)
assert.deepEqual(imported.info.estimated, ['rhythm'])
assert.equal(imported.data.title, 'Audit')
assert.equal(imported.data.music.capo, 2)
assert.equal(imported.data.music.style, 'fingerstyle')
assert.deepEqual(
  compile(imported.data.music).events.map((e) => e.at),
  [0, 375, 750],
)
const triple = read('Tempo: 60\nTime: 3/4\nRhythm: rq et et et rq\n' + simple)
assert.deepEqual(triple.info.estimated, [])
const d = compile(triple.data.music)
assert.equal(d.duration, 3000)
d.events.forEach((e, i) => close(e.at, 1000 + (i * 1000) / 3))
const weighted = read(
  'BPM = 100\nTime signature: 4/4\n' +
    [...'eBGDAE']
      .map(
        (s, i) =>
          s + '|' + (i ? '--------|--------' : '0-0---0-|0-0---0-') + '|',
      )
      .join('\n'),
)
assert.deepEqual(
  compile(weighted.data.music).events.map((e) => e.at),
  [0, 600, 1800, 2400, 3000, 4200],
)
assert.deepEqual(
  read('Tuning: Drop D\n' + simple.replace('E|', 'D|')).data.music.tuning,
  [38, 45, 50, 55, 59, 64],
)
const chords = read('[Verse] x2\nC G | Am F |\n[Bridge]\nDm   G\nwords below')
const mixed = read('BPM: 80\n[Verse]\nC:2 G:2\n[Verse]\nAm F')
assert.deepEqual(mixed.info.bySection, { 0: [], 1: ['rhythm'] })
assert.equal(
  sheetTiming('[Am]some [G/B]words\nC G', '2 2 2 2'),
  '[Am:2]some [G/B:2]words\nC:2 G:2',
)
assert.throws(() => sheetTiming('C G Am F', '2 2'), /duration/)
assert.deepEqual(
  compile(chords.data.music).events.map((e) => e.input.chord),
  ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'G'],
)
assert.deepEqual(
  compile(chords.data.music)
    .events.slice(0, 4)
    .map((e) => e.at),
  [0, 1200, 2400, 3600],
)
const technique = compile(read(tab('3h5p3-3/5-5b7-5~-x-')).data.music)
assert.equal(technique.events[1].notes[0].technique, 'hammer')
assert.equal(technique.events[2].notes[0].technique, 'pull')
assert.equal(technique.events[3].notes[0].slideTo, 5)
assert.equal(technique.events[4].notes[0].bend, 2)
assert.equal(technique.events[5].notes[0].vibrato, true)
assert.equal(technique.events[6].notes[0].technique, 'dead')
assert.throws(() => read(simple.replace('2', '?')), /column/)
assert.throws(() => read('BPM: 80\nBPM: 120\n' + simple), /Conflicting/)
assert.throws(() => read('Capo: unknown\n' + simple), /capo/)
assert.throws(
  () =>
    checkBudget({
      kind: 'song',
      sections: [
        { repeat: 1000, music: { kind: 'events', events: Array(50).fill({}) } },
      ],
    }),
  /shorter/,
)
assert.throws(() => checkBudget(JSON.parse('{"__proto__":{}}')), /Invalid/)
const conflict = {
  kind: 'song',
  correct: true,
  sections: [
    {
      name: 'test',
      id: 's',
      repeat: 2,
      music: {
        kind: 'events',
        correct: true,
        events: [
          {
            id: 'a',
            notes: [
              { string: 1, fret: 0 },
              { string: 1, fret: 3 },
            ],
          },
        ],
      },
    },
  ],
}
let candidate = strictMusic(conflict)
for (let i = 0; i < 2; i++) {
  const r = resolveMusic(candidate)
  assert.equal(r.ok, false)
  const next = suggestPosition(candidate, r.issues[0])
  assert.equal(next.decision.event, 's/' + i + '/a')
  candidate = next.music
}
assert.equal(compile(candidate).events.length, 2)
assert.equal(conflict.sections[0].music.events[0].notes[0].string, 1)
console.log(
  'PASS TAB, chords, corrections and budgets',
)

// Check the evaluator with independently specified expectations and controlled
// defects. These public examples never count as a private evaluation.
const { audit } = await import('./import-audit.mjs')
const one = {
  text: 'Tempo: 120\nRhythm: q\n' + tab('0---'),
  estimated: [],
  interpretations: [
    [{ at: 0, duration: 500, notes: [{ string: 1, fret: 0, midi: 64 }] }],
  ],
}
const controls = Array.from({ length: 5 }, () => structuredClone(one))
controls[1].interpretations[0][0].notes[0].string = 2
controls[2].interpretations[0][0].duration = 501
controls[3].interpretations[0][0].notes[0].vibrato = true
controls[4].estimated.push('tempo')
assert.deepEqual(await audit(controls), {
  cases: 5,
  parsed: 5,
  resolved: 5,
  matched: 1,
  pitchAndPosition: 4,
  rhythm: 4,
  technique: 4,
  warnings: 4,
  explicitCases: 4,
  explicitMaxErrorMs: 1,
})
console.log('PASS independent pitch, rhythm, technique and warning controls')
