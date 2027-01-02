import * as T from 'three/webgpu'
import {
  Fn,
  If,
  clamp,
  dot,
  exp,
  float,
  max,
  mix,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl'
import { sample } from './sample.ts'
import type { Point } from './music.ts'
import { digits, type HandReport } from './performance.ts'

// A hand hides part of the room from the guitar under it, and throws a shadow as
// soft as it is high. Both change slowly from place to place, so they are worked
// out once per frame for two square grids over the guitar, in instrument
// millimetres, and read back with one texture sample each.
const cells = 28,
  shape = { cells: 44, step: 8 }
const reach = 128
// Around a player most light comes from above: from the ceiling, the lamps and the
// upper half of the windows. On a guitar that is held, above is the side of the bass
// strings, and a little toward the nut, since a player raises the neck. So a hand
// takes more light from the wood below it than from the wood above. This is how much
// brighter than the middle of the room the very top is, and which way it lies.
const ceiling = 2
const raised = (25 * Math.PI) / 180,
  upX = Math.cos(raised),
  upZ = Math.sin(raised)

type Bar = [from: Point, to: Point, radius: number]
/** The hand as round bars: each bone of each digit, the palm and the forearm. */
function bars({ fingers, origin, arm }: HandReport): Bar[] {
  const wrist = origin.map((v, i) => v + 0.42 * (arm[i] - v)) as Point
  const beyond = origin.map((v, i) => v + 1.5 * (arm[i] - v)) as Point
  return [
    ...digits.flatMap((d) =>
      [0, 1, 2].map((j): Bar => [
        fingers[d][j],
        fingers[d][j + 1],
        (d === 'thumb' ? [13, 11, 10] : [10, 9, 8])[j] *
          (d === 'pinky' ? 0.8 : 1),
      ]),
    ),
    // Seen from below, the palm is a plate.
    [origin, wrist, 36],
    [wrist, beyond, 30],
  ]
}
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x))

function grid({ cells, step }: typeof shape, channels: 2 | 4) {
  const data = new Uint8Array(channels * cells * cells)
  const map = new T.DataTexture(
    data,
    cells,
    cells,
    channels === 2 ? T.RGFormat : T.RGBAFormat,
  )
  map.magFilter = map.minFilter = T.LinearFilter
  const corner = uniform(new T.Vector2())
  return {
    data,
    map,
    corner,
    at: (place: T.Node<'vec2'>) =>
      sample(map, place.sub(corner).div(cells * step)),
    // Keep the cells at fixed places, so that a moving hand never makes them swim.
    centre(x: number, z: number) {
      corner.value.set(
        step * Math.round(x / step - cells / 2),
        step * Math.round(z / step - cells / 2),
      )
      return corner.value
    },
    // Nothing may end abruptly at the edge of the grid.
    rim: Float32Array.from({ length: cells * cells }, (_, k) => {
      const i = k % cells,
        j = Math.floor(k / cells)
      return ease((Math.min(i, j, cells - 1 - i, cells - 1 - j) - 0.5) / 5)
    }),
  }
}

/** The shade of one hand on what lies between `high` and `low`, as far as `wide`
 *  millimetres to each side of the middle of the hand. */
