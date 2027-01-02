import { SaxesParser } from 'saxes'
import { requireScore as check, select, measures } from './score.js'

// A data-only SAX tree. No DOM, styles, network loads or entity expansion.
export function xml(bytes, validateOnly = false) {
  const parser = new SaxesParser()
  const stack = []
  let root,
    nodes = 0
  parser.on('doctype', (d) =>
    check(
      !/[\[\]]/.test(d) &&
        /^\s*(?:score-partwise|container)\s+PUBLIC\s+["']-\/\/Recordare\/\/DTD MusicXML [\d.]+ (?:Partwise|Container)\/\/EN["']\s+["']https?:\/\/(?:www\.)?(?:musicxml\.org|musicxml\.com)\/dtds\/(?:partwise|container)\.dtd["']\s*$/.test(
          d,
        ),
      'XML entities and custom document types are disabled.',
    ),
  )
  parser.on('processinginstruction', () => {
    throw Error('Embedded XML instructions are disabled.')
  })
  parser.on('opentag', (tag) => {
    check(
      ++nodes <= 180000 &&
        stack.length < 64 &&
        Object.keys(tag.attributes).length <= 64,
      'XML exceeds the score limits.',
    )
    const name = tag.name.split(':').pop()
    check(
      ![
        'script',
        'iframe',
        'object',
        'include',
        'foreignObject',
        'embed',
      ].includes(name),
      'Embedded content is disabled.',
    )
    const el = { name, a: tag.attributes, children: [], text: '' }
    if (!stack.length) root = el
    else if (!validateOnly) stack.at(-1).children.push(el)
    stack.push(el)
  })
  function text(t) {
    if (stack.length && !validateOnly) {
      const x = stack.at(-1)
      x.text += t
      check(x.text.length <= 65536, 'Text field too large.')
    }
  }
  parser.on('text', text)
  parser.on('cdata', text)
  parser.on('closetag', () => stack.pop())
  parser.write(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).close()
  check(root)
  return root
}
const all = (x, k) => x?.children.filter((n) => n.name === k) ?? []
const one = (x, k) => x?.children.find((n) => n.name === k)
const val = (x, k) => one(x, k)?.text.trim()
const num = (x, k, fallback = 0) => {
  const v = val(x, k)
  if (v === undefined) return fallback
  check(v !== '' && Number.isFinite(+v), 'Check ' + k + ' in the score.')
  return +v
}
function midi(p, base = '') {
  const step = val(p, base + 'step'),
    octave = num(p, base + 'octave', NaN),
    alter = num(p, base + 'alter')
  check(
    /^[A-G]$/.test(step) && Number.isInteger(octave) && Number.isInteger(alter),
    'Use written pitches in semitones.',
  )
  return (octave + 1) * 12 + 'C D EF G A B'.indexOf(step) + alter
}
function tempoOf(el) {
  const m = one(one(el, 'direction-type'), 'metronome')
  const sound = el.name === 'sound' ? el : one(el, 'sound')
  if (sound?.a.tempo !== undefined) return +sound.a.tempo
  if (m && val(m, 'per-minute')) {
    const unit = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }[
      val(m, 'beat-unit')
    ]
    return (
      num(m, 'per-minute') * unit * (2 - 2 ** -all(m, 'beat-unit-dot').length)
    )
  }
}
// Tempo is shared. A staff can repeat only the opening mark, and another
// staff can carry the later changes. Read each in its own division units.
function sharedTempo(parts, bars) {
  for (const { p } of parts) {
    let div = 1
    for (const [i, m] of all(p, 'measure').entries()) {
      if (!bars[i]) break
      let cursor = 0
      for (const e of m.children) {
        if (e.name === 'attributes') {
          div = num(e, 'divisions', div)
          check(div > 0 && div <= 1e7, 'Invalid MusicXML divisions.')
        } else if (e.name === 'note') {
          if (!one(e, 'chord') && !one(e, 'grace'))
            cursor += num(e, 'duration') / div
        } else if (e.name === 'forward' || e.name === 'backup') {
          cursor += ((e.name === 'backup' ? -1 : 1) * num(e, 'duration')) / div
        } else if (e.name === 'direction' || e.name === 'sound') {
          const bpm = tempoOf(e)
          if (bpm === undefined) continue
          const sound = e.name === 'sound' ? e : one(e, 'sound')
          const offset = one(sound, 'offset') ?? one(e, 'offset')
          const delta =
            !offset || offset.a.sound === 'no' ? 0 : Number(offset.text)
          const at = cursor + delta / div
          bars[i].tempo.push({ at, bpm })
        }
      }
    }
  }
  // Repeats restore the tempo at the jump target. The last chronological
  // marking in the preceding bar can come from any voice or staff.
  for (const bar of bars) {
    const marks = bar.tempo.sort((a, b) => a.at - b.at)
    bar.tempo = []
    for (const mark of marks) {
      const prev = bar.tempo.at(-1)
      if (prev && Math.abs(prev.at - mark.at) < 1e-8) {
        check(
          prev.bpm === mark.bpm,
          'Conflicting tempo instructions across parts.',
        )
      } else bar.tempo.push(mark)
    }
  }
}
function techniques(n, note) {
  const marks = one(n, 'notations'),
    tech = one(marks, 'technical')
  check(
    all(n, 'notations').length <= 1 && all(marks, 'technical').length <= 1,
    'Combine guitar instructions into one technical marking per note.',
  )
  const up = one(tech, 'up-bow'),
    down = one(tech, 'down-bow')
  check(!up || !down, 'Conflicting stroke directions.')
  if (up || down) note.stroke = up ? 'up' : 'down'
  for (const [key, field] of [
    ['string', 'string'],
    ['fret', 'fret'],
    ['fingering', 'finger'],
  ]) {
    const v = val(tech, key)
    if (v === undefined) continue
    check(
      all(tech, key).length === 1 &&
        v !== '' &&
        (!Number.isNaN(+v) || (key === 'fingering' && v === 'T')),
      'Check explicit guitar ' + key + '.',
    )
    if (key === 'fingering' && v === '0') {
      check(note.fret === undefined || note.fret === 0)
      note.fret = 0
    } else note[field] = v === 'T' ? 'T' : Number(v)
  }
  if (one(tech, 'pluck')) {
    note.player = {
      p: 'thumb',
      i: 'index',
      m: 'middle',
      a: 'ring',
      c: 'pinky',
    }[val(tech, 'pluck')]
    check(note.player, 'Unsupported plucking finger.')
  }
  const kinds = []
  if (one(tech, 'hammer-on')?.a.type === 'stop') kinds.push('hammer')
  if (one(tech, 'pull-off')?.a.type === 'stop') kinds.push('pull')
  if (one(tech, 'harmonic')) {
    check(
      !one(one(tech, 'harmonic'), 'artificial'),
      'Artificial harmonics need manual entry.',
    )
    kinds.push('harmonic')
  }
  if (val(n, 'notehead') === 'x') kinds.push('dead')
  check(kinds.length <= 1, 'Conflicting techniques on one note.')
  if (kinds.length) note.technique = kinds[0]
  const bend = one(tech, 'bend')
  if (bend) {
    check(
      !one(bend, 'release') &&
        !one(bend, 'pre-bend') &&
        all(tech, 'bend').length === 1,
      'Bend releases need manual entry.',
    )
    note.bend = num(bend, 'bend-alter')
  }
  check(
    !one(marks, 'slide') &&
      !one(marks, 'glissando') &&
      !one(marks, 'arpeggiate') &&
      !one(tech, 'tap'),
    'This technique needs manual entry before playback.',
  )
  const ties = [...all(n, 'tie'), ...all(marks, 'tied')]
  note.tieIn = ties.some((t) => ['stop', 'continue'].includes(t.a.type))
  note.tieOut = ties.some((t) => ['start', 'continue'].includes(t.a.type))
}

