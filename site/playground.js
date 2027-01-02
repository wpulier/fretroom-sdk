import { library, preparingGuitar } from './startup.js'
import { createGuide } from './practice-guide.js'
import { practice } from './practice-state.js'
import {
  createGuitar,
  createMidiInput,
  planFingerings,
  version,
} from './sdk/guitar.js'
import { songs } from './songs.js'
import { roots } from './scores.js'
import { choicesOf, withChoices } from './fingering.js'
import {
  camera as cameraAt, handPath, reach, scoreCamera, steadyHand, trackedNeck,
} from './camera.js'
import { layers, shown, toggled, wear } from './layers.js'
import { turning, fretting, strumming, playTab } from './turning.js'
import { roomToSpare } from './workspace.js'
import {
  build,
  cuesOf,
  defaults,
  fieldsOf,
  isBlank,
  own,
  isBoard,
  mapOf,
  needs,
  noteName,
  patterns,
  progressions,
  qualities,
  replay,
  resting,
  rowOf,
  shapes,
  songOf,
  tempoOf,
  titleOf,
  ways,
} from './pieces.js'
import { demos } from './demos-list.js'
import { readLink, writeLink } from './links.js'
import { createSpace, nameOf } from './space.js'
import { createTab } from './tab.js'
import { createPaper } from './paper.js'
import { createWriter } from './writer.js'
import { chordsIn, withHarmony } from './harmony.js'
import { createEditor } from './editor.js'
import { connectControl } from './control.js'
import { createPerformanceSession } from './sdk/guitar.js'
import { pane } from './panes.js'

const $ = (id) => document.getElementById(id)
// The page also runs on somebody's computer, where the Docs are not beside it.
const docs = document.querySelector('.docs').getAttribute('href')
const labelKind = $('labels').elements.namedItem('labelKind')
const labelLayer = document.querySelector('[data-layer="labels"]')
const motionRate = $('speed').elements.namedItem('motionRate')
const room = document.querySelector('.room')
const query = new URLSearchParams(location.search)
const press = (group, test) => {
  for (const b of group.querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(test(b)))
}
const fail = (e) => {
  $('waiting').hidden = false
  $('waiting').textContent = e.message
}
const work = (job) => job.catch(fail)
const { sheet: sample } = own.find((x) => x.sheet)

/* --------------------------------------------------------- what is asked for */

// What is on: a piece, the way it is played and the guitar it is played on. `slot` is its
// place in a lesson. A way that somebody has chosen stays for whatever comes next.
const state = { view: 'front', turn: [0, 0], zoom: 1, fields: { ...defaults } }
let chosenWay
// What somebody has switched on or off, and the text on the notes: once for all of the
// examples, and for each piece of a lesson.
const link = readLink(query)
const shared = { switched: { ...link?.layers }, words: link?.words, paper: {} }
$('through').checked = !!link?.through
$('octaves').checked = !!link?.octaves
let worn = shared
const mine = () => worn
// The view requested by this piece or its link, independent of the previous file.
let meant

/**
 * A new piece as it goes on: from the list, with the fields that were set before. A link
 * can say more about it.
 */
const start_ = ({ key, fields, sheet, style, kind, view, value, guides }) => ({
  guides,
  key,
  sheet,
  view,
  value,
  fields: {
    ...state.fields,
    // The TAB of one piece is not the start of the next.
    tab: defaults.tab,
    music: undefined,
    directions: undefined,
    phrases: undefined,
    ...(tempoOf(key) && { bpm: tempoOf(key) }),
    ...(sheet && { chords: chordsIn(sheet).join(' ') }),
    ...fields,
  },
  style: style ?? chosenWay ?? songOf(key)?.style ?? state.style ?? 'pick',
  kind: kind ?? songOf(key)?.guitar ?? state.kind ?? 'acoustic',
})
// Whether somebody is writing TAB, and what was played before they changed it.
let writing = false,
  heard
function take(piece, slot) {
  // Undo belongs to the saved revision. Changing the hand or instrument
  // rebuilds playback without taking a new revision.
  $('undoMusic').hidden = true
  clearTimeout(soon.tab)
  delete soon.tab
  heard = undefined
  writing = piece.key === 'tab' && isBlank(piece.fields?.tab ?? '')
  state.slot = slot
  state.guideId = 'example.' + rowOf(piece) + (piece.key === 'pattern' ? '.' + piece.fields?.pattern : '')
  state.includedGuides = piece.guides
  state.guideLink = !!songOf(piece.key) || piece.key.startsWith('board.') || piece.key.startsWith('technique.')
  state.spacing = space.prefs.get('spacing.' + (slot ?? state.guideId))
  state.key = piece.key
  state.fields = {
    ...defaults,
    bpm: tempoOf(piece.key) ?? defaults.bpm,
    ...piece.fields,
  }
  state.pace = 100
  state.tempo = piece.tempo
  state.given = piece.fields ?? {}
  state.style = piece.style
  state.authoredStyle = piece.style
  state.pickingChoice = undefined
  // The instrument is a listening preference. Leave the authored score intact.
  state.authoredKind = piece.kind
  const preferred =
    piece.key === 'music' && slot
      ? space.prefs.get('guitar.' + slot)
      : undefined
  const music = state.fields.music
  const defaultKind =
    piece.key === 'board.empty' || space.preview ||
    (piece.key === 'music' &&
      !music?.instrument &&
      !music?.sections?.some((s) => s.music.instrument) &&
      piece.kind !== 'electric')
      ? space.prefs.get('guitar.default')
      : undefined
  const choice = preferred ?? defaultKind
  state.guitarChoice = ['acoustic', 'electric'].includes(choice)
    ? choice
    : undefined
  state.kind = state.guitarChoice ?? piece.kind
  state.value = piece.value
  state.choices = piece.fingers
  // The score is the source of a playable chord sheet. Keep lyrics attached
  // to other kinds of music independent, as in older files.
  state.sheet =
    piece.key === 'music' && piece.fields?.music?.kind === 'sheet'
      ? piece.fields.music.text
      : piece.sheet
  state.notes = piece.notes
  state.shapes = piece.shapes
  worn = slot
    ? {
        switched: { ...piece.layers },
        words: piece.words,
        paper: { ...piece.paper },
      }
    : shared
  state.authoredView = piece.view
  meant = piece.view
  state.led = !!meant
}
/**
 * The piece that is on, as somebody has set it by now. What it does not say, and nobody has
 * chosen, it still does not say.
 */
function capture() {
  if (!current || pending || current.slot !== state.slot) return
  const { key, style, kind, sheet, notes, shapes } = state
  return {
    key,
    style: key === 'music' ? state.authoredStyle : style,
    kind: key === 'music' ? state.authoredKind : kind,
    sheet:
      key === 'music' && state.fields.music?.kind === 'sheet'
        ? undefined
        : sheet,
    notes,
    shapes,
    guides: state.includedGuides,
    fields: Object.fromEntries(
      fieldsOf(key)
        .filter(
          (name) =>
            name in state.given || state.fields[name] !== defaults[name],
        )
        .map((name) => [name, state.fields[name]]),
    ),
    value: written() ? current.value : undefined,
    // The tempo that these were written in, whatever they are played at.
    tempo: written() ? current.tempo : undefined,
    // The notes are the piece's own, and only some fingers are somebody's. Who has only
    // looked leaves them as they stand there.
    fingers:
      chosen === came
        ? state.choices
        : refingered() && !written()
          ? choicesOf(current.cues, chosen, current.duration)
          : undefined,
    view:
      key === 'music' ? state.authoredView : state.led ? state.view : undefined,
    layers: { ...worn.switched },
    words: worn.words,
    // An example that goes into a lesson takes what is on its sheet along.
    paper: { ...worn.paper },
  }
}
/** The same for a lesson. A demo that only a link opens goes there as what it shows. */
function toLesson() {
  const piece = capture()
  if (!piece || !demos[piece.key]) return piece
  return {
    ...piece,
    fields: {},
    title: titleOf(piece),
    ...(still()
      ? { key: 'board.free', value: poseNow() }
      : { key: 'cues', value: structuredClone(current.value) }),
  }
}
function keep() {
  const piece = capture()
  if (piece) space.keep(piece, state.slot)
}

/* -------------------------------------------------- the fields over the guitar */

const fill = (id, options) =>
  $(id).replaceChildren(
    ...options.map(([value, text]) => new Option(text, value)),
  )
const flats = roots.map((r) => [r, r.replace('b', '♭')])
fill('key', flats)
fill('chord', flats)
fill('quality', qualities)
fill(
  'pattern',
  Object.entries(patterns).map(([id, [name]]) => [id, name]),
)
$('progressions').replaceChildren(...progressions.map((p) => new Option(p)))
// Each field and its place on the page.
const inputs = {
  root: 'key',
  chord: 'chord',
  quality: 'quality',
  place: 'place',
  chords: 'chords',
  pattern: 'pattern',
  strings: 'strings',
  frets: 'frets',
  each: 'each',
}
// Travis picking is all about the thumb, where fingers play it.
const thumbs = () =>
  state.fields.pattern === 'Travis' && state.style === 'fingerstyle'
const unmarked = music => ['textTab','tab'].includes(music?.kind) &&
  !music.subdivision && !music.onsets && !music.events?.some(e =>
    e.at !== undefined || e.duration !== undefined || e.notes?.some(n => n?.duration))
