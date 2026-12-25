import { createGuitar, planFingerings, planPicking } from './sdk/guitar.js?v=d8b21f7d5173'
import { handPath, songs, styles } from './songs.js?v=d8b21f7d5173'
import { arpeggios, chords, line, progressions, scales } from './practice.js?v=d8b21f7d5173'
import { roots } from './scores.js?v=d8b21f7d5173'
import { roomToSpare } from './workspace.js?v=d8b21f7d5173'

const $ = (id) => document.getElementById(id)
const sdk = { planFingerings, planPicking }
const query = new URLSearchParams(location.search)
const drills = {
  scale: ['Scale', 'Two octaves, up and down', scales],
  arpeggio: ['Arpeggio', 'The notes of a chord, one by one', arpeggios],
  chords: ['Chords', 'Type any chords'],
}
const state = {
  style: Object.hasOwn(styles, query.get('style'))
    ? query.get('style')
    : 'fingerstyle',
  piece: null,
  kind: null,
  view: ['own', 'fret', 'pick'].includes(query.get('view'))
    ? query.get('view')
    : 'front',
  turn: [0, 0],
  zoom: 1,
}
const fail = (e) => {
  $('waiting').hidden = false
  $('waiting').textContent = e.message
}

/* ------------------------------------------------------------ the player */

let program,
  current,
  path,
  notes = [],
  audible = true

// From the nut to the bridge, in millimetres.
const scale = { acoustic: 645, electric: 648 }
function camera(time, way = path) {
  $('stage').parentElement.dataset.view = state.view
  const narrow = $('stage').clientWidth / $('stage').clientHeight < 1.15
  // On a phone, look past the player's own chest to the strings.
  const phone = $('stage').clientWidth < 620
  const bridge = state.kind === 'electric' ? 557 : 517
  const hand = way?.(time) ?? 90
  const shot = {
    front: {
      target: [0, 6, narrow ? 318 : 282],
      orbit: [0.05, 0.08],
      roll: Math.PI,
      zoom: narrow ? 0.235 : 0.215,
    },
    own: {
      target: phone ? [44, 6, 304] : [0, 6, 322],
      orbit: [-0.62, -0.16],
      roll: 0,
      zoom: 0.2,
    },
    fret: {
      target: [11, 14, hand],
      orbit: [-0.68, -0.36],
      roll: 0,
      zoom: narrow ? 0.8 : 0.62,
    },
    pick: {
      target: [12, 22, bridge - 2],
      orbit: [-0.38, -0.75],
      roll: Math.PI - 0.16,
      zoom: narrow ? 0.6 : 0.52,
    },
  }[state.view]
  return {
    ...shot,
    orbit: [shot.orbit[0] + state.turn[0], shot.orbit[1] + state.turn[1]],
    zoom: shot.zoom * state.zoom,
    range: [4, 9],
    horizontal: true,
    light: 0.16,
  }
}

// Open on the first song, as it will be seen: its guitar, its grip and its view.
// Everything it needs is made at once, and nothing jumps when it is ready.
const asked = query.get('play')
const known = songs.find((s) => s.id === asked)
if (known) state.style = known.style
const drill = !known && Object.hasOwn(drills, asked)
const opening = known ?? songs.find((s) => s.style === state.style)
state.kind =
  ['acoustic', 'electric'].find((k) => k === query.get('guitar')) ??
  (drill ? 'acoustic' : opening.guitar)
path = handPath(opening.cues, opening.duration, scale[state.kind])
const { frets, fingers = {} } = opening.cues[0].set
const guitar = await createGuitar($('stage'), {
  input: 'select',
  audio: true,
  loading: 'auto',
  ...(query.has('gl') ? { renderer: 'webgl2' } : {}),
  initial: {
    instrument: state.kind,
    labels: 'none',
    quality: 'studio',
    hands: 'both',
    rig: { body: { visible: true, follow: 1 } },
    camera: camera(0),
    ...(frets && { frets, fingers }),
  },
}).catch((e) => {
  fail(e)
  throw e
})
const { tonic, ...blank } = guitar.snapshot()

