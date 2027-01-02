import {
  smooth,
  stringsAt,
  type Playing,
  type PerformanceFrame,
  type Motion,
} from './performance.ts'
import { askCompute, prepareCompute, stopCompute } from './hands/compute.ts'
import { groundwork, Hands, paints, perform, settle } from './hands.ts'
import type { Finger } from './program.ts'
import { studioFinish } from './finish'
import { neckLight } from './neckLight'
import { softboxShadow } from './soft-shadow.ts'
import { stringBlur } from './string-blur.ts'
import { layString, stringMesh } from './string-mesh.ts'
import { drawLead, leads } from './wire.ts'
import { pass, mrt, output, velocity } from 'three/tsl'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import * as T from 'three/webgpu'
import { Pace } from './pace.ts'
import { again } from './again.ts'
import { Badges } from './badges.ts'
import {
  amount,
  leisure,
  nextPicture,
  pause,
  pipelinesAhead,
  type Ahead,
  type Work,
} from './ahead.ts'
import { turn } from './turns.ts'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import {
  distance,
  type Point,
  type Spec,
  type Spot,
  type Kind,
} from './music.ts'

export const V = (p: Point) => new T.Vector3(...p)
// The grips that the hand is between, and the arm at its own pace.
const between = ({ palm = [], arm = [] }: FrameOptions) => [...palm, ...arm]
import type { FrameOptions, Edits, Layer, Style } from './board-types.ts'
export type {
  FrameOptions,
  Edits,
  Layer,
  Style,
  Motion,
} from './board-types.ts'
type Component = {
  object: T.Mesh
  original: T.MeshStandardMaterial
  pos: T.Vector3
  q: T.Quaternion
}
type Rig = {
  spec: Spec
  detail?: {
    out: Set<string>
    group: T.Group
    parts: Spec['parts']
    components: Map<string, Component>
  }
  illumination: ReturnType<typeof neckLight>
  model: T.Group
  components: Map<string, Component>
  /** Parts that throw no shadow anybody sees while hands play. */
  low: T.Mesh[]
  blurs: Map<number, ReturnType<typeof stringBlur>>
}
type Cam = T.OrthographicCamera | T.PerspectiveCamera
function shown(top: T.Object3D, anyway = false) {
  const meshes: T.Mesh[] = []
  const was = top.visible
  if (anyway) top.visible = true
  top.traverseVisible((o) => {
    if ((o as T.Mesh).isMesh) meshes.push(o as T.Mesh)
  })
  top.visible = was
  return meshes
}
/** The soft bands of the strings that are not ringing. */
const unheard = ({ blurs, components }: Rig) =>
  [...blurs]
    .filter(
      ([s, { mesh }]) =>
        !mesh.visible && components.get('string.' + s)!.object.visible,
    )
    .map(([, { mesh }]) => mesh)
const PI = Math.PI
const shadowFrames = 12
// The neck draws the shadows of its own frets and strings by itself while hands
// play. The other parts lie flush with a surface, inside the body or behind it,
// or they are the slots of screws and the ridges of knobs.
const lying =
  /^(fret|rosette|interior|brace|back\.(seam|panel|slot)|panel|joint|(volume|tone\.\d+)\.(dial|stamp|flute|gold|indicator))|\.cut\d*$/
