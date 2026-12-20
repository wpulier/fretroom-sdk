import { createGuitar, createMidiInput } from './sdk/guitar.js'
const $ = (id) => document.getElementById(id)
const clips = [...document.querySelectorAll('[data-clip]')]
const keys = [...document.querySelectorAll('[data-note]')]
const play = $('go'),
  timeline = $('timeline'),
  sound = $('audio')
const fail = (e) => {
  $('waiting').hidden = false
  $('waiting').textContent = e.message
}
for (const b of clips) b.disabled = true
try {
  const [g, library] = await Promise.all([
    createGuitar($('demoGuitar'), {
      input: 'select',
      initial: { instrument: 'electric', labels: 'none', hands: 'both' },
    }),
    fetch(new URL('./sdk/lessons/movement.json', import.meta.url)).then((r) =>
      r.json(),
    ),
  ])
  const midi = createMidiInput(g, { channelStrings: { 1: 2 } })
  let program,
    enabled = false,
    timer,
    clip = 'Bend'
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
    const notes = name === 'MIDI'
    document.querySelector('.playline').hidden = notes
    $('keys').hidden = !notes
    for (const b of clips)
      b.setAttribute('aria-pressed', String(b.dataset.clip === name))
    for (const b of keys) b.setAttribute('aria-pressed', 'false')
    const sample = library.find((x) => x.name === (notes ? 'Bend' : name))
    const picking = sample.view === 'pick'
    const camera = {
      target: picking ? [8, 19, 557] : [7, 16, sample.z - 3],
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
    $('demoName').textContent = picking ? 'Fingerpicking' : sample.title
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
      const active = clip !== 'MIDI' && program.snapshot().playing
      if (active) program.pause()
      if (enabled) g.disableAudio()
      else await g.enableAudio()
      enabled = !enabled
      sound.setAttribute('aria-pressed', String(enabled))
      sound.querySelector('span').textContent = enabled
        ? 'Sound on'
        : 'Sound off'
      if (clip !== 'MIDI' && (enabled || active)) await program.play(0)
    } catch (e) {
      fail(e)
    }
  }
  choose(clip)
  if (g.backend === '2D')
    fail(Error('2D mode · 3D hands need WebGL 2 or WebGPU.'))
  else $('waiting').hidden = true
  play.disabled = timeline.disabled = sound.disabled = false
  const onVisibility = () => {
    if (document.hidden) {
      if (clip !== 'MIDI') program.pause()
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
