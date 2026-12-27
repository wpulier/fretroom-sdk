// Labels are discs that lie on the fretboard, under the strings. They turn with the neck,
// stand in its light, and a finger on top covers them, unless they shine through it.
import * as T from 'three/webgpu'
import type { Point, Spec } from './music.ts'
import type { Badge, Bar } from './board-types.ts'
import type { Seat } from './layout.ts'

const cell = 128,
  columns = 8,
  rows = 16,
  most = 256
// What there is around a disc, for its shadow, in parts of its radius.
const margin = 1.2
// How long a label with everything on it is, in radiuses.
const plate = 2 + 4 * margin
// Only this large on the screen, in pixels, does a label say everything.
const near = 7.5
// How far the face of a disc is from the wood, in millimeters.
const lift = 0.3
/** A place on the wood under a string, as high as a label is. */
function wood(spec: Spec, s: number, f: number) {
  f = Math.max(0, Math.min(spec.frets, f))
  const low = spec.frames[s + ':' + Math.floor(f)],
    high = spec.frames[s + ':' + Math.ceil(f)]
  const mix = (a: number, b: number) => a + (b - a) * (f % 1)
  // The string rests on the wire, and the wire stands on the wood.
  const up = spec.paths[6 - s].radius + (spec.crown ?? 1)
  return new T.Vector3(
    mix(low.label[0], high.label[0]),
    mix(low.contact[1], high.contact[1]) - up + lift,
    mix(low.label[2], high.label[2]),
  )
}

/**
 * Lays a label on the wood where its seat is on the screen. `aside` is how far a bend has
 * pushed the string at a fret. What else there is to say needs room on the string.
 */
export function lay(
  spec: Spec,
  p: Seat,
  open: number,
  aside: (fret: number) => number,
  words: Pick<Badge, 'text' | 'more' | 'fill' | 'ghost'>,
): Badge {
  const on = (s: number, f: number) => wood(spec, s, f)
  const { string, fret } = p
  const at = on(string, fret),
    gap = Math.abs(on(string === 6 ? 5 : string + 1, fret).x - at.x)
  const from = fret > open ? on(string, fret - 0.5) : at.clone(),
    along = on(string, fret + 0.5).sub(from),
    length = along.length()
  along.normalize()
  at.x += aside(fret)
  const small = 0.42 * gap,
    wide = !!words.more
  const radius = wide ? small : Math.min(0.9 * gap, (p.r / p.apart) * gap)
  // The quarter turn that brings the words upright.
  const across = Math.abs(p.ux) > Math.abs(p.uy)
  const turn = across
    ? p.ux > 0
      ? 0
      : Math.PI
    : (Math.sign(p.uy) * Math.PI) / 2
  // A plate has its middle where the fret has it, or all of it behind the nut.
  const middle = fret > open ? 0 : -(1 + (plate * radius) / 2)
  at.addScaledVector(
    along,
    wide
      ? middle + ((turn ? 1 : -1) * (plate - 2) * radius) / 2
      : (p.along * length) / p.length,
  )
  return {
    ...words,
    at: at.toArray() as Point,
    along: along.toArray() as Point,
    normal: spec.frames[string + ':' + Math.floor(fret)].normal,
    radius,
    turn,
  }
}

/** Whether strings are far enough apart on the screen for more than a dot. */
export const readable = ({ apart }: Pick<Seat, 'apart'>) => 0.42 * apart >= near

/**
 * Whether labels can say everything: all of them do, or none, and only where that is
 * large enough to read and none is longer than its fret.
 */
export function roomy(spec: Spec, seats: Seat[], open: number) {
  return seats.every(({ string, fret, apart, ux }) => {
    if (Math.abs(ux) < 0.7 || !readable({ apart })) return false
    // Behind the nut there is room enough.
    if (fret <= open) return true
    const at = wood(spec, string, fret),
      gap = Math.abs(wood(spec, string === 6 ? 5 : string + 1, fret).x - at.x)
    const length = wood(spec, string, fret - 0.5).distanceTo(
      wood(spec, string, fret + 0.5),
    )
    return plate * 0.42 * gap < length
  })
}

