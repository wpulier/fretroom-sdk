// Which finger holds each note of a list of cues, and the same cues with another
// finger on one of them. `plan` is planFingerings of the SDK.

const all = [6, 5, 4, 3, 2, 1]
const sameShape = (a, b) => a.frets.every((f, i) => f === b.frets[i])
const reached = ({ type, string, strings = all }) =>
  type === 'mute' ? [] : string ? [string] : strings
// A finger nearer the thumb never holds a higher fret than the ones beyond it. The
// planner only avoids that, and a hand can hardly do it.
export const crossed = ({ frets, fingers }) =>
  Object.entries(fingers).some(([s, a]) =>
    Object.entries(fingers).some(
      ([r, b]) => a < b && frets[6 - s] > frets[6 - r],
    ),
  )

/** Every shape the left hand takes: its cue, frets, fingers and struck strings. */
export function grips(cues, instrument, plan) {
  const list = []
  let capo = 0
  for (const [index, { at, set, actions = [] }] of cues.entries()) {
    capo = set?.capo ?? capo
    if (set?.frets || set?.fingers)
      list.push({
        index,
        at,
        capo,
        instrument,
        frets: set.frets ?? list.at(-1)?.frets ?? all.map(() => null),
        fingers: { ...set.fingers },
        struck: new Set(),
      })
    for (const s of actions.flatMap(reached)) list.at(-1)?.struck.add(s)
  }
  // Where the author leaves a finger out, the SDK plans the piece as a whole, or
  // each shape alone when one of them cannot be held.
  const open = ({ frets, fingers, capo }) =>
    frets.some((f, i) => f > capo && !fingers[6 - i])
  if (list.some(open)) {
    try {
      plan(list).forEach((fingers, i) => (list[i].fingers = fingers))
    } catch {
      for (const g of list.filter(open))
        try {
          g.fingers = plan([g])[0]
        } catch {}
    }
  }
  return list
}

/** The notes of the TAB, each with its finger and the cue that puts it there. */
export function written(cues, duration, held) {
  const out = []
  let next = 0,
    grip
  for (const [i, { at, actions = [] }] of cues.entries()) {
    if (at >= duration) break
    while (held[next]?.index <= i) grip = held[next++]
    if (!grip) continue
    for (const a of actions) {
      const strings = reached(a).filter(
        (s) => a.type !== 'strum' || grip.frets[6 - s] != null,
      )
      if (a.type === 'strum') out.push({ at, sweep: a.direction, strings })
      for (const s of strings) {
        const fret = grip.frets[6 - s]
        const finger = fret > grip.capo ? grip.fingers[s] : undefined
        const how = { hammer: 'h', pull: 'p' }[a.type]
        out.push({
          at,
          s,
          fret,
          finger,
          grip: grip.index,
          ...(how && { how }),
        })
      }
    }
  }
  return out
}

/** Where a string that rings is bent, let go or slid along, as a TAB writes it. */
export function gestures(cues, duration) {
  const out = []
  let frets = [],
    bends = {},
    slides = {}
  for (const { at, set } of cues) {
    if (at >= duration) break
    if (!set) continue
    // Another grip starts straight. Nobody hears the old one let go.
    const anew = !!set.frets
    frets = set.frets ?? frets
    for (const s of [1, 2, 3, 4, 5, 6]) {
      const fret = frets[6 - s]
      if (fret == null || anew) continue
      const [bent, bend] = [bends, set.bends ?? bends].map((b) => b[s] ?? 0)
      const [from, to] = [slides, set.slides ?? slides].map((m) => m[s] ?? fret)
      if (to !== from) out.push({ at, s, text: (to > from ? '/' : '\\') + to })
      if (bend > bent) out.push({ at, s, text: 'b' + (fret + bend) })
      if (bend < bent) out.push({ at, s, text: 'r' + (fret + bend) })
    }
    bends = set.bends ?? (anew ? {} : bends)
    slides = set.slides ?? (anew ? {} : slides)
  }
  return out
}

/**
 * The cues with `finger` on `strings` in the shape of cue `index`, or null when no
 * hand can do that. `everywhere` changes the same shape wherever it comes again.
 * `chosen` holds what was asked for before, by cue.
 */
export function refinger(
  cues,
  {
    index,
    strings,
    finger,
    everywhere,
    duration,
    instrument,
    plan,
    chosen = {},
  },
) {
  const held = grips(cues, instrument, plan)
  const from = held.findIndex((g) => g.index === index)
  const wanted = new Set([from])
  const again = (g) => sameShape(g, held[from])
  if (everywhere) held.forEach((g, i) => again(g) && wanted.add(i))
  // The first shape comes again where the loop closes.
  else if (!from)
    held.forEach((g, i) => g.at >= duration && again(g) && wanted.add(i))
  // A note rings on under the shapes that follow, and a finger may be ready
  // before its note. It is one finger until the string is struck again.
  const rings = (g, note) =>
    strings.every(
      (s) =>
        !g.struck.has(s) &&
        g.frets[6 - s] === note.frets[6 - s] &&
        g.fingers[s] === note.fingers[s],
    )
  for (const i of [...wanted])
    for (const step of [-1, 1])
      for (let k = i + step; held[k] && rings(held[k], held[i]); k += step)
        wanted.add(k)

  const next = structuredClone(cues)
  const asked = structuredClone(chosen)
  const now = Object.fromEntries(strings.map((s) => [s, finger]))
  for (const i of wanted) {
    const { index, frets, fingers, struck, capo } = held[i]
    const shape = {
      instrument,
      capo,
      // An open string that nobody plays may be touched.
      frets: frets.map((f, k) => (f || struck.has(6 - k) ? f : null)),
      requireBodyClearance: true,
    }
    const mine = { ...asked[index], ...now }
    let found
    // Keep the other fingers, or at least the ones somebody chose.
    for (const keep of [{ ...fingers, ...mine }, mine, now])
      try {
        const [hand] = plan([{ ...shape, fingers: keep }])
        if (crossed({ frets, fingers: hand })) continue
        found = hand
        break
      } catch {}
    if (!found && i === from) return null
    if (!found) continue
    next[index].set.fingers = found
    asked[index] = mine
  }
  return { cues: next, chosen: asked }
}

/** The chosen fingers on `cues`, or null when these are other shapes. */
export function carry({ cues: old, chosen }, cues) {
  const [from, to] = [old, cues].map((list) => list.filter((c) => c.set?.frets))
  if (
    from.length !== to.length ||
    !to.every((c, i) => sameShape(c.set, from[i].set))
  )
    return null
  const next = structuredClone(cues),
    asked = {}
  for (const [i, c] of to.entries()) {
    const index = cues.indexOf(c),
      mine = chosen[old.indexOf(from[i])]
    next[index].set.fingers = { ...from[i].set.fingers }
    if (mine) asked[index] = mine
  }
  return { cues: next, chosen: asked }
}
