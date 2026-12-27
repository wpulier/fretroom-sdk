import { createGuitar, createMidiInput } from './sdk/guitar.js?v=4f46da473821'
import { demos, opening, print } from './demos.js?v=4f46da473821'
import { camera as cameraAt, reach } from './camera.js?v=4f46da473821'
import { turning } from './turning.js?v=4f46da473821'
import { playgroundURL, roomToSpare } from './workspace.js?v=4f46da473821'

const $ = (id) => document.getElementById(id)
const stage = $('demoGuitar'),
  play = $('go'),
  timeline = $('timeline'),
  sound = $('audio')
const clips = [...document.querySelectorAll('[data-clip]')]
const instruments = [...document.querySelectorAll('[data-kind]')]
const notes = [...document.querySelectorAll('[data-note]')]
const fail = (e) => {
  $('waiting').hidden = false
  $('waiting').textContent = e.message
}
try {
  // The electric is less than half the size to fetch.
  const state = { demo: opening, kind: 'electric', turn: [0, 0], zoom: 1 }
  // What the keys under the guitar send goes the way of a real MIDI input.
  const keys = { onmidimessage: null }
  const send = (...data) => keys.onmidimessage?.({ data })
  let player,
    audible = true

  /* ---------------------------------------------------------- the camera */

  // Where the lens stands once somebody has turned the guitar this far.
  function shot(turn) {
    const { view, at, tilt, closer = 1 } = demos[state.demo]
    const front = view === 'front'
    const size = { width: stage.clientWidth, height: stage.clientHeight }
    // Bridge and headstock both fit in the front view here.
    const zoom = state.zoom * closer * (front ? 0.846 : 1)
    const seen = cameraAt(
      size,
      { view, tilt, turn, zoom, kind: state.kind },
      () => at,
      0,
    )
    if (front) seen.target[2] += 12
    return seen
  }
  let flat = false
  function camera() {
    // Without 3D there are no hands to watch. Show the frets themselves.
    if (flat)
      return {
        range: demos[state.demo].view === 'front' ? [0, 4] : [4, 9],
        horizontal: true,
        whole: false,
        zoom: 1,
        orbit: null,
        target: null,
        roll: Math.PI,
      }
    // A lesson frames the whole player unless it is told otherwise.
    return { ...shot(state.turn), whole: false }
  }
  const g = await createGuitar(stage, {
    input: 'select',
    audio: true,
    loading: 'auto',
    initial: {
      instrument: state.kind,
      labels: 'none',
      // The light model is made for a close look at the frets. Here all of the guitar
      // can be seen.
      quality: 'studio',
      hands: 'both',
      rig: { body: { visible: true, follow: 1 } },
      camera: camera(),
    },
  })
  flat = g.backend === '2D'
  // For the checks that turn the guitar.
  globalThis.player = { camera: () => g.snapshot().camera }
  const { tonic, ...blank } = g.snapshot()
  if (flat) blank.labels = 'note'
  const hand =
    !flat &&
    turning(stage, state, {
      limit: (next) => reach(shot(), next),
      changed() {
        $('hint').hidden = true
        look()
      },
    })
  const look = () => {
    $('resetView').hidden = !hand?.turned
    g.set({ camera: camera() })
  }
  $('hint').hidden = flat
  $('resetView').onclick = () => hand.reset()

  /* -------------------------------------------------------- the examples */

  const icon = { true: 'M5 4h5v16H5zM14 4h5v16h-5z', false: 'M6 3v18l15-9z' }
  let shown
  function label(playing, time) {
    if (shown !== playing) {
      shown = playing
      play.querySelector('span').textContent = playing ? 'Pause' : 'Play'
      play.querySelector('path').setAttribute('d', icon[playing])
    }
    timeline.value = time
    timeline.style.setProperty('--played', (100 * time) / timeline.max + '%')
    const elapsed = (time / 1000).toFixed(1) + 's'
    if ($('seconds').textContent === elapsed) return
    $('seconds').textContent = elapsed
    timeline.setAttribute('aria-valuetext', elapsed)
  }
  g.subscribe((e) => {
    if (e.type === 'time') label(e.clock.playing, e.clock.time)
    if (e.type === 'error') fail(Error(e.message))
  })
  // The picture stays until the detailed guitar and both hands have been drawn, so the
  // light model is never seen in between.
  const uncover = () => {
    $('previewFrame')?.remove()
    if ($('waiting').textContent.endsWith('…')) $('waiting').hidden = true
  }
  function start(ms) {
    uncover()
    player.play(ms).catch(fail)
  }
  function release() {
    for (const b of notes) {
      if (b.getAttribute('aria-pressed') !== 'true') continue
      b.setAttribute('aria-pressed', 'false')
      send(0x80, +b.dataset.note, 0)
    }
  }
  // Choosing quickly is fine. The newest choice wins.
  let latest = 0
  async function open({ keep = false } = {}) {
    const request = ++latest,
      { demo, kind } = state,
      was = player?.snapshot()
    player?.pause()
    release()
    keys.onmidimessage = null
    play.disabled = timeline.disabled = true
    stage.setAttribute('aria-busy', 'true')
    try {
      await g.prepareInstrument(kind)
      if (request !== latest) return
      // The hand keeps its grip until it is given the next one.
      const { frets, fingers } = demo === 'MIDI' ? blank : g.snapshot()
      g.stop()
      player = undefined
      g.set({
        ...blank,
        frets,
        fingers,
        instrument: kind,
        camera: { ...blank.camera, ...camera() },
      })
      const next = await demos[demo].run({ guitar: g, createMidiInput, keys })
      if (request !== latest) return next?.destroy?.()
      player = next
      document.querySelector('.playline').hidden = !player
      $('keys').hidden = !!player
      if (player) {
        timeline.max = player.duration
        player.seek(keep && was ? Math.min(was.time, player.duration - 1) : 0)
        play.disabled = timeline.disabled = false
        if (was?.playing) start(player.snapshot().time)
      }
      look()
      g.shown().then(uncover, fail)
    } catch (e) {
      if (request === latest) fail(e)
    } finally {
      if (request === latest) stage.removeAttribute('aria-busy')
    }
  }
  function link() {
    const { program } = demos[state.demo]
    const url = playgroundURL(program, program === 'Bend')
    url.searchParams.set('guitar', state.kind)
    $('openDemo').href = url
  }
  for (const b of clips)
    b.onclick = () => {
      if (state.demo === b.dataset.clip) return
      state.demo = b.dataset.clip
      if (hand) hand.straighten()
      print(state.demo)
      link()
      open()
    }
  for (const b of instruments)
    b.onclick = () => {
      if (state.kind === b.dataset.kind) return
      state.kind = b.dataset.kind
      for (const x of instruments)
        x.setAttribute('aria-pressed', String(x === b))
      link()
      open({ keep: true })
    }
  let ringing
  for (const b of notes)
    b.onclick = () => {
      clearTimeout(ringing)
      release()
      b.setAttribute('aria-pressed', 'true')
      send(0x90, +b.dataset.note, 94)
      $('midiLabel').textContent = 'Note ' + b.dataset.note
      ringing = setTimeout(release, 850)
    }
  play.onclick = () => {
    const { playing, time } = player.snapshot()
    if (playing) player.pause()
    else start(time >= player.duration - 1 ? 0 : time)
  }
  timeline.oninput = () => player.seek(+timeline.value)
  sound.onclick = async () => {
    sound.disabled = true
    const current = player,
      at = player?.snapshot()
    player?.pause()
    try {
      if (audible) g.disableAudio()
      else await g.enableAudio()
      audible = !audible
      sound.setAttribute('aria-pressed', String(audible))
      sound.title = audible ? 'Mute' : 'Unmute'
      sound.querySelector('span').textContent = audible
        ? 'Sound on'
        : 'Sound off'
      if (player === current && at?.playing && !document.hidden) start(at.time)
    } catch (e) {
      fail(e)
    } finally {
      sound.disabled = false
    }
  }

  link()
  await open()
  const resize = new ResizeObserver(look)
  resize.observe(stage)
  for (const b of [...clips, ...instruments, ...notes, sound])
    b.disabled = false
  const conceal = () => {
    if (!document.hidden) return
    player?.pause()
    release()
  }
  document.addEventListener('visibilitychange', conceal)
  // The other guitar follows while nobody plays, so that changing to it is quick.
  const fetchOther = () => {
    if (player?.snapshot().playing) return setTimeout(fetchOther, 3000)
    g.prepareInstrument(
      state.kind === 'acoustic' ? 'electric' : 'acoustic',
    ).catch(() => {})
  }
  if (roomToSpare())
    g.shown().then(
      () => setTimeout(fetchOther, 1000),
      () => {},
    )
  window.addEventListener('pagehide', (e) => {
    if (e.persisted) return
    document.removeEventListener('visibilitychange', conceal)
    clearTimeout(ringing)
    resize.disconnect()
    g.destroy()
  })
} catch (e) {
  fail(e)
}
