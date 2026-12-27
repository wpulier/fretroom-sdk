import { createGuitar, createMidiInput, version } from './sdk/guitar.js?v=1a76b9406834'
import { handPath, songs } from './songs.js?v=1a76b9406834'
import { roots } from './scores.js?v=1a76b9406834'
import { carry } from './fingering.js?v=1a76b9406834'
import { camera as cameraAt, neck, onTheWay, reach } from './camera.js?v=1a76b9406834'
import { layers, shown, toggled, wear } from './layers.js?v=1a76b9406834'
import { turning } from './turning.js?v=1a76b9406834'
import { roomToSpare } from './workspace.js?v=1a76b9406834'
import {
  address,
  boards,
  build,
  cuesOf,
  drills,
  isBoard,
  mapOf,
  named,
  patterns,
  progressions,
  songOf,
  styles,
  techniques,
} from './pieces.js?v=1a76b9406834'
import { createTab } from './tab.js?v=1a76b9406834'
import { createEditor } from './editor.js?v=1a76b9406834'

const $ = (id) => document.getElementById(id)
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

/* --------------------------------------------------------- what is asked for */

// Open on the piece of the address, as it will be seen: its guitar, its grip and its view.
// Everything it needs is made at once, and nothing jumps when it is ready.
const wanted = query.get('style')?.toLowerCase()
const state = {
  style: Object.hasOwn(styles, wanted) ? wanted : 'fingerstyle',
  view: 'neck',
  turn: [0, 0],
  zoom: 1,
}
state.key =
  named(query) ??
  (query.has('program')
    ? 'board.chord'
    : songs.find((s) => s.style === state.style).id)
state.style = songOf(state.key)?.style ?? state.style
state.kind =
  ['guitar', 'instrument']
    .map((name) => query.get(name))
    .find((kind) => ['acoustic', 'electric'].includes(kind)) ??
  songOf(state.key)?.guitar ??
  (Object.hasOwn(drills, state.key) ? 'acoustic' : 'electric')
// What somebody has switched on or off, and the text on the notes: once for the diagrams
// and once for everything that somebody plays.
const worn = { board: { switched: {} }, played: { switched: {} } }
const mine = (made) => worn[made.board ? 'board' : 'played']
{
  const set = mine({ board: isBoard(state.key) }),
    on = query.get('layers')?.split(','),
    words = query.get('labels')
  if (on)
    for (const name of Object.keys(layers))
      set.switched[name] =
        on.includes(name) || (name === 'hands' && on.includes('player'))
  if ([...$('labels').options].some((o) => o.value === words)) set.words = words
}
$('through').checked = query.get('through') === '1'
// The view of every song and exercise, once somebody has chosen one. A technique and a
// picking pattern open where there is something to see.
let asked,
  // The one for the piece that is on its way.
  meant = [...$('views').children]
    .map((b) => b.dataset.view)
    .find((view) => view === query.get('view'))
state.led = !!meant

$('key').replaceChildren(...roots.map((r) => new Option(r, r)))
$('key').value = 'A'
$('names').value = progressions[4]
$('progressions').replaceChildren(...progressions.map((p) => new Option(p)))
$('pattern').replaceChildren(
  ...Object.entries(patterns).map(([id, [name]]) => new Option(name, id)),
)
$('pattern').value =
  Object.keys(patterns).find((id) => id.toLowerCase() === wanted) ?? 'Travis'
for (const n of 'C Db D Eb E F Gb G Ab A Bb B'.split(' '))
  $('root').add(new Option(n.replace('b', '♭'), n))
