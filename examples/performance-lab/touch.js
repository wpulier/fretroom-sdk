import * as T from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { createInstrument, softShadow } from '@fretroom/guitar/three'
import { studies } from './takes.js'
const $ = (id) => document.getElementById(id)
const params = new URLSearchParams(location.search)
const canvas = document.querySelector('canvas')
const renderer = new T.WebGPURenderer({
  canvas,
  alpha: true,
  antialias: true,
  forceWebGL: params.has('gl'),
})
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFShadowMap
renderer.toneMapping = T.NeutralToneMapping
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(22, 2, 0.5, 6500)
const orbit = new OrbitControls(camera, canvas)
orbit.minDistance = 57
orbit.maxDistance = 5200
const key = new T.DirectionalLight(0xfff4e7, 2.78)
key.castShadow = true
key.shadow.mapSize.set(2048, 2048)
key.shadow.bias = -0.000032
key.shadow.normalBias = 0.3
key.shadow.radius = 5
key.shadow.filterNode = softShadow
const rim = new T.DirectionalLight(0xffe2ca, 1.52)
rim.position.set(80, -420, 220)
const fill = new T.DirectionalLight(0xe0ebff, 0.57)
fill.position.set(320, 470, -120)
scene.add(key, key.target, fill, rim)
const rig = new Map()
let guitar,
  take,
  frame,
  context,
  track,
  epoch = 0,
  generation = 0,
  active = false,
  at = 0,
  first = 0
let speed = 1,
  sound = false,
  choice = 0
const controls = ['gravity', 'mass', 'support', 'attack']
const settings = () => Object.fromEntries(controls.map((k) => [k, +$(k).value]))
const draw = () => {
  if (guitar) renderer.render(scene, camera)
}
const pos = (...v) => new T.Vector3(...v)
let customView = false,
  feedback
