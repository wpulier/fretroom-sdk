import { createGuitar, createMidiInput } from './sdk/guitar.js?v=e70d2d007e89'
const $ = (id) => document.getElementById(id)
const clips = [...document.querySelectorAll('[data-clip]')]
const instruments = [...document.querySelectorAll('[data-kind]')]
const stage = $('demoGuitar')
const keys = [...document.querySelectorAll('[data-note]')]
const play = $('go'),
  timeline = $('timeline'),
  sound = $('audio')
const fail = (e) => {
  $('waiting').hidden = false
  $('waiting').textContent = e.message
}
for (const b of [...clips, ...instruments]) b.disabled = true
try {
  const [g, library] = await Promise.all([
    createGuitar($('demoGuitar'), {
      input: 'select',
      initial: { instrument: 'electric', labels: 'none', hands: 'off' },
    }),
    fetch(new URL('./sdk/lessons/movement.json', import.meta.url)).then((r) =>
      r.json(),
    ),
  ])
  const midi = createMidiInput(g, { channelStrings: { 1: 2 } })
  let program,
    enabled = false,
    timer,
    kind = 'electric',
    clip = 'Guitar'
  const { tonic, ...defaults } = g.snapshot()
  const cameraDefault = [0.22, 0.06]
  let drag
  const audioLabel = () => {
    sound.setAttribute('aria-pressed', String(enabled))
    sound.querySelector('span').textContent = enabled ? 'Sound on' : 'Sound off'
  }
  function resetOrbit() {
    g.set({ camera: { orbit: cameraDefault } })
    $('resetView').hidden = true
    $('hint').hidden = false
  }
  $('resetView').onclick = resetOrbit
  stage.onpointerdown = (e) => {
    if (clip !== 'Guitar' || g.backend === '2D') return
    stage.setPointerCapture(e.pointerId)
    drag = [e.clientX, e.clientY, ...g.snapshot().camera.orbit]
  }
  stage.onpointermove = (e) => {
    if (!drag) return
    const [x, y, az, el] = drag
    $('hint').hidden = true
    $('resetView').hidden = false
    g.set({
      camera: {
        orbit: [
          az + (y - e.clientY) * 0.01,
          Math.max(-1.25, Math.min(1.25, el + (x - e.clientX) * 0.006)),
        ],
      },
    })
  }
  stage.onlostpointercapture = () => {
    drag = null
  }
  $('strum').onclick = async () => {
    try {
      await g.enableAudio()
      enabled = true
      audioLabel()
      if (clip === 'Guitar') g.strum('down', 45)
    } catch (e) {
      fail(e)
    }
  }
  const label = (playing, time) => {
    play.setAttribute(
      'aria-label',
      playing ? 'Pause demonstration' : 'Play demonstration',
    )
    play
      .querySelector('path')
      .setAttribute(
        'd',
        playing ? 'M5 4h5v16H5zM14 4h5v16h-5z' : 'M6 3v18l15-9z',
      )
    timeline.value = time
    $('seconds').textContent = (time / 1000).toFixed(1) + 's'
  }
  g.subscribe((e) => {
    if (e.type === 'time') label(e.clock.playing, e.clock.time)
    if (e.type === 'error') fail(Error(e.message))
  })
  function choose(name) {
    clearTimeout(timer)
    midi.reset()
    g.stop()
    clip = name
    drag = program = null
    const full = name === 'Guitar'
    stage.style.pointerEvents = full ? 'auto' : 'none'
    $('hint').hidden = !full && g.backend !== '2D'
    $('resetView').hidden = true
    $('strum').hidden = !full
    sound.hidden = full
    g.set({
      ...defaults,
      instrument: kind,
      quality: g.backend === '2D' ? 'study' : 'studio',
    })
    const notes = name === 'MIDI'
    document.querySelector('.playline').hidden = notes || full
    $('keys').hidden = !notes
    for (const b of clips)
      b.setAttribute('aria-pressed', String(b.dataset.clip === name))
    for (const b of keys) b.setAttribute('aria-pressed', 'false')
    if (full) {
      g.show(g.chart.chord('C', 'maj7', 5))
      g.set({
        labels: g.backend === '2D' ? 'interval' : 'none',
        hands: 'off',
        camera: {
          horizontal: true,
          whole: g.backend !== '2D',
          zoom: kind === 'acoustic' ? 0.9 : 1,
          orbit: cameraDefault,
        },
      })
      return
    }
    const sample = library.find((x) => x.name === (notes ? 'Bend' : name))
    const picking = sample.view === 'pick'
    const camera = {
      target: picking
        ? [8, 19, kind === 'electric' ? 557 : 517]
        : [7, 16, sample.z - 3],
      orbit: picking ? [0.42, -0.64] : [-0.86, 0.26],
      range: [4, 9],
      horizontal: true,
      light: 0.16,
      zoom: picking ? 0.68 : 0.94,
    }
    const cues = structuredClone(sample.cues)
    cues[0].set = {
      rig: {},
      quality: 'studio',
      ...cues[0].set,
      camera,
      hands: 'both',
      physics: { timeScale: 1 / 80 },
    }
    if (notes) {
      g.set({
        frets: [null, null, null, null, null, null],
        rig: {},
        camera,
        labels: 'note',
        hands: 'both',
      })
      $('midiLabel').textContent = 'MIDI input'
      return
    }
    program = g.program(cues)
    timeline.max = program.duration
    program.seek(sample.start)
    label(false, sample.start)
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
    b.disabled = false
    b.onclick = () => choose(b.dataset.clip)
  }
  for (const b of instruments) {
    b.disabled = false
    b.onclick = () => {
      kind = b.dataset.kind
      for (const el of instruments)
        el.setAttribute('aria-pressed', String(el === b))
      choose(clip)
    }
  }
  play.onclick = async () => {
    if (program.snapshot().playing) {
      program.pause()
      return
    }
    try {
      await program.play(
        program.snapshot().time >= program.duration
          ? 0
          : program.snapshot().time,
      )
    } catch (e) {
      fail(e)
    }
  }
  timeline.oninput = () => {
    program.pause()
    program.seek(+timeline.value)
  }
  sound.onclick = async () => {
    try {
      const active = program?.snapshot().playing
      if (active) program.pause()
      if (enabled) g.disableAudio()
      else await g.enableAudio()
      enabled = !enabled
      audioLabel()
      if (program && (enabled || active)) await program.play(0)
    } catch (e) {
      fail(e)
    }
  }
  const requested = new URLSearchParams(location.search).get('demo')
  choose(clips.some((b) => b.dataset.clip === requested) ? requested : clip)
  $('waiting').hidden = true
  if (g.backend === '2D') {
    $('hint').textContent = '2D fretboard'
    $('hint').hidden = false
  }
  $('strum').disabled = false
  play.disabled = timeline.disabled = sound.disabled = false
  const onVisibility = () => {
    if (document.hidden) {
      program?.pause()
      midi.reset()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) {
      document.removeEventListener('visibilitychange', onVisibility)
      clearTimeout(timer)
      midi.reset()
      g.destroy()
    }
  })
} catch (e) {
  fail(e)
}
