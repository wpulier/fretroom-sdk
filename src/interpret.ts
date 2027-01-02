import type { ResolvedEvent, ResolvedNote, Intent } from './authoring.ts'

// Only the private comparison runner changes these, in an isolated JS realm
// before resolving any input. The public player has no experiment switches.
export const performanceProfile: {
  interpret: boolean
  instrument: 'legacy' | 'samples' | 'physical' | 'hybrid'
} = { interpret: true, instrument: 'hybrid' }

type Touch = Intent
const plain = (n: ResolvedNote) =>
  (!n.technique || n.technique === 'pluck') &&
  !n.slideTo &&
  !n.bend &&
  !n.vibrato

// Flex only contiguous estimates. Tempo, phrase boundaries, measured
// onsets, swing, changes and note-specific articulations remain anchors.
export function phraseTiming(events: ResolvedEvent[], unmetered: boolean) {
  if (!performanceProfile.interpret) return
  for (let i = 1; i < events.length - 1; i++) {
    const prev = events[i - 1],
      e = events[i],
      next = events[i + 1]
    if (
      [prev, e, next].some(
        (x) =>
          !x.estimated ||
          x.notes.length !== 1 ||
          x.sectionId !== e.sectionId ||
          x.occurrence !== e.occurrence ||
          x.instrument !== e.instrument ||
          x.style !== e.style ||
          x.notes[0].duration !== undefined ||
          !plain(x.notes[0]),
      ) ||
      Math.abs(e.beat - Math.round(e.beat)) < 1e-6 ||
      e.duration < 100 ||
      prev.duration < 100 ||
      Math.abs(prev.at + prev.duration - e.at) > 1e-4 ||
      Math.abs(e.at + e.duration - next.at) > 1e-4
    )
      continue
    const note = e.notes[0]
    if (note.string >= 4 && note.midi < 54) continue
    const lift = next.notes[0].midi - note.midi
    const amount = e.style === 'fingerstyle' ? 0.018 : 0.032
    const delay =
      Math.min(11, Math.min(e.duration, prev.duration) * amount) *
      (lift > 0 ? -1 : lift < 0 ? 1 : 0)
    if (delay) e.performedAt = e.at + delay
  }
  // Preserve the earlier unmetered textTab API where at follows playback.
  if (unmetered)
    for (const [i, e] of performanceEvents(events).entries()) {
      const original = events[i]
      original.writtenAt = original.at
      original.at = e.at
      original.duration = e.duration
    }
}

export function performanceEvents(events: ResolvedEvent[]) {
  return events.map((e, i) => {
    const next = events[i + 1]
    const at = e.performedAt ?? e.at
    const shift =
      next?.performedAt === undefined ? 0 : next.performedAt - next.at
    return at === e.at && !shift
      ? e
      : { ...e, at, duration: e.duration + (e.at - at) + shift }
  })
}

// A short fretted upper neighbour resolving to its starting contact can
// use a single stroke. Keep this proposal separate from the editable TAB.
// The grip solver must be able to keep the lower finger under the hammer.
export function ornaments(events: ResolvedEvent[]) {
  const result = new Map<ResolvedNote, 'hammer' | 'pull'>()
  if (!performanceProfile.interpret) return result
  for (let i = 1; i + 1 < events.length; i++) {
    const a = events[i - 1],
      b = events[i],
      c = events[i + 1]
    if (
      b.duration > 175 ||
      a.duration > 210 ||
      b.duration < 75 ||
      a.duration < 75 ||
      b.instrument !== 'electric' ||
      b.style === 'fingerstyle' ||
      [a, b, c].some(
        (e) =>
          !e.estimated ||
          e.notes.length !== 1 ||
          e.sectionId !== b.sectionId ||
          e.occurrence !== b.occurrence ||
          e.input.velocity !== undefined ||
          e.input.stroke ||
          e.notes.some(
            (n) =>
              !plain(n) ||
              n.technique ||
              n.player ||
              n.finger ||
              n.duration !== undefined ||
              n.velocity !== undefined ||
              n.vibrato !== undefined,
          ),
      )
    )
      continue
    const [lo, hi, back] = [a.notes[0], b.notes[0], c.notes[0]]
    if (
      lo.string !== hi.string ||
      back.string !== lo.string ||
      !lo.fret ||
      hi.fret <= lo.fret ||
      hi.fret - lo.fret > 3 ||
      lo.fret !== back.fret
    )
      continue
    result.set(hi, 'hammer')
    result.set(back, 'pull')
    i += 2
  }
  return result
}

const topOf = (e: ResolvedEvent) => Math.max(...e.notes.map((n) => n.midi))
const dissonance = [0, 1, 0.56, 0.18, 0.14, 0.42, 1, 0, 0.45, 0.28, 0.68, 0.93]