const hasRhythm = () => !!state.fields.rhythm?.trim()
function fields(key) {
  const asks = [
    ...needs(key).filter(
      (name) =>
        // Marks say how long each note is, and otherwise all are as long.
        (name !== 'thumb' || thumbs()) &&
        (name !== 'each' || (!hasRhythm() && !writing)),
    ),
    ...(key === 'music' && unmarked(state.fields.music) ? ['each'] : []),
    ...(current?.key === key && current.steps.length > 1 ? ['step'] : []),
  ]
  for (const el of $('choices').querySelectorAll('[data-for]'))
    el.hidden = !asks.includes(el.dataset.for)
  if (key === 'board.chord')
    fill('place', shapes(state.fields.chord, state.fields.quality))
  for (const [name, id] of Object.entries(inputs))
    if (asks.includes(name) && document.activeElement !== $(id))
      $(id).value = state.fields[name]
  if (key === 'music') $('each').value = state.spacing || 'eighth'
  $('thumb').checked = !!state.fields.thumb
  if (key === 'board.chord' && !$('place').value) $('place').selectedIndex = 0
  // The sheet says which chords they are, and is where they are written.
  if (state.sheet !== undefined) $('chords').closest('label').hidden = true
  // The TAB rolls by, or it is written, in the same place.
  const here = key === 'tab' && writing
  $('onTab').toggleAttribute('data-writing', here)
  document.querySelector('.strip').toggleAttribute('data-writing', here)
  if (here) writer?.show(state.fields, state.slot)
  else writer?.hide()
  $('editTab').hidden = key !== 'tab'
  $('editTab').textContent = writing ? 'Done' : 'Edit TAB'
  if (current?.key === key && !still()) {
    const inBeats = current.directed || hasBeat()
    $('tempo').ariaLabel = inBeats ? 'Tempo' : 'Playback speed'
    $('bpm').ariaLabel = inBeats ? 'Tempo in BPM' : 'Speed in percent'
    $('bpm').step = current.directed ? 'any' : '1'
    $('unit').textContent = inBeats ? 'BPM' : '%'
    $('slower').title = current.directed ? 'Decrease tempo by 1 BPM' : 'Slower'
    $('faster').title = current.directed ? 'Increase tempo by 1 BPM' : 'Faster'
    showTempo(program.snapshot(), rehearsal.tempo(app.time))
  }
}
/* A bend and somebody's own cues have no beat. They go by how fast they are, in percent. */
const hasBeat = () => needs(state.key).includes('bpm')
function limits() {
  const { bpm } = state.fields,
    own = songOf(state.key)?.bpm
  if (current?.directed) return [10, 300]
  if (!hasBeat()) return [10, 200]
  // The guitar plays what is written at most three times as fast.
  if (own) return [20, Math.min(300, 3 * own)]
  // Hands shift faster over a few strings than from chord to chord. What a lesson asks for
  // is played as it is.
  const most = ['pattern', 'strum', 'tab'].includes(state.key) ? 220 : 160
  return [Math.min(20, bpm), Math.max(most, bpm)]
}
const within = (n, [min, max] = limits()) => Math.max(min, Math.min(max, n))
/** The number beside Play. */
const pace = () => within(hasBeat() ? state.fields.bpm : state.pace)
/** How fast that is for the cues that are on. */
function rate() {
  const { tempo = pace() } = current
  const asked = hasBeat() ? pace() / tempo : pace() / 100
  return Math.max(0.1, Math.min(3, asked * motionRate.value))
}
const settings = () => ({
  ...state.fields,
  style: state.style,
  kind: state.kind,
  shapes: state.shapes,
})

let rehearsal, coach,
  space,
  paper,
  writer,
  // A piece is on its way to the stage.
  loading = false
// What somebody has typed is on as soon as they stop typing.
const soon = {}
const [firstPiece, firstSlot] = await (async () => {
  space = await createSpace(await library, {
    start: start_,
    bookmark: () => marked(),
    selection: () => rehearsal.selection(),
    toLesson,
    async validatePiece(piece) {
      if (piece.play !== 'music') return
      const tested = await session.validate(piece)
      if (!tested.ok) {
        const issue = tested.issues[0]
        throw Error([issue.eventId, issue.message].filter(Boolean).join(' · '))
      }
    },
    keep() {
      paper?.flush()
      keep()
    },
    busy: () => loading || Object.keys(soon).length > 0,
    way: () => state.style,
    play(piece, slot) {
      coach?.finish(false)
      rehearsal?.save()
      paper?.leave()
      untried()
      // Different TAB examples both have no lesson slot.
      const editing =
        current?.directed &&
        piece.key === 'music' &&
        slot !== undefined &&
        slot === current.slot
      const { pace, led, pickingChoice } = state
      take(piece, slot)
      if (editing) Object.assign(state, { pace, led, pickingChoice })
      if (!guitar) return
      named()
      marked()
      // How slowly somebody has looked at one piece says nothing about the next.
      if (!editing) motionRate.value = '1'
      return work(load({ fresh: true }))
    },
  })
  return space.first(query, link)
})()
take(firstPiece, firstSlot)
/* ------------------------------------------------------------- the camera */

const scale = { acoustic: 645, electric: 648 } // From the nut to the bridge, in mm.
let guitar,
  program,
  current,
  cast,
  path,
  // Without 3D there are no hands to watch.
  flat = false,
  // How somebody has lit and laid a diagram.
  bench = {}
// The SDK already fits the neck to the available width. Applying the aspect
// ratio again when the guide opens shrinks labels twice and moves the nut.
const seenFrom = (looks, way, time) => cameraAt(size(), looks, way.fret, time)
const trackHand = $('trackHand')
trackHand.checked = space.prefs.get('camera.trackHand', true) !== false
trackHand.onchange = () => {
  space.prefs.set('camera.trackHand', trackHand.checked)
  look()
}
const size = () => ({
  width: $('stage').clientWidth,
  height: $('stage').clientHeight,
})
// Whether the camera of the cues is on: that of a diagram, or of a player whose cues
// have one until somebody looks from somewhere else.
const cued = (made) =>
  made.board
    ? state.view === 'neck'
    : !state.led && scoreCamera(made.cues).cued
// Where a piece is seen from until somebody looks from somewhere else. Whatever they
// switch on or off, the camera stays there.
const natural = (made) => flat ? 'neck' : (made.view ?? 'front')
const plain = (made, seen) => ({
  ...(cued(made) ? seen : scoreCamera(made.cues).neck),
  ...bench,
})
function lens(time, seen = cast?.[0].set.camera, made = current, way = path) {
  if (!cued(made) && state.view !== 'neck') return seenFrom(state, way, time)
  const view = plain(made, seen),
    [higher, right] = state.turn
  if (state.view === 'neck') {
    const overhead = {
      ...view, orbit: null, target: null, horizontal: true, roll: 0,
      whole: false, autoFit: false,
      zoom: Math.max(0.08, Math.min(6, (view.zoom ?? 1) * state.zoom)),
    }
    return trackHand.checked && !cued(made) && way.neck
      ? trackedNeck(size(), overhead, scale[state.kind], way.neck, time)
      : overhead
  }
  if (!higher && !right && state.zoom === 1) return view
  const [round, along] = view.orbit ?? [0, 0]
  return {
    ...view,
    zoom: Math.max(0.08, Math.min(6, view.zoom * state.zoom)),
    orbit: view.horizontal
      ? [round + higher, along + right]
      : [round + right, along - higher],
  }
}
function limit([higher, right]) {
  if (state.view === 'neck') return [0, 0]
  if (!cued(current) && state.view !== 'neck')
    return reach(seenFrom({ ...state, turn: [0, 0] }, path, 0), [higher, right])
  const { orbit, horizontal } = plain(current, cast[0].set.camera)
  const [round, along] = orbit ?? [0, 0]
  const within = (x, base) => Math.max(-1.25, Math.min(1.25, base + x)) - base
  return horizontal
    ? [within(higher, round), within(right, along)]
    : [-within(-higher, along), within(right, round)]
}

/* ------------------------------------------------------------- the player */

const player = {
  hands: 'both',
  // The room stays as it is when somebody leaves it.
  lighting: 'player',
  rig: { body: { visible: true, follow: 1 } },
}
const board = {
  horizontal: true,
  orbit: [0.3, 0.09],
  range: [3, 7],
}
// A saved grip may supply just the six frets. Include the open strings
// when choosing its initial frame, then keep that frame as the user taps.
const gripRange = (cues) => cues[0].set?.camera?.range ?? scoreCamera(cues).neck.range
let factory = {
  hands: 'off',
  labels: 'interval',
  hiddenLayers: [],
  markers: [],
  guides: [],
  callouts: [],
  rig: {},
}
// The cues as the guitar gets them: whatever they leave out starts afresh.
function dress(made, kind, way, { switched, words } = worn) {
  const list = structuredClone(
    made.own || made.key === 'cues'
      ? withHarmony(made.cues, made.duration)
      : made.cues,
  )
  const set = list[0].set ?? {}
  const base = {
    ...factory,
    quality: 'studio',
    ...player,
    labelStyle: $('through').checked ? 'through' : 'board',
    labels: 'note',
    octaves: $('octaves').checked,
    ...(made.root && { root: made.root }),
  }
  list[0].set = {
    ...base,
    ...set,
    instrument: kind,
    rig: { ...base.rig, ...set.rig },
    camera: {
      ...factory.camera,
      ...(made.board
        ? board
        : state.view === 'neck'
          ? scoreCamera(made.cues).neck
          : seenFrom(state, way, 0)),
      ...(made.input === 'fret' && { range: gripRange(made.cues) }),
      ...set.camera,
    },
  }
  const { labels, octaves, root } = list[0].set
  const map =
    made.mapped &&
    mapOf(made.cues, root, {
      words: words ?? (labels === 'none' ? 'note' : labels),
      octaves,
    })
  return wear(list, { switched, words, map })
}
// Where the fretting hand is, in time. One that waits stands in the middle of its diagram,
// and where every tap is another note the view stands still.
function follow({ cues, duration, input }, kind) {
  if (
    input !== 'fret' &&
    cues.some((c) => c.set?.frets?.some((f) => f !== null))
  ) {
    return {
      fret: steadyHand(cues, duration || 1, scale[kind]),
      neck: duration && handPath(cues, duration, scale[kind], { overhead: true }),
    }
  }
  const [low, high] =
    input === 'fret'
      ? gripRange(cues)
      : (cues[0].set?.camera?.range ?? board.range)
  const middle = scale[kind] * (1 - 2 ** (-(low + high - 1) / 24))
  return { fret: () => middle }
}