function writePattern() {
  const [, rhythm, bpm, voicing] = patterns[$('pattern').value]
  $('rhythm').value = rhythm
  $('voicing').value = voicing
  $('bpm').value = bpm
  $('bassOnly').checked = false
}
// The fields that belong to a piece, and what to choose from in them.
function fields(key) {
  const drill = drills[key]
  const needs = [
    ...(drill?.needs ?? boards[key.split('.')[1]]?.needs ?? []),
    ...(isBoard(key) && state.view === 'neck' ? ['board'] : []),
    ...(key === 'pattern' && $('pattern').value === 'Travis' ? ['thumb'] : []),
    ...(current?.key === key && current.steps.length > 1 ? ['step'] : []),
  ]
  for (const el of $('choices').children)
    el.hidden = !needs.includes(el.dataset.for)
  $('choices').hidden = !needs.length
  Object.assign(
    $('bpm'),
    key === 'pattern' ? { min: 35, max: 220 } : { min: 50, max: 160 },
  )
  if (!drill?.kinds) return
  const old = $('kind').value
  const names = Object.keys(drill.kinds)
  $('kind').replaceChildren(...names.map((k) => new Option(k, k)))
  if (names.includes(old)) $('kind').value = old
}
const settings = () => ({
  style: state.style,
  kind: state.kind,
  bpm: +$('bpm').value,
  root: $('key').value,
  type: $('kind').value,
  names: $('names').value,
  pattern: $('pattern').value,
  rhythm: $('rhythm').value,
  voicing: $('voicing').value,
  bassOnly: $('bassOnly').checked,
  shape:
    state.key === 'board.chord'
      ? guitar.chart.chord(
          $('root').value,
          $('quality').value,
          +$('bass').value,
        )
      : undefined,
})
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
const size = () => ({
  width: $('stage').clientWidth,
  height: $('stage').clientHeight,
})
// Whether the camera of the cues is on: that of a diagram, or of a player whose cues
// have one until somebody looks from somewhere else.
const cued = (made) =>
  made.board
    ? state.view === 'neck'
    : !state.led && made.cues.some((c) => c.set?.camera)
// Where a piece is seen from until somebody looks from somewhere else. Whatever they
// switch on or off, the camera stays there.
const natural = (made, usual = asked) =>
  flat ? 'neck' : (made.view ?? (made.board ? 'fret' : (usual ?? 'front')))
const plain = (made, seen) => ({
  ...(cued(made) ? seen : neck(made.cues)),
  ...bench,
})
function aim(time, seen = cast?.[0].set.camera, made = current, way = path) {
  if (!cued(made) && state.view !== 'neck')
    return cameraAt(size(), state, way, time)
  const view = plain(made, seen),
    [higher, right] = state.turn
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
  if (!cued(current) && state.view !== 'neck')
    return reach(cameraAt(size(), { ...state, turn: [0, 0] }, path, 0), [
      higher,
      right,
    ])
  const { orbit, horizontal } = plain(current, cast[0].set.camera)
  const [round, along] = orbit ?? [0, 0]
  const within = (x, base) => Math.max(-1.25, Math.min(1.25, base + x)) - base
  return horizontal
    ? [within(higher, round), within(right, along)]
    : [-within(-higher, along), within(right, round)]
}

// Another view is not a cut. The lens goes there.
const calm = matchMedia('(prefers-reduced-motion: reduce)')
let leaving, last
function lens(time, seen, made = current, way = path) {
  const to = aim(time, seen, made, way)
  // A piece that is still on its way is not on the stage.
  if (made !== current) return to
  if (!leaving) return (last = to)
  const t = (performance.now() - leaving.since) / 1000
  if (t >= 1) leaving = undefined
  return (last = leaving
    ? onTheWay(size(), leaving.from, to, t * t * (3 - 2 * t), scale[state.kind])
    : to)
}
function go(from = last) {
  if (from && !flat && !calm.matches && !document.hidden) {
    if (!leaving) requestAnimationFrame(travel)
    leaving = { from, since: performance.now() }
  }
  look()
}
// A piece that plays draws its own pictures.
function travel() {
  if (!leaving) return
  if (!program?.snapshot().playing) look()
  requestAnimationFrame(travel)
}

/* ------------------------------------------------------------- the player */

