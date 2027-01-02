import { readReply, isInstructions } from './handoff.js'
import { chordsIn } from './harmony.js'
import { timed, quarters } from './rhythm.js'

const row = /^\s*([a-g][#b♯♭]?)?\s*\|([^\n]*)$/i
const heading =
  /^\s*\[?(intro|verse|pre-?chorus|chorus|bridge|solo|outro|refrain|interlude)(\s+\d+)?\]?:?\s*(?:[x×](\d+))?\s*$/i
const standard = [40, 45, 50, 55, 59, 64]
const looksTab = (line) => row.test(line) && /[-\dx]/i.test(line)
export function looksMusical(input) {
  if (input.length > 1000000) return false
  const lines = input.split(/\r?\n/)
  return (
    lines.filter(looksTab).length >= 5 ||
    lines.some((line) => {
      if (line.length > 4096) return false
      const words = line.split(/[ |\t]+/).filter(Boolean)
      return (
        words.length >= 2 &&
        words.every((w) =>
          /^\[?[A-G][#b]?(?:m|maj|min|sus|add|dim|aug|\d)*\]?$/.test(w),
        )
      )
    })
  )
}
export function tuningOf(text) {
  if (/^(standard|e standard)$/i.test(text)) return standard
  if (/^drop\s*d$/i.test(text)) return [38, ...standard.slice(1)]
  if (/^(half step down|e[b♭] standard)$/i.test(text))
    return standard.map((n) => n - 1)
  const tokens = text.split(/[\s,-]+/)
  const pitches = tokens.length === 6 ? tokens : text.match(/[A-Ga-g][#b♯♭]?/g)
  if (
    pitches?.length !== 6 ||
    pitches.some((p) => !/^[A-Ga-g][#b♯♭]?$/.test(p)) ||
    pitches.join('') !== text.replace(/[\s,-]/g, '')
  )
    throw Error(
      'Write the tuning as six notes from low to high, such as D A D G B E.',
    )
  return pitches.map((s, i) => {
    const pc =
      'C D EF G A B'.indexOf(s[0].toUpperCase()) +
      (s.length === 1 ? 0 : 'b♭'.includes(s[1]) ? -1 : 1)
    return standard[i] + ((pc - standard[i] + 126) % 12) - 6
  })
}
function readHeader(line, fields) {
  const set = (name, value) => {
    if (
      fields[name] !== undefined &&
      JSON.stringify(fields[name]) !== JSON.stringify(value)
    )
      throw Error('Conflicting ' + name + ' markings. Keep one per section.')
    fields[name] = value
    return true
  }
  const part = line.match(
    /^(title|artist|tempo|bpm|tuning|capo|meter|time(?: signature)?|style|instrument|rhythm|swing)\s*(?:[:=]\s*|\s+)(.+)$/i,
  )
  const key = part?.[1].toLowerCase(),
    value = (part?.[2] ?? line).trim()
  if (key === 'title' || key === 'artist' || key === 'rhythm')
    return set(key, value)
  if (
    key === 'tempo' ||
    key === 'bpm' ||
    (!key && /^(?:♩\s*=\s*\d|\d+(?:\.\d+)?\s*bpm$)/i.test(value))
  ) {
    const m = /^(?:♩\s*=\s*)?(\d+(?:\.\d+)?)\s*(?:bpm)?$/i.exec(value)
    if (!m || +m[1] < 1 || +m[1] > 600) throw Error('Check the tempo in BPM.')
    return set('bpm', +m[1])
  }
  if (key === 'tuning') return set('tuning', tuningOf(value))
  if (key === 'capo') {
    const m = /^(?:on\s+)?(?:fret\s+)?(\d+)(?:st|nd|rd|th)?(?:\s+fret)?$/i.exec(
      value,
    )
    if (!m && !/^(none|no capo)$/i.test(value))
      throw Error('Specify the capo fret.')
    return set('capo', m ? +m[1] : 0)
  }
  if (
    key === 'meter' ||
    key?.startsWith('time') ||
    (!key && /^\d+\/\d+$/.test(value))
  ) {
    quarters(value)
    set('beatUnit', 4)
    return set('meter', value.split('/').map(Number))
  }
  if (key === 'style') {
    const style = /^(fingerstyle|fingerpicking|fingers)$/i.test(value)
      ? 'fingerstyle'
      : /^(pick|flatpick|strumming)$/i.test(value)
        ? 'pick'
        : /^hybrid$/i.test(value) && 'hybrid'
    if (!style) throw Error('Specify fingerstyle, pick or hybrid.')
    return set('style', style)
  }
  if (key === 'instrument') return set(key, value.toLowerCase())
  if (key === 'swing') {
    if (!/^(yes|2:1|off|no|straight)$/i.test(value))
      throw Error('Specify swing 2:1 or straight.')
    return set('swing', /^(yes|2:1)$/i.test(value) ? 2 / 3 : 0.5)
  }
  return false
}

// Use measured spacing only when every measure supports a common grid.
// Frets with two digits occupy one attack and never create another beat.
function inferBars(lines, columns, meter) {
  const bars = []
  let cursor = 0
  for (let i = 0; i < lines.length; i += 6) {
    const body = lines[i].split('|').slice(1)
    if (body.at(-1) === '') body.pop()
    if (!meter && body.length < 2) return
    let start = 0
    for (const bar of body) {
      const parts = []
      while (cursor < columns.length) {
        const { line, column } = columns[cursor].notes[0].location
        const at = column - lines[line - 1].indexOf('|') - 2
        if (line > i + 6 || at >= start + bar.length) break
        parts.push(at - start)
        cursor++
      }
      if (!parts.length) return
      bars.push({ parts, width: bar.length })
      start += bar.length + 1
    }
  }
  if (cursor !== columns.length || !bars.length) return
  const size = quarters(meter?.join('/'))
  const grid =
    bars.length > 1 &&
    bars.every(
      (b) =>
        b.width === bars[0].width &&
        b.parts[0] === 0 &&
        [1, 2, 3, 4, 6, 8].includes(b.width / size),
    )
  let index = 0
  const events = []
  for (const [j, { parts, width }] of bars.entries()) {
    const t = (i) => (grid ? (parts[i] ?? width) / width : i / parts.length)
    for (let i = 0; i < parts.length; i++)
      events.push({
        ...columns[index++],
        estimate: { at: (j + t(i)) * size, duration: (t(i + 1) - t(i)) * size },
        at: (j + t(i)) * size,
        duration: (t(i + 1) - t(i)) * size,
      })
  }
  return events
}

function notation(text, parseTab) {
  const lines = text.split(/\r?\n/).map((line) => line.trimEnd())
  const tab = lines.filter(looksTab).length >= 5
  const common = {},
    sections = []
  let section = { fields: {}, lines: [] }
  const finish = () => {
    if (section.lines.length) sections.push(section)
  }
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim()
    if (!line) continue
    if (line.length > 8192)
      throw Error('Split long lines of TAB into shorter systems.')
    const head = heading.exec(line)
    if (head) {
      if (head[3] && !Number(head[3]))
        throw Error('Repeat counts must be positive.')
      finish()
      section = {
        name: head[1] + (head[2] ?? ''),
        repeat: Number(head[3] ?? 1),
        fields: {},
        lines: [],
      }
      continue
    }
    const fields = section.name ? section.fields : common
    if (readHeader(line, fields)) continue
    if (tab && !row.test(raw)) {
      const rhythm = line.replaceAll('|', ' ').trim()
      if (/^(?:r?[whqes]\.?t?\s+)+r?[whqes]\.?t?$/i.test(rhythm)) {
        fields.rhythm = [fields.rhythm, rhythm.toLowerCase()]
          .filter(Boolean)
          .join(' ')
        continue
      }
      if (/^x[1-9]\d*$/i.test(line)) {
        section.repeat = +line.slice(1)
        continue
      }
      if (
        !section.lines.length &&
        !sections.length &&
        !section.name &&
        !common.title &&
        !/[:=|]/.test(line) &&
        !/^(tempo|capo|bpm|tuning)\b/i.test(line)
      ) {
        common.title = line
        continue
      }
      throw Error(
        'Line ' +
          (index + 1) +
          ' · Check this annotation or move it outside the TAB.',
      )
    }
    section.lines.push(raw)
  }
  finish()
  if (!sections.length) return
  const { title, artist, rhythm, ...defaults } = common
  const estimates = []
  const passages = sections.map(({ name, repeat, fields, lines }, i) => {
    const estimated = new Set()
    const { rhythm: localRhythm, ...options } = fields
    const setup = { ...defaults, ...options }
    if (!setup.bpm) estimated.add('tempo')
    let music
    if (tab) {
      if (lines.length % 6)
        throw Error(
          'Complete the six strings of TAB in ' +
            (name || 'section ' + (i + 1)) +
            '.',
        )
      const labels = lines.slice(0, 6).map((l) => row.exec(l)[1])
      if (!setup.tuning && labels.every(Boolean)) {
        const tuning = tuningOf(labels.reverse().join(' '))
        if (String(tuning) !== String(standard)) {
          setup.tuning = tuning
          estimated.add('tuning')
        }
      }
      const raw =
        sections.length === 1 &&
        text.split(/\r?\n/).every((l) => !l.trim() || row.test(l))
          ? text
          : lines.join('\n')
      let columns
      try {
        columns = parseTab(raw, setup.tuning)
      } catch (e) {
        const loc = e.issue?.location
        throw Error(
          (loc ? 'Line ' + loc.line + ', column ' + loc.column + ' · ' : '') +
            e.message,
        )
      }
      const written = localRhythm ?? rhythm
      if (written && rhythm && sections.length > 1)
        throw Error('Give a rhythm for each section separately.')
      if (written) {
        const { events, beats } = timed(columns, {
          rhythm: written.toLowerCase(),
          meter: setup.meter?.join('/'),
        })
        music = {
          kind: 'events',
          ...setup,
          beatUnit: 4,
          events,
          lengthBeats: beats,
        }
      } else {
        estimated.add('rhythm')
        const events = inferBars(
          lines,
          parseTab(lines.join('\n'), setup.tuning),
          setup.meter,
        )
        music = events
          ? { kind: 'events', ...setup, beatUnit: 4, events }
          : { kind: 'textTab', text: raw, ...setup }
      }
      if (
        music.kind === 'events' &&
        !music.style &&
        columns.some((c) => c.notes.length > 1 && c.notes.length <= 4)
      )
        music.style = 'fingerstyle'
    } else {
      if (rhythm || localRhythm)
        throw Error(
          'For a chord sheet, write lengths next to the chords, such as C:2 G:2.',
        )
      if (
        lines.some(
          (l) => /(?:^|\s)[.%/-](?:\s|$)/.test(l) && chordsIn(l).length,
        )
      )
        throw Error(
          'Write each chord explicitly instead of a repeat or beat marker.',
        )
      const chords = chordsIn(lines.join('\n'))
      if (!chords.length)
        throw Error(
          'I couldn’t read the music. Paste a chord sheet, six-line TAB or Fretroom JSON.',
        )
      if (chords.some((c) => !c.includes(':'))) estimated.add('rhythm')
      const sheet = lines
        .map((line) => {
          if (!line.includes('|')) return line
          const bar = quarters(setup.meter?.join('/'))
          return line
            .split('|')
            .map((group) => {
              if (!group.trim()) return ''
              const names = chordsIn(group)
              if (!names.length || /(?:^|\s)[.%/-](?:\s|$)/.test(group))
                throw Error('Write each chord in the bar explicitly.')
              if (names.length < 2 || names.every((c) => c.includes(':')))
                return group
              if (
                names.some((c) => c.includes(':')) ||
                (bar / names.length) % 0.5
              )
                throw Error('Specify a duration for each chord in this bar.')
              return names.map((c) => c + ':' + bar / names.length).join(' ')
            })
            .join('|')
        })
        .join('\n')
      music = { kind: 'sheet', text: sheet, ...setup }
    }
    estimates.push([...estimated])
    return {
      name: name || 'Section ' + (i + 1),
      ...(repeat && repeat !== 1 && { repeat }),
      music,
    }
  })
  const music =
    passages.length === 1 && !passages[0].repeat && !sections[0].name
      ? passages[0].music
      : { kind: 'song', sections: passages }
  return {
    data: { music, ...(title && { title }) },
    info: {
      format: tab ? 'TAB' : 'Chords',
      estimated: [...new Set(estimates.flat())],
      ...(estimates.length > 1 && {
        bySection: Object.fromEntries(estimates.entries()),
      }),
      ...(artist && { artist }),
    },
  }
}

// Retain the words and chord spellings. Only a duration may change here.
export function sheetTiming(text, lengths) {
  const input = chordsIn(text)
  const values = lengths
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (
    values.length !== input.length ||
    values.some((n) => !Number.isFinite(n) || n <= 0 || n > 128 || n % 0.5)
  )
    throw Error(
      'Give each chord a duration in quarter notes, in steps of half a beat.',
    )
  let index = 0
  const mark = (word) => word.split(':')[0] + ':' + values[index++]
  const revised = text
    .split('\n')
    .map((line) => {
      if (!chordsIn(line).length) return line
      if (!line.includes('[')) return line.replace(/[^\s|]+/g, mark)
      return line.replace(/\[([^\]]+)\]/g, (all, word) =>
        chordsIn(all).length ? '[' + mark(word) + ']' : all,
      )
    })
    .join('\n')
  const expected = input.map((word, i) => word.split(':')[0] + ':' + values[i])
  if (JSON.stringify(chordsIn(revised)) !== JSON.stringify(expected))
    throw Error(
      'Couldn’t line up those lengths with the chords. Check the sheet.',
    )
  return revised
}

export function importMusic(text, parseTab) {
  if (new TextEncoder().encode(text).length > 1000000)
    throw Error('Choose music up to 1 MB.')
  if (text.includes('\0'))
    throw Error('Choose text TAB, a chord sheet or Fretroom JSON.')
  const input = text.trim()
  if (
    !input.includes('{') &&
    (input.length - input.replaceAll('\n', '').length > 20000 ||
      input.split('\n').some((line) => line.length > 8192))
  )
    throw Error('Split long lines of TAB into shorter systems.')
  const score =
    input.match(/^```(?:tab|txt)?\s*\n([\s\S]*?)```$/i)?.[1]?.trim() ?? input
  if (
    !isInstructions(input) &&
    !/[{]|#v\d+=|```/.test(score) &&
    !/^https?:/i.test(score)
  ) {
    const result = notation(score, parseTab)
    if (result) return result
  }
  const data = readReply(text)
  const raw = data.music ?? data
  return {
    data,
    info: {
      format: raw.kind === 'textTab' ? 'TAB' : 'Fretroom',
      estimated:
        raw.kind === 'textTab' && !raw.onsets
          ? ['rhythm', ...(!raw.bpm ? ['tempo'] : [])]
          : [],
    },
  }
}

// Never use an uploaded option as consent. The SDK's opt-in correction mode
// remains available to authors outside the studio.
export function strictMusic(music) {
  const clean = structuredClone(music)
  delete clean.correct
  if (clean.kind === 'song')
    for (const section of clean.sections) delete section.music.correct
  return clean
}

export function checkBudget(data) {
  let nodes = 0,
    events = 0
  function visit(x, depth) {
    if (++nodes > 160000 || depth > 40)
      throw Error('This document is too complex. Split it into smaller pieces.')
    if (x && typeof x === 'object') {
      for (const [k, v] of Object.entries(x)) {
        if (['__proto__', 'prototype', 'constructor'].includes(k))
          throw Error('Invalid document field.')
        visit(v, depth + 1)
      }
    }
  }
  visit(data, 0)
  function count(m, repeat = 1) {
    if (m?.kind === 'song') {
      for (const s of m.sections) count(s.music, repeat * (s.repeat ?? 1))
      return
    }
    if (!Number.isInteger(repeat) || repeat < 1 || repeat > 1024)
      throw Error('Check the repeat count.')
    const size =
      m?.events?.length ??
      m?.notes?.length ??
      (m?.kind === 'textTab'
        ? (m.text.match(/\d+|x/gi)?.length ?? 0)
        : m?.kind === 'sheet'
          ? chordsIn(m.text).length
          : m?.kind === 'progression'
            ? m.chords.length * (m.beatsPerChord ?? m.meter?.[0] ?? 4)
            : 1)
    events += repeat * size
    if (!Number.isFinite(events) || events > 20000)
      throw Error('Split the score into shorter pieces before opening it.')
  }
  for (const piece of data.items ?? [data]) count(piece.music ?? piece)
}

// Materialize a suggestion on a fresh score. Revalidation must succeed with
// all correction flags removed, including in repeated sections.
export function suggestPosition(music, issue) {
  if (
    !['STRING_CONFLICT', 'POSITION_CONFLICT'].includes(issue?.code) ||
    !issue.suggestion ||
    !Number.isInteger(issue.noteIndex)
  )
    return
  const copy = strictMusic(music)
  let p = copy,
    id = issue.eventId,
    section,
    repeat
  if (p.kind === 'song') {
    const [key, rep, name] = id.split('/')
    section = p.sections.find((s, i) => String(s.id ?? i) === key)
    if (!section) return
    p = section.music
    id = name
    repeat = +rep + 1
  }
  const event = p.events?.find((e, i) => (e.id ?? 'event-' + (i + 1)) === id)
  if (!event) return
  let changed = event
  if (section && (section.repeat > 1 || section.variations?.[repeat]?.[id])) {
    const row = ((section.variations ??= {})[repeat] ??= {})
    changed = row[id] ??= structuredClone(event)
  }
  const note = changed.notes?.[issue.noteIndex]
  if (!note || typeof note !== 'object') return
  const { string, fret } = issue.suggestion
  const decision = {
    event: issue.eventId,
    note: issue.noteIndex,
    from: { string: note.string, fret: note.fret },
    to: { string, fret },
  }
  Object.assign(note, { string, fret })
  return { music: copy, decision }
}
