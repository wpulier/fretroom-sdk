// Synthetic controls for the evaluator. Never persist these as evidence.
import { template, problems } from './realism-release.mjs'
import { dimensions, comparisons } from './audio-evidence.mjs'
import { flash } from './wood-flash.mjs'
import assert from 'node:assert/strict'
const hash = (i) => i.toString(16).padStart(64, '0')
const id = hash(9),
  empty = template(id)
assert.ok(problems(empty, id).length > 12)
const ok = structuredClone(empty)
Object.assign(ok, {
  original: hash(1),
  current: hash(2),
  best: hash(2),
  independentEvaluator: 'third',
  unfamiliarExercises: 'log',
  cameraSweep: 'log',
  hourlyReviewLog: 'log',
  failedCasesArchived: 'log',
  noSongOverrides: true,
})
Object.assign(ok.imports, {
  frozenCandidate:id, collectionHash:hash(47), independentReport:'private', unseenUntilFrozen:true,
  cases:100, parsed:95, pitchAndPosition:95, rhythm:95, technique:95, physical:95, warnings:95,
  matched:95, resolved:95, explicitCases:40,
  explicitMaxErrorMs:.5, unapprovedChanges:0, missing:0, duplicates:0, regressions:0,
  roundTripExact:true, syncReport:'log',
})
ok.covers.forEach((c, i) => {
  Object.assign(c.liveTiming, {
    rate: 1,
    hidden: false,
    durationMs: 150000,
    scoreMs: 150000,
    audioMs: 150003,
    wallMs: 150016,
    maxDriftMs: 22,
    maxPictureErrorMs: 30,
    expectedAttacks: 900,
    playedAttacks: 900,
    late: 0,
    repeated: 0,
    missed: 0,
  })
  for (const k of Object.keys(c)) if (c[k] === null) c[k] = true
  for (const key of Object.keys(c.handReview))
    c.handReview[key] = key === 'openDefects' ? [] : 'comparison ' + key
  Object.assign(c, {
    performer: 'person' + i,
    work: 'work' + i,
    recordingHash: hash(10 + i),
    tabHash: hash(20 + i),
    alignmentReport: 'log',
    studioImportReport: 'import record',
  })
  const a = c.audio
  for (const k of Object.keys(a)) if (a[k] === null) a[k] = true
  for (const [j, k] of Object.keys(a.audioHashes).entries())
    a.audioHashes[k] = hash(60 + j)
  a.audioHashes.human = c.recordingHash
  const grades = Object.fromEntries(dimensions.map((d) => [d, 9]))
  Object.assign(a, {
    frozenCandidate: id,
    scoreHash: c.tabHash,
    recordingHash: c.recordingHash,
    protocolHash: hash(41),
    analysisHash: hash(42),
    expertSource: 'report',
    commercialSetup: 'auto',
    commercialProgramming: 'manual',
    sustainWindows: 12,
    medianSustainErrorDb: 3,
    authoredBends: 2,
    bendWindows: 2,
    medianBendErrorCents: 15,
    target: 'bass decay',
    maximumError: 5,
    candidateError: 5,
    wrong: 0,
    missed: 0,
    extra: 0,
    clipping: 0,
    dropouts: 0,
    late: 0,
    maxScheduleErrorMs: 0.05,
    comparedBlocks: 300,
    mismatchedBlocks: 0,
    ballots: Array.from({ length: 10 }, (_, j) => ({
      reviewer: 'listener' + j,
      role: 'guitarist',
      ballotHash: hash(80 + j),
      independent: true,
      audioBeforeVideo: true,
      preference: j < 8 ? 'candidate' : 'tie',
      candidate: { ...grades },
      repeat: { ...grades },
      ...Object.fromEntries(comparisons.map((k) => [k, { ...grades }])),
    })),
  })
  for (const r of c.reviews)
    Object.assign(r, {
      reviewer: r.role,
      pickingStill: 9,
      pickingMoving: 10,
      frettingStill: 9,
      frettingMoving: 9,
      report: 'log',
    })
})
Object.assign(ok.holdout, {
  recordingHash: hash(13),
  frozenCandidate: id,
  unseenUntilFrozen: true,
})
for (const d of ok.devices) {
  const target = d.target,
    t = 1000 / target
  const entry = {
    target,
    hidden: false,
    elapsed: 60000,
    fps: target,
    medianMs: t,
    p95Ms: t,
    worstMs: t,
    longestPause: t,
    maxPictureErrorMs: t,
    audioSeconds: 60,
    contextSeconds: 60,
    meterSpanSeconds: 60,
    interruptions: 0,
  }
  Object.assign(d, {
    device: 'hardware' + d.platform,
    physicalPhone: target === 30,
    thermalReport: 'log',
    continuousCamera: true,
    backgroundEdits: true,
    twoHourLog: 'log',
    audibleInterruptions: 0,
    endurance: {
      ...entry,
      elapsed: 7200000,
      audioSeconds: 7200,
      contextSeconds: 7200,
      meterSpanSeconds: 7200,
    },
  })
  for (const b of Object.keys(d.runs))
    d.runs[b] = Array.from({ length: 3 }, () => ({ ...entry }))
}
assert.deepEqual(problems(ok, id), [])
for (const breakIt of [
  (x) => delete x.covers[0].audio,
  (x) => (x.covers[0].audio.audioHashes.human = hash(60)),
  (x) => (x.covers[0].audio.ballots[0].preference = 'current'),
  (x) => (x.covers[0].audio.frozenCandidate = hash(53)),
  (x) => (x.covers[0].audio.isolatedReference = false),
  (x) => x.covers[0].audio.ballots.pop(),
  (x) => (x.covers[0].audio.ballots[0].reviewer = 'Listener1 '),
  (x) => (x.covers[0].audio.ballots[0].preference = 'tie'),
  (x) => (x.covers[0].audio.ballots[0].candidate.phrasing = 4),
  (x) => (x.covers[0].audio.ballots[0].audioBeforeVideo = false),
  (x) => x.covers[0].audio.ballots.forEach((b) => (b.human.tone = 10)),
  (x) => x.covers[0].audio.ballots.forEach((b) => (b.human.fluency = 9.25)),
  (x) =>
    x.covers[0].audio.ballots.forEach(
      (b, j) => (b.commercial.tone = j % 2 ? 10 : 8),
    ),
  (x) => x.covers[0].audio.ballots.forEach((b) => (b.candidate.touch = 8.9)),
  (x) => (x.covers[0].audio.candidateError = 5.1),
  (x) => (x.covers[0].audio.medianSustainErrorDb = 3.01),
  (x) => (x.covers[2].audio.medianBendErrorCents = 15.1),
  (x) => (x.covers[2].audio.extra = 1),
  (x) => (x.covers[2].audio.dropouts = 1),
  (x) => (x.covers[2].audio.late = 1),
  (x) => (x.covers[2].audio.maxScheduleErrorMs = 0.15),
  (x) => (x.covers[2].audio.comparedBlocks = 0),
  (x) => (x.covers[2].audio.mismatchedBlocks = 1),
  (x) => delete x.covers[2].audio.audioHashes.programmed,
  (x) => (x.covers[0].studioImportReport = null),
  (x) => (x.covers[1].unassistedPlayback = false),
  (x) => (x.covers[2].timingVerified = false),
  (x) => delete x.covers[1].liveTiming,
  (x) => (x.covers[1].liveTiming.rate = 0.8),
  (x) => (x.covers[0].liveTiming.hidden = true),
  (x) => (x.covers[1].liveTiming.scoreMs -= 1),
  (x) => (x.covers[2].liveTiming.wallMs += 21000),
  (x) => (x.covers[2].liveTiming.audioMs -= 200),
  (x) => (x.covers[3].liveTiming.maxDriftMs = 201),
  (x) => (x.covers[0].liveTiming.maxPictureErrorMs = 201),
  (x) => delete x.covers[2].liveTiming.maxPictureErrorMs,
  (x) => (x.covers[0].liveTiming.playedAttacks -= 1),
  (x) => (x.covers[3].liveTiming.late = 1),
  (x) => (x.covers[0].liveTiming.repeated = 1),
  (x) => (x.covers[1].liveTiming.missed = 1),
  (x) => (x.covers[3].fingerChoicesReviewed = false),
  (x) => delete x.covers[0].handReview,
  (x) => (x.covers[1].handReview.frettingStill = null),
  (x) => (x.covers[1].handReview.pickingMoving = true),
  (x) => (x.covers[2].handReview.choicesAndBarres = ''),
  (x) => (x.covers[2].handReview.beforeAndAfter = ' '),
  (x) => x.covers[3].handReview.openDefects.push('collapsed wrist'),
  (x) => (x.covers[0].reviews[1].pickingStill = 8.99),
  (x) => (x.covers[1].performer = x.covers[0].performer),
  (x) => x.holdout.retiredHashes.push(x.holdout.recordingHash),
  (x) => (x.holdout.frozenCandidate = hash(33)),
  (x) => (x.devices[1].endurance.worstMs = 200),
  (x) => (x.devices[0].endurance.maxPictureErrorMs = 200),
  (x) => (x.devices[1].runs.candidate[1].maxPictureErrorMs = 200),
  (x) => delete x.devices[0].runs.current[0].maxPictureErrorMs,
  (x) => (x.devices[0].endurance.contextSeconds = 6595),
  (x) => delete x.devices[1].runs.candidate[2].contextSeconds,
  (x) => delete x.devices[0].runs.current[0].meterSpanSeconds,
  (x) => (x.devices[0].runs.candidate[1].meterSpanSeconds = 70),
  (x) => (x.devices[0].runs.candidate[1].interruptions = 1),
  (x) => x.devices[0].runs.best.forEach((s) => (s.medianMs *= 0.9)),
  (x) => (x.devices[0].runs.original = []),
  (x) => (x.devices[1].physicalPhone = false),
  (x) => (x.devices[2].platform = 'iPhone'),
  (x) => x.devices.pop(),
  (x) => delete x.imports,
  (x) => delete x.imports.rhythm,
  (x) => x.imports.matched--,
  (x) => x.imports.explicitCases=0,
  ...['pitchAndPosition','rhythm','technique','physical','warnings'].map(k => x => x.imports[k]--),
  (x) => x.imports.unapprovedChanges++,
  (x) => x.imports.explicitMaxErrorMs += .01,
  (x) => x.imports.parsed--,
  (x) => (x.imports.unseenUntilFrozen = false),
]) {
  const broken = structuredClone(ok)
  breakIt(broken)
  assert.ok(problems(broken, id).length, String(breakIt))
}
assert.equal(flash([80], [150], [81]).largest, 69)
assert.equal(flash([80], [90], [100]).largest, 0)
console.log(
  'PASS missing, weak, stale and reused performance evidence rejected',
)