const player = {
  hands: 'both',
  // The room stays as it is when somebody leaves it.
  lighting: 'player',
  labels: 'none',
  rig: { body: { visible: true, follow: 1 } },
}
const board = {
  horizontal: true,
  orbit: [0.3, 0.09],
  range: [3, 7],
}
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
function dress(made, kind, way, { switched, words } = mine(made)) {
  const list = structuredClone(made.cues)
  const set = list[0].set ?? {}
  const base = {
    ...factory,
    quality: 'studio',
    ...player,
    labelStyle: $('through').checked ? 'through' : 'board',
    ...(made.board && { labels: factory.labels }),
    ...(made.root && { root: made.root }),
  }
  list[0].set = {
    ...base,
    ...(flat && !made.board && { labels: 'note' }),
    ...set,
    instrument: kind,
    rig: { ...base.rig, ...set.rig },
    camera: {
      ...factory.camera,
      ...(made.board
        ? board
        : state.view === 'neck'
          ? neck(made.cues)
          : cameraAt(size(), state, way, 0)),
      ...set.camera,
    },
  }
  const map = made.mapped && mapOf(made.cues, list[0].set.root)
  return wear(list, { switched, words, map })
}
// Where the fretting hand is, in time. One that waits stands in the middle of its diagram,
// and where every tap is another note the view stands still.
function follow({ cues, duration, input }, kind) {
  if (
    input !== 'fret' &&
    cues.some((c) => c.set?.frets?.some((f) => f !== null))
  )
    return handPath(cues, duration || 1, scale[kind])
  const [low, high] = cues[0].set?.camera?.range ?? board.range
  const middle = scale[kind] * (1 - 2 ** (-(low + high - 1) / 24))
  return () => middle
}

/* --------------------------------------------------------------- the list */

function button(key, title, small) {
  const b = document.createElement('button')
  b.type = 'button'
  b.disabled = !program
  b.dataset.piece = key
  b.textContent = title
  if (small) {
    const line = document.createElement('small')
    line.textContent = small
    b.append(line)
  }
  b.onclick = () => choose(key)
  return b
}
function list() {
  const mine = songs.filter((s) => s.style === state.style)
  $('pieces').replaceChildren(
    ...mine.map((s) => button(s.id, s.title, s.credit)),
  )
  return mine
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
    if (drills[state.key]?.kinds || state.key === 'chords') refresh()
    else choose(mine[0].id)
  }
  $('styles').append(b)
}
for (const [id, { title, small }] of Object.entries(drills))
  $('drills').append(button(id, title, small))
for (const [id, title] of Object.entries(techniques))
  $('techniques').append(button('technique.' + id, title))
for (const [id, { title }] of Object.entries(boards))
  $('boards').append(button('board.' + id, title))
function listed() {
  for (const id of ['pieces', 'drills', 'techniques', 'boards'])
    press($(id), (b) => b.dataset.piece === state.key)
  press($('styles'), (b) => b.dataset.style === state.style)
  press($('kinds'), (b) => b.dataset.kind === state.kind)
  // A link can open something further down the list.
  const on = $('list').querySelector('[aria-pressed="true"][data-piece]')
  const box = $('list').getBoundingClientRect(),
    row = on?.getBoundingClientRect()
  if (on && $('list').scrollHeight > $('list').clientHeight)
    $('list').scrollTop +=
      Math.max(0, row.bottom + 24 - box.bottom) +
      Math.min(0, row.top - 60 - box.top)
}
fields(state.key)
if (state.key === 'pattern') writePattern()
list()
listed()

/* ------------------------------------------------------------ the guitar */

// The first piece, unless it waits for the chords of the guitar.
const first = await (state.key === 'board.chord'
  ? undefined
  : build(state.key, settings()).catch(() => undefined))
const opening = {
  ...first,
  board: isBoard(state.key),
  ...(first ? cuesOf(first.value) : { cues: [{ at: 0 }] }),
}
opening.duration ??= opening.cues.at(-1).at
state.view = meant ?? natural(opening)
path = follow(opening, state.kind)
const initial = dress(opening, state.kind, path)[0].set
Object.assign(initial.camera, aim(0, initial.camera, opening, path))
guitar = await createGuitar($('stage'), {
  input: 'select',
  audio: true,
  loading: 'auto',
  ...(query.has('gl') ? { renderer: 'webgl2' } : {}),
  initial,
}).catch((e) => {
  fail(e)
  throw e
})
// Without 3D, or once the browser has taken it away, there is a flat fretboard.
function flatten() {
  flat = guitar.backend === '2D'
  $('fallback').hidden = !flat
  for (const b of $('layers').children)
    if (flat && ['guitar', 'hands', 'player'].includes(b.dataset.layer))
      b.hidden = true
  $('version').textContent = `SDK ${version}, ${guitar.backend}`
}
flatten()
$('again').onclick = () => location.reload()
for (const v of guitar.chart.definition().columns)
  $('quality').add(new Option(v, v))

