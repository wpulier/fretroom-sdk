// The source and regeneration command are in authoring/tools/skin.c and skin.sh.
import file from './assets/skin.wasm?url&inline'
import { anatomy } from './bind.ts'
import { master } from './master.ts'
import { bars, facing, thumbRoot, warmth } from './compute.ts'

// Whole CPU hands only. A single scratch area serves both hands and every
// instrument. No view into it is retained by the renderer or a deferred paint.
type Kernel = (...args: number[]) => void
function prepare() {
  const bytes = Uint8Array.from(atob(file.slice(file.indexOf(',') + 1)), (c) =>
    c.charCodeAt(0),
  )
  const module = new WebAssembly.Module(bytes)
  const wasm = new WebAssembly.Instance(module, { env: { exp: Math.exp } })
    .exports as {
    memory: WebAssembly.Memory
    __heap_base: WebAssembly.Global
    turn: Kernel
    carry: Kernel
    light: Kernel
    paint: Kernel
    normals: Kernel
  }
  const { n, p, parents, id, links, nail, flush, index } = anatomy()
  const coarse = master().cage.n
  const digits = Int8Array.from({ length: n }, (_, i) =>
    Math.floor((id[4 * i] - 2) / 3),
  )
  const warm = Float64Array.from(flush, warmth)
  const fixed = [
    p,
    parents,
    digits,
    links.start,
    links.bone,
    links.share,
    facing(),
    nail,
    thumbRoot(),
    warm,
    index,
  ]
  // Reserve all aligned regions before growing memory. A later grow would
  // detach every view, including the immutable bind pose and topology.
  let next = wasm.__heap_base.value as number
  const reserve = (size: number) => {
    const at = next
    next += (size + 7) & ~7
    return at
  }
  const addresses = fixed.map((a) => reserve(a.byteLength))
  const [
    base,
    parent,
    digit,
    start,
    bone,
    weight,
    flat,
    nails,
    root,
    warmthAt,
    triangles,
  ] = addresses
  const floats = [3 * coarse, 8 * n, 3 * n, coarse].map((count) => [
    reserve(4 * count),
    count,
  ])
  const doubles = [17 * 12, 5, 16 * 8, 6 * 4, 6 * 6, 9].map((count) => [
    reserve(8 * count),
    count,
  ])
  const pages = Math.ceil((next - wasm.memory.buffer.byteLength) / 65536)
  if (pages > 0) wasm.memory.grow(pages)
  const { buffer } = wasm.memory
  fixed.forEach((a, i) => {
    new Uint8Array(buffer, addresses[i], a.byteLength).set(
      new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
    )
  })
  const [offsets, src, out, seen] = floats.map(
    ([at, count]) => new Float32Array(buffer, at, count),
  )
  const [turns, arm, spine, balls, shares, cubic] = doubles.map(
    ([at, count]) => new Float64Array(buffer, at, count),
  )
  const turn = (matrices: Float64Array) => {
    turns.set(matrices)
    wasm.turn(turns.byteOffset)
  }
  return {
    // Available from carry through the synchronous paint only. Normal
    // accumulation borrows it after the nail pressure has been read.
    scratch: src,
    normals(pos: Float32Array, ns: Float32Array) {
      src.set(pos)
      wasm.normals(n, index.length, triangles, src.byteOffset, out.byteOffset)
      ns.set(out)
    },
    carry(
      matrices: Float64Array,
      delta: Float32Array,
      sleeve: number[],
      mirror: number,
      to: Float32Array,
      surface?: Float32Array,
    ) {
      turn(matrices)
      offsets.set(delta)
      arm.set(sleeve)
      wasm.carry(
        n,
        base,
        parent,
        digit,
        start,
        bone,
        weight,
        offsets.byteOffset,
        arm.byteOffset,
        mirror,
        out.byteOffset,
        surface ? src.byteOffset : 0,
      )
      to.set(out)
      if (surface && surface !== src) surface.set(src)
    },
    paint(
      source: Float32Array,
      matrices: Float64Array,
      barsAt: Float64Array,
      spheres: Float64Array,
      weights: number[],
      bounce: number[],
      visibility: Float32Array,
      from: number,
      to: number,
      color: Float32Array,
    ) {
      if (source !== src) src.set(source.subarray(8 * from, 8 * to), 8 * from)
      if (from) seen.set(visibility)
      if (from < coarse) {
        turn(matrices)
        spine.set(barsAt)
        balls.set(spheres)
        shares.set(weights)
        wasm.light(
          from,
          Math.min(to, coarse),
          src.byteOffset,
          flat,
          start,
          bone,
          weight,
          spine.byteOffset,
          balls.byteOffset,
          shares.byteOffset,
          bars.sunk,
          bars.least,
          bars.over,
          seen.byteOffset,
        )
        visibility.set(seen)
      }
      cubic.set(bounce)
      wasm.paint(
        from,
        to,
        coarse,
        src.byteOffset,
        parent,
        seen.byteOffset,
        warmthAt,
        nails,
        root,
        cubic.byteOffset,
        out.byteOffset,
      )
      color.set(out.subarray(3 * from, 3 * to), 3 * from)
    },
  }
}

let ready: ReturnType<typeof prepare> | null | undefined
export function kernels() {
  if (ready === undefined) {
    try {
      ready = prepare()
    } catch {
      // Older engines, blocked WebAssembly and constrained memory use the JS sums.
      ready = null
    }
  }
  return ready
}
