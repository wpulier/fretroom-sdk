import { createGuitar } from './sdk/guitar.js'

const byId = (id) => document.getElementById(id)
const status = byId('status')

try {
  // Assets are resolved relative to the SDK module. No service or API key is needed.
  const guitar = await createGuitar(byId('guitar'), { audio: true })
  const flat = guitar.backend === '2D'
  let whole = false
  let hands = !flat
  let fullHands = false
  const instrument = byId('instrument')
  const chord = byId('chord')
  const view = byId('view')
  const fingers = byId('hands')

  function draw() {
    const visible = whole ? fullHands : hands
    guitar.stop()
    guitar.set({ instrument: instrument.value })
    guitar.show(guitar.chart.chord('C', chord.value, 5))
    guitar.set({
      labels: whole ? 'none' : 'interval',
      hands: visible ? 'both' : 'off',
      quality: flat ? 'study' : 'studio',
      camera: { horizontal: true, whole, orbit: flat ? null : [0.18, 0.06] },
    })
    byId('name').textContent = 'C' + chord.value
    status.value = whole
      ? 'Strum the chord or switch back to the fretboard to pick individual notes.'
      : flat
        ? '2D mode · Tap an interval to hear it.'
        : 'Tap an interval to hear it, or strum all four notes.'
    view.textContent = whole ? 'Fretboard' : 'Full guitar'
    view.setAttribute('aria-pressed', String(whole))
    fingers.textContent = visible ? 'Hide hands' : 'Show hands'
    fingers.setAttribute('aria-pressed', String(visible))
  }
  const off = guitar.subscribe((e) => {
    if (e.type === 'pluck')
      status.value = 'String ' + e.string + ' · Fret ' + e.fret
    if (e.type === 'error') status.value = e.message
  })
  byId('strum').onclick = () => guitar.strum('down', 45)
  instrument.onchange = chord.onchange = draw
  view.onclick = () => {
    whole = !whole
    draw()
  }
  fingers.onclick = () => {
    if (whole) fullHands = !fullHands
    else hands = !hands
    draw()
  }
  fingers.hidden = view.hidden = flat
  draw()
  byId('controls').disabled = instrument.disabled = false
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) guitar.stop()
    else {
      off()
      guitar.destroy()
    }
  })
} catch (error) {
  status.value =
    'Could not load the guitar. Serve the whole folder over HTTP and keep sdk/ intact.'
  console.error(error)
}
