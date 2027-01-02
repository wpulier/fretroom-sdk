// Extra notes are optional. Validating a grip can require posing the entire hand.
import { planFingerings } from './sdk/guitar.js'

// Test additions together with all occupied strings. Ghosts never acquire
// finger numbers or get written into the performance.
function extension(a, chord, start, count) {
  if (!chord?.shape?.length || !a.contacts.some((c) => c.silent)) return []
  const frets = a.contacts.map((c) => (c.display ? c.fret : c.display))
  const candidates = []
  const fingers = Object.fromEntries(
    a.contacts.filter((c) => c.finger).map((c) => [c.string, c.finger]),
  )
  for (const [i, f] of frets.entries()) {
    if (f !== null) continue
    for (let j = start; j < start + count; j++) {
      const fret = j + a.capo,
        midi = a.tuning[i] + fret
      if (chord.shape.includes(midi % 12)) candidates.push({ i, fret, midi })
    }
  }
  const ghosts = []
  // A nearby extension is sufficient. Don't search for every possible voicing.
  const occupied = frets.filter((f) => f > a.capo)
  const adjacent = (n) =>
    Math.max(n.fret, ...occupied) - Math.min(n.fret, ...occupied) <= 4
  const anchor = a.contacts.find((c) => c.display > 0)?.fret ?? start
  const rank = (n) =>
    (n.midi % 12 === chord.root ? -4 : 0) + Math.abs(n.fret - anchor)
  for (const n of candidates.sort((a, b) => rank(a) - rank(b))) {
    if (frets[n.i] !== null || !adjacent(n)) continue
    frets[n.i] = n.fret
    try {
      planFingerings([
        {
          instrument: a.instrument,
          capo: a.capo,
          frets,
          fingers,
          requireBodyClearance: true,
        },
      ])
      ghosts.push({ string: 6 - n.i, display: n.fret - a.capo, midi: n.midi })
    } catch {
      frets[n.i] = null
    }
  }
  return ghosts
}

onmessage = ({ data: { key, grip, chord, start, count } }) => {
  postMessage({ key, ghosts: extension(grip, chord, start, count) })
}