export function handShade(high: number, low: number, wide = 160) {
  const air = { cells, step: (2 * wide) / cells }
  const sky = grid(air, 2),
    form = grid(shape, 4)
  const levels = [high, low]
  const hidden = levels.map(() => new Float32Array(air.cells ** 2))
  // How much of each cell the hand covers from above, how high it is there, and
  // how much of the lamp it covers.
  const cover = new Float32Array(shape.cells ** 2),
    height = new Float32Array(shape.cells ** 2),
    dark = new Float32Array(shape.cells ** 2)
  // Smears the height sideways and lengthways, weighed by how much is covered, so
  // that it goes on evenly past the hand. What looks it up there finds no step.
  const weight = new Float32Array(shape.cells ** 2)
  function carryOn() {
    const { cells } = shape
    const keep = 0.6
    for (let k = 0; k < weight.length; k++) {
      // Blend overlapping silhouettes before extending their heights beyond
      // the edge. Swapping the winning bone made a still reflection flicker.
      const density = weight[k]
      weight[k] = cover[k] + 1e-9
      if (density) height[k] *= weight[k] / density
    }
    const pass = (from: number, step: number) => {
      for (let n = 1, k = from + step; n < cells; n++, k += step) {
        weight[k] += keep * weight[k - step]
        height[k] += keep * height[k - step]
      }
    }
    for (let i = 0; i < cells; i++) {
      pass(i * cells, 1)
      pass(i * cells + cells - 1, -1)
    }
    for (let i = 0; i < cells; i++) {
      pass(i, cells)
      pass(cells * (cells - 1) + i, -cells)
    }
    for (let k = 0; k < weight.length; k++) height[k] /= weight[k]
  }
  const strength = uniform(0)
  // How far the lamp's light moves across the guitar for each millimetre down.
  const lean = uniform(new T.Vector2())
  let last = ''
  let above = 0
  const shift = uniform(new T.Vector2())
  // Whether these bars throw the only shadow of the hand there is.
  const alone = uniform(0)

  function hide(hand: Bar[], { x: x0, y: z0 }: T.Vector2) {
    const { cells, step } = air
    for (const h of hidden) h.fill(0)
    for (const [from, to, radius] of hand) {
      const x = to[0] - from[0],
        y = to[1] - from[1],
        z = to[2] - from[2]
      const long = Math.hypot(x, y, z) || 1
      const ux = x / long,
        uy = y / long,
        uz = z / long
      const least = radius * radius,
        half = 0.5 * radius
      for (let l = 0; l < 2; l++) {
        const dy = levels[l] - from[1],
          sum = hidden[l]
        if (dy >= 0 && dy >= y) continue
        const yy = dy * uy,
          high2 = dy * dy
        // The outermost cells stay empty.
        for (let j = 1; j < cells - 1; j++) {
          const dz = z0 + (j + 0.5) * step - from[2]
          const zz = yy + dz * uz,
            deep2 = high2 + dz * dz
          for (let i = 1, k = j * cells + 1; i < cells - 1; i++, k++) {
            const dx = x0 + (i + 0.5) * step - from[0]
            const along = dx * ux + zz
            const up = along * uy - dy
            if (up <= 0) continue
            // An endless bar hides its angular width, less where it stands low.
            // Its two ends take away what lies beyond them.
            const far2 = Math.max(least, dx * dx + deep2 - along * along)
            const rest = long - along
            const near = Math.sqrt(along * along + far2),
              end = Math.sqrt(rest * rest + far2)
            const share = ((half * up) / far2) * (along / near + rest / end)
            if (!above) {
              sum[k] += share
              continue
            }
            // How far up in the room the nearest part of the bar stands.
            const t = Math.min(1, Math.max(0, along / long))
            const gap = along < 0 ? near : rest < 0 ? end : Math.sqrt(far2)
            const high = ((dx - t * x) * upX + (dz - t * z) * upZ) / gap
            sum[k] += share * Math.max(0, 1 + above * high)
          }
        }
      }
    }
    for (let k = 0; k < sky.rim.length; k++)
      for (let l = 0; l < 2; l++)
        sky.data[2 * k + l] = Math.min(255, 127 * hidden[l][k] * sky.rim[k])
    sky.map.needsUpdate = true
  }
  // One bar seen along a line, as a soft stripe across the cells near it.
  function stripe(
    [from, to, radius]: Bar,
    { x: x0, y: z0 }: T.Vector2,
    soft: number,
    paint: (cell: number, share: number, along: number) => void,
  ) {
    const { cells, step } = shape
    const x = to[0] - from[0],
      z = to[2] - from[2]
    const flat = 1 / (x * x + z * z || 1)
    const wide = radius + soft
    const first = (a: number, b: number, zero: number) =>
      Math.max(0, Math.floor((Math.min(a, b) - wide - zero) / step))
    const last = (a: number, b: number, zero: number) =>
      Math.min(cells, Math.ceil((Math.max(a, b) + wide - zero) / step))
    const left = first(from[0], to[0], x0),
      right = last(from[0], to[0], x0),
      end = last(from[2], to[2], z0)
    for (let j = first(from[2], to[2], z0); j < end; j++)
      for (let i = left; i < right; i++) {
        const dx = x0 + (i + 0.5) * step - from[0],
          dz = z0 + (j + 0.5) * step - from[2]
        const t = Math.min(1, Math.max(0, (dx * x + dz * z) * flat))
        const u = dx - t * x,
          v = dz - t * z
        const off = u * u + v * v
        if (off >= wide * wide) continue
        paint(j * cells + i, ease((wide - Math.sqrt(off)) / (2 * soft)), t)
      }
  }
  function draw(hand: Bar[], corner: T.Vector2) {
    cover.fill(0)
    height.fill(0)
    weight.fill(0)
    dark.fill(0)
    for (const bar of hand) {
      const [from, to, radius] = bar
      stripe(bar, corner, 5, (k, share, t) => {
        cover[k] = Math.max(cover[k], share)
        weight[k] += share
        height[k] += share * (from[1] + t * (to[1] - from[1]))
      })
      if (!alone.value) continue
      // Along the light, and moved back so that the shadow stays on the grid.
      const cast = [from, to].map((p): Point => {
        const up = Math.max(0, p[1] - low)
        return [
          p[0] + lean.value.x * up - shift.value.x,
          p[1],
          p[2] + lean.value.y * up - shift.value.y,
        ]
      })
      const up = Math.max(0, (from[1] + to[1]) / 2 - low)
      const soft = 2.5 + 0.19 * up
      const most = Math.min(1, (1.25 * radius) / soft)
      stripe([cast[0], cast[1], radius * 1.1], corner, soft, (k, share) => {
        dark[k] = Math.max(dark[k], share * most)
      })
    }
    carryOn()
    for (let k = 0; k < form.rim.length; k++) {
      form.data[4 * k] = 255 * cover[k] * form.rim[k]
      form.data[4 * k + 1] = 255 * Math.min(1, Math.max(0, height[k] / reach))
      form.data[4 * k + 2] = 255 * dark[k] * form.rim[k]
    }
    form.map.needsUpdate = true
  }
  return {
    /** The share of the light at `p`, facing `face`, that the hand leaves, by colour. */
    open(
      p: T.Node<'vec3'>,
      face: T.Node<'vec3'>,
      weight: T.Node<'float'> = float(1),
    ) {
      const near = sky.at(p.xz as unknown as T.Node<'vec2'>)
      const hidden = mix(
        near.r,
        near.g,
        clamp(p.y.sub(high).div(low - high), 0, 1),
      ).mul(2)
      // The hand hides the windows and lamps of a room before it hides the floor.
      const amount = float(1)
        .sub(exp(hidden.mul(hidden.mul(5).add(2)).negate()))
        .mul(clamp(face.y.mul(0.6).add(0.4), 0, 1))
        .mul(strength)
        .mul(weight)
      // Skin gives a little warm light back.
      return float(1).sub(amount.clamp(0, 1).mul(vec3(0.9, 0.93, 0.95)))
    },
    /** The share of the lamp that the hand leaves at `p`, where no shadow map tells. */
    lamp: (p: T.Node<'vec3'>) =>
      Fn(() => {
        const left = float(1).toVar()
        If(alone.greaterThan(0), () => {
          const place = p.xz.add(lean.mul(p.y.sub(low))).sub(shift)
          left.subAssign(
            form
              .at(place as unknown as T.Node<'vec2'>)
              .b.mul(strength)
              .mul(0.86)
              .mul(alone),
          )
        })
        return left
      })(),
    /** The share of a reflection along `ray` that the hand leaves in view, by colour. */
    mirror(p: T.Node<'vec3'>, ray: T.Node<'vec3'>) {
      const slope = ray.xz.div(max(ray.y, 0.25))
      const meet = (up: T.Node<'float'>) =>
        form.at(
          p.xz.add(slope.mul(max(up.sub(p.y), 0))) as unknown as T.Node<'vec2'>,
        )
      const seen = meet(meet(float(34)).g.mul(reach)).r
      // In its place the lacquer shows skin, which is darker than the room and warm.
      return float(1).sub(
        vec3(0.66, 0.76, 0.81)
          .mul(seen)
          .mul(smoothstep(0.05, 0.35, ray.y))
          .mul(strength),
      )
    },
    /** Where the lamp stands, seen from the guitar, and whether it has a shadow map. */
    direction(
      offset: T.Vector3,
      mapped: boolean | number = true,
      performing = false,
    ) {
      alone.value = 1 - Number(mapped)
      above = performing ? ceiling : 0
      lean.value.set(-offset.x, -offset.z).divideScalar(Math.max(1, offset.y))
      shift.value.copy(lean.value).multiplyScalar(50)
    },
    set(pose?: HandReport, opacity = 1) {
      strength.value = pose ? opacity : 0
      if (!pose) return
      const [x, , z] = pose.origin
      const toward = (i: number) =>
        pose.origin[i] + 0.3 * (pose.arm[i] - pose.origin[i])
      const hand = bars(pose)
      const now = [...hand, ...lean.value, alone.value > 0, above].join()
      if (now === last) return
      last = now
      // Below the hand and toward the bridge, where the view of the picking hand shows it.
      hide(hand, sky.centre(x + 0.15 * wide * above, z + 0.12 * wide * above))
      draw(hand, form.centre(toward(0), toward(2)))
    },
    dispose() {
      sky.map.dispose()
      form.map.dispose()
    },
  }
}

