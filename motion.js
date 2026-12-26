import { planPicking, sweepAt } from './sdk/guitar.js?v=93a9e1f1deeb'
const $ = (id) => document.getElementById(id)
const presets = {
  fret: [-0.68, -0.38],
  pick: [0.27, -0.59],
  thumb: [0.14, -0.88],
  edge: [0.11, -1.09],
  wide: [-0.59, 0.04],
}
// Generate ordinary editable SDK cues. The same clock drives the hands,
// string display, sound and exported lesson.
export const takes = {
  Travis: ['6 3 4 1 6+2 3 4 2', 92, '0 2 2 1 0 0'],
  Fingerstyle: ['6+1 3 2 3 5+1 3 2 3', 88],
  Strum: ['D - D U - U D U', 96],
  Flatpick: ['6 5 4 3 2 1 2 3', 112],
  Hybrid: ['6+2 3 4+1 3 5+2 3 4+1 3', 90],
}

export function pickingPattern(
  style,
  [rhythm, tempo, voicing = '0 2 2 0 0 0'] = takes[style],
) {
  const raw = voicing.trim().split(/\s+/)
  if (raw.length !== 6 || raw.some((x) => !/^(?:[xX]|\d|1\d|20)$/.test(x)))
    throw Error('Enter six frets from string 6 to 1. Use x for a muted string.')
  const frets = raw.map((x) => (/^x$/i.test(x) ? null : Number(x)))
  const strings = frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
  const bpm = Number(tempo)
  if (!Number.isFinite(bpm) || bpm < 35 || bpm > 220)
    throw Error('Choose a tempo from 35 to 220 BPM.')
  const tokens = rhythm.trim().toUpperCase().split(/\s+/)
  if (tokens.length > 64)
    throw Error(
      'Use up to 64 eighth notes here or edit the JSON for a longer score.',
    )
  const tick = 30000 / bpm
  const groups = tokens.map((token, i) => {
    if (token === '-') return []
    const m = /^([DU])?([1-6](?:\+?[1-6]){0,5})?$/.exec(token)
    if (!m || !token)
      throw Error(
        'Use string numbers, + for a pinch, D or U for a sweep, and - to rest.',
      )
    const direction = m[1] ? (m[1] === 'D' ? 'down' : 'up') : undefined
    const selected = m[2]
      ? m[2].replaceAll('+', '').split('').map(Number)
      : strings
    if (!selected.length || new Set(selected).size !== selected.length)
      throw Error('Choose distinct sounding strings for each stroke.')
    const muted = selected.find((s) => !strings.includes(s))
    if (muted)
      throw Error(
        'String ' +
          muted +
          ' is muted. Change its fret or remove it from the pattern.',
      )
    return {
      strings: selected,
      direction,
      velocity: i % 4 === 0 ? 0.84 : i % 2 === 0 ? 0.72 : 0.62,
      ...(direction || (style === 'Strum' && selected.length > 1)
        ? {
            spread: Math.min(
              direction === 'up' ? 16 : 21,
              (tick * 0.55) / selected.length,
            ),
          }
        : {}),
    }
  })
  const playingStyle =
    style === 'Fingerstyle' || style === 'Travis'
      ? 'fingerstyle'
      : style === 'Hybrid'
        ? 'hybrid'
        : 'pick'
  const notes = planPicking(groups, playingStyle)
  if (!notes.some((a) => a.length))
    throw Error('Give the pattern at least one note.')
  const opening = style === 'Strum' ? 0.77 : 0
  const cues = [
    {
      at: 0,
      set: {
        frets,
        rig: { plectrum: { openness: opening } },
        physics: { sweep: 0.45 },
      },
      caption: style,
    },
  ]
  // The loop starts and ends halfway between beats.
  for (let i = 0; i < notes.length; i++) {
    const actions = notes[i]
    if (!actions.length) continue
    const caption = actions
      .map((a) =>
        a.type === 'strum'
          ? a.direction === 'up'
            ? 'Upstroke'
            : 'Downstroke'
          : (a.player === 'pick'
              ? a.direction === 'up'
                ? 'Up'
                : 'Down'
              : a.player) +
            ' · ' +
            a.string,
      )
      .join('  +  ')
    cues.push({ at: Math.round((i + 0.5) * tick), caption, actions })
  }
  cues.push({ at: Math.round(tokens.length * tick) })
  return cues
}

