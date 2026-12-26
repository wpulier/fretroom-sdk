import { createGuitar, createMidiInput } from './sdk/guitar.js?v=c4fb34da77d3'
import { demos, opening, print } from './demos.js?v=c4fb34da77d3'
import { camera as cameraAt, reach, turned } from './camera.js?v=c4fb34da77d3'
import { playgroundURL, roomToSpare } from './workspace.js?v=c4fb34da77d3'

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

  // Where the lens stands before anybody turns the guitar.
  function shot() {
    const {
      view,
      at,
      turn = [0, 0],
      // Bridge and headstock both fit in the front view here.
      closer = view === 'front' ? 0.87 : 1,
    } = demos[state.demo]
    const size = { width: stage.clientWidth, height: stage.clientHeight }
    return cameraAt(
      size,
      { view, turn, kind: state.kind, zoom: state.zoom * closer },
      () => at,
      0,
    )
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
    const seen = turned(shot(), state.turn)
    // From the end of the guitar its body comes close to the lens. Step back from it.
    if (demos[state.demo].view === 'front') {
      const near = Math.max(0, Math.sin(seen.orbit[1]))
      seen.target = [
        seen.target[0],
        seen.target[1],
        seen.target[2] + 150 * near,
      ]
      seen.zoom *= 1 - 0.34 * near
    }
    // A lesson frames the whole player unless it is told otherwise.
    return { ...seen, whole: false }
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
  const look = () => {
    $('resetView').hidden =
      Math.hypot(...state.turn) < 0.01 && Math.abs(state.zoom - 1) < 0.01
    g.set({ camera: camera() })
  }

  // The guitar follows the pointer, runs on a little when it is let go and slows down
  // before it reaches the end of what can be seen.
  let goal = [0, 0],
    rolling,
    before
  function roll(now) {
    const step = 1 - Math.exp(-Math.min(50, now - before) / 55)
    before = now
    const left = goal.map((to, i) => to - state.turn[i])
    const there = Math.hypot(...left) < 0.002
    state.turn = there ? goal : state.turn.map((t, i) => t + left[i] * step)
    look()
    rolling = there ? undefined : requestAnimationFrame(roll)
  }
  function turnTo(next) {
    goal = reach(shot(), next)
    $('hint').hidden = true
    if (rolling) return
    before = performance.now()
    rolling = requestAnimationFrame(roll)
  }
  function zoomTo(zoom) {
    state.zoom = Math.min(4, Math.max(0.6, zoom))
    look()
  }
  function straight() {
    cancelAnimationFrame(rolling)
    rolling = undefined
    goal = [0, 0]
    Object.assign(state, { turn: [0, 0], zoom: 1 })
  }
  const fingers = new Map()
  let hold
  const apart = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1])
  function grasp() {
    const places = [...fingers.values()]
    hold = {
      from: places[0],
      apart: places[1] && apart(places),
      turn: goal,
      zoom: state.zoom,
      trail: [],
    }
  }
  if (!flat) {
    stage.onpointerdown = (e) => {
      if (e.button) return
      stage.setPointerCapture(e.pointerId)
      fingers.set(e.pointerId, [e.clientX, e.clientY])
      grasp()
    }
    stage.onpointermove = (e) => {
      if (!fingers.has(e.pointerId)) return
      fingers.set(e.pointerId, [e.clientX, e.clientY])
      const places = [...fingers.values()],
        [[x, y]] = places
      if (hold.apart) return zoomTo((hold.zoom * apart(places)) / hold.apart)
      if (!hold.moved && Math.hypot(x - hold.from[0], y - hold.from[1]) < 4)
        return
      hold.moved = true
      hold.trail = [...hold.trail.slice(-4), [e.timeStamp, x, y]]
      turnTo([
        hold.turn[0] + (y - hold.from[1]) * 0.006,
        hold.turn[1] - (x - hold.from[0]) * 0.006,
      ])
    }
    // The finger turned out to scroll the page. Nobody meant to turn the guitar.
    stage.onpointercancel = () => {
      hold.trail = []
      if (hold.moved) turnTo(hold.turn)
    }
    stage.onlostpointercapture = (e) => {
      const [first] = hold.trail,
        last = hold.trail.at(-1)
      fingers.delete(e.pointerId)
      if (!fingers.size && last && last[0] > first[0]) {
        const speed =
          e.timeStamp - last[0] < 60 ? 110 / (last[0] - first[0]) : 0
        turnTo([
          goal[0] + (last[2] - first[2]) * 0.006 * speed,
          goal[1] - (last[1] - first[1]) * 0.006 * speed,
        ])
      }
      grasp()
    }
    // A wheel scrolls the page. Only a pinch on a trackpad comes closer.
    stage.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return
        e.preventDefault()
        zoomTo(state.zoom * Math.exp(-e.deltaY * 0.012))
      },
      { passive: false },
    )
    stage.onkeydown = (e) => {
      const step = {
        ArrowLeft: [0, -0.2],
        ArrowRight: [0, 0.2],
        ArrowUp: [0.2, 0],
        ArrowDown: [-0.2, 0],
      }[e.key]
      if (!step || e.target !== stage) return
      e.preventDefault()
      turnTo(goal.map((t, i) => t + step[i]))
    }
    $('hint').hidden = false
  }
  $('resetView').onclick = () => {
    state.zoom = 1
    turnTo([0, 0])
  }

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
    url.searchParams.set('instrument', state.kind)
    $('openDemo').href = url
  }
  for (const b of clips)
    b.onclick = () => {
      if (state.demo === b.dataset.clip) return
      state.demo = b.dataset.clip
      straight()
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
