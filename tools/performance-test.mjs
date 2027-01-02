import assert from 'node:assert/strict'
import {
  cohortIssues,
  roster,
  measurementIssues,
  approved,
  publication,
} from './performance-review.mjs'
import { train } from './expression-model.mjs'

const hash = (n) => n.toString(16).padStart(64, '0')
const identity = { candidate: hash(1), protocol: hash(2), downloads: hash(3) }
const set = roster(identity)
assert.equal(set.cases.length, 48)
assert.ok(cohortIssues(set, identity).length > 0)
set.cases.forEach((x, i) =>
  Object.assign(x, {
    work: 'work' + i,
    performer: 'guitarist' + i,
    tabHash: hash(100 + i),
    recordingHash: hash(200 + i),
    gestureHash: hash(300 + i),
    rightsHash: hash(400 + i),
    windowsHash: hash(500 + i),
    isolated: true,
    importVerified: true,
    authorized: true,
    expertVerified: true,
    heldUntilFreeze: true,
  }),
)
assert.deepEqual(cohortIssues(set, identity), [])
for (const breakIt of [
  (a) => a.cases.pop(),
  (a) => (a.cases[0].split = 'unseen'),
  (a) => (a.cases[1].authorized = false),
  (a) => (a.cases[11].work = 'WORK0 '),
  (a) => (a.cases[11].performer = 'Guitarist0'),
  (a) => (a.cases[11].tabHash = hash(100)),
  (a) => (a.cases[6].heldUntilFreeze = false),
  (a) => (a.cases[7].isolated = false),
  (a) => a.retired.push(hash(211)),
  (a) => (a.protocol = hash(5)),
]) {
  const copy = structuredClone(set)
  breakIt(copy)
  assert.ok(cohortIssues(copy, identity).length, String(breakIt))
}
const item = set.cases[1]
const measured = {
  staticFrames: 80,
  medianStaticCents: 5,
  p95StaticCents: 10,
  partialBalance: [{}],
  trajectory: ['attack', 'release', 'dynamics'].map((kind) => ({
    kind,
    passed: true,
    limit: 3,
    error: 3,
  })),
}
const report = {
  mixed: false,
  hashes: { Reference: item.recordingHash },
  score: item.tabHash,
  anchor: 'Reference',
  comparisons: { D: { verified: measured } },
  live: { played: 10, expected: 10, blocks: [{}] },
}
assert.deepEqual(measurementIssues(report, item), [])
for (const patch of [
  { p95StaticCents: 10.01 },
  { staticFrames: 0 },
  { trajectory: [] },
  { medianStaticCents: 5.1 },
])
  assert.ok(
    measurementIssues(
      {
        ...report,
        comparisons: { D: { verified: { ...measured, ...patch } } },
      },
      item,
    ).length,
  )
assert.ok(measurementIssues({ ...report, mixed: true }, item).length)
const receipt = {
  version: 1,
  works: 48,
  unseen: 12,
  evidence: hash(600),
  ...identity,
}
assert.ok(approved(receipt, identity))
assert.equal(approved({ ...receipt, candidate: hash(15) }, identity), false)
assert.equal(publication(receipt, identity), 'reviewed')
const release323 = {
  candidate: 'eee19a36f5ca83e867b2592079dc9a654ae5ccc668711d645a7ed6baf6e2a461',
  downloads: 'cdc9169a8f4ff81b747b46282b8654b208f6395cbde8cfbc67b233390a6eec68',
  protocol: identity.protocol,
}
assert.equal(publication(undefined, release323), 'pending-3.23.0')
assert.equal(approved(undefined, release323), false)
assert.throws(() => publication(receipt, release323), /HOLD RELEASE/)
for (const key of ['candidate', 'downloads'])
  assert.throws(() => publication(undefined, { ...release323, [key]: hash(9) }), /HOLD RELEASE/)
const corpus = Array.from({ length: 3 }, (_, i) => ({
  split: 'training',
  licensedTraining: true,
  rightsHash: hash(900),
  performer: 'independent' + i,
  work: 'other' + i,
  recordingHash: hash(920 + i),
  gestureHash: hash(940 + i),
  tabHash: hash(960 + i),
  attacks: Array.from({ length: 40 }, (_, j) => ({
    role: j % 2 ? 'bass' : 'melody',
    tension: 0.4,
    repeated: false,
    onBeat: true,
    length: 0.5,
    planned: 0.7,
    played: j % 2 ? 0.6 : 0.8,
  })),
}))
assert.ok(train(corpus, set).heldPerformerMAE.every((n) => n < 0.01))
for (const bad of [
  { licensedTraining: false },
  { work: 'work0' },
  { split: 'validation' },
  { gestureHash: hash(301) },
])
  assert.throws(() =>
    train([{ ...corpus[0], ...bad }, ...corpus.slice(1)], set),
  )
console.log(
  'PASS frozen splits, permissions, held-performer regression, recording-only criteria and stale approvals',
)
