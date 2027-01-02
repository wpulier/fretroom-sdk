import * as T from 'three/webgpu'
import {
  digits,
  clamp,
  smooth,
  loadTime,
  drawFraction,
  type Playing,
  type HandReport,
  type StringPose,
} from '../performance.ts'
import { bare } from '../garment.ts'
import { anatomy, forearm } from './bind.ts'
import {
  ask,
  cage,
  carry,
  digitOf,
  flexes,
  patches,
  search,
  shaded,
  shapesOf,
  tighten,
  type Pieces,
} from './flesh.ts'
import { computeFor } from './compute.ts'
import { bow } from './wrist.ts'
import { bony } from './knuckles.ts'
import { fill } from './web.ts'
import { type skin } from './skin.ts'
import { finish, segments, surface } from './shade.ts'
import { separatePads, type Held } from './pad-spacing.ts'
import { beyondEdge } from './blade.ts'
import { palmRest } from './picking-stroke.ts'
import { meeting } from './fingerstyle.ts'

// Contact probes only sample the distal triangles of the digits in play.
const plans = new Map<number, Uint16Array>()
function contactMesh(mask: number) {
  let list = plans.get(mask)
  if (!list) {
    const { id, index, n } = anatomy()
    const needed = new Uint8Array(n)
    for (let i = 0; i < index.length; i += 3) {
      const bone = id[4 * index[i]]
      if (bone < 4 || (bone - 4) % 3 || !(mask & (1 << ((bone - 4) / 3))))
        continue
      needed[index[i]] = needed[index[i + 1]] = needed[index[i + 2]] = 1
    }
    const vertices = []
    for (let i = 0; i < n; i++) if (needed[i]) vertices.push(i)
    plans.set(mask, (list = new Uint16Array(vertices)))
  }
  return list
}

