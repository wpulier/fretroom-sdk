import { makePlayer } from './transport.js'
import * as T from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import {
  createInstrument,
  planFingerings,
  softShadow,
} from '@fretroom/guitar/three'
import {
  arrangeAutomatic,
  library,
  arrange,
  vary,
  styles,
  names,
  roots,
} from './scores.js'
import {
  obstruction,
  padProbe,
  pickGap,
  padIssue,
  pickIssue,
  distance,
} from './measure.js'
const $ = (id) => document.getElementById(id)
const opt = (select, label, value) => $(select).add(new Option(label, value))
const book = [
  ...library,
  ...[2, 3].map((i) => ({
    ...vary(library[i], 315 + i * 193),
    bpm: 180,
    compact: i === 2,
    title: i === 2 ? 'Barres at 180 BPM' : 'Sevenths at 180 BPM',
  })),
  { ...library[2], title: 'High barre reach', prompt: 'E', seed: 0 },
]
book.forEach((s, k) => opt('book', s.title, k))
opt('book', 'Custom sheet', 'custom')
for (const [key, label] of Object.entries(styles)) opt('style', label, key)
const canvas = document.querySelector('canvas'),
  scene = new T.Scene()
const renderer = new T.WebGPURenderer({
  canvas,
  alpha: true,
  antialias: true,
  forceWebGL: location.search.includes('gl'),
})
const camera = new T.PerspectiveCamera(24, 2, 0.5, 7000)
const orbit = new OrbitControls(camera, canvas)
const light = new T.DirectionalLight(0xfff6e9, 2.56)
let model,
  inst,
  song,
  time = 0,
  loopBar,
  generation = 0,
  playing = false,
  view = 'fretting',
  busy = false,
  current = -1,
  inspection = 0,
  focus
const models = new Map()
const draw = () => {
  if (inst) renderer.render(scene, camera)
}
const xyz = (...p) => new T.Vector3(...p)
const chordAt = (ms) => song.events.findLast((e) => e.at <= ms)
const hitAt = (ms) => song.attacks.findLast((a) => a.at <= ms)
const clock = (t) =>
  Math.floor(t / 60000) +
  ':' +
  String(Math.floor(t / 1000) % 60).padStart(2, '0') +
  '.' +
  String(Math.floor(t % 1000)).padStart(3, '0')
