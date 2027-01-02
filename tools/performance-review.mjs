// Private evaluator. Never copy takes, scores, names or panel votes to CI.
// Freeze the corpus before listening. Publish only the aggregate receipt.
import { readFileSync, realpathSync, existsSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { audioProblems } from './audio-evidence.mjs'
import { ballot, summarize } from './audio-ballots.mjs'
import { problems, template } from './realism-release.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const digest = (x) => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x)
const text = (x) => typeof x === 'string' && !!x.trim()
const categories = template('').covers.map((c) => c.category)
const splits = { development: 6, validation: 3, unseen: 3 }
const certificate = resolve(root, 'authoring/performance-approval.json')
const publicIdentity = () => {
  const { zip, sha256 } = read(resolve(root, 'dist/space.json'))
  if (hash(readFileSync(resolve(root, 'dist', zip))) !== sha256)
    throw Error('Archive mismatch')
  return {
    candidate: sha256,
    downloads: hash(readFileSync(resolve(root, 'dist/downloads/SHA256SUMS'))),
    protocol: hash(
      [
        'authoring/audio-review.md',
        'authoring/performance-review.md',
        'tools/audio-analysis.py',
        'tools/audio-ballots.mjs',
        'tools/audio-listen.html',
        'tools/audio-render.mjs',
        'tools/realism-release.mjs',
        'tools/audio-evidence.mjs',
        'tools/performance-review.mjs',
      ]
        .map((f) => hash(readFileSync(resolve(root, f))))
        .join('/'),
    ),
  }
}
export function roster(identity) {
  return {
    version: 1,
    ...identity,
    retired: [],
    cases: categories.flatMap((category, i) =>
      Object.entries(splits).flatMap(([split, count]) =>
        Array.from({ length: count }, (_, j) => ({
          id: [i + 1, split, j + 1].join('-'),
          category,
          split,
          work: null,
          performer: null,
          recordingHash: null,
          tabHash: null,
          gestureHash: null,
          rightsHash: null,
          windowsHash: null,
          authorized: false,
          importVerified: false,
          isolated: false,
          expertVerified: false,
          heldUntilFreeze: false,
        })),
      ),
    ),
  }
}

export function cohortIssues(set, identity) {
  const errors = []
  if (
    set.version !== 1 ||
    !Object.keys(identity).every((k) => identity[k] === set[k])
  )
    errors.push('stale build or protocol')
  if (!Array.isArray(set.cases) || set.cases.length !== 48)
    return [...errors, 'expected 48 performances']
  if (!Array.isArray(set.retired) || !set.retired.every(digest))
    return [...errors, 'retirement log']
  const ids = new Set(),
    people = new Map(),
    works = new Set(),
    assets = new Set()
  for (const category of categories)
    for (const [split, n] of Object.entries(splits))
      if (
        set.cases.filter((x) => x.category === category && x.split === split)
          .length !== n
      )
        errors.push(category + ' ' + split + ' requires ' + n)
  for (const [i, item] of set.cases.entries()) {
    const mark = (reason) => errors.push('case ' + (i + 1) + ' ' + reason)
    if (!text(item.id) || !/^[a-z0-9-]+$/.test(item.id) || ids.has(item.id))
      mark('invalid id')
    ids.add(item.id)
    if (
      !['authorized', 'isolated', 'importVerified', 'expertVerified'].every(
        (k) => item[k] === true,
      ) ||
      !digest(item.rightsHash) ||
      !digest(item.windowsHash)
    )
      mark('rights, verification or window list')
    if (item.split !== 'development' && item.heldUntilFreeze !== true)
      mark('premature disclosure')
    if (!text(item.work) || !text(item.performer)) mark('missing identities')
    else {
      const work = item.work.trim().toLowerCase(),
        performer = item.performer.trim().toLowerCase()
      if (works.has(work)) mark('repeated composition')
      if (people.has(performer) && people.get(performer) !== item.split)
        mark('performer crosses splits')
      works.add(work)
      people.set(performer, item.split)
    }
    for (const k of ['recordingHash', 'tabHash', 'gestureHash']) {
      if (
        !digest(item[k]) ||
        assets.has(item[k]) ||
        set.retired.includes(item[k])
      )
        mark('missing, reused or retired ' + k)
      assets.add(item[k])
    }
  }
  return errors
}

export function measurementIssues(report, item) {
  const failures = []
  if (
    report.mixed !== false ||
    report.anchor !== 'Reference' ||
    report.score !== item.tabHash ||
    report.hashes?.Reference !== item.recordingHash
  )
    failures.push('missing isolated take or different score')
  const measured = report.comparisons?.D?.verified
  const valid = (x, max) => Number.isFinite(x) && x >= 0 && x <= max
  if (
    !measured ||
    !Number.isInteger(measured.staticFrames) ||
    measured.staticFrames < 1 ||
    !valid(measured.medianStaticCents, 5) ||
    !valid(measured.p95StaticCents, 10)
  )
    failures.push('intonation or insufficient coverage')
  const rows = measured?.trajectory
  if (
    !Array.isArray(rows) ||
    !['attack', 'release', 'dynamics'].every((k) =>
      rows.some((x) => x.kind === k),
    ) ||
    !rows.every(
      (x) =>
        x.passed === true &&
        Number.isFinite(x.limit) &&
        x.limit > 0 &&
        valid(x.error, x.limit),
    )
  )
    failures.push('motion, timing or dynamics')
  if (!measured?.partialBalance?.length) failures.push('unverified tone')
  if (
    item.category === 'electric lead' &&
    !rows?.some((x) => x.kind === 'pitch' || x.kind === 'vibrato')
  )
    failures.push('lead motion')
  if (
    !report.live ||
    report.live.expected !== report.live.played ||
    !report.live.expected ||
    report.live.clockAdjustments?.length ||
    !report.live.blocks?.length
  )
    failures.push('live clock')
  return failures
}

function review(folder, identity) {
  const path = (...names) => {
    const file = realpathSync(resolve(folder, ...names))
    if (!file.startsWith(folder + sep))
      throw Error('Evidence must stay in its private folder')
    return file
  }
  const frozen = read(path('roster.json'))
  const errors = cohortIssues(frozen, identity)
  if (errors.length) return { errors }
  const results = read(path('results.json'))
  if (
    results.rosterHash !== hash(readFileSync(path('roster.json'))) ||
    results.independentApproval !== true
  )
    errors.push('unapproved or modified preregistration')
  const log = read(path('realism.json'))
  errors.push(...problems(log, identity.candidate))
  for (const c of log.covers)
    if (
      !frozen.cases.some(
        (x) =>
          x.category === c.category &&
          x.split === 'unseen' &&
          x.tabHash === c.tabHash &&
          x.recordingHash === c.recordingHash,
      )
    )
      errors.push('four-performance review must use held out performances')
  const getBytes = (file) => readFileSync(path(file))
  for (const item of frozen.cases) {
    const record = results.cases[item.id]
    if (!record) {
      errors.push(item.id + ' incomplete')
      continue
    }
    const { audio } = record
    const get = (name) => readFileSync(path(item.id, name))
    const bytes = get('analysis.json')
    const report = JSON.parse(bytes)
    const manifest = JSON.parse(get('manifest.json'))
    const tested = manifest.renders.D
    const panel = audio.ballots
    for (const row of panel) {
      if (!digest(row.ballotHash)) throw Error('Missing blind ballot')
      const bytes = get('ballots/' + row.ballotHash + '.json')
      const original = ballot(bytes, report)
      if (
        original.reviewer !== row.reviewer ||
        original.preference !== row.preference ||
        original.ballotHash !== row.ballotHash ||
        ['human', 'candidate', 'repeat', 'commercial', 'programmed'].some(
          (key) =>
            !original[key] ||
            Object.entries(original[key]).some(
              ([k, v]) => k !== 'audiovisual' && row[key]?.[k] !== v,
            ),
        )
      )
        errors.push(item.id + ' altered ballot')
    }
    const issue = (reason) => errors.push(item.id + ' ' + reason)
    if (
      tested.authoredCues !== false ||
      manifest.mixed !== false ||
      !Array.isArray(manifest.windows) ||
      manifest.sources.Reference !== item.recordingHash ||
      manifest.sources.Commercial !== report.hashes.Commercial ||
      manifest.sources.Programmed !== report.hashes.Programmed ||
      manifest.renders.Live?.engine !== tested.engine ||
      manifest.renders.Live?.bank !== tested.bank ||
      !['Commercial', 'Programmed', 'Reference', 'D', 'Live'].every((k) =>
        digest(report.hashes[k]),
      ) ||
      new Set(
        ['Reference', 'Commercial', 'Programmed', 'D'].map(
          (k) => report.hashes[k],
        ),
      ).size !== 4 ||
      manifest.score !== item.tabHash ||
      hash(JSON.stringify(manifest.windows)) !== item.windowsHash ||
      !digest(tested.engine) ||
      tested.engine !== results.engine ||
      tested.bank !==
        hash(JSON.stringify(read(resolve(root, 'public/audio/index.json')))) ||
      !['Live', 'D'].every(
        (k) => manifest.renders[k]?.pcm === report.hashes[k],
      ) ||
      record.packagedMatch !== true ||
      record.gestureReview !== true ||
      !digest(record.gestureReviewHash) ||
      record.explicitErrorMs < 0 ||
      !Number.isFinite(record.explicitErrorMs) ||
      record.explicitErrorMs > 0.5
    )
      issue('unverified default player, render or written timing')
    for (const reason of measurementIssues(report, item)) issue(reason)
    const actual = summarize(bytes, [])
    for (const [k, v] of Object.entries(actual))
      if (
        k !== 'ballots' &&
        v !== null &&
        JSON.stringify(v) !== JSON.stringify(audio[k])
      )
        issue('report differs from evidence ' + k)
    if (audio.protocolHash !== identity.protocol) issue('protocol changed')
    const cover = { ...item, audio }
    for (const reason of audioProblems(cover, identity)) issue(reason)
  }
  return {
    errors,
    receipt: {
      ...identity,
      version: 1,
      works: 48,
      unseen: 12,
      evidence: hash(
        [
          results.rosterHash,
          hash(getBytes('results.json')),
          hash(getBytes('realism.json')),
        ].join('/'),
      ),
    },
  }
}
export function approved(receipt, identity) {
  return (
    receipt?.version === 1 &&
    receipt.works === 48 &&
    receipt.unseen === 12 &&
    digest(receipt.evidence) &&
    Object.keys(identity).every((k) => receipt[k] === identity[k])
  )
}

// The owner requested publication of the tested 3.23.0 player while
// independent listening is pending. Never treat that decision as evidence.
// Pin both downloads and reject any mismatched receipt, even on this build.
export function publication(receipt, identity) {
  if (approved(receipt, identity)) return 'reviewed'
  if (
    receipt === undefined &&
    identity.candidate === 'eee19a36f5ca83e867b2592079dc9a654ae5ccc668711d645a7ed6baf6e2a461' &&
    identity.downloads === 'cdc9169a8f4ff81b747b46282b8654b208f6395cbde8cfbc67b233390a6eec68'
  ) return 'pending-3.23.0'
  throw Error('HOLD RELEASE. No independent performance approval for this build.')
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = process.argv[2]
  const id = publicIdentity()
  if (arg === '--template') console.log(JSON.stringify(roster(id), null, 2))
  else if (arg === '--publish') {
    const status = publication(existsSync(certificate) ? read(certificate) : undefined, id)
    if (status === 'reviewed')
      console.log('Performance approval matches the packaged candidate.')
    else
      console.warn('::warning::Publishing the owner-requested 3.23.0 build. Independent listening and device review are pending.')
  } else {
    if (!arg) throw Error('Supply a private evidence folder or --template.')
    const dir = realpathSync(arg)
    if ((dir + sep).startsWith(root))
      throw Error('Keep all review material outside the repository')
    const { errors, receipt } = review(dir, id)
    if (errors.length) {
      console.error('HOLD RELEASE\n' + errors.join('\n'))
      process.exitCode = 1
    } else console.log(JSON.stringify(receipt, null, 2))
  }
}
