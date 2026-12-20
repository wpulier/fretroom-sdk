const $ = (id) => document.getElementById(id)
const presets = {
  fret: [-0.68, -0.38],
  pick: [0.42, -0.64],
  wide: [-0.59, 0.04],
}
const press = (el, b) => el.setAttribute('aria-pressed', String(b))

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
    overrideView = false
  function frame() {
    const narrow = $('scene').offsetWidth < 520
    const z = $('kind').value === 'electric' ? 557 : 517
    const target =
      view === 'wide'
        ? [0, 6, 363]
        : view === 'pick'
          ? [8, 19, z]
          : [11, 18, clip.z + 6]
    return {
      target,
      orbit: angle,
      range: [4, 9],
      horizontal: true,
      light: 0.16,
      zoom:
        zoom *
        (view === 'wide'
          ? 0.205
          : view === 'fret'
            ? narrow
              ? 1.04
              : 0.76
            : 0.76),
    }
  }

  function render(clock, cues) {
    const actions = cues
      .flatMap((c) => (c.actions ?? []).map((a) => ({ ...a, at: c.at })))
      .filter((a) => a.string)
    const s =
      (actions.findLast((a) => a.at <= clock.time) ?? actions[0])?.string ?? 2
    const row = guitar.performance().strings[6 - s]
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
    for (const b of $('views').children) press(b, b.dataset.view === name)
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
      (clip.name === 'Bend' || clip.name === 'Legato' ? 'ring' : 'index')
    display()
    camera(prior?.view ?? clip.view)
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
  for (const b of $('views').children)
    b.onclick = () => {
      camera(b.dataset.view)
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
  return { choose, steps, bake, render, direct, orbit }
}
