// Synthetic controls for the evaluator. Never persist these as evidence.
import { template, problems } from './realism-release.mjs'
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