// The binding was modelled flush with the ribs, where both would show through
// each other. It stands out from the wood by a coat of lacquer.
function proud(g: T.BufferGeometry) {
  const { position: p, normal } = g.attributes
  const at = new T.Vector3(),
    out = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    at.fromBufferAttribute(p, i)
    at.addScaledVector(out.fromBufferAttribute(normal, i), 0.00018)
    p.setXYZ(i, ...at.toArray())
  }
  p.needsUpdate = true
}
// The back strip has a bevel only hundredths of a millimetre wide. When
// viewed edge on, triangles spanning its full length can write incorrect
// depth through the soundboard. Repeat the straight extrusion in shorter
// spans at load time, keeping both end caps and the original normals.
function divideTrim(g: T.BufferGeometry) {
  const { position, normal } = g.attributes
  const index = g.getIndex()!
  const vertices: number[] = [],
    normals: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    const z = face.map((j) => position.getZ(j))
    const start = Math.min(...z),
      length = Math.max(...z) - start
    const spans = Math.max(1, Math.ceil(length / 0.016))
    for (let part = 0; part < spans; part++) {
      for (const j of face) {
        const along = start + (part * length + position.getZ(j) - start) / spans
        vertices.push(position.getX(j), position.getY(j), along)
        normals.push(normal.getX(j), normal.getY(j), normal.getZ(j))
      }
    }
  }
  g.setIndex(null)
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
}
// Whether a part stays in a picture without some of its layers. What ties the strings to
// the wood needs both, and the nut is also the first line of a bare diagram.
function stays(id: string, without: Layer[] = []) {
  if (!without.length) return true
  const on = (layer: Layer) => !without.includes(layer)
  if (id.startsWith('string.')) return on('strings')
  if (id.startsWith('fret.')) return on('frets')
  if (id === 'nut') return on('frets') || on('guitar')
  return (
    on('guitar') && (on('strings') || !/^(leader|afterlength|wind)\./.test(id))
  )
}
export function project(cam: Cam, p: Point, w: number, h: number) {
  const v = V(p).project(cam)
  return [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2]
}
function cameraTarget(o: FrameOptions) {
  if (o.whole) return new T.Vector3(0, 0, 328)
  if (o.target) return V(o.target)
  const [lo, hi] = o.range
  const center =
    (distance(o.spec.scale, lo - 1) + distance(o.spec.scale, hi)) / 2
  return new T.Vector3(0, 0, center)
}
export function frame(o: FrameOptions, w: number, h: number): Cam {
  const [lo, hi] = o.range
  const a = distance(o.spec.scale, lo - 1),
    b = distance(o.spec.scale, hi)
  const length = (b - a) * 1.085
  const target = cameraTarget(o)
  let size =
    Math.max(
      o.horizontal ? (length * h) / w : length,
      o.horizontal ? 81 : (80 * h) / w,
    ) / (o.zoom || 1)
  if (o.ref) {
    if (!o.whole && !o.target)
      target.z =
        o.ref === 'angle'
          ? distance(o.spec.scale, 5)
          : o.ref === '12'
            ? (distance(o.spec.scale, 11) + distance(o.spec.scale, 15)) / 2
            : (distance(o.spec.scale, 3) + distance(o.spec.scale, 6)) / 2
    size = o.ref === 'angle' ? 92 : o.ref === '12' ? 104 : 112
  }
  if (o.whole)
    size =
      Math.max(
        o.horizontal ? (1100 * h) / w : 1100,
        o.horizontal ? 428 : (428 * h) / w,
      ) / (o.zoom || 1)
  if (o.gallery) size = o.gallery.span
  const up = o.horizontal ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 0, -1)
  let cam: Cam
  if (o.orbit) {
    const [az, el] = o.orbit
    const angle = o.gallery ? 23 : 36
    const away = size / 2 / Math.tan((PI * angle) / 360)
    // From far away a near plane this close leaves too little depth to tell a
    // pickguard from the body under it.
    const near = o.gallery ? 21 : Math.max(0.4, away / 100)
    cam = new T.PerspectiveCamera(angle, w / h, near, 9000)
    const dir = new T.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.cos(az) * Math.cos(el),
      Math.sin(el),
    )
    cam.position.copy(target).addScaledVector(dir, away)
    up.applyAxisAngle(new T.Vector3(1, 0, 0), el).applyAxisAngle(
      new T.Vector3(0, 0, 1),
      -az,
    )
  } else {
    cam = new T.OrthographicCamera(
      (-size * w) / h / 2,
      (size * w) / h / 2,
      size / 2,
      -size / 2,
      0.1,
      2600,
    )
    cam.position
      .copy(target)
      .add(
        o.ref === 'angle'
          ? new T.Vector3(112, 147, 89)
          : new T.Vector3(0, 240, 0),
      )
  }
  cam.up.copy(o.ref === 'angle' ? new T.Vector3(0, 1, 0) : up)
  const roll = o.gallery?.roll ?? o.roll
  if (roll)
    cam.up.applyAxisAngle(cam.position.clone().sub(target).normalize(), roll)
  cam.lookAt(target)
  cam.updateMatrixWorld()
  return cam
}
export class Studio {
  constructor(
    private assets = '',
    private args = new URLSearchParams(),
  ) {
    this.temporal = args.has('traa')
  }
  private light = new T.DirectionalLight(0xfff8ed, 1.32)
  readonly root = new T.Group()
  private softbox = softboxShadow(this.light, this.root)
  private contacts: T.Texture[] = []
  private hands?: Hands
  afterRender(renderer: T.WebGPURenderer) {
    if (this.hands?.visible) this.lend(renderer)
  }
  /** Lets the graphics chip paint the skin from now on. */
  private lend(renderer = this.renderer) {
    if (!this.compute || !renderer || !this.hands) return
    prepareCompute(this.hands.right, renderer)
    prepareCompute(this.hands.left, renderer)
  }
  private closed = false
  private models = new Map<Kind, Promise<void>>()
  private pace = new Pace()
  // How long our own work on the last picture took.
  private spent = 0
  private copyTime = 0
  private shadows = true
  private mapSteps = shadowFrames
  // Whether anything has moved since the shadow map was drawn, and where the
  // lamp stood then.
  private moved = true
  private lamp = ''
  adaptive = false
  reusePose = true
  compute = false
  /** Make pipelines in the background and keep the last picture meanwhile. */
  background = false
  /** The background work is done and the next picture can be drawn. */
  awake = () => {}
  private ahead?: Ahead
  private busy = false
  private rest?: ReturnType<typeof setTimeout>
  // Whether the shadow map is lent to what is being made at rest.
  private tidying = false
  private handsMade = false
  // The guitar is shown first, while the hands are still being made.
  private bare = false
  private seen = new Set<string>()
  get reducedDetail() {
    return this.pace.level > 0
  }
  private pending = new Map<Kind, Promise<void>>()
  /** Files of the finer guitar, asked for along with those of the plain one. */
  private early = new Map<Kind, ReturnType<Studio['fetchGallery']>>()
  private fetchGallery(kind: Kind) {
    const url = this.assets + '/models/' + kind + '-studio'
    return Promise.all([
      again(() => new GLTFLoader().loadAsync(url + '.glb')),
      again(() => fetch(url + '.json').then((r) => r.json())),
      again(() =>
        new T.TextureLoader().loadAsync(
          this.assets + '/models/' + kind + '-contact.png',
        ),
      ),
    ])
  }
  async loadGallery(kind: Kind) {
    const rig = this.rigs.get(kind)
    if (!rig) throw Error('3D rendering unavailable')
    if (rig.detail) return
    if (this.pending.has(kind)) return this.pending.get(kind)
    const job = (async () => {
      const files = this.early.get(kind) ?? this.fetchGallery(kind)
      this.early.delete(kind)
      const [asset, manifest, visibility] = await files
      const group = asset.scene
      if (!this.rigs.has(kind)) {
        visibility.dispose()
        group.traverse((node) => {
          const m = node as T.Mesh
          if (!m.isMesh) return
          m.geometry.dispose()
          for (const mat of [m.material].flat()) {
            for (const value of Object.values(mat))
              if (value instanceof T.Texture) value.dispose()
            mat.dispose()
          }
        })
        return
      }
      const components = new Map<string, Component>()
      const seen = new Set<string>()
      visibility.flipY = false
      this.contacts.push(visibility)
      const { picking, calm, room } = rig.illumination
      const finish = studioFinish(
        kind,
        visibility,
        this.root,
        picking,
        calm,
        room,
      )
      group.traverse((node) => {
        if (!(node as T.Mesh).isMesh) return
        const id = node.userData.part
        if (seen.has(id) || !manifest.parts[id])
          throw Error('Unregistered part ' + id)
        seen.add(id)
        const mesh = node as T.Mesh
        if (id.startsWith('edge.')) proud(mesh.geometry)
        if (id === 'back.seam') divideTrim(mesh.geometry)
        mesh.material = finish.material(
          id,
          mesh.material as T.MeshStandardMaterial,
        )
        if (leads.test(id)) drawLead(mesh)
        components.set(id, {
          object: mesh,
          original: mesh.material as T.MeshStandardMaterial,
          pos: mesh.position.clone(),
          q: mesh.quaternion.clone(),
        })
        node.castShadow = true
        node.receiveShadow = true
        if (lying.test(id)) rig.low.push(mesh)
      })
      if (seen.size !== Object.keys(manifest.parts).length)
        throw Error('Incomplete studio export')
      group.visible = false
      rig.detail = {
        out: new Set(manifest.replace),
        group,
        parts: manifest.parts,
        components,
      }
      rig.model.add(group)
    })()
    this.pending.set(kind, job)
    try {
      await job
    } finally {
      this.pending.delete(kind)
    }
  }
  private setLights(o: FrameOptions) {
    const key = this.light
    const performing =
      !o.gallery &&
      (o.lighting === 'player' || (!!o.hands && o.hands !== 'off'))
    this.scene.environmentIntensity = performing ? 0.36 : 0.81
    key.intensity = performing ? 4.2 : 1.32
    const spec = o.gallery
    const focus = spec
      ? cameraTarget(o)
      : performing && o.target
        ? V(o.target)
        : new T.Vector3(0, 0, 205)
    const span = spec ? Math.min(680, Math.max(135, spec.span * 1.36)) : 0
    const s = spec?.light ?? o.light ?? 0
    this.scene.environmentRotation.y = PI / 2 + 0.84 * s
    if (spec) {
      // Traverse obliquely, at constant distance from this camera's target.
      // Keep the studio fixed for normal inspection. As the instrument turns
      // completely over, bring the same key around to reveal the rear grain.
      const az = o.orbit?.[0] ?? 0
      const yaw = Math.atan2(Math.sin(az), Math.cos(az))
      const follow =
        -Math.sign(yaw) * PI * T.MathUtils.smoothstep(Math.abs(yaw), 0.89, 2.8)
      key.position
        .set(-0.56 + 0.87 * s, 1, -0.334 + 1.42 * s)
        .applyAxisAngle(new T.Vector3(0, 0, 1), follow)
        .setLength(1350)
        .add(focus)
    } else {
      // A guitar is played upright, so a lamp above and before the player stands
      // to the bass side. Over the shoulder of the picking arm it throws the
      // shadows of the fingers toward the nut, onto wood that both views show.
      if (performing) key.position.set(-447 + 357 * s, 410, 117 + 582 * s)
      else key.position.set(-280 + 357 * s, 410, -135 + 582 * s)
      if (s || performing) key.position.setLength(515)
      key.position.add(focus)
    }
    for (const part of this.active!.low) part.castShadow = !performing
    this.active!.illumination.direction(
      key.position.clone().sub(focus),
      performing,
      this.mapSteps / shadowFrames,
    )
    key.shadow.intensity = (spec ? 0.78 : 0.92) * (this.mapSteps / shadowFrames)
    key.target.position.copy(focus)
    // The light looks down past the picking arm, which lies on its right.
    Object.assign(key.shadow.camera, {
      left: -(span || 215),
      right: span || 330,
      top: span || 245,
      bottom: -(span || 245),
      far: spec ? 2350 : 890,
    })
    key.shadow.camera.updateProjectionMatrix()
    const lamp = [
      ...key.position,
      ...focus,
      span,
      this.shadows,
      this.mapSteps < shadowFrames,
    ].join()
    if (lamp !== this.lamp) this.moved = true
    this.lamp = lamp
    key.shadow.normalBias = spec ? Math.max(0.145, span * 0.0014) : 0.3
    key.shadow.bias = spec ? -0.000082 : -0.000018
    key.shadow.radius = spec ? 2 : 4
    // Turning the shadow map off would build every material again. Without
    // strength and without its own pass a shadow costs next to nothing.
    key.shadow.autoUpdate = this.shadows
    if (!this.shadows) key.shadow.intensity = 0
    this.softbox.follow(
      key.position.clone().sub(focus),
      key.shadow.camera,
      performing,
    )
  }
  dispose() {
    this.closed = true
    if (this.fade) cancelAnimationFrame(this.fade)
    clearTimeout(this.rest)
    this.cache.clear()
    const materials = new Set<T.Material>(),
      textures = new Set<T.Texture>(this.contacts)
    for (const rig of this.rigs.values()) {
      rig.illumination.dispose()
      rig.model.traverse((obj) => {
        const m = obj as T.Mesh
        if (!m.isMesh) return
        m.geometry.dispose()
        for (const mat of [m.material].flat()) materials.add(mat)
      })
      for (const c of rig.components.values()) materials.add(c.original)
      if (rig.detail)
        for (const c of rig.detail.components.values())
          materials.add(c.original)
    }
    this.hands?.dispose()
    this.badges?.dispose()
    this.rigs.clear()
    this.root.removeFromParent()
    this.root.clear()
    this.scene.clear()
    for (const mat of materials) {
      for (const value of Object.values(mat))
        if (value instanceof T.Texture) textures.add(value)
      mat.dispose()
    }
    for (const tex of textures) tex.dispose()
    this.scene.environment?.dispose()
    this.light.shadow.dispose()
    this.softbox.dispose()
    this.clearTemporal()
    const gpu = this.renderer,
      job = this.ahead?.idle()
    if (job) void job.then(() => gpu?.dispose())
    else gpu?.dispose()
    this.renderer = undefined
    this.active = undefined
  }
  scene = new T.Scene()
  renderer?: T.WebGPURenderer
  rigs = new Map<Kind, Rig>()
  backend = '2D'
  active?: Rig
  cache = new Map<string, HTMLCanvasElement>()
  temporal: boolean
  failure = () => {}
  private history?: ReturnType<Studio['temporalPipeline']>
  private clearTemporal() {
    this.history?.dispose()
    this.history = undefined
  }
  /**
   * Makes the hands, has the driver work on their programs as soon as the room
   * they stand in is `lit`, and puts them into the first hold.
   */
  private async warmUp(o: FrameOptions, lit: Promise<unknown>) {
    const ahead = this.ahead
    const ask = () => {
      const cam = frame(o, 4, 3)
      const alive = () => !this.closed && this.ahead === ahead
      // Without them the first picture asks again, and says what is wrong.
      ahead
        ?.make(ahead.lacking(this.crew(o), cam), cam, alive)
        .ready.catch(() => {})
    }
    const skins = this.each(o).map(
      (hands) => () =>
        void this.play({ ...o, hands }, this.performanceStrings(o)),
    )
    const go = async (steps: Iterable<() => void>) => {
      for (const step of steps) {
        await leisure()
        if (this.closed || this.busy || this.handsMade) return false
        step()
      }
      return true
    }
    try {
      if (!(await go(this.seating(o)))) return
      await lit
      if ((await go([ask, ...paints])) && (await go(this.holds(o))))
        await go(skins)
    } catch {
      // The first hand runs into the same trouble and reports it.
    }
  }
  async init(specs: Spec[], allow2D = false, opening?: FrameOptions) {
    if (this.args.has('flat')) return
    // A software WebGPU adapter can initialize successfully and still lose
    // its device on the first pipeline. Prefer WebGL 2 in that case, before
    // creating any render targets. Hardware adapters keep the normal path.
    let forceWebGL = this.args.has('gl')
    if (!forceWebGL && typeof navigator !== 'undefined' && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter()
        forceWebGL = adapter?.info?.isFallbackAdapter === true
      } catch {
        forceWebGL = true
      }
    }
    let gpu: T.WebGPURenderer
    try {
      gpu = new T.WebGPURenderer({
        alpha: true,
        antialias: !this.temporal,
        forceWebGL,
        samples: this.temporal ? 0 : 4,
      })
      await gpu.init()
    } catch (err) {
      // A device may advertise WebGPU yet also deny a WebGL2 context.
      // Only renderer setup can fall back. Keep asset failures actionable.
      if (!allow2D) throw err
      return
    }
    this.renderer = gpu
    gpu.onDeviceLost = () => {
      if (this.hands) {
        stopCompute(this.hands.right)
        stopCompute(this.hands.left)
      }
      this.renderer = undefined
      this.backend = '2D'
      this.cache.clear()
      this.failure()
    }
    this.backend = (gpu.backend as any).isWebGPUBackend ? 'WebGPU' : 'WebGL 2'
    gpu.toneMapping = T.NeutralToneMapping
    gpu.setClearColor(0x000000, 0)
    const key = this.light
    key.position.set(-280, 410, 70)
    key.target.position.set(0, 0, 205)
    key.shadow.mapSize.set(2048, 2048)
    Object.assign(key.shadow.camera, {
      left: -215,
      right: 330,
      top: 245,
      bottom: -245,
      near: 50,
      far: 890,
    })
    key.shadow.normalBias = 0.3
    key.shadow.bias = -0.000018
    key.shadow.radius = 4
    ;(key.shadow as { filterNode?: unknown }).filterNode = this.softbox.filter
    key.castShadow = true
    gpu.shadowMap.enabled = true
    this.scene.add(key, key.target, this.root)
    const lit = new HDRLoader()
      .loadAsync(this.assets + '/studio.hdr')
      .then((hdr) => {
        if (this.closed) return hdr.dispose()
        hdr.mapping = T.EquirectangularReflectionMapping
        this.scene.environment = hdr
        this.scene.environmentIntensity = 0.81
        this.scene.environmentRotation.y = PI / 2
      })
    if (this.background && !this.temporal)
      this.ahead = pipelinesAhead(gpu, this.scene, () => {
        this.moved = true
      })
    // Loading a guitar is mostly waiting, which is time enough for this.
    if (opening && this.background) {
      if (opening.hands && opening.hands !== 'off') {
        askCompute(gpu)
        void this.warmUp(opening, lit)
      }
      if (opening.detailed) {
        const { id } = opening.spec
        const files = this.fetchGallery(id)
        this.early.set(id, files)
        // Whoever needs them hears of it.
        files.catch(() => {})
      }
    }
    const loaded = await Promise.allSettled([lit, this.loadModels(specs)])
    for (const part of loaded) if (part.status === 'rejected') throw part.reason
  }
  // Whoever comes into the picture or leaves it does so over a few pictures, as long
  // as the camera stands still. Until then the last picture without them lies under it.
  private last?: { cast: string; lens: number[] }
  private under?: HTMLCanvasElement
  private fade = 0
  private changed?: number
  // A paused layer toggle only needs two renders. Composite the remaining
  // frames from the two pictures instead of re-posing both hands and
  // submitting every mesh again. A fresh draw always takes precedence.
  private dissolve(ctx: CanvasRenderingContext2D, over: HTMLCanvasElement) {
    const under = this.under!
    const { width, height } = over
    let progress = 0
    const paint = () => {
      this.fade = 0
      if (this.closed || this.changed === undefined) return
      // A deferred GPU copy can stall the first frame. Still give the
      // eye two intermediate pictures when the canvas becomes available.
      const t = Math.min(1, progress + 0.32, (performance.now() - this.changed + 16) / 240)
      progress = t
      ctx.clearRect(0, 0, width, height)
      ctx.save()
      if (t < 1) {
        const share = smooth(t)
        ctx.globalAlpha = 1 - share
        ctx.drawImage(under, 0, 0, width, height)
        ctx.globalAlpha = share
        ctx.globalCompositeOperation = 'lighter'
        this.fade = requestAnimationFrame(paint)
      } else this.changed = undefined
      ctx.drawImage(over, 0, 0)
      ctx.restore()
    }
    paint()
  }
  /** Whether somebody or something is still coming in or going out. */
  get entering() {
    return !!this.fade || (this.changed !== undefined && performance.now() - this.changed < 1000)
  }
  /** How much of the new picture shows over the last one, up to one. */
  private entrance(canvas: HTMLCanvasElement, o: FrameOptions, cam: Cam) {
    const cast = JSON.stringify([
        o.spec.id,
        !this.bare && o.hands,
        !this.bare && !!o.capo,
        !!o.rig?.body?.visible,
        o.without,
        o.solo,
        !!o.badges,
      ]),
      // Millimeters, and everything else in thousandths.
      lens = [
        ...cam.position,
        ...[...cam.quaternion.toArray(), ...cam.projectionMatrix.elements].map(
          (v) => v * 1000,
        ),
      ]
    const now = performance.now(),
      { last } = this
    // A player who moves on takes the camera along by a hair.
    const still = last?.lens.every((v, i) => Math.abs(v - lens[i]) < 1.5)
    if (last && still && last.cast !== cast) {
      const under = (this.under ??= document.createElement('canvas'))
      under.width = canvas.width
      under.height = canvas.height
      under.getContext('2d')!.drawImage(canvas, 0, 0)
      this.changed = now
    }
    if (!still) this.changed = undefined
    this.last = { cast, lens }
    if (this.changed === undefined) return 1
    const share = (now - this.changed + 16) / 240
    if (share < 1) return smooth(share)
    this.changed = undefined
    return 1
  }
  // What decides which pipelines a picture needs, as far as the caller knows.
  private look(o: FrameOptions) {
    return JSON.stringify([
      o.spec.id,
      !!(o.gallery || o.detailed) && !!this.rigs.get(o.spec.id)?.detail,
      !!o.gallery,
      o.hands ?? 'off',
      !!o.capo,
      !!o.rig?.body?.visible,
      !!(o.badges?.length || o.bars?.length),
      o.solo,
      !!o.orbit,
      o.edits,
    ])
  }
  // The driver takes a while over the finer parts of a guitar. The picture goes on
  // without any of them until all are there, in and out of view.
  private finer?: string
  private plain = (o: FrameOptions) => ({ ...o, detailed: false })
  /** Whether a picture like this one has been drawn with nothing left out. */
  shows(o: FrameOptions) {
    return !this.ahead || this.seen.has(this.look(o))
  }
  // Every mesh the picture shows, and those that come and go while it plays:
  // the soft bands of ringing strings, and the pick.
  private *cast(): Generator<T.Mesh> {
    yield* shown(this.root)
    yield* unheard(this.active!)
    if (this.hands?.visible && !this.hands.pick.visible) yield this.hands.pick
  }
  // What comes into the picture with a guitar that is not there yet.
  private *understudy(rig: Rig, o: FrameOptions): Generator<T.Mesh> {
    yield* shown(rig.model)
    yield* unheard(rig)
    const player = this.hands?.visible && this.hands.player(o)
    if (player) yield* shown(player, true)
  }
  private *crew(o: FrameOptions): Generator<T.Mesh> {
    const { left, right, pick, capo } = this.hands!
    const out = new Set<T.Object3D>(this.hands!.away)
    if (o.hands === 'pick') out.add(left)
    if (o.hands === 'fret') out.add(right).add(pick)
    if (!o.capo) out.add(capo)
    const meshes: T.Mesh[] = []
    for (const part of this.hands!.children)
      if (!out.has(part))
        part.traverse((x) => {
          if ((x as T.Mesh).isMesh) meshes.push(x as T.Mesh)
        })
    yield* meshes
  }
  private *seating(o: FrameOptions) {
    yield* groundwork
    yield () => {
      if (this.hands) return
      this.hands = new Hands()
      this.hands.visible = false
      this.root.add(this.hands)
    }
    yield () => {
      this.posed = undefined
      this.hands!.dress(o)
    }
  }
  // Each hand by itself.
  private each = ({ hands }: FrameOptions) =>
    hands === 'both' ? (['fret', 'pick'] as const) : [hands]
  /** How the hands are held, which is found out once and remembered. */
  private *holds(o: FrameOptions) {
    for (const hold of o.hands === 'pick' ? [] : between(o))
      for (let done = false; !done; )
        yield () => {
          done = settle(o, hold)
        }
    for (const hands of this.each(o))
      yield () => void this.performance({ ...o, hands })
  }
  private *rehearsal(o: FrameOptions) {
    yield* this.seating(o)
    yield* this.holds(o)
    // The picking hand is quick, and comes with the picture itself.
    yield () => {
      this.bare = false
      this.setPose({ ...o, hands: this.each(o)[0] })
    }
  }
  /** The players worked out so far, and whether one is being worked out now. */
  private known = new Set<string>()
  private practising = false
  private player = (o: FrameOptions, body = !!o.rig?.body?.visible) =>
    [o.spec.id, o.hands, body].join()
  // A lesson can seat a player whose hold, clothes and skin are all new, and another
  // song has holds of its own. Worked out in one picture they would hold up the
  // page, so each gets its own turn.
  private async practise(o: FrameOptions, steps: Iterable<() => void>) {
    this.practising = true
    try {
      for (const step of steps) {
        if (this.closed) return
        step()
        await turn()
      }
    } catch {
      // The picture itself runs into the same trouble and reports it.
    } finally {
      this.known.add(this.player(o))
      this.lastPoseKey = undefined
      this.practising = false
      this.awake()
    }
  }
  // Once the page has come to rest, what lies outside the picture is made. The
  // guitars nobody sees follow, so that one of them can take over at once.
  private later(o: FrameOptions, cam: Cam) {
    clearTimeout(this.rest)
    const rest = setTimeout(async () => {
      const ahead = this.ahead
      // Until the next picture.
      const quiet = () =>
        !this.closed && this.ahead === ahead && !this.busy && this.rest === rest
      if (!ahead || !quiet() || this.practising) return
      const make = async (meshes: () => Iterable<T.Mesh>) => {
        for (;;) {
          const { picture, shadow } = ahead.lacking(meshes(), cam)
          // The driver holds back the next picture until it is through.
          const next: Work = {
            picture: new Set([...picture].slice(0, 3)),
            shadow: new Set(picture.size ? [] : [...shadow].slice(0, 3)),
          }
          if (!amount(next)) return
          await ahead.make(next, cam, quiet).ready
          this.moved = true
          await leisure()
          if (!quiet()) return
        }
      }
      this.tidying = true
      try {
        await make(() => this.cast())
        // Labels, for when somebody switches them on.
        await make(() => shown(this.makeBadges(), true))
        for (const rig of this.rigs.values()) {
          if (rig === this.active || !quiet()) continue
          const next = { ...o, spec: rig.spec, edits: {} }
          this.arrange(rig, next)
          await make(() => this.understudy(rig, next))
        }
      } catch (error) {
        console.warn(error)
      } finally {
        this.tidying = false
      }
    }, 300)
    this.rest = rest
  }
  private async open(o: FrameOptions, cam: Cam, work: Work) {
    const ahead = this.ahead!
    const alive = () => !this.closed && this.ahead === ahead && !!this.renderer
    this.busy = true
    try {
      const first = ahead.make(work, cam, alive)
      let ready = false
      const shown = first.ready.then(() => {
        ready = true
        if (alive()) this.awake()
      })
      if (this.bare) {
        await first.built
        // On a later visit the driver knows the programs and answers at once. A
        // plain task lets the answer in, and the guitar shows before the hands.
        const show = async () => {
          await pause()
          if (!ready) return
          ready = false
          await nextPicture()
        }
        // A few milliseconds each, where one pose would take them all.
        const go = async (steps: Iterable<() => void>) => {
          for (const step of steps) {
            if (!alive()) return
            step()
            await show()
          }
        }
        await go(this.seating(o))
        if (!alive()) return
        // The driver can work on the skin while the hands find their hold.
        const skin = ahead.make(ahead.lacking(this.crew(o), cam), cam, alive)
        await skin.built
        // The buffers of the skin are there now, so the graphics chip can already
        // paint the first one.
        this.lend()
        await go(paints)
        await go(this.rehearsal(o))
        if (!alive()) return
        this.bare = false
        this.pose(o)
        await Promise.all([shown, skin.ready])
        if (!alive()) return
        const hands = ahead.lacking(this.cast(), cam)
        await ahead.make(ahead.inView(hands, cam, this.light), cam, alive).ready
        this.handsMade = true
        this.known.add(this.player(o))
      }
      await shown
    } catch (error) {
      // Leave it to the plain way, which reports what is wrong.
      console.warn(error)
      this.ahead = undefined
    } finally {
      this.busy = false
      this.finer = undefined
      this.moved = true
      this.pace.forget()
      this.awake()
    }
  }
  async loadModels(specs: Spec[]) {
    const loaded = await Promise.allSettled(
      specs.map((spec) => {
        if (this.rigs.has(spec.id)) return Promise.resolve()
        const pending = this.models.get(spec.id)
        if (pending) return pending
        const job = (async () => {
          const model = (
            await again(() =>
              new GLTFLoader().loadAsync(
                this.assets + '/models/' + spec.id + '.glb',
              ),
            )
          ).scene
          if (this.closed) {
            model.traverse((node) => {
              const mesh = node as T.Mesh
              if (!mesh.isMesh) return
              mesh.geometry.dispose()
              for (const m of [mesh.material].flat()) {
                for (const value of Object.values(m))
                  if (value instanceof T.Texture) value.dispose()
                m.dispose()
              }
            })
            throw Error('Guitar destroyed')
          }
          const components = new Map<string, Component>()
          const low: T.Mesh[] = []
          const illumination = neckLight(spec, this.root)
          model.scale.setScalar(1000)
          model.updateMatrixWorld(true)
          model.traverse((node) => {
            if (!(node as T.Mesh).isMesh) return
            const m = node as T.Mesh,
              id = String(node.userData.part)
            if (!spec.parts[id] || components.has(id))
              throw Error('Unknown or duplicate component ' + id)
            if (
              node
                .getWorldPosition(new T.Vector3())
                .distanceTo(V(spec.parts[id].pivot)) > 0.005
            )
              throw Error('Pivot ' + id)
            const original = m.material as T.MeshStandardMaterial
            m.material = illumination.finish(id, original)
            if (leads.test(id)) drawLead(m)
            m.receiveShadow = /^(board|body|neck|fret\.|string\.|nut)/.test(id)
            m.castShadow =
              id.startsWith('string.') ||
              id.startsWith('fret.') ||
              id === 'nut' ||
              id === 'board' ||
              id.startsWith('pickup.')
            if (m.castShadow && lying.test(id)) low.push(m)
            if (id.startsWith('string.')) {
              m.geometry = stringMesh()
              m.position.set(0, 0, 0)
              m.quaternion.identity()
              m.frustumCulled = false
              m.material.shadowSide = T.DoubleSide
              // The tube is wound inside out, so this is its near half.
              m.material.side = T.BackSide
              m.renderOrder = 0.5
              ;(m.material as T.MeshStandardMaterial).normalScale.set(
                0.18,
                0.18,
              )
            }
            components.set(id, {
              object: m,
              original,
              pos: m.position.clone(),
              q: m.quaternion.clone(),
            })
          })
          if (components.size !== Object.keys(spec.parts).length)
            throw Error('Incomplete ' + spec.id)
          const blurs = new Map<number, ReturnType<typeof stringBlur>>()
          for (const { string } of spec.paths) {
            const wire = components.get('string.' + string)!.object
            const blur = stringBlur(wire)
            wire.parent!.add(blur.mesh)
            blurs.set(string, blur)
          }
          this.rigs.set(spec.id, {
            spec,
            model,
            components,
            low,
            blurs,
            illumination,
          })
        })().finally(() => this.models.delete(spec.id))
        this.models.set(spec.id, job)
        return job
      }),
    )
    for (const item of loaded) if (item.status === 'rejected') throw item.reason
  }
  private performanceStrings(o: FrameOptions) {
    const { spec, edits = {} } = o
    const detail = this.rigs.get(spec.id)?.detail
    const pivot = V(
      (((o.detailed || o.gallery) && detail?.parts.bridge) || spec.parts.bridge)
        .pivot,
    )
    const angle = ((edits.bridge?.value ?? 0) * PI) / 180
    const saddles = spec.paths.map((p) => {
      const hi = V(p.saddle)
      hi.z += edits['saddle.' + p.string]?.value ?? 0
      return hi
        .sub(pivot)
        .applyAxisAngle(new T.Vector3(1, 0, 0), angle)
        .add(pivot)
        .toArray() as Point
    })
    const motions =
      o.motions ??
      o.notes.map((n) =>
        o.motion?.s === n.s ? o.motion : { s: n.s, fret: n.f, bend: 0 },
      )
    if (o.motion && !motions.some((m) => m.s === o.motion!.s))
      motions.push(o.motion)
    return stringsAt({ ...o, motions }, saddles)
  }
  performance(o: FrameOptions) {
    return perform(o, this.performanceStrings(o), o.hands).report
  }
  // The hands as they were last posed, and for which moment. A picture of the
  // guitar alone in between leaves them as they are.
  private posed?: { key?: string; frame: ReturnType<Hands['update']> }
  private play(
    o: FrameOptions,
    strings: Parameters<Hands['update']>[1],
    key?: string,
  ) {
    if (!key || this.posed?.key !== key) {
      this.posed = { key, frame: this.hands!.update(o, strings) }
      // The hands may be away from where the picture last had them.
      this.lastPoseKey = undefined
    }
    return this.posed!.frame
  }
  setPose(o: FrameOptions, key?: string): PerformanceFrame {
    const { spec, solo } = o
    const rig = this.rigs.get(spec.id)!
    if (rig !== this.active) {
      if (this.active) this.root.remove(this.active.model)
      this.active = rig
      this.root.add(rig.model)
    }
    this.setLights(o)
    if (
      !this.hands &&
      !this.bare &&
      (o.capo || (o.hands && o.hands !== 'off'))
    ) {
      this.hands = new Hands()
      this.root.add(this.hands)
    }
    if (this.hands) {
      this.hands.visible = !solo && !o.gallery && !this.bare
    }
    this.arrange(rig, o)
    const strings = this.performanceStrings(o)
    const pose = this.hands?.visible ? this.play(o, strings, key) : undefined
    rig.illumination.hands(pose, o.rig?.opacity)
    rig.illumination.frets(!o.without?.includes('frets'))
    for (const row of strings) {
      const s = row.string,
        p = spec.paths[6 - s]
      const m = rig.components.get('string.' + s)!.object
      rig.illumination.pose(
        6 - s,
        V(row.pad),
        V(row.wire),
        V(row.saddle),
        m.visible,
      )
      if (!m.visible) {
        const blur = rig.blurs.get(s)
        if (blur) blur.mesh.visible = false
        continue
      }
      rig.blurs
        .get(s)
        ?.update(row, p.radius, o.physics?.strings?.[s]?.polarization)
      layString(m.geometry, row, p.radius)
    }
    rig.model.updateMatrixWorld()
    return pose ?? { strings }
  }
  /** Puts the parts of a guitar where they belong and gives them their looks. */
  private arrange(rig: Rig, o: FrameOptions) {
    const { spec, edits = {}, relative, solo, without } = o
    const detail = rig.detail,
      studio = Boolean(detail && (o.gallery || o.detailed))
    if (detail) detail.group.visible = studio
    const angle = ((edits.bridge?.value || 0) * PI) / 180
    const pivot = V(
      studio && detail?.parts.bridge
        ? detail.parts.bridge.pivot
        : spec.parts.bridge.pivot,
    )
    const axis = new T.Vector3(1, 0, 0)
    const moveBridge = (p: T.Vector3) =>
      p.sub(pivot).applyAxisAngle(axis, angle).add(pivot)
    for (const [id, { object: m, original, pos, q }] of rig.components) {
      const style = edits[id],
        part = spec.parts[id]
      m.visible =
        !(studio && rig.detail?.out.has(id)) &&
        (!solo || id === solo) &&
        !style?.hidden &&
        stays(id, without) &&
        (!relative || !id.startsWith('inlay'))
      const mat = m.material as T.MeshStandardMaterial
      mat.color.copy(original.color)
      mat.emissive.copy(original.emissive)
      if (style?.tint) mat.color.set(style.tint)
      if (style?.lit) mat.emissive.setHex(0x0cbeb0).multiplyScalar(0.58)
      mat.roughness = style?.gloss ?? original.roughness
      const ghost = !!style?.ghost
      const clear = ghost || !!mat.userData.fine
      if (mat.transparent !== clear || mat.depthWrite === ghost) {
        mat.transparent = clear
        mat.depthWrite = !ghost
        mat.needsUpdate = true
      }
      mat.opacity = ghost ? 0.23 : 1
      m.position.copy(pos)
      m.quaternion.copy(q)
      if (part.axis) {
        const a = V(part.axis),
          value = style?.value ?? 0
        if (part.unit === 'mm') m.position.addScaledVector(a, value / 1000)
        else m.rotateOnWorldAxis(a, (value * PI) / 180)
      }
      if (id.startsWith('saddle.') && angle) {
        moveBridge(m.position.multiplyScalar(1000)).divideScalar(1000)
        m.rotateOnWorldAxis(axis, angle)
      }
    }
    if (studio && detail) {
      for (const [id, { object: m, pos, q, original }] of detail.components) {
        const parent =
          id.match(/^(volume|tone\.\d|pickup\.\d)\./)?.[1] ??
          (id === 'lever' ? 'selector' : id)
        const style = edits[id] ?? edits[parent]
        m.visible =
          (!solo || solo === id || solo === parent) &&
          !style?.hidden &&
          stays(id, without)
        m.position.copy(pos)
        m.quaternion.copy(q)
        if (style && m.material === original) m.material = original.clone()
        if (m.material !== original) {
          const mat = m.material as T.MeshStandardMaterial
          mat.color.copy(original.color)
          mat.emissive.copy(original.emissive)
          if (style?.tint) mat.color.set(style.tint)
          if (style?.lit) mat.emissive.setHex(0x0cbeb0).multiplyScalar(0.58)
          mat.roughness = style?.gloss ?? original.roughness
          const clear = !!style?.ghost || !!mat.userData.fine
          if (mat.transparent !== clear) {
            mat.transparent = clear
            mat.needsUpdate = true
          }
          mat.depthWrite = !style?.ghost
          mat.opacity = style?.ghost ? 0.23 : 1
        }
        const part = detail.parts[parent]
        const value = edits[parent]?.value ?? 0
        if (value && part?.axis) {
          const axis = V(part.axis)
          if (part.unit === 'mm') m.position.addScaledVector(axis, value / 1000)
          else {
            const pivot =
              parent === 'selector'
                ? new T.Vector3(0.076, -0.005, 0.568)
                : V(part.pivot).divideScalar(1000)
            m.position
              .sub(pivot)
              .applyAxisAngle(axis, (value * PI) / 180)
              .add(pivot)
            m.rotateOnWorldAxis(axis, (value * PI) / 180)
          }
        }
        if (angle && /^(arm\.|bridge\.|saddle\.|spring\.)/.test(id)) {
          moveBridge(m.position.multiplyScalar(1000)).divideScalar(1000)
          m.rotateOnWorldAxis(axis, angle)
        }
      }
    }
  }
  attachment(id: string, offset: Point): Point | null {
    const rig = this.active
    if (!rig) return null
    const mesh = (
      (rig.detail?.group.visible && rig.detail.components.get(id)) ||
      rig.components.get(id)
    )?.object
    if (!mesh?.visible) return null
    return mesh.localToWorld(V(offset).multiplyScalar(0.001)).toArray() as Point
  }
  pick(x: number, y: number, cam: Cam) {
    if (!this.active) return
    const ray = new T.Raycaster()
    ray.setFromCamera(new T.Vector2(x * 2 - 1, 1 - y * 2), cam)
    const result = ray.intersectObjects(
      [
        ...this.active.components.values(),
        ...(this.active.detail?.group.visible
          ? this.active.detail.components.values()
          : []),
      ]
        .map((c) => c.object)
        .filter((m) => m.visible),
      false,
    )[0]
    return result?.object.userData.part as string | undefined
  }
  private temporalPipeline(source: Cam) {
    // Jitter only the internal camera. Overlay projections must stay stable.
    const cam = source.clone()
    const p = pass(this.scene, cam)
    p.setMRT(mrt({ output, velocity }))
    const taa = traa(
      p.getTextureNode('output'),
      p.getTextureNode('depth'),
      p.getTextureNode('velocity'),
      cam,
    )
    const pipeline = new T.RenderPipeline(this.renderer!, taa)
    let previousCanvas: HTMLCanvasElement | undefined
    let previousView = ''
    return {
      type: cam.type,
      render(canvas: HTMLCanvasElement, next: Cam, view: string) {
        // TRAA restarts on resize. Force a fresh beauty buffer on a cut or
        // when sharing this renderer across canvases, even at the same size.
        const cut =
          previousCanvas !== canvas ||
          previousView !== view ||
          cam.quaternion.angleTo(next.quaternion) > Math.PI / 6 ||
          cam.position.distanceTo(next.position) > 80 ||
          Math.abs(
            Math.log(
              next.projectionMatrix.elements[5] /
                cam.projectionMatrix.elements[5],
            ),
          ) > 0.2
        if (
          previousCanvas &&
          cut &&
          'setSize' in taa &&
          typeof taa.setSize === 'function'
        )
          taa.setSize(1, 1)
        previousCanvas = canvas
        previousView = view
        if (
          cam instanceof T.PerspectiveCamera &&
          next instanceof T.PerspectiveCamera
        )
          cam.copy(next)
        if (
          cam instanceof T.OrthographicCamera &&
          next instanceof T.OrthographicCamera
        )
          cam.copy(next)
        pipeline.render()
      },
      dispose() {
        pipeline.dispose()
        taa.dispose()
        p.dispose()
      },
    }
  }
  private badges?: Badges
  private labelled = ''
  private label(o: FrameOptions) {
    const none = o.solo || o.gallery,
      { badges = [], bars = [] } = none ? {} : o
    if (!this.badges && !badges.length && !bars.length) return
    const key = JSON.stringify([badges, bars, o.through])
    if (key !== this.labelled) this.makeBadges().show(badges, bars, !!o.through)
    this.labelled = key
  }
  private makeBadges() {
    if (!this.badges) {
      this.badges = new Badges()
      this.badges.visible = false
      this.root.add(this.badges)
    }
    return this.badges
  }
  private lastPoseKey?: string
  private pose(o: FrameOptions) {
    // The gallery rotates its key light during an orbit. In ordinary views
    // moving the lens does not change any geometry. Include the live strokes
    // and the loaded detail revision so a paused view stays correct on seek.
    const {
      spec,
      orbit,
      zoom,
      roll,
      target,
      light,
      whole,
      horizontal,
      range,
      badges,
      bars,
      through,
      ...pose
    } = o
    const detailed =
      !!this.rigs.get(spec.id)?.detail && !!(o.gallery || o.detailed)
    const poseKey =
      o.gallery || !this.reusePose
        ? undefined
        : JSON.stringify([this.bare, spec.id, detailed, pose])
    if (!poseKey || this.lastPoseKey !== poseKey) {
      this.setPose(o, poseKey?.slice(poseKey.indexOf(',')))
      this.lastPoseKey = poseKey
      this.moved = true
    } else {
      const previous = this.lamp
      this.setLights(o)
      // A quality change can switch to projected hand shadows mid-hold.
      // Populate the new lighting grid even when the pose is cached.
      if (previous !== this.lamp && this.hands?.visible)
        this.active!.illumination.hands(this.posed?.frame, o.rig?.opacity)
    }
    this.label(o)
  }
  private prepared(o: FrameOptions, cam: Cam) {
    const hands = (o.capo || (o.hands && o.hands !== 'off')) && !o.solo
    if (this.practising) return false
    this.bare = !!hands && !o.gallery && !this.handsMade
    if (
      hands &&
      !o.gallery &&
      !this.bare &&
      !this.busy &&
      !o.shutter &&
      // Hands whose player has left hold on as before.
      !this.known.has(this.player(o)) &&
      !this.known.has(this.player(o, true))
    ) {
      void this.practise(o, this.rehearsal(o))
      return false
    }
    // While it plays, the sound does not wait for the hands.
    if (
      hands &&
      o.hands !== 'pick' &&
      !o.shutter &&
      between(o).some((hold) => !settle(o, hold))
    ) {
      void this.practise(o, this.holds(o))
      return false
    }
    this.pose(o)
    const ahead = this.ahead!
    clearTimeout(this.rest)
    this.rest = undefined
    const all = ahead.lacking(this.cast(), cam)
    const lacking = amount(all) ? ahead.inView(all, cam, this.light) : all
    if (!this.busy && (amount(lacking) || this.bare)) {
      const look = this.look(o)
      const covered =
        !this.bare &&
        !!o.detailed &&
        !o.gallery &&
        !this.seen.has(look) &&
        this.seen.has(this.look(this.plain(o)))
      if (covered) this.finer = look
      void this.open(o, cam, covered ? all : lacking)
    }
    if (amount(lacking)) return false
    if (!this.busy) this.later(o, cam)
    return true
  }
  draw(
    canvas: HTMLCanvasElement,
    o: FrameOptions,
    cache = false,
    w = canvas.clientWidth,
    h = canvas.clientHeight,
  ) {
    if (!w || !h) return
    const cam = frame(o, w, h)
    const gpu = this.renderer
    const adapt = gpu && !cache && this.adaptive
    const start = performance.now()
    if (adapt) {
      this.pace.picture(
        start,
        this.spent,
        this.copyTime,
        this.mapSteps > 0 && this.mapSteps < shadowFrames,
      )
      this.copyTime = 0
      // Change the shadow representation gradually. The projected grid is
      // populated from the first mixed frame, including on a stationary hold.
      this.mapSteps = Math.min(
        shadowFrames,
        Math.max(0, this.mapSteps + (this.pace.level < 2 ? 1 : -1)),
      )
      this.shadows = this.mapSteps > 0
    }
    const scale = cache
      ? Math.max(2, Math.min(3, devicePixelRatio))
      : Math.min(2, Math.max(o.gallery ? 1.65 : 1.25, devicePixelRatio)) *
        (adapt ? this.pace.scale : 1)
    const W = Math.round(w * scale),
      H = Math.round(h * scale)
    const ahead = cache || !gpu ? undefined : this.ahead
    if (ahead) {
      const finer = () =>
        this.finer !== undefined && this.finer === this.look(o)
      let ready = !finer() && this.prepared(o, cam)
      if (!ready && finer()) {
        o = this.plain(o)
        ready = this.prepared(o, cam)
      }
      if (!ready || this.finer) this.pace.forget()
      if (!ready) return
    }
    const ctx = canvas.getContext('2d')!
    const clear = () => {
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
      }
      ctx.clearRect(0, 0, W, H)
    }
    if (!ahead) clear()
    // Specs belong to the collection. Include the loaded detail revision and
    // every caller-controlled option, without serializing the whole model.
    const { spec, ...drawing } = o
    const detailed =
      !!this.rigs.get(spec.id)?.detail && !!(o.gallery || o.detailed)
    const id = cache
      ? JSON.stringify([
          spec.id,
          detailed,
          drawing,
          w,
          h,
          W,
          H,
          scale,
          this.backend,
        ])
      : ''
    if (cache && this.cache.has(id)) {
      ctx.drawImage(this.cache.get(id)!, 0, 0)
      return cam
    }
    if (gpu) {
      if (!ahead) this.pose(o)
      if (gpu.domElement.width !== W || gpu.domElement.height !== H)
        gpu.setSize(W, H, false)
      if (this.temporal && !cache) {
        if (this.history?.type !== cam.type) {
          this.clearTemporal()
          this.history = this.temporalPipeline(cam)
        }
        this.history.render(
          canvas,
          cam,
          JSON.stringify([
            spec.id,
            o.view,
            detailed,
            o.whole,
            o.horizontal,
            o.range,
            o.solo,
            o.without,
            o.ref,
            o.relative,
            o.capo,
            o.hands,
            o.notes,
            o.edits,
            o.gallery?.span,
          ]),
        )
      } else {
        // While only the lens moves, the shadows stay where they are.
        const { shadow } = this.light
        if (ahead)
          shadow.autoUpdate =
            this.shadows && (this.moved || this.busy || this.tidying)
        gpu.render(this.scene, cam)
        shadow.autoUpdate = this.shadows
      }
      // Something new came up in this very picture. It is shown once it is whole.
      const late = ahead?.pending()
      if (late) {
        void late.then(() => this.awake())
        return
      }
      if (this.fade) {
        cancelAnimationFrame(this.fade)
        this.fade = 0
      }
      const share = ahead ? this.entrance(canvas, o, cam) : 1
      if (ahead) {
        clear()
        if (!this.bare) this.seen.add(this.look(o))
        this.moved = false
      }
      const beforeCopy = performance.now()
      if (share < 1 && !o.shutter) {
        const over = document.createElement('canvas')
        over.width = W
        over.height = H
        over.getContext('2d')!.drawImage(gpu.domElement, 0, 0)
        // Start the fade once the first expensive copy has actually landed.
        if (share === smooth(16 / 240)) this.changed = performance.now()
        this.dissolve(ctx, over)
      } else {
        if (share < 1) {
          ctx.globalAlpha = 1 - share
          ctx.drawImage(this.under!, 0, 0, W, H)
          ctx.globalAlpha = share
          ctx.globalCompositeOperation = 'lighter'
          this.awake()
        }
        ctx.drawImage(gpu.domElement, 0, 0)
      }
      if (adapt) this.copyTime = performance.now() - beforeCopy
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      this.afterRender(gpu)
      this.spent = performance.now() - start
    } else {
      ctx.save()
      ctx.scale(scale, scale)
      const line = (a: Point, b: Point, c: string, width: number) => {
        const p = project(cam, a, w, h),
          q = project(cam, b, w, h)
        ctx.strokeStyle = c
        ctx.lineWidth = width
        ctx.beginPath()
        ctx.moveTo(p[0], p[1])
        ctx.lineTo(q[0], q[1])
        ctx.stroke()
      }
      const drawn = (layer: Layer) => !o.without?.includes(layer)
      for (let n = o.range[0] - 1; drawn('frets') && n <= o.range[1]; n++) {
        const d = distance(o.spec.scale, n)
        line([-24, 0, d], [24, 0, d], '#566773', 2)
      }
      for (const s of drawn('strings') ? o.spec.paths : [])
        line(s.nut, s.saddle, '#6a594b', 1 + s.radius)
      ctx.restore()
    }
    if (cache) {
      let buffer: HTMLCanvasElement
      if (this.cache.size >= 32) {
        const [old, first] = this.cache.entries().next().value!
        buffer = first
        this.cache.delete(old)
      } else buffer = document.createElement('canvas')
      if (buffer.width !== W) buffer.width = W
      if (buffer.height !== H) buffer.height = H
      const copy = buffer.getContext('2d')!
      copy.globalCompositeOperation = 'copy'
      copy.drawImage(canvas, 0, 0)
      this.cache.set(id, buffer)
    }
    return cam
  }
}
