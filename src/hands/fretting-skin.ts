import { Ray } from 'three/webgpu'
import {
  digits,
  clamp,
  pressedBy,
  smooth,
  tapHold,
  type Playing,
  type StringPose,
} from '../performance.ts'
import { bare } from '../garment.ts'
import { V, type Pose } from './math.ts'
import { anatomy, forearm, distalTriangles } from './bind.ts'
import {
  ask,
  cage,
  carry,
  digitOf,
  flexes,
  laid,
  shaded,
  patches,
  search,
  shapesOf,
  type Pieces,
  tighten,
  wring,
} from './flesh.ts'
import { computeFor } from './compute.ts'
import { bow } from './wrist.ts'
import { bony } from './knuckles.ts'
import { type skin } from './skin.ts'
import { finish, paint, segments, show, surface } from './shade.ts'
import {
  fitBody,
  fitFingerboard,
  fitHeadstock,
  Parting,
  separatePads,
} from './pad-spacing.ts'

type Mesh = ReturnType<typeof skin>
// How pale the skin of each vertex is that something presses.
const pale = new Float64Array(65536)
// Rest the opposing thumb against the same half-ellipse used by
// the Blender neck loft. Preserve the pad shoulders past the edge.
function restOnNeck(
  dst: Float32Array,
  list: Uint16Array,
  first: number,
  last: number,
  { width, scale }: Playing['spec'],
  neckEnd: number,
) {
  for (let l = first; l < last; l++) {
    const i = list[l],
      k = 3 * i
    const Y = dst[k + 1],
      Z = dst[k + 2]
    if (!(Z >= 0 && Z <= neckEnd && Y < -5.9)) continue
    const half = 0.5 * width[0] + ((width[1] - width[0]) * Z) / scale
    const t = dst[k] / half
    const back =
      -5.9 - (15 + (3 * Z) / neckEnd) * Math.sqrt(Math.max(0, 1 - t * t))
    const delta = Math.max(
      0,
      Y - back + 0.1 + 0.3 * smooth((Math.abs(t) - 0.42) / 0.24),
    )
    if (!(delta > 0)) continue
    dst[k + 1] = Y - delta * smooth((1 - Math.abs(t)) / 0.13)
    pale[i] = clamp(delta * 0.45)
  }
}
const ease = (x: number) => {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x
  return t * t * (3 - 2 * t)
}
// What each string that is pressed does to the skin on it, as so many numbers in a row.
const each = 9
const wiresOf = (rows: StringPose[]) =>
  Float64Array.from(
    rows.flatMap(({ pad, wire, radius, pressure, compression }) => [
      ...pad,
      radius,
      15 + 34 * Math.sqrt(pressure),
      compression / 0.44,
      Math.min(1, compression / 0.44),
      // Skin swells no further than this along it: there it rings.
      wire[2] + 2,
      1.6 + 2 * radius ** 2,
    ]),
  )