/** Lays a bar across the strings, along the curve of the wood. */
export function layBar(
  spec: Spec,
  fret: number,
  [first, last]: [number, number],
  p: Seat,
  fill: string,
  ghost?: boolean,
): Bar {
  const strings = [1, 2, 3, 4, 5, 6].filter(
    (s) => s >= Math.min(first, last) && s <= Math.max(first, last),
  )
  const line = strings.map((s) => {
    const { normal } = spec.frames[s + ':' + Math.floor(fret)]
    const at = wood(spec, s, fret)
    // Labels lie on top of it.
    at.y -= lift / 2
    return { at: at.toArray() as Point, normal }
  })
  const gap = Math.abs(wood(spec, 3, fret).x - wood(spec, 4, fret).x)
  return {
    line,
    radius: 0.8 * Math.min(0.9 * gap, (p.r / p.apart) * gap),
    fill,
    ghost,
  }
}

/** The faces of all labels on one picture, each drawn once. */
class Sheet {
  readonly texture: T.CanvasTexture
  private ctx: CanvasRenderingContext2D
  private faces = new Map<string, [number, number, number]>()
  private next = 0
  constructor() {
    const canvas = document.createElement('canvas')
    canvas.width = cell * columns
    canvas.height = cell * rows
    this.ctx = canvas.getContext('2d')!
    this.texture = new T.CanvasTexture(canvas)
    this.texture.colorSpace = T.SRGBColorSpace
    this.texture.anisotropy = 8
    this.texture.flipY = false
  }
  /** Whether these fit beside those that are there. */
  private room = (cells: number) => {
    const left = columns - (this.next % columns)
    return this.next + (cells > left ? left : 0) + cells <= columns * rows
  }
  clear() {
    this.faces.clear()
    this.next = 0
    this.ctx.clearRect(0, 0, cell * columns, cell * rows)
  }
  /** Where the face of a label is: column, row and how many cells it takes. */
  face({ text, more, fill }: Pick<Badge, 'text' | 'more' | 'fill'>) {
    const key = [text, more, fill].join('\n'),
      cells = more ? 3 : 1
    const known = this.faces.get(key)
    if (known) return known
    if (!this.room(cells)) return
    if ((this.next % columns) + cells > columns)
      this.next += columns - (this.next % columns)
    const place: [number, number, number] = [
      this.next % columns,
      Math.floor(this.next / columns),
      cells,
    ]
    this.next += cells
    this.faces.set(key, place)
    this.draw(text, more, fill, place)
    this.texture.needsUpdate = true
    return place
  }
  private draw(
    text: string,
    more: string,
    fill: string,
    [column, row, cells]: [number, number, number],
  ) {
    const { ctx } = this,
      r = cell / 2 / margin,
      x = column * cell + cell / 2,
      y = row * cell + cell / 2,
      far = x + (cells - 1) * cell
    const shape = (r: number) => {
      ctx.beginPath()
      ctx.arc(x, y, r, Math.PI / 2, -Math.PI / 2)
      ctx.arc(far, y, r, -Math.PI / 2, Math.PI / 2)
      ctx.closePath()
    }
    // A bar is made of nothing but color.
    if (!text) {
      ctx.fillStyle = fill
      shape(r)
      ctx.fill()
      return
    }
    ctx.save()
    ctx.shadowColor = '#0009'
    ctx.shadowBlur = cell * 0.05
    ctx.fillStyle = 'white'
    shape(r)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(x, y, r * 0.88, 0, 2 * Math.PI)
    ctx.fill()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const write = (words: string, x: number, size: number, width: number) => {
      const font = (size: number) => {
        ctx.font = `650 ${size}px system-ui, sans-serif`
      }
      font(size)
      const wide = ctx.measureText(words).width
      if (wide > width) font((size * width) / wide)
      ctx.fillText(words, x, y + size * 0.05)
    }
    ctx.fillStyle = 'white'
    write(text, x, r * 1.3, r * 1.45)
    if (!more) return
    ctx.fillStyle = fill
    write(more, (x + r + far + r * 0.8) / 2, r * 1.1, far - x - r * 0.4)
  }
}

