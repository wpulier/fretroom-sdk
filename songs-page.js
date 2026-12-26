import { createGuitar, planFingerings, planPicking } from './sdk/guitar.js?v=0d0fc9ac7e84'
import { handPath, songs, styles } from './songs.js?v=0d0fc9ac7e84'
import { arpeggios, chords, line, progressions, scales } from './practice.js?v=0d0fc9ac7e84'
import { roots } from './scores.js?v=0d0fc9ac7e84'
import { carry, grips, refinger, written } from './fingering.js?v=0d0fc9ac7e84'
import { roomToSpare } from './workspace.js?v=0d0fc9ac7e84'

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
  audible = true,
  // The fingers somebody chose, by cue, and their own cues without them.
  chosen = {},
  unfingered
const changed = () => Object.keys(chosen).length > 0

// From the nut to the bridge, in millimetres.
const scale = { acoustic: 645, electric: 648 }
// How each view stands: round the neck, and along it. Turning it further never goes
// past what the guitar can show.
const angles = {
  front: [0.05, 0.08],
  own: [-0.62, -0.16],
  fret: [-0.68, -0.36],
  pick: [-0.38, -0.75],
}
const within = (tilt) => Math.max(-1.42, Math.min(1.42, tilt))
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
      roll: Math.PI,
      zoom: narrow ? 0.235 : 0.215,
    },
    own: {
      target: phone ? [44, 6, 304] : [0, 6, 322],
      roll: 0,
      zoom: 0.2,
    },
    fret: {
      target: [11, 14, hand],
      roll: 0,
      zoom: narrow ? 0.8 : 0.62,
    },
    pick: {
      target: [12, 22, bridge - 2],
      roll: Math.PI - 0.16,
      zoom: narrow ? 0.6 : 0.52,
    },
  }[state.view]
  const [round, tilt] = angles[state.view]
  return {
    ...shot,
    orbit: [round + state.turn[0], within(tilt + state.turn[1])],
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
  closeFinger()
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
async function load({ keep = false, cues, fingers } = {}) {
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
    let made = cues
      ? { ...current, cues, duration: length(cues), own: true }
      : build()
    // The same notes on another guitar, faster or plucked another way keep the
    // fingers somebody chose. Another piece starts with its own.
    let mine = fingers ?? {}
    if (!fingers && changed()) {
      const kept =
        cues === current.cues
          ? { cues, chosen }
          : !cues && carry({ cues: current.cues, chosen }, made.cues)
      if (kept) {
        made = { ...made, cues: kept.cues, own: true }
        mine = kept.chosen
      }
    }
    const follows = fingers && saysWhatPlays()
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
    list[0].set.camera = camera(0, way)
    const next = await guitar.prepareProgram(list, ({ time }) => ({
      camera: camera(time, way),
    }))
    if (request !== latest) return false
    if (!cues) unfingered = undefined
    else if (!changed()) unfingered = current.own && current.cues
    chosen = mine
    current = made
    path = way
    shapes = grips(made.cues, kind, planFingerings)
    notes = written(made.cues, made.duration, shapes)
    mark()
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
    if (cues && !follows) given = pretty(cues)
    else if (follows || !keep || $('cues').value === given)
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
function saysWhatPlays() {
  try {
    const text = JSON.stringify(JSON.parse($('cues').value))
    return text === JSON.stringify(current.cues)
  } catch {
    return false
  }
}
const pretty = (cues) =>
  '[\n' + cues.map((c) => '  ' + JSON.stringify(c)).join(',\n') + '\n]'

/* --------------------------------------------------------------- the TAB */

const canvas = $('tab'),
  pen = canvas.getContext('2d'),
  line1 = 19, // The first string, the first finger number and the steps between.
  finger1 = 123,
  steps = { string: 16, finger: 18 }
let drawn = 0,
  rows = 1
const lineOf = (s) => line1 + (s - 1) * steps.string
const rowOf = (row) => finger1 + row * steps.finger
// Where the beat stands that is heard now, and the pixels to a millisecond.
const now = () => Math.min(240, canvas.clientWidth * 0.28),
  pace = 0.17
function draw(time) {
  drawn = time
  const ratio = devicePixelRatio || 1,
    w = canvas.clientWidth,
    h = rowOf(rows) + 1,
    beat = now()
  if (canvas.width !== Math.round(w * ratio))
    canvas.width = Math.round(w * ratio)
  if (canvas.height !== Math.round(h * ratio))
    canvas.height = Math.round(h * ratio)
  pen.setTransform(ratio, 0, 0, ratio, 0, 0)
  pen.clearRect(0, 0, w, h)
  pen.fillStyle = '#d4d6da'
  for (let s = 1; s <= 6; s++) pen.fillRect(0, lineOf(s) - 0.5, w, 1)
  pen.fillStyle = '#17181a'
  pen.fillRect(beat - 0.75, 8, 1.5, 102)
  pen.font = '600 13px ui-monospace, Menlo, monospace'
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  const span = current?.duration ?? 1
  for (const lap of [-1, 0, 1])
    for (const n of notes) {
      const x = beat + (n.at + lap * span - time) * pace
      if (x < -20 || x > w + 20) continue
      const heard = x <= beat + 1
      const fresh = heard && beat - x < 34
      if (n.sweep) {
        const lines = n.strings.map(lineOf)
        pen.fillStyle = '#b9bcc2'
        pen.fillRect(
          x + 11,
          Math.min(...lines),
          1,
          Math.max(...lines) - Math.min(...lines),
        )
        continue
      }
      const ink = fresh ? '#fff' : heard ? '#a5a8ae' : '#17181a'
      const text = String(n.fret)
      chip(text, x, lineOf(n.s), fresh ? '#17181a' : '#fff', ink)
    }
  pen.font = '600 12px DM, system-ui, sans-serif'
  for (const lap of [-1, 0, 1])
    for (const n of marks) {
      const x = beat + (n.at + lap * span - time) * pace
      if (x < -20 || x > w + 20) continue
      const mine = n === picked && !lap
      const ink = mine ? '#fff' : x <= beat + 1 ? '#8b8e95' : '#17181a'
      chip(String(n.finger), x, rowOf(n.row), mine ? '#3066c2' : '#eceef1', ink)
    }
}
function chip(text, x, y, paper, ink) {
  const half = 5 + 4 * text.length
  pen.fillStyle = paper
  pen.beginPath()
  pen.roundRect(x - half, y - 8, 2 * half, 16, 5)
  pen.fill()
  pen.fillStyle = ink
  pen.fillText(text, x, y + 0.5)
}

/* ----------------------------------------------------------- the fingers */

// A number stands under every fretted note. A barre is one finger and one number.
let shapes = [],
  marks = [],
  picked
function mark() {
  marks = []
  let beat = []
  const stack = () => {
    beat.sort((a, b) => Math.min(...a.strings) - Math.min(...b.strings))
    beat.forEach((n, row) => marks.push(Object.assign(n, { row })))
    beat = []
  }
  for (const { at, s, fret, finger, grip } of notes) {
    if (!finger) continue
    if (beat[0] && beat[0].at !== at) stack()
    const barre = beat.find((n) => n.finger === finger && n.fret === fret)
    if (barre) barre.strings.push(s)
    else beat.push({ at, fret, finger, grip, strings: [s] })
  }
  stack()
  rows = Math.max(1, ...marks.map((n) => n.row + 1))
  canvas.parentElement.style.setProperty('--rows', rows)
  $('fingers').hidden = !marks.length
  if (!picked) return
  const { at, strings } = picked
  const same = marks.find((n) => n.at === at && n.strings.includes(strings[0]))
  if (same) show(same)
  else closeFinger()
}
// The number or the note under a pointer.
function under({ offsetX: x, offsetY: y }) {
  const span = current?.duration ?? 1
  let best,
    least = 20
  for (const lap of [-1, 0, 1])
    for (const n of marks) {
      const aside = Math.abs(now() + (n.at + lap * span - drawn) * pace - x)
      const off = Math.min(
        Math.abs(rowOf(n.row) - y),
        ...n.strings.map((s) => Math.abs(lineOf(s) - y)),
      )
      if (off > 10 || aside + off >= least) continue
      least = aside + off
      best = n
    }
  return best
}
let aim
canvas.onpointerdown = (e) => (aim = under(e))
canvas.onclick = () => aim && pick(aim)
canvas.onpointermove = (e) =>
  (canvas.style.cursor = under(e) ? 'pointer' : 'default')

const digits = [...$('digits').children],
  strings = new Intl.ListFormat('en')
function pick(note) {
  program.pause()
  program.seek(note.at)
  show(note)
  focusFinger()
}
function focusFinger() {
  const held = digits.find((b) => +b.dataset.finger === picked?.finger)
  ;(held ?? digits[0]).focus({ preventScroll: true })
}
function show(note) {
  picked = note
  wishes.clear()
  const { frets } = shapes.find((g) => g.index === note.grip)
  const times = shapes.filter(
    (g) => g.at < current.duration && String(g.frets) === String(frets),
  ).length
  $('which').textContent =
    (note.strings.length > 1 ? 'Strings ' : 'String ') +
    strings.format([...note.strings].sort().map(String)) +
    ', fret ' +
    note.fret
  press($('digits'), (b) => +b.dataset.finger === note.finger)
  for (const b of digits) b.disabled = false
  $('repeats').hidden = times < 2
  $('repeats').lastElementChild.textContent =
    times === 2 ? 'Both times' : `All ${times} times`
  $('original').hidden = !changed()
  $('finger').hidden = false
  advise('')
  $('fingers').setAttribute('aria-expanded', 'true')
  draw(program.snapshot().time)
  tryAll(note)
}
function closeFinger() {
  if (!picked) return
  picked = undefined
  $('finger').hidden = true
  $('fingers').setAttribute('aria-expanded', 'false')
  draw(drawn)
}
function advise(text) {
  $('advice').textContent = text
  $('advice').hidden = !text
}
// Which fingers a hand can use here. Most are known at once, and an unusual chord
// is tried away from the page, so that the page never stands still.
let helper,
  serial = 0
const tries = new Map(),
  wishes = new Map()
function ask(cues, wish) {
  return new Promise((done) => {
    const here = () => done(refinger(cues, { ...wish, plan: planFingerings }))
    if (helper === null) return here()
    try {
      helper ??= hire()
      tries.set(++serial, { done, here })
      helper.postMessage({ id: serial, cues, wish })
    } catch {
      dismiss()
    }
  })
}
function hire() {
  const url = new URL('./fingering-worker.js', import.meta.url)
  url.search = new URL(import.meta.url).search
  const worker = new Worker(url, { type: 'module' })
  worker.onmessage = ({ data: { id, result } }) => {
    tries.get(id)?.done(result)
    tries.delete(id)
  }
  worker.onerror = worker.onmessageerror = dismiss
  return worker
}
function dismiss() {
  helper?.terminate()
  helper = null
  const left = [...tries.values()]
  tries.clear()
  for (const { here } of left) here()
}
function wish(finger) {
  if (!wishes.has(finger))
    wishes.set(
      finger,
      ask(current.cues, {
        index: picked.grip,
        strings: picked.strings,
        finger,
        everywhere: $('everywhere').checked,
        duration: current.duration,
        instrument: state.kind,
        chosen,
      }),
    )
  return wishes.get(finger)
}
const impossible = 'The hand can’t hold this with a dimmed finger.'
async function tryAll(note) {
  for (const b of digits) {
    const finger = +b.dataset.finger
    if (finger === note.finger) continue
    const possible = await wish(finger)
    if (picked !== note) return
    // A button that goes dim or away must not take the keyboard with it.
    if (!possible && b === document.activeElement) focusFinger()
    b.disabled = !possible
    if (!possible) advise(impossible)
  }
}
let turn = 0
async function give(finger) {
  const note = picked,
    mine = ++turn
  if (!note || finger === note.finger) return
  const slow = setTimeout(() => advise('Trying it…'), 200)
  const made = await wish(finger)
  clearTimeout(slow)
  if (mine !== turn || picked?.at !== note.at) return
  advise(made ? '' : impossible)
  if (made) await load({ keep: true, cues: made.cues, fingers: made.chosen })
}
for (const b of digits) b.onclick = () => work(give(+b.dataset.finger))
$('everywhere').onchange = () => wishes.clear()
const beside = (by) => {
  const next = marks[marks.indexOf(picked) + by]
  if (next) pick(next)
}
$('earlier').onclick = () => beside(-1)
$('later').onclick = () => beside(1)
$('original').onclick = () => {
  focusFinger()
  work(load({ keep: true, cues: unfingered || undefined, fingers: {} }))
}
$('done').onclick = () => {
  closeFinger()
  $('fingers').focus({ preventScroll: true })
}
$('fingers').onclick = () => {
  if (picked) return closeFinger()
  const { time } = program.snapshot()
  pick(marks.findLast((n) => n.at <= time + 1) ?? marks[0])
}
$('finger').onkeydown = (e) => {
  const act = {
    Escape: () => $('done').click(),
    ArrowLeft: () => beside(-1),
    ArrowRight: () => beside(1),
  }
  const digit = digits.find((b) => b.dataset.finger === e.key)
  if (!digit && !act[e.key]) return
  e.preventDefault()
  if (digit) digit.click()
  else act[e.key]()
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
  else {
    const tilt = angles[state.view][1]
    state.turn = [
      hold.turn[0] + (hold.from[1] - y) * 0.008,
      within(tilt + hold.turn[1] + (hold.from[0] - x) * 0.006) - tilt,
    ]
  }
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
  strings: () => guitar.performance().strings,
  state,
  songs,
  duration: () => current.duration,
}
