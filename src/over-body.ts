import type { Kind, Spec } from './music.ts'
import { smooth, type Motion } from './performance.ts'
import type { Finger } from './program.ts'

// Up the neck the body closes in on the hand. Fingertips still reach the high
// frets through the cutaway with the thumb behind the neck. A finger lying
// across the strings cannot, and brings the hand out over the body sooner.
const last: Record<Kind, { tips: number; barre: number }> = {
  acoustic: { tips: 369, barre: 310 },
  electric: { tips: 409, barre: 431 },
}
// A barre lies square across the strings, so the other knuckles stand in a row
// toward the bridge. Past these frets the body takes the room they need.
export const lastBarre: Record<Kind, number> = { acoustic: 12, electric: 16.5 }
/** Whether the body leaves no room for a barre. Fingers reaching past it bring
 * the palm along, so each fret they reach costs half a fret of the barre. So
 * does the lowest string, on the far side of the neck. */
export function barreTooHigh(
  spec: Spec,
  motions: Pick<Motion, 's' | 'fret'>[],
  fingers: Record<number, Finger>,
) {
  const at = motions.filter((m) => fingers[m.s] === 1).map((m) => m.fret)
  if (at.length < 2 || at.some((f) => f !== at[0])) return false
  const beyond = Math.max(...motions.map((m) => m.fret)) - at[0]
  const across = motions.some((m) => m.s === 6 && fingers[6] === 1) ? 1 : 0
  return at[0] + (beyond + across) / 2 > lastBarre[spec.id]
}
// Where the middle finger would fall in an open hand, from each finger's fret.
export const lane = [0, -24, 0, 20, 38]
export function handAt(
  spec: Spec,
  grip: Iterable<[number, { z: number; amount: number }]>,
) {
  let z = 0.02 * 0.28 * spec.scale,
    sum = 0.02
  for (const [i, g] of grip) {
    z += g.amount * (g.z - lane[i])
    sum += g.amount
  }
  return z / sum
}
// Crossing the neck for a low string, the outer fingers need the palm further
// along, so the body stops them sooner.
const further = [0, 0, 0, 10, 34]
export function crossing(motions: Motion[], fingers: Record<number, Finger>) {
  let sum = 0,
    n = 0
  for (const { s } of motions) {
    const i = fingers[s]
    if (!i || i === 'T') continue
    sum += further[i] * smooth((s - 1.5) / 3)
    n++
  }
  return n ? sum / n : 0
}
// Where the hand is, in millimetres past the place where it changes over.
function past(
  spec: Spec,
  motions: Motion[],
  fingers: Record<number, Finger>,
  capo: number,
) {
  const grip = new Map<number, { z: number; amount: number }>()
  let lying = 0
  for (const { s, fret } of motions) {
    const i = fingers[s] ?? 0
    if (fret <= capo || !i || i === 'T') continue
    const z = spec.scale * (1 - 2 ** (-fret / 12)) - 5
    const held = grip.get(i)
    if (i === 1 && held && Math.abs(held.z - z) < 1) lying = 1
    grip.set(i, { z, amount: 1 })
  }
  const held = motions.filter((m) => m.fret > capo)
  const { tips, barre } = last[spec.id]
  return (
    handAt(spec, grip) + crossing(held, fingers) - tips - (barre - tips) * lying
  )
}
// Whether a grip brings the hand out over the body, from the notes alone.
export const reachesOver = (...grip: Parameters<typeof past>) =>
  past(...grip) > 0
// Before that the body already takes away the space around the hand.
export const closeToBody = (...grip: Parameters<typeof past>) =>
  smooth((past(...grip) + 60) / 45)
