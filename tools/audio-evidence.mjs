// Independent paired scores, one vote per listener per performance.
// Only the evaluator keeps the assignment key and the original ballots.
export const dimensions = [
  'tone',
  'touch',
  'phrasing',
  'fluency',
  'expression',
  'judgment',
  'audiovisual',
]
export const comparisons = [
  'current',
  'best',
  'human',
  'commercial',
  'programmed',
]
const matrix = [
  'A',
  'B',
  'C',
  'D',
  'Samples',
  'Physical',
  'Live',
  ...comparisons,
]
const blank = (keys) => Object.fromEntries(keys.map((k) => [k, null]))
const digest = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)
const text = (x) => typeof x === 'string' && !!x.trim()
const valid = (x) => Number.isFinite(x) && x >= 1 && x <= 10
export function audioTemplate() {
  return {
    ...blank([
      'frozenCandidate',
      'scoreHash',
      'recordingHash',
      'protocolHash',
      'analysisHash',
      'isolatedReference',
      'verifiedAlignment',
      'noCriticalRegression',
      'loudnessMatched',
      'blindAudioFirst',
      'randomized',
      'defectControls',
      'expertSource',
      'commercialSetup',
      'commercialProgramming',
      'sustainWindows',
      'medianSustainErrorDb',
      'bendWindows',
      'medianBendErrorCents',
      'authoredBends',
      'target',
      'baselineError',
      'candidateError',
      'wrong',
      'missed',
      'extra',
      'clipping',
      'dropouts',
      'late',
      'maxScheduleErrorMs',
      'comparedBlocks',
      'mismatchedBlocks',
    ]),
    audioHashes: blank(matrix),
    ballots: [],
  }
}
function median(x) {
  const a = [...x].sort((u, v) => u - v)
  return (a[Math.floor(a.length / 2)] + a[Math.ceil(a.length / 2) - 1]) / 2
}
// Conservative two-sided 95% paired t lower endpoint (df >= 9).
function lower(x) {
  const m = x.reduce((a, b) => a + b, 0) / x.length
  const ss = x.reduce((v, a) => v + (a - m) ** 2, 0)
  return m - 2.263 * Math.sqrt(ss / (x.length * (x.length - 1)))
}
export function audioProblems(cover, record) {
  const a = cover.audio
  if (!a) return ['missing audio evidence']
  const issues = []
  const check = (ok, why) => {
    if (!ok) issues.push(why)
  }
  check(
    a.frozenCandidate === record.candidate &&
      a.scoreHash === cover.tabHash &&
      a.recordingHash === cover.recordingHash &&
      digest(a.protocolHash) &&
      digest(a.analysisHash) &&
      matrix.every((k) => digest(a.audioHashes?.[k])),
    'missing or stale render identity',
  )
  check(
    [
      'isolatedReference',
      'verifiedAlignment',
      'noCriticalRegression',
      'loudnessMatched',
      'blindAudioFirst',
      'randomized',
      'defectControls',
    ].every((k) => a[k] === true) &&
      [
        'expertSource',
        'commercialSetup',
        'commercialProgramming',
        'target',
      ].every((k) => text(a[k])),
    'benchmark setup or review protocol',
  )
  check(
    ['wrong', 'missed', 'extra', 'clipping', 'dropouts'].every(
      (k) => a[k] === 0,
    ),
    'audible defects',
  )
  const range = (v, max) => Number.isFinite(v) && v >= 0 && v <= max
  check(
    a.late === 0 &&
      range(a.maxScheduleErrorMs, 0.1) &&
      Number.isSafeInteger(a.comparedBlocks) &&
      a.comparedBlocks > 0 &&
      a.mismatchedBlocks === 0,
    'live capture differs from offline render or clock',
  )
  check(
    Number.isSafeInteger(a.sustainWindows) &&
      a.sustainWindows > 0 &&
      range(a.medianSustainErrorDb, 3),
    'verified sustain',
  )
  check(
    Number.isSafeInteger(a.authoredBends) &&
      a.authoredBends >= 0 &&
      (cover.category !== 'electric lead' || a.authoredBends > 0) &&
      a.bendWindows === a.authoredBends &&
      (!a.authoredBends || range(a.medianBendErrorCents, 15)),
    'verified bend targets',
  )
  check(
    Number.isFinite(a.baselineError) &&
      a.baselineError > 0 &&
      range(a.candidateError, a.baselineError / 2),
    'predeclared discrepancy reduction',
  )
  const rows = a.ballots
  const ok =
    Array.isArray(rows) &&
    rows.length >= 10 &&
    rows.every(
      (b) =>
        text(b?.reviewer) &&
        ['guitarist', 'recording professional'].includes(b.role) &&
        b.independent === true &&
        digest(b.ballotHash) &&
        b.audioBeforeVideo === true &&
        ['current', 'candidate', 'tie'].includes(b.preference) &&
        ['candidate', ...comparisons].every((k) =>
          dimensions.every((d) => valid(b[k]?.[d])),
        ) &&
        dimensions
          .slice(0, -1)
          .every(
            (d) =>
              valid(b.repeat?.[d]) &&
              Math.abs(b.repeat[d] - b.candidate[d]) <= 1,
          ),
    ) &&
    new Set(rows.map((b) => b.reviewer.trim().toLowerCase())).size ===
      rows.length &&
    new Set(rows.map((b) => b.ballotHash)).size === rows.length
  check(ok, 'independent paired ballots and hidden repeats')
  if (!ok) return issues
  check(
    rows.filter((b) => b.preference === 'candidate').length >=
      0.8 * rows.length,
    'blind preference over current',
  )
  for (const d of dimensions) {
    check(
      median(rows.map((b) => b.candidate[d])) >= 9,
      d + ' below professional target',
    )
    for (const k of comparisons) {
      const scores = rows.map((b) => b.candidate[d] - b[k][d])
      check(lower(scores) >= -0.5, d + ' uncertain or below ' + k)
      if (k === 'best')
        check(median(scores) >= 0, d + ' regression against best')
    }
  }
  return issues
}
