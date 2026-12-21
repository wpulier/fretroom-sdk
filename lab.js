import {
  createGuitar,
  planPicking,
  createLesson,
  createMidiInput,
  fromCell,
  version,
} from './sdk/guitar.js?v=e70d2d007e89'
import { motionControls } from './motion.js?v=e70d2d007e89'
import { labPrograms, motionPrograms, playgroundURL } from './workspace.js?v=e70d2d007e89'
import { saveLesson, lessonFor } from './example.js?v=e70d2d007e89'
const el = (id) => document.getElementById(id)
const status = el('status')
const editor = document.querySelector('textarea')
const result = el('result')
try {
  const instrument = await createGuitar(el('neck'), {
    audio: true,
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
  const catalog = [...labPrograms, ...motionPrograms]
  const names = catalog.map(([, name]) => name)
  const clips = await fetch(
    new URL('./sdk/lessons/movement.json', import.meta.url),
  ).then((r) => r.json())
  const midi = createMidiInput(instrument, { channelStrings: { 1: 2 } })
  let release
  function resetMidi() {
    clearTimeout(release)
    midi.reset()
    for (const b of document.querySelectorAll('[data-midi]'))
      b.setAttribute('aria-pressed', 'false')
  }
  for (const b of document.querySelectorAll('[data-midi]'))
    b.onclick = () => {
      resetMidi()
      const note = +b.dataset.midi
      if (!midi.send([144, note, 96])) return
      b.setAttribute('aria-pressed', 'true')
      status.textContent = 'MIDI ' + note + ' · String 2'
      release = setTimeout(resetMidi, 900)
    }
  const params = new URLSearchParams(location.search)
  el('fallback').hidden = instrument.backend !== '2D'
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
    () => ({
      labels: 'note',
      hands: 'fret',
      fingers: { 2: 1 },
      camera: { range: [4, 11] },
    }),
  ]
  let selected = 0,
    moving = false,
    sequence,
    applied,
    tab = 'json',
    lastFrame = 0,
    edited = false
  let appliedText = '',
    lastHit
  const motion = motionControls(
    instrument,
    () => {
      if (moving && sequence && !sequence.snapshot().playing)
        sequence.seek(sequence.snapshot().time)
    },
    () => ({ time: sequence.snapshot().time, raw: JSON.parse(appliedText) }),
  )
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
  const draftKey = (i) =>
    'fretroom.lab.' + catalog[i][0] + (i === patternIndex ? '.' + style : '')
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
        (selected === 8 ? ', createMidiInput' : '') +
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
        'const player = guitar.program(' +
          pretty(moving ? motion.bake(applied) : applied) +
          ')',
        'player.seek(0)',
      )
    else
      code.push(
        'guitar.set(' + pretty(changes(instrument.snapshot(), neutral)) + ')',
      )
    if (selected === 8)
      code.push(
        'const midi = createMidiInput(guitar, { channelStrings: { 1: 2 } })',
        '// Call from a note button',
        'async function playNote(note = 66) {',
        '  await guitar.enableAudio()',
        '  midi.send([144, note, 96])',
        '  setTimeout(() => midi.send([128, note, 0]), 900)',
        '}',
      )
    if (selected === 5) code.push("guitar.input('fret')")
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
    if (el('editor').hidden || el('readout').hidden || !sequence) return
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

  const tabs = ['editPattern', 'hands', 'json', 'code', 'inspect']
  function panel(value) {
    tab = value
    for (const key of tabs)
      el(key).setAttribute('aria-pressed', String(key === tab))
    editor.hidden = el('reset').hidden = el('apply').hidden = tab !== 'json'
    el('handPanel').hidden = tab !== 'hands'
    el('patternForm').hidden = tab !== 'editPattern'
    document.querySelector('.title').hidden =
      tab === 'hands' || tab === 'editPattern'
    el('readout').hidden = tab !== 'code' && tab !== 'inspect'
    el('editorLabel').textContent =
      {
        json: moving ? 'Motion cues (ms)' : 'Program JSON',
        code: 'JavaScript · applied program',
        inspect: 'Live state · mm and Hz',
      }[tab] ?? ''
    el('readout').scrollTop = 0
    readout()
  }
  for (const key of tabs)
    el(key).onclick = () => {
      if (tab === 'editPattern' && key !== tab && dirtyPattern) {
        updatePattern(sequence.snapshot().playing)
        if (dirtyPattern) return
      }
      panel(key)
    }
  function showTools(open) {
    el('tools').setAttribute('aria-expanded', String(open))
    el('editor').hidden = !open
    el('fine').hidden = !open || !sequence?.duration
    if (open) readout()
  }
  el('tools').onclick = () => {
    const open = el('editor').hidden
    showTools(open)
    if (open && matchMedia('(max-width: 920px)').matches) {
      el('editor').scrollIntoView({ block: 'nearest' })
      el(tab).focus({ preventScroll: true })
    }
  }
  el('closeTools').onclick = () => {
    showTools(false)
    el('tools').focus()
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('editor').hidden) el('closeTools').click()
  })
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

  function paintPlayback(playing) {
    const button = el('animate')
    const text = playing ? 'Pause' : 'Play'
    if (button.title === text) return
    button.title = text
    button.setAttribute('aria-label', text)
    button.querySelector('span').textContent = text
    button.classList.toggle('playing', playing)
  }
  const seconds = (ms) => (ms / 1000).toFixed(2) + ' s'
  function paintTime(ms) {
    const progress = el('progress')
    progress.value = ms
    progress.style.setProperty(
      '--played',
      (progress.max > 0 ? (100 * ms) / progress.max : 0) + '%',
    )
    progress.setAttribute('aria-valuetext', seconds(ms))
    el('time').textContent = seconds(ms)
    el('millis').textContent = Math.round(ms) + ' ms'
  }
  function halt() {
    paintPlayback(false)
    instrument.stop()
  }
  function scrub(ms) {
    sequence.seek(ms)
    paintTime(ms)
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
    if (moving) {
      const steps = motion.steps(data, full({}))
      // Solo the thumb without rewriting the pattern or the user's JSON.
      if (!el('bassNotes').hidden && el('bassOnly').checked) {
        for (const cue of steps) {
          if (!Array.isArray(cue.actions)) continue
          cue.actions = cue.actions.filter(
            (a) => a.player === 'thumb' && a.type === 'pluck',
          )
          if (!cue.actions.length) {
            delete cue.actions
            delete cue.caption
          } else cue.caption = 'Thumb · ' + cue.actions[0].string
        }
        if (!steps.some((c) => c.actions?.length))
          throw Error('This pattern has no thumb strokes. Turn off Bass only.')
      }
      return steps
    }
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
  function playbackError(err) {
    el('notice').textContent = err.message
    el('notice').hidden = false
  }
  function fail(err) {
    showTools(true)
    result.classList.add('error')
    result.textContent = err.message
  }
  function apply(at = 0) {
    try {
      const next = compile()
      const doc = next.version === 2 ? next : null
      const chosen =
        doc?.steps.find((s) => s.id === el('step').value) ?? doc?.steps[0]
      const cues = chosen ? chosen.cues : next
      const candidate = instrument.program(
        cues,
        moving ? motion.direct : undefined,
      )
      candidate.speed(+el('rate').value)
      if (candidate.duration >= 50)
        candidate.loop(el('loop').getAttribute('aria-pressed') === 'true')
      halt()
      appliedText = editor.value
      applied = next
      sequence = candidate
      el('step').replaceChildren(
        ...(doc?.steps ?? []).map((s) => new Option(s.title, s.id)),
      )
      el('step').hidden = !doc || doc.steps.length < 2
      if (chosen) el('step').value = chosen.id
      el('notice').hidden = true
      el('progress').max = sequence.duration
      el('transport').hidden = !sequence.duration
      el('duration').textContent = seconds(sequence.duration)
      el('fine').hidden = el('editor').hidden || !sequence.duration
      el('loop').disabled = sequence.duration < 50
      el('events').replaceChildren(
        ...(sequence.duration ? cues : []).map((c) => {
          const tick = document.createElement('i')
          tick.style.left = (100 * c.at) / sequence.duration + '%'
          return tick
        }),
      )
      scrub(Math.min(at, sequence.duration))
      if (!moving) status.textContent = label()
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
  // Generate ordinary editable SDK cues. The same clock drives the hands,
  // string display, sound and exported lesson.
  const takes = {
    Travis: ['6 3 4 1 6+2 3 4 2', 92, '0 2 2 1 0 0'],
    Fingerstyle: ['6+1 3 2 3 5+1 3 2 3', 88],
    Strum: ['D - D U - U D U', 96],
    Flatpick: ['6 5 4 3 2 1 2 3', 112],
    Hybrid: ['6+2 3 4+1 3 5+2 3 4+1 3', 90],
  }
  const patternStyles = Object.keys(takes)
  const patternIndex = catalog.findIndex(([key]) => key === 'Pattern')
  const input = el('pattern')
  let style =
    patternStyles.find(
      (x) => x.toLowerCase() === params.get('style')?.toLowerCase(),
    ) ?? 'Travis'
  const groups = [
    [
      'Picking patterns',
      patternStyles.map((name) => [
        'Pattern:' + name,
        {
          Travis: 'Travis picking',
          Fingerstyle: 'Fingerstyle',
          Strum: 'Strumming',
          Flatpick: 'Flatpicking',
          Hybrid: 'Hybrid picking',
        }[name],
      ]),
    ],
    [
      'Techniques',
      motionPrograms
        .slice(1)
        .map(([key, name]) => [
          key,
          key === 'Fingerstyle' ? 'Four-string arpeggio' : name,
        ]),
    ],
    ['Guitar', labPrograms],
  ]
  for (const [label, items] of groups) {
    const group = document.createElement('optgroup')
    group.label = label
    for (const [key, title] of items) group.append(new Option(title, key))
    el('preset').append(group)
  }
  const drafts = new Map()
  function displayPattern(reset = false) {
    if (reset) drafts.delete(style)
    const [pattern, bpm, frets] = (!reset && drafts.get(style)) || takes[style]
    el('variation').hidden = el('bassNotes').hidden = style !== 'Travis'
    el('bassOnly').checked = false
    input.value = pattern
    el('tempo').value = bpm
    el('voicing').value = frets ?? '0 2 2 0 0 0'
    syncFourth()
  }
  function syncFourth() {
    el('openD').checked = el('voicing').value.trim().split(/\s+/)[2] === '0'
  }
  el('voicing').oninput = syncFourth
  el('openD').onchange = () => {
    const frets = el('voicing').value.trim().split(/\s+/)
    frets[2] = el('openD').checked ? '0' : '2'
    el('voicing').value = frets.join(' ')
    dirtyPattern = true
  }
  el('bassOnly').onchange = () => {
    const { time, playing } = sequence.snapshot()
    if (!apply(time)) {
      el('bassOnly').checked = !el('bassOnly').checked
      panel('json')
    } else if (playing) sequence.play(time).catch(playbackError)
  }
  for (const s of [6, 4]) {
    el('bass' + s).onclick = () => {
      const cue = applied.find((c) =>
        c.actions?.some((a) => a.player === 'thumb' && a.string === s),
      )
      if (cue) {
        halt()
        scrub(cue.at)
      }
    }
  }
  function makePattern() {
    const raw = el('voicing').value.trim().split(/\s+/)
    if (raw.length !== 6 || raw.some((x) => !/^(?:[xX]|\d|1\d|20)$/.test(x)))
      throw Error(
        'Enter six frets from string 6 to 1. Use x for a muted string.',
      )
    const frets = raw.map((x) => (/^x$/i.test(x) ? null : Number(x)))
    const strings = frets.flatMap((f, i) => (f === null ? [] : [6 - i]))
    const bpm = Number(el('tempo').value)
    if (!Number.isFinite(bpm) || bpm < 35 || bpm > 220)
      throw Error('Choose a tempo from 35 to 220 BPM.')
    const tokens = input.value.trim().toUpperCase().split(/\s+/)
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
  function patternURL() {
    const url = playgroundURL('Pattern', true)
    url.searchParams.set('style', style.toLowerCase())
    if (params.has('gl')) url.searchParams.set('gl', '1')
    history.replaceState(null, '', url)
  }
  let dirtyPattern = false
  el('patternForm').oninput = () => {
    dirtyPattern = true
    result.classList.remove('error')
    result.textContent = 'Pattern edited'
  }
  function updatePattern(play) {
    const old = editor.value,
      wasEdited = edited
    try {
      const next = makePattern()
      edited = false
      editor.value = pretty(next)
      if (!apply(play ? 0 : next[1].at)) {
        editor.value = old
        edited = wasEdited
        return
      }
      try {
        sessionStorage.removeItem(draftKey(patternIndex))
      } catch {}
      drafts.set(style, [input.value, el('tempo').value, el('voicing').value])
      dirtyPattern = false
      patternURL()
      if (play) sequence.play(0).catch(playbackError)
    } catch (e) {
      editor.value = old
      edited = wasEdited
      fail(e)
    }
  }
  el('patternForm').onsubmit = (e) => {
    e.preventDefault()
    updatePattern(sequence.snapshot().playing)
  }
  function preset(i, reset = false, nextStyle = style) {
    remember()
    resetMidi()
    halt()
    style = nextStyle
    selected = i
    moving = i >= labPrograms.length
    lastHit = undefined
    const [key, title, , topic] = catalog[i]
    const pattern = i === patternIndex
    el('editPattern').hidden = !pattern
    el('bassNotes').hidden = true
    dirtyPattern = false
    if (pattern) displayPattern(reset)
    const clip = pattern
      ? {
          name: style + '-pattern',
          view: 'pick',
          startView: style === 'Travis' ? 'thumb' : 'pick',
          z: 160,
          start: 0,
          description: 'Choose a hand and finger to adjust the pose.',
          cues: makePattern(),
        }
      : moving
        ? clips.find((c) => c.name === key)
        : null
    if (pattern) {
      clip.start = clip.cues[1].at
      el('slow').checked = false
      el('scale').textContent = 'Real-time wave'
    }
    el('contextHelp').textContent = moving ? 'Hands and strings' : title
    el('contextHelp').href = 'guide.html#' + (moving ? 'motions' : topic)
    el('source').href = moving ? 'motion.js' : 'lab.js'
    el('guitarControls').hidden = moving
    el('hands').hidden = el('camera').hidden = el('lens').hidden = !moving
    el('free').hidden = i !== 5
    el('midi').hidden = i !== 8
    el('rate').value = moving && !pattern ? '.5' : '1'
    el('speed').textContent = el('rate').selectedOptions[0].text
    el('loop').setAttribute('aria-pressed', String(moving))
    instrument.input(moving || i === 8 ? 'select' : i === 5 ? 'fret' : 'play')
    el('window').value = 0
    el('step').replaceChildren()
    el('preset').value = pattern ? 'Pattern:' + style : key
    el('exampleName').textContent = el('preset').selectedOptions[0].text
    el('root').hidden = el('quality').hidden = el('bass').hidden = i !== 0
    if (moving) motion.choose(clip, reset)
    const original = moving ? clip.cues : examples[i]()
    let draft
    try {
      if (reset) sessionStorage.removeItem(draftKey(i))
      else draft = sessionStorage.getItem(draftKey(i))
    } catch {}
    edited = false
    editor.value = pretty(original)
    editor.scrollTop = 0
    panel(!moving || reset ? 'json' : pattern ? 'editPattern' : 'hands')
    if (apply(clip?.start ?? 0) && i === 5) savePose(false)
    if (draft != null) {
      editor.value = draft
      edited = true
      const restored = apply(clip?.start ?? 0)
      if (restored) result.textContent = 'Draft restored'
      if (pattern || !restored) panel('json')
    }
    if (pattern) {
      patternURL()
      return
    }
    const url = playgroundURL(key, moving)
    if (params.has('gl')) url.searchParams.set('gl', '1')
    history.replaceState(null, '', url)
  }
  el('step').onchange = () => apply()
  el('preview').onclick = () => {
    if (dirtyPattern && tab === 'editPattern') {
      updatePattern(sequence.snapshot().playing)
      if (dirtyPattern) return
    }
    try {
      const raw = compile()
      const source = moving ? motion.bake(raw) : raw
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
      if (moving) {
        const label = event.clock.caption || names[selected]
        if (status.textContent !== label) status.textContent = label
        motion.render(event.clock, applied)
      }
      const caption = event.clock.caption || status.textContent
      if (el('caption').textContent !== caption)
        el('caption').textContent = caption
      paintPlayback(event.clock.playing)
      paintTime(event.clock.time)
    }
    if (
      event.type === 'change' &&
      !el('editor').hidden &&
      ['inspect', 'code'].includes(tab) &&
      !lastFrame
    ) {
      lastFrame = requestAnimationFrame(() => {
        lastFrame = 0
        readout()
      })
    }
    if (event.type === 'change') {
      if (!moving) {
        el('light').value = event.state.camera.light
        el('labels').value = event.state.labels
      }
      const kind = el('kind')
      if (kind.value !== event.state.instrument)
        kind.value = event.state.instrument
      const name = kind.selectedOptions[0].text
      if (el('guitarName').textContent !== name)
        el('guitarName').textContent = name
    }
    if (event.type === 'position' && selected === 5) savePose()
    if (event.type === 'select' && event.part) status.textContent = event.part
    if (event.type === 'pluck' && !moving)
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
    if (event.type === 'error') playbackError(event)
  })
  el('preset').onchange = () => {
    const [key, nextStyle] = el('preset').value.split(':')
    const resume = sequence.snapshot().playing
    preset(
      catalog.findIndex(([id]) => id === key),
      false,
      nextStyle,
    )
    if (resume && sequence.duration) sequence.play(0).catch(playbackError)
  }
  el('sound').onclick = async () => {
    el('notice').hidden = true
    const enable = el('sound').getAttribute('aria-pressed') !== 'true'
    const player = sequence
    const { time, playing } = player.snapshot()
    el('sound').disabled = true
    if (playing) player.pause()
    try {
      if (enable) await instrument.enableAudio()
      else instrument.disableAudio()
      el('sound').title = enable ? 'Mute' : 'Unmute'
      el('sound').setAttribute('aria-pressed', String(enable))
      if (player === sequence && playing) await player.play(time)
    } catch (e) {
      playbackError(e)
    } finally {
      el('sound').disabled = false
    }
  }
  function step(delta) {
    scrub(
      Math.min(
        sequence.duration,
        Math.max(0, sequence.snapshot().time + delta),
      ),
    )
  }
  el('back').onclick = () => step(-10)
  el('next').onclick = () => step(10)
  el('rate').onchange = () => {
    el('speed').textContent = el('rate').selectedOptions[0].text
    sequence.speed(+el('rate').value)
  }
  el('loop').onclick = () => {
    const loop = !sequence.snapshot().loop
    sequence.loop(loop)
    el('loop').setAttribute('aria-pressed', String(loop))
  }
  el('animate').onclick = async () => {
    el('notice').hidden = true
    if (sequence.snapshot().playing) {
      sequence.pause()
      return
    }
    if (dirtyPattern && tab === 'editPattern') {
      updatePattern(true)
      return
    }
    const value = +el('progress').value
    const firstStroke = selected === patternIndex && value === applied[1]?.at
    try {
      await sequence.play(firstStroke || value >= sequence.duration ? 0 : value)
    } catch (e) {
      playbackError(e)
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
    if (
      event.target.matches('input,select,textarea,button,a') ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return
    if (
      sequence?.duration &&
      ['ArrowLeft', 'ArrowRight', ' '].includes(event.key)
    ) {
      event.preventDefault()
      if (event.key === ' ') el('animate').click()
      else step(event.key === 'ArrowLeft' ? -10 : 10)
    }
    if (selected === 5 && /^[1-6]$/.test(event.key))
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
    const here = sequence.snapshot()
    if (apply(moving ? here.time : 0) && moving && here.playing)
      sequence.play(here.time).catch(playbackError)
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
  el('apply').onclick = () => apply()
  el('apply').disabled = editor.disabled = false
  let down
  el('neck').onpointerdown = (e) => {
    if (moving) el('neck').setPointerCapture(e.pointerId)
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
    const a = az + (y - e.clientY) * 0.009
    const b = Math.max(-1.42, Math.min(1.42, tilt + (x - e.clientX) * 0.006))
    if (moving) motion.orbit(a, b)
    else {
      halt()
      instrument.set({ camera: { orbit: [a, b] } })
    }
  }
  el('neck').onpointerup =
    el('neck').onpointercancel =
    el('neck').onlostpointercapture =
      () => (down = null)
  el('tools').disabled =
    el('preview').disabled =
    el('preset').disabled =
    el('sound').disabled =
      false
  const requested = params.get('program')
  if (requested === 'motion') {
    el('kind').value =
      params.get('clip') === 'Pattern' ? 'acoustic' : 'electric'
    const clip = params.get('clip')?.toLowerCase() ?? 'bend'
    preset(
      labPrograms.length +
        Math.max(
          0,
          motionPrograms.findIndex(([name]) => name.toLowerCase() === clip),
        ),
    )
  } else
    preset(
      Math.max(
        0,
        labPrograms.findIndex(([key]) => key === requested),
      ),
    )
  el('version').textContent = instrument.backend + ' · SDK ' + version
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      sequence?.pause()
      resetMidi()
    }
  })
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) {
      clearTimeout(release)
      cancelAnimationFrame(lastFrame)
      instrument.destroy()
    }
  })
} catch (err) {
  status.textContent = err.message
  result.textContent = 'Unable to load the preview'
  console.error(err)
}