// Import a masked ballot, checking hashes, repeat identity and paired preference.
const { ballot, summarize } = await import('./audio-ballots.mjs')
const order = [
  'Reference',
  'D',
  'Programmed',
  'Commercial',
  'D',
]
const hashes = Object.fromEntries(order.map((k, i) => [k, hash(50 + i)]))
const paper = {
  score: id,
  order,
  hashes,
  primary: 4,
  choice: '0',
  ratings: order.map((_, i) => ({
    Tone: i === 1 ? 8 : 9,
    Touch: 9,
    Phrasing: 9,
    'Technical fluency': 9,
    Expression: 9,
    Judgment: 9,
  })),
}
const report = { hashes, score: id, takes: hashes }
const probe = summarize(
  JSON.stringify({
    ...report,
    takes: { D: { clipped: 0 }, Live: { clipped: 0 } },
    comparisons: { D: {} },
    live: {
      late: 1,
      maxScheduleErrorMs: 0.2,
      blocks: [
        { lagFrames: 0, correlation: 1 },
        { lagFrames: -49, correlation: 1 },
        { lagFrames: 0, correlation: 0.98 },
      ],
    },
  }),
  [],
)
assert.equal(probe.late, 1)
assert.equal(probe.maxScheduleErrorMs, 0.2)
assert.equal(probe.comparedBlocks, 3)
assert.equal(probe.mismatchedBlocks, 2)
const result = ballot(JSON.stringify(paper), report)
assert.equal(result.candidate.tone, 9)
assert.equal(result.repeat.tone, 8)
assert.equal(result.preference, 'human')
assert.throws(() => ballot(JSON.stringify({ ...paper, choice: '1' }), report))
assert.throws(() =>
  ballot(JSON.stringify(paper), { ...report, score: hash(33) }),
)
assert.throws(() =>
  ballot(JSON.stringify(paper), {
    ...report,
    hashes: { ...hashes, D: hash(81) },
  }),
)

const pair = ['Reference', 'D', 'D']
const paired = ballot(
  JSON.stringify({ ...paper, order: pair, primary: 2, choice: '2' }),
  { ...report, takes: { Reference: {}, D: {}, Live: {} } },
)
assert.equal(paired.preference, 'candidate')
assert.equal(paired.human.tone, 9)
assert.equal(paired.commercial, undefined)
assert.throws(() => ballot(JSON.stringify({ ...paper, order: pair, primary: 2 }), report))
