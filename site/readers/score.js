// File readers supply quarter-note coordinates, independently of the audio device.
// Keep the length of a voice separate from the distance to the next attack.
export function requireScore(value, message = 'Invalid or incomplete score.') {
  if (!value) throw Error(message)
}
const clean = (text) =>
  String(text || '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim()
    .slice(0, 140)
const guitar = (p) =>
  /guitar|guitare|gitarre|guitarra/i.test(p.name) ||
  (p.program >= 24 && p.program <= 31)
export function select(parts, requested) {
  requireScore(parts.length, 'No playable pitched part was found.')
  requireScore(parts.length <= 64, 'Choose a file with at most 64 parts.')
  if (requested === undefined && parts.length > 1)
    return {
      choices: parts
        .map((p, i) => ({
          id: i,
          name: clean(p.name) || 'Part ' + (i + 1),
          guitar: guitar(p),
        }))
        .sort((a, b) => Number(b.guitar) - Number(a.guitar)),
    }
  const part = parts[requested ?? 0]
  requireScore(part, 'Choose a valid part.')
  return part
}

export function score({
  format,
  title,
  name,
  program,
  tuning,
  capo,
  notes,
  changes,
  end,
  pickup,
  swing,
  estimated = [],
}) {
  requireScore(
    notes.length && notes.length <= 20000,
    'Choose a part with 1–20,000 notes.',
  )
  requireScore(
    Number.isFinite(end) && end > 0 && end <= 40000,
    'This part is too long.',
  )
  const music = { kind: 'events', beatUnit: 4, lengthBeats: end, events: [] }
  if (capo) music.capo = capo
  if (tuning) music.tuning = tuning
  if (pickup) music.pickup = pickup
  if (swing) music.swing = swing
  if (program >= 26 && program <= 31) music.instrument = 'electric'
  const map = []
  for (const { at, bpm, meter } of changes.sort((a, b) => a.at - b.at)) {
    requireScore(Number.isFinite(at) && at >= 0)
    if (at >= end) continue
    if (!map.length || map.at(-1).beat !== at + 1) map.push({ beat: at + 1 })
    const c = map.at(-1)
    if (bpm !== undefined) {
      requireScore(
        bpm >= 1 && bpm <= 600 && (!c.bpm || Math.abs(c.bpm - bpm) < 0.001),
        'Invalid or conflicting tempo instructions.',
      )
      c.bpm = bpm
    }
    if (meter) {
      requireScore(
        !c.meter || String(c.meter) === String(meter),
        'Conflicting meters.',
      )
      c.meter = meter
    }
  }
  if (map[0]?.beat === 1) {
    const { beat, ...first } = map.shift()
    Object.assign(music, first)
  }
  if (map.length) music.changes = map
  if (!music.bpm) {
    music.bpm = 120
    estimated.push('tempo')
  }
  const events = music.events
  for (const { at, stroke, ...note } of notes.sort((a, b) => a.at - b.at)) {
    requireScore(
      Number.isFinite(at) &&
        at >= 0 &&
        at < end &&
        Number.isFinite(note.duration) &&
        note.duration > 0,
      'Invalid note timing.',
    )
    if (!events.length || Math.abs(events.at(-1).at - at) > 1e-8)
      events.push({ at, notes: [] })
    const e = events.at(-1)
    requireScore(
      e.notes.length < 6,
      'More than six notes sound together. Choose a single guitar part.',
    )
    if (stroke) {
      requireScore(
        !e.stroke || e.stroke === stroke,
        'Conflicting brush directions.',
      )
      e.stroke = stroke
    }
    if (!note.string || note.fret === undefined) estimated.push('positions')
    e.notes.push(note)
  }
  for (const [i, e] of events.entries())
    e.duration = Math.min(
      (events[i + 1]?.at ?? end) - e.at,
      Math.max(...e.notes.map((n) => n.duration)),
    )
  if (
    !events.some(
      (e) => e.stroke || e.notes.some((n) => n.technique === 'palmMute'),
    ) &&
    events.some((e) => e.notes.length > 1 && e.notes.length <= 4)
  )
    music.style = 'fingerstyle'
  const heading = clean(title)
  return {
    data: { music, ...(heading && { title: heading }) },
    info: { format, part: clean(name), estimated: [...new Set(estimated)] },
  }
}

// Follow written repeats, including numbered endings. Refuse ambiguous jumps
// and cap the expanded output before copying any large repeated passage.
export function measures(part, bars) {
  requireScore(bars.length && bars.length <= 10000, 'Check the measure count.')
  let start = 0,
    pass = 1,
    completed = false,
    previous,
    end = 0,
    pickup,
    steps = 0,
    open = false
  let writtenTempo = 120
  const initialTempo = bars.map((bar) => {
    const initial = writtenTempo
    for (const t of bar.tempo) writtenTempo = t.bpm
    return initial
  })
  let lastBar = -1
  const notes = [],
    changes = [],
    tied = new Map()
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    requireScore(++steps <= 10000, 'Repeat expansion exceeds 10,000 measures.')
    if (completed && !b.endings?.length) {
      pass = 1
      completed = false
    }
    if (b.forward && i !== start) {
      requireScore(!open, 'Nested repeats need to be unfolded before import.')
      start = i
      open = true
      pass = 1
    }
    if (!b.endings?.length || b.endings.includes(pass)) {
      requireScore(
        b.length > 0 && Number.isFinite(b.length),
        'Invalid measure ' + (i + 1),
      )
      const full = (b.meter[0] * 4) / b.meter[1]
      if (steps === 1) {
        if (b.length < full - 1e-7) pickup = b.length
      } else if (b.length < full - 1e-7 && i !== bars.length - 1) {
        throw Error(
          'Short measure ' +
            (i + 1) +
            '. Check the pickup or unfold the repeats.',
        )
      }
      if (String(previous) !== String(b.meter))
        changes.push({ at: end, meter: b.meter })
      previous = b.meter
      if (lastBar !== i - 1 && !b.tempo.some((t) => t.at === 0))
        changes.push({ at: end, bpm: initialTempo[i] })
      lastBar = i
      for (const t of b.tempo) {
        requireScore(
          t.at >= 0 && t.at <= b.length,
          'Tempo marking outside its measure.',
        )
        changes.push({ at: end + t.at, bpm: t.bpm })
      }
      requireScore(
        notes.length + b.notes.length <= 20000 && changes.length <= 10000,
        'This expanded score is too large.',
      )
      for (const { tieIn, tieOut, tieKey, ...n } of b.notes) {
        n.at += end
        if (tieIn) {
          const prev = tied.get(tieKey)
          requireScore(
            prev && Math.abs(prev.at + prev.duration - n.at) < 1e-6,
            'A tie has no matching sustained note.',
          )
          prev.duration = n.at + n.duration - prev.at
          if (!tieOut) tied.delete(tieKey)
        } else {
          notes.push(n)
          if (tieOut) tied.set(tieKey, n)
        }
      }
      end += b.length
    }
    if (b.times) {
      requireScore(
        Number.isInteger(b.times) && b.times >= 1 && b.times <= 64,
        'Check the repeat count.',
      )
      if (pass < b.times) {
        pass++
        i = start - 1
      } else {
        start = i + 1
        completed = true
        open = false
      }
    }
  }
  requireScore(!tied.size, 'A tie is missing its destination.')
  return score({ ...part, notes, changes, end, pickup })
}