/* --------------------------------------------------------------- a piece */

function build() {
  const { style, piece } = state
  const song = songs.find((s) => s.id === piece)
  if (song) return song
  const [title] = drills[piece]
  const bpm = +$('bpm').value
  const instrument = state.kind
  if (piece === 'chords') {
    const names = $('names').value.trim()
    return {
      ...chords(sdk, { names, style, bpm, instrument }),
      title: names,
      about: styles[style] + ', one bar to each chord.',
    }
  }
  const root = $('key').value,
    kind = $('kind').value
  return {
    ...line(sdk, {
      root,
      steps: drills[piece][2][kind],
      style,
      bpm,
      instrument,
    }),
    title: `${root} ${kind} ${title.toLowerCase()}`,
    about: styles[style] + ', two octaves in one position.',
  }
}
function start(at) {
  // On a first visit the song waits for the hands.
  $('waiting').textContent = 'Tuning up…'
  const slow = setTimeout(() => ($('waiting').hidden = false), 300)
  const player = program
  const settle = () => {
    clearTimeout(slow)
    if (player === program) $('waiting').hidden = true
  }
  player.play(at).then(settle, (e) => {
    settle()
    fail(e)
  })
  // The first frame of a new song can take a moment. Say so at once, or a
  // second press would pause it.
  label(true)
}
// Working out a song takes a moment, and the newest choice wins. A song that was
// playing makes way for one that plays.
let latest = 0,
  playOn = false,
  given = ''
// The written song ends a little after its first beat has come round again, and
// so does one that somebody has made of it.
function length(cues) {
  const end = cues.at(-1).at,
    round = end - (current.cues.at(-1).at - current.duration)
  return cues.some((c) => c.at === round) ? round : end
}
async function load({ keep = false, cues } = {}) {
  const request = ++latest
  playOn ||= !!program?.snapshot().playing
  program?.pause()
  // Until then Play would start the song before.
  $('play').disabled = true
  const slow = setTimeout(() => {
    $('waiting').textContent = 'Tuning up…'
    $('waiting').hidden = false
  }, 300)
  try {
    const made = cues
      ? { ...current, cues, duration: length(cues), own: true }
      : build()
    const kind = state.kind
    if (guitar.snapshot().instrument !== kind)
      await guitar.prepareInstrument(kind)
    if (request !== latest) return false
    const list = structuredClone(made.cues)
    list[0].set = {
      ...blank,
      fingers: {},
      instrument: kind,
      quality: 'studio',
      labels: 'none',
      hands: 'both',
      ...list[0].set,
      rig: { body: { visible: true, follow: 1 }, ...list[0].set.rig },
    }
    const way = handPath(made.cues, made.duration, scale[kind])
    const lines = written(made.cues, made.duration)
    list[0].set.camera = camera(0, way)
    const next = await guitar.prepareProgram(list, ({ time }) => ({
      camera: camera(time, way),
    }))
    if (request !== latest) return false
    current = made
    path = way
    notes = lines
    const place = keep ? (program?.snapshot().time ?? 0) : 0
    program = next
    program.loop([0, current.duration])
    program.speed(+$('speed').value)
    $('time').max = current.duration
    program.seek(Math.min(place, current.duration - 1))
    $('title').textContent = current.title
    $('info').textContent = [current.credit, current.about]
      .filter(Boolean)
      .join('. ')
    // What somebody is still writing is not taken from them.
    if (cues) given = pretty(cues)
    else if (!keep || $('cues').value === given)
      $('cues').value = given = pretty(current.cues)
    $('note').textContent = ''
    const on = playOn
    playOn = false
    if (on) start(program.snapshot().time)
    draw(program.snapshot().time)
    // Finer parts of the guitar may still be on their way, on a slow machine for as
    // long as it plays.
    $('play').disabled = false
    if (!on) {
      await guitar.shown()
      if (request === latest) $('waiting').hidden = true
    }
    return request === latest
  } catch (e) {
    if (request === latest) {
      playOn = false
      $('waiting').hidden = true
    }
    throw e
  } finally {
    clearTimeout(slow)
    if (request === latest) $('play').disabled = !program
  }
}
const pretty = (cues) =>
  '[\n' + cues.map((c) => '  ' + JSON.stringify(c)).join(',\n') + '\n]'

