import { degreeOf, pretty, plain } from './harmony.js'

const pitches = 'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' ')
const mod = (n) => ((n % 12) + 12) % 12
export const pitch = (n) => pitches[mod(n)]
const unique = (a) => [...new Set(a)]
const tones = (a) => unique(a.map(mod))
const rootOf = (text) => {
  const [, name, accidental] = /^([A-G])([#b]?)/.exec(plain(String(text))) ?? []
  if (name)
    return mod(
      pitches.indexOf(name) + (accidental === '#' ? 1 : accidental ? -1 : 0),
    )
}
const chords = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  7: [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  add9: [0, 2, 4, 7],
}
const scales = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  'major pentatonic': [0, 2, 4, 7, 9],
  'minor pentatonic': [0, 3, 5, 7, 10],
}
const active = (c) => !c.silent && c.pressure !== 'hover'
const held = (a) => a.contacts.filter(active).map((c) => c.midi)
export const played = (a) =>
  a.strikes.filter((s) => !s.missed && s.type !== 'dead')
const attacks = (a) => played(a).map((s) => s.midi)
const strum = (a) => a.strikes.some((s) => s.stroke)
const symbol = (root, kind) => pitch(root) + kind

// Rank harmony independently of the passage scale. Sparse evidence must
// leave both thirds available, even when the bass suggests a root.
export function interpret(local, nearby = [], written, key) {
  const notes = tones(local),
    bass = mod(Math.min(...local))
  const context = tones(nearby)
  const candidates = []
  for (const root of unique([bass, ...notes, ...context]).filter(
    Number.isFinite,
  )) {
    for (const [kind, steps] of Object.entries(chords)) {
      const shape = steps.map((n) => mod(n + root))
      if (!notes.every((n) => shape.includes(n))) continue
      const missing = shape.filter((n) => !notes.includes(n))
      if (missing.length && (steps.length > 3 || !['', 'm'].includes(kind)))
        continue
      const confidence =
        4 * notes.length -
        3 * missing.length +
        (bass === root ? 2 : 0) +
        (rootOf(key) === root ? 1 : 0) +
        (missing.length && missing.every((n) => context.includes(n)) ? 2 : 0)
      candidates.push({
        name: symbol(root, kind),
        root,
        shape,
        confidence,
        missing,
      })
    }
  }
  candidates.sort((a, b) => b.confidence - a.confidence)
  const winner = candidates[0]
  const reason = notes.map(pitch).join(' · ')
  if (written && rootOf(written) !== undefined) {
    const root = rootOf(written)
    const quality = plain(written)
      .replace(/^[A-G][b#]?/, '')
      .split('/')[0]
    const shape = (chords[quality] ?? []).map((n) => mod(n + root))
    const conflict = shape.length && notes.some((n) => !shape.includes(n))
    return {
      root,
      shape,
      name: pretty(written),
      written: true,
      reason:
        'Written chord' +
        (conflict ? ' · other tones in the grip' : '') +
        ' · ' +
        reason,
      alternatives: conflict ? candidates.slice(0, 2) : [],
    }
  }
  if (!winner || notes.length < 2)
    return { reason: reason || 'No pitched notes', alternatives: [] }
  const tie = winner.confidence === candidates[1]?.confidence
  const enough =
    !winner.missing.length ||
    (winner.missing.every((n) => context.includes(n)) && !tie)
  if (!enough || tie)
    return {
      reason: reason + ' · more than one reading',
      alternatives: candidates.slice(0, 3),
    }
  return {
    ...winner,
    reason:
      reason +
      (winner.missing.length
        ? ' · nearby ' + winner.missing.map(pitch).join(', ')
        : ' · ' + pitch(bass) + ' bass'),
    alternatives: candidates.slice(1, 3),
  }
}

function scaleFor(line, key, family) {
  const pcs = tones(line)
  if (pcs.length < 5) return
  const choices = []
  for (const [name, steps] of Object.entries(scales)) {
    if (family && name !== family) continue
    if (pcs.length < steps.length - 1) continue
    for (const root of pcs) {
      const shape = steps.map((n) => mod(n + root))
      if (pcs.every((n) => shape.includes(n)))
        choices.push({
          root,
          name: pitch(root) + ' ' + name,
          shape,
          rank:
            (rootOf(key) === root ? 4 : 0) +
            (root === mod(line[0]) ? 2 : 0) +
            (root === mod(line.at(-1)) ? 2 : 0) +
            (shape.length === pcs.length ? 1 : 0),
        })
    }
  }
  choices.sort((a, b) => b.rank - a.rank)
  if (choices[0]?.rank > (choices[1]?.rank ?? 0)) return choices[0]
}

function technique(a) {
  if (a.rest || !a.strikes.length) return
  if (strum(a)) return 'Strum'
  if (a.strikes.some((s) => s.player && s.player !== 'pick'))
    return 'Fingerpick'
  return 'Pick'
}
const identity = (a) => a.strikes.map((s) => s.string).join('+') || '–'
function signature(list) {
  const home = list.flatMap(attacks)[0]
  return list
    .map((a) => [identity(a), ...attacks(a).map((n) => n - home)].join('/'))
    .join(' ')
}
function pattern(list) {
  const order = list.map(identity)
  for (let length = 2; length * 2 <= list.length; length++)
    if (order.every((s, i) => s === order[i % length]))
      return 'Repeat every ' + length
  const bass = list.flatMap((a) =>
    a.strikes.filter((s) => s.player === 'thumb').map((s) => s.string),
  )
  if (
    bass.length >= 3 &&
    bass[0] !== bass[1] &&
    bass.every((s, i) => s === bass[i % 2])
  )
    return 'Thumb ' + bass[0] + ' ↔ ' + bass[1]
  return ''
}

export function prepareGuide(timeline, piece, fields, phrases = []) {
  const all = timeline.actions.filter(
    (a) => !piece.duration || a.at < piece.duration,
  )
  const actions = all.filter(
    (a, i) =>
      i || a.strikes.length || a.rest || a.muted.length || all.length === 1,
  )
  const info = new Map()
  let part = [],
    mode,
    previous
  const segments = []
  const starts = new Map(phrases.map((p) => [p.from, p.title]))
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i],
      before = actions[i - 1]
    const next = technique(a)
    const sustained =
      next &&
      next !== mode &&
      next === technique(actions[i + 1] ?? a) &&
      i + 1 < actions.length
    if (
      part.length &&
      (part.length >= 16 ||
        starts.has(a.at) ||
        a.section !== before.section ||
        before.rest ||
        sustained ||
        a.instrument !== before.instrument ||
        a.capo !== before.capo ||
        String(a.tuning) !== String(before.tuning) ||
        a.at - before.at > 2400)
    ) {
      segments.push({ part, mode })
      part = []
      mode = undefined
    }
    mode ??= next
    part.push(a)
  }
  if (part.length) segments.push({ part, mode })
  for (const { part, mode } of segments) {
    const first = part[0]
    const source =
      fields.music?.sections?.find((s) => s.name === first.section)?.music ??
      fields.music
    const scaleSource =
      source?.kind === 'scale'
        ? source
        : piece.key === 'scale'
          ? fields
          : undefined
    const key = first.key ?? scaleSource?.root
    const line = part.flatMap(attacks)
    const scale = scaleFor(line, key, scaleSource?.family ?? scaleSource?.type)
    const low = part.flatMap((a) =>
      a.contacts.filter((c) => c.display > 0).map((c) => c.display),
    )
    const min = Math.min(...low),
      max = Math.max(...low)
    const label = starts.get(first.at) || first.section
    const phrase =
      [label, pattern(part)].filter(Boolean).join(' · ') || mode || 'Phrase'
    const previousFrets = previous?.flatMap((a) =>
      a.contacts.filter((c) => c.display).map((c) => c.display),
    )
    const shift =
      previousFrets?.length && low.length ? min - Math.min(...previousFrets) : 0
    const movementOf = (a) => a.map(identity).join(' ')
    let caption
    const repeat =
      previous &&
      previous.length === part.length &&
      signature(previous) === signature(part)
        ? shift
          ? 'Shift ' + (shift > 0 ? '+' : '') + shift + ' frets'
          : 'Same pattern'
        : previous && movementOf(previous) === movementOf(part)
          ? 'Same strings · new notes'
          : ''
    const auto = mode === 'Strum' ? 'rhythm' : 'picking'
    const cache = new Map()
    for (const [i, a] of part.entries()) {
      const ringing = timeline
        .at(a.at)
        .sounding.filter(
          (s) =>
            s.type !== 'dead' &&
            s.at < a.at &&
            !a.strikes.some((hit) => hit.string === s.string && !hit.missed),
        )
      const local = unique([...held(a), ...ringing.map((s) => s.midi)])
      const neighbors = part.slice(Math.max(0, i - 3), i + 4)
      const nearby = neighbors.flatMap((x) => [...attacks(x), ...held(x)])
      if (
        !piece.directed &&
        a.caption &&
        local.length >= 3 &&
        /^[A-G][#b♯♭]?(?:m|maj|dim|sus|add|aug)?\d*$/.test(a.caption)
      )
        caption = a.caption
      else if (a.released.length || a.caption) caption = undefined
      const written =
        a.chord ??
        (piece.key === 'board.chord' ? fields.chord + fields.quality : caption)
      const evidence = local.length >= 2 || scale ? local : nearby
      const id = [written, key, evidence, tones(nearby)].join('|')
      if (!cache.has(id))
        cache.set(id, interpret(evidence, nearby, written, a.key ?? key))
      const chord = cache.get(id)
      const origin =
        piece.key === 'pattern' || piece.key === 'strum' ? actions[0]?.at : 0
      const beat =
        a.beat ??
        (piece.tempo ? 1 + ((a.at - origin) * piece.tempo) / 60000 : undefined)
      // Keep the grid fixed through passing notes and at open strings.
      const position = min
      const width = Number.isFinite(min) ? max - min + 2 : 6
      info.set(a, {
        width,
        part,
        i,
        mode,
        phrase,
        repeat,
        auto,
        chord,
        scale,
        key,
        beat,
        start: Number.isFinite(position) ? Math.max(1, position - 1) : 1,
      })
    }
    previous = part
  }
  return { actions, info }
}

export const fingerName = {
  1: 'Index',
  2: 'Middle',
  3: 'Ring',
  4: 'Little',
  T: 'Thumb',
}
export function movement(a, b) {
  if (!a || !b) return []
  const pressed = (x) => x.contacts.filter((c) => c.finger && !c.silent)
  const from = pressed(a),
    to = pressed(b)
  const where = (c) =>
    pitch(a.tuning[6 - c.string] + a.capo) + ' fret ' + c.display
  const moved = from.flatMap((c) => {
    const dest = to.find((d) => d.string === c.string && d.finger === c.finger)
    const name = fingerName[c.finger]
    if (!dest) return [name + ' off string ' + c.string]
    return [
      name +
        (dest.fret === c.fret
          ? ' holds ' + where(c)
          : ' slides ' + where(c) + ' → ' + dest.display),
    ]
  })
  for (const d of to)
    if (!from.some((c) => c.finger === d.finger && c.string === d.string))
      moved.push(fingerName[d.finger] + ' to ' + where(d))
  return moved
}
export function explain(a, b, info) {
  const chord = info.get(a)?.chord
  const other = info.get(b)?.chord
  const lines = []
  let kept = 0
  if (b)
    for (const c of a.contacts.filter(active)) {
      const d = b.contacts[6 - c.string]
      if (!active(d)) continue
      const role = (note, harmony) =>
        pitch(note.midi) +
        (harmony?.root === undefined
          ? ''
          : ' (' +
            degreeOf(note.midi - harmony.root) +
            ' of ' +
            harmony.name +
            ')')
      if (c.fret === d.fret && c.finger === d.finger) kept++
      if (c.fret !== d.fret || chord?.root !== other?.root)
        lines.push(
          'String ' +
            c.string +
            ' · ' +
            (c.fret === d.fret
              ? 'keep fret ' + c.display
              : 'fret ' + c.display + ' → ' + d.display) +
            ' · ' +
            role(c, chord) +
            ' → ' +
            role(d, other),
        )
    }
  if (kept)
    lines.push(
      kept + (kept === 1 ? ' contact can stay.' : ' contacts can stay.'),
    )
  if (
    chord?.root !== undefined &&
    chord.root === other?.root &&
    chord.name.endsWith('maj7') &&
    other.name === chord.name.replace('maj7', '7')
  )
    lines.push('Lower the major seventh by one fret to get the minor seventh.')
  return [
    ...lines,
    ...unique(
      [chord, other]
        .filter(Boolean)
        .map(
          (c) =>
            (c.name ? (c.written ? '' : 'Likely ') + c.name + ' · ' : '') +
            c.reason,
        ),
    ),
  ]
}
