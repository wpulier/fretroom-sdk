import type { ResolvedEvent, ResolvedNote } from './authoring.ts'

// Only the private comparison runner changes these, in an isolated JS realm
// before resolving any input. The public player has no experiment switches.
export const performanceProfile: {
  interpret: boolean
  instrument: 'legacy' | 'samples' | 'physical' | 'hybrid'
} = { interpret: true, instrument: 'hybrid' }

type Touch = { velocity: number; ring?: number; vibratoDepth?: number }
const plain = (n: ResolvedNote) =>
  (!n.technique || n.technique === 'pluck') &&
  !n.slideTo &&
  !n.bend &&
  !n.vibrato

// Keep the grid and the start and end of every phrase fixed. Only inferred
// offbeats in single-line lead passages have room to move.
export function phraseTiming(events: ResolvedEvent[]) {
  if (!performanceProfile.interpret) return
  for (let i = 1; i < events.length - 1; i++) {
    const prev = events[i - 1],
      e = events[i],
      next = events[i + 1]
    if (
      e.instrument !== 'electric' ||
      e.style === 'fingerstyle' ||
      [prev, e, next].some(
        (x) =>
          !x.generated ||
          x.notes.length !== 1 ||
          x.section !== e.section ||
          x.instrument !== e.instrument ||
          x.notes[0].duration !== undefined ||
          !plain(x.notes[0]),
      ) ||
      Number.isInteger(e.beat) ||
      e.duration < 120 ||
      prev.duration < 120
    )
      continue
    const lift = next.notes[0].midi - e.notes[0].midi
    const delay =
      Math.min(9, e.duration * 0.024) * (lift > 0 ? -1 : lift < 0 ? 1 : 0)
    e.at += delay
    prev.duration += delay
    e.duration -= delay
  }
}

// Shape an arc up to the melodic high point in each group of up to eight
// beats. Each role uses its own range. No random offsets or playback state.
export function interpretation(events: ResolvedEvent[]) {
  const plan = new Map<ResolvedNote, Touch>()
  if (!performanceProfile.interpret) return plan
  let i = 0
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
        e.section !== start.section ||
        e.beat - start.beat >= 8 ||
        e.instrument !== start.instrument ||
        (end > i && e.at - events[end - 1].at > 1.5 * e.beatMs)
      )
        break
      for (const n of e.notes)
        if (n.midi > high) {
          high = n.midi
          summit = end
        }
      end++
    }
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
      const approach = solo && prev?.notes.length === 1 ? prev.notes[0] : undefined
      // In a broken chord the inner strings are accompaniment even
      // when they are the only attack in their column. Require a nearby
      // bass and a separate higher voice in the same short picking figure.
      let inner = false
      if (solo && (e.style === 'fingerstyle' || e.style === 'hybrid')) {
        const note = e.notes[0]
        if (note.string > 1 && note.string <= 4 && plain(note) && e.duration <= e.beatMs) {
          let low = false, upper = false
          for (let k = Math.max(i, j - 3); k < Math.min(end, j + 4); k++) {
            const other = events[k]
            if (Math.abs(other.at - e.at) > 1.5 * e.beatMs || other.style !== e.style) continue
            for (const x of other.notes) {
              if (x.string >= 4 && x.midi < 54 && x.string > note.string) low = true
              if (x.string < note.string && x.midi >= note.midi + 4) upper = true
            }
          }
          inner = low && upper
        }
      }
      for (const n of e.notes) {
        const bass = n.string >= 4 && n.midi < 54
        const melody = !bass && !inner && n.midi === top
        const base = bass ? 0.71 : melody ? 0.77 : inner ? 0.61 : 0.57
        // A short repeated attack is a response to the preceding stroke.
        // Give an arriving melody note more weight than its approach,
        // especially when it lands above a simultaneous bass.
        const echo = approach?.midi === n.midi && e.duration <= e.beatMs
        const arrival = approach && Math.abs(n.midi - approach.midi) >= 3
        const long = !next || e.duration > next.duration * 1.4
        const emphasis =
          !melody ? 0
          : echo ? (Number.isInteger(e.beat) ? -0.035 : -0.105)
          : !solo && !e.input.stroke ? 0.045
          : arrival && (long || j === summit) ? 0.065
          : next && next.duration >= 1.6 * e.duration ? -0.075
          : 0
        const touch: Touch = {
          velocity:
            n.velocity ??
            e.input.velocity ??
            Math.min(
              0.96,
              base +
                accent +
                emphasis +
                build * (bass ? 0.06 : 0.12) -
                (j === end - 1 && j > i ? 0.055 : 0),
            ),
        }
        // A fretted landing after a line has space for delayed finger
        // vibrato. Never override an explicit gesture, even a written false.
        if (
          prev && approach && melody && plain(n) && n.vibrato === undefined &&
          n.fret > 0 && n.string <= 3 && n.duration === undefined &&
          e.instrument === 'electric' && e.style !== 'fingerstyle' &&
          (!n.player || n.player === 'pick') && e.duration >= 520 &&
          j >= i + 2 && (j === summit || !next) &&
          n.midi !== approach.midi && e.duration >= 1.5 * prev.duration
        )
          touch.vibratoDepth = j === summit ? 0.26 : 0.18
        plan.set(n, touch)
        // An explicit onset fixes the attack, not the release. A written
        // note duration wins, even if it equals the event step.
        // Never assume the fretting hand can span an arbitrary new grip.
        if (
          !bass ||
          n.duration !== undefined ||
          !plain(n) ||
          e.input.stroke ||
          e.input.chord ||
          e.input.frets ||
          !(
            e.style === 'fingerstyle' ||
            e.style === 'hybrid' ||
            n.player === 'thumb'
          )
        )
          continue
        let until = e.at + e.duration
        for (let k = j + 1; k < events.length && k <= j + 6; k++) {
          const next = events[k]
          if (
            next.at > until + 0.001 ||
            next.at - e.at >= 2 * e.beatMs ||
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
                m.string >= 4 ||
                !plain(m) ||
                (n.fret && m.fret && Math.abs(n.fret - m.fret) > 3),
            )
          )
            break
          until = Math.max(
            until,
            Math.min(e.at + 2 * e.beatMs, next.at + next.duration),
          )
        }
        if (until > e.at + e.duration) touch.ring = until - e.at
      }
    }
    i = end
  }
  return plan
}
