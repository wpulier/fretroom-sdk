import electric from '../public/models/electric.json' with { type: 'json' }
import acoustic from '../public/models/acoustic.json' with { type: 'json' }
import known from './known-grips.json' with { type: 'json' }
import type { Kind, Spec } from './music.ts'
import { gripIssue, gripTools } from './grip-fit.ts'
import { barreTooHigh } from './over-body.ts'
import type { Finger } from './program.ts'
import type { Shape } from './chart.ts'
import { finish } from './turns.ts'

export class UnplayableGrip extends RangeError {}

export type FingeringStep = {
  frets: Shape
  fingers?: Readonly<Record<number, Finger>>
  capo?: number
  /** Validate against this guitar's string paths, radii and fret positions. */
  instrument?: Kind
  /** Reject a position if no grip clears the guitar body, heel and headstock. */
  requireBodyClearance?: boolean
}

type Point = { string: number; fret: number; d: number }
export type Grip = {
  fingers: Record<number, Finger>
  pads: Point[]
  position: number
  score: number
  cost: number
  assessed?: boolean
  sharedIndex?: boolean
  parent: number
}

export const models = { electric, acoustic } as unknown as Record<Kind, Spec>
const indexEffort = 1.75,
  interiorEffort = 6
const mm = (f: number, scale: number) => scale * (1 - 2 ** (-f / 12))
export function candidates(
  { frets, fingers = {}, capo = 0 }: FingeringStep,
  spec: Spec,
) {
  if (
    !spec ||
    !Array.isArray(frets) ||
    frets.length !== 6 ||
    !Number.isInteger(capo) ||
    capo < 0 ||
    capo > spec.frets ||
    !Array.from(frets).every((f) =>
      f == null
        ? f === null
        : Number.isInteger(f) && f >= 0 && f <= spec.frets && (!f || f >= capo),
    ) ||
    Object.entries(fingers).some(
      ([s, d]) => !/^[1-6]$/.test(s) || ![1, 2, 3, 4, 'T'].includes(d),
    )
  )
    throw new RangeError('Invalid fingering input')
  const notes = frets.flatMap((f, i) =>
    f && f > capo ? [{ string: 6 - i, fret: f }] : [],
  )
  const choices: Grip[] = []
  const firstPosition =
    notes.length >= 2 &&
    notes.every((n) => n.fret <= capo + 3) &&
    frets.some((f) => f === 0 || f === capo)
  const lowest = Math.min(...notes.map((n) => n.fret))
  const pads: Point[] = []
  const ids = { ...fingers }
  function visit(i: number, cost: number) {
    if (i === notes.length) {
      const bases = pads.filter((p) => p.d).map((p) => p.fret - p.d + 1)
      const pos = bases.length
        ? bases.reduce((a, b) => a + b, 0) / bases.length
        : 0
      const span = bases.reduce((n, f) => n + (f - pos) ** 2, 0)
      // Prefer one finger per fret in open position. Leave the little
      // finger relaxed if the ring can cover the same treble note.
      if (firstPosition) {
        for (const p of pads)
          if (p.d) cost += 1.05 * Math.abs(p.fret - capo - p.d)
        // A wide repeated fret across an open chord is easier to brace
        // with the middle and ring than stretching a short little finger.
        for (const p of pads)
          if (
            p.d === 4 &&
            pads.some((q) => q.fret === p.fret && q.string - p.string >= 4)
          )
            cost += 9
      }
      const barre = pads.filter((p) => p.d === 1)
      if (
        barre.length > 1 &&
        barre[0].fret === lowest &&
        notes.length >= 4 &&
        barre.at(-1)!.string === 1 &&
        notes.some((n) => n.fret > lowest)
      )
        cost -= 3.5
      if (barre.length > 1 && notes.length <= 4) {
        // A barre across an interior mute removes control of that mute.
        // Prefer independent pads for separated chord voices.
        const across = frets.slice(
          6 - barre[0].string,
          7 - barre.at(-1)!.string,
        )
        if (across.includes(null)) cost += 12
        else if (barre.at(-1)!.string !== 1) cost += interiorEffort
      }
      choices.push({
        score: 0,
        pads: pads.slice(),
        fingers: { ...ids },
        position: pos,
        cost: cost + 0.24 * span + Math.max(0, 1 + capo - pos) * 3,
        parent: -1,
      })
      return
    }
    const { string, fret } = notes[i]
    const fixed = fingers[string]
    for (const digit of fixed ? [fixed] : ([1, 2, 3, 4] as const)) {
      const d = digit === 'T' ? 0 : digit
      let effort = cost + d * 0.065
      let shared = false
      for (const p of pads) {
        if (!d || !p.d) continue
        if (p.d === d) {
          // A barre may run under a higher finger or across a muted string.
          // An intervening open or lower note makes that barre impossible.
          // Only the index has a multi-pad rail. A partial barre can
          // resolve crowding even when four separate digits are available.
          if (d !== 1 && (!fixed || !fingers[p.string])) {
            effort = Infinity
            break
          }
          if (
            p.fret !== fret ||
            (!fixed && fret !== lowest) ||
            frets
              .slice(7 - p.string, 6 - string)
              .some((f) => f !== null && f < fret)
          ) {
            effort = Infinity
            break
          }
          if (!shared) effort += d === 1 ? indexEffort : d === 3 ? 2.4 : 4.8
          shared = true
        } else {
          const delta = fret - p.fret
          if (delta * (d - p.d) < 0) effort += 7 * Math.abs(delta)
          if (delta === 0 && d < p.d) effort += 5.5
          const gap = Math.hypot(
            mm(fret, spec.scale) - mm(p.fret, spec.scale),
            7.6 * (p.string - string),
          )
          effort += 0.012 * Math.max(0, gap - 24 - 21 * Math.abs(d - p.d)) ** 2
        }
      }
      if (!Number.isFinite(effort)) continue
      ids[string] = digit
      pads.push({ string, fret, d })
      visit(i + 1, effort)
      pads.pop()
    }
  }
  visit(0, 0)
  return choices.sort((a, b) => a.cost - b.cost)
}