/* --------------------------------------------------------------- the TAB */

function written(cues, duration) {
  let frets = []
  const out = []
  for (const { at, set, actions = [] } of cues) {
    frets = set?.frets ?? frets
    if (at >= duration) break
    for (const a of actions) {
      const strings =
        a.type === 'strum'
          ? (a.strings ?? [6, 5, 4, 3, 2, 1]).filter(
              (s) => frets[6 - s] != null,
            )
          : a.string
            ? [a.string]
            : []
      if (a.type === 'strum') out.push({ at, sweep: a.direction, strings })
      for (const s of strings) out.push({ at, s, fret: frets[6 - s] })
    }
  }
  return out
}
const canvas = $('tab'),
  pen = canvas.getContext('2d')
function draw(time) {
  const ratio = devicePixelRatio || 1,
    w = canvas.clientWidth,
    h = 118
  if (canvas.width !== Math.round(w * ratio))
    canvas.width = Math.round(w * ratio)
  if (canvas.height !== Math.round(h * ratio))
    canvas.height = Math.round(h * ratio)
  pen.setTransform(ratio, 0, 0, ratio, 0, 0)
  pen.clearRect(0, 0, w, h)
  const y = (s) => 19 + (s - 1) * 16
  pen.fillStyle = '#d4d6da'
  for (let s = 1; s <= 6; s++) pen.fillRect(0, y(s) - 0.5, w, 1)
  const now = Math.min(240, w * 0.28),
    pace = 0.17
  pen.fillStyle = '#17181a'
  pen.fillRect(now - 0.75, 8, 1.5, h - 16)
  pen.font = '600 13px ui-monospace, Menlo, monospace'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  const span = current?.duration ?? 1
  for (const lap of [-1, 0, 1])
    for (const n of notes) {
      const x = now + (n.at + lap * span - time) * pace
      if (x < -20 || x > w + 20) continue
      const heard = x <= now + 1
      const fresh = heard && now - x < 34
      if (n.sweep) {
        const rows = n.strings.map(y)
        pen.fillStyle = '#b9bcc2'
        pen.fillRect(
          x + 11,
          Math.min(...rows),
          1,
          Math.max(...rows) - Math.min(...rows),
        )
        continue
      }
      const text = String(n.fret)
      pen.fillStyle = fresh ? '#17181a' : '#fff'
      const half = 5 + 4 * text.length
      pen.beginPath()
      pen.roundRect(x - half, y(n.s) - 8, 2 * half, 16, 5)
      pen.fill()
      pen.fillStyle = fresh ? '#fff' : heard ? '#a5a8ae' : '#17181a'
      pen.fillText(text, x, y(n.s) + 0.5)
    }
}

/* -------------------------------------------------------------- controls */

