// Run on the evaluator's machine, against an independently annotated collection.
// Only aggregate counts leave this process. No titles, paths or audio.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual as equal } from 'node:util'
import { Worker } from 'node:worker_threads'
import { parseTextTab, resolveMusic } from '../dist/sdk/guitar.js'
import { importMusic, checkBudget, strictMusic } from '../dist/import-music.js'

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const byString = (a, b) => a.string - b.string
const notes = (events) => events.map((e) => [...e.notes].sort(byString))
const pitches = (events) =>
  notes(events).map((row) => row.map((n) => [n.midi, n.string, n.fret]))
const markings = (events) =>
  notes(events).map((row) =>
    row.map((n) => [n.technique ?? 'pluck', n.slideTo, n.bend, !!n.vibrato]),
  )
function error(actual, reference) {
  if (actual.length !== reference.length) return Infinity
  let max = 0
  for (const [i, event] of reference.entries()) {
    const a = actual[i]
    const left = [...a.notes].sort(byString),
      right = [...event.notes].sort(byString)
    if (left.length !== right.length) return Infinity
    max = Math.max(
      max,
      Math.abs(a.at - event.at),
      Math.abs(a.duration - event.duration),
    )
    for (const [j, n] of right.entries())
      max = Math.max(
        max,
        Math.abs(
          (left[j].duration ?? a.duration) - (n.duration ?? event.duration),
        ),
      )
  }
  return max
}

async function readFileCase({ sourceBase64, choice }) {
  if (sourceBase64.length > 10666668) return
  const bytes = Buffer.from(sourceBase64, 'base64')
  if (bytes.toString('base64') !== sourceBase64) return
  const reader = new Worker(new URL('./audit-score.mjs', import.meta.url), {
    workerData: { file: new Blob([bytes]), choice },
    resourceLimits: { maxOldGenerationSizeMb: 192 },
    stdout: true,
    stderr: true,
  })
  let timer
  try {
    return await new Promise((resolve) => {
      timer = setTimeout(resolve, 10000)
      reader.once('message', resolve)
      reader.once('error', () => resolve())
      reader.once('exit', () => resolve())
    })
  } finally {
    clearTimeout(timer)
    await reader.terminate()
  }
}

export async function audit(collection) {
  if (!Array.isArray(collection) || !collection.length)
    throw Error('Supply a nonempty collection.')
  const format = collection[0]?.format ?? 'TAB'
  if (!['TAB', 'Guitar Pro', 'MusicXML', 'MIDI'].includes(format))
    throw Error('Unknown evaluation format.')
  const out = {
    cases: collection.length,
    parsed: 0,
    resolved: 0,
    pitchAndPosition: 0,
    rhythm: 0,
    technique: 0,
    warnings: 0,
    matched: 0,
    explicitCases: 0,
    explicitMaxErrorMs: 0,
  }
  for (const [i, c] of collection.entries()) {
    if (
      (c.format ?? 'TAB') !== format ||
      typeof (format === 'TAB' ? c.text : c.sourceBase64) !== 'string' ||
      !Array.isArray(c.estimated) ||
      !Array.isArray(c.interpretations) ||
      !c.interpretations.length ||
      !c.interpretations.every(
        (events) =>
          Array.isArray(events) &&
          events.length &&
          events.every(
            (e) =>
              Number.isFinite(e.at) &&
              e.at >= 0 &&
              Number.isFinite(e.duration) &&
              e.duration > 0 &&
              Array.isArray(e.notes) &&
              e.notes.every((n) =>
                [n.string, n.fret, n.midi].every(Number.isInteger),
              ),
          ),
      )
    )
      throw Error('Incomplete reference at case ' + (i + 1))
    const explicit = !c.estimated.some((k) => k === 'rhythm' || k === 'tempo')
    let events, warnings
    try {
      const { data, info } =
        format === 'TAB'
          ? importMusic(c.text, parseTextTab)
          : await readFileCase(c)
      checkBudget(data)
      if (info.format !== format) continue
      out.parsed++
      warnings = equal([...info.estimated].sort(), [...c.estimated].sort())
      if (warnings) out.warnings++
      const result = resolveMusic(strictMusic(data.music ?? data))
      if (!result.ok) continue
      events = result.arrangement.events
      out.resolved++
      if (explicit) out.explicitCases++
    } catch {
      continue
    }
    const candidates = c.interpretations.map((ref) => {
      const ms = error(events, ref)
      return {
        pitchAndPosition: equal(pitches(events), pitches(ref)),
        technique:
          equal(markings(events), markings(ref)) &&
          notes(ref).every((row, i) => {
            const actual = [...events[i].notes].sort(byString)
            return row.every(
              (n, j) =>
                (n.finger === undefined || n.finger === actual[j].finger) &&
                (n.player === undefined || n.player === actual[j].player),
            )
          }),
        rhythm: ms <= 0.5,
        ms,
      }
    })
    for (const k of ['pitchAndPosition', 'rhythm', 'technique'])
      if (candidates.some((r) => r[k])) out[k]++
    if (
      warnings &&
      candidates.some((r) => r.pitchAndPosition && r.rhythm && r.technique)
    )
      out.matched++
    if (explicit)
      out.explicitMaxErrorMs = Math.max(
        out.explicitMaxErrorMs,
        Math.min(...candidates.map((r) => r.ms)),
      )
  }
  if (!out.explicitCases || !Number.isFinite(out.explicitMaxErrorMs))
    out.explicitMaxErrorMs = null
  return out
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const zip = readFileSync('dist/downloads/SHA256SUMS', 'utf8')
    .split('\n')
    .find((l) => l.endsWith('.zip'))
    .split('  ')[1]
  execFileSync('python3', [
    '-c',
    `
import pathlib, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    for path in ['import-music.js','handoff.js','harmony.js','rhythm.js','sdk/guitar.js',
                 'import-worker.js','score-reader.js','gp-reader.js']:
        if archive.read('Fretroom-lessons/'+path) != pathlib.Path('dist',path).read_bytes():
            raise SystemExit('Reader differs from candidate')
`,
    'dist/downloads/' + zip,
  ])
  let bytes, collection
  try {
    bytes = readFileSync(process.argv[2])
    collection = JSON.parse(bytes)
  } catch {
    throw Error('Could not read the private collection as JSON.')
  }
  const result = await audit(collection)
  console.log(
    JSON.stringify(
      {
        format: collection[0]?.format ?? 'TAB',
        collectionHash: digest(bytes),
        frozenCandidate: digest(readFileSync('dist/downloads/' + zip)),
        ...result,
      },
      null,
      2,
    ),
  )
  if (
    result.parsed / result.cases <
      ((collection[0]?.format ?? 'TAB') === 'TAB' ? 0.95 : 1) ||
    result.matched !== result.parsed ||
    result.explicitMaxErrorMs === null
  )
    process.exitCode = 1
}