export function musicXML(bytes, choice) {
  const root = xml(bytes)
  check(root.name === 'score-partwise', 'Export a partwise MusicXML score.')
  const meta = new Map(
    all(one(root, 'part-list'), 'score-part').map((m) => [m.a.id, m]),
  )
  const parts = all(root, 'part').map((p, i) => {
    const item = meta.get(p.a.id)
    return {
      p,
      name: val(item, 'part-name') || 'Part ' + (i + 1),
      program: num(one(item, 'midi-instrument'), 'midi-program') - 1,
    }
  })
  const selected = select(parts, choice)
  if (selected.choices) return selected
  const { p, name, program } = selected
  const title =
    val(one(root, 'work'), 'work-title') || val(root, 'movement-title')
  let divisions = 1,
    meter = [4, 4],
    transpose = 0,
    tuning,
    capo,
    ending
  const bars = []
  for (const [i, m] of all(p, 'measure').entries()) {
    const b = { notes: [], tempo: [], meter, endings: ending }
    let cursor = 0,
      lastAt = 0,
      extent = 0
    for (const e of m.children) {
      if (e.name === 'attributes') {
        divisions = num(e, 'divisions', divisions)
        check(divisions > 0 && divisions <= 1e7, 'Invalid MusicXML divisions.')
        const time = one(e, 'time')
        if (time) {
          check(
            !cursor && all(time, 'beats').length === 1,
            'Unsupported mid-bar or composite time change.',
          )
          b.meter = meter = [num(time, 'beats'), num(time, 'beat-type')]
        }
        const tr = one(e, 'transpose')
        if (tr) transpose = num(tr, 'chromatic') + 12 * num(tr, 'octave-change')
        const details = one(e, 'staff-details')
        if (details) {
          check(
            num(details, 'staff-lines', 6) === 6 ||
              !one(details, 'staff-tuning'),
            'Choose a six-string staff.',
          )
          const setup = all(details, 'staff-tuning').sort(
            (a, b) => +a.a.line - +b.a.line,
          )
          if (setup.length) {
            const next = setup.map((s) => midi(s, 'tuning-'))
            check(
              next.length === 6 &&
                setup.every((s, i) => +s.a.line === i + 1) &&
                (!tuning || String(next) === String(tuning)) &&
                (!i || tuning),
              'Supply one six-string tuning for the part.',
            )
            tuning = next
          }
          if (one(details, 'capo')) {
            const next = num(details, 'capo')
            check(
              !i || next === (capo ?? 0),
              'Split the score at the capo change.',
            )
            capo = next
          }
        }
      } else if (e.name === 'backup' || e.name === 'forward') {
        cursor +=
          ((e.name === 'backup' ? -1 : 1) * num(e, 'duration')) / divisions
        check(cursor >= -1e-8, 'Invalid voice offset.')
        cursor = Math.max(0, cursor)
      } else if (e.name === 'direction' || e.name === 'sound') {
        const sound = e.name === 'sound' ? e : one(e, 'sound')
        check(
          !['dacapo', 'dalsegno', 'tocoda', 'fine'].some((k) => sound?.a[k]),
          'Unfold score jumps before importing.',
        )
      } else if (e.name === 'barline') {
        const repeat = one(e, 'repeat'),
          mark = one(e, 'ending')
        if (repeat?.a.direction === 'forward') b.forward = true
        if (repeat?.a.direction === 'backward') {
          b.times = Number(repeat.a.times ?? 2)
          check(b.times > 0)
        }
        if (mark?.a.type === 'start') {
          ending = b.endings = mark.a.number.split(',').map(Number)
          check(
            ending.every((n) => Number.isInteger(n) && n > 0 && n <= 64),
            'Check the alternate ending numbers.',
          )
        } else if (mark) ending = undefined
      } else if (e.name === 'note') {
        check(
          !one(e, 'grace') && !one(e, 'unpitched') && !one(e, 'cue'),
          'Grace, cue or percussion notes need a separate part.',
        )
        const duration = num(e, 'duration') / divisions
        const chord = one(e, 'chord')
        if (!chord) lastAt = cursor
        check(duration > 0, 'A note is missing its duration.')
        if (!one(e, 'rest')) {
          const pitch = midi(one(e, 'pitch')) + transpose
          const n = { at: lastAt, duration, pitch }
          techniques(e, n)
          n.tieKey = [val(e, 'voice') ?? 1, pitch, n.string].join('/')
          b.notes.push(n)
          check(b.notes.length <= 20000, 'Too many notes.')
        }
        if (!chord) cursor += duration
        extent = Math.max(extent, lastAt + duration)
      }
      extent = Math.max(extent, cursor)
    }
    const full = (meter[0] * 4) / meter[1]
    check(
      extent <= full + 1e-6,
      'Measure ' + (i + 1) + ' exceeds its written length.',
    )
    b.length = extent && (m.a.implicit === 'yes' || !i) ? extent : full
    bars.push(b)
  }
  sharedTempo(parts, bars)
  return measures(
    { format: 'MusicXML', name, title, program, tuning, capo },
    bars,
  )
}