/* ------------------------------------------------------------ how it is played */

const tabPassage = (music) => ['tab', 'textTab', 'events'].includes(music?.kind)
const playingTab = () => {
  const { music } = state.fields
  return state.key === 'music' && (tabPassage(music) ||
    (music?.kind === 'song' && music.sections.every(s => tabPassage(s.music))))
}

// Only one arrangement should take over the transport at a time. Remember
// the last click, including a return to the hand that's still on screen.
let pickingChange
async function changePicking(id) {
  if (pending) return
  if (pickingChange?.request === latest) {
    pickingChange.next = id
    return
  }
  if (loading || state.style === id) return
  const job = load({ keep: true, picking: id })
  const change = { request: latest }
  pickingChange = change
  try {
    await job
  } catch (error) {
    if (change.request === latest) {
      listed()
      space.toast(error.message)
    }
  } finally {
    if (pickingChange === change) pickingChange = undefined
  }
  // A new piece or edit supersedes the pending choice as well as the load.
  if (change.request === latest && change.next) return changePicking(change.next)
}

for (const [id, name] of Object.entries(ways)) {
  const b = document.createElement('button')
  b.type = 'button'
  b.dataset.way = id
  b.textContent = name
  b.onclick = () => {
    if (current?.directed && playingTab()) return work(changePicking(id))
    if (state.style === id) return
    state.style = id
    if (!state.slot) chosenWay = id
    marked()
    // The notes that somebody has changed themselves stay the same ones.
    const value =
      !pending && written() && Array.isArray(current.value)
        ? replay(current.value, id)
        : !pending && written() && current.board
          ? {
              ...current.value,
              rig: { ...current.value.rig, plectrum: resting[id] },
            }
          : undefined
    state.value = undefined
    return work(load({ keep: true, value }))
  }
  $('ways').append(b)
}
function listed() {
  press($('ways'), (b) => b.dataset.way === state.style)
  press($('kinds'), (b) => b.dataset.kind === state.kind)
}
fields(state.key)
space.draw()
listed()

/* ------------------------------------------------- the room for each part */

const wide = (id) => $(id).getBoundingClientRect()
const list = pane('list', $('listEdge'), {
  size: () => wide('list').width,
  way: 1,
  least: 150,
  most: () => Math.min(420, innerWidth * 0.4),
  changed(open) {
    $('fold').title = open ? 'Hide the list' : 'Show the list'
    $('fold').ariaLabel = $('fold').title
    $('fold').ariaExpanded = String(open)
  },
})
$('fold').onclick = () => {
  list.fold()
  if (!list.folded) $('list').scrollIntoView({ block: 'nearest' })
}
const sheetRoom = pane('paper', $('paperEdge'), {
  size: () => $('paper').offsetHeight,
  changed(open) {
    $('foldSheet').textContent = open ? 'Fold sheet' : 'Show sheet'
    $('foldSheet').ariaExpanded = String(open)
  },
  way: -1,
  least: 90,
  // The guitar keeps a part of the picture.
  most: () => $('paper').offsetHeight + wide('stage').height - 180,
})

$('foldSheet').onclick = () => sheetRoom.fold()

/* ------------------------------------------------------------ the guitar */

preparingGuitar()
const first =
  state.key === 'music'
    ? undefined
    : await build(state.key, settings()).catch(() => undefined)
const opening = {
  ...first,
  key: state.key,
  own: !!state.value,
  board: isBoard(state.key),
  ...(first ? cuesOf(state.value ?? first.value) : { cues: [{ at: 0 }] }),
}
opening.duration ??= opening.cues.at(-1).at
state.view = meant ?? natural(opening)
path = follow(opening, state.kind)
const initial = dress(opening, state.kind, path)[0].set
Object.assign(initial.camera, lens(0, initial.camera, opening, path))
guitar = await createGuitar($('stage'), {
  input: 'select',
  openWhenEmpty: true,
  audio: true,
  loading: 'auto',
  ...(query.has('flat')
    ? { renderer: '2d' }
    : query.has('gl')
      ? { renderer: 'webgl2' }
      : {}),
  initial,
}).catch((e) => {
  fail(e)
  throw e
})
// Without 3D, or once the browser has taken it away, there is a flat fretboard.
function flatten() {
  flat = guitar.backend === '2D'
  $('fallback').hidden = !flat
  if (flat) $('showLayers').title = 'Show or hide strings, frets and labels'
  for (const b of $('layers').children)
    if (flat && ['guitar', 'hands', 'player'].includes(b.dataset.layer))
      b.hidden = true
  $('version').textContent = `SDK ${version}, ${guitar.backend}`
}
flatten()
$('again').onclick = () => {
  const url = new URL(location.href)
  if (!url.searchParams.has('flat')) return location.reload()
  url.searchParams.delete('flat')
  location.assign(url)
}

const { tonic, ...born } = guitar.snapshot()
factory = {
  ...born,
  instrument: 'acoustic',
  quality: 'study',
  hands: 'off',
  labels: 'interval',
  octaves: false,
  hiddenLayers: [],
  rig: {},
  physics: {},
  root: 0,
  roles: {},
  frets: [null, null, null, null, null, null],
  fingers: {},
  markers: [],
  guides: [],
  callouts: [],
  parts: {},
  bends: {},
  slides: {},
  camera: {
    ...born.camera,
    range: [3, 7],
    horizontal: false,
    zoom: 1,
    orbit: null,
    roll: 0,
    target: null,
    light: 0,
    whole: false,
  },
}
const hand =
  !flat &&
  turning($('stage'), state, {
    limit,
    changed: look,
    wheel: 'zoom',
    closest: 5,
    farthest: 0.5,
  })
const still = () => !current?.duration
// String positions come from the same camera that draws the instrument.
// A drag on a score in playback always retains the camera controls.
const canStrum = () => current?.board && still() && !pending &&
  (current.input === 'fret' || current.key === 'board.chord')
const pickString = (string, options) => {
  if (canStrum()) guitar.pluck(string, options)
}
fretting($('stage'), guitar, {
  editable: () => canStrum() && current.input === 'fret' && current,
  target: $('fretTarget'),
  place: placeFinger,
  commit: commitGrip,
})
strumming($('stage'), () => canStrum() ? guitar.projectStrings() : [], pickString)
const emptyTab = $('emptyTab')
const openStrings = ['e', 'B', 'G', 'D', 'A', 'E'].map((name, index) => {
  const button = document.createElement('button')
  button.type = 'button'
  const pitch = index === 0 ? 'high E' : index === 5 ? 'low E' : name
  button.ariaLabel = 'Play open ' + pitch + ', string ' + (index + 1)
  button.textContent = name
  emptyTab.append(button)
  return button
})
playTab(emptyTab, openStrings, pickString)
const dimString = []
const session = createPerformanceSession(guitar, {
  quality: 'studio',
  override(clock, seen) {
    if (!current?.directed) return
    const live = session.liveLabels
    const [{ set }] = wear([{ set: seen }], {
      switched: live === undefined
        ? worn.switched
        : { ...worn.switched, labels: live !== 'none' },
      words: live ?? worn.words,
    })
    // Use the Playground lens for ordinary music. Only an explicit shot
    // takes over, and choosing a view always gives control back to the user.
    const followShot = !flat && !state.led && !hand?.turned && hasShot()
    return {
      ...(!followShot && { camera: lens(clock.time, seen.camera) }),
      labels: set.labels,
      hiddenLayers: set.hiddenLayers,
      hands: set.hands,
      rig: set.rig,
      ...editor.pose(set),
    }
  },
})
const hasShot = () => session.hasCamera || current?.shots
function directedSource(instrument, picking) {
  const { music, directions, phrases } = state.fields
  const spacing = unmarked(music) && state.spacing
  if (!instrument && !picking && !spacing) return { music, directions, phrases }
  // Only change the playback copy. Keep the score, left-hand fingering,
  // techniques, and the author's original right-hand assignments on disk.
  const played = structuredClone(music)
  if (spacing) played.subdivision = spacing
  const freeHand = (event) => {
    for (const note of event.notes ?? [])
      if (note && typeof note === 'object') delete note.player
  }
  const parts = played.kind === 'song' ? played.sections : [{ music: played }]
  for (const part of parts) {
    if (instrument) part.music.instrument = instrument
    if (!picking || picking === (part.music.style ?? music.style)) continue
    part.music.style = picking
    part.music.events?.forEach(freeHand)
    for (const repeat of Object.values(part.variations ?? {}))
      Object.values(repeat).forEach(freeHand)
  }
  if (instrument) played.instrument = instrument
  if (picking) played.style = picking
  return { music: played, directions, phrases }
}
/** Draws the picture anew, after somebody has moved something. */
function look() {
  $('reset').hidden = !hand?.turned
  $('resumeCamera').hidden = !(
    current?.directed &&
    !flat &&
    (session.hasCamera || (current.shots && (hand?.turned || state.led)))
  )
  if (!program) return
  if (still()) {
    const { camera, ...set } = cast[0].set
    guitar.set({ camera: { ...camera, ...lens(0) }, ...editor.pose(set) })
  } else if (!program.snapshot().playing) program.seek(program.snapshot().time)
  editor.soon(true)
}

/* ---------------------------------------------------------------- a piece */

// The fingers somebody chose, by cue, and their own cues without them. `came` is `chosen`
// for as long as nobody has touched the ones that came with the piece.
let chosen = {},
  came,
  unfingered
