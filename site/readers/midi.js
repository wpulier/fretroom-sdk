import { requireScore as check, score, select } from './score.js'

// Standard MIDI files use big-endian fields and four-byte variable-length deltas.
// Retain integer ticks until the final conversion. Tracks and channels stay separate.
export function midi(bytes, choice) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let pos = 0,
    limit = bytes.length,
    budget = 150000
  const take = (n) => {
    const at = pos
    pos += n
    check(pos <= limit, 'Truncated MIDI data.')
    return at
  }
  const byte = () => bytes[take(1)],
    int = () => v.getUint32(take(4)),
    short = () => v.getUint16(take(2))
  function variable() {
    let x = 0
    for (let n = 0; n < 4; n++) {
      const b = byte()
      x = x * 128 + (b & 127)
      if (b < 128) return x
    }
    throw Error('Invalid MIDI time or event length.')
  }
  check(int() === 0x4d546864 && int() === 6, 'Invalid MIDI header.')
  const format = short(),
    count = short(),
    ppq = short()
  check(
    (format === 0 && count === 1) ||
      (format === 1 && count > 0 && count <= 128),
    'Use a standard Type 0 or Type 1 MIDI file.',
  )
  check(
    ppq > 0 && ppq < 32768,
    'Export MIDI with ticks per quarter note instead of SMPTE time.',
  )
  const changes = [],
    tracks = []
  let end = 0,
    title
  for (let i = 0; i < count; i++) {
    limit = bytes.length
    check(int() === 0x4d54726b, 'Missing MIDI track.')
    const size = int()
    check(pos + size <= limit, 'Truncated MIDI track.')
    limit = pos + size
    let tick = 0,
      last = 0,
      name,
      finished = false
    const channels = new Map()
    while (pos < limit) {
      check(--budget >= 0, 'Too many MIDI events.')
      tick += variable()
      const at = tick / ppq
      check(at <= 40000, 'MIDI exceeds the playback budget.')
      let status = byte()
      if (status < 128) {
        pos--
        status = last
      }
      last = status < 240 ? status : 0
      if (status === 255) {
        const type = byte(),
          n = variable(),
          p = take(n)
        if (type === 47) {
          check(n === 0 && pos === limit, 'Invalid end of track.')
          finished = true
        }
        if (type === 81) {
          check(n === 3)
          const us = (bytes[p] << 16) + (bytes[p + 1] << 8) + bytes[p + 2]
          changes.push({ at, bpm: 60000000 / us })
        }
        if (type === 88) {
          check(n === 4)
          changes.push({ at, meter: [bytes[p], 2 ** bytes[p + 1]] })
        }
        if (type === 3) {
          name = new TextDecoder().decode(
            bytes.subarray(p, p + Math.min(256, n)),
          )
          if (!i) title = name
        }
        continue
      }
      if (status === 240 || status === 247) {
        take(variable())
        continue
      }
      check(status >= 128 && status < 240, 'Invalid MIDI running status.')
      const op = status >> 4,
        ch = status & 15,
        k = byte(),
        value = op === 12 || op === 13 ? 0 : byte()
      check(k < 128 && value < 128, 'Invalid MIDI data byte.')
      if (ch === 9) continue
      if (!channels.has(ch))
        channels.set(ch, { ch, held: new Map(), pedal: [], notes: [] })
      const part = channels.get(ch)
      const finish = (n) => {
        n.duration = (tick - n.tick) / ppq
        delete n.tick
      }
      if (op === 12) part.program = k
      if (op === 14 && (value !== 64 || k))
        part.error = 'Pitch wheel bends need a notated guitar part.'
      if (op === 11 && k === 64) {
        part.sustain = value >= 64
        if (!part.sustain) {
          part.pedal.forEach(finish)
          part.pedal = []
        }
      }
      if (op === 9 && value) {
        if (part.held.has(k))
          part.error = 'Ambiguous overlapping notes on the same MIDI channel.'
        const note = { pitch: k, velocity: value / 127, at, tick }
        part.held.set(k, note)
        part.notes.push(note)
      } else if (op === 8 || op === 9) {
        const note = part.held.get(k)
        if (!note) part.error = 'MIDI release without a matching attack.'
        else if (part.sustain) part.pedal.push(note)
        else finish(note)
        part.held.delete(k)
      }
    }
    check(finished, 'Missing MIDI end of track.')
    end = Math.max(end, tick / ppq)
    for (const part of channels.values()) {
      if (!part.notes.length) continue
      part.pedal.forEach((n) => {
        n.duration = (tick - n.tick) / ppq
        delete n.tick
      })
      part.name = (name || 'Track ' + (i + 1)) + ' · Channel ' + (part.ch + 1)
      tracks.push(part)
    }
  }
  check(pos === bytes.length, 'Unexpected bytes after MIDI tracks.')
  const part = select(tracks, choice)
  if (part.choices) return part
  check(!part.error, part.error)
  check(!part.held.size, 'A MIDI note has no release.')
  return score({ ...part, format: 'MIDI', changes, end, title })
}