/** A hand wrapped around the neck, for the wood that faces its palm. */
export function gripShade() {
  const grip = [13, 17, 24].map((radius) => ({
    from: uniform(new T.Vector3(0, 1000, 0)),
    line: uniform(new T.Vector3(0, 0, 1)),
    radius,
  }))
  const strength = uniform(0)
  return {
    open(p: T.Node<'vec3'>, face: T.Node<'vec3'>) {
      let sky: T.Node<'float'> = float(1)
      for (const { from, line, radius } of grip) {
        const reach = p.sub(from)
        const along = clamp(dot(reach, line).div(dot(line, line)), 0, 1)
        const toward = line.mul(along).sub(reach)
        const far = max(toward.length(), radius)
        const turned = clamp(dot(face, toward).div(far).mul(0.8).add(0.2), 0, 1)
        sky = sky.mul(float(1).sub(turned.mul(radius).div(far).mul(0.88)))
      }
      return mix(float(1), sky, strength)
    },
    set(pose?: HandReport, opacity = 1) {
      strength.value = pose ? opacity : 0
      if (!pose) return
      const { thumb, index, pinky } = pose.fingers
      const ends = [
        [thumb[1], thumb[3]],
        [index[0], pinky[0]],
        [pose.origin, pose.arm],
      ]
      ends.forEach(([a, b], i) => {
        const { from, line } = grip[i]
        from.value.fromArray(a)
        line.value.fromArray(b).sub(from.value)
      })
    },
  }
}