const refingered = () => Object.keys(chosen).length > 0
// Whether somebody has written the cues, more than a finger here and there.
const written = () => !!current?.own && (!refingered() || !!unfingered)
// The written song ends a little after its first beat has come round again, and
// so does one that somebody has made of it.
function length(cues, { cues: old, duration }) {
  const end = cues.at(-1).at,
    round = end - (old.at(-1).at - duration)
  return cues.some((c) => c.at === round) ? round : end
}
// Other cues in the place of the ones that are on.
const put = ({ value, step }, cues) =>
  value?.version === 2
    ? {
        ...value,
        steps: value.steps.map((s) => (s.id === step ? { ...s, cues } : s)),
      }
    : Array.isArray(value)
      ? cues
      : cues[0].set
// Every pose that a value starts a cue list with.
const poses = (value) =>
  value.version === 2
    ? value.steps.map((s) => (s.cues[0].set ??= {}))
    : [Array.isArray(value) ? (value[0].set ??= {}) : value]
// Somebody's own cues for the other guitar.
function onto(value, kind) {
  const next = structuredClone(value)
  const named = poses(next).filter((pose) => pose.instrument)
  for (const pose of named) pose.instrument = kind
  return named.length ? next : value
}
function check(made) {
  if (!made.board && !made.cues[0].set?.frets)
    throw Error('Start at time 0 with six frets.')
  return made
}
/** Takes on a value: a list of cues, a pose or a lesson. */
function taken(value, made, step) {
  const next = { ...made, value, ...cuesOf(value, step), own: true }
  return check({ ...next, duration: length(next.cues, made) })
}

const loaded = new Set([state.kind])
// Working out a song takes a moment, and the newest choice wins. A song that was
// playing makes way for one that plays.
let latest = 0,
  playOn = false,
  // The piece that somebody has asked for is not the one on the stage yet.
  pending = false,
  // The layers that were switched since the guitar got its cues, and whether those cues
  // have fingers in them.
  since = {},
  covered = false,
  handless = false,
  // What waits for its sound says so, unless something else has started since.
  starts = 0
/**
 * Plays `value`, or what the fields ask for. `keep` stays at the same moment, `fresh`
 * is another piece, `inTime` stays at the same beat in another tempo, `fingers` holds the
 * ones that somebody has asked for, `typed` is what
 * they wrote themselves.
 */
async function load({
  keep: same = false,
  fresh = false,
  picking = state.pickingChoice,
  value,
  fingers,
  own,
  typed = false,
  inTime = false,
  reSpace,
} = {}) {
  coach?.finish(false)
  // Whatever else is chosen while a piece is on its way, it is still another piece.
  if (pending && value !== undefined) return false
  session.cancelPending()
  pending = fresh ||= pending
  same &&= !fresh
  inTime &&= !fresh
  const request = ++latest,
    { key } = state,
    { slot } = state,
    set = worn,
    before = structuredClone(set)
  loading = true
  playOn ||= !!program?.snapshot().playing
  const editing =
    key === 'music' &&
    value === undefined &&
    current?.directed &&
    (!fresh || slot !== undefined) &&
    current.slot === slot
  cancelCount()
  if (!editing) program?.pause()
  if (!editing) quiet()
  ++starts
  // Until then Play would start the song before.
  $('play').disabled = true
  $('apply').disabled = fresh
  const slow = setTimeout(() => {
    $('waiting').textContent = 'Getting ready…'
    $('waiting').hidden = false
  }, 300)
  try {
    const step = fresh ? undefined : $('step').value
    let made
    if (value !== undefined) made = taken(value, current, step)
    else {
      // Somebody's own cues are as long as they were written.
      const bpm = (fresh && state.value && state.tempo) || state.fields.bpm
      let arrangement
      if (key === 'music') {
        if (!playingTab()) picking = undefined
        let source = directedSource(state.guitarChoice, picking)
        let tested = await session.validate(source)
        if (request !== latest) return false
        if (!tested.ok && fresh && picking) {
          picking = undefined
          source = directedSource(state.guitarChoice, null)
          tested = await session.validate(source)
          if (request !== latest) return false
        }
        // A selection saved for an earlier revision may no longer fit its frets.
        if (!tested.ok && fresh && state.guitarChoice) {
          source = directedSource(null, picking)
          tested = await session.validate(source)
          if (request !== latest) return false
          if (tested.ok) {
            state.guitarChoice = undefined
            space.toast('This piece needs its original guitar.')
          }
        }
        if (request !== latest) return false
        if (!tested.ok) throw Error(tested.issues[0].message)
        const result = await session.apply(source, editing ? 'edit' : 'open')
        if (request !== latest) return false
        if (!result.ok) throw Error(result.issues[0].message)
        arrangement = session.player.arrangement
        state.pickingChoice = picking
        if (playingTab())
          state.style = arrangement.events[0]?.style ?? source.music.style ??
            (source.music.kind === 'textTab' ? 'pick' : undefined)
      }
      made = await build(key, { ...settings(), bpm, arrangement })
      if (request !== latest) return false
      const { cues } = cuesOf(made.value, step)
      const duration = made.duration ?? cues.at(-1).at
      made = { ...made, key, slot, ...cuesOf(made.value, step), duration }
      made.once = fresh || current.board ? !!made.board : current.once
      if (fresh && state.value) made = taken(state.value, made)
    }
    if (own !== undefined) made.own = own
    // The same notes on another guitar, faster or plucked another way keep the
    // fingers somebody chose. Another piece starts with its own.
    let chose = fingers ?? {}
    const asks = fresh
      ? !state.value && state.choices
      : refingered() && choicesOf(current.cues, chosen, current.duration)
    if (!fingers && asks) {
      const equal = value !== undefined && value === current.value
      const kept = equal
        ? { cues: made.cues, chosen }
        : value === undefined &&
          withChoices(made.cues, asks, {
            duration: made.duration,
            instrument: made.cues[0].set?.instrument ?? state.kind,
            plan: planFingerings,
          })
      if (kept && Object.keys(kept.chosen).length) {
        made.value = equal ? value : put(made, kept.cues)
        Object.assign(made, { cues: kept.cues, own: true })
        chose = kept.chosen
      }
    }
    const kind = made.cues[0].set?.instrument ?? state.kind
    for (const k of [kind, ...made.cues.map((c) => c.set?.instrument)])
      if (k && !loaded.has(k)) {
        await guitar.prepareInstrument(k)
        loaded.add(k)
      }
    if (request !== latest) return false
    if (typed) obey(set, made, kind)
    if (fresh && !editing) {
      sit(meant ?? natural(made), made.board)
      state.led = !!meant
      bench = {}
    }
    state.kind = kind
    const way = follow(made, kind)
    const list = dress(made, kind, way)
    since = {}
    covered = false
    wrong()
    const next =
      made.directed && !made.own
        ? session.player
        : await guitar.prepareProgram(list, (clock, seen) => {
            const [{ set: pose }] = Object.keys(since).length
              ? wear([{ set: seen }], { switched: since })
              : [{ set: seen }]
            return {
              camera: lens(clock.time, seen.camera, made, way),
              ...(pose !== seen && { hands: pose.hands, rig: pose.rig }),
              ...editor.pose(pose),
            }
          })
    if (request !== latest) return false
    if (value === undefined) unfingered = undefined
    else if (!refingered()) unfingered = current.own && current.value
    chosen = chose
    if (fresh) came = chose
    const was = program?.snapshot().time ?? 0,
      place = same ? was : inTime ? (was * current.tempo) / made.tempo : 0
    if (made.own) made.directed = false
    if (made.directed) {
      made.shots = session.track.points.some(
        ({ shot }) => shot.view || shot.camera,
      )
      if (editing) made.transportMode = current.transportMode
      made.once = editing ? !session.player.snapshot().loop : false
      if (!editing) $('resumeCamera').hidden = true
    }
    // Validation can warm the new score before the renderer has drawn
    // its instrument. A fast load can cancel the delayed progress notice.
    const switchingModel = !flat && cast && cast[0].set.instrument !== kind
    current = made
    cast = list
    path = way
    program = next
    handless = list[0].set.hands === 'off'
    pending = false
    if (slot) space.trouble(slot, '')
    meant = undefined
    editor.turnTo(key)
    face()
    paper.write()
    // Six empty strings wait for the first number, and the words of a sheet for others.
    if (fresh && document.activeElement === document.body) {
      if (writing) writer.focus()
      else if (slot && state.sheet === sample) paper.edit('sheet')
    }
    if (!editing) {
      rehearsal.selectSection()
      program.speed(rate())
      round()
      program.seek(Math.max(0, Math.min(place, made.duration - 1)))
    } else if (!program.snapshot().playing) look()
    rehearsal.load(editing)
    if (reSpace) {
      const ratio = current.duration / reSpace.duration
      const loop = reSpace.clock.loop && reSpace.clock.loop.map(t => Math.min(current.duration, t * ratio))
      program.pause()
      rehearsal.retime(loop)
      program.seek(Math.min(current.duration, reSpace.clock.time * ratio))
      if (editing && reSpace.clock.playing) start(program.snapshot().time)
    }
    coach.bind(!fresh || editing)
    if (still()) look()
    // What somebody is still writing is not taken from them.
    if (typed) editor.played(value)
    else editor.write(made.value, value === undefined && !same)
    editor.say('')
    keep()
    const on = playOn && !still()
    playOn = false
    if (on && !editing) start(program.snapshot().time)
    // Finer parts of the guitar may still be on their way, on a slow machine for as
    // long as it plays.
    $('play').disabled = false
    // An in-place change resumes inside session.apply(), without start()
    // to clear the progress message when the new hand is ready.
    if (!on || editing) {
      if (switchingModel) {
        $('waiting').textContent = 'Getting ready…'
        $('waiting').hidden = false
      }
      const ready = guitar.shown().then(() => {
        if (request === latest) $('waiting').hidden = true
      })
      if (made.directed || key === 'board.empty') work(ready)
      else await ready
    }
    return request === latest
  } catch (e) {
    if (request === latest) {
      playOn = false
      Object.assign(set, { words: undefined }, before)
      $('waiting').hidden = true
      const faulty = pending && slot
      if (faulty) {
        named()
        space.trouble(slot, e.message)
        caption(e.message)
        room.dataset.fault = key
        $('onTab').hidden = key !== 'tab'
      }
      if (key === 'tab' && value === undefined) return wrong(e)
      if (faulty) return
    }
    throw e
  } finally {
    clearTimeout(slow)
    if (request === latest) {
      loading = false
      if (program) label(program.snapshot().playing)
      $('play').disabled = !program || pending
      $('apply').disabled = pending
    }
  }
}
// What somebody has written goes over what they have switched, where it says something new.
function obey(set, made, kind) {
  const [was, now] = [current, made].map(
    (piece) => dress(piece, kind, path, {})[0].set,
  )
  const [had, has] = [shown(was), shown(now)]
  for (const name of Object.keys(layers))
    if (had[name] !== has[name]) delete set.switched[name]
  if (was.labels !== now.labels) delete set.words
  for (const key of ['light', 'horizontal'])
    if (was.camera[key] !== now.camera[key]) delete bench[key]
}
// The name of a piece is there at once, also when the piece itself takes a while.
function named() {
  const { lesson, item } = space,
    empty = state.key === 'board.empty'
  $('title').textContent = empty
    ? space.displayName(lesson?.name ?? 'Practice Studio')
    : item
      ? nameOf(item)
      : titleOf(state)
  $('choose').title = ''
  caption('')
  $('revert').hidden = true
  $('help').hidden = true
  $('keep').hidden = !!lesson
  wrong()
}
/** Everything around the guitar that says what is on. */
function face() {
  const { credit, about, own, steps, step, once, input, key, guide } = current
  const empty = key === 'board.empty'
  $('rehearsal').hidden = !current.directed
  $('ways').hidden = !!current.directed && !playingTab()
  $('leadIn').hidden = !current.directed
  room.toggleAttribute('data-empty', empty)
  delete room.dataset.fault
  named()
  $('choose').title = [credit, about].filter(Boolean).join('. ')
  // In a lesson the notes are its own, and the TAB has a button for the fingers.
  $('revert').hidden =
    !own || ['cues', 'board.free'].includes(key) || (!!state.slot && !written())
  $('help').hidden = !guide
  if (guide) $('help').href = `${docs}#${guide}`
  // What there is to do with a diagram stands on the picture until somebody does it.
  if (!empty && (current.board || document.activeElement === $('strings'))) {
    const blank = current.cues[0].set?.frets?.every((f) => f === null)
    const hint = current.input !== 'fret'
      ? 'Drag across the strings to strum. Tap a string to hear it.'
      : blank ? 'Tap a fret to place a finger. Swipe across strings to strum.'
        : 'Drag a dot to move it. Tap it to lift.'
    caption(canStrum() ? hint : about)
  }
  $('step').replaceChildren(
    ...steps.map((s) => new Option(s.title ?? s.id, s.id)),
  )
  if (step) $('step').value = step
  const quiet = still(),
    strings = current.cues[0].set?.frets?.some((f) => f !== null)
  for (const id of ['play', 'time', 'clock']) $(id).hidden = quiet
  // Notes that somebody taps are read out. Those of a song would never end.
  $('caption').ariaLive = quiet ? 'polite' : 'off'
  $('tempo').hidden = quiet
  document.querySelector('.loop').hidden = quiet
  $('strum').hidden = $('up').hidden = !quiet || !(strings || input === 'fret')
  $('apply').textContent = quiet ? 'Show it' : 'Play these cues'
  for (const el of $('fine').children) el.hidden = quiet
  $('views').hidden = flat
  $('time').max = current.duration
  $('loop').checked = !once
  const { camera } = cast[0].set
  $('window').value = camera.range[0]
  $('placement').hidden = input !== 'fret' || !still()
  $('placeFinger').value = ''
  guitar.input(input ?? (current.board ? 'play' : 'select'))
  // The panel for the hands opens at the finger that does the work.
  const [held = 1] = Object.values(current.cues[0].set?.fingers ?? {})
  if (current.view === 'fret')
    editor.about('fret', ['index', 'middle', 'ring', 'little'][held - 1])
  else if (current.view)
    editor.about('pick', current.view === 'thumb' ? 'thumb' : 'index')
  marked()
}
// Highlight the camera currently on screen, including shots selected by a lesson.
function showView(time) {
  const directed = current?.directed && !state.led && !flat && hasShot()
  const view = directed
    ? (session.directedView ??
      session.track.points.findLast((p) => p.at <= time)?.shot.view ??
      'front')
    : current && cued(current) && !current.board
      ? undefined
      : state.view
  const group = $('views')
  const hideTracking = view !== 'neck' || directed || !current || !path?.neck || cued(current)
  if ($('tracking').hidden !== hideTracking) $('tracking').hidden = hideTracking
  if (group.dataset.active === (view ?? '')) return
  group.dataset.active = view ?? ''
  press(group, (b) => b.dataset.view === view)
}
// The label choices stay available when the fretboard is bare. A shot in
// the music can also change them without a click in either control.
function showLabels(pose) {
  const { labels, hands } = shown(pose)
  const value = !labels ? 'none' : pose.labels === 'none' ? 'note' : pose.labels
  if (labels) worn.lastLabel = value
  if (labelKind.value !== value) labelKind.value = value
  if (labelLayer.ariaPressed !== String(labels)) {
    labelLayer.ariaPressed = String(labels)
    labelLayer.title = labels ? 'Hide labels' : 'Show labels'
  }
  $('shine').hidden = !labels || !hands || flat
  $('named').hidden = !['note', 'all'].includes(value)
}
function marked() {
  listed()
  fields(state.key)
  const on = cast && shown(cast[0].set)
  showView(program?.snapshot().time ?? 0)
  if (on) {
    press($('layers'), (b) => {
      const name = b.dataset.layer
      b.title = (on[name] ? 'Hide ' : 'Show ') + layers[name].toLowerCase()
      return on[name]
    })
    showLabels(current?.directed ? guitar.snapshot() : cast[0].set)
    $('stage').parentElement.dataset.flat = flat
  }
  const url = new URL(location.href)
  url.search = ''
  const { switched, words } = worn
  const parts = {
    ...(space.lesson
      ? (space.preview ? {} : space.address())
      : state.key === 'board.empty'
        ? {}
        : writeLink(state, {
            guides: state.includedGuides,
            view:
              current &&
              !pending &&
              state.view !== natural(current) &&
              state.view,
            layers: on && Object.keys(switched).length ? on : undefined,
            words,
            octaves: $('octaves').checked,
            through: $('through').checked,
          })),
    ...(query.has('gl') && { gl: 1 }),
    ...(query.has('flat') && { flat: 1 }),
  }
  for (const [name, value] of Object.entries(parts))
    url.searchParams.set(name, value)
  history.replaceState(null, '', url)
}