orbit.addEventListener('start', () => {
  customView = true
})
function restoreCamera() {
  const coords = params.get('pose')?.split(',').map(Number)
  if (
    coords?.length !== 6 ||
    !coords.every((x) => Number.isFinite(x) && Math.abs(x) < 20000)
  )
    return
  const eye = pos(...coords.slice(0, 3)),
    target = pos(...coords.slice(3))
  const distance = eye.distanceTo(target)
  if (
    distance < orbit.minDistance - 0.001 ||
    distance > orbit.maxDistance + 0.001
  )
    return
  camera.position.copy(eye)
  orbit.target.copy(target)
  customView = true
  orbit.update()
}
async function copyPose() {
  stop()
  // Only encode reproducible lab state. Never forward unrelated query
  // parameters, page fragments, a live audio session or a file path.
  const url = new URL(location.pathname, location.origin)
  const values = {
    study: choice,
    model: $('model').value,
    view: $('view').value,
    at,
    speed,
    fingering: $('fingering').value,
    ...settings(),
    pose: [...camera.position.toArray(), ...orbit.target.toArray()]
      .map((n) => n.toFixed(5))
      .join(','),
  }
  for (const [k, v] of Object.entries(values)) url.searchParams.set(k, v)
  if (params.has('gl')) url.searchParams.set('gl', '1')
  const btn = $('copy-pose')
  clearTimeout(feedback)
  try {
    await navigator.clipboard.writeText(url.href)
    btn.textContent = 'Copied'
  } catch {
    history.replaceState(null, '', url)
    btn.textContent = 'URL updated'
  }
  feedback = setTimeout(() => {
    btn.textContent = 'Copy pose link'
  }, 2200)
}
function shot() {
  customView = false
  if (!guitar) return
  const z = guitar.anchor(3, take.fret).z
  const pick = $('model').value === 'electric' ? 558 : 517
  const [target, dir, width, height, roll] = {
    hands: [[-14, 14, 353], [-0.2, 1, -0.13], 787, 352, -0.12],
    board: [[7, 12, z], [-0.45, 1, 0.28], 257, 156, 0],
    pad: [[4, 13, z - 6], [-0.64, 0.75, -0.53], 163, 119, 0.04],
    // A hybrid sweep opens the free fingers well past the treble edge.
    pick: [
      [0, 25, pick],
      [0.66, 0.45, -0.6],
      251,
      take.cues.some(
        (c) =>
          c.actions?.some((a) => a.player === 'pick') &&
          c.actions.some((a) => a.player && a.player !== 'pick'),
      )
        ? 243
        : 166,
      -0.035,
    ],
    wire: [[0, 18, pick], [0.54, 0.235, -0.87], 183, 108, 0.03],
    bridge: [[0, 19, pick], [0.38, 0.29, 0.87], 186, 125, 0.02],
    top: [[-16, 28, pick], [0, 1, 0], 232, 181, 0],
    arm: [[-75, -15, 374], [-0.12, 1, -0.15], 1055, 476, -0.16],
  }[$('view').value]
  const half = Math.max(width / camera.aspect, height) * 0.5
  const d = half / Math.tan((camera.fov * Math.PI) / 360)
  const center = pos(...target)
  camera.up.set(-1, 0, roll).normalize()
  camera.position.copy(center).addScaledVector(pos(...dir).normalize(), d)
  orbit.target.copy(center)
  orbit.update()
  key.position.copy(center).add(pos(-470, 520, 245))
  key.target.position.copy(center)
  // Include the off-axis cuff casting into the frame, also in macro views.
  const r = Math.max(width * 0.8 + 46, 720)
  Object.assign(key.shadow.camera, {
    left: -r,
    right: r,
    top: r,
    bottom: -r,
    near: 1,
    far: 1700,
  })
  key.shadow.camera.updateProjectionMatrix()
  draw()
}
function resize() {
  const { clientWidth: w, clientHeight: h } = canvas
  if (!(w && h)) return
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (customView) draw()
  else shot()
}
function seek(ms) {
  at = Math.min(take.duration - 1, Math.max(0, ms))
  frame = guitar.updateAt(at)
  const c = take.cues.findLast((c) => c.at <= at)
  const pad = frame.strings.find((r) => r.finger)
  $('seek').value = at
  $('time').textContent =
    (at / 1000).toFixed(2) + ' / ' + (take.duration / 1000).toFixed(2) + 's'
  $('caption').textContent = c.caption
  $('metrics').textContent =
    (pad
      ? pad.finger +
        ' · ' +
        pad.contact +
        ' · ' +
        pad.compression.toFixed(2) +
        ' mm'
      : 'open strings') +
    '  /  ' +
    frame.fret.supportTorque.toFixed(1) +
    ' N·m estimated load'
  draw()
  return frame
}
function stop() {
  ++generation
  active = false
  if ($('status').textContent === 'Preparing recordings…')
    $('status').textContent = ''
  $('play').textContent = 'Play'
  track?.destroy()
  track = undefined
}
function error(e) {
  stop()
  $('status').textContent = e.message
  console.error(e)
}
async function play() {
  stop()
  const token = generation
  const duration = take.duration / (1000 * speed)
  const start = at
  let next
  $('status').textContent = ''
  $('play').textContent = 'Pause'
  active = true
  const now = () => (sound ? context.currentTime : performance.now() / 1000)
  if (sound) {
    context ??= new AudioContext({ latencyHint: 'interactive' })
    await context.resume()
    if (generation !== token) return
    $('status').textContent = 'Preparing recordings…'
    let result
    try {
      result = await guitar.prepareAudio(context)
    } catch (e) {
      if (generation !== token) return
      throw e
    }
    if (generation !== token) {
      result.destroy()
      return
    }
    track = result
    $('status').textContent = ''
  }
  first = now() + (sound ? 0.08 : 0)
  track?.schedule(first, start, take.duration, speed)
  next = first + (take.duration - start) / (1000 * speed)
  function tick() {
    if (generation !== token) return
    const t = now()
    if (t + 0.22 >= next) {
      if (next < t) next += Math.ceil((t - next) / duration) * duration
      track?.schedule(next, 0, take.duration, speed)
      next += duration
    }
    seek((start + Math.max(0, t - first) * speed * 1000) % take.duration)
    requestAnimationFrame(tick)
  }
  tick()
}
function setup(i = choice, reset = true) {
  stop()
  choice = i
  take = studies(settings())[i]
  $('fingering').hidden = i !== 1 && i !== 5
  if (!$('fingering').hidden && $('fingering').value === 'auto')
    for (const c of take.cues) if (c.set?.frets) delete c.set.fingers
  guitar.program(take.cues)
  $('note').textContent = take.note
  $('seek').max = take.duration - 1
  for (const [k, b] of [...$('studies').children].entries())
    b.setAttribute('aria-pressed', k === i)
  if (reset) $('view').value = take.view
  $('compare').hidden = choice !== 0
  seek(reset ? 0 : at)
  if (reset) shot()
}
async function choose() {
  stop()
  const id = ++epoch
  const model = $('model').value
  $('status').textContent = 'Preparing the ' + model + ' guitar…'
  if (!rig.has(model))
    rig.set(
      model,
      (async () => {
        const instrument = await createInstrument({
          model,
          initial: { hands: 'both', quality: 'studio' },
        })
        await instrument.prepareQuality()
        return instrument
      })(),
    )
  const instance = await rig.get(model)
  if (id !== epoch) return
  guitar?.root.removeFromParent()
  guitar = instance
  scene.add(guitar.root)
  setup(choice, !take)
  shot()
  $('status').textContent = ''
}
async function init() {
  await renderer.init()
  const env = await new HDRLoader().loadAsync('./sdk/studio.hdr')
  env.mapping = T.EquirectangularReflectionMapping
  scene.environment = env
  scene.environmentIntensity = 0.36
  scene.environmentRotation.y = 1.36
  $('device').textContent = renderer.backend.isWebGPUBackend
    ? 'WebGPU'
    : 'WebGL 2'
  for (const k of controls)
    if (params.has(k) && Number.isFinite(+params.get(k)))
      $(k).value = params.get(k)
  if (
    [...$('speed').options].some(
      (option) => option.value === params.get('speed'),
    )
  ) {
    $('speed').value = params.get('speed')
    speed = +$('speed').value
  }
  if (params.get('fingering') === 'written') $('fingering').value = 'written'
  $('fingering').onchange = () => setup(choice, false)
  if (params.get('model') === 'acoustic') $('model').value = 'acoustic'
  const selected = Number(params.get('study'))
  if (
    Number.isInteger(selected) &&
    selected >= 0 &&
    selected < studies().length
  )
    choice = selected
  resize()
  await choose()
  studies().forEach((s, i) => {
    const b = document.createElement('button')
    b.textContent = s.title
    b.setAttribute('aria-pressed', i === choice)
    b.onclick = () => setup(i)
    $('studies').append(b)
  })
  if (
    [...$('view').options].some((option) => option.value === params.get('view'))
  )
    $('view').value = params.get('view')
  shot()
  restoreCamera()
  $('copy-pose').onclick = copyPose
  seek(
    params.has('at') && Number.isFinite(+params.get('at'))
      ? +params.get('at')
      : choice === 0
        ? 3120
        : 0,
  )
  orbit.addEventListener('change', draw)
  new ResizeObserver(resize).observe($('scene'))
  $('play').onclick = () => (active ? stop() : play().catch(error))
  $('compare').onclick = (event) => {
    if (!event.target.dataset.ms) return
    stop()
    seek(+event.target.dataset.ms)
    if (sound) play().catch(error)
  }
  $('audio').onclick = () => {
    sound = !sound
    $('audio').textContent = sound ? 'Sound on' : 'Sound off'
    $('audio').setAttribute('aria-pressed', sound)
    if (active) play().catch(error)
  }
  $('view').onchange = $('reset').onclick = shot
  $('model').onchange = () => choose().catch(error)
  $('speed').onchange = () => {
    speed = +$('speed').value
    if (active) play().catch(error)
  }
  for (const [name, delta] of [
    ['back', -1],
    ['forward', 1],
  ]) {
    $(name).onclick = () => {
      stop()
      seek(at + (delta * 1000) / 60)
    }
  }
  $('seek').oninput = (e) => {
    stop()
    seek(+e.target.value)
  }
  for (const k of controls) {
    const el = $(k)
    const show = () =>
      (el.nextElementSibling.textContent = (+el.value).toFixed(2))
    show()
    let resume = false
    el.oninput = () => {
      resume ||= active
      show()
      setup(choice, false)
    }
    el.onchange = () => {
      if (resume) play().catch(error)
      resume = false
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.study = {
    get guitar() {
      return guitar
    },
    get frame() {
      return frame
    },
    get take() {
      return take
    },
    get time() {
      return at
    },
    setup,
    seek,
    stop,
    camera,
  }
}
init().catch(error)