const { tonic, ...born } = guitar.snapshot()
factory = {
  ...born,
  instrument: 'acoustic',
  quality: 'study',
  hands: 'off',
  labels: 'interval',
  hiddenLayers: [],
  rig: {},
  physics: {},
  root: 0,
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
const midi = createMidiInput(guitar, { channelStrings: { 1: 2 } })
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
/** Draws the picture anew, after somebody has moved something. */
function look() {
  $('reset').hidden = !hand?.turned
  if (!program) return
  if (still()) {
    const { camera, ...set } = cast[0].set
    guitar.set({ camera: { ...camera, ...lens(0) }, ...editor.pose(set) })
  } else if (!program.snapshot().playing) program.seek(program.snapshot().time)
  editor.soon(true)
}

/* ---------------------------------------------------------------- a piece */

// The fingers somebody chose, by cue, and their own cues without them.
let chosen = {},
  unfingered
const refingered = () => Object.keys(chosen).length > 0
// What somebody has made of a piece stays theirs until they leave the site. An
// exercise is made anew from its fields.
const drafts = {
  at: (key) => 'fretroom.playground.' + key,
  get(key) {
    try {
      return JSON.parse(sessionStorage.getItem(this.at(key))) ?? {}
    } catch {
      return {}
    }
  },
  keep(key, draft) {
    try {
      if (drills[key] || (!draft.value && !draft.text))
        sessionStorage.removeItem(this.at(key))
      else sessionStorage.setItem(this.at(key), JSON.stringify(draft))
    } catch {}
  },
}
function remember() {
  if (!current) return
  drafts.keep(current.key, {
    value: current.own ? current.value : undefined,
    text: editor.writing ? editor.text : undefined,
  })
}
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
 * is another piece, `fingers` holds the ones that somebody has asked for, `typed` is what
 * they wrote themselves.
 */
async function load({
  keep = false,
  fresh = false,
  value,
  fingers,
  own,
  typed = false,
} = {}) {
  // Whatever else is chosen while a piece is on its way, it is still another piece.
  if (pending && value !== undefined) return false
  pending = fresh ||= pending
  keep &&= !fresh
  const request = ++latest,
    { key } = state,
    set = mine({ board: isBoard(key) }),
    before = structuredClone(set),
    stood = state.view
  playOn ||= !!program?.snapshot().playing
  program?.pause()
  ++starts
  quiet()
  // Until then Play would start the song before.
  $('play').disabled = true
  $('apply').disabled = fresh
  const slow = setTimeout(() => {
    $('waiting').textContent = 'Tuning up…'
    $('waiting').hidden = false
  }, 300)
  try {
    const step = fresh ? undefined : $('step').value
    let made,
      unplayed = ''
    if (value !== undefined) made = taken(value, current, step)
    else {
      made = await build(key, settings())
      if (request !== latest) return false
      const { cues } = cuesOf(made.value, step)
      const duration = made.duration ?? cues.at(-1).at
      made = { ...made, key, ...cuesOf(made.value, step), duration }
      made.once = fresh ? !!made.board : current.once
      const draft = fresh ? drafts.get(key) : {}
      if (draft.value) made = taken(draft.value, made)
      unplayed = draft.text ?? ''
    }
    if (own !== undefined) made.own = own
    // The same notes on another guitar, faster or plucked another way keep the
    // fingers somebody chose. Another piece starts with its own.
    let chose = fingers ?? {}
    if (!fingers && !fresh && refingered()) {
      const same = value !== undefined && value === current.value
      const kept = same
        ? { cues: made.cues, chosen }
        : value === undefined &&
          carry({ cues: current.cues, chosen }, made.cues)
      if (kept) {
        made.value = same ? value : put(made, kept.cues)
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
    if (fresh) {
      if (meant && !made.view && !made.board) asked = meant
      sit(meant ?? natural(made), made.board)
      state.led = !!meant
      if (made.view && !made.board) asked = undefined
      bench = {}
    }
    // From one diagram to the next the camera glides, if it does not turn round.
    const near = current?.board && made.board && state.view === stood
    state.kind = kind
    const way = follow(made, kind)
    const list = dress(made, kind, way)
    since = {}
    covered = false
    const next = await guitar.prepareProgram(list, (clock, seen) => {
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
    const place = keep ? (program?.snapshot().time ?? 0) : 0,
      from = last
    current = made
    cast = list
    path = way
    program = next
    handless = list[0].set.hands === 'off'
    pending = false
    meant = undefined
    editor.turnTo(key)
    face()
    tab.write(made, kind)
    program.speed(+$('speed').value)
    round()
    program.seek(Math.max(0, Math.min(place, made.duration - 1)))
    if (near) go(from)
    else if (still()) look()
    // What somebody is still writing is not taken from them.
    if (typed) editor.played(value)
    else editor.write(made.value, value === undefined && !keep)
    editor.say('')
    if (unplayed) editor.draft(unplayed)
    remember()
    const on = playOn && !still()
    playOn = false
    if (on) start(program.snapshot().time)
    tab.draw(program.snapshot().time)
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
      Object.assign(set, { words: undefined }, before)
      $('waiting').hidden = true
    }
    throw e
  } finally {
    clearTimeout(slow)
    if (request === latest) {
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
  const lenses = ({ cues }) => JSON.stringify(cues.map((c) => c.set?.camera))
  if (lenses(current) !== lenses(made)) state.led = false
}
/** Everything around the guitar that says what is on. */
function face() {
  const { title, credit, about, own, guide, steps, step, once, input } = current
  $('title').textContent = title
  $('info').textContent = [credit, about].filter(Boolean).join('. ')
  $('mine').hidden = !own
  $('help').href = 'guide.html#' + (guide ?? 'motions')
  $('caption').hidden = true
  $('step').replaceChildren(
    ...steps.map((s) => new Option(s.title ?? s.id, s.id)),
  )
  if (step) $('step').value = step
  const quiet = still(),
    strings = current.cues[0].set?.frets?.some((f) => f !== null)
  for (const id of ['play', 'time', 'clock']) $(id).hidden = quiet
  // Notes that somebody taps are read out. Those of a song would never end.
  $('caption').ariaLive = quiet ? 'polite' : 'off'
  document.querySelector('.speed').hidden = quiet
  $('strum').hidden = $('up').hidden = !quiet || !(strings || input === 'fret')
  $('apply').textContent = quiet ? 'Show it' : 'Play these cues'
  for (const el of $('fine').children) el.hidden = quiet
  $('views').hidden = flat
  for (const b of $('views').children)
    if (['thumb', 'side'].includes(b.dataset.view))
      b.hidden = !['pick', 'thumb'].includes(current.view)
  $('time').max = current.duration
  $('loop').checked = !once
  const { camera } = cast[0].set
  $('light').value = camera.light
  $('window').value = camera.range[0]
  guitar.input(input ?? (current.board ? 'play' : 'select'))
  // The panel for the hands opens at the finger that does the work.
  const [held = 1] = Object.values(current.cues[0].set?.fingers ?? {})
  if (current.view === 'fret')
    editor.about('fret', ['index', 'middle', 'ring', 'little'][held - 1])
  else if (current.view)
    editor.about('pick', current.view === 'thumb' ? 'thumb' : 'index')
  marked()
}
function marked() {
  listed()
  fields(state.key)
  const on = cast && shown(cast[0].set)
  press(
    $('views'),
    (b) =>
      b.dataset.view === state.view &&
      !(current && cued(current) && !current.board),
  )
  if (on) {
    press($('layers'), (b) => on[b.dataset.layer])
    $('words').hidden = !on.labels
    $('shine').hidden = !on.labels || !on.hands || flat
    const { labels } = cast[0].set
    $('labels').value = labels === 'none' ? 'interval' : labels
    $('stage').parentElement.dataset.flat = flat
  }
  $('bpmValue').textContent = $('bpm').value
  const url = new URL(location.href)
  url.search = ''
  const parts = {
    ...address(state.key, { style: state.style, pattern: $('pattern').value }),
    guitar: state.kind,
    ...(current &&
      state.view !== natural(current, undefined) && { view: state.view }),
    ...(current &&
      Object.keys(mine(current).switched).length && {
        layers: Object.keys(layers)
          .filter((name) => on[name])
          .join(),
      }),
    ...(current && mine(current).words && { labels: mine(current).words }),
    ...($('through').checked && { through: 1 }),
    ...(query.has('gl') && { gl: 1 }),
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
  aim,
  get current() {
    return current
  },
  get program() {
    return program
  },
  get cast() {
    return cast
  },
  get still() {
    return still()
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
    drafts.keep(state.key, {})
    editor.say('')
    editor.unbend()
    chosen = {}
    return work(load())
  },
}
const tab = createTab(app)
const editor = createEditor(app)

/* ---------------------------------------------------------------- playing */

let audible = true
function start(at) {
  // On a first visit the song waits for the hands.
  $('waiting').textContent = 'Tuning up…'
  const turn = ++starts
  const slow = setTimeout(() => {
    if (turn === starts) $('waiting').hidden = false
  }, 300)
  const settle = () => {
    clearTimeout(slow)
    if (turn === starts) $('waiting').hidden = true
  }
  tab.close()
  program.play(at).then(settle, (e) => {
    settle()
    fail(e)
  })
  // The first frame of a new song can take a moment. Say so at once, or a
  // second press would pause it.
  label(true)
}
function round() {
  if (current.duration >= 50)
    program.loop($('loop').checked && [0, current.duration])
}
$('loop').onchange = () => {
  current.once = !$('loop').checked
  round()
  tab.draw()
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
  $('caption').hidden = !text
  if ($('caption').textContent !== text) $('caption').textContent = text
}
const noteName = (n) =>
  ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][n % 12] +
  (Math.floor(n / 12) - 1)
guitar.subscribe((e) => {
  if (e.type === 'error') {
    if (flat || guitar.backend !== '2D') return fail(Error(e.message))
    flatten()
    state.view = 'neck'
    const value = current?.own ? current.value : undefined
    return work(load({ keep: true, value }))
  }
  if (e.type === 'change') return editor.soon()
  if (e.type !== 'time') return tapped(e)
  if (!current) return
  const { time, playing, caption: spoken = '' } = e.clock
  label(playing)
  $('time').value = time
  const text = minutes(time) + ' / ' + minutes(current.duration)
  if ($('clock').textContent !== text) {
    $('clock').textContent = text
    $('time').setAttribute('aria-valuetext', text)
  }
  $('millis').textContent = Math.round(time) + ' ms'
  if ($('spoken').textContent !== spoken) $('spoken').textContent = spoken
  if (current.captions || (current.board && !still())) caption(spoken)
  tab.draw(time)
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
  if (e.type === 'pluck')
    caption(
      `${noteName(Math.round(e.midi))}, ${where(e.string, e.fret).toLowerCase()}`,
    )
  if (e.type === 'position' && current.input === 'fret') taps()
}
$('play').onclick = () => {
  const { playing, time } = program.snapshot()
  if (playing) program.pause()
  else start(current.once && time >= current.duration - 1 ? 0 : time)
}
$('strum').onclick = () => guitar.strum('down', 46)
$('up').onclick = () => guitar.strum('up', 46)
$('time').oninput = () => program.seek(+$('time').value)
$('speed').onchange = () => program.speed(+$('speed').value)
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
    $('sound').textContent = audible ? 'Sound on' : 'Sound off'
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

/* ------------------------------------------------------------ another piece */

// The tempo of the patterns is not that of the scales.
const tempos = { other: 96 }
const tempo = (key) => (key === 'pattern' ? 'pattern' : 'other')
function choose(key) {
  remember()
  if (drills[state.key]) tempos[tempo(state.key)] = $('bpm').value
  state.key = key
  state.kind = songOf(key)?.guitar ?? state.kind
  meant = undefined
  fields(key)
  if (key === 'pattern' && !$('rhythm').value) writePattern()
  else if (drills[key]) $('bpm').value = tempos[tempo(key)]
  marked()
  // On a phone the list stands under the guitar.
  if ($('stage').getBoundingClientRect().bottom < 120)
    document.querySelector('.room').scrollIntoView({ behavior: 'smooth' })
  return work(load({ fresh: true }))
}

/* ----------------------------------------------- the fields under the guitar */

// What they ask for takes the place of what somebody has made by hand.
function refresh() {
  fields(state.key)
  marked()
  return work(load())
}
for (const id of [
  'key',
  'kind',
  'names',
  'bpm',
  'rhythm',
  'voicing',
  'bassOnly',
  'root',
  'quality',
  'bass',
])
  $(id).onchange = refresh
$('pattern').onchange = () => {
  writePattern()
  fields(state.key)
  return work(load({ fresh: true }))
}
$('bpm').oninput = () => ($('bpmValue').textContent = $('bpm').value)
$('choices').onsubmit = (e) => {
  e.preventDefault()
  refresh()
}
$('step').onchange = () =>
  work(load({ value: current.value, own: !!current.own }))
$('light').oninput = () => {
  bench.light = +$('light').value
  look()
}
$('rotate').onclick = () => {
  bench.horizontal = !plain(current, cast[0].set.camera).horizontal
  if (hand) hand.straighten()
  go()
}
// A chord that somebody has tapped is a pose like any other.
function taps() {
  const { frets, tonic: root, labels } = guitar.snapshot()
  const { range } = cast[0].set.camera
  const value = { root, labels, frets, camera: { range, orbit: null } }
  Object.assign(current, { value, ...cuesOf(value), own: true })
  path = follow(current, state.kind)
  cast = dress(current, state.kind, path)
  $('mine').hidden = false
  editor.write(value, false)
  remember()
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
let ringing
function quiet() {
  clearTimeout(ringing)
  midi.reset()
  for (const b of document.querySelectorAll('[data-midi]'))
    b.setAttribute('aria-pressed', 'false')
}
for (const b of document.querySelectorAll('[data-midi]'))
  b.onclick = () => {
    quiet()
    const note = +b.dataset.midi
    if (!midi.send([0x90, note, 96])) return
    b.setAttribute('aria-pressed', 'true')
    caption(`Note ${note}, string 2`)
    ringing = setTimeout(quiet, 900)
  }

/* --------------------------------------------------- the guitar and its views */

for (const b of $('kinds').children)
  b.onclick = () => {
    const was = state.kind
    state.kind = b.dataset.kind
    marked()
    const own =
      !pending && current.own ? onto(current.value, state.kind) : undefined
    const job = load({ keep: true, value: own }),
      request = latest
    // Cues for one guitar can ask for what the other does not have.
    work(
      job.catch((e) => {
        if (request === latest && !pending) {
          state.kind = was
          marked()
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
    else if (!current.view && !current.board) asked = state.view
    marked()
    go()
  }

/* ------------------------------------------------------------- the layers */

// Over a piece that is on, what its first cue would say.
function cover() {
  covered = true
  const { labels, labelStyle, hiddenLayers, markers } = cast[0].set
  guitar.set({
    labels,
    labelStyle,
    hiddenLayers,
    ...(current.mapped && { markers }),
  })
}
for (const b of $('layers').children)
  b.onclick = () => {
    if (pending) return
    const { switched } = mine(current),
      on = shown(cast[0].set),
      next = toggled(on, b.dataset.layer)
    for (const name of Object.keys(layers))
      if (next[name] !== on[name]) since[name] = switched[name] = next[name]
    // A diagram, and hands that nobody has worked out the fingers for, start anew.
    if (still() || (next.hands && handless)) {
      const value = current.own ? current.value : undefined
      return work(load({ keep: true, value }))
    }
    cast = dress(current, state.kind, path)
    marked()
    tab.write(current, state.kind)
    tab.draw()
    cover()
    look()
  }
$('labels').onchange = () => {
  mine(current).words = $('labels').value
  cast = dress(current, state.kind, path)
  marked()
  cover()
  editor.soon(true)
}
$('through').onchange = () => {
  cast = dress(current, state.kind, path)
  marked()
  cover()
  editor.soon(true)
}
$('reset').onclick = () => hand.reset()
$('revert').onclick = app.restore
new ResizeObserver(() => {
  look()
  tab.draw()
}).observe($('stage'))
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return
  playOn = false
  program?.pause()
  quiet()
})
addEventListener('pagehide', (e) => {
  remember()
  if (!e.persisted) guitar.destroy()
})

/* ------------------------------------------------------------------ begin */

list()
await work(load({ fresh: true }))
for (const el of document.querySelectorAll('main :disabled'))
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
// For the checks that photograph the page.
globalThis.player = {
  seek: (ms) => program.seek(ms),
  play: (ms) => start(ms),
  pause: () => program.pause(),
  time: () => program.snapshot().time,
  camera: () => guitar.snapshot().camera,
  layers: () => shown(guitar.snapshot()),
  moving: () => !!leaving,
  strings: () => guitar.performance().strings,
  state,
  songs,
  duration: () => current.duration,
}