export class Badges extends T.Group {
  private sheet = new Sheet()
  private geometry = new T.BufferGeometry()
  readonly on: T.Mesh
  readonly through: T.Mesh
  constructor() {
    super()
    const { geometry, sheet } = this
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['uv', 2],
      ['color', 4],
    ] as const) {
      const a = new T.BufferAttribute(new Float32Array(4 * most * size), size)
      a.setUsage(T.DynamicDrawUsage)
      geometry.setAttribute(name, a)
    }
    geometry.setIndex(
      Array.from({ length: most }, (_, i) =>
        [0, 1, 2, 2, 1, 3].map((k) => 4 * i + k),
      ).flat(),
    )
    const material = (look: Partial<T.MeshStandardNodeMaterial>) => {
      const m = new T.MeshStandardNodeMaterial({
        map: sheet.texture,
        // Print that stays readable in the shadow of a hand.
        emissiveMap: sheet.texture,
        emissive: 0xffffff,
        emissiveIntensity: 0.42,
        roughness: 0.62,
        transparent: true,
        depthWrite: false,
        vertexColors: true,
      })
      return Object.assign(m, look)
    }
    this.on = new T.Mesh(geometry, material({}))
    // Only where something is in front of them.
    this.through = new T.Mesh(
      geometry,
      material({ depthFunc: T.GreaterDepth, opacity: 0.85 }),
    )
    this.on.name = 'badges'
    this.through.name = 'badges.through'
    this.on.receiveShadow = true
    // On the wood and under the strings. What shines through is on top of everything.
    this.on.renderOrder = 0.2
    this.through.renderOrder = 9
    for (const m of [this.on, this.through]) m.frustumCulled = false
    this.add(this.on, this.through)
  }
  show(labels: Badge[], bars: Bar[], through: boolean) {
    const { geometry, sheet } = this
    const all = [...bars.map((b) => ({ ...b, text: '', more: '' })), ...labels]
    this.visible = all.length > 0
    this.through.visible = through
    let faces = all.map((b) => sheet.face(b))
    if (faces.includes(undefined)) {
      sheet.clear()
      faces = all.map((b) => sheet.face(b))
    }
    const { position, normal, uv, color } = geometry.attributes as Record<
      string,
      T.BufferAttribute
    >
    let quads = 0
    // Four corners, two at the left and two at the right.
    const quad = (
      ends: { at: T.Vector3; up: T.Vector3; n: T.Vector3; u: number }[],
      row: number,
      alpha: number,
    ) => {
      if (quads === most) return
      for (let k = 0; k < 4; k++) {
        const { at, up, n, u } = ends[k & 1],
          i = 4 * quads + k,
          side = k >> 1 ? 1 : -1
        position.setXYZ(
          i,
          at.x + side * up.x,
          at.y + side * up.y,
          at.z + side * up.z,
        )
        normal.setXYZ(i, n.x, n.y, n.z)
        uv.setXY(i, u / columns, (row + (side < 0 ? 1 : 0)) / rows)
        color.setXYZW(i, 1, 1, 1, alpha)
      }
      quads++
    }
    for (const [i, { line, radius, ghost }] of bars.entries()) {
      const [column, row] = faces[i] ?? [0, 0],
        edge = radius * margin,
        middle = column + 0.5
      const points = line.map(({ at, normal }) => ({
        at: new T.Vector3(...at),
        n: new T.Vector3(...normal),
      }))
      const way = points.at(-1)!.at.clone().sub(points[0].at).normalize()
      const corner = (
        { at, n }: (typeof points)[0],
        along: number,
        u: number,
      ) => ({
        at: at.clone().addScaledVector(way, along * edge),
        up: new T.Vector3().crossVectors(n, way).setLength(edge),
        n,
        u,
      })
      const alpha = ghost ? 0.25 : 0.5
      // A round end, what is between two strings, and the other end.
      quad(
        [corner(points[0], -1, column), corner(points[0], 0, middle)],
        row,
        alpha,
      )
      points.slice(1).forEach((p, k) => {
        quad([corner(points[k], 0, middle), corner(p, 0, middle)], row, alpha)
      })
      const last = points.at(-1)!
      quad([corner(last, 0, middle), corner(last, 1, column + 1)], row, alpha)
    }
    for (const [i, b] of labels.entries()) {
      const [column, row, cells] = faces[bars.length + i] ?? [0, 0, 1]
      const n = new T.Vector3(...b.normal),
        u = new T.Vector3(...b.along).applyAxisAngle(n, b.turn).normalize(),
        up = new T.Vector3().crossVectors(n, u),
        edge = b.radius * margin
      up.setLength(edge)
      const end = (along: number, u0: number) => ({
        at: new T.Vector3(...b.at).addScaledVector(u, along * edge),
        up,
        n,
        u: u0,
      })
      quad(
        [end(-1, column), end(2 * cells - 1, column + cells)],
        row,
        b.ghost ? 0.52 : 1,
      )
    }
    geometry.setDrawRange(0, 6 * quads)
    for (const a of [position, normal, uv, color]) a.needsUpdate = true
  }
  dispose() {
    this.geometry.dispose()
    this.sheet.texture.dispose()
    for (const m of [this.on, this.through])
      (m.material as T.Material).dispose()
  }
}
