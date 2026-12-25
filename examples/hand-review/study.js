import { requests, generate } from './phrases.js'
import * as T from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { createInstrument, softShadow } from '@fretroom/guitar/three'

const $ = (sel) => document.querySelector(sel)
const canvas = $('canvas')
const scene = new T.Scene(),
  V = (...xyz) => new T.Vector3(...xyz)
const renderer = new T.WebGPURenderer({
  canvas,
  alpha: true,
  antialias: true,
  forceWebGL: location.search.includes('gl'),
})
await renderer.init()
renderer.toneMapping = T.NeutralToneMapping
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
const env = await new HDRLoader().loadAsync('./sdk/studio.hdr')
env.mapping = T.EquirectangularReflectionMapping
scene.environment = env
scene.environmentIntensity = 0.58
scene.environmentRotation.y = 1.85
const light = new T.DirectionalLight(0xfffaf2, 2.14)
scene.add(light, light.target)
light.castShadow = true
light.shadow.mapSize.set(2048, 2048)
light.shadow.normalBias = 0.3
light.shadow.filterNode = softShadow
light.shadow.bias = -0.00007
light.shadow.radius = 9
const fill = new T.DirectionalLight(0xfff6ec, 0.95)
fill.position.set(-520, 340, 290)
scene.add(fill)
const camera = new T.PerspectiveCamera(24, 2, 0.5, 7000)
camera.up.set(-1, 0, 0)
const orbit = new OrbitControls(camera, canvas)
orbit.minDistance = 70
orbit.maxDistance = 3600
let request = requests[3],
  piece
function compile(instrument, text) {
  const result = generate(text, (s, f) => instrument.anchor(s, f).toArray())
  instrument.program([...result.cues, { at: 3100 }])
  return result
}
function run(text) {
  const result = compile(inst, text)
  toggle(false)
  if (lifted || settle) inst.release('fret', 'ring', 0)
  lifted = false
  settle = undefined
  $('#lift').textContent = 'Lift ring finger'
  piece = result
  request = text
  $('#request').value = text
  $('#request').setCustomValidity('')
  shot(piece.view)
  frame(piece.view === 'seated' ? 1044 : piece.view === 'tap' ? 260 : 0)
}
let active,
  inst,
  view = 'strum',
  time = 1044,
  playing = false,
  speed = 1,
  pending = false,
  lifted = false
