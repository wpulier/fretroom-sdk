import { planFingerings, resolveMusic, pitchClass } from './sdk/guitar.js'

// Each candidate uses one string displacement throughout the selection.
// Reassigning each attack independently would break barres, sustained notes,
// slides and legato. The player checks the resulting actions a second time.
export function explore(cues, timeline, from, to, semitones) {
  const selected = timeline.actions.filter((a) => a.at >= from && a.at < to)
  const first = selected[0]
  if (!first || !selected.some((a) => a.strikes.length))
    throw Error('Select a passage with a sounding note.')
  if (first.strikes.some((s) => ['hammer', 'pull'].includes(s.type)))
    throw Error('Include the note before the hammer-on or pull-off.')
  if (
    selected.some(
      (a) =>
        a.instrument !== first.instrument ||
        a.capo !== first.capo ||
        String(a.tuning) !== String(first.tuning),
    )
  )
    throw Error('Choose a passage with one tuning, capo and guitar.')
  if (
    semitones === 0 &&
    selected.some((a) => a.strikes.some((s) => s.type === 'harmonic'))
  )
    throw Error('Moving a harmonic to another string would change its sound.')
  const { tuning, capo, instrument } = first
  const last = instrument === 'electric' ? 22 : 20
  const sources = new Map(selected.map((a) => [a.at, a]))
  const passage = cues.filter((c) => c.at >= from && c.at < to)
  for (const offset of semitones ? [0] : [1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
    const shift = (s, f) =>
      f + tuning[6 - s] - tuning[6 - s - offset] + semitones
    const remap = (values, slide = false) =>
      Object.fromEntries(
        Object.entries(values).map(([s, n]) => [
          +s + offset,
          slide ? shift(+s, n) : n,
        ]),
      )
    try {
      const steps = selected.map((a) => {
        const frets = Array(6).fill(null)
        for (const c of a.contacts) {
          if (c.silent) continue
          const s = c.string + offset,
            fret = shift(c.string, c.fret)
          if (s < 1 || s > 6 || fret < capo || fret > last) throw RangeError()
          frets[6 - s] = fret === capo ? 0 : fret
        }
        return { instrument, capo, frets }
      })
      const events = steps.flatMap(({ frets }) =>
        frets.some((f) => f !== null)
          ? [{ frets: frets.map((f) => (f ? f - capo : f)) }]
          : [],
      )
      const valid = resolveMusic({
        kind: 'events',
        instrument,
        tuning,
        capo,
        events,
      })
      if (!valid.ok) continue
      const fingers = planFingerings(steps)
      const copy = structuredClone(passage)
      for (const c of copy) {
        const a = sources.get(c.at)
        delete c.caption
        if (c.restIndex) c.restIndex = c.restIndex.map((s) => s + offset)
        if (a) {
          const i = a.index - first.index
          c.set = {
            ...c.set,
            ...steps[i],
            tuning: [...tuning],
            fingers: fingers[i],
            roles: {},
          }
        }
        if (c.set) {
          const st = c.set
          if (st.root !== undefined)
            st.root = (pitchClass(st.root) + semitones + 12) % 12
          for (const key of ['slides', 'bends', 'vibrato'])
            if (st[key]) st[key] = remap(st[key], key === 'slides')
          st.markers = []
        }
        for (const action of c.actions ?? []) {
          if (action.string) action.string += offset
          if (action.strings)
            action.strings = action.strings
              .map((s) => s + offset)
              .filter((s) => s >= 1 && s <= 6)
          if (action.articulations)
            action.articulations = remap(action.articulations)
        }
      }
      if (from) copy.unshift({ at: 0, set: copy[0].set })
      copy.push({ at: to })
      return copy
    } catch {
      /* Try the other direction on the neck. */
    }
  }
  throw Error(
    semitones
      ? 'The shifted passage is out of reach on this guitar.'
      : 'No different position keeps these pitches and held strings together.',
  )
}
