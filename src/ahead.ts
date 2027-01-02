// The first picture of a guitar needs some seventy pipelines. A plain render
// makes each one where it is first drawn, and the driver holds every later
// frame until it has compiled them all, one after another. Asked for together
// they compile side by side, and the page goes on.
import * as T from 'three/webgpu'
import { turn } from './turns.ts'

type Cam = T.OrthographicCamera | T.PerspectiveCamera
type Promises = Promise<unknown>[]
// Three r187 only makes pipelines this way for `compileAsync`, which leaves out
// the shadow pass and the reflections, and works in slices of 8 ms with a frame
// between each two. This is the one place that reaches inside.
type Pipelines = {
  getForRender(o: { material?: T.Material }, promises?: Promises | null): object
}
/** The meshes to draw in the picture and into the shadow map. */
export type Work = Record<'picture' | 'shadow', Set<T.Mesh>>
export const amount = ({ picture, shadow }: Work) => picture.size + shadow.size
// A material's program depends on the lens and on its own version.
type Version = { material: T.Material; version: number }
type Made = Map<T.Mesh, Version>
type Ready = WeakMap<T.Mesh, Version>

// How long to work before the page gets its turn, in milliseconds.
const slice = 30
const { scheduler } = globalThis as {
  scheduler?: {
    postTask?(
      job: () => void,
      o: { priority: 'background' | 'user-visible' },
    ): Promise<void>
  }
}
/** Lets in whatever the page was sent meanwhile, such as answers of the driver. */
export const pause = () =>
  scheduler?.postTask?.(() => {}, { priority: 'user-visible' }) ??
  new Promise<void>((done) => setTimeout(done))
/** Waits until the page has nothing better to do, such as reading a model. */
export const leisure = () =>
  scheduler?.postTask?.(() => {}, { priority: 'background' }) ??
  new Promise<void>((done) => setTimeout(done))
const nap = () => new Promise<void>((done) => setTimeout(done, 2))
/** Waits for one picture, if the page draws any now. */
export const nextPicture = () =>
  Promise.race([
    new Promise<void>((done) => requestAnimationFrame(() => done())),
    new Promise<void>((done) => setTimeout(done, 100)),
  ])
const lens = (cam: Cam) => (cam instanceof T.OrthographicCamera ? 0 : 1)