const app = {
  guitar,
  state,
  factory,
  work,
  look,
  aim: lens,
  get current() {
    return current
  },
  get program() {
    return program
  },
  get cast() {
    return cast
  },
  get studying() { return coach?.studying },
  get still() {
    return still()
  },
  get worn() {
    return worn
  },
  get time() {
    return program?.snapshot().time ?? 0
  },
  keep,
  /** Goes to a moment, and plays on from there when it was playing. */
  playing: () => !!program?.snapshot().playing,
  play: () => $('play').click(),
  done: () => $('editTab').click(),
  reveal: (el) => paper.reveal(el),
  /** Somebody writes TAB. It is played a moment later. */
  wrote(fields) {
    heard ??= { tab: state.fields.tab, rhythm: state.fields.rhythm }
    Object.assign(state.fields, fields)
    clearTimeout(soon.tab)
    soon.tab = setTimeout(listen, 450)
  },
  seek(at, fromGuide = false) {
    if (pending || still()) return
    if (!fromGuide && !coach?.studying) coach?.select(at)
    if (program.snapshot().playing) start(at)
    else program.seek(at)
  },
  /**
   * Somebody has written another chord sheet. Its chords are played, if it has others.
   * Gives back what is wrong with them.
   */
  async rewrite(text) {
    if (state.key === 'music' && state.fields.music.kind === 'sheet') {
      const previous = state.fields.music
      const score = { ...previous, text }
      state.fields.music = score
      try {
        await load()
      } catch (e) {
        if (state.fields.music === score) {
          state.fields.music = previous
          state.sheet = previous.text
        }
        return e.message
      }
      return
    }
    const chords = chordsIn(text).join(' ')
    keep()
    if (state.key !== 'chords' || chords === state.fields.chords) return
    const last = state.fields.chords
    state.fields.chords = chords
    state.value = undefined
    try {
      await load()
    } catch (e) {
      // What was played before is still there.
      if (state.fields.chords === chords) state.fields.chords = last
      return e.message
    }
  },
  /** Whether the camera of the cues is on, and whether there is a hand to finger. */
  get cued() {
    return cued(current)
  },
  get handed() {
    return !current.board || cast[0].set.hands !== 'off'
  },
  get midi() {
    return state.key === 'board.midi'
  },
  motionRate,
  /** What stands on the notes. */
  get words() {
    return labelKind.value
  },
  /** Slow motion is for looking at the hands, and is put away with the rest of that. */
  fullSpeed() {
    if (motionRate.value === '1') return
    motionRate.value = '1'
    paced()
  },
  get taps() {
    return current.input
  },
  get chosen() {
    return chosen
  },
  get refingered() {
    return refingered()
  },
  /** Other fingers for the same notes, or the ones it came with. */
  refit(made) {
    if (made)
      return load({
        keep: true,
        value: put(current, made.cues),
        fingers: made.chosen,
      })
    return load({ keep: true, value: unfingered || undefined, fingers: {} })
  },
  async apply(value) {
    if (!(await load({ value, typed: true })) || document.hidden || still())
      return ''
    start(0)
    return 'Playing your version'
  },
  restore() {
    if (pending) return
    state.value = undefined
    editor.say('')
    editor.unbend()
    chosen = {}
    if (current.board) current.own = false
    return work(load())
  },
}
const tab = createTab(app)
writer = createWriter(app)
paper = createPaper(app, tab, writer, sheetRoom)
const editor = createEditor(app)