function change(a: Grip, b: Grip, scale: number) {
  if (!a.pads.length || !b.pads.length) return 0
  // Account for the wrist translation once. Charge each digit for its
  // additional travel relative to the moving hand.
  const shift = mm(b.position, scale) - mm(a.position, scale)
  let cost = Math.abs(shift) / 20
  for (const p of b.pads) {
    const anchor = a.pads.find(
      (n) => n.string === p.string && n.fret === p.fret,
    )
    if (anchor) cost += anchor.d === p.d ? -1.5 : 2.7
    // A straight index moves with the wrist. Its additional contacts
    // do not each require a separate reach from the old fingertip.
    else if (!b.sharedIndex) {
      const prior = a.pads.find((n) => n.d === p.d)
      if (prior)
        cost +=
          0.35 +
          Math.hypot(
            mm(p.fret, scale) - mm(prior.fret, scale) - shift,
            8 * (prior.string - p.string),
          ) /
            30
    }
  }
  return cost
}

// The grips of every chord by name are tried once, when the SDK is made, and come with it.
// `tools/known-grips.mjs` writes that list and checks it against the hand.
export const issues = [
  '',
  'joint',
  'intersection',
  'body',
  ...[1, 2, 3, 4, 5, 6].map((s) => 'string ' + s),
]
function tried(kind: Kind) {
  const all = new Map<string, string>()
  const shapes: Record<string, string> = known[kind]
  for (const [frets, list] of Object.entries(shapes))
    for (const word of list.split(' ')) {
      const [digits, code] = word.split(':')
      all.set('0/' + frets + '/' + digits, issues[+code])
    }
  return all
}
// In a chord no finger reaches past a higher one to a fret further up. Slim fingers may
// fit there, but nobody holds a guitar that way.
const crossed = ({ pads }: Grip) =>
  pads.length > 3 &&
  pads.some((a) => pads.some((b) => a.d && a.d < b.d && a.fret > b.fret))
/** Tries a grip on the hand: what is wrong with it, or nothing. */
export function tryGrip(step: FingeringStep, grip: Grip, spec: Spec) {
  const capo = step.capo ?? 0
  const motions = step.frets.flatMap((f, i) =>
    f === null ? [] : [{ s: 6 - i, fret: f || capo, bend: 0 }],
  )
  // Where the body leaves a barre no room, it is the reason for whatever else
  // goes wrong with the hand that is squeezed in there. The elbow hangs, so how the arm
  // is drawn has no say in which fingers play a chord.
  return barreTooHigh(spec, motions, grip.fingers)
    ? 'body'
    : gripIssue({ spec, motions, capo, fingers: grip.fingers, arm: [] }) ||
        (crossed(grip) ? 'intersection' : '')
}
export const keyOf = (step: FingeringStep, { pads }: Grip) =>
  (step.capo ?? 0) +
  '/' +
  step.frets.join(',') +
  '/' +
  pads.map((p) => p.d).join('')
// A check uses actual posed vertices. Cache only the result, never a
// caller's mutable finger map or playback state. Keep different necks apart.
const tested = new WeakMap<
  Spec,
  { ready: Map<string, string>; made: Map<string, string> }
>()
/** The grips that had to be tried so far, as they did not come with the SDK. */
export const trials = (spec: Spec) => tested.get(spec)?.made ?? new Map()
function* inspect(
  step: FingeringStep,
  grip: Grip,
  spec: Spec,
): Generator<void, string> {
  if (!grip.pads.length) return ''
  let cache = tested.get(spec)
  if (!cache)
    tested.set(spec, (cache = { ready: tried(spec.id), made: new Map() }))
  const key = keyOf(step, grip)
  const prior = cache.ready.get(key) ?? cache.made.get(key)
  if (prior !== undefined) return prior
  yield* gripTools(spec.id)
  yield
  const issue = tryGrip(step, grip, spec)
  const { made } = cache
  if (made.size >= 2048) made.delete(made.keys().next().value!)
  made.set(key, issue)
  return issue
}