const models = new Map()
function select(id, value) {
  for (const b of document.querySelectorAll('#' + id + ' button'))
    b.classList.toggle('on', b.value === String(value))
}
function bind(id, fn) {
  $('#' + id).onclick = (e) => {
    if (e.target.tagName === 'BUTTON') {
      select(id, e.target.value)
      fn(e.target.value)
    }
  }
}
function draw() {
  if (!inst) return
  renderer.render(scene, camera)
}
function frame(ms) {
  time = ms
  const report = inst.updateAt(ms)
  $('#scrub').value = ms
  $('#time').textContent = (time / 1000).toFixed(3) + ' s'
  const chord = Math.min(2, Math.floor(time / 1000))
  $('#step').innerHTML = '0' + (chord + 1) + ' &nbsp; / &nbsp; 03'
  $('#where').textContent = ['pick', 'edge', 'front', 'grip', 'strum'].includes(
    view,
  )
    ? 'Pick · ' + (time % 1000 >= 510 ? 'Upstroke' : 'Downstroke')
    : view === 'player'
      ? 'Shoulder · elbow · wrist'
      : view === 'wide'
        ? 'C → Am → C'
        : chord === 1
          ? 'G string · Fret 2'
          : 'A string · Fret 3'
  const changes = piece.view === 'seated'
  $('#jump').hidden = !changes
  $('#lift').hidden = !changes
  $('#caption').hidden = changes
  if (!changes) {
    const events = piece.cues.filter((c) => c.caption && c.at < 3000)
    const current = events.findLastIndex((c) => c.at <= ms)
    const cue = events[current]
    const two = (n) => String(n).padStart(2, '0')
    $('#step').textContent = two(current + 1) + '  /  ' + two(events.length)
    $('#caption').textContent = cue?.caption ?? ''
    $('#where').textContent = piece.title + ' · ' + (cue?.caption ?? '')
  }
  select('jump', chord * 1000)
  draw()
  return report
}
function shot(name = view) {
  view = name
  const elec = active === 'electric'
  const focus = piece.focus
  const pivot = inst.anchor(3, Math.min(focus + 1, 19)).z
  const near =
    ['fret', 'side', 'arch'].includes(view) && focus > 1 ? pivot - 14 : 60
  camera.fov = view === 'neck' ? 45 : view === 'seated' ? 32 : 24
  camera.updateProjectionMatrix()
  const [target, offset, width] = {
    // Keep the fretting wrist in frame near the nut. A tapped note
    // brings both hands together so we can follow it more closely.
    lead: [
      [-26, 12, focus < 5 ? 343 : 418],
      [-0.12, 0.97, -0.1],
      focus < 5 ? 810 : 719,
    ],
    neck: [[-18, 10, 282], [0.135, 0.58, -1], 793],
    tap: [
      [-12, 0, piece.view === 'tap' ? 274 : 342],
      [-0.19, 1, -0.19],
      piece.view === 'tap' ? 718 : 825,
    ],
    seated: [[-67, -3, 368], [-0.02, 0.98, -0.2], 1100],
    stage: [[-131, -64, 350], [-0.1, 1, -0.21], 1460],
    fret: [[4, 13, near], [-0.77, 0.93, 0.33], 176],
    side: [[2, 7, near], [-0.96, 0.18, -0.27], 145],
    edge: [[4, 31, elec ? 560 : 517], [0.075, 0.055, -1], 175],
    front: [[4, 24, elec ? 560 : 517], [0.06, 1, -0.27], 257],
    grip: [[4, 22, elec ? 560 : 517], [-1, 0.36, -0.32], 128],
    pick: [[6, 27, elec ? 560 : 517], [-0.15, 0.67, -0.94], 275],
    strum: [[-16, 39, elec ? 609 : 566], [0.16, 0.97, -0.26], 410],
    arch: [[42, -20, near + 26], [0.74, 0.21, -0.93], 308],
    wide: [[-26, 6, 394], [-0.08, 1, 0.025], 1175],
    player: [
      [-177, -65, 396],
      [-0.04, 1, -0.11],
      Math.max(1270, Math.min(2.1, camera.aspect) * 925),
    ],
  }[view]
  camera.up
    .set(-1, 0, view === 'player' ? -0.14 : view === 'wide' ? -0.16 : 0)
    .normalize()
  if (view === 'edge') camera.up.set(0, 1, 0)
  if (['lead', 'neck', 'tap', 'seated', 'stage'].includes(view)) {
    camera.up
      .set(
        -1,
        0,
        { lead: -0.13, neck: -0.31, tap: -0.2, seated: -0.25, stage: -0.32 }[
          view
        ],
      )
      .normalize()
  }
  $('#angle').value = ['lead', 'neck', 'tap', 'seated', 'stage'].includes(view)
    ? view
    : ''
  select('view', view)
  const center = V(...target)
  const distance =
    width /
    (2 * Math.min(camera.aspect, 2.1) * Math.tan((camera.fov * Math.PI) / 360))
  camera.position
    .copy(center)
    .addScaledVector(V(...offset).normalize(), distance)
  orbit.target.copy(center)
  orbit.update()
  const size =
    width >= 620
      ? width * 0.66
      : view === 'player'
        ? 800
        : view === 'wide'
          ? 680
          : view === 'strum'
            ? 250
            : 175
  light.position.copy(center).add(V(-170, 590, -310))
  light.target.position.copy(center)
  Object.assign(light.shadow.camera, {
    left: -size,
    right: size,
    top: size,
    bottom: -size,
    near: 1,
    far: 1400,
  })
  light.shadow.camera.updateProjectionMatrix()
  frame(time)
}
function resize() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (inst) shot()
}
let settle
function toggleLift() {
  lifted = !lifted
  settle = undefined
  if (lifted) inst.pose('fret', 'ring', { lift: 8 })
  else if (playing && time <= 2840) inst.release('fret', 'ring', 160)
  else settle = { model: inst, start: performance.now() }
  $('#lift').textContent = lifted ? 'Release finger' : 'Lift ring finger'
  draw()
}
async function choose(kind) {
  if (pending) return
  pending = true
  try {
    $('#loading').hidden = false
    if (!models.has(kind)) {
      const model = await createInstrument({
        model: kind,
        initial: {
          hands: 'both',
          quality: 'studio',
          rig: { body: { visible: true, follow: 1 } },
        },
      })
      await model.prepareQuality()

      models.set(kind, model)
    }
    if (lifted) {
      lifted = false
      $('#lift').textContent = 'Lift ring finger'
      inst.release('fret', 'ring', 0)
    }
    if (settle) settle.model.release('fret', 'ring', 0)
    settle = undefined
    inst?.root.removeFromParent()
    active = kind
    inst = models.get(kind)
    piece = compile(inst, request)
    scene.add(inst.root)
    select('model', kind)
    shot()
    $('#loading').hidden = true
  } catch (error) {
    $('#loading').textContent =
      'Instrument could not load. Refresh this page to retry.'
    throw error
  } finally {
    pending = false
  }
}
let last
function toggle(on) {
  playing = on
  $('#play').innerHTML = playing ? 'Ⅱ &nbsp; Pause' : '▶ &nbsp; Play'
  last = performance.now()
}
function tick(now) {
  if (settle && !pending) {
    const amount = Math.max(0, Math.min(1, (now - settle.start) / 160))
    if (amount < 1)
      settle.model.pose('fret', 'ring', {
        lift: 8 * (1 - amount * amount * (3 - 2 * amount)),
      })
    else {
      settle.model.release('fret', 'ring', 0)
      settle = undefined
    }
    draw()
  }
  if (playing && !pending)
    frame((time + Math.max(0, now - last) * speed) % 3000)
  last = now
  requestAnimationFrame(tick)
}
$('#request').value = request
$('#compose').onsubmit = (e) => {
  e.preventDefault()
  try {
    run($('#request').value)
    toggle(true)
  } catch (error) {
    $('#request').setCustomValidity(error.message)
    $('#request').reportValidity()
  }
}
$('#request').oninput = () => $('#request').setCustomValidity('')
$('#example').onchange = (e) => {
  if (e.target.value !== '') run(requests[+e.target.value])
  e.target.value = ''
}
$('#angle').onchange = (e) => {
  if (e.target.value) shot(e.target.value)
}
resize()
orbit.addEventListener('change', draw)
window.addEventListener('resize', resize)
await choose('electric')
$('#backend').textContent = renderer.backend.isWebGPUBackend
  ? 'Three.js · WebGPU'
  : 'Three.js · WebGL 2'
bind('model', choose)
bind('view', shot)
bind('speed', (value) => (speed = +value))
bind('jump', (value) => {
  toggle(false)
  frame(+value)
})
$('#scrub').oninput = (e) => {
  toggle(false)
  frame(+e.target.value)
}
$('#play').onclick = () => toggle(!playing)
$('#lift').onclick = toggleLift
$('#reset').onclick = () => shot()
window.study = {
  run,
  requests,
  choose,
  shot,
  frame,
  scene,
  models,
  camera,
  light,
  renderer,
  get instrument() {
    return inst
  },
}
requestAnimationFrame(tick)
