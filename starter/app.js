import { createGuitar } from './sdk/guitar.js'

const byId = (id) => document.getElementById(id)
const status = byId('status')
const example = byId('example')
const play = byId('strum')
const instrument = byId('instrument')
const chord = byId('chord')
const labels = byId('labels')
const view = byId('view')
const fingers = byId('hands')
const tempo = byId('tempo')
const rhythm = byId('rhythm')
const text = byId('tab')
const change = byId('change')

function lesson() {
  const bpm = Number(tempo.value)
  const subdivision = rhythm.value
  if (example.value === 'scale') {
    return {
      kind: 'scale',
      root: 'A',
      family: 'minor pentatonic',
      position: 5,
      bpm,
      subdivision,
    }
  }
  if (example.value === 'progression') {
    return {
      kind: 'progression',
      chords: ['Am', 'F', 'C', 'G'],
      beatsPerChord: 4,
      bpm,
    }
  }
  return { kind: 'textTab', text: text.value, bpm, subdivision }
}

function issue(first) {
  const pos = first.location
  status.value =
    (pos ? 'Line ' + pos.line + ', column ' + pos.column + ' · ' : '') +
    first.message
}
try {
  const guitar = await createGuitar(byId('guitar'), {
    audio: true,
    loading: 'auto',
  })
  const flat = guitar.backend === '2D'
  let whole = false
  let hands = !flat
  let player
  let revision = 0
  let timer

  function drawView() {
    const options = {
      labels: labels.value,
      hands: hands ? 'both' : 'off',
      camera: { horizontal: true, whole, orbit: flat ? null : [0.18, 0.06] },
    }
    if (player) player.view(options)
    else guitar.set(options)
    view.textContent = whole ? 'Fretboard' : 'Full guitar'
    view.setAttribute('aria-pressed', String(whole))
    fingers.textContent = hands ? 'Hide hands' : 'Show hands'
    fingers.setAttribute('aria-pressed', String(hands))
  }

  // Keep the current scene visible while the next guitar or passage is prepared.
  async function prepare() {
    const id = ++revision
    clearTimeout(timer)
    const chart = example.value === 'chart'
    const tab = example.value === 'tab'
    const progression = example.value === 'progression'
    byId('paste').hidden = !tab
    chord.hidden = !chart
    byId('timing').hidden = chart
    rhythm.hidden = progression
    change.hidden = !progression
    play.disabled = change.disabled = true
    status.value = 'Preparing the guitar…'
    try {
      const model = instrument.value
      await guitar.prepareInstrument(model)
      if (revision !== id) return
      const result = chart
        ? undefined
        : await guitar.prepare({ ...lesson(), instrument: model })
      if (revision !== id) {
        if (result?.ok) result.player.destroy()
        return
      }
      if (result && !result.ok) {
        player?.pause()
        issue(result.issues[0])
        return
      }
      player?.destroy()
      player = result?.player
      guitar.stop()
      guitar.set({ instrument: model, quality: flat ? 'study' : 'studio' })
      if (chart) {
        guitar.show(guitar.chart.chord('C', chord.value, 5))
        byId('name').textContent = 'C' + chord.value
        play.textContent = 'Strum chord'
        status.value = 'Tap a dot to hear a note, or strum the chord.'
      } else {
        player.show({ map: 'full' })
        player.onEnd(() => {
          play.textContent = 'Play'
        })
        byId('name').textContent = progression
          ? 'Am · F · C · G'
          : tab
            ? 'Your TAB'
            : 'A minor pentatonic'
        play.textContent = 'Play'
        status.value = tab
          ? 'Aligned notes play together. Change BPM or subdivision to adjust the timing.'
          : progression
            ? 'Press Play and try a new chord on the next beat.'
            : 'Six ascending notes. Change the labels as you listen.'
      }
      drawView()
      play.disabled = change.disabled = false
    } catch (e) {
      if (revision === id) status.value = e.message
    }
  }
  const off = guitar.subscribe((e) => {
    if (e.type === 'pluck')
      status.value = 'String ' + e.string + ' · Fret ' + e.fret
    if (e.type === 'error') {
      status.value = e.message
      if (player) play.textContent = 'Play'
    }
  })
  play.onclick = async () => {
    if (!player) return guitar.strum('down', 45)
    if (player.snapshot().playing) {
      player.pause()
      play.textContent = 'Resume'
    } else {
      play.textContent = 'Pause'
      change.disabled = true
      const active = player
      try {
        await active.play()
      } catch (e) {
        status.value = e.message
        play.textContent = 'Play'
      } finally {
        if (player === active) change.disabled = false
      }
    }
  }
  change.onclick = async () => {
    const current = player
    const result = await current.changeChord('Dm')
    if (player !== current) return
    if (!result.ok) return issue(result.issues[0])
    byId('name').textContent = 'Dm on beat ' + Math.round(result.beat)
  }
  for (const control of [example, chord, instrument, tempo, rhythm])
    control.onchange = prepare
  text.oninput = () => {
    revision++
    play.disabled = true
    clearTimeout(timer)
    timer = setTimeout(prepare, 180)
  }
  labels.onchange = drawView
  view.onclick = () => {
    whole = !whole
    drawView()
  }
  fingers.onclick = () => {
    hands = !hands
    drawView()
  }
  fingers.hidden = view.hidden = flat
  await prepare()
  byId('controls').disabled = instrument.disabled = false
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) {
      player?.pause()
      guitar.stop()
      if (player) play.textContent = 'Resume'
    } else {
      revision++
      clearTimeout(timer)
      off()
      player?.destroy()
      guitar.destroy()
    }
  })
} catch (error) {
  status.value =
    'Could not load the guitar. Serve the whole folder over HTTP and keep sdk/ intact.'
  console.error(error)
}
