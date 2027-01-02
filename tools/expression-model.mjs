// An isolated regression experiment on manually annotated performances.
// Inputs contain symbolic attacks only. Never derive labels from test audio.
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { sep } from 'node:path'

const hash = (x) => createHash('sha256').update(x).digest('hex')
const digest = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
const dot = (a, b) => a.reduce((v, x, i) => v + x * b[i], 0)
const bound = (x) => Math.min(0.13, Math.max(-0.13, x))

// Ridge regression with partial pivoting. Only eight inputs, including
// the fixed intercept. Regularisation keeps correlated roles bounded.
function fit(rows) {
  const matrix = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 9 }, (_, j) =>
      rows.reduce(
        (sum, { x, y }) => sum + x[i] * (j === 8 ? y : x[j]),
        +(i === j),
      ),
    ),
  )
  for (let i = 0; i < 8; i++) {
    let k = i
    for (let j = i + 1; j < 8; j++)
      if (Math.abs(matrix[j][i]) > Math.abs(matrix[k][i])) k = j
    ;[matrix[i], matrix[k]] = [matrix[k], matrix[i]]
    const pivot = matrix[i][i]
    matrix[i] = matrix[i].map((v) => v / pivot)
    for (let j = 0; j < 8; j++)
      if (i !== j)
        matrix[j] = matrix[j].map((v, c) => v - matrix[j][i] * matrix[i][c])
  }
  return matrix.map((row) => row[8])
}
export function train(corpus, frozen) {
  if (!Array.isArray(frozen.cases) || frozen.cases.length !== 48)
    throw Error('Complete independent roster required')
  const reserved = new Set(
    [
      ...frozen.retired,
      ...frozen.cases.flatMap((x) => [
        x.performer,
        x.work,
        x.gestureHash,
        x.tabHash,
        x.recordingHash,
      ]),
    ].map((x) => String(x).toLowerCase().trim()),
  )
  const people = new Set(),
    works = new Set(),
    rows = []
  for (const item of corpus) {
    if (
      item.split !== 'training' ||
      item.licensedTraining !== true ||
      !digest(item.rightsHash) ||
      !digest(item.gestureHash) ||
      !digest(item.tabHash) ||
      !digest(item.recordingHash) ||
      ![
        item.performer,
        item.work,
        item.gestureHash,
        item.tabHash,
        item.recordingHash,
      ].every(
        (k) =>
          typeof k === 'string' &&
          k.trim() &&
          !reserved.has(k.toLowerCase().trim()),
      )
    )
      throw Error('Missing rights or evaluation material in training')
    const performer = item.performer.trim().toLowerCase(),
      work = item.work.trim().toLowerCase()
    if (works.has(work) || !item.attacks?.length)
      throw Error('Duplicate or empty training work')
    works.add(work)
    people.add(performer)
    for (const {
      role,
      tension,
      repeated,
      onBeat,
      length,
      planned,
      played,
    } of item.attacks) {
      if (
        !['melody', 'bass', 'accompaniment'].includes(role) ||
        ![tension, planned, played].every(
          (n) => Number.isFinite(n) && n >= 0 && n <= 1,
        ) ||
        !Number.isFinite(length) ||
        length <= 0 ||
        typeof repeated !== 'boolean' ||
        typeof onBeat !== 'boolean'
      )
        throw Error('Invalid attack')
      rows.push({
        performer,
        x: [
          1,
          +(role === 'melody'),
          +(role === 'bass'),
          tension,
          +repeated,
          +onBeat,
          Math.min(2, length),
          planned,
        ],
        y: played - planned,
      })
    }
  }
  if (people.size < 3)
    throw Error('Need independent performers to cross-validate')
  const errors = [...people].map((person) => {
    const model = fit(rows.filter((x) => x.performer !== person))
    const test = rows.filter((x) => x.performer === person)
    return (
      test.reduce(
        (sum, { x, y }) => sum + Math.abs(y - bound(dot(x, model))),
        0,
      ) / test.length
    )
  })
  return {
    version: 1,
    weights: fit(rows),
    performers: people.size,
    works: works.size,
    attacks: rows.length,
    heldPerformerMAE: errors,
    trainingHash: hash(JSON.stringify(corpus)),
    rosterHash: hash(JSON.stringify(frozen)),
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = (f) => {
    const file = realpathSync(f)
    if (file.startsWith(realpathSync('.') + sep))
      throw Error('Private files only')
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  console.log(
    JSON.stringify(
      train(data(process.argv[2]), data(process.argv[3])),
      null,
      2,
    ),
  )
}
