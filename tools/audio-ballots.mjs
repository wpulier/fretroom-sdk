// Translate exported blind sessions into the independent evidence form.
// Only measured values are filled in. The reviewer owns identity, isolation,
// authorization, error verification, target selection and the audiovisual pass.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { audioTemplate, dimensions } from './audio-evidence.mjs'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const sources = {
  human: 'Reference',
  commercial: 'Commercial',
  programmed: 'Programmed',
  candidate: 'D',
}
export function ballot(bytes, report) {
  const b = JSON.parse(bytes)
  const { order, primary } = b
  if (
    !Array.isArray(order) ||
    b.score !== report.score ||
    !Number.isInteger(primary) ||
    order[primary] !== 'D' ||
    order.filter((k) => k === 'D').length !== 2 ||
    order.some(
      (k) => !report.hashes[k] || report.hashes[k] !== b.hashes?.[k],
    ) ||
    !report.takes.Reference ||
    !report.takes.D ||
    order.some(k => !Object.values(sources).includes(k) || !report.takes[k]) ||
    Object.keys(report.takes).some(
      k => !['Live', 'D'].includes(k) && order.filter(t => t === k).length !== 1,
    )
  )
    throw Error('Missing comparison or stale render in ballot')
  const choice =
    b.choice === 'tie'
      ? 'tie'
      : String(order.indexOf('Reference')) === b.choice
        ? 'human'
        : String(primary) === b.choice
          ? 'candidate'
          : null
  if (!choice) throw Error('Invalid paired choice')
  const result = {
    reviewer: b.reviewer,
    ballotHash: digest(bytes),
    role: null,
    independent: null,
    audioBeforeVideo: null,
    preference: choice,
  }
  for (const [k, name] of Object.entries({ ...sources, repeat: 'D' })) {
    const i =
      k === 'repeat'
        ? order.findIndex((v, j) => v === 'D' && j !== primary)
        : k === 'candidate'
          ? primary
          : order.indexOf(name)
    if (i < 0) continue // An absent commercial take still blocks certification.
    const ratings = Object.values(b.ratings[i])
    const fields = [
      'Tone',
      'Touch',
      'Phrasing',
      'Technical fluency',
      'Expression',
      'Judgment',
    ]
    if (
      ratings.length !== fields.length ||
      fields.some(
        (f) =>
          !Number.isFinite(b.ratings[i][f]) ||
          b.ratings[i][f] < 1 ||
          b.ratings[i][f] > 10,
      )
    )
      throw Error('Incomplete rating')
    result[k] = Object.fromEntries(
      fields.map((f, j) => [dimensions[j], b.ratings[i][f]]),
    )
    if (k !== 'repeat') result[k].audiovisual = null
  }
  return result
}
export function summarize(bytes, files) {
  const report = JSON.parse(bytes)
  const a = audioTemplate()
  a.analysisHash = digest(bytes)
  a.scoreHash = report.score
  a.recordingHash = report.hashes.Reference ?? null
  for (const k of Object.keys(a.audioHashes))
    a.audioHashes[k] = report.hashes[sources[k] ?? k] ?? null
  if (report.mixed || !report.hashes.Reference) a.isolatedReference = false
  const v = report.comparisons.D.verified
  if (v && !report.mixed && report.anchor === 'Reference') {
    a.sustainWindows = v.sustainErrorsDb.length
    a.medianSustainErrorDb = v.medianSustainErrorDb
    a.bendWindows = v.bendTargetErrorsCents.length
    a.medianBendErrorCents = v.medianBendErrorCents
  }
  a.clipping = report.takes.D.clipped
  if (report.live) {
    a.clipping += report.takes.Live.clipped
    a.late = report.live.late
    a.maxScheduleErrorMs = report.live.maxScheduleErrorMs
    if (Array.isArray(report.live.blocks)) {
      a.comparedBlocks = report.live.blocks.length
      a.mismatchedBlocks = report.live.blocks.filter(
        (block) =>
          !Number.isInteger(block.lagFrames) ||
          Math.abs(block.lagFrames) > 48 ||
          !Number.isFinite(block.correlation) ||
          block.correlation < 0.99,
      ).length
    }
    if (Array.isArray(report.live.digitalHolesMs))
      a.dropouts =
        report.live.captureGaps +
        report.live.quietFramesMs.length +
        report.live.digitalHolesMs.length
    // A scheduling deficit is evidence of failure. Equal counts still require
    // inspection of note identity and the waveform by the evaluator.
    if (report.live.expected > report.live.played)
      a.missed = report.live.expected - report.live.played
    if (report.live.expected < report.live.played)
      a.extra = report.live.played - report.live.expected
  }
  a.ballots = files.map((file) => ballot(file, report))
  return a
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [folder, ...files] = process.argv.slice(2)
  const summary = summarize(
    readFileSync(join(folder, 'analysis.json')),
    files.map((f) => readFileSync(f)),
  )
  console.log(JSON.stringify(summary, null, 2))
}
