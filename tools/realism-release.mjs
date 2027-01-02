// Validate a private, independently reviewed record. This verifies completeness
// and budgets. Authentication of evidence and musical judgement are human work.
import { audioTemplate, audioProblems } from './audio-evidence.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { reviewBuilds } from './review-realism.mjs'
import { pathToFileURL } from 'node:url'
import { playbackFailures } from './lesson-metrics.mjs'
const categories = [
  'acoustic fingerstyle',
  'acoustic rhythm',
  'electric lead',
  'electric rhythm or hybrid',
]
const hands = [
  'pickingStill',
  'pickingMoving',
  'frettingStill',
  'frettingMoving',
]
const roles = ['guitarist', 'animator']
const builds = ['original', 'current', 'best', 'candidate']
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const blank = (keys) => Object.fromEntries(keys.map((k) => [k, null]))
const identity = (x) => typeof x === 'string' && x.trim().length > 0
const digest = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)
const positive = (x) => Number.isFinite(x) && x > 0
const median = (values) =>
  values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)]

export function template(candidate) {
  return {
    ...blank(builds),
    candidate,
    ...blank([
      'unfamiliarExercises',
      'cameraSweep',
      'failedCasesArchived',
      'noSongOverrides',
      'hourlyReviewLog',
      'independentEvaluator',
    ]),
    covers: categories.map((category) => ({
      category,
      ...blank([
        'performer',
        'work',
        'recordingHash',
        'tabHash',
        'authorized',
        'exactTakeVerified',
        'studioImportReport',
        'unassistedPlayback',
        'timingVerified',
        'fingerChoicesReviewed',
        'alignmentReport',
        'completePlaythrough',
        'frameReview',
        'isolatedAudio',
        'orbitReview',
        'comparedAllBuilds',
        'accepted',
      ]),
      audio: audioTemplate(),
      liveTiming: blank([
        'rate',
        'hidden',
        'durationMs',
        'scoreMs',
        'audioMs',
        'wallMs',
        'maxDriftMs',
        'maxPictureErrorMs',
        'expectedAttacks',
        'playedAttacks',
        'missed',
        'repeated',
        'late',
      ]),
      handReview: {
        ...blank(hands),
        ...blank([
          'wholeTake',
          'choicesAndBarres',
          'beforeAndAfter',
          'openDefects',
        ]),
      },
      reviews: roles.map((role) => ({
        role,
        reviewer: null,
        ...blank(hands),
        report: null,
      })),
    })),
    holdout: {
      recordingHash: null,
      frozenCandidate: null,
      unseenUntilFrozen: null,
      retiredHashes: [],
    },
    imports: {
      ...blank(['frozenCandidate','collectionHash','independentReport','unseenUntilFrozen',
        'cases','parsed','resolved','matched','explicitCases','pitchAndPosition','rhythm','technique','physical','warnings',
        'explicitMaxErrorMs','unapprovedChanges','missing','duplicates','regressions',
        'roundTripExact','syncReport']),
    },
    devices: ['desktop', 'iPhone', 'Android'].map((platform, i) => ({
      platform,
      target: i ? 30 : 60,
      ...blank([
        'device',
        'physicalPhone',
        'thermalReport',
        'continuousCamera',
        'backgroundEdits',
        'twoHourLog',
        'audibleInterruptions',
        'endurance',
      ]),
      runs: Object.fromEntries(builds.map((b) => [b, []])),
    })),
  }
}
export function problems(record, candidate) {
  const issues = []
  const check = (condition, reason) => {
    if (!condition) issues.push(reason)
  }
  const { covers, holdout, devices } = record
  check(
    builds.every((b) => digest(record[b])) &&
      record.candidate === candidate &&
      !builds.slice(0, -1).some((b) => record[b] === candidate),
    'archive identities or stale candidate',
  )
  for (const key of [
    'unfamiliarExercises',
    'cameraSweep',
    'failedCasesArchived',
    'hourlyReviewLog',
    'independentEvaluator',
  ])
    check(identity(record[key]), key)
  check(record.noSongOverrides === true, 'generalization')
  const m = record.imports
  const count = n => Number.isSafeInteger(n) && n >= 0
  check(
    m && m.frozenCandidate === candidate && digest(m.collectionHash) &&
      identity(m.independentReport) && m.unseenUntilFrozen === true &&
      count(m.cases) && m.cases > 0 && count(m.parsed) &&
      m.parsed <= m.cases && m.parsed / m.cases >= .95 &&
      count(m.explicitCases) && m.explicitCases > 0 && m.explicitCases <= m.parsed &&
      ['resolved','matched','pitchAndPosition','rhythm','technique','physical','warnings'].every(k =>
        m[k] === m.parsed) &&
      Number.isFinite(m.explicitMaxErrorMs) && m.explicitMaxErrorMs >= 0 &&
      m.explicitMaxErrorMs <= .5 && m.unapprovedChanges === 0 &&
      m.missing === 0 && m.duplicates === 0 && m.regressions === 0 &&
      m.roundTripExact === true && identity(m.syncReport),
    'independent import and synchronization report',
  )
  check(
    covers.length === 4 &&
      categories.every((c) => covers.some((x) => x.category === c)),
    'four different performance categories',
  )
  for (const key of ['performer', 'work', 'tabHash', 'recordingHash']) {
    const ids = covers.map((c) => c[key])
    check(
      ids.every(key.endsWith('Hash') ? digest : identity) &&
        new Set(ids.map((x) => x.trim().toLowerCase())).size === 4,
      'four distinct ' + key,
    )
  }
  check(
    holdout.unseenUntilFrozen === true &&
      holdout.frozenCandidate === candidate &&
      digest(holdout.recordingHash) &&
      covers.some((c) => c.recordingHash === holdout.recordingHash) &&
      holdout.retiredHashes.every(digest) &&
      !holdout.retiredHashes.includes(holdout.recordingHash),
    'fresh independently held performance',
  )
  for (const c of covers) {
    for (const reason of audioProblems(c, record))
      issues.push(c.category + ' audio ' + reason)
    const flags = [
      'authorized',
      'exactTakeVerified',
      'unassistedPlayback',
      'timingVerified',
      'fingerChoicesReviewed',
      'completePlaythrough',
      'frameReview',
      'isolatedAudio',
      'orbitReview',
      'comparedAllBuilds',
      'accepted',
    ]
    check(
      identity(c.studioImportReport) &&
        identity(c.alignmentReport) &&
        flags.every((k) => c[k] === true),
      c.category + ' comparison',
    )
    // A stalled output clock can advance score and audio together, even
    // when every attack is scheduled. Check against independent wall time.
    const t = c.liveTiming
    check(
      t &&
        t.rate === 1 &&
        t.hidden === false &&
        positive(t.durationMs) &&
        t.scoreMs === t.durationMs &&
        positive(t.audioMs) &&
        positive(t.wallMs) &&
        Number.isFinite(t.maxDriftMs) &&
        t.maxDriftMs >=
          Math.max(
            Math.abs(t.wallMs - t.scoreMs),
            Math.abs(t.wallMs - t.audioMs),
            Math.abs(t.scoreMs - t.audioMs),
          ) &&
        t.maxDriftMs <= 100 &&
        Number.isFinite(t.maxPictureErrorMs) &&
        t.maxPictureErrorMs >= 0 &&
        t.maxPictureErrorMs <= 100 &&
        Number.isSafeInteger(t.expectedAttacks) &&
        t.expectedAttacks > 0 &&
        t.playedAttacks === t.expectedAttacks &&
        t.missed === 0 &&
        t.repeated === 0 &&
        t.late === 0,
      c.category + ' complete live playback at tempo',
    )
    const visual = c.handReview
    check(
      visual &&
        [...hands, 'wholeTake', 'choicesAndBarres', 'beforeAndAfter'].every(
          (key) => identity(visual[key]),
        ) &&
        Array.isArray(visual.openDefects) &&
        visual.openDefects.length === 0,
      c.category + ' hand comparisons and unresolved visual defects',
    )
    check(
      c.reviews.length === 2 &&
        new Set(c.reviews.map((r) => r.reviewer?.trim().toLowerCase())).size ===
          2,
      c.category + ' independent reviews',
    )
    for (const role of roles) {
      const r = c.reviews.find((x) => x.role === role)
      check(
        r &&
          identity(r.reviewer) &&
          identity(r.report) &&
          hands.every((k) => Number.isFinite(r[k]) && r[k] >= 9 && r[k] <= 10),
        c.category + ' ' + role,
      )
    }
  }
  check(
    [30, 60].every((t) => devices.some((d) => d.target === t)) &&
      ['desktop', 'iPhone', 'Android'].every(platform => devices.some(d =>
        d.platform === platform && d.physicalPhone === (platform !== 'desktop'))) &&
      new Set(devices.map((d) => d.device)).size >= 3,
    'capable and constrained physical devices',
  )
  for (const d of devices) {
    const label = d.device || String(d.target)
    const measured = (run, ms) =>
      run &&
      run.target === d.target &&
      run.hidden === false &&
      positive(run.elapsed) &&
      run.elapsed >= ms &&
      [
        'fps',
        'medianMs',
        'p95Ms',
        'worstMs',
        'audioSeconds',
        'contextSeconds',
        'meterSpanSeconds',
      ].every((k) => positive(run[k])) &&
      run.medianMs <= run.p95Ms &&
      run.p95Ms <= run.worstMs &&
      Number.isFinite(run.maxPictureErrorMs) &&
      run.maxPictureErrorMs >= 0 &&
      Number.isFinite(run.longestPause) &&
      run.longestPause >= 0
    const passed = (run, ms) =>
      measured(run, ms) && !playbackFailures(run, d.target).length
    check(
      [30, 60].includes(d.target) &&
        identity(d.device) &&
        typeof d.physicalPhone === 'boolean' &&
        identity(d.thermalReport) &&
        d.continuousCamera === true &&
        d.backgroundEdits === true &&
        identity(d.twoHourLog) &&
        d.audibleInterruptions === 0 &&
        passed(d.endurance, 7200000),
      label + ' physical endurance and audio',
    )
    const runs = d.runs
    if (
      !builds.every(
        (b) => runs[b]?.length >= 3 && runs[b].every((x) => measured(x, 60000)),
      )
    ) {
      issues.push(label + ' repeated measurements')
      continue
    }
    check(
      runs.candidate.every((x) => passed(x, 60000)),
      label + ' playback budget',
    )
    for (const b of builds.slice(0, -1))
      for (const k of ['medianMs', 'p95Ms']) {
        check(
          median(runs.candidate.map((x) => x[k])) <=
            1.05 * median(runs[b].map((x) => x[k])),
          label + ' regression vs ' + b + ' ' + k,
        )
      }
  }
  return issues
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hashes = {}
  for (const [name, dir] of Object.entries(reviewBuilds())) {
    const { zip, sha256 } = read(join(dir, 'space.json'))
    const bytes = readFileSync(join(dir, zip))
    hashes[name] = createHash('sha256').update(bytes).digest('hex')
    if (hashes[name] !== sha256)
      throw Error(name + ' archive differs from its release metadata')
  }
  const { candidate } = hashes
  const file = process.argv[2]
  if (file === '--template')
    console.log(JSON.stringify({ ...template(candidate), ...hashes }, null, 2))
  else {
    const record = file ? read(file) : null
    const issues = record
      ? problems(record, candidate)
      : ['supply the private evaluation file']
    if (record && builds.some((b) => record[b] !== hashes[b]))
      issues.push('review does not match the selected builds')
    if (issues.length) {
      console.error('HOLD RELEASE\n' + issues.join('\n'))
      process.exitCode = 1
    } else
      console.log(
        'Evidence record complete. Verify source reports and reviewer identities before release.',
      )
  }
}