/* ---------------------------------------------------------------- playing */

let audible = true
function start(at) {
  // On a first visit the song waits for the hands.
  $('waiting').textContent = 'Getting ready…'
  const turn = ++starts
  const slow = setTimeout(() => {
    if (turn === starts) $('waiting').hidden = false
  }, 300)
  const settle = () => {
    clearTimeout(slow)
    if (turn === starts) $('waiting').hidden = true
  }
  tab.close()
  const started = program.play(at).then(settle, (e) => {
    settle()
    fail(e)
  })
  // The first frame of a new song can take a moment. Say so at once, or a
  // second press would pause it.
  label(true)
  return started
}
function round() {
  if (current.duration >= 50) program.loop($('loop').checked && practiceRange())
}
$('loop').onchange = () => {
  current.once = !$('loop').checked
  round()
  coach?.refresh()
  paper.write()
  editor.soon(true)
}
const minutes = (ms) =>
  Math.floor(ms / 60000) +
  ':' +
  String(Math.floor(ms / 1000) % 60).padStart(2, '0')
const icon = { true: 'M5 4h5v16H5zM14 4h5v16h-5z', false: 'M6 3v18l15-9z' }
let said
function label(playing) {
  if (said === playing) return
  said = playing
  $('play').querySelector('span').textContent = playing ? 'Pause' : 'Play'
  $('play').querySelector('path').setAttribute('d', icon[playing])
}
function caption(text) {
  if ($('caption').hidden !== !text) {
    $('caption').hidden = !text
    // The same line already appears on the picture.
    $('spoken').hidden = !!text
  }
  if ($('caption').textContent !== text) $('caption').textContent = text
}
// Retain the counter's text node. Replacing it on every frame makes the
// browser recheck selectors across a long score, even with Fine hidden.
const milliseconds = document.createTextNode('')
$('millis').append(milliseconds)
guitar.subscribe((e) => {
  if (e.type === 'error') {
    if (flat || guitar.backend !== '2D') return fail(Error(e.message))
    flatten()
    state.view = 'neck'
    const value = written() ? current.value : undefined
    return work(load({ keep: true, value }))
  }
  if (e.type === 'change') return editor.soon()
  if (e.type !== 'time') return tapped(e)
  if (!current) return
  const { time, playing, speed, caption: spoken = '' } = e.clock
  if (!pending && current.duration) rehearsal?.update(e.clock)
  // A live edit briefly seeks the replacement player before resuming it.
  // Show the final transport state when the controls become available.
  if (!loading) label(playing)
  $('time').value = time
  if (current.duration)
    $('time').style.setProperty('--played', (100 * time) / current.duration + '%')
  // As long as it takes at the tempo that it goes in.
  const [now, all] = [time, current.duration].map((ms) => minutes(ms / speed)),
    text = now + ' / ' + all
  if ($('clock').textContent !== text) {
    $('clock').textContent = text
    $('time').setAttribute('aria-valuetext', text)
  }
  milliseconds.data = Math.round(time) + ' ms'
  if ($('spoken').textContent !== spoken) $('spoken').textContent = spoken
  if (current.directed) {
    showView(time)
    const pose = guitar.snapshot()
    showLabels(pose)
    $('octaves').checked = !!pose.octaves
    $('through').checked = pose.labelStyle === 'through'
    const phrase = session.track.phrases.find(
      (p) => time >= p.from && time < p.to,
    )
    const hint = current.transportMode !== 'perform' && phrase?.instruction
    caption(hint || (session.track.caption(time) ?? spoken))
  } else if (current.captions || (current.board && !still())) caption(spoken)
  paper.at(time)
  if (!loading) coach?.render(e.clock)
})
// Taps on a diagram, and what the strings answer.
function tapped(e) {
  if (!['marker', 'position', 'select', 'pluck', 'muted'].includes(e.type))
    return
  editor.tapped(
    e.type === 'select' && e.part ? { ...e, ...guitar.parts()[e.part] } : e,
  )
  if (!current?.board || !still()) return
  const where = (s, fret) => `String ${s}, ${fret ? 'fret ' + fret : 'open'}`
  if (e.type === 'marker')
    caption(`${e.text}, ${where(e.string, e.fret).toLowerCase()}`)
  if (e.type === 'pluck') {
    if (!emptyTab.hidden) {
      const line = openStrings[e.string - 1]
      clearTimeout(dimString[e.string])
      line.setAttribute('data-ringing', '')
      dimString[e.string] = setTimeout(() => line.removeAttribute('data-ringing'), 360)
    }
    // Open strings have no chord roles. Avoid cloning the whole scene for
    // each crossing of a swipe.
    if (current.input === 'fret' && emptyTab.hidden && e.fret > 0) {
      caption('Drag a dot to move it. Tap it to lift.')
      return
    }
    const { tonic, roles } = emptyTab.hidden ? guitar.snapshot() : {}
    const name = noteName(
      Math.round(e.midi),
      tonic,
      $('octaves').checked,
      roles?.[e.string],
    )
    caption(`${name}, ${where(e.string, e.fret).toLowerCase()}`)
  }
  if (e.type === 'position' && current.input === 'fret') taps()
}
function practiceRange() {
  return rehearsal.range() ?? [0, current.duration]
}
function releaseCamera() {
  state.led = false
  if (hand) hand.straighten()
  showView(program.snapshot().time)
  look()
}
$('resumeCamera').onclick = () => {
  session.releaseCamera()
  releaseCamera()
}
$('phrase').onclick = (event) => {
  const section = event.target.closest('button')
  if (!section) return
  rehearsal.selectSection(section.value)
  cancelCount()
  $('loop').checked = true
  current.once = false
  const playing = program.snapshot().playing
  program.pause()
  round()
  app.seek(practiceRange()[0])
  if (playing) start(practiceRange()[0])
}
let clickTrack,
  counting = 0,
  leading = false
function cancelCount() {
  counting++
  if (!leading) return false
  leading = false
  label(false)
  if (current?.directed)
    caption(session.track.caption(program.snapshot().time) ?? '')
  return true
}
async function countIn(at) {
  const ticket = ++counting,
    target = program
  const beat =
    target.arrangement.events.findLast((e) => e.at <= at)?.beatMs ?? 500
  const step = beat / 1000 / target.snapshot().speed
  const ctx = (clickTrack ??= new AudioContext())
  await ctx.resume()
  if (ticket !== counting) return
  leading = true
  label(true)
  for (let i = 1; i <= 4; i++) {
    if (ticket !== counting || target !== program || target.snapshot().playing)
      return
    caption(String(i))
    if (audible) {
      const tone = ctx.createOscillator(),
        gain = ctx.createGain()
      tone.frequency.value = i === 1 ? 1100 : 800
      gain.gain.setValueAtTime(0.08, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.035)
      tone.connect(gain).connect(ctx.destination)
      tone.start()
      tone.stop(ctx.currentTime + 0.04)
    }
    await new Promise((r) => setTimeout(r, step * 1000))
  }
  if (ticket === counting) {
    cancelCount()
    if (program === target && !target.snapshot().playing) start(at)
  }
}
$('play').onclick = () => {
  const { playing, time } = program.snapshot()
  if (cancelCount()) return
  if (playing) program.pause()
  else if (current.directed && $('countIn').checked)
    work(countIn(practiceRange()[0]))
  else start(current.once && time >= current.duration - 1 ? 0 : time)
}
$('strum').onclick = () => guitar.strum('down', 46)
$('up').onclick = () => guitar.strum('up', 46)
// Scrub silently, then resume only the piece that was already playing.
let resumeScrub
$('time').oninput = () => {
  cancelCount()
  if (program.snapshot().playing) resumeScrub = program
  program.seek(+$('time').value)
}
$('time').onchange = () => {
  if (resumeScrub === program) start(+$('time').value)
  resumeScrub = undefined
}
$('time').onpointercancel = () => {
  resumeScrub = undefined
}
$('speed').onchange = paced
// A clock that stands still has to say it anew.
function paced() {
  program.speed(rate())
  // A speed change emits a paused seek frame as the loop buffer rebuilds.
  // The next tap must still say Pause while playback continues.
  if (program.snapshot().playing) label(true)
  else look()
}
// Changing the BPM scales the whole piece relative to the beat at the playhead.
const decimal = (n) => Math.round(n * 10) / 10
const bpm = $('bpm')
let draft = false
function showTempo({ speed }, beat) {
  const directed = current.directed
  const slow = !directed && motionRate.value !== '1'
  const inBeats = directed || hasBeat()
  $('tempoLabel').hidden = inBeats && !slow
  $('tempoLabel').textContent = inBeats
    ? (slow ? 'Base tempo' : 'Tempo')
    : (slow ? 'Base speed' : 'Speed')
  const value = directed ? decimal(beat * speed) : pace()
  const [min, max] = directed ? [decimal(beat / 10), decimal(beat * 3)] : limits()
  bpm.min = min
  bpm.max = max
  bpm.title = `Type a value from ${min} to ${max} ${$('unit').textContent}`
  if (!draft) bpm.value = value
  $('slower').disabled = value <= min
  $('faster').disabled = value >= max
  $('actualTempo').hidden = !slow
  if (slow)
    $('actualTempo').textContent = inBeats
      ? 'Playing at ' + decimal(beat * speed) + ' BPM'
      : 'Playing at ' + decimal(speed * 100) + '%'
}
function changeTempo(value) {
  draft = false
  if (pending || still()) return
  const beat = rehearsal.tempo(app.time)
  if (Number.isFinite(value)) {
    if (value < +bpm.min || value > +bpm.max)
      space.toast(
        `Playback is limited to ${bpm.min}–${bpm.max} ${$('unit').textContent} for this piece.`,
      )
    if (current.directed) {
      motionRate.value = '1'
      cancelCount()
      state.pace = within((100 * value) / beat)
      if (program.snapshot().speed !== rate()) paced()
      rehearsal.save()
    } else hurry(Math.round(value))
  }
  showTempo(program.snapshot(), beat)
}
bpm.onfocus = () => bpm.select()
bpm.oninput = () => {
  draft = true
}
bpm.onchange = () => changeTempo(bpm.valueAsNumber)
bpm.onblur = () => {
  if (draft) bpm.onchange()
}
bpm.onkeydown = (event) => {
  if (event.key === 'Escape') {
    event.stopPropagation()
    changeTempo()
  } else if (event.key === 'Enter') {
    event.preventDefault()
    if (draft) bpm.onchange()
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    changeTempo(bpm.valueAsNumber + (event.key === 'ArrowUp' ? 1 : -1))
  }
}
for (const [id, way] of [
  ['slower', -1],
  ['faster', 1],
])
  $(id).onclick = () => {
    if (current.directed)
      return changeTempo(bpm.valueAsNumber + way)
    const by = way * (hasBeat() ? 5 : 10)
    return hurry((Math.floor(pace() / by) + 1) * by)
  }