export type Ahead = NonNullable<ReturnType<typeof pipelinesAhead>>
export function pipelinesAhead(
  gpu: T.WebGPURenderer,
  scene: T.Scene,
  invalidateShadows: () => void,
) {
  const inner = (gpu as unknown as { _pipelines?: Pipelines })._pipelines
  if (!inner?.getForRender) return
  const get = inner.getForRender.bind(inner)
  // Asked for by an ordinary render, and by the preparation under way.
  const compiling = new Set<Promise<unknown>>()
  let batch = compiling
  let room = false
  const asked: Promises = []
  // WebGL links a program in the background, but the driver only finishes it
  // when something is drawn with it. Those that have been drawn with.
  const drawn = new WeakSet<object>()
  let fresh = 0,
    drawing = false
  inner.getForRender = (object, promises = null) => {
    if (promises) return get(object, promises)
    const pipeline = get(object, asked)
    if (drawing && !drawn.has(pipeline)) {
      drawn.add(pipeline)
      fresh++
    }
    for (const p of asked) {
      if (object.material?.name.startsWith('PMREM')) room = true
      const set = batch
      set.add(p)
      making.set(pipeline, p)
      void p.finally(() => {
        set.delete(p)
        making.delete(pipeline)
      })
    }
    asked.length = 0
    // Somebody else asked for it, and it is still on its way.
    const job = making.get(pipeline)
    if (job && !batch.has(job)) {
      const set = batch
      set.add(job)
      void job.finally(() => set.delete(job))
    }
    return pipeline
  }
  // Three asks a deleted program for its state for ever, so one that is let go
  // while the driver works on it is deleted afterwards.
  const making = new Map<object, Promise<unknown>>()
  const backend = gpu.backend as unknown as { destroyPipeline(p: object): void }
  const destroy = backend.destroyPipeline.bind(backend)
  backend.destroyPipeline = (pipeline) => {
    const job = making.get(pipeline)
    if (job) void job.then(() => destroy(pipeline))
    else destroy(pipeline)
  }
  const [flat, deep, cast]: Ready[] = [
    new WeakMap(),
    new WeakMap(),
    new WeakMap(),
  ]
  // The shadow map is drawn by the lamp, whichever lens the picture has.
  const made = (cam: Cam) => ({
    picture: lens(cam) ? deep : flat,
    shadow: cast,
  })

  /**
   * One render that takes up meshes from `left` until it has had enough, each
   * for the picture and for the shadow map. What waits outside the scene only
   * comes in for that long.
   */
  function take(
    { picture, shadow }: Work,
    cam: Cam,
    enough: (pass: keyof Work) => boolean,
    done?: Record<keyof Work, Made>,
  ) {
    const guests = new Set<T.Object3D>()
    for (const mesh of [...picture, ...shadow]) {
      let top: T.Object3D = mesh
      while (top.parent) top = top.parent
      if (top !== scene) guests.add(top)
    }
    for (const guest of guests) scene.add(guest)
    const scenery = new Set<T.Object3D>()
    scene.traverse((o) => void scenery.add(o))
    const before: [T.Object3D, boolean, boolean][] = []
    for (const mesh of new Set([...picture, ...shadow]))
      for (let o: T.Object3D | null = mesh; o && o !== scene; o = o.parent) {
        if (o.visible && !o.frustumCulled) continue
        before.push([o, o.visible, o.frustumCulled])
        o.visible = true
        o.frustumCulled = false
      }
    // The shadow map is drawn along with the first mesh in the picture.
    const [any] = picture.size ? picture : shadow
    if (any) picture.add(any)
    const current = new Map<Set<T.Mesh>, T.Object3D>()
    let full = false
    const plain = gpu.renderObject
    gpu.renderObject = function (this: T.WebGPURenderer, ...args) {
      const object = args[0]
      const over = args[1].overrideMaterial as {
        isShadowPassMaterial?: boolean
      } | null
      const left = over?.isShadowPassMaterial ? shadow : picture
      // What is not in the scene belongs to the renderer itself.
      if (scenery.has(object) && object !== current.get(left)) {
        const mesh = object as T.Mesh
        if (!left.has(mesh)) return
        if (
          current.has(left) &&
          enough(left === shadow ? 'shadow' : 'picture')
        ) {
          full = true
          return
        }
        current.set(left, object)
        left.delete(mesh)
        note(mesh, left === shadow ? done?.shadow : done?.picture)
      }
      plain.apply(this, args)
    }
    try {
      // This partial pass shares the light's depth texture with the visible
      // scene. A held pose can draw between any two slices of preparation.
      invalidateShadows()
      gpu.render(scene, cam)
    } finally {
      Reflect.deleteProperty(gpu, 'renderObject')
      for (const [o, visible, culled] of before.reverse()) {
        o.visible = visible
        o.frustumCulled = culled
      }
      for (const guest of guests) scene.remove(guest)
    }
    if (full) return
    // The rest never came up, so there is nothing to make for it.
    for (const mesh of picture) note(mesh, done?.picture)
    for (const mesh of shadow) note(mesh, done?.shadow)
    picture.clear()
    shadow.clear()
  }
  const note = (mesh: T.Mesh, done?: Made) => {
    const material = mesh.material as T.Material
    done?.set(mesh, { material, version: material.version })
  }
  const { gl } = gpu.backend as { gl?: WebGL2RenderingContext }
  /** Draws a mesh with each program, and waits for the driver every time. */
  async function drawEach(left: Work, cam: Cam, alive: () => boolean) {
    let most = 1
    while (gl && amount(left) && alive()) {
      fresh = 0
      const until = performance.now() + slice
      drawing = true
      try {
        take(
          left,
          cam,
          (pass) =>
            (pass === 'picture' && fresh >= most) || performance.now() > until,
        )
      } finally {
        drawing = false
      }
      const sync = fresh ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null
      gl.flush()
      const asked = performance.now()
      do await nap()
      while (
        sync &&
        alive() &&
        gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.UNSIGNALED
      )
      gl.deleteSync(sync)
      // Programs the driver knows from an earlier visit take it no time.
      most = performance.now() - asked < 50 ? 2 * most : 1
    }
  }
  return {
    /** Which of these meshes a picture would still have to wait for. */
    lacking(meshes: Iterable<T.Mesh>, cam: Cam): Work {
      const { picture, shadow } = made(cam)
      const left: Work = { picture: new Set(), shadow: new Set() }
      const wants = (mesh: T.Mesh, ready: Ready) => {
        const was = ready.get(mesh),
          now = mesh.material as T.Material
        return was?.material !== now || was.version !== now.version
      }
      for (const mesh of meshes) {
        if (wants(mesh, picture)) left.picture.add(mesh)
        if (mesh.castShadow && wants(mesh, shadow)) left.shadow.add(mesh)
      }
      return left
    },
    /** Those of them that come into the picture, or whose shadow might. */
    inView(
      { picture, shadow }: Work,
      cam: Cam,
      lamp: T.DirectionalLight,
    ): Work {
      scene.updateMatrixWorld()
      cam.updateMatrixWorld()
      lamp.shadow.updateMatrices(lamp)
      const sight = new T.Frustum().setFromProjectionMatrix(
        new T.Matrix4().multiplyMatrices(
          cam.projectionMatrix,
          cam.matrixWorldInverse,
        ),
        cam.coordinateSystem,
      )
      const within = (all: Set<T.Mesh>, view: T.Frustum) =>
        new Set(
          [...all].filter((m) => !m.frustumCulled || view.intersectsObject(m)),
        )
      return {
        picture: within(picture, sight),
        shadow: within(shadow, lamp.shadow.getFrustum()),
      }
    },
    /**
     * Makes everything this work needs. `built` is when the driver has been
     * asked for all of it, `ready` when it is done.
     */
    make({ picture, shadow }: Work, cam: Cam, alive: () => boolean) {
      const left = { picture: new Set(picture), shadow: new Set(shadow) },
        done = { picture: new Map(), shadow: new Map() }
      const mine = new Set<Promise<unknown>>()
      const built = (async () => {
        while (amount(left) && alive()) {
          batch = mine
          const until = performance.now() + slice
          try {
            take(left, cam, () => performance.now() > until, done)
          } finally {
            batch = compiling
          }
          await turn()
        }
      })()
      const ready = built.then(async () => {
        while (mine.size) await Promise.all(mine)
        if (!alive()) return
        // The reflections were drawn while their own pipelines were missing.
        if (room && scene.environment) scene.environment.needsPMREMUpdate = true
        room = false
        const each = (pass: keyof Work) => new Set<T.Mesh>(done[pass].keys())
        await drawEach(
          { picture: each('picture'), shadow: each('shadow') },
          cam,
          alive,
        )
        const known = made(cam)
        for (const pass of ['picture', 'shadow'] as const)
          for (const [mesh, was] of done[pass]) known[pass].set(mesh, was)
      })
      return { built, ready }
    },
    /** Settles when the driver has let go of everything asked for so far. */
    idle: () => (making.size ? Promise.allSettled(making.values()) : undefined),
    /** Whether the last render left something out. Settles when it is there. */
    pending: () => (compiling.size ? Promise.all(compiling) : undefined),
  }
}