const press = (group, test) => {
  for (const b of group.querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(test(b)))
}
function address() {
  const url = new URL(location.href)
  url.search = ''
  url.searchParams.set('style', state.style)
  url.searchParams.set('play', state.piece)
  url.searchParams.set('guitar', state.kind)
  if (state.view !== 'front') url.searchParams.set('view', state.view)
  history.replaceState(null, '', url)
}
function button(id, title, small) {
  const b = document.createElement('button')
  b.type = 'button'
  b.disabled = !program
  b.dataset.piece = id
  b.textContent = title
  const line = document.createElement('small')
  line.textContent = small
  b.append(line)
  b.onclick = () => choose(id)
  return b
}
function list() {
  const mine = songs.filter((s) => s.style === state.style)
  $('pieces').replaceChildren(
    ...mine.map((s) => button(s.id, s.title, s.credit)),
  )
  press($('styles'), (b) => b.dataset.style === state.style)
  return mine
}
const work = (job) => job.catch(fail)
function choose(piece, kind) {
  const song = songs.find((s) => s.id === piece)
  state.piece = piece
  state.kind = kind ?? song?.guitar ?? state.kind
  $('choices').hidden = !!song
  if (!song) {
    const options = drills[piece][2]
    $('keyField').hidden = $('kindField').hidden = !options
    $('namesField').hidden = !!options
    if (options) {
      const old = $('kind').value
      $('kind').replaceChildren(
        ...Object.keys(options).map((k) => new Option(k, k)),
      )
      if (options[old]) $('kind').value = old
    }
  }
  return refresh()
}
function refresh() {
  for (const id of ['pieces', 'drills'])
    press($(id), (b) => b.dataset.piece === state.piece)
  press($('kinds'), (b) => b.dataset.kind === state.kind)
  press($('views'), (b) => b.dataset.view === state.view)
  $('bpmValue').textContent = $('bpm').value
  address()
  return work(load())
}
for (const [id, name] of Object.entries(styles)) {
  const b = document.createElement('button')
  b.type = 'button'
  b.disabled = true
  b.dataset.style = id
  b.textContent = name
  b.onclick = () => {
    state.style = id
    const mine = list()
    if (drills[state.piece]) refresh()
    else choose(mine[0].id)
  }
  $('styles').append(b)
}
for (const [id, [title, small]] of Object.entries(drills))
  $('drills').append(button(id, title, small))
$('key').replaceChildren(...roots.map((r) => new Option(r, r)))
$('key').value = 'A'
$('names').value = progressions[4]
$('progressions').replaceChildren(...progressions.map((p) => new Option(p)))
for (const id of ['key', 'kind', 'names']) $(id).onchange = refresh
$('bpm').oninput = () => ($('bpmValue').textContent = $('bpm').value)
$('bpm').onchange = refresh
$('choices').onsubmit = (e) => {
  e.preventDefault()
  refresh()
}
function parsed() {
  const cues = JSON.parse($('cues').value)
  if (!Array.isArray(cues) || cues[0]?.at !== 0 || !cues[0].set?.frets)
    throw Error('Start at time 0 with six frets.')
  return cues
}
// Somebody's own cues go along to the other guitar.
const own = () => (current.own ? current.cues : undefined)
for (const b of $('kinds').children)
  b.onclick = () => {
    state.kind = b.dataset.kind
    press($('kinds'), (x) => x === b)
    address()
    work(load({ keep: true, cues: own() }))
  }
function look() {
  $('reset').hidden = state.zoom === 1 && !state.turn[0] && !state.turn[1]
  if (program && !program.snapshot().playing)
    program.seek(program.snapshot().time)
}
for (const b of $('views').children)
  b.onclick = () => {
    Object.assign(state, { view: b.dataset.view, turn: [0, 0], zoom: 1 })
    press($('views'), (x) => x === b)
    address()
    look()
  }
$('reset').onclick = () => {
  Object.assign(state, { turn: [0, 0], zoom: 1 })
  look()
}
// One finger turns the guitar, two bring it closer.
const stage = $('stage'),
  touches = new Map()
let hold
const closer = (zoom) => (state.zoom = Math.min(5, Math.max(0.5, zoom)))
const apart = ([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1])
function grasp() {
  const places = [...touches.values()]
  hold = {
    from: places[0],
    apart: places[1] && apart(places),
    turn: [...state.turn],
    zoom: state.zoom,
  }
}
stage.onpointerdown = (e) => {
  stage.setPointerCapture(e.pointerId)
  touches.set(e.pointerId, [e.clientX, e.clientY])
  grasp()
}
stage.onpointermove = (e) => {
  if (!touches.has(e.pointerId)) return
  touches.set(e.pointerId, [e.clientX, e.clientY])
  const places = [...touches.values()],
    [[x, y]] = places
  if (hold.apart) closer((hold.zoom * apart(places)) / hold.apart)
  else
    state.turn = [
      hold.turn[0] + (hold.from[1] - y) * 0.008,
      Math.max(-1.6, Math.min(1.6, hold.turn[1] + (hold.from[0] - x) * 0.006)),
    ]
  look()
}
stage.onlostpointercapture = (e) => {
  touches.delete(e.pointerId)
  grasp()
}
stage.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey) return
    e.preventDefault()
    closer(state.zoom * Math.exp(-e.deltaY * 0.0015))
    look()
  },
  { passive: false },
)