/** Another tempo. What is worked out from one starts anew, and the rest is played at it. */
function hurry(n) {
  n = within(n)
  $('bpm').value = n
  if (n === pace()) return
  if (hasBeat()) state.fields.bpm = n
  else state.pace = n
  const own = pending ? state.value : written()
  if (hasBeat() && !songOf(state.key) && !own)
    return work(load({ inTime: true }))
  if (pending) return
  paced()
  keep()
}
function step(by) {
  if (still()) return
  program.pause()
  const { time } = program.snapshot()
  program.seek(Math.max(0, Math.min(current.duration - 1, time + by)))
}
$('back').onclick = () => step(-10)
$('next').onclick = () => step(10)
$('sound').onclick = async () => {
  const at = program.snapshot()
  program.pause()
  $('sound').disabled = true
  try {
    if (audible) guitar.disableAudio()
    else await guitar.enableAudio()
    audible = !audible
    $('sound').setAttribute('aria-pressed', String(audible))
    $('sound').title = audible ? 'Mute sound' : 'Turn sound on'
    // The guitar has let go of the piece, and with it of the layers over it.
    if (at.playing) start(at.time)
    else if (!still()) program.seek(at.time)
    if (covered) cover()
  } catch (e) {
    fail(e)
  } finally {
    $('sound').disabled = false
  }
}
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (
    e.target.closest?.('button, [role=button], input, select, textarea, a, pre')
  )
    return
  if (e.code === 'Space') {
    e.preventDefault()
    $(still() ? 'strum' : 'play').click()
  } else if (e.target !== $('stage') && /^Arrow(Left|Right)$/.test(e.key)) {
    e.preventDefault()
    step(e.key === 'ArrowLeft' ? -10 : 10)
  } else if (current?.board && still() && /^[1-6]$/.test(e.key))
    guitar.pluck(+e.key)
})

/* ----------------------------------------------- the fields over the guitar */

// What they ask for takes the place of what somebody has made by hand.
function refresh() {
  state.value = undefined
  fields(state.key)
  marked()
  return work(load())
}
for (const [name, id] of Object.entries(inputs))
  $(id).onchange = () => {
    const { value } = $(id)
    if (name === 'each' && current?.duration) {
      const reSpace = { duration:current.duration, clock:program.snapshot() }
      if (state.key === 'music') {
        state.spacing = value
        space.prefs.set('spacing.' + (state.slot ?? state.guideId), value)
      } else state.fields.each = value
      return work(load({ reSpace }))
    }
    state.fields[name] = value
    if (name === 'pattern') {
      const [, strings, bpm, frets] = patterns[value]
      Object.assign(state.fields, { strings, bpm, frets, thumb: undefined })
    }
    // Another chord has other shapes.
    if (name === 'chord' || name === 'quality') state.fields.place = ''
    return refresh()
  }
$('thumb').onchange = () => {
  state.fields.thumb = $('thumb').checked || undefined
  return refresh()
}
// How the strings are written, for as long as somebody writes them.
$('strings').onfocus = () => caption(current.about)
$('strings').onblur = () => caption('')
for (const id of ['chords', 'strings', 'frets'])
  $(id).oninput = () => {
    clearTimeout(soon[id])
    const { key, slot } = state
    soon[id] = setTimeout(() => {
      delete soon[id]
      if (key === state.key && slot === state.slot) $(id).onchange()
    }, 800)
  }
// What no hand can play stays on the strings to be put right, and the lesson keeps what it
// had.
async function listen() {
  delete soon.tab
  const { slot } = state
  state.value = undefined
  marked()
  const done = await work(load({ inTime: true }))
  if (slot !== state.slot || soon.tab) return
  if (done) {
    heard = undefined
    writer.heard()
  } else if (done === undefined && heard) {
    Object.assign(state.fields, heard)
    keep()
  }
}
// Who goes on to something else right after a note has not heard it yet. Their step has it,
// unless no hand can play it.
function untried() {
  const { slot, fields } = state,
    good = heard
  const same = ['tab', 'rhythm'].every((name) => fields[name] === good?.[name])
  const piece = good && !same && slot && capture()
  if (!piece) return
  build('tab', settings()).catch(() => {
    space.keep({ ...piece, fields: { ...piece.fields, ...good } }, slot)
    space.toast(leftOut)
  })
}
const leftOut = 'No hand can play the last change, so it is left out.'
$('editTab').onclick = () => {
  const left = writing && writer.wrong
  writing = !writing
  if (sheetRoom.folded) sheetRoom.fold(false)
  fields(state.key)
  paper.turned()
  if (writing) writer.focus()
  if (left) space.toast(leftOut, 'Go on', () => $('editTab').click())
}
function wrong(e) {
  if (!e) return writer?.say()
  writing = true
  fields(state.key)
  // What it writes always adds up.
  const message = e.plain ?? e.message + ' Any change here puts it right.'
  writer.say({ message, event: e.event })
  paper.turned()
}
$('choices').onsubmit = (e) => {
  e.preventDefault()
  document.activeElement.dispatchEvent(new Event('change'))
}
$('step').onchange = () =>
  work(load({ value: current.value, own: !!current.own }))
// A chord that somebody has tapped is a pose like any other.
const poseNow = () => {
  const { frets, fingers, tonic: root, roles, labels } = guitar.snapshot()
  const { range } = cast[0].set.camera
  const { rig } = current.value
  // Keep a tapped chord editable. Saving a guessed root would pin the
  // next grip to that root, even after removing every note.
  const keyed = current.input !== 'fret' || current.value.root !== undefined
  return {
    ...(keyed && { root, roles }),
    ...(current.input === 'fret' && Object.keys(fingers).length && { fingers }),
    labels,
    frets,
    ...(rig && { rig }),
    camera: { range, orbit: null },
  }
}
// Every preview starts at the original grip, so passing over a held
// string cannot erase its note. Only release changes the score.
function placeFinger(before, to, from, dragged) {
  const { frets, fingers, capo } = structuredClone(before)
  const { string, fret } = to
  const selected = Number($('placeFinger').value)
  const lift = from && !dragged && (!selected || fingers[string] === selected || fret <= capo)
  const finger = selected || (from && fingers[from.string])
  if (from) {
    frets[6 - from.string] = null
    delete fingers[from.string]
  }
  frets[6 - string] = lift ? null : fret
  delete fingers[string]
  const pinned = !lift && fret > capo && finger ? { [string]: finger } : {}
  const plan = (fixed) => planFingerings([{ frets, fingers: fixed, instrument: state.kind, capo }])[0]
  let grip
  try {
    grip = plan({ ...fingers, ...pinned })
  } catch {
    // A new note can require a different fingering on another string.
    try {
      grip = plan(pinned)
    } catch {
      return null
    }
  }
  return { frets, fingers: grip }
}
function commitGrip(grip, { string }) {
  if (!grip) return caption('Out of reach. Try a closer fret or another finger.')
  guitar.set(grip)
  taps()
  if (grip.frets[6 - string] !== null) guitar.pluck(string)
  caption(grip.frets.every((f) => f === null)
    ? 'Tap a fret to place a finger. Swipe across strings to strum.'
    : 'Drag a dot to move it. Tap it to lift.')
}
function taps() {
  const value = poseNow()
  // A cleared scratch grip is an empty score again. Avoid writing a
  // camera-only cue that would prevent Add music from recognizing it.
  if (state.slot && !value.rig && value.root === undefined &&
      value.frets.every((f) => f === null)) delete value.camera
  Object.assign(current, { value, ...cuesOf(value), own: true })
  path = follow(current, state.kind)
  cast = dress(current, state.kind, path)
  if (value.root === undefined) {
    const { root, roles } = cast[0].set
    guitar.set({ root, roles })
  }
  // Direct fret edits already changed the guitar. Publish that same pose
  // to the guide without reloading the piece or resetting the camera.
  if (still() && current.input === 'fret') {
    program = guitar.program(cast, (clock, seen) => ({
      camera: lens(clock.time, seen.camera),
    }))
    coach.regrip()
  }
  editor.write(value, false)
  paper.write()
  keep()
}
const repose = (set) => {
  const value = structuredClone(current.value)
  for (const pose of poses(value))
    Object.assign(pose, set, { camera: { ...pose.camera, ...set.camera } })
  return work(load({ value }))
}
$('clear').onclick = () => repose({ frets: Array(6).fill(null) })
$('window').onchange = () => {
  const low = +$('window').value
  repose({ camera: { range: [low, low + 5] } })
}
// Four keys stand in for a keyboard that sends MIDI.
const midi = createMidiInput(guitar, { channelStrings: { 1: 2 } })
let ringing
function quiet() {
  clearTimeout(ringing)
  midi.reset()
  for (const b of document.querySelectorAll('[data-midi]'))
    b.ariaPressed = 'false'
}
for (const b of document.querySelectorAll('[data-midi]'))
  b.onclick = () => {
    quiet()
    const note = +b.dataset.midi
    if (!midi.send([0x90, note, 96])) return
    b.ariaPressed = 'true'
    caption(`Note ${note}, string 2`)
    ringing = setTimeout(quiet, 900)
  }

