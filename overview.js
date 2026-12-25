import { createGuitar, createMidiInput } from './sdk/guitar.js?v=33855422facd'
import { motionFrame, pickingPattern } from './motion.js?v=33855422facd'
import { playgroundURL, roomToSpare } from './workspace.js?v=33855422facd'

const $ = (id) => document.getElementById(id)
const clips = [...document.querySelectorAll('[data-clip]')]
const instruments = [...document.querySelectorAll('[data-kind]')]
const stage = $('demoGuitar')
const keys = [...document.querySelectorAll('[data-note]')]
const play = $('go'),
  timeline = $('timeline'),
  sound = $('audio'),
  player = $('player')
const fail = (e) => {
  $('waiting').hidden = false
  $('waiting').textContent = e.message
}
try {
  const library = await fetch(
    new URL('./sdk/lessons/movement.json', import.meta.url),
  ).then((r) => r.json())
  const requested = new URLSearchParams(location.search).get('demo')
  let flat = false
  let program,
    enabled = true,
    timer,
    kind = 'acoustic',
    visible = requested !== 'Guitar',
    clip = clips.some((b) => b.dataset.clip === requested) ? requested : 'Bend',
    camera,
    orbit,
    drag
  const cuesOf = (clip) =>
    clip === 'Fingerstyle'
      ? pickingPattern('Travis')
      : structuredClone(library.find((x) => x.name === clip)?.cues ?? [])
  // Open on the view and the grip the page starts with. Another lens or a
  // different hold would mean making everything a second time.
  const plain = {
    instrument: kind,
    labels: 'none',
    quality: 'study',
    hands: visible ? 'both' : 'off',
  }
  const standard = {
    range: [3, 7],
    horizontal: false,
    zoom: 1,
    orbit: null,
    roll: 0,
    target: null,
    light: 0,
    whole: false,
  }
  const {
    frets,
    fingers = {},
    bends = {},
    rig = {},
  } = (visible && cuesOf(clip)[0]?.set) || {}
  const g = await createGuitar(stage, {
    input: 'select',
    audio: true,
    loading: 'auto',
    initial: {
      ...plain,
      ...(frets && { frets, fingers, bends, rig }),
      camera: framing(),
    },
  })
  flat = g.backend === '2D'
  const midi = createMidiInput(g, { channelStrings: { 1: 2 } })
  const { tonic, ...opened } = g.snapshot()
  const defaults = {
    ...opened,
    frets: Array(6).fill(null),
    fingers: {},
    bends: {},
    rig: {},
    camera: { ...standard, autoFit: true },
  }
  function setOrbit(value) {
    orbit = value
    $('resetView').hidden = orbit === camera.orbit && zoomFactor === 1
    g.set({ camera: { orbit } })
  }
  let zoomFactor = 1
  function setZoom(factor) {
    zoomFactor = Math.min(4, Math.max(0.5, factor))
    g.set({ camera: { zoom: camera.zoom * zoomFactor } })
    $('resetView').hidden = orbit === camera.orbit && zoomFactor === 1
  }
  $('resetView').onclick = () => {
    setOrbit(camera.orbit)
    setZoom(1)
  }
  stage.addEventListener(
    'wheel',
    (e) => {
      if (flat || !camera || e.ctrlKey) return
      e.preventDefault()
      setZoom(zoomFactor * Math.exp(-e.deltaY * 0.0015))
    },
    { passive: false },
  )
  const touches = new Map()
  const distance = () => {
    const [a, b] = [...touches.values()]
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }
  stage.onpointerdown = (e) => {
    if (flat) return
    stage.setPointerCapture(e.pointerId)
    touches.set(e.pointerId, e)
    drag = [e.clientX, e.clientY, ...orbit]
  }
  stage.onpointermove = (e) => {
    if (!touches.has(e.pointerId)) return
    const span = touches.size === 2 ? distance() : 0
    touches.set(e.pointerId, e)
    if (span) {
      setZoom((zoomFactor * distance()) / span)
      drag = null
      return
    }
    if (!drag) return
    const [x, y, az, el] = drag
    if (Math.hypot(x - e.clientX, y - e.clientY) < 4) return
    setOrbit([
      az + (y - e.clientY) * 0.01,
      Math.max(-1.25, Math.min(1.25, el + (x - e.clientX) * 0.006)),
    ])
  }
  stage.onlostpointercapture = (e) => {
    touches.delete(e.pointerId)
    drag = null
  }
  $('strum').onclick = () => g.strum('down', 45)

  function label(playing, time) {
    const text = playing ? 'Pause' : 'Play'
    if (play.querySelector('span').textContent !== text) {
      play.querySelector('span').textContent = text
      play
        .querySelector('path')
        .setAttribute(
          'd',
          playing ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3v18l15-9z',
        )
    }
    timeline.value = time
    timeline.style.setProperty('--played', (100 * time) / timeline.max + '%')
    const elapsed = (time / 1000).toFixed(1) + 's'
    if ($('seconds').textContent !== elapsed) {
      $('seconds').textContent = elapsed
      timeline.setAttribute('aria-valuetext', elapsed)
    }
  }
  g.subscribe((e) => {
    if (e.type === 'time') label(e.clock.playing, e.clock.time)
    if (e.type === 'error') fail(Error(e.message))
  })
  // The label stays until guitar and hands are in the picture.
  const reveal = () =>
    g.shown().then(() => {
      if ($('waiting').textContent.endsWith('…')) $('waiting').hidden = true
    }, fail)
  function start(ms) {
    if (!$('waiting').textContent.endsWith('…')) $('waiting').hidden = true
    program.play(ms).catch(fail)
  }

  function framing() {
    if (!visible)
      return {
        horizontal: true,
        whole: !flat,
        zoom: kind === 'acoustic' ? 0.9 : 1,
        orbit: [0.22, 0.06],
      }
    if (clip === 'Fingerstyle')
      return motionFrame({
        view: 'thumb',
        kind,
        narrow: stage.clientWidth < 520,
      })
    // Look down the neck so the picking hand and the moving string can
    // both stay in view. A phone needs a closer crop around the frets.
    const ratio = stage.clientWidth / Math.max(1, stage.clientHeight)
    const wide = Math.min(1, Math.max(0, (ratio - 1.2) / 1.05))
    const z = clip === 'Slide' ? 192 : 213
    return {
      range: [4, 9],
      horizontal: true,
      light: 0.16,
      target: [12, 16, z + 25 * wide],
      orbit: [-0.38, kind === 'electric' ? -0.89 : -0.82],
      roll: -0.08,
      zoom: 0.98 - 0.39 * wide,
    }
  }
  function reframe(keep) {
    if (!keep) zoomFactor = 1
    const previous = keep && orbit !== camera?.orbit ? orbit : null
    camera = framing()
    orbit = previous ?? camera.orbit
    $('resetView').hidden = orbit === camera.orbit && zoomFactor === 1
  }
  function linkExample() {
    const picking = clip === 'Fingerstyle'
    const url = !visible
      ? playgroundURL('chord')
      : clip === 'MIDI'
        ? playgroundURL('midi')
        : playgroundURL(picking ? 'Pattern' : clip, true)
    if (picking && visible) url.searchParams.set('style', 'travis')
    url.searchParams.set('instrument', kind)
    $('openDemo').href = url
  }
  // Change the player and guitar independently. Switching instruments keeps
  // the playhead and the user's camera angle within the current demonstration.
  function show(keepPosition = false) {
    const previous = program?.snapshot()
    clearTimeout(timer)
    midi.reset()
    g.stop()
    drag = program = null
    const notes = visible && clip === 'MIDI'
    if (!$('waiting').textContent.endsWith('…')) $('waiting').hidden = true
    // Once everything below has said what the picture is to show.
    queueMicrotask(reveal)
    $('strum').hidden = visible
    $('hint').hidden = visible
    player.setAttribute('aria-checked', String(visible))
    document.querySelector('.modes').hidden = !visible
    document.querySelector('.playline').hidden = notes || !visible
    $('keys').hidden = !notes
    for (const b of clips)
      b.setAttribute('aria-pressed', String(b.dataset.clip === clip))
    for (const b of instruments)
      b.setAttribute('aria-pressed', String(b.dataset.kind === kind))
    for (const b of keys) b.setAttribute('aria-pressed', 'false')

    g.set({ ...defaults, instrument: kind, quality: 'study' })
    linkExample()
    reframe(keepPosition)
    if (!visible) {
      g.show(g.chart.chord('C', 'maj7', 5))
      g.set({
        labels: flat ? 'interval' : 'none',
        hands: 'off',
        camera: { ...camera, orbit, zoom: camera.zoom * zoomFactor },
      })
      return
    }
    const picking = clip === 'Fingerstyle'
    if (notes) {
      g.set({
        frets: [null, null, null, null, null, null],
        rig: {},
        camera: { ...camera, orbit, zoom: camera.zoom * zoomFactor },
        labels: 'note',
        hands: 'both',
      })
      $('midiLabel').textContent = 'MIDI input'
      return
    }

    const cues = cuesOf(clip)
    const first = cues[0].set
    cues[0].set = {
      ...first,
      camera,
      labels: flat ? 'note' : 'none',
      hands: 'both',
      physics: { ...first.physics, timeScale: picking ? 1 : 1 / 80 },
    }
    program = g.program(cues, () => ({
      camera: { ...camera, orbit, zoom: camera.zoom * zoomFactor },
    }))
    program.loop(picking)
    timeline.max = program.duration
    // Start before the first attack, even if the library's study pose is mid-bend.
    const time = keepPosition && previous ? previous.time : 0
    program.seek(time)
    if (previous?.playing) start(time)
  }

  for (const b of keys)
    b.onclick = () => {
      clearTimeout(timer)
      midi.reset()
      const note = +b.dataset.note
      midi.send([0x90, note, 94])
      g.set({ fingers: { 2: 1 } })
      $('midiLabel').textContent = 'Note ' + note
      for (const key of keys)
        key.setAttribute('aria-pressed', String(key === b))
      timer = setTimeout(() => {
        midi.send([0x80, note, 0])
        b.setAttribute('aria-pressed', 'false')
      }, 850)
    }
  for (const b of clips) {
    b.onclick = () => {
      if (clip === b.dataset.clip) return
      clip = b.dataset.clip
      show()
    }
  }
  let switching = 0
  for (const b of instruments) {
    b.onclick = async () => {
      const next = b.dataset.kind,
        token = ++switching
      stage.removeAttribute('aria-busy')
      if (kind === next) return
      stage.setAttribute('aria-busy', 'true')
      try {
        await g.prepareInstrument(next)
        if (token !== switching) return
        kind = next
        show(true)
      } catch (e) {
        if (token === switching) fail(e)
      } finally {
        if (token === switching) stage.removeAttribute('aria-busy')
      }
    }
  }
  player.onclick = () => {
    visible = !visible
    show()
  }
  play.onclick = () => {
    if (program.snapshot().playing) program.pause()
    else start()
  }
  timeline.oninput = () => program.seek(+timeline.value)
  sound.onclick = async () => {
    sound.disabled = true
    const current = program
    const position = current?.snapshot()
    current?.pause()
    try {
      if (enabled) g.disableAudio()
      else await g.enableAudio()
      enabled = !enabled
      sound.setAttribute('aria-pressed', String(enabled))
      sound.title = enabled ? 'Mute' : 'Unmute'
      sound.querySelector('span').textContent = enabled
        ? 'Sound on'
        : 'Sound off'
      if (program === current && position?.playing && !document.hidden)
        start(position.time)
    } catch (e) {
      fail(e)
    } finally {
      sound.disabled = false
    }
  }
  show()
  const resize = new ResizeObserver(() => {
    reframe(true)
    g.set({ camera: { ...camera, orbit, zoom: camera.zoom * zoomFactor } })
  })
  resize.observe(stage)
  // Keep the first frame in place until the SDK has painted the live scene.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => $('previewFrame').remove()),
  )
  if (flat) {
    $('hint').textContent = '2D fretboard'
    player.firstChild.textContent = '2D demo'
  }
  for (const b of [
    ...clips,
    ...instruments,
    player,
    play,
    timeline,
    sound,
    $('strum'),
  ])
    b.disabled = false
  const onVisibility = () => {
    if (document.hidden) {
      program?.pause()
      midi.reset()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  // The other guitar follows while nobody plays, so that changing to it is quick.
  const fetchOther = () => {
    if (program?.snapshot().playing) return setTimeout(fetchOther, 3000)
    g.prepareInstrument(kind === 'acoustic' ? 'electric' : 'acoustic').catch(
      () => {},
    )
  }
  if (roomToSpare())
    g.shown().then(
      () => setTimeout(fetchOther, 1000),
      () => {},
    )
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      document.removeEventListener('visibilitychange', onVisibility)
      clearTimeout(timer)
      midi.reset()
      resize.disconnect()
      g.destroy()
    }
  })
} catch (e) {
  fail(e)
}
