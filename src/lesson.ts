import type { Guitar } from './guitar.ts'
import type { Address, Cue, GuitarState } from './program.ts'
import type { ClockState } from './score.ts'
export type Question = {
  prompt: string
  /** Each alternative can be a single contact or an unordered fingering. */
  answers: Address[][]
  correct: string
  retry: string
  pass?: string
  fail?: string
}
export type Step = {
  id: string
  title: string
  cues: Cue[]
  question?: Question
  next?: string
}
export type Lesson = {
  version: 2
  id: string
  title: string
  /** Frozen in the exported definition so sparse cues replay on a new host. */
  initial?: GuitarState
  steps: Step[]
}
export type Progress = {
  lesson: string
  step: string
  clock: ClockState
  attempts: number
  solved: string[]
  result: 'correct' | 'retry' | 'ready'
}
function key(a: Address) {
  return a.string + ':' + a.fret
}
function signature(a: Address[]) {
  return a.map(key).sort().join('|')
}
export function createLesson(g: Guitar, source: Lesson) {
  const doc = structuredClone(source)
  if (
    doc.version !== 2 ||
    !doc.id ||
    !Array.isArray(doc.steps) ||
    !doc.steps.length
  )
    throw TypeError('Invalid lesson')
  const baseline = (doc.initial ??= g.snapshot())
  const steps = new Map(doc.steps.map((step) => [step.id, step]))
  if (steps.size !== doc.steps.length) throw RangeError('Duplicate step')
  const programs = new Map(
    doc.steps.map((step) => {
      const q = step.question
      if (
        typeof step.id !== 'string' ||
        typeof step.title !== 'string' ||
        !step.id ||
        !step.title ||
        !Array.isArray(step.cues) ||
        step.cues[0]?.at !== 0
      )
        throw RangeError('Each step needs a title, ID and initial cue')
      for (const to of [step.next, q?.pass, q?.fail])
        if (to !== undefined && !steps.has(to))
          throw RangeError('Missing step ' + to)
      if (q) {
        if (!q.prompt || !q.answers?.length || !q.retry || !q.correct)
          throw RangeError('Incomplete question')
        const state = step.cues[0].set
        const max =
          (state?.instrument ?? baseline.instrument) === 'electric' ? 22 : 20
        for (const answer of q.answers) {
          if (!answer.length || new Set(answer.map(key)).size !== answer.length)
            throw RangeError('Invalid answer')
          for (const p of answer)
            if (
              !Number.isInteger(p.fret) ||
              p.fret < 0 ||
              p.fret > max ||
              !Number.isInteger(p.string) ||
              p.string < 1 ||
              p.string > 6
            )
              throw RangeError('Answer outside fretboard')
        }
      }
      return [step.id, g.program(step.cues, undefined, baseline)]
    }),
  )
  let current = doc.steps[0],
    attempts = 0,
    result: Progress['result'] = 'ready'
  const solved = new Set<string>()
  const program = () => programs.get(current.id)!
  const snapshot = (): Progress => ({
    lesson: doc.id,
    step: current.id,
    clock: program().snapshot(),
    attempts,
    solved: [...solved],
    result,
  })
  function open(id: string) {
    const step = steps.get(id)
    if (!step) throw RangeError('Unknown lesson step')
    current = step
    result = 'ready'
    program().seek(0)
  }
  /** Check a single contact or unordered fingering. Score ordered phrases in the host app. */
  function submit(input: Address | Address[]) {
    const q = current.question
    if (!q) throw Error('Current step has no question')
    const answer = signature(Array.isArray(input) ? input : [input])
    const ok = q.answers.some((a) => signature(a) === answer)
    result = ok ? 'correct' : 'retry'
    if (ok) solved.add(current.id)
    attempts++
    return {
      ok,
      feedback: ok ? q.correct : q.retry,
      next: ok ? (q.pass ?? current.next) : q.fail,
    }
  }
  function next() {
    const q = current.question
    const target = q
      ? result === 'correct'
        ? (q.pass ?? current.next)
        : result === 'retry'
          ? q.fail
          : undefined
      : current.next
    if (target) open(target)
    return target
  }
  function restore(p: Progress) {
    if (
      p.lesson !== doc.id ||
      !steps.has(p.step) ||
      !Array.isArray(p.solved) ||
      p.solved.some((id) => !steps.has(id)) ||
      !Number.isInteger(p.attempts) ||
      p.attempts < 0 ||
      !['correct', 'retry', 'ready'].includes(p.result)
    )
      throw RangeError('Invalid progress')
    programs.get(p.step)!.restore(p.clock)
    current = steps.get(p.step)!
    solved.clear()
    p.solved.forEach((x) => solved.add(x))
    result = p.result
    attempts = p.attempts
  }
  return {
    open,
    next,
    submit,
    snapshot,
    restore,
    get player() {
      return program()
    },
    get step() {
      return structuredClone(current)
    },
    definition: () => structuredClone(doc),
  }
}