const showOn = (group, k) => {
  for (const b of $(group).children) b.classList.toggle('on', b.value === k)
}
function resize() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (inst) shot(view)
}
function setView(z) {
  const electric = model === 'electric',
    pick = electric ? 560 : 517
  const [center, dir, width, tilt] = {
    wide: [[-133, -55, 350], [-0.1, 1, -0.23], 1450, -0.26],
    both: [[-19, 14, 360], [-0.21, 1, -0.11], 840, -0.14],
    front: [[16, 14, z], [-0.085, 1, 0], 211, 0],
    fretting: [[0, 13, z], [-0.55, 1, 0.27], 263, 0],
    contact: [[0, 12, z], [-0.95, 0.36, -0.22], 145, 0],
    wire: [[0, 10, z], [0.02, 0.09, -1], 145, 0],
    picking: [[8, 25, pick], [-0.08, 0.8, -0.83], 249, 0],
    edge: [[6, 30, pick], [0.07, 0.06, -1], 195, 0],
  }[view]
  const c = xyz(...center)
  camera.up
    .set(...(view === 'edge' || view === 'wire' ? [0, 1, 0] : [-1, 0, tilt]))
    .normalize()
  const range =
    width /
    (2 * Math.min(camera.aspect, 2.12) * Math.tan((Math.PI * camera.fov) / 360))
  camera.position.copy(c).addScaledVector(xyz(...dir).normalize(), range)
  orbit.target.copy(c)
  orbit.update()
  const size = Math.max(width * 0.8, 300)
  light.position.copy(c).add(xyz(-425, 550, -250))
  light.target.position.copy(c)
  Object.assign(light.shadow.camera, {
    left: -size,
    right: size,
    top: size,
    bottom: -size,
    near: 1,
    far: 1600,
  })
  light.shadow.camera.updateProjectionMatrix()
}
function shot(k) {
  view = k
  showOn('views', view)
  focus = targetAt(time)
  setView(focus)
  draw()
}
function targetAt(ms) {
  if (!['front', 'fretting', 'contact', 'wire'].includes(view)) return 0
  const here = chordAt(ms)
  const upcoming = song.events[here.index + 1]
  const next =
    loopBar !== undefined && upcoming?.bar !== loopBar
      ? song.bars[loopBar].events[0]
      : (upcoming ?? song.events[0])
  const at = upcoming?.at ?? song.duration
  const span = Math.min(
    at - here.at,
    Math.max(180, Math.abs(next.z - here.z) * 1.55 + 42),
  )
  const u = T.MathUtils.smoothstep(ms, at - span, at)
  return here.z + (next.z - here.z) * u
}
function focusShot(ms) {
  const z = targetAt(ms)
  if (focus !== undefined && z !== focus) {
    const dz = z - focus
    camera.position.z += dz
    orbit.target.z += dz
    light.position.z += dz
    light.target.position.z += dz
  }
  focus = z
}
function measure(p, a) {
  const skin = inst.root.getObjectByName('fret.skin'),
    blade = inst.root.getObjectByName('pick.blade')
  const id = skin.geometry.attributes.digitId
  const faults = []
  const intended = song.events[a.event].grip.set
  const gaps = p.strings.map((r, i) => {
    const d = intended.fingers[r.string]
    if (!d) return
    const { gap } = padProbe(
      skin,
      r,
      id ? (v) => id.array[v] === d + 1 : undefined,
    )
    if (padIssue(gap))
      faults.push({ s: r.string, part: names[d], type: padIssue(gap), gap })
    return gap
  })
  const row = p.strings[6 - a.s]
  const rightSkin = inst.root.getObjectByName('pick.skin')
  const blocked =
    id && (obstruction(T, skin, row) || obstruction(T, rightSkin, row))
  if (blocked) {
    const part = names[blocked.digit - 1] ?? 'palm'
    faults.push({
      s: a.s,
      part,
      type: part + ' blocks string at +' + blocked.beyondWire + ' mm',
      gap: null,
    })
  }
  const pick = pickGap(T, blade, row)
  if (pickIssue(pick))
    faults.push({ s: a.s, part: 'pick', type: pickIssue(pick), gap: pick })
  if (
    row.fret !== a.fret ||
    row.finger !== a.finger ||
    Math.abs(row.hz - 440 * 2 ** ((a.midi - 69) / 12)) > 0.001 ||
    row.pressure < 0.99
  )
    faults.push({ s: a.s, part: 'note', type: 'score mismatch', gap: null })
  return { gaps, pick, faults }
}
function display(p) {
  const a = hitAt(time),
    e = chordAt(time)
  const exact = Math.abs(time - a.at) < 0.01
  $('time').textContent = clock(time)
  $('scrub').value = time
  $('where').textContent =
    e.grip.label +
    ' · Bar ' +
    (a.bar + 1) +
    ' · Beat ' +
    (1 + Math.floor(e.slot / 2)) +
    (e.slot % 2 ? ' &' : '')
  $('position').textContent =
    'String ' +
    a.s +
    ' · ' +
    roots[a.midi % 12] +
    (Math.floor(a.midi / 12) - 1) +
    ' · ' +
    (e.direction === 'up' ? 'Upstroke' : 'Downstroke')
  if (current !== a.at) {
    const panel = $('sheet')
    panel.querySelector('.active')?.classList.remove('active')
    panel.children[a.bar].classList.add('active')
    panel.querySelector('.current')?.classList.remove('current')
    const cell = $('e' + a.event)
    cell.classList.add('current')
    panel.querySelector('.hit')?.classList.remove('hit')
    cell.querySelector('[data-s="' + a.s + '"]')?.classList.add('hit')
    current = a.at
  }
  const probes = exact ? measure(p, a) : null
  const val = (x) => (x === null ? 'Miss' : x.toFixed(2) + ' mm')
  $('status').textContent = exact ? 'Attack' : 'In motion'
  $('strings').innerHTML = p.strings
    .map((r, i) => {
      const gap = probes?.gaps[i],
        f = e.grip.set.frets[i]
      const pressed = r.finger && r.pressure > 0.99
      return (
        '<div class="' +
        (a.s === r.string ? 'now ' : '') +
        (gap !== undefined && padIssue(gap) ? 'bad' : '') +
        '"><b>' +
        r.string +
        ' · ' +
        ['E', 'A', 'D', 'G', 'B', 'e'][i] +
        '</b><span>' +
        (f === null ? '×' : f || '0') +
        '</span><span>' +
        (f === null
          ? 'Mute'
          : !r.fret
            ? 'Open'
            : pressed
              ? r.finger
              : 'Release') +
        '</span><span>' +
        (gap === undefined ? '—' : val(gap)) +
        '</span></div>'
      )
    })
    .join('')
  $('metrics').innerHTML =
    '<span>Pick gap</span><b>' +
    (exact ? val(probes.pick) : 'Between attacks') +
    '</b>'
}
function frame(ms) {
  time = Math.min(song.duration - 1, Math.max(0, ms))
  const p = inst.updateAt(time)
  focusShot(time)
  draw()
  display(p)
  return p
}
const player = makePlayer()
const enabled = (id) => $(id).getAttribute('aria-pressed') === 'true'
const activeBeat = (n) => {
  for (const [i, b] of [...$('beats').children].entries())
    b.classList.toggle('on', i === n)
}
function mode() {
  const bpm = Math.round(song.config.bpm * Number($('speed').value) * 100) / 100
  $('mode').textContent =
    [enabled('click') ? 'Click' : '', enabled('backing') ? 'Guitar' : '']
      .filter(Boolean)
      .join(' + ') || 'Silent'
  $('mode').textContent += ' · ' + bpm + ' BPM'
}
async function start(count = 0) {
  if (busy) return
  const bar = chordAt(time).bar
  seek(count ? song.bars[bar].events[0].at : time)
  const key = ++generation
  if ($('loop').checked) {
    // The last beat must anticipate the start of this bar, even if the
    // following written chord is on the opposite end of the neck.
    const events = song.bars[bar].events
    const end = song.bars[bar + 1]?.events[0].at ?? song.duration
    loopBar = bar
    inst.program([
      ...song.cues.slice(0, events.at(-1).index + 1),
      { ...song.cues[events[0].index], at: end },
      { at: end + 180 },
    ])
    frame(time)
  }
  playing = true
  $('play').textContent = 'Ⅱ Pause'
  if (enabled('backing')) {
    $('cue').hidden = false
    $('cue').textContent = 'Preparing guitar…'
  }
  try {
    await player.start(song, model, {
      from: time,
      loop: $('loop').checked,
      speed: Number($('speed').value),
      count,
      click: enabled('click'),
      guitar: enabled('backing'),
    })
    if (key !== generation) return
    $('cue').hidden = true
  } catch {
    if (key !== generation) return
    toggle(false)
    $('cue').hidden = false
    $('cue').textContent =
      'Sound unavailable. Turn off Click and Guitar for silent practice.'
  }
}
function toggle(on) {
  playing = on
  if (!on) {
    ++generation
    player.stop()
    if (loopBar !== undefined) {
      loopBar = undefined
      inst.program(song.cues)
    }
    activeBeat(-1)
    $('cue').hidden = true
  }
  $('play').textContent = on ? 'Ⅱ Pause' : '▶ Play'
}
function seek(ms) {
  inspection++
  $('check').textContent = 'Check every attack'
  if ($('summary').dataset.checking) {
    $('summary').textContent =
      'Check interrupted. Run again to inspect every attack.'
    delete $('summary').dataset.checking
  }
  toggle(false)
  return frame(ms)
}
function tick() {
  const f = playing && !busy && player.read()
  if (f) {
    activeBeat(f.beat)
    $('cue').hidden = !f.remaining
    if (f.remaining)
      $('cue').textContent =
        'Count in · ' +
        (f.beat + 1) +
        ' / 4' +
        (f.remaining > 4 ? ' · 2 bars' : '')
    else frame(f.time)
  }
  requestAnimationFrame(tick)
}
function adjustTempo(value) {
  const bpm = Math.max(
    50,
    Math.min(180, Math.round(Number(value) || song.config.bpm)),
  )
  const resume = playing
  const at = (time * song.config.bpm) / bpm
  program({ ...song.config, bpm }, at)
  if (resume) start()
}
function syncControls() {
  mode()
  if (playing) start()
}
function sheet() {
  $('sheet').replaceChildren()
  for (const [index, bar] of song.bars.entries()) {
    const div = document.createElement('div')
    div.className = 'bar'
    const header = document.createElement('button')
    header.className = 'barhead'
    const b = document.createElement('b')
    b.textContent = bar.label
    const hint = document.createElement('span')
    const shape = bar.events[0].grip.set.frets
      .map((x) => (x === null ? '×' : String(x)))
      .join(' ')
    hint.textContent = bar.label.startsWith('Bar ')
      ? bar.events.map((e) => e.grip.label).join(' ')
      : (bar.rootString ? 'S' + bar.rootString + ' · ' : '') + shape
    header.append(b, hint)
    div.append(header)
    const grid = document.createElement('div')
    grid.className = 'notes'
    for (let t = 0; t < 8; t++) {
      const e = bar.events.find((e) => e.slot === t)
      const cell = document.createElement(e ? 'button' : 'div')
      cell.textContent = t % 2 ? '&' : 1 + t / 2
      for (let s = 1; s <= 6; s++) {
        const r = document.createElement('em')
        if (e?.strings.includes(s)) {
          const f = document.createElement('i')
          f.textContent = e.grip.set.frets[6 - s]
          f.dataset.s = s
          r.append(f)
        } else r.innerHTML = '&nbsp;'
        cell.append(r)
      }
      cell.append(e ? (e.direction === 'up' ? '↑' : '↓') : '·')
      if (e) {
        cell.id = 'e' + e.index
        cell.setAttribute(
          'aria-label',
          'Bar ' + (index + 1) + ' beat ' + (1 + t / 2) + ' ' + e.grip.label,
        )
        cell.onclick = (ev) => {
          ev.stopPropagation()
          const i = e.strings.indexOf(+ev.target.dataset.s)
          seek(e.at + Math.max(0, i) * e.spread)
        }
      }
      grid.append(cell)
    }
    const labels = document.createElement('span')
    labels.className = 'pitch'
    labels.innerHTML = 'e<br>B<br>G<br>D<br>A<br>E'
    grid.append(labels)
    div.append(grid)
    div.onclick = () => seek(bar.events[0].at)
    $('sheet').append(div)
  }
}
if (new URLSearchParams(location.search).get('fingering') === 'written')
  $('fingering').value = 'written'