const minutes = (ms) =>
  Math.floor(ms / 60000) +
  ':' +
  String(Math.floor(ms / 1000) % 60).padStart(2, '0')
const icon = { true: 'M5 4h5v16H5zM14 4h5v16h-5z', false: 'M6 3v18l15-9z' }
let shown
function label(playing) {
  if (shown === playing) return
  shown = playing
  $('play').querySelector('span').textContent = playing ? 'Pause' : 'Play'
  $('play').querySelector('path').setAttribute('d', icon[playing])
}
guitar.subscribe((e) => {
  if (e.type === 'error') fail(Error(e.message))
  if (e.type !== 'time') return
  const { time, playing } = e.clock
  label(playing)
  $('time').value = time
  const text = minutes(time) + ' / ' + minutes(current?.duration ?? 0)
  if ($('clock').textContent !== text) {
    $('clock').textContent = text
    $('time').setAttribute('aria-valuetext', text)
  }
  draw(time)
})
$('play').onclick = () => {
  if (program.snapshot().playing) program.pause()
  else start(program.snapshot().time)
}
addEventListener('keydown', (e) => {
  if (
    e.code !== 'Space' ||
    e.target.closest?.('button, input, select, textarea, summary')
  )
    return
  e.preventDefault()
  $('play').click()
})
$('time').oninput = () => program.seek(+$('time').value)
$('speed').onchange = () => program.speed(+$('speed').value)
$('sound').onclick = async () => {
  const at = program.snapshot()
  program.pause()
  try {
    if (audible) guitar.disableAudio()
    else await guitar.enableAudio()
    audible = !audible
    $('sound').setAttribute('aria-pressed', String(audible))
    $('sound').textContent = audible ? 'Sound on' : 'Sound off'
    if (at.playing) start(at.time)
  } catch (e) {
    fail(e)
  }
}
$('apply').onclick = async () => {
  try {
    if (!(await load({ cues: parsed() })) || document.hidden) return
    start(0)
    $('note').textContent = 'Playing your version'
  } catch (e) {
    $('note').textContent = e.message
  }
}
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('cues').value)
    $('note').textContent = 'Copied'
  } catch {
    $('cues').select()
  }
}
new ResizeObserver(() => {
  look()
  draw(program?.snapshot().time ?? 0)
}).observe(stage)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return
  playOn = false
  program?.pause()
})
addEventListener('pagehide', (e) => {
  if (!e.persisted) guitar.destroy()
})

/* ----------------------------------------------------------------- begin */

list()
await choose(drill ? asked : opening.id, state.kind)
for (const b of document.querySelectorAll('button:disabled, input:disabled'))
  b.disabled = false
// The other guitar follows while nobody plays, so that changing to it is quick.
function fetchOther() {
  if (program.snapshot().playing) return setTimeout(fetchOther, 3000)
  const other = state.kind === 'acoustic' ? 'electric' : 'acoustic'
  guitar.prepareInstrument(other).catch(() => {})
}
if (roomToSpare()) setTimeout(fetchOther, 1000)
// For links to one moment, and for the checks that photograph the page.
globalThis.player = {
  seek: (ms) => program.seek(ms),
  play: (ms) => start(ms),
  pause: () => program.pause(),
  time: () => program.snapshot().time,
  state,
  songs,
  duration: () => current.duration,
}