// Flatten the soft pad around each wire while retaining its curved sides.
// The small ridge under the string is a shallow compression groove.
function press(
  dst: Float32Array,
  list: Uint16Array,
  first: number,
  last: number,
  wires: Float64Array,
  others: StringPose[],
  grooved: boolean,
) {
  const { nail, pulp } = anatomy()
  for (let l = first; l < last; l++) {
    const i = list[l],
      k = 3 * i
    let X = dst[k],
      Y = dst[k + 1],
      Z = dst[k + 2]
    if (grooved && !nail[i])
      for (let w = 0; w < wires.length; w += each) {
        const dy = Y - wires[w + 1]
        if (dy > 3.5) continue
        const dx = X - wires[w],
          dz = Z - wires[w + 2]
        const d2 = dx * dx + dz * dz
        if (d2 > 49) continue
        const strength = clamp(1 - d2 / wires[w + 4]) * wires[w + 5]
        const floor =
          wires[w + 3] * Math.exp((-dx * dx) / 1.85) - 0.042 + dz * 0.016
        const depth = Math.max(0, floor - dy)
        Y += depth * strength
        // Conserve some pad volume on both shoulders of the compression
        // groove. A narrow relief line follows the actual wire diameter.
        X += 0.085 * dx * depth * strength
        Z += 0.045 * dz * depth * strength
        pale[i] = strength * clamp(1 - dy / 3.5)
      }
    // The whole tip sinks a little around its strings, and wires and board stop it there.
    const soft = pulp[i]
    if (soft) {
      let sink = 0,
        floor = -Infinity,
        awayX = 0,
        awayZ = 0,
        wider = 0
      for (let w = 0; w < wires.length; w += each) {
        const dy = Y - wires[w + 1]
        if (dy <= 0 || dy >= 10) continue
        const dx = X - wires[w],
          dz = Z - wires[w + 2],
          load = wires[w + 6]
        const across = Math.abs(dx),
          off = Math.abs(dz)
        // The pad swells on either side of the string, but not past the fret,
        // where the string rings. Between two strings one swells against the other.
        if (dy < 9 && off < 9 && Z < wires[w + 7])
          wider +=
            Math.sign(dx) *
            (0.5 *
              load *
              soft *
              ease(dy) *
              ease((9 - dy) / 6) *
              ease(across / 5) *
              ease((9 - off) / 5) *
              ease((wires[w + 7] - Z) / 3))
        // Nothing sinks onto the string beside it, nor past the nut.
        if (across >= 7.4 || off >= 14 || Z <= 1) continue
        const far = Math.hypot(dx, dz)
        const deep =
          1.2 *
          soft *
          ease((10 - dy) / 8) *
          ease((14 - far) / 7) *
          ease((7.4 - across) / 3.4) *
          ease((Z - 1) / 3) *
          load
        if (deep > sink) {
          sink = deep
          awayX = (0.4 * dx) / (far || 1)
          awayZ = dz / (far || 1)
        }
      }
      if (sink) {
        // It lies on the wires without sinking into them.
        for (let w = 0; w < wires.length; w += each) {
          const dx = X - wires[w],
            dy = Y - wires[w + 1]
          if (dy <= 0) continue
          const wire =
            0.02 + 1.15 * wires[w + 3] * Math.exp((-dx * dx) / wires[w + 8])
          floor = Math.max(floor, wires[w + 1] + Math.min(dy, wire))
        }
        const over = Y - sink - floor
        const y = Math.min(
          Y,
          floor + 0.5 * (over + Math.hypot(over, 0.3 * Math.min(1, sink))),
        )
        // What the board pushes back goes out to the sides.
        const back = 0.1 * Math.max(0, sink - (Y - y))
        X += back * awayX
        Z += back * awayZ
        Y = y
      }
      // It leaves room for the string beside it.
      if (wider)
        for (const { wire, saddle, radius } of others) {
          const u = (Z - wire[2]) / (saddle[2] - wire[2])
          const dx = X - wire[0] - (saddle[0] - wire[0]) * u
          if (Math.abs(dx) >= radius + 2.8) continue
          const dy = Y - wire[1] - (saddle[1] - wire[1]) * u
          wider *= ease((Math.hypot(dx, dy) - radius - 0.3) / 2.5)
        }
      X += wider
    }
    dst[k] = X
    dst[k + 1] = Y
    dst[k + 2] = Z
  }
}
// What the skin of some vertices is painted from.
function redden(
  source: Float32Array,
  dst: Float32Array,
  list: Uint16Array,
  first: number,
  last: number,
  digit: number,
  wires: StringPose[],
) {
  const { front } = anatomy()
  for (let l = first; l < last; l++) {
    const i = list[l],
      k = 3 * i,
      s = 8 * i
    let blanch = pale[i]
    if (front[i])
      for (let w = 0; w < wires.length; w++)
        blanch = Math.max(blanch, front[i] * Math.min(1, wires[w].pressure))
    shaded(i)
    source[s] = dst[k]
    source[s + 1] = dst[k + 1]
    source[s + 2] = dst[k + 2]
    source[s + 7] = digit + 0.9 * blanch
  }
}
// Where the neck ends that the thumb rests on.
const endOf = ({ spec }: Playing) => {
  const join = spec.joint ?? (spec.id === 'electric' ? 17 : 14)
  return spec.scale * (1 - 2 ** (-join / 12)) + 10
}
// What the bones alone make of the skin.
function carried(pose: Pose, o: Playing, mesh?: Mesh) {
  const phi = flexes(pose.bones)
  const arm = forearm(
    V(pose.report.wrist).distanceTo(V(pose.report.elbow)),
    o.rig?.body?.visible ? bare.fret : undefined,
  )
  const straight = tighten(phi, cage(phi, mesh && shapesOf(mesh)))
  const offsets = bow(pose.bones, bony(phi, straight, true), arm)
  return { offsets: wring(pose.bones, offsets), arm }
}
// How many pieces the skin is painted in where the graphics chip cannot do it.
const pieces = 4
/**
 * The skin of the fretting hand. A hand that hardly moves is `held`: then its
 * fingers give way to each other as they did before, unless that is to be worked
 * out `anew`. Where the graphics chip cannot paint it, what comes back paints it, a
 * piece at a time.
 */
