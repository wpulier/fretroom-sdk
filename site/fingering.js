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
          ...(a.type === 'dead' && { dead: true }),
          ...(a.type === 'palmMute' && { palmMute: true }),
        })
      }
    }
  }
  return out
}

/** Where a string that rings is bent, let go, slid along or shaken, as a TAB writes it. */
export function gestures(cues, duration) {
  const out = []
  let frets = [],
    bends = {},
    slides = {},
    shaken = {}
  for (const { at, set } of cues) {
    if (at >= duration) break
    if (!set) continue
    if (set.vibrato) {
      for (const s of Object.keys(set.vibrato).map(Number))
        if (!shaken[s]) out.push({ at, s, shake: true })
      shaken = set.vibrato
    }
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

// The moments at which something is struck, which are the columns of a TAB, with what the
// left hand holds then.
function columns(cues, duration = Infinity) {
  const out = []
  let grip, frets
  for (const [index, { at, set, actions = [] }] of cues.entries()) {
    if (at >= duration) break
    if (set?.frets || set?.fingers) grip = index
    frets = set?.frets ?? frets
    const strings = new Set(actions.flatMap(reached))
    if (frets && strings.size) out.push({ grip, frets, strings })
  }
  return out
}
/**
 * What somebody has chosen, as it stands in a file: the column in which the note is first
 * struck, counted from 1, its string, its fret and the finger.
 */
export function choicesOf(cues, chosen, duration) {
  const out = [],
    said = new Set()
  for (const [i, { grip, frets, strings }] of columns(cues, duration).entries())
    for (const string of [...strings].sort()) {
      const finger = chosen[grip]?.[string],
        note = grip + ':' + string
      if (finger === undefined || said.has(note)) continue
      said.add(note)
      out.push({ column: i + 1, string, fret: frets[6 - string], finger })
    }
  return out
}
/**
 * The cues with these fingers on them. A choice is left out when the hand no longer holds
 * that fret on that string in its column, and when no hand can do it. The string need not be
 * struck there: a strumming pattern may begin with the bass note alone.
 */
export function withChoices(cues, choices, { duration, instrument, plan }) {
  const all = columns(cues, duration),
    wishes = new Map()
  for (const choice of choices) {
    const { column, string, fret, finger } = choice ?? {},
      here = all[column - 1]
    if (!fret || here?.frets[6 - string] !== fret) continue
    // One finger over several strings is one choice.
    const id = here.grip + ':' + finger
    if (!wishes.has(id))
      wishes.set(id, { index: here.grip, finger, strings: [] })
    wishes.get(id).strings.push(string)
  }
  let made = { cues, chosen: {} }
  const give = (wish) => {
    const { chosen } = made
    const more = {
      ...{ everywhere: false, duration, instrument },
      plan,
      chosen,
    }
    const next = refinger(made.cues, { ...wish, ...more })
    made = next ?? made
    return !!next
  }
  for (const wish of wishes.values())
    if (!give(wish) && wish.strings.length > 1)
      for (const s of wish.strings) give({ ...wish, strings: [s] })
  return made
}
