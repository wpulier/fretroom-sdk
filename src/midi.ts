import type { Guitar } from './guitar.ts'

export type MidiOptions = {
  /** One-based MIDI channel to physical string, e.g. {1:1,2:2}. */
  channelStrings?: Record<number, number>
  /** Prefer fingerings near this physical fret. */
  position?: number
}

/** Feed complete MIDI 1.0 channel messages from any host. No hardware requests. */
export function createMidiInput(guitar: Guitar, options: MidiOptions = {}) {
  const fixed = { ...options.channelStrings }
  const position = options.position ?? 3
  const inRange = (n: number, max: number) =>
    Number.isInteger(n) && n >= 0 && n <= max
  if (
    !inRange(position, 22) ||
    Object.entries(fixed).some(
      ([c, s]) => !inRange(+c - 1, 15) || !inRange(s - 1, 5),
    )
  )
    throw RangeError('Invalid MIDI channel, string or position')
  const notes = new Map<
    number,
    { string: number; fret: number; channel: number }
  >()
  const release = (id: number) => {
    const held = notes.get(id)
    if (!held) return false
    notes.delete(id)
    if (guitar.snapshot().frets[6 - held.string] === held.fret) {
      guitar.mute(held.string)
      guitar.fret(held.string, null)
    }
    return true
  }
  function reset(channel?: number) {
    for (const [id, n] of notes)
      if (channel == null || n.channel === channel) release(id)
  }
  function send(data: ArrayLike<number>) {
    if (!data || data.length !== 3) return false
    const status = data[0],
      pitch = data[1],
      value = data[2]
    if (!inRange(status, 255) || !inRange(pitch, 127) || !inRange(value, 127))
      return false
    const channel = 1 + (status & 15),
      type = status & 240,
      id = 128 * channel + pitch
    if (type === 176 && (pitch === 120 || pitch === 123)) {
      reset(channel)
      return true
    }
    if (type === 128 || (type === 144 && !value)) return release(id)
    if (type !== 144) return false
    const { tuning, capo, instrument } = guitar.snapshot()
    const lastFret = instrument === 'electric' ? 22 : 20
    const available = tuning
      .map((open, i) => ({ string: 6 - i, fret: pitch - open }))
      .filter(
        ({ string, fret }) =>
          fret >= capo &&
          fret <= lastFret &&
          (!fixed[channel] || fixed[channel] === string),
      )
      .sort((a, b) => Math.abs(a.fret - position) - Math.abs(b.fret - position))
    const choice = available.find(
      ({ string }) =>
        fixed[channel] ||
        ![...notes].some(([other, n]) => id !== other && n.string === string),
    )
    if (!choice) return false
    for (const [other, n] of notes)
      if (other === id || n.string === choice.string) release(other)
    const fret = choice.fret === capo ? 0 : choice.fret
    guitar.fret(choice.string, fret)
    notes.set(id, { string: choice.string, fret, channel })
    guitar.pluck(choice.string, { velocity: value / 127 })
    return true
  }
  return { send, reset }
}