/* --------------------------------------------------- the guitar and its views */

for (const b of $('kinds').children)
  b.onclick = () => {
    const was = state.kind
    const priorChoice = state.guitarChoice
    const key = state.key
    const slot = state.slot
    const kind = b.dataset.kind
    if (was === kind || pending) return
    state.kind = kind
    if (key === 'music') state.guitarChoice = kind
    marked()
    const own =
      !pending && written() ? onto(current.value, state.kind) : undefined
    const job = load({ keep: true, value: own }),
      request = latest
    // Cues for one guitar can ask for what the other does not have.
    work(
      job
        .then((ok) => {
          if (!ok || request !== latest) return
          if (key === 'music' && slot) space.prefs.set('guitar.' + slot, kind)
          if (key === 'board.empty' || space.preview)
            space.prefs.set('guitar.default', kind)
        })
        .catch((e) => {
          if (request === latest && !pending) {
            state.kind = was
            state.guitarChoice = priorChoice
            marked()
            if (key === 'music') {
              space.toast(
                'This piece can’t be played on that guitar. ' + e.message,
              )
              return
            }
          }
          throw e
        }),
    )
  }
// Another view stands straight.
function sit(view, still) {
  if (view === state.view && !still && !current?.board) return
  state.view = view
  if (hand) hand.straighten()
  $('reset').hidden = true
}
for (const b of $('views').children)
  b.onclick = () => {
    state.led = true
    state.view = b.dataset.view
    if (hand) hand.straighten()
    if (pending) meant = state.view
    marked()
    keep()
    look()
  }

/* ------------------------------------------------------------- the layers */

// Over a piece that is on, what its first cue would say.
function cover() {
  if (current.directed) return look()
  covered = true
  const { labels, octaves, labelStyle, hiddenLayers, markers } = cast[0].set
  guitar.set({
    labels,
    octaves,
    labelStyle,
    hiddenLayers,
    ...(current.mapped && { markers }),
  })
}
// Keep the list open for multiple changes. Escape dismisses just this
// popover, even when the code editor is also open.
const layerList = $('layers')
const showLayers = $('showLayers')
const layerButtons = () => [...layerList.querySelectorAll('button:not([hidden])')]
// Hiding hands or labels removes their settings. Near the bottom of the page
// a shorter toolbar would scroll the next switch out from under a finger.
layerList.onbeforetoggle = ({ newState }) => {
  const row = $('practiceRow')
  row.style.minHeight = newState === 'open' ? row.offsetHeight + 'px' : ''
}
showLayers.onkeydown = (event) => {
  if (event.key === 'Escape' && layerList.matches(':popover-open'))
    event.stopPropagation()
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
  event.preventDefault()
  layerList.showPopover({ source: showLayers })
  layerButtons().at(event.key === 'ArrowDown' ? 0 : -1)?.focus()
}
layerList.onfocusout = ({ relatedTarget }) => {
  if (relatedTarget && relatedTarget !== showLayers && !layerList.contains(relatedTarget))
    layerList.hidePopover()
}
layerList.onkeydown = (event) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    layerList.hidePopover()
    showLayers.focus()
    return
  }
  const buttons = layerButtons()
  const i = buttons.indexOf(document.activeElement)
  const next = {
    ArrowDown: buttons[i + 1] ?? buttons[0],
    ArrowUp: buttons[i - 1] ?? buttons.at(-1),
    Home: buttons[0],
    End: buttons.at(-1),
  }[event.key]
  if (next) {
    event.preventDefault()
    next.focus()
  }
}
for (const b of layerList.children)
  b.onclick = () => {
    if (pending) return
    if (current.directed && b === labelLayer)
      return session.direct({
        labels: labelKind.value === 'none' ? worn.lastLabel ?? 'note' : 'none',
      })
    const { switched } = mine(current),
      on = shown(cast[0].set),
      next = toggled(on, b.dataset.layer)
    for (const name of Object.keys(layers))
      if (next[name] !== on[name]) since[name] = switched[name] = next[name]
    // A diagram, and hands that nobody has worked out the fingers for, start anew.
    if (still() || (next.hands && handless)) {
      const value = written() ? current.value : undefined
      return work(load({ keep: true, value }))
    }
    cast = dress(current, state.kind, path)
    marked()
    paper.write()
    cover()
    keep()
    look()
  }
function relabel() {
  cast = dress(current, state.kind, path)
  marked()
  cover()
  editor.soon(true)
}
$('labels').onchange = () => {
  if (pending) return
  if (current.directed) return session.direct({ labels: labelKind.value })
  const visible = labelKind.value !== 'none'
  if (visible) worn.words = labelKind.value
  if (visible !== shown(cast[0].set).labels)
    since.labels = worn.switched.labels = visible
  relabel()
  // The diagram of a scale says the same.
  if (current.mapped) paper.write()
  keep()
}
$('octaves').onchange = $('through').onchange = () => {
  if (current.directed)
    session.direct({
      octaves: $('octaves').checked,
      labelStyle: $('through').checked ? 'through' : 'board',
    })
  else relabel()
}
$('reset').onclick = () => {
  hand.straighten()
  look()
}
$('revert').onclick = app.restore
new ResizeObserver(look).observe($('stage'))
new ResizeObserver(() => requestAnimationFrame(paper.fit)).observe($('paper'))
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (program?.snapshot().playing) program.redraw?.()
    return
  }
  rehearsal.save()
  space.leave()
  if (ringing) quiet()
  if (pending && !program?.snapshot().playing) playOn = false
})
addEventListener('pagehide', (e) => {
  // What somebody is still writing counts as well.
  rehearsal.save()
  program?.pause()
  document.activeElement?.blur()
  keep()
  space.leave()
  if (!e.persisted) guitar.destroy()
})

/* ------------------------------------------------------------------ begin */

rehearsal = practice(app, space, session, {
  showTempo,
  audible: () => audible,
  refresh: () => {
    marked()
    paper.write()
    look()
  },
})
coach = createGuide(app, space, {
  piece: toLesson,
  phrases: () => current.directed ? session.track.phrases : [],
  capture() {
    cancelCount()
    return { program, clock:program.snapshot(), range:rehearsal.capture(),
      pose: { view:state.view, turn:[...state.turn], zoom:state.zoom, led:state.led },
      pace:state.pace, motion:motionRate.value, once:current.once }
  },
  original(saved) {
    program.pause()
    program = saved.program
    motionRate.value = saved.motion
    state.pace = saved.pace
    program.restore(saved.clock)
    rehearsal.restore(saved.range)
    $('loop').checked = !!saved.clock.loop
    current.once = saved.once
    showTempo(program.snapshot(),rehearsal.tempo(app.time))
  },
  restore(saved, resume) {
    if (hand) hand.straighten()
    Object.assign(state,saved.pose)
    this.original(saved)
    marked()
    showTempo(program.snapshot(),rehearsal.tempo(app.time))
    if (saved.clock.playing && resume) start(saved.clock.time)
  },
  speed(factor) {
    motionRate.value = String(factor)
    paced()
    showTempo(program.snapshot(),rehearsal.tempo(app.time))
  },
  loop: range => rehearsal.set(range),
  prepare: cues => guitar.prepareProgram(cues, (clock,seen) => ({
    camera:lens(clock.time,seen.camera),
  })),
  preview(ready,range) {
    const speed = program.snapshot().speed
    program.pause()
    program = ready
    ready.speed(speed)
    rehearsal.set(range)
  },
})
await work(load({ fresh: true }))
await space.start()
for (const el of document.querySelectorAll('main :disabled:not(#slower, #faster)'))
  el.disabled = false
// The other guitar follows while nobody plays, so that changing to it is quick.
function fetchOther() {
  if (program?.snapshot().playing) return setTimeout(fetchOther, 3000)
  const other = state.kind === 'acoustic' ? 'electric' : 'acoustic'
  guitar.prepareInstrument(other).then(
    () => loaded.add(other),
    () => {},
  )
}
if (roomToSpare()) setTimeout(fetchOther, 1000)
connectControl({
  space,
  session,
  app,
  guitar,
  cancelCount,
  getProgram: () => program,
  rehearsal,
  resume: releaseCamera,
})
// For the checks that photograph the page.
globalThis.player = {
  seek: (ms) => program.seek(ms),
  play: (ms) => start(ms),
  pause: () => program.pause(),
  time: () => program.snapshot().time,
  clock: () => program.snapshot(),
  timeline: () => program.timeline,
  shown: () => guitar.shown(),
  camera: () => guitar.snapshot().camera,
  instrument: () => guitar.snapshot().instrument,
  layers: () => shown(guitar.snapshot()),
  moving: () => false,
  strings: () => guitar.performance().strings,
  stringLines: () => guitar.projectStrings(),
  fretPoint: (string, fret) => guitar.project(string, fret),
  state,
  songs,
  duration: () => current.duration,
}

dispatchEvent(new Event('studio-ready'))
