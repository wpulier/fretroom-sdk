import {
  stringsAt,
  type Playing,
  type PerformanceFrame,
  type Motion,
} from './performance.ts'
import { prepareCompute, stopCompute } from './hands/compute.ts'
import { Hands, perform } from './hands.ts'
import type { Finger } from './program.ts'
import { studioFinish } from './finish'
import { neckLight } from './neckLight'
import { pass, mrt, output, velocity } from 'three/tsl'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import * as T from 'three/webgpu'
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
import type { FrameOptions, Edits, Style } from './board-types.ts'
export type { FrameOptions, Edits, Style, Motion } from './board-types.ts'
type Component = {
  object: T.Mesh
  original: T.MeshStandardMaterial
  pos: T.Vector3
  q: T.Quaternion
}
type Rig = {
  detail?: {
    hand: ReturnType<typeof studioFinish>['hand']
    out: Set<string>
    group: T.Group
    parts: Spec['parts']
    components: Map<string, Component>
  }
  illumination: ReturnType<typeof neckLight>
  model: T.Group
  components: Map<string, Component>
}
type Cam = T.OrthographicCamera | T.PerspectiveCamera
const PI = Math.PI
const ring = Array.from({ length: 21 }, (_, k) => [
  Math.cos((k * PI) / 10),
  Math.sin((k * PI) / 10),
])
function stringMesh() {
  const g = new T.PlaneGeometry(1, 1, 20, 80)
  const uv = g.getAttribute('uv')
  const normals = g.getAttribute('normal')
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, uv.getY(i) * 160)
    const [dx, dy] = ring[i % 21]
    normals.setXYZ(i, dx, dy, 0)
  }
  return g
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
    cam = new T.PerspectiveCamera(
      o.gallery ? 23 : 36,
      w / h,
      o.gallery ? 21 : 0.4,
      9000,
    )
    const dir = new T.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.cos(az) * Math.cos(el),
      Math.sin(el),
    )
    cam.position
      .copy(target)
      .addScaledVector(dir, size / 2 / Math.tan((PI * cam.fov) / 360))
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
  private contacts: T.Texture[] = []
  readonly root = new T.Group()
  private hands?: Hands
  afterRender(renderer: T.WebGPURenderer) {
    if (this.hands?.visible && this.compute) {
      prepareCompute(this.hands.right, renderer)
      prepareCompute(this.hands.left, renderer, true)
    }
  }
  private closed = false
  private models = new Map<Kind, Promise<void>>()
  private level = 0
  private prior = 0
  private gaps: number[] = []
  private recovery = 0
  adaptive = false
  reusePose = true
  compute = false
  // Adapt the surface, never the pose, on sustained pressure. Wait five good windows before raising resolution.
  observeFrame(now: number) {
    const gap = now - this.prior
    this.prior = now
    if (gap > 250) {
      this.gaps.length = 0
      this.recovery = 0
      return
    }
    this.gaps.push(gap)
    if (this.gaps.length < 90) return
    const p95 = this.gaps.sort((a, b) => a - b)[85]
    this.gaps.length = 0
    if (p95 > 22) {
      this.level = Math.min(2, this.level + 1)
      this.recovery = 0
    } else if (p95 < 18 && this.level && ++this.recovery >= 5) {
      --this.level
      this.recovery = 0
    } else if (p95 >= 18) this.recovery = 0
  }
  get reducedDetail() {
    return this.level > 0
  }
  get resolutionScale() {
    return [1, 0.78, 0.6][this.level]
  }
  private pending = new Map<Kind, Promise<void>>()
  async loadGallery(kind: Kind) {
    const rig = this.rigs.get(kind)
    if (!rig) throw Error('3D rendering unavailable')
    if (rig.detail) return
    if (this.pending.has(kind)) return this.pending.get(kind)
    const job = (async () => {
      const url = this.assets + '/models/' + kind + '-studio'
      const [asset, manifest, visibility] = await Promise.all([
        new GLTFLoader().loadAsync(url + '.glb'),
        fetch(url + '.json').then((r) => r.json()),
        new T.TextureLoader().loadAsync(
          this.assets + '/models/' + kind + '-contact.png',
        ),
      ])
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
      const finish = studioFinish(kind, visibility, this.root)
      group.traverse((node) => {
        if (!(node as T.Mesh).isMesh) return
        const id = node.userData.part
        if (seen.has(id) || !manifest.parts[id])
          throw Error('Unregistered part ' + id)
        seen.add(id)
        const mesh = node as T.Mesh
        mesh.material = finish.material(
          id,
          mesh.material as T.MeshStandardMaterial,
        )
        components.set(id, {
          object: mesh,
          original: mesh.material as T.MeshStandardMaterial,
          pos: mesh.position.clone(),
          q: mesh.quaternion.clone(),
        })
        node.castShadow = true
        node.receiveShadow = true
      })
      if (seen.size !== Object.keys(manifest.parts).length)
        throw Error('Incomplete studio export')
      group.visible = false
      rig.detail = {
        out: new Set(manifest.replace),
        hand: finish.hand,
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
    const performing = o.hands && o.hands !== 'off' && !o.gallery
    this.scene.environmentIntensity = performing ? 0.64 : 0.81
    key.intensity = performing ? 2.02 : 1.32
    const spec = o.gallery
    const focus = spec
      ? cameraTarget(o)
      : o.hands && o.hands !== 'off' && o.target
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
      key.position.set(-280 + 357 * s, 410, -135 + 582 * s)
      if (s) key.position.setLength(515)
      key.position.add(focus)
    }
    this.active!.illumination.direction(key.position.clone().sub(focus))
    key.shadow.intensity = spec ? 0.78 : 0.92
    key.target.position.copy(focus)
    Object.assign(key.shadow.camera, {
      left: -(span || 145),
      right: span || 145,
      top: span || 245,
      bottom: -(span || 245),
      far: spec ? 2350 : 890,
    })
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.normalBias = spec ? Math.max(0.145, span * 0.0014) : 0.065
    key.shadow.bias = spec ? -0.000082 : -0.000018
    key.shadow.radius = spec ? 2 : 3
  }
  dispose() {
    this.closed = true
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
    this.clearTemporal()
    this.renderer?.dispose()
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
  async init(specs: Spec[], allow2D = false) {
    if (this.args.has('flat')) return
    let gpu: T.WebGPURenderer
    try {
      gpu = new T.WebGPURenderer({
        alpha: true,
        antialias: !this.temporal,
        forceWebGL: this.args.has('gl'),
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
    const [light, models] = await Promise.allSettled([
      new HDRLoader().loadAsync(this.assets + '/studio.hdr'),
      this.loadModels(specs),
    ])
    if (light.status === 'rejected') throw light.reason
    const hdr = light.value
    if (models.status === 'rejected') {
      hdr.dispose()
      throw models.reason
    }
    hdr.mapping = T.EquirectangularReflectionMapping
    this.scene.environment = hdr
    this.scene.environmentIntensity = 0.81
    this.scene.environmentRotation.y = PI / 2
    const key = this.light
    key.position.set(-280, 410, 70)
    key.target.position.set(0, 0, 205)
    key.shadow.mapSize.set(1536, 2048)
    Object.assign(key.shadow.camera, {
      left: -145,
      right: 145,
      top: 245,
      bottom: -245,
      near: 50,
      far: 890,
    })
    key.shadow.normalBias = 0.065
    key.shadow.bias = -0.000018
    key.shadow.radius = 3
    key.castShadow = true
    gpu.shadowMap.enabled = true
    this.scene.add(key, key.target, this.root)
  }
  async loadModels(specs: Spec[]) {
    const loaded = await Promise.allSettled(
      specs.map((spec) => {
        if (this.rigs.has(spec.id)) return Promise.resolve()
        const pending = this.models.get(spec.id)
        if (pending) return pending
        const job = (async () => {
          const model = (
            await new GLTFLoader().loadAsync(
              this.assets + '/models/' + spec.id + '.glb',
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
            m.receiveShadow =
              id === 'board' || id === 'body' || id.startsWith('fret.')
            m.castShadow =
              id.startsWith('string.') ||
              id.startsWith('fret.') ||
              id === 'nut' ||
              id === 'board' ||
              id.startsWith('pickup.')
            if (id.startsWith('string.')) {
              m.geometry = stringMesh()
              m.position.set(0, 0, 0)
              m.quaternion.identity()
              m.frustumCulled = false
              m.material.side = T.DoubleSide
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
          this.rigs.set(spec.id, { model, components, illumination })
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
  setPose(o: FrameOptions): PerformanceFrame {
    const { spec, notes, edits = {}, relative, solo } = o
    const rig = this.rigs.get(spec.id)!
    if (rig !== this.active) {
      if (this.active) this.root.remove(this.active.model)
      this.active = rig
      this.root.add(rig.model)
    }
    this.setLights(o)
    const detail = rig.detail,
      studio = Boolean(detail && (o.gallery || o.detailed))
    if (detail) detail.group.visible = studio
    if (!this.hands && (o.capo || (o.hands && o.hands !== 'off'))) {
      this.hands = new Hands()
      this.root.add(this.hands)
    }
    if (this.hands) {
      this.hands.visible = !solo && !o.gallery
    }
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
        (!relative || !id.startsWith('inlay'))
      const mat = m.material as T.MeshStandardMaterial
      mat.color.copy(original.color)
      mat.emissive.copy(original.emissive)
      if (style?.tint) mat.color.set(style.tint)
      if (style?.lit) mat.emissive.setHex(0x0cbeb0).multiplyScalar(0.58)
      mat.roughness = style?.gloss ?? original.roughness
      const ghost = !!style?.ghost
      if (mat.transparent !== ghost) {
        mat.transparent = ghost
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
        m.visible = (!solo || solo === id || solo === parent) && !style?.hidden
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
          if (mat.transparent !== !!style?.ghost) {
            mat.transparent = !!style?.ghost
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
    const strings = this.performanceStrings(o)
    const pose = this.hands?.visible ? this.hands.update(o, strings) : undefined
    if (studio) detail?.hand(pose?.pick, o.rig?.opacity)
    rig.illumination.pads(
      Object.values(
        (o.rig?.opacity ?? 1) > 0.1 ? (pose?.fret?.fingers ?? {}) : {},
      ).flatMap((d) => [d[3], d[2]]),
      Object.values(
        (o.rig?.opacity ?? 1) > 0.1 ? (pose?.pick?.fingers ?? {}) : {},
      ).map((d) => d[3]),
    )
    for (const row of strings) {
      const s = row.string,
        p = spec.paths[6 - s]
      const m = rig.components.get('string.' + s)!.object
      rig.illumination.pose(6 - s, V(row.wire), V(row.saddle), m.visible)
      if (!m.visible) continue
      const g = m.geometry
      const positions = g.getAttribute('position')
      for (let j = 0; j <= 80; j++) {
        const pt = V(row.points[j])
        for (let k = 0; k <= 20; k++) {
          const [dx, dy] = ring[k],
            i = j * 21 + k
          positions.setXYZ(
            i,
            (pt.x + p.radius * dx) / 1000,
            (pt.y + p.radius * dy) / 1000,
            pt.z / 1000,
          )
        }
      }
      positions.needsUpdate = true
      g.boundingSphere = null
      g.boundingBox = null
    }
    rig.model.updateMatrixWorld()
    return pose ?? { strings }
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
  private lastPoseKey?: string
  draw(canvas: HTMLCanvasElement, o: FrameOptions, cache = false) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const cam = frame(o, w, h)
    const gpu = this.renderer
    const adapt = gpu && !cache && this.adaptive
    if (adapt) {
      this.observeFrame(performance.now())
      gpu.shadowMap.enabled = this.level < 2
    }
    const scale = cache
      ? Math.max(2, Math.min(3, devicePixelRatio))
      : Math.min(2, Math.max(o.gallery ? 1.65 : 1.25, devicePixelRatio)) *
        (adapt ? this.resolutionScale : 1)
    const W = Math.round(w * scale),
      H = Math.round(h * scale)
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W
      canvas.height = H
    }
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, W, H)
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
      // The gallery rotates its key light during an orbit. In ordinary views
      // moving the lens does not change any geometry. Include the live strokes
      // and the loaded detail revision so a paused view stays correct on seek.
      const {
        orbit,
        zoom,
        roll,
        target,
        light,
        whole,
        horizontal,
        range,
        ...pose
      } = drawing
      const poseKey =
        o.gallery || !this.reusePose
          ? undefined
          : JSON.stringify([spec.id, detailed, pose])
      if (!poseKey || this.lastPoseKey !== poseKey) {
        this.setPose(o)
        this.lastPoseKey = poseKey
      } else this.setLights(o)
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
        gpu.render(this.scene, cam)
      }
      ctx.drawImage(gpu.domElement, 0, 0)
      this.afterRender(gpu)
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
      for (let n = o.range[0] - 1; n <= o.range[1]; n++) {
        const d = distance(o.spec.scale, n)
        line([-24, 0, d], [24, 0, d], '#566773', 2)
      }
      for (const s of o.spec.paths)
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