export function motionFrame({
  view,
  kind,
  narrow,
  fretZ,
  sweep = false,
  angle = presets[view],
  zoom = 1,
}) {
  const z = kind === 'electric' ? 557 : 517
  const target =
    view === 'wide'
      ? [0, 6, 363]
      : view === 'thumb'
        ? [-10, 15, z - 21]
        : view === 'pick' || view === 'edge'
          ? [sweep ? 18 : 6, 26, z + 6]
          : [11, 18, fretZ + 6]
  return {
    target,
    orbit: angle,
    roll:
      view === 'thumb'
        ? Math.PI - 0.26
        : view === 'pick'
          ? Math.PI - 0.16
          : view === 'edge'
            ? Math.PI - 0.31
            : 0,
    range: [4, 9],
    horizontal: true,
    light: 0.16,
    zoom:
      zoom *
      (view === 'wide'
        ? 0.205
        : view === 'thumb'
          ? narrow
            ? 1.07
            : 0.9
          : view === 'fret'
            ? narrow
              ? 1.04
              : 0.76
            : sweep
              ? 0.46
              : view === 'edge'
                ? 0.58
                : 0.53),
  }
}

function save(name, value) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function motionControls(guitar, refresh, current) {
  let view,
    clip,
    angle,
    zoom = 1,
    sweep = false,
    overrideView = false
  function frame() {
    return motionFrame({
      view,
      kind: $('kind').value,
      narrow: $('scene').offsetWidth < 520,
      fretZ: clip.z,
      sweep,
      angle,
      zoom,
    })
  }

  function labelStroke(button, wire, available) {
    const midi = Math.round(69 + 12 * Math.log2(wire.hz / 440))
    const pitch =
      'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[midi % 12] +
      (Math.floor(midi / 12) - 1)
    const fret = wire.fret ? 'Fret ' + Number(wire.fret.toFixed(2)) : 'Open'
    const label =
      (wire.string === 6 ? 'Low E' : 'D') + ' · ' + (available ? fret : 'Idle')
    const title = available
      ? 'Pause on string ' + wire.string + ', ' + label + ' (' + pitch + ')'
      : 'No thumb stroke on string ' + wire.string
    if (button.title === title) return
    button.title = title
    button.setAttribute('aria-label', title)
    button.lastElementChild.textContent = label
    button.disabled = !available
  }
  function render(clock, cues) {
    const active =
      cues.findLast((c) => c.at <= clock.time && c.actions?.length) ??
      cues.find((c) => c.actions?.length)
    const action = active?.actions.find((a) => a.string || a.type === 'strum')
    let s = action?.string ?? 2
    if (action?.type === 'strum') {
      const state = guitar.snapshot()
      const order =
        action.direction === 'up' ? [1, 2, 3, 4, 5, 6] : [6, 5, 4, 3, 2, 1]
      const strings = (action.strings ?? order).filter(
        (k) => state.frets[6 - k] !== null,
      )
      s =
        strings.findLast(
          (_, j) =>
            active.at +
              sweepAt(
                j,
                strings.length,
                action.spread ?? 22,
                action.direction === 'up',
                state.physics,
              ) <=
            clock.time,
        ) ??
        strings[0] ??
        2
    }
    const { strings } = guitar.performance()
    if (!$('bassNotes').hidden) {
      const last = cues.findLast(
        (c) =>
          c.at <= clock.time &&
          c.actions?.some((a) => a.player === 'thumb' && a.string),
      )
      const bass = last?.actions.find((a) => a.player === 'thumb')?.string
      for (const string of [6, 4]) {
        const button = $('bass' + string)
        const target = cues.find((c) =>
          c.actions?.some((a) => a.player === 'thumb' && a.string === string),
        )
        labelStroke(button, strings[6 - string], Boolean(target))
        button.classList.toggle('active', bass === string)
      }
    }
    const row = strings[6 - s]
    $('string').textContent = s
    $('pitch').textContent = row.hz.toFixed(1) + ' Hz'
    $('fret').textContent = +row.fret.toFixed(2) || 'Open'
    $('travel').textContent = Math.abs(row.offset).toFixed(1) + ' mm'
    const { wire, saddle } = row
    const line = row.points
      .filter((p) => p[2] >= wire[2])
      .map(([x, , z]) => {
        const t = (z - wire[2]) / (saddle[2] - wire[2])
        const rest = wire[0] + (saddle[0] - wire[0]) * t
        return [
          (4 + 266 * t).toFixed(1),
          Math.max(1, Math.min(45, 23 - (x - rest) * 15)).toFixed(2),
        ].join(',')
      })
    $('path').setAttribute('d', 'M' + line.join(' L'))
  }

  const savedControls = new Map()
  let adjustments = new Map()
  const fields = ['lift', 'spread', 'twist']
  const selected = () => $('side').value + '.' + $('digit').value
  function direct(clock, state) {
    const rig = state.rig
    for (const [key, offsets] of adjustments) {
      const [side, digit] = key.split('.')
      const hand = (rig[side] ??= {})
      const digits = (hand.fingers ??= {})
      const pose = (digits[digit] ??= {})
      for (const field of fields)
        pose[field] = (pose[field] ?? 0) + offsets[field]
    }
    return {
      rig,
      ...(overrideView ? { camera: frame() } : {}),
      physics: { ...state.physics, timeScale: $('slow').checked ? 1 / 80 : 1 },
    }
  }

  function display() {
    for (const field of fields) {
      const value = adjustments.get(selected())?.[field] ?? 0
      $(field).value = value
      $(field + 'Value').value = value + (field === 'lift' ? ' mm' : '°')
    }
  }

  function steps(cues, initial) {
    if (
      !Array.isArray(cues) ||
      !cues.length ||
      cues[0]?.at !== 0 ||
      !cues[0].set?.frets
    )
      throw Error('Start at time 0 with a six-string frets array.')
    const steps = structuredClone(cues)
    // Frame the whole phrase once. Following each attack would move
    // the camera just as the player is trying to watch the pick.
    sweep = steps.some((c) =>
      c.actions?.some(
        (a) => a.type === 'strum' && (a.strings?.length ?? 6) > 2,
      ),
    )
    const first = steps[0].set
    steps[0].set = {
      ...initial,
      quality: 'studio',
      hands: 'both',
      labels: 'none',
      ...first,
      camera: { ...initial.camera, ...frame(), ...first.camera },
      physics: { timeScale: $('slow').checked ? 1 / 80 : 1, ...first.physics },
    }
    return steps
  }
  // Freeze the same visual adjustments for the generated JS and the exported lesson.
  function bake(cues) {
    const out = structuredClone(cues)
    for (const cue of out) {
      if (!cue.set) continue
      if (cue.set.rig) direct(null, cue.set)
      if (cue.set.physics)
        cue.set.physics.timeScale = $('slow').checked ? 1 / 80 : 1
      if (overrideView && cue.set.camera) Object.assign(cue.set.camera, frame())
    }
    return out
  }
  function camera(name) {
    view = name
    angle = [...presets[view]]
    zoom = 1
    $('views').value = name
    $('viewName').textContent = $('views').selectedOptions[0].text
  }

  function choose(example, reset) {
    if (clip)
      savedControls.set(clip.name, {
        adjustments,
        side: $('side').value,
        digit: $('digit').value,
        view,
        angle,
        zoom,
        overrideView,
      })
    if (reset) savedControls.delete(example.name)
    const prior = savedControls.get(example.name)
    clip = example
    overrideView = prior?.overrideView ?? false
    adjustments = prior?.adjustments ?? new Map()
    $('side').value = prior?.side ?? clip.view
    $('digit').value =
      prior?.digit ??
      (clip.startView === 'thumb'
        ? 'thumb'
        : clip.name === 'Bend' || clip.name === 'Legato'
          ? 'ring'
          : 'index')
    display()
    camera(prior?.view ?? clip.startView ?? clip.view)
    if (prior) {
      angle = prior.angle
      zoom = prior.zoom
    }
    $('desc').textContent = clip.description
  }
  function updateCamera() {
    overrideView = true
    refresh()
  }
  $('views').onchange = () => {
    camera($('views').value)
    updateCamera()
  }
  $('side').onchange = $('digit').onchange = display
  $('clearHands').onclick = () => {
    adjustments.clear()
    display()
    refresh()
  }
  for (const field of fields)
    $(field).oninput = () => {
      adjustments.set(
        selected(),
        Object.fromEntries(fields.map((f) => [f, +$(f).value])),
      )
      display()
      refresh()
    }

  $('slow').onchange = () => {
    $('scale').textContent = $('slow').checked
      ? 'Wave at 1/80 speed · pitch unchanged'
      : 'Real-time wave · displacement magnified'
    refresh()
  }

  $('home').onclick = () => {
    camera(view)
    updateCamera()
  }
  $('in').onclick = () => {
    zoom = Math.min(2.5, zoom * 1.2)
    updateCamera()
  }
  $('out').onclick = () => {
    zoom = Math.max(0.4, zoom / 1.2)
    updateCamera()
  }

  function orbit(a, b) {
    angle = [a, b]
    updateCamera()
  }
  $('save').onclick = () => save(clip.name + '-cues', current().raw)
  $('pose').onclick = () =>
    save(clip.name + '-pose', {
      at: current().time,
      state: guitar.snapshot(),
      pose: guitar.performance(),
    })
  return { camera, choose, steps, bake, render, direct, orbit }
}