/** Choose a path across a phrase. Six frets go low to high. The returned
 * maps use conventional string numbers. Validate the winning path against
 * the rig and re-plan if any candidate fails. */
export const planFingerings = (steps: readonly FingeringStep[]) =>
  finish(fingering(steps))
/** The same, with a pause before every grip that is tried on the hand. */
export function* fingering(
  steps: readonly FingeringStep[],
  trebleBarres?: ReadonlySet<number>,
): Generator<void, Record<number, Finger>[]> {
  if (!steps.length) return []
  const layers = steps.map((step, i) => {
    const kind = step.instrument ?? 'electric'
    if (
      step.requireBodyClearance !== undefined &&
      typeof step.requireBodyClearance !== 'boolean'
    )
      throw new RangeError('Invalid body clearance option')
    if (kind !== 'electric' && kind !== 'acoustic')
      throw new RangeError('Unknown guitar at step ' + i)
    const spec = models[kind]
    // A chord has a shape that everyone learns, and the hand goes to it. How far
    // each finger travels only decides between shapes that are about as good.
    const chord = step.frets.filter((f) => f !== null).length > 3
    const travel = chord ? 0.15 : 1
    const choices = candidates(step, spec)
    if (trebleBarres?.has(i)) {
      // Charge once to flatten the index. A short preparation can
      // continue to the high E, so it needs no interior curl. Independent
      // pads compete for space at each additional string on the same fret.
      for (const grip of choices) {
        const n = grip.pads.length
        if (grip.pads.every((p) => p.d === 1)) {
          grip.sharedIndex = true
          grip.cost -=
            indexEffort * (n - 2) + (grip.fingers[1] ? 0 : interiorEffort)
        } else grip.cost += indexEffort * (n - 1)
      }
    }
    // A small index barre costs effort to form once. When two adjacent
    // treble notes stay put under a moving lower voice it also frees a
    // finger for that line. Avoid paying for the same barre on every beat.
    const stop = step.frets[5]
    const neighbour = (d: number) => {
      const next = steps[i + d]
      return next &&
        Array.isArray(next.frets) &&
        next.frets.includes(0) &&
        next.frets.every((f) => !f) &&
        (next.instrument ?? 'electric') === kind &&
        (next.capo ?? 0) === (step.capo ?? 0)
        ? steps[i + 2 * d]
        : next
    }
    if (
      stop &&
      stop > (step.capo ?? 0) &&
      step.frets[4] === stop &&
      !step.frets.slice(0, 4).includes(stop) &&
      [neighbour(-1), neighbour(1)].some(
        (other) =>
          other &&
          (other.instrument ?? 'electric') === kind &&
          (other.capo ?? 0) === (step.capo ?? 0) &&
          Array.isArray(other.frets) &&
          other.frets[5] === stop &&
          other.frets[4] === stop &&
          !other.frets.slice(0, 4).includes(stop) &&
          step.frets
            .slice(0, 4)
            .some(
              (f, j) =>
                f !== other.frets[j] &&
                Math.max(f ?? 0, other.frets[j] ?? 0) > stop,
            ),
      )
    ) {
      for (const grip of choices) {
        if (grip.fingers[1] === 1 && grip.fingers[2] === 1)
          grip.cost -= indexEffort + 0.45
      }
    }
    return { spec, step, travel, choices, reason: '' }
  })
  // Do not deform the mesh for every permutation. A rejected candidate
  // cannot occur on any valid path, so discarding it and solving again
  // yields the same minimum as evaluating every candidate in advance.
  for (;;) {
    for (const [i, layer] of layers.entries()) {
      if (!layer.choices.length)
        throw new UnplayableGrip(
          'Unplayable fingering at step ' +
            i +
            (layer.reason ? ' (' + layer.reason + ')' : ''),
        )
      const last = layers[i - 1]?.choices
      for (const grip of layer.choices) {
        grip.score = grip.cost
        if (!last) continue
        let best = Infinity
        for (let k = 0; k < last.length; k++) {
          const trial =
            last[k].score +
            layer.travel * change(last[k], grip, layer.spec.scale)
          if (trial < best) {
            best = trial
            grip.parent = k
          }
        }
        grip.score += best
      }
    }
    const last = layers.at(-1)!.choices
    let k = last.reduce(
      (best, g, j) => (g.score < last[best].score ? j : best),
      0,
    )
    const result: Record<number, Finger>[] = []
    let retry = false
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i],
        g = layer.choices[k]
      const issue = g.assessed ? '' : yield* inspect(layer.step, g, layer.spec)
      g.assessed = true
      if (issue === 'body' && !layer.step.requireBodyClearance) {
        // Keep an authored high position representable even if every
        // available posture intersects the guitar. Applications that require
        // clearance can reject these steps before constructing a score.
        g.cost += 80
        retry = true
      } else if (issue) {
        // A body rejection means a grip passed the other checks. Keep
        // that actionable reason if worse permutations also fail.
        if (layer.reason !== 'body') layer.reason = issue
        layer.choices.splice(k, 1)
        retry = true
      }
      result[i] = g.fingers
      k = g.parent
    }
    if (!retry) return result
  }
}