$('fingering').onchange = () => program(song.config, time)
$('refit').onclick = () => program({ ...song.config, compact: true }, time)
function program(config, ms = 0, angle) {
  const fresh =
    $('fingering').value === 'auto'
      ? arrangeAutomatic(config, model, planFingerings)
      : arrange(config)
  const warnings = fresh.reachWarnings ?? []
  $('reachNotice').hidden = !warnings.length
  $('reachText').textContent =
    'The hand may overlap the guitar in ' +
    (warnings.length === 1 ? 'bar ' : 'bars ') +
    warnings.join(', ') +
    '.'
  $('refit').hidden = !['barre', 'seventh'].includes(config.style)
  toggle(false)
  inst.program(fresh.cues)
  song = fresh
  for (const e of song.events) {
    const zs = e.grip.set.frets.flatMap((f, i) =>
      f ? [inst.anchor(6 - i, f).z] : [],
    )
    e.z = (Math.min(...zs) + Math.max(...zs)) / 2 - 6
  }
  current = -1
  time = ms
  $('tempo').value = config.bpm
  mode()
  reviewAtSpeed = undefined
  $('compact').checked = !!config.compact
  $('title').textContent = config.title.replace(
    /at [0-9]+ BPM$/,
    'at ' + config.bpm + ' BPM',
  )
  $('meta').textContent =
    styles[config.style] +
    '   /   ' +
    config.bpm +
    ' BPM   /   ' +
    song.bars.length +
    ' bars   /   ' +
    song.attacks.length +
    ' attacks'
  $('scrub').max = song.duration - 1
  for (const k of ['prompt', 'bpm', 'style', 'seed']) $(k).value = config[k]
  $('book').value = String(
    book.findIndex((x) => x.title === config.title && x.bpm === config.bpm),
  )
  if (!$('book').value) $('book').value = 'custom'
  $('summary').textContent =
    'At an attack, negative gaps show compression. Use ‹ and › to step through the strings.'
  delete $('summary').dataset.checking
  $('issues').replaceChildren()
  sheet()
  focus = undefined
  seek(ms)
  shot(angle ?? view)
}
async function choose(kind) {
  if (busy) return
  busy = true
  inspection++
  toggle(false)
  $('load').hidden = false
  try {
    if (!models.has(kind)) {
      const g = await createInstrument({
        model: kind,
        initial: {
          hands: 'both',
          quality: 'studio',
          rig: { body: { visible: true, follow: 1 } },
        },
      })
      await g.prepareQuality()
      models.set(kind, g)
    }
    inst?.root.removeFromParent()
    inst = models.get(kind)
    model = kind
    scene.add(inst.root)
    showOn('model', kind)
    program(song?.config ?? library[2], time)
    $('load').hidden = true
  } finally {
    busy = false
  }
}
let reviewAtSpeed
async function check() {
  if ($('summary').dataset.checking) {
    seek(time)
    return
  }
  toggle(false)
  const key = ++inspection,
    original = time,
    failures = []
  reviewAtSpeed = undefined
  $('summary').dataset.checking = 'yes'
  $('check').textContent = 'Stop check'
  $('issues').replaceChildren()
  let bad = 0,
    pads = 0
  for (const [i, a] of song.attacks.entries()) {
    const result = measure(inst.updateAt(a.at), a)
    const { faults, gaps } = result
    pads += gaps.filter((x) => x !== undefined).length
    if (faults.length) bad++
    for (const f of faults) failures.push({ ...a, ...f })
    if (i % 4 === 0) {
      frame(a.at)
      $('summary').textContent =
        'Checking attack ' + (i + 1) + ' of ' + song.attacks.length + ' …'
      await new Promise(requestAnimationFrame)
      if (key !== inspection) return
    }
  }
  // Compare poses either side of each written grip change. Keep the
  // strongest warning per change. The command-line audit also checks 5 ms steps.
  const travel = []
  $('summary').textContent = 'Checking travel between shapes…'
  for (const [i, e] of song.events.entries()) {
    const prev = song.events.at(i - 1)
    if (prev.grip === e.grip) continue
    const end = e.at || song.duration
    let peak
    let prior
    const start = Math.max(prev.at, end - 420)
    for (let ms = start; ms <= end; ms += 20) {
      const h = inst.updateAt(ms).fret
      if (prior)
        for (const d of [...names, 'wrist', 'elbow']) {
          const point = (hand) => hand.fingers[d]?.[3] ?? hand[d]
          const speed = distance(point(prior), point(h)) / 20
          if (speed > 1.5 && (!peak || speed > peak.speed))
            peak = {
              at: ms - 10,
              speed,
              part: d,
              bar: e.bar,
              from: prev.grip.label,
              to: e.grip.label,
            }
        }
      prior = h
    }
    if (peak) travel.push(peak)
    if (i % 4 === 0) {
      await new Promise(requestAnimationFrame)
      if (key !== inspection) return
    }
  }
  frame(original)
  delete $('summary').dataset.checking
  $('check').textContent = 'Check every attack'
  // Speed changes re-time exactly the same poses. Reuse the probes
  // without changing the player's voicing or scheduling another check.
  reviewAtSpeed = () => {
    $('issues').replaceChildren()
    const rate = Number($('speed').value)
    const flagged = travel
      .map((f) => ({ ...f, speed: f.speed * rate }))
      .filter((f) => f.speed > 1.5)
    $('summary').textContent =
      song.attacks.length +
      ' attacks · ' +
      pads +
      ' pad checks · ' +
      bad +
      ' flagged. ' +
      flagged.length +
      ' fast shifts.' +
      (flagged.length &&
      !song.config.compact &&
      ['barre', 'seventh'].includes(song.config.style)
        ? ' Try Short shifts in Edit sheet.'
        : '')
    for (const f of flagged.sort((a, b) => b.speed - a.speed)) {
      const b = document.createElement('button')
      b.textContent =
        '→ Bar ' +
        (f.bar + 1) +
        ' · ' +
        f.from +
        ' to ' +
        f.to +
        ' · ' +
        f.part +
        ' ' +
        f.speed.toFixed(2) +
        ' m/s'
      b.onclick = () => {
        seek(f.at)
        shot(['elbow', 'wrist'].includes(f.part) ? 'both' : 'fretting')
      }
      $('issues').append(b)
    }
    if (flagged.length) {
      const peak = flagged[0].speed / rate
      const option = [...$('speed').options].find(
        (o) => peak * Number(o.value) < 1.48,
      )
      if (option) {
        const adjust = document.createElement('button')
        adjust.id = 'keepPositions'
        adjust.textContent =
          'Keep positions at ' +
          option.textContent +
          ' · ' +
          song.config.bpm * Number(option.value) +
          ' BPM'
        adjust.onclick = () => {
          $('speed').value = option.value
          $('speed').dispatchEvent(new Event('change'))
          $('speed').focus()
        }
        $('issues').append(adjust)
      }
    }
    for (const f of failures.slice(0, 40)) {
      const b = document.createElement('button')
      b.textContent =
        'Bar ' +
        (f.bar + 1) +
        ' · S' +
        f.s +
        ' · ' +
        f.type +
        (f.gap === null ? '' : ' ' + f.gap.toFixed(2) + ' mm')
      b.onclick = () => {
        seek(f.at)
        shot(f.part === 'pick' ? 'edge' : 'contact')
      }
      $('issues').append(b)
    }
  }
  reviewAtSpeed()
  return failures
}
function adjacent(sign) {
  const list = song.attacks
  const a =
    sign > 0
      ? (list.find((a) => a.at > time + 0.01) ?? list[0])
      : (list.findLast((a) => a.at < time - 0.01) ?? list.at(-1))
  seek(a.at)
}
function edit(open) {
  $('compose').hidden = !open
  $('edit').textContent = open ? 'Hide editor' : 'Edit sheet'
  help()
}
function help() {
  $('compactLabel').hidden = !['barre', 'seventh'].includes($('style').value)
  $('hint').textContent = {
    open: 'One chord per bar. Try C Am F G or Em G D Am.',
    broken: 'One chord per bar, picked in eighth notes. Try G D Em C.',
    barre:
      'Major or minor chords. Alternate bass strings 6 and 5, or use Short shifts to keep shapes close.',
    seventh:
      'Use maj7, 7, m7, m7b5 or dim7. The take number chooses the root strings.',
    cycle:
      'Repeat your progression on root strings 6, 5 and 4. Try Cmaj7 C7 Cm7 Cm7b5 Cdim7.',
    scale:
      'Enter a root, major or minor and optional pentatonic. Try Bb major scale.',
    thirds:
      'Enter a scale to practise skipping degrees. Try F minor pentatonic scale.',
  }[$('style').value]
}
async function init() {
  await renderer.init()
  renderer.toneMapping = T.NeutralToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const env = await new HDRLoader().loadAsync('./sdk/studio.hdr')
  env.mapping = T.EquirectangularReflectionMapping
  scene.environment = env
  scene.environmentIntensity = 0.39
  scene.environmentRotation.y = 1.85
  scene.add(light, light.target)
  light.castShadow = true
  light.shadow.mapSize.set(2048, 2048)
  light.shadow.normalBias = 0.3
  light.shadow.filterNode = softShadow
  light.shadow.bias = -0.00007
  light.shadow.radius = 5
  const fill = new T.DirectionalLight(0xe1edff, 0.64)
  fill.position.set(-520, 340, 290)
  const edge = new T.DirectionalLight(0xffeed9, 1.52)
  edge.position.set(-300, -380, 120)
  scene.add(fill, edge)
  orbit.minDistance = 60
  orbit.maxDistance = 5200
  resize()
  const params = new URLSearchParams(location.search)
  await choose(params.get('model') === 'acoustic' ? 'acoustic' : 'electric')
  if (params.has('sheet')) {
    const selected = book[Number(params.get('sheet'))]
    if (selected) program(selected)
  }
  const initialBar = song.bars[Number(params.get('bar')) - 1]
  if (initialBar) seek(initialBar.events[0].at)
  if ([...$('views').children].some((b) => b.value === params.get('view')))
    shot(params.get('view'))
  $('backend').textContent = renderer.backend.isWebGPUBackend
    ? 'Three.js · WebGPU'
    : 'Three.js · WebGL 2'
  orbit.addEventListener('change', draw)
  window.addEventListener('resize', resize)
  $('views').onclick = (e) => {
    if (e.target.value) shot(e.target.value)
  }
  $('reset').onclick = () => shot(view)
  $('model').onclick = (e) => {
    if (e.target.value) choose(e.target.value)
  }
  $('play').onclick = () => {
    if (playing) toggle(false)
    else start(Number($('count').value))
  }
  for (const id of ['click', 'backing'])
    $(id).onclick = () => {
      $(id).setAttribute('aria-pressed', String(!enabled(id)))
      syncControls()
    }
  $('speed').onchange = () => {
    syncControls()
    reviewAtSpeed?.()
  }
  $('loop').onchange = syncControls
  $('tempo').onchange = (e) => adjustTempo(e.target.value)
  $('tempo').onkeydown = (e) => {
    if (e.key === 'Enter') e.target.blur()
  }
  let taps = []
  $('tap').onclick = () => {
    const now = performance.now()
    if (taps.length && now - taps.at(-1) > 1500) taps = []
    taps = [...taps.slice(-4), now]
    if (taps.length > 1)
      adjustTempo((60000 * (taps.length - 1)) / (now - taps[0]))
    $('tap').classList.add('tapped')
    setTimeout(() => $('tap').classList.remove('tapped'), 140)
  }
  window.addEventListener('pagehide', () => toggle(false))
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) toggle(false)
  })
  $('prev').onclick = () => adjacent(-1)
  $('next').onclick = () => adjacent(1)
  $('scrub').oninput = (e) => seek(+e.target.value)
  $('check').onclick = check
  $('print').onclick = () => {
    toggle(false)
    window.print()
  }
  $('book').onchange = (e) => {
    if (e.target.value === 'custom') edit(true)
    else {
      program(book[+e.target.value])
      help()
    }
  }
  $('variation').onclick = () => {
    program(vary(song.config, (song.config.seed + 1009) % 1000000))
    help()
  }
  $('edit').onclick = () => edit($('compose').hidden)
  $('style').onchange = () => {
    $('prompt').value = library.find((c) => c.style === $('style').value).prompt
    help()
  }
  $('compose').onsubmit = (e) => {
    e.preventDefault()
    try {
      program({
        title: 'Custom take ' + $('seed').value,
        prompt: $('prompt').value.trim(),
        style: $('style').value,
        compact: $('compact').checked && !$('compactLabel').hidden,
        bpm: +$('bpm').value,
        seed: +$('seed').value,
      })
      help()
    } catch (err) {
      $('hint').textContent = err.message
    }
  }
  $('download').onclick = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { config: song.config, cues: song.cues, duration: song.duration },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
    )
    link.download =
      'fretroom-' + song.config.style + '-' + song.config.seed + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 2000)
  }
  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input,select,textarea')) return
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      const d = e.key === 'ArrowLeft' ? -1 : 1
      if (e.shiftKey) adjacent(d)
      else seek(time + (d * 1000) / 60)
    }
  })
  window.lab = {
    renderer,
    camera,
    choose,
    program,
    shot,
    seek,
    check,
    frame,
    measure,
    library,
    book,
    get song() {
      return song
    },
    get instrument() {
      return inst
    },
    get time() {
      return time
    },
  }
  requestAnimationFrame(tick)
}
init().catch((e) => {
  $('load').textContent = e.message
  console.error(e)
})
