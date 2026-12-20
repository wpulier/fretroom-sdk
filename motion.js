import { saveLesson, lessonFor } from './example.js'
import { createGuitar, version } from './sdk/guitar.js'
const $ = (id) => document.getElementById(id)
let guitar,
  program,
  view,
  clip,
  cues,
  examples,
  angle,
  zoom = 1,
  playing = false,
  enabled = false
const presets = {
  fret: [-0.68, -0.38],
  pick: [0.42, -0.64],
  wide: [-0.59, 0.04],
}
const press = (el, b) => el.setAttribute('aria-pressed', String(b))
const error = (message) => {
  $('error').hidden = false
  $('error').textContent = message
}
function frame() {
  const narrow = $('stage').offsetWidth < 520
  const z = $('instrument').value === 'electric' ? 557 : 517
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
function showPlay(active) {
  playing = active
  $('play').textContent = playing ? 'Ⅱ Pause' : '▶ Play'
}
function render(clock) {
  $('seek').value = clock.time
  $('time').value = (clock.time / 1000).toFixed(2) + ' s'
  $('caption').textContent = clock.caption || 'Ready'
  showPlay(clock.playing)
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
async function start(from) {
  try {
    showPlay(true)
    await program.play(from)
    showPlay(program.snapshot().playing)
  } catch (e) {
    showPlay(false)
    error(e.message)
  }
}
const adjustments = new Map()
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
  return { rig }
}
function refresh() {
  if (program && !playing) program.seek(program.snapshot().time)
}
function display() {
  for (const field of fields) {
    const value = adjustments.get(selected())?.[field] ?? 0
    $(field).value = value
    $(field + 'Value').value = value + (field === 'lift' ? ' mm' : '°')
  }
}
function authoredSteps() {
  const initial = {
    instrument: $('instrument').value,
    quality: 'studio',
    hands: 'both',
    labels: 'none',
    camera: frame(),
    rig: {},
    physics: { timeScale: $('slow').checked ? 1 / 80 : 1 },
    vibrato: {},
    bends: {},
    slides: {},
    guides: [],
    markers: [],
  }
  if (
    !Array.isArray(cues) ||
    !cues.length ||
    cues[0].at !== 0 ||
    !cues[0].set?.frets
  )
    throw Error('Start at time 0 with a six-string frets array.')
  const steps = structuredClone(cues)
  steps[0].set = {
    ...initial,
    ...steps[0].set,
    camera: { ...initial.camera, ...steps[0].set.camera },
  }
  return steps
}
function build(at = program?.snapshot().time ?? 0, resume = playing) {
  const next = guitar.program(authoredSteps(), direct)
  program = next
  program.speed(+$('rate').value)
  program.loop($('loop').getAttribute('aria-pressed') === 'true')
  $('seek').max = program.duration
  $('events').replaceChildren(
    ...cues.map((c) => {
      const el = document.createElement('i')
      el.style.left = (c.at / program.duration) * 100 + '%'
      return el
    }),
  )
  program.seek(Math.min(at, program.duration))
  if (resume) void start()
}
function camera(name) {
  view = name
  angle = [...presets[view]]
  zoom = 1
  for (const b of $('views').children) press(b, b.dataset.view === name)
}
function choose(i) {
  clip = examples[i]
  adjustments.clear()
  $('side').value = clip.view
  $('digit').value =
    clip.name === 'Bend' || clip.name === 'Legato' ? 'ring' : 'index'
  display()
  cues = structuredClone(clip.cues)
  camera(clip.view)
  $('chapter').textContent = 'TECHNIQUE 0' + (i + 1) + ' / 0' + examples.length
  $('title').textContent = clip.title
  $('desc').textContent = clip.description
  $('json').value = JSON.stringify(cues, null, 2)
  $('saved').textContent = ''
  Array.from($('clips').children).forEach((b, j) => press(b, j === i))
  build(clip.start, false)
}
function step(dt) {
  program.seek(
    Math.min(program.duration, Math.max(0, program.snapshot().time + dt)),
  )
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
async function init() {
  examples = await (
    await fetch(new URL('./sdk/lessons/movement.json', import.meta.url))
  ).json()
  guitar = await createGuitar($('guitar'), {
    input: 'select',
    renderer: location.search.includes('gl=1') ? 'webgl2' : 'auto',
    initial: { instrument: 'electric', quality: 'studio' },
  })
  guitar.subscribe((e) => {
    if (e.type === 'time') render(e.clock)
    if (e.type === 'error') error(e.message)
  })
  if (guitar.backend === '2D')
    error(
      'This view needs WebGL 2 or WebGPU to display the hands. The timing and wave controls still work.',
    )
  else await guitar.prepareQuality()
  $('renderer').textContent = guitar.backend + ' · SDK ' + version
  examples.forEach((c, i) => {
    const b = document.createElement('button')
    b.textContent = c.name
    b.onclick = () => choose(i)
    $('clips').append(b)
  })
  choose(0)
  $('load').hidden = true
  for (const b of $('views').children)
    b.onclick = () => {
      camera(b.dataset.view)
      build()
    }
  $('side').onchange = $('digit').onchange = display
  $('clear').onclick = () => {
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
  $('preview').onclick = () => {
    try {
      const steps = authoredSteps()
      for (const cue of steps) if (cue.set?.rig) direct(null, cue.set)
      guitar.program(steps)
      saveLesson(lessonFor(clip.title, steps))
    } catch (err) {
      error(err.message)
    }
  }
  $('seek').oninput = () => program.seek(+$('seek').value)
  $('play').onclick = () => (playing ? program.pause() : void start())
  $('loop').onclick = () => {
    const v = !program.snapshot().loop
    press($('loop'), v)
    program.loop(v)
  }
  $('rate').onchange = () => program.speed(+$('rate').value)
  $('next').onclick = () => step(10)
  $('back').onclick = () => step(-10)
  $('slow').onchange = () => {
    $('scale').textContent = $('slow').checked
      ? 'Wave at 1/80 speed · pitch unchanged'
      : 'Real-time wave · displacement magnified'
    build()
  }
  $('sound').onclick = async () => {
    $('sound').disabled = true
    const run = playing,
      at = program.snapshot().time
    program.pause()
    try {
      if (enabled) guitar.disableAudio()
      else await guitar.enableAudio()
      enabled = !enabled
      press($('sound'), enabled)
      $('sound').textContent = enabled ? 'Sound on' : 'Sound off'
      program.seek(at)
      if (run) void start()
    } catch (e) {
      error(e.message)
    } finally {
      $('sound').disabled = false
    }
  }
  $('instrument').onchange = () => build()
  $('home').onclick = () => {
    camera(view)
    build()
  }
  $('in').onclick = () => {
    zoom = Math.min(2.5, zoom * 1.2)
    build()
  }
  $('out').onclick = () => {
    zoom = Math.max(0.4, zoom / 1.2)
    build()
  }
  let drag = null
  const host = $('guitar')
  host.onpointerdown = (e) => {
    host.setPointerCapture(e.pointerId)
    drag = { a: angle, x: e.clientX, y: e.clientY, resume: playing }
    program.pause()
  }
  host.onpointermove = (e) => {
    if (!drag) return
    angle = [
      drag.a[0] - (e.clientY - drag.y) * 0.006,
      Math.max(-1.24, Math.min(1.24, drag.a[1] - (e.clientX - drag.x) * 0.006)),
    ]
    build(undefined, false)
  }
  host.onlostpointercapture = () => {
    if (drag?.resume) void start()
    drag = null
  }
  document.onkeydown = (e) => {
    if (
      e.target.matches('input,select,textarea,summary,button') ||
      e.metaKey ||
      e.ctrlKey
    )
      return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      step(e.key === 'ArrowLeft' ? -10 : 10)
    }
    if (e.key === ' ') {
      e.preventDefault()
      $('play').click()
    }
  }
  $('revert').onclick = () => choose(examples.indexOf(clip))
  $('apply').onclick = () => {
    const prev = cues
    try {
      cues = JSON.parse($('json').value)
      build(0, false)
      $('saved').textContent =
        'Applied ' + cues.length + ' cues. Press Play to preview.'
      $('saved').className = ''
    } catch (e) {
      cues = prev
      $('saved').className = 'bad'
      $('saved').textContent = e.message
    }
  }
  $('save').onclick = () => save(clip.name + '-cues', cues)
  $('pose').onclick = () =>
    save(clip.name + '-pose', {
      at: program.snapshot().time,
      state: guitar.snapshot(),
      pose: guitar.performance(),
    })
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) guitar.destroy()
  })
}
init().catch((e) => {
  error(e.message)
  $('load').hidden = true
})
