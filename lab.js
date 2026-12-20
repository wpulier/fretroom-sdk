import { createGuitar, createLesson, fromCell, version } from './sdk/guitar.js'
import { labPrograms } from './workspace.js'
import { saveLesson, lessonFor } from './example.js'
const el = (id) => document.getElementById(id)
const status = el('status')
const editor = document.querySelector('textarea')
const result = el('result')
try {
  const instrument = await createGuitar(el('neck'), {
    audio: false,
    renderer: location.search.includes('gl') ? 'webgl2' : 'auto',
  })
  const { tonic, ...neutral } = instrument.snapshot()
  const baseCamera = { ...neutral.camera, horizontal: true, orbit: [0.3, 0.09] }
  const address = (string, fret) => ({ string, fret })
  const dot = (string, fret, text) => ({
    ...address(string, fret),
    text,
    color: text === '1' ? '#be581b' : '#124842',
  })
  const names = labPrograms.map(([, name]) => name)
  const params = new URLSearchParams(location.search)
  el('version').textContent = 'Fretroom SDK ' + version
  const conditions = instrument.chart.definition()
  const shape = () =>
    instrument.chart.chord(
      el('root').value,
      el('quality').value,
      +el('bass').value,
    )
  const examples = [
    () => ({ ...fromCell(shape()), camera: { range: shape().range } }),
    () => ({
      root: 'F',
      frets: [1, 3, 3, 2, 1, 1],
      guides: [{ kind: 'barre', from: address(6, 1), to: address(1, 1) }],
      camera: { range: [1, 4] },
    }),
    () => ({
      labels: 'none',
      camera: { range: [4, 8] },
      markers: [
        dot(6, 5, '1'),
        dot(6, 8, '♭3'),
        dot(5, 5, '4'),
        dot(5, 7, '5'),
        dot(4, 5, '♭7'),
        dot(4, 7, '1'),
        dot(3, 5, '♭3'),
        dot(3, 7, '4'),
        dot(2, 5, '5'),
        dot(2, 8, '♭7'),
        dot(1, 5, '1'),
        dot(1, 8, '♭3'),
      ],
    }),
    () => [
      {
        at: 0,
        actions: [{ type: 'pluck', string: 2 }],
        set: {
          root: 'E',
          frets: [null, null, null, null, 5, null],
          labels: 'note',
          camera: { range: [4, 8], orbit: [0.34, 0.09], light: -0.45 },
        },
      },
      {
        at: 980,
        set: { bends: { 2: 2 }, camera: { light: 0.18, zoom: 1.12 } },
      },
      { at: 1760, set: { bends: {}, camera: { zoom: 1 } } },
      {
        at: 2100,
        actions: [{ type: 'pluck', string: 2 }],
        set: {
          guides: [
            {
              kind: 'arrow',
              from: address(2, 5),
              to: address(2, 7),
              color: '#c66c2b',
            },
          ],
        },
      },
      {
        at: 3140,
        set: { slides: { 2: 7 }, camera: { light: 0.65, orbit: [0.1, -0.16] } },
      },
      { at: 3900, set: { slides: {}, camera: { light: 0 } } },
    ],
    () => ({
      parts: {
        'fret.05': { lit: true },
        'string.3': { hidden: true },
        'string.6': { tint: '#fb9b5c' },
      },
      camera: { orbit: [0.68, 0.14], range: [4, 7] },
    }),
    () => ({
      root: 'C',
      labels: 'note',
      frets: [null, 3, 2, 0, 1, 0],
      camera: { range: [0, 5], orbit: null },
    }),
    () => [
      {
        at: 0,
        set: {
          quality: 'studio',
          camera: { whole: true, orbit: [0.1, 0.04], light: -0.6 },
          callouts: [{ part: 'bridge', text: 'Bridge', offset: [0, 3, 0] }],
        },
      },
      { at: 1800, set: { camera: { light: 0.6, orbit: [-0.35, 0.06] } } },
      {
        at: 1810,
        set: {
          camera: { whole: false, target: [0, 0, 624], zoom: 0.3 },
          parts:
            el('kind').value === 'electric' ? { bridge: { value: 0 } } : {},
        },
      },
      {
        at: 3100,
        set: {
          parts:
            el('kind').value === 'electric' ? { bridge: { value: 4 } } : {},
          camera: { orbit: [0.42, 0.1] },
        },
      },
      {
        at: 4050,
        set: {
          parts:
            el('kind').value === 'electric' ? { bridge: { value: 0 } } : {},
          camera: { light: 0 },
        },
      },
    ],
    () =>
      lessonFor('Pick and slide', [
        {
          at: 0,
          caption: 'Place your index finger',
          set: {
            frets: [null, null, null, null, 5, null],
            fingers: { 2: 1 },
            hands: 'fret',
            labels: 'interval',
            root: 'E',
            camera: { horizontal: true, range: [4, 9] },
          },
          actions: [{ type: 'pluck', string: 2 }],
        },
        { at: 750, caption: 'Slide up two frets' },
        { at: 1450, ease: 'smooth', set: { slides: { 2: 7 } } },
        { at: 2200, actions: [{ type: 'mute' }] },
      ]),
  ]
  let selected = 0,
    sequence,
    applied,
    tab = 'json',
    lastFrame = 0,
    edited = false
  let appliedText = '',
    lastHit
  const pretty = (value) =>
    JSON.stringify(value, null, 2).replace(/\[\n[-\d.n,\sul]+\]/g, (chunk) =>
      chunk.replace(/\s+/g, '').replaceAll(',', ', '),
    )
  function changes(state, defaults) {
    const diff = {}
    for (const [key, value] of Object.entries(state)) {
      if (JSON.stringify(value) === JSON.stringify(defaults[key])) continue
      diff[key] = key === 'camera' ? changes(value, defaults.camera) : value
    }
    return diff
  }
  const activeDoc = () => (applied?.version === 2 ? applied : undefined)
  const label = () =>
    activeDoc()?.title ?? (selected === 0 ? shape().title : names[selected])
  const draftKey = (i) => 'fretroom.lab.' + labPrograms[i][0]
  function remember() {
    if (!edited) return
    try {
      sessionStorage.setItem(draftKey(selected), editor.value)
    } catch {}
  }
  function source() {
    const doc = activeDoc()
    const code = [
      'import { createGuitar' +
        (doc ? ', createLesson' : '') +
        ' } from "./sdk/guitar.js"',
      '',
      'const guitar = await createGuitar(document.querySelector("#guitar"))',
      '',
    ]
    if (doc)
      code.push(
        'const lesson = createLesson(guitar, ' + pretty(doc) + ')',
        'lesson.open(' + JSON.stringify(el('step').value) + ')',
        'const player = lesson.player',
      )
    else if (sequence.duration)
      code.push(
        'const player = guitar.program(' + pretty(applied) + ')',
        'player.seek(0)',
      )
    else
      code.push(
        'guitar.set(' + pretty(changes(instrument.snapshot(), neutral)) + ')',
      )
    if (sequence.duration)
      code.push(
        '// Call from a Play button',
        'async function play() {',
        '  await guitar.enableAudio()',
        '  await player.play(0)',
        '}',
      )
    return code.join('\n')
  }
  function readout() {
    if (tab === 'json' || !sequence) return
    if (tab === 'code') {
      el('readout').textContent = source()
      return
    }
    const {
      frets,
      fingers,
      bends,
      slides,
      camera,
      instrument: kind,
    } = instrument.snapshot()
    const { fret, pick, plectrum, strings } = instrument.performance()
    const values = {
      lastHit,
      instrument: kind,
      time: Math.round(sequence.snapshot().time),
      frets,
      fingers,
      bends,
      slides,
      strings: strings.map(
        ({ string, fret, hz, offset, pressure, wire, pad, pick }) => ({
          string,
          fret,
          hz,
          offset,
          pressure,
          wire,
          pad,
          pick,
        }),
      ),
      frettingHand: fret,
      pickingHand: pick,
      plectrum,
      camera,
    }
    el('readout').textContent = JSON.stringify(
      values,
      (_, value) => (typeof value === 'number' ? +value.toFixed(3) : value),
      2,
    )
  }
  function panel(value) {
    tab = value
    for (const key of ['json', 'code', 'inspect'])
      el(key).setAttribute('aria-pressed', String(key === tab))
    editor.hidden = el('reset').hidden = el('apply').hidden = tab !== 'json'
    el('readout').hidden = tab === 'json'
    el('editorLabel').textContent = {
      json: 'Program JSON',
      code: 'JavaScript · applied program',
      inspect: 'Live state · mm and Hz',
    }[tab]
    el('readout').scrollTop = 0
    readout()
  }
  for (const key of ['json', 'code', 'inspect'])
    el(key).onclick = () => panel(key)
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(
        tab === 'json' ? editor.value : el('readout').textContent,
      )
      el('copy').textContent = 'Copied'
      setTimeout(() => (el('copy').textContent = 'Copy'), 1250)
    } catch {
      result.textContent = 'Select the code to copy it manually.'
    }
  }
  for (const v of conditions.columns) el('quality').add(new Option(v, v))
  for (const n of 'C Db D Eb E F Gb G Ab A Bb B'.split(' '))
    el('root').add(new Option(n.replace('b', '♭'), n))
  function halt() {
    el('animate').textContent = 'Animate'
    instrument.stop()
  }
  function scrub(ms) {
    sequence.seek(ms)
    el('progress').value = ms
    el('time').textContent = (ms / 1000).toFixed(2) + ' s'
  }
  function compile() {
    const data = JSON.parse(editor.value)
    if (!data || typeof data !== 'object')
      throw Error('Use a guitar patch, cue array or version 2 lesson.')
    const full = (p) => ({
      ...neutral,
      instrument: el('kind').value,
      ...p,
      camera: { ...baseCamera, ...p?.camera },
    })
    if (data?.version === 2) {
      const doc = structuredClone(data)
      // Reset steps to portable starting poses so a prior preset cannot bleed through.
      for (const step of doc.steps) {
        const first = step.cues[0],
          p = first.set ?? {}
        first.set = {
          ...neutral,
          instrument: el('kind').value,
          ...p,
          camera: { ...neutral.camera, ...p.camera },
        }
      }
      createLesson(instrument, doc)
      return doc
    }
    const cues = Array.isArray(data)
      ? data.map((c, i) => (i ? c : { ...c, set: full(c.set) }))
      : [{ at: 0, set: full(data) }]
    if (!cues.length || cues[0].at !== 0) throw Error('Begin at 0 ms')
    return cues
  }
  function fail(err) {
    result.classList.add('error')
    result.textContent = err.message
  }
  function apply() {
    try {
      const next = compile()
      const doc = next.version === 2 ? next : null
      const chosen =
        doc?.steps.find((s) => s.id === el('step').value) ?? doc?.steps[0]
      const cues = chosen ? chosen.cues : next
      const candidate = instrument.program(cues)
      halt()
      appliedText = editor.value
      applied = next
      sequence = candidate
      el('step').replaceChildren(
        ...(doc?.steps ?? []).map((s) => new Option(s.title, s.id)),
      )
      el('step').hidden = !doc || doc.steps.length < 2
      if (chosen) el('step').value = chosen.id
      el('progress').max = sequence.duration
      el('transport').hidden = !sequence.duration
      scrub(0)
      status.textContent = instrument.backend + ' · ' + label()
      result.classList.remove('error')
      result.textContent = doc
        ? doc.steps.length +
          ' lesson step' +
          (doc.steps.length === 1 ? '' : 's')
        : sequence.duration
          ? cues.length + ' cues ready'
          : 'Applied'
      readout()
      remember()
      return true
    } catch (err) {
      fail(err)
      return false
    }
  }
  function preset(i, reset = false) {
    remember()
    selected = i
    lastHit = undefined
    const topic = [
      ['Chord shapes', 'shape'],
      ['Barre guides', 'shape'],
      ['Scale markers', 'shape'],
      ['Animating cues', 'movement'],
      ['Part controls', 'api'],
      ['Fret input', 'api'],
      ['Camera controls', 'api'],
      ['Authoring lessons', 'lessons'],
    ][i]
    el('contextHelp').textContent = topic[0]
    el('contextHelp').href = 'guide.html#' + topic[1]
    el('free').hidden = i !== 5
    instrument.input(i === 5 ? 'fret' : 'play')
    el('window').value = 0
    el('step').replaceChildren()
    Array.from(el('examples').children).forEach((b, j) =>
      b.setAttribute('aria-pressed', String(i === j)),
    )
    el('root').hidden = el('quality').hidden = el('bass').hidden = i !== 0
    const original = examples[i]()
    let draft
    try {
      if (reset) sessionStorage.removeItem(draftKey(i))
      else draft = sessionStorage.getItem(draftKey(i))
    } catch {}
    edited = false
    editor.value = pretty(original)
    editor.scrollTop = 0
    panel('json')
    if (apply() && i === 5) savePose(false)
    if (draft != null) {
      editor.value = draft
      edited = true
      if (apply()) result.textContent = 'Draft restored'
    }
    const url = new URL(location.href)
    url.searchParams.set('program', labPrograms[i][0])
    history.replaceState(null, '', url)
  }
  el('step').onchange = apply
  el('preview').onclick = () => {
    try {
      const source = compile()
      const doc =
        source.version === 2
          ? source
          : lessonFor(selected === 0 ? shape().title : names[selected], source)
      if (
        !source.version &&
        source.length === 1 &&
        !source[0].actions &&
        appliedText === editor.value
      )
        source[0].set = instrument.snapshot()
      createLesson(instrument, doc)
      remember()
      saveLesson(doc)
    } catch (err) {
      panel('json')
      fail(err)
    }
  }
  window.addEventListener('pagehide', remember)
  instrument.subscribe((event) => {
    if (
      ['marker', 'position', 'select', 'pluck', 'muted'].includes(event.type)
    ) {
      lastHit =
        event.type === 'select' && event.part
          ? { ...event, details: instrument.parts()[event.part] }
          : event
      if (tab === 'inspect') {
        el('readout').scrollTop = 0
        readout()
      }
    }
    if (event.type === 'time') {
      el('animate').textContent = event.clock.playing ? 'Pause' : 'Animate'
      el('progress').value = event.clock.time
      el('time').textContent = (event.clock.time / 1000).toFixed(2) + ' s'
    }
    if (event.type === 'change' && tab !== 'json' && !lastFrame) {
      lastFrame = requestAnimationFrame(() => {
        lastFrame = 0
        readout()
      })
    }
    if (event.type === 'change') {
      el('light').value = event.state.camera.light
      el('labels').value = event.state.labels
      el('kind').value = event.state.instrument
    }
    if (event.type === 'position' && selected === 5) savePose()
    if (event.type === 'select' && event.part) status.textContent = event.part
    if (event.type === 'pluck')
      status.textContent = `String ${event.string} · Fret ${event.fret} · MIDI ${(event.midi + event.cents / 100).toFixed(1)}`
    if (event.type === 'marker')
      status.textContent =
        event.text +
        ' · String ' +
        event.string +
        ' · Fret ' +
        event.fret +
        ' · MIDI ' +
        event.midi
    if (event.type === 'muted')
      status.textContent = 'String ' + event.string + ' muted'
    if (event.type === 'error') status.textContent = event.message
  })
  names.forEach((title, i) => {
    const button = document.createElement('button')
    button.textContent = title
    button.onclick = () => preset(i)
    el('examples').append(button)
  })
  el('sound').onclick = async () => {
    try {
      await instrument.enableAudio()
      el('sound').textContent = 'Sound enabled'
      el('sound').disabled = true
    } catch (e) {
      result.textContent = e.message
    }
  }
  el('animate').onclick = async () => {
    if (sequence.snapshot().playing) {
      sequence.pause()
      return
    }
    const value = +el('progress').value
    try {
      await sequence.play(value >= sequence.duration ? 0 : value)
    } catch (e) {
      result.textContent = e.message
    }
  }
  el('progress').oninput = (e) => {
    halt()
    scrub(+e.target.value)
  }
  el('root').onchange =
    el('quality').onchange =
    el('bass').onchange =
      () => preset(0, true)
  el('labels').onchange = (e) => {
    halt()
    instrument.set({ labels: e.target.value })
  }
  el('light').oninput = (e) => {
    halt()
    instrument.set({ camera: { light: +e.target.value } })
  }
  el('rotate').onclick = () => {
    halt()
    instrument.set({
      camera: { horizontal: !instrument.snapshot().camera.horizontal },
    })
  }
  function savePose(saveDraft = true) {
    const { frets, camera, labels, tonic: root } = instrument.snapshot()
    editor.value = JSON.stringify({ frets, camera, labels, root }, null, 2)
    if (saveDraft) {
      edited = true
      remember()
    }
    result.textContent = 'Tap a fret to add a note. Tap a dot to mute it.'
  }
  el('strum').onclick = () => instrument.strum('down', 46)
  el('up').onclick = () => instrument.strum('up', 46)
  el('clear').onclick = () => {
    instrument.set({ frets: [null, null, null, null, null, null] })
    savePose()
  }
  el('window').onchange = () => {
    const lo = +el('window').value
    instrument.set({ camera: { range: [lo, lo + 5] } })
    savePose()
  }
  document.addEventListener('keydown', (event) => {
    if (selected === 5 && event.target !== editor && /^[1-6]$/.test(event.key))
      instrument.pluck(+event.key)
  })
  el('kind').onchange = () => {
    if (selected === 6) {
      preset(6)
      return
    }
    try {
      const data = JSON.parse(editor.value)
      const starts = Array.isArray(data)
        ? [data[0]?.set]
        : data?.version === 2
          ? data.steps.map((s) => s.cues[0]?.set)
          : [data]
      let changed = false
      for (const pose of starts)
        if (pose && 'instrument' in pose) {
          pose.instrument = el('kind').value
          changed = true
        }
      if (changed) {
        editor.value = pretty(data)
        edited = true
      }
    } catch {}
    apply()
  }
  el('reset').onclick = () => preset(selected, true)
  editor.oninput = () => {
    edited = true
    result.classList.remove('error')
    result.textContent = 'Edited · ⌘/Ctrl + Enter to apply'
    remember()
  }
  editor.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      apply()
    }
  }
  el('apply').onclick = apply
  el('apply').disabled = editor.disabled = false
  let down
  el('neck').onpointerdown = (e) => {
    down = [
      e.clientX,
      e.clientY,
      ...(instrument.snapshot().camera.orbit ?? [0, 0]),
    ]
  }
  el('neck').onpointermove = (e) => {
    if (!e.buttons || !down) return
    const [x, y, az, tilt] = down
    if (Math.hypot(x - e.clientX, y - e.clientY) < 4) return
    halt()
    instrument.set({
      camera: {
        orbit: [
          az + (y - e.clientY) * 0.009,
          Math.max(-1.42, Math.min(1.42, tilt + (x - e.clientX) * 0.006)),
        ],
      },
    })
  }
  el('neck').onpointerup = el('neck').onpointercancel = () => (down = null)
  el('preview').disabled = false
  preset(
    Math.max(
      0,
      labPrograms.findIndex(([key]) => key === params.get('program')),
    ),
  )
} catch (err) {
  status.textContent = err.message
  result.textContent = 'Unable to load the preview'
  console.error(err)
}
