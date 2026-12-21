import { sweepAt } from './sdk/guitar.js?v=e70d2d007e89'
const $ = (id) => document.getElementById(id)
const presets = {
  fret: [-0.68, -0.38],
  pick: [0.27, -0.59],
  thumb: [0.14, -0.88],
  edge: [0.11, -1.09],
  wide: [-0.59, 0.04],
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
    const narrow = $('scene').offsetWidth < 520
    const z = $('kind').value === 'electric' ? 557 : 517
    const target =
      view === 'wide'
        ? [0, 6, 363]
        : view === 'thumb'
          ? [-10, 15, z - 21]
          : view === 'pick' || view === 'edge'
            ? [sweep ? 18 : 6, 26, z + 6]
            : [11, 18, clip.z + 6]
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