// Group by breaths, cadential holds and section boundaries. A local
// bass pedal supplies harmonic context even on an unkeyed TAB.
// Compare contour and rhythm across transpositions to answer repeated lines.
export function interpretation(events: ResolvedEvent[]) {
  const plan = new Map<ResolvedNote, Touch>()
  if (!performanceProfile.interpret) return plan
  const motifs = new Map<string, number>()
  let i = 0,
    phrase = 0
  while (i < events.length) {
    const start = events[i]
    if (!start.notes.length) {
      i++
      continue
    }
    let end = i,
      summit = i,
      high = -Infinity
    while (end < events.length) {
      const e = events[end]
      if (
        !e.notes.length ||
        e.sectionId !== start.sectionId ||
        e.occurrence !== start.occurrence ||
        e.beat - start.beat >= 16 ||
        (end >= i + 3 &&
          e.beat - start.beat >= 4 &&
          events[end - 1].duration >= 1.85 * events[end - 2].duration) ||
        e.instrument !== start.instrument ||
        (end > i && e.at - events[end - 1].at > 1.5 * e.beatMs)
      )
        break
      end++
    }
    const contour = events.slice(i, end)
    const motif = contour
      .map((e) =>
        [
          topOf(e) - topOf(start),
          Math.round((12 * e.duration) / e.beatMs),
          e.notes.length,
        ].join('/'),
      )
      .join(',')
    const repetition = contour.length >= 3 ? (motifs.get(motif) ?? 0) : 0
    motifs.set(motif, repetition + 1)
    let pedal: number | undefined
    const tension = contour.map((e, index) => {
      const bass = Math.min(...e.notes.map((n) => n.midi))
      if (bass < 54 && (e.notes.length > 1 || e.style === 'fingerstyle'))
        pedal = bass
      const top = topOf(e)
      const harmonic =
        pedal === undefined ? 0 : dissonance[(top - pedal + 120) % 12]
      const jump = index
        ? Math.min(1, Math.abs(top - topOf(contour[index - 1])) / 7)
        : 0
      const stress = 0.7 * harmonic + 0.3 * jump
      const weight = top + 3 * stress + Math.min(1, e.duration / e.beatMs)
      if (weight > high) {
        high = weight
        summit = i + index
      }
      return stress
    })
    phrase++
    for (let j = i; j < end; j++) {
      const e = events[j]
      const top = Math.max(...e.notes.map((n) => n.midi))
      const build =
        j <= summit
          ? (j - i) / Math.max(1, summit - i)
          : (end - j - 1) / Math.max(1, end - summit - 1)
      const accent = Number.isInteger(e.beat) ? 0.045 : -0.035
      const prev = j > i ? events[j - 1] : undefined
      const next = j + 1 < end ? events[j + 1] : undefined
      const solo = e.notes.length === 1 && !e.input.chord && !e.input.frets
      const approach =
        solo && prev?.notes.length === 1 ? prev.notes[0] : undefined
      // In a broken chord the inner strings are accompaniment even
      // when they are the only attack in their column. Require a nearby
      // bass and a separate higher voice in the same short picking figure.
      let inner = false
      if (solo && (e.style === 'fingerstyle' || e.style === 'hybrid')) {
        const note = e.notes[0]
        if (
          note.string > 1 &&
          note.string <= 4 &&
          plain(note) &&
          e.duration <= e.beatMs
        ) {
          let low = false,
            upper = false
          for (let k = Math.max(i, j - 3); k < Math.min(end, j + 4); k++) {
            const other = events[k]
            if (
              Math.abs(other.at - e.at) > 1.5 * e.beatMs ||
              other.style !== e.style
            )
              continue
            for (const x of other.notes) {
              if (x.string >= 4 && x.midi < 54 && x.string > note.string)
                low = true
              if (x.string < note.string && x.midi >= note.midi + 4)
                upper = true
            }
          }
          inner = low && upper
        }
      }
      // In chord rhythm the pick returns with less energy on an
      // unstressed brush. A change of shape restores the full attack.
      const brush = !solo && e.style === 'pick' && !e.input.stroke
      const echoChord =
        brush &&
        prev?.notes.length === e.notes.length &&
        e.notes.every((n) =>
          prev.notes.some((m) => m.string === n.string && m.midi === n.midi),
        )
      const rebound = !echoChord
        ? 0
        : Number.isInteger(e.beat)
          ? -0.018
          : -0.095
      for (const n of e.notes) {
        const bass = n.string >= 4 && n.midi < 54 && !inner
        const melody = !bass && !inner && n.midi === top
        const base = bass ? 0.71 : melody ? 0.77 : inner ? 0.61 : 0.57
        // A short repeated attack is a response to the preceding stroke.
        // Give an arriving melody note more weight than its approach,
        // especially when it lands above a simultaneous bass.
        const echo = approach?.midi === n.midi && e.duration <= e.beatMs
        const arrival = approach && Math.abs(n.midi - approach.midi) >= 3
        const long = !next || e.duration > next.duration * 1.4
        const emphasis = !melody
          ? 0
          : echo
            ? Number.isInteger(e.beat)
              ? -0.035
              : -0.105
            : !solo && !e.input.stroke
              ? 0.045
              : arrival && (long || j === summit)
                ? 0.065
                : next && next.duration >= 1.6 * e.duration
                  ? -0.075
                  : 0
        const stress = tension[j - i]
        const answer = repetition ? (repetition % 2 ? -0.047 : 0.023) : 0
        const contourGain = melody
          ? 0.15 * build + 0.066 * stress + answer
          : bass
            ? 0.045 * build
            : 0.034 * build - 0.045 * stress + answer * 0.4
        const touch: Touch = {
          phrase,
          repetition,
          tension: stress,
          role: bass ? 'bass' : melody ? 'melody' : 'accompaniment',
          velocity:
            n.velocity ??
            e.input.velocity ??
            Math.min(
              0.96,
              base +
                accent +
                emphasis +
                rebound +
                contourGain -
                (j === end - 1 && j > i ? 0.055 : 0),
            ),
        }
        // A fretted landing after a line has space for delayed finger
        // vibrato. Never override an explicit gesture, even a written false.
        if (
          prev &&
          approach &&
          melody &&
          plain(n) &&
          n.vibrato === undefined &&
          n.fret > 0 &&
          n.string <= 3 &&
          Math.min(n.duration ?? e.duration, e.duration) >= 520 &&
          e.instrument === 'electric' &&
          e.style !== 'fingerstyle' &&
          (!n.player || n.player === 'pick') &&
          e.duration >= 520 &&
          j >= i + 2 &&
          (j === summit || !next) &&
          n.midi !== approach.midi &&
          e.duration >= 1.5 * prev.duration
        ) {
          const time = Math.min(n.duration ?? e.duration, e.duration)
          const bloom = Math.max(0, Math.min(1, (time - 1000) / 900))
          touch.vibratoDepth =
            (j === summit ? 0.26 : 0.18) + bloom * (0.18 + 0.14 * stress)
          touch.vibratoRate =
            4.85 + 0.45 * build + 0.36 * stress - 0.24 * bloom + answer * 3
        }
        plan.set(n, touch)
        // A sweep can leave a low pedal behind for a treble answer. An
        // independent open middle string can bridge a broken chord without
        // allocating another pad. Avoid turning a scale into a held chord.
        const openInner = inner && !n.fret && e.style === 'fingerstyle'
        const pickedPedal =
          bass &&
          e.style === 'pick' &&
          n.string >= 5 &&
          n.midi === Math.min(...e.notes.map((x) => x.midi)) &&
          !e.notes.some(
            (x) => x.technique === 'dead' || x.technique === 'palmMute',
          ) &&
          !e.input.stroke &&
          !e.input.frets &&
          !e.input.chord &&
          (!solo || n.midi + 7 <= (next ? topOf(next) : 0))
        if (
          (!bass && !openInner) ||
          n.duration !== undefined ||
          !plain(n) ||
          e.input.stroke ||
          e.input.chord ||
          e.input.frets ||
          !(
            e.style === 'fingerstyle' ||
            e.style === 'hybrid' ||
            n.player === 'thumb' ||
            pickedPedal
          )
        )
          continue
        const budget = openInner ? 1 : pickedPedal ? 1.5 : 2
        let until = e.at + e.duration
        for (let k = j + 1; k < events.length && k <= j + 6; k++) {
          const next = events[k]
          if (
            next.at > until + 0.001 ||
            next.at - e.at >= budget * e.beatMs ||
            next.instrument !== e.instrument ||
            next.capo !== e.capo ||
            next.tuning.some((v, l) => v !== e.tuning[l]) ||
            !next.notes.length ||
            // A full treble chord can roll the index into a silent barre.
            // Carry the bass into that grip only for a written hold.
            next.notes.length >= 3 ||
            next.input.stroke ||
            next.input.chord ||
            next.input.frets ||
            next.notes.some(
              (m) =>
                m.string >= n.string ||
                (pickedPedal
                  ? m.midi - n.midi < (next.notes.length > 1 ? 3 : 7)
                  : m.string >= 4) ||
                !plain(m) ||
                (n.fret && m.fret && Math.abs(n.fret - m.fret) > 3),
            )
          )
            break
          until = Math.max(
            until,
            Math.min(e.at + budget * e.beatMs, next.at + next.duration),
          )
        }
        if (until > e.at + e.duration) touch.ring = until - e.at
      }
    }
    i = end
  }
  return plan
}