// How far the blade presses each point of the skin, and how much it stands
// between the thumb and the index there. Everywhere else both are nought.
const grasp: Held = {
  pressed: new Float32Array(3 * 65536),
  wall: new Float32Array(65536),
  at: new Uint16Array(65536),
  count: 0,
}
type Frame = {
  report: HandReport
  bones: T.Matrix4[]
  squeeze?: {
    point: T.Vector3
    normal: T.Vector3
    along: T.Vector3
    amount: number
  }
}
export function deformPicking(
  mesh: ReturnType<typeof skin>,
  pose: Frame,
  o: Playing,
  rows: StringPose[],
  pick?: T.Mesh,
  probe = false,
  hybrid = false,
  mask = 0,
) {
  mesh.scale.z = -1
  const { p, nail, front } = anatomy()
  const dst = mesh.geometry.attributes.position.array as Float32Array
  const arm = forearm(
    new T.Vector3(...pose.report.wrist).distanceTo(
      new T.Vector3(...pose.report.elbow),
    ),
    o.rig?.body?.visible ? bare.pick : undefined,
  )
  const normal = pick
    ? new T.Vector3(0, 0, 1).applyQuaternion(pick.quaternion)
    : pose.squeeze?.normal
  const along = pick
    ? new T.Vector3(0, 1, 0).applyQuaternion(pick.quaternion)
    : pose.squeeze?.along
  // The middle of the grip, 14 mm up from the point of the pick.
  const grip = pick
    ? pick.position.clone().addScaledVector(along!, 14)
    : pose.squeeze?.point
  const across = normal && new T.Vector3().crossVectors(along!, normal)
  const pressure = pose.squeeze?.amount ?? 1
  // The skin that holds the pick, unless its finger is posed by hand.
  const free = (name: 'thumb' | 'index') => {
    const by = o.rig?.pick?.fingers?.[name]
    return normal && !by?.target && !by?.joints && !by?.offset ? 1 : 0
  }
  const held = new Uint8Array(17)
  held[4] = free('thumb')
  held[6] = held[7] = free('index')
  const tapping = !pick && o.rig?.pick?.fingers?.index?.target
  const boardEnd = o.spec.scale * (1 - 2 ** (-o.spec.frets / 12))
  // The pad springs back as soon as the wire slips free. Blood returns more
  // slowly. Evaluate the tail in score time so a seek, loop or dropped frame
  // cannot leave a previous pose painted onto this one.
  const recovery = 68
  const contacts =
    !pick || hybrid
      ? (o.strokes ?? []).flatMap((h) => {
          const finger = h.player ?? o.rig?.plectrum?.player
          if (
            !finger ||
            finger === 'pick' ||
            h.missed ||
            h.release?.energy === 0 ||
            h.type === 'hammer' ||
            h.type === 'pull' ||
            h.age < -loadTime(h) ||
            h.age >= recovery ||
            o.rig?.pick?.fingers?.[finger]?.target
          )
            return []
          const row = rows[6 - h.string]
          const effort = h.velocity ?? 0.85
          const load = h.age > 0 ? 1 - smooth(h.age / 7) : drawFraction(h)
          const amount = effort * load
          const peak = h.release?.intensity ?? effort
          const color =
            peak *
            (0.72 * load +
              0.28 * (h.age > 0 ? 1 - smooth(h.age / recovery) : load))
          return [{ bone: 4 + digits.indexOf(finger) * 3, row, amount, color }]
        })
      : []
  // Each active pad owns one wire. Constrain the underside of the skin
  // against adjacent vibrating strings in the same frame. Do not force a
  // contact on the target or alter a manually posed finger.
  const targetWire = new Int8Array(17)
  const nearest = new Float64Array(digits.length)
  for (const h of [...(o.strokes ?? []), ...(o.damping ?? [])]) {
    const finger = h.player ?? o.rig?.plectrum?.player
    if (
      !finger ||
      finger === 'pick' ||
      h.type === 'hammer' ||
      h.type === 'pull' ||
      Math.abs(h.age) > 55
    )
      continue
    const digit = digits.indexOf(finger)
    const b = 4 + 3 * digit
    const cfg = o.rig?.pick?.fingers?.[finger]
    if (cfg?.target || cfg?.joints || cfg?.offset) continue
    // A recovering brush can still be in the clearance window when the
    // pad plants for its next pluck. Give that draw its own wire, or the
    // neighbouring-string constraint will lift the pad off the new note.
    // Keep a stroke at breakaway ahead of any overlapping preparation.
    const age = Math.abs(h.age)
    const draw = h.type === 'pluck' && h.age < 0 && h.age >= -loadTime(h)
    const distance = age < 8 ? age : draw ? 8 : Infinity
    if (!targetWire[b] || distance < nearest[digit]) {
      nearest[digit] = distance
      targetWire[b - 1] = targetWire[b] = h.string
    }
  }
  // From the middle of that wire to the pad on it.
  const out = digits.map((name, i) =>
    targetWire[4 + 3 * i] ? meeting(o, rows, name).out : undefined,
  )
  // This hand always paints to completion before another hand is posed.
  // The fretting hand keeps its own surface for paint spread across frames.
  const source = probe ? undefined : surface(mesh, true)
  const { pressed: squeeze, wall } = grasp
  while (grasp.count) {
    const k = grasp.at[--grasp.count]
    squeeze.fill(0, 3 * k, 3 * k + 3)
    wall[k] = 0
  }
  const ids = probe && mask ? contactMesh(mask) : undefined
  const phi = flexes(pose.bones)
  const chip = !probe && !!computeFor(mesh)
  const straight = tighten(phi, cage(phi, probe ? undefined : shapesOf(mesh)))
  carry(
    pose.bones,
    bow(pose.bones, fill(phi, bony(phi, straight)), arm),
    arm,
    dst,
    -1,
    source,
    ids,
    chip,
  )
  // Only what holds the pick, plucks or taps can touch anything here.
  const touches = held.slice()
  if (pick) touches[4] = touches[7] = 1
  if (tapping) touches[7] = 1
  for (const { bone } of contacts) touches[bone] = 1
  targetWire.forEach((s, bone) => s && (touches[bone] = 1))
  const covers = o.spec.id === 'electric'
  const heel = covers && !probe && !!pick && !!palmRest(o)
  const all = patches(ids)
  const { skin: list, from } = all
  // Whether any skin of this piece can be near what its bone touches.
  const near = (
    { bone: on, close: reach, middle, front }: Pieces,
    g: number,
  ) => {
    const bone = on[g],
      by = reach[g],
      c = 3 * middle[g]
    const X = dst[c],
      Y = dst[c + 1],
      Z = -dst[c + 2]
    if (
      heel &&
      Y < 16 + by &&
      X > 26 - by &&
      X < 90 + by &&
      Z > 590 - by &&
      Z < 647 + by
    )
      return true
    if (covers && Y < 0.65 + by && Z > 468 - by && Z < 620 + by) return true
    if (!touches[bone]) return false
    if (held[bone] && normal && grip) {
      const x = X - grip.x,
        y = Y - grip.y,
        z = Z - grip.z
      const h = x * normal.x + y * normal.y + z * normal.z
      if (
        Math.abs(h + (bone === 4 ? -2.5 : 2.5)) < 7.5 + by &&
        x * x + y * y + z * z < (24 + by) ** 2
      )
        return true
    }
    if (
      front[g] &&
      ((pick && bone <= 7) || contacts.some((c) => c.bone === bone))
    )
      return true
    for (const { bone: b, row } of contacts)
      if (
        b === bone &&
        Math.abs(X - row.pick[0]) < 4 + by &&
        Math.abs(Z - row.pick[2]) < 6 + by &&
        Y - row.pick[1] - row.radius < 3 + by
      )
        return true
    if (targetWire[bone] && Y < 12 + by && Z > boardEnd - by) return true
    return !!tapping && bone === 7 && Y < 4 + by && Z > -by && Z < boardEnd + by
  }
  const touched = search(all, near)
  ask(touched)
  for (const g of touched) {
    const bone = all.bone[g]
    for (let l = from[g]; l < from[g + 1]; l++) {
      const k = list[l]
      const r = k * 3
      const Z = -dst[r + 2]
      if (
        !(heel && Z > 590 && Z < 647 && dst[r + 1] < 16) &&
        !touches[bone] &&
        !(Z > 468 && Z < 620 && dst[r + 1] < 0.65)
      )
        continue
      let X = dst[r],
        Y = dst[r + 1]
      let contact = 0
      if (held[bone] && !nail[k] && normal && grip) {
        const s = bone === 4 ? -1 : 1
        const x = X - grip.x,
          y = Y - grip.y,
          z = Z - grip.z
        const h = s * (x * normal.x + y * normal.y + z * normal.z)
        if (h < 5 && h > -10) {
          const past = Math.max(
            0,
            beyondEdge(
              x * across!.x + y * across!.y + z * across!.z,
              x * along!.x + y * along!.y + z * along!.z + 14,
            ) - 0.6,
          )
          contact =
            pressure *
            smooth((24 - Math.hypot(x, y, z)) / 6) *
            smooth((5 - h) / 4)
          wall[k] = contact * (1 - smooth(past / 2))
          // Skin lies flat on the pick. Past its edge the finger closes around it.
          const gap = 0.537 - h - (Math.hypot(0.6 * past, 0.7) - 0.7)
          const d =
            s *
            contact *
            (gap + Math.hypot(gap, 0.06 + 0.3 * smooth(past / 2))) *
            0.5
          squeeze[r] = d * normal.x
          squeeze[r + 1] = d * normal.y
          squeeze[r + 2] = -d * normal.z
          grasp.at[grasp.count++] = k
        }
      }
      if (!nail[k] && contacts.length)
        for (const { bone: b, row, amount } of contacts) {
          if (b !== bone) continue
          const dx = X - row.pick[0],
            dz = Z - row.pick[2],
            dy = Y - row.pick[1] - row.radius
          if (Math.abs(dx) > 4 || Math.abs(dz) > 6 || dy > 3) continue
          const load =
            amount *
            smooth(1 - Math.abs(dz) / 6) *
            smooth(1 - Math.abs(dx) / 4) *
            smooth(1 - dy / 3)
          X += 0.045 * dx * load
          Y += load * Math.max(0, Math.min(0.65, -dy - 0.075))
        }
      // Ease the palm over each projecting volume control. Distribute the
      // load over the heel, leaving the surface rounded at the contact.
      if (heel && X > 26 && X < 90 && Y < 16 && Z > 590 && Z < 647) {
        const cushion = (cx: number, cz: number, r: number, h: number) => {
          const outside = Math.max(0, Math.hypot(X - cx, Z - cz) - r)
          const load = h + 0.95 - 0.105 * outside * outside - Y
          if (load > -2) Y += load > 2 ? load : (load + 2) ** 2 / 8
        }
        cushion(51, 612, 10, 10)
        cushion(68, 625, 12, 11)
      }
      // The study pickups stand proud of the pickguard. Let the soft
      // underside meet the cover without disappearing into it.
      if (covers && Z > 468 && Z < 620 && Y < 0.65 && Math.abs(X) < 49) {
        const d = Math.min(
          Math.abs(Z - 491.7),
          Math.abs(Z - 543.7),
          Math.abs(Z - 595.7),
        )
        Y += (0.65 - Y) * smooth((17 - d) / 6) * smooth((49 - Math.abs(X)) / 5)
      }
      if (targetWire[bone] && Y < 12 && Z > boardEnd) {
        for (let s = 0; s < rows.length; s++) {
          const row = rows[s]
          if (Math.abs(row.pickRest[0] - X) > 10) continue
          const pts = row.points
          if (Z >= row.saddle[2]) continue
          let a = 0,
            b = pts.length - 1
          while (a + 1 < b) {
            const mid = (a + b) >> 1
            if (pts[mid][2] < Z) a = mid
            else b = mid
          }
          const u = (Z - pts[a][2]) / (pts[b][2] - pts[a][2] || 1)
          const dx = X - (pts[a][0] + (pts[b][0] - pts[a][0]) * u)
          if (Math.abs(dx) > 5) continue
          const y = pts[a][1] + (pts[b][1] - pts[a][1]) * u
          const pad =
            row.string === targetWire[bone] && out[Math.ceil((bone - 4) / 3)]
          if (pad) {
            // The flesh gives the way the wire is pulled into it, and only there.
            const side = Math.abs(dx * pad.y - (Y - y) * pad.x)
            const sag = 0.28 * Math.max(0, side - 1.1) ** 2
            const intrusion =
              row.radius - 0.115 - sag - dx * pad.x - (Y - y) * pad.y
            if (intrusion <= 0) continue
            const by = smooth((5 - side) / 3.3) * intrusion
            X += by * pad.x
            Y += by * pad.y
          } else {
            const intrusion = y + row.radius + 0.56 - Y
            if (intrusion > 0) Y += smooth((5 - Math.abs(dx)) / 3.3) * intrusion
          }
        }
      }
      if (
        tapping &&
        bone === 7 &&
        Z > 0 &&
        Z < boardEnd &&
        Math.abs(X) < o.spec.width[1] / 2 &&
        Y < 4
      ) {
        const spec = o.spec
        // The pad gives a little before it moves the string.
        for (const { wire, saddle, radius } of rows) {
          const u = (Z - wire[2]) / (saddle[2] - wire[2])
          const d = Math.abs(X - wire[0] - (saddle[0] - wire[0]) * u)
          if (u < 0 || d > 3) continue
          const surface = wire[1] + (saddle[1] - wire[1]) * u + radius + 0.15
          const sag = 0.28 * Math.max(0, d - 1.1) ** 2
          Y += Math.min(0.5, Math.max(0, surface - sag - Y))
        }
        const radius = spec.radius ?? (spec.id === 'electric' ? 241 : 400)
        const fret = Math.max(
          1,
          Math.min(spec.frets, Math.round(-12 * Math.log2(1 - Z / spec.scale))),
        )
        const crown = spec.frames['1:' + fret].contact
        const top =
          crown[1] -
          spec.paths[5].radius +
          (crown[0] ** 2 - X ** 2) / (2 * radius)
        const board =
          top -
          (spec.crown ?? 1.1) * smooth((Math.abs(Z - crown[2]) - 1.28) / 1.42)
        // Settle onto the stopped wire just behind the crown. The pad
        // compresses against the fingerboard and cannot sink through it.
        let floor = board + 0.13
        for (const row of rows) {
          if (!row.fret || Math.abs(row.pad[2] - Z) > 7) continue
          const d = Math.abs(X - row.pad[0])
          if (d < 3)
            floor = Math.max(
              floor,
              row.pad[1] +
                row.radius -
                0.095 -
                0.28 * Math.max(0, d - 1.1) ** 2,
            )
        }
        Y = Math.max(Y, floor)
      }
      if (source) {
        const i = 8 * k
        shaded(k)
        source[i] = X
        source[i + 1] = Y
        source[i + 2] = Z
        source[i + 3] = contact
        // Holding the pick or pulling a string pales the front of the nail.
        let pale = 0
        if (front[k]) {
          if (pick && bone <= 7) pale = 0.55 * pressure
          for (const { bone: b, color } of contacts)
            if (b === bone) pale = Math.max(pale, color)
          pale = front[k] * clamp(pale)
        }
        source[i + 7] = digitOf[bone] + 0.9 * pale
      }
      dst[r] = X
      dst[r + 1] = Y
      dst[r + 2] = -Z
    }
  }
  separatePads(
    dst,
    mesh.geometry.attributes.digitId.array as Uint8Array,
    p,
    pose.report.fingers,
    -1,
    ids,
    normal && grasp,
  )
  if (!probe) finish(mesh, segments(pose.report.fingers), o)
}