export function deformFretting(
  mesh: Mesh,
  pose: Pose,
  o: Playing,
  rows: StringPose[],
  probe: boolean,
  held = false,
  anew = true,
): (() => void)[] {
  touch(mesh, pose, o, rows, probe, held && !anew)
  if (probe) return []
  const [, mc, ip, end] = pose.report.fingers.thumb.map(V)
  const bend = ip.clone().sub(mc).angleTo(end.clone().sub(ip))
  mesh.userData.thumbFold.value = 0.44 + 0.48 * smooth(bend / 1.05)
  const near = segments(pose.report.fingers)
  if (!held || computeFor(mesh)) finish(mesh, near, o, endOf(o))
  else show(mesh, laid(), near, o, endOf(o), anew)
  if (!held || !anew || computeFor(mesh)) return []
  const { n } = anatomy()
  const cut = (i: number) => Math.round((n * i) / pieces)
  // The other hand moves its bones before the last piece is painted.
  const turns = laid().turns.slice()
  return Array.from(
    { length: pieces },
    (_, i) => () => paint(mesh, near, turns, cut(i), cut(i + 1)),
  )
}
function touch(
  mesh: Mesh,
  pose: Pose,
  o: Playing,
  rows: StringPose[],
  probe: boolean,
  again: boolean,
) {
  const { p } = anatomy()
  // The tap belongs to the other hand. Deform the fretting pad around
  // its own wire, including when both hands use the same named finger.
  if (o.rig?.pick?.fingers && o.strokes?.some((h) => h.hold))
    rows = rows.map((row) => {
      const hit = o.strokes?.find(
        (h) => h.string === row.string && h.age >= 0 && !h.ended,
      )
      const hold = hit && tapHold(o, hit, row.fret)
      return hold ? pressedBy(o, { string: row.string, ...hold }) : row
    })
  const restThumb =
    !rows.some((r) => r.finger === 'thumb') &&
    !o.rig?.fret?.fingers?.thumb &&
    !o.rig?.fret?.origin &&
    !o.rig?.fret?.wrist &&
    !o.rig?.fret?.offset &&
    !o.rig?.fret?.rotation
  const neckEnd = endOf(o)
  const chip = !probe && !!computeFor(mesh)
  // What the skin is painted from, which stays as it was until it is painted again.
  const source = probe || (again && !chip) ? undefined : surface(mesh)
  const { offsets, arm } = carried(pose, o, probe ? undefined : mesh)
  const dst = mesh.geometry.attributes.position.array as Float32Array
  carry(pose.bones, offsets, arm, dst, 1, source, undefined, chip)
  const pressed = digits.map((finger) =>
    rows.filter((row) => row.pressure && row.finger === finger),
  )
  const others = digits.map((finger) =>
    rows.filter((row) => row.finger !== finger),
  )
  mesh.scale.z = 1
  // Only a thumb at rest on the neck and the fingers on a string touch anything.
  const all = patches()
  const { skin: list, from } = all
  const near = (
    { bone: on, reach, close, middle, front, pulp, nail }: Pieces,
    g: number,
  ) => {
    const bone = on[g],
      by = close[g],
      at = 3 * middle[g]
    const d = digitOf[bone]
    if (d < 0 || (!d && !restThumb && !pressed[0].length)) return false
    const x = dst[at],
      y = dst[at + 1],
      z = dst[at + 2]
    if (
      !d &&
      restThumb &&
      y < by - 5.9 &&
      z > -by &&
      z < neckEnd + by &&
      // No nearer to the round back of the neck than this.
      18 * Math.hypot(x / (0.5 * o.spec.width[1]), (y + 5.9) / 18) < 18.5 + by
    )
      return true
    const rows = pressed[d]
    if (!rows.length) return false
    if (front[g]) return true
    // Of a finger the soft tip sinks, all other skin only where the string lies, and
    // of the links before it only the first finger's.
    const soft = pulp[g]
    if (
      !soft &&
      (nail?.[g] || !(bone === 5 || bone === 6 || (bone - 4) % 3 === 0))
    )
      return false
    // The soft tip swells sideways however far off the string is, so that the reach of
    // a patch decides how much of it does.
    const wide = (soft ? 14 + reach[g] : 7 + by) ** 2,
      high = (soft ? 10 : 3.5) + by
    for (const { pad } of rows)
      if (y - pad[1] < high && (x - pad[0]) ** 2 + (z - pad[2]) ** 2 < wide)
        return true
    return false
  }
  const touched = search(all, near)
  ask(touched)
  const wires = pressed.map(wiresOf)
  for (const g of touched) {
    const bone = all.bone[g],
      d = digitOf[bone]
    const first = from[g],
      last = from[g + 1]
    for (let l = first; l < last; l++) pale[list[l]] = 0
    if (restThumb && bone <= 4)
      restOnNeck(dst, list, first, last, o.spec, neckEnd)
    // A string presses into the tips, and into the links before the first finger's.
    const grooved = (bone - 4) % 3 === 0 || bone === 5 || bone === 6
    if (pressed[d].length && (grooved || all.pulp[g]))
      press(dst, list, first, last, wires[d], others[d], grooved)
    if (source) redden(source, dst, list, first, last, d, pressed[d])
  }
  layBarre(dst, pressed, o, source)
  if (source && !chip) dimAtNeck(source, o.spec, neckEnd)
  const parting: Parting = (mesh.userData.parting ??= new Parting())
  if (again) parting.repeat(dst)
  else
    separatePads(
      dst,
      mesh.geometry.attributes.digitId.array as Uint8Array,
      p,
      pose.report.fingers,
      1,
      undefined,
      undefined,
      probe ? undefined : parting,
    )
  if (o.rig?.fret?.origin || o.rig?.fret?.wrist) return
  fitFingerboard(dst, o.spec, restThumb ? pose.brace : 0)
  fitHeadstock(dst, o.spec)
  fitBody(dst, o.spec)
}
// The neck takes light from the skin just above it and close around it.
function dimAtNeck(
  source: Float32Array,
  { width, scale }: Playing['spec'],
  neckEnd: number,
) {
  const wider = (width[1] - width[0]) / scale
  const { skin, from, middle, reach } = patches()
  for (let g = 0; g < middle.length; g++) {
    const at = 8 * middle[g],
      by = reach[g]
    // Further off than 40 mm there is nothing left to see.
    if (
      source[at + 1] > 40 + by ||
      source[at + 2] < -by ||
      source[at + 2] > 480 + by
    )
      continue
    for (let l = from[g]; l < from[g + 1]; l++) {
      const s = 8 * skin[l]
      const Z = source[s + 2]
      if (!(Z >= 0 && Z < 480)) continue
      const X = source[s],
        Y = source[s + 1]
      const half = 0.5 * (width[0] + wider * Z)
      let above = 40
      if (Y > 0) {
        if (Math.abs(X) < half + 3) above = Y
      } else if (Z < neckEnd) {
        const across = X / half,
          deep = Math.min(0, Y + 5.9) / 16.5
        above = Math.max(0, Math.sqrt(across * across + deep * deep) - 1) * 18
      }
      if (above < 40) source[s + 3] = 0.75 * Math.exp(-above * 0.19)
    }
  }
}
// At the edge of a rolling pad, nearby vertices can lie on opposite
// sides of a crease. Measure the actual triangle over the wire there.
function padGap(pos: Float32Array, digit: number, row: StringPose) {
  const origin = V(row.pad)
  origin.y -= 8
  const ray = new Ray(origin, V([0, 1, 0]))
  const a = V(),
    b = V(),
    c = V(),
    p = V()
  const faces = distalTriangles(digit)
  let h = Infinity
  for (let i = 0; i < faces.length; i += 3) {
    a.fromArray(pos, 3 * faces[i])
    b.fromArray(pos, 3 * faces[i + 1])
    c.fromArray(pos, 3 * faces[i + 2])
    if (
      (a.x < origin.x && b.x < origin.x && c.x < origin.x) ||
      (a.x > origin.x && b.x > origin.x && c.x > origin.x)
    )
      continue
    if (ray.intersectTriangle(a, b, c, false, p)) h = Math.min(h, p.y)
  }
  return h - row.pad[1] - row.radius + 0.045
}
// Between its pads a finger is hollow under the creases. Pressed flat across
// several strings, the flesh there spreads down onto the wire.
function layBarre(
  pos: Float32Array,
  pressed: StringPose[][],
  o: Playing,
  source?: Float32Array,
) {
  const all = patches()
  const { skin, from, nail } = all
  for (const [d, rows] of pressed.entries()) {
    if (!rows.length) continue
    const rolling = rows.length === 1
    const covering = rolling
      ? (o.legato?.find((n) => n.roll && n.finger === d)?.amount ?? 0)
      : 1
    if (!covering) continue
    const near: number[] = []
    const over = ({ bone, middle, reach }: Pieces, g: number) => {
      if (digitOf[bone[g]] !== d) return false
      const [x, y, z] = pos.subarray(3 * middle[g], 3 * middle[g] + 3),
        by = reach[g]
      return (
        y <= 9 + by &&
        rows.some(({ pad }) => Math.hypot(x - pad[0], z - pad[2]) < 9 + by)
      )
    }
    const under = search(all, over).filter((g) => !nail[g])
    ask(under)
    for (const g of under) {
      for (const i of skin.subarray(from[g], from[g + 1]))
        if (pos[3 * i + 1] < 9) near.push(i)
    }
    for (const row of rows) {
      const wire = row.pad[1] + row.radius
      // The finger supporting a hammer also rolls as the other finger reaches past it.
      const hammer =
        rows.length === 2 &&
        Math.abs(rows[0].string - rows[1].string) === 1 &&
        o.legato?.some(
          (n) => n.supports && n.string === row.string && n.fret > row.fret,
        )
      const exact = rolling || hammer
      let room = 3.8
      for (let pass = 0; pass < (exact ? 2 : 1); pass++) {
        let gap = 0
        if (exact) {
          gap = padGap(pos, d, row)
          if (!Number.isFinite(gap)) break
        } else {
          let sum = 0
          for (const i of near) {
            const dx = pos[3 * i] - row.pad[0],
              dz = pos[3 * i + 2] - row.pad[2],
              dy = pos[3 * i + 1] - wire
            const d2 = dx * dx + dz * dz
            if (d2 > 4 || dy > 5) continue
            const w = Math.exp(-2 * d2)
            gap += w * dy
            sum += w
          }
          gap = gap / sum + 0.06
        }
        if (!(gap > 0) && !(hammer && gap < -0.06)) break
        const sag =
          Math.max(-0.55, Math.min(gap, room)) *
          Math.min(1, row.pressure * 2) *
          covering
        room -= Math.abs(sag)
        for (const i of near) {
          const k = 3 * i
          const dx = pos[k] - row.pad[0],
            dz = pos[k + 2] - row.pad[2],
            dy = pos[k + 1] - wire
          const far = (dx * dx) / 42 + (dz * dz) / 80
          if (far >= 1) continue
          const deep =
            sag * smooth(1.3 * (1 - far)) * clamp(1.1 - (dy - gap) / 7)
          pos[k + 1] -= deep
          if (!source) continue
          shaded(i)
          source[8 * i + 1] = pos[k + 1]
        }
        if (room <= 0 || Math.abs(gap) < 0.1) break
      }
    }
  }
}
