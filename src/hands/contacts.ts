import { distalTriangles } from './bind.ts'
import * as T from 'three/webgpu'
import { type Point } from '../music.ts'
import {
  digits,
  stringsAt,
  type Playing,
  type StringPose,
  type Stroke,
} from '../performance.ts'
import { ExtendedTriangle } from 'three-mesh-bvh'
import { type Vec } from './math.ts'
import { pickStroke, bladeRotation } from './picking-stroke.ts'
import { perform, gripChange } from './perform.ts'
import { skin } from './skin.ts'
import { deform } from './deform.ts'
import { touchesBlade } from './blade.ts'
import { anatomy } from './picking-bind.ts'

// Planning and rendering must use the same pad compression, web and
// skinning. Skip only surface colour and normals for the private probe.
export function fretProbe() {
  const mesh = skin()
  return {
    geometry: mesh.geometry,
    pose(o: Playing, rows: StringPose[]) {
      const { fret } = perform(o, rows, 'fret')
      deform(mesh, fret!, false, o, rows, undefined, true)
      return fret!.report
    },
  }
}
// The renderer mirrors the right hand on the mesh. Test the matching
// string capsules in that local space, using the same skin positions as
// the draw pass, including crease smoothing and fingertip compression.
// Compile once per attack group, outside the render and audio callbacks.
// Rechecking a passage after a local edit should only pay for changed contacts.
// Include both neighbours via the real gesture state, but omit camera and labels.
// A spec is local to its instrument. Let its cache go with the renderer.
// This is a bounded map of contact bits, never animated vertex buffers.
const verified = new WeakMap<Playing['spec'], Map<string, boolean[]>>()
export function cachedPluckContacts(
  o: Playing,
  hits: Parameters<typeof pluckContacts>[1],
) {
  let results = verified.get(o.spec)
  if (!results) verified.set(o.spec, (results = new Map()))
  const key = JSON.stringify([
    o.spec.id,
    o.motions,
    o.fingers,
    o.strokes,
    o.damping,
    o.capo,
    o.rig,
    o.physics,
    o.tuning,
    o.transition,
    hits.map((h) => [h.s, h.player]),
  ])
  const cached = results.get(key)
  if (cached) return cached.slice()
  const fresh = pluckContacts(o, hits)
  if (results.size >= 512) results.delete(results.keys().next().value!)
  results.set(key, fresh.slice())
  return fresh
}

let bladeProbe: T.Mesh | undefined
let pickProbe: ReturnType<typeof skin> | undefined
export function pluckContacts(
  o: Playing,
  targets: { s: number; player?: Stroke['player'] }[],
  fullMesh = false,
) {
  const rows = stringsAt(o)
  const assigned = targets.map(({ s, player }) => ({
    s,
    player: player ?? o.rig?.plectrum?.player ?? 'pick',
  }))
  let mask = 0
  for (const { player } of assigned)
    if (player !== 'pick') mask |= 1 << digits.indexOf(player)
  if (!mask) {
    const group = gripChange(o, rows)
    const pick = group?.attack ?? pickStroke(o, rows)
    const q = bladeRotation(o, pick)
    return assigned.map(
      ({ s }) =>
        pick.player === 'pick' && touchesBlade(rows[6 - s], pick.point, q),
    )
  }
  const { right, pick } = perform(o, rows, 'pick')
  if (!right) return targets.map(() => false)
  const mesh = (pickProbe ??= skin(true))
  const blade =
    pick.player === 'pick' ? (bladeProbe ??= new T.Mesh()) : undefined
  if (blade) {
    blade.position.copy(pick.point)
    blade.quaternion.copy(bladeRotation(o, pick))
  }
  deform(
    mesh,
    right,
    true,
    o,
    rows,
    blade,
    true,
    pick.hybrid,
    fullMesh ? 0 : mask,
  )
  const pos = mesh.geometry.attributes.position
  const { id, index } = anatomy()
  const line = new T.Line3(),
    box = new T.Box3()
  const face = new ExtendedTriangle()
  const cell = new T.Box3()
  const load = (p: Vec, a: Point) => p.set(a[0], a[1], -a[2])
  return assigned.map(({ s, player }) => {
    const row = rows[6 - s]
    if (player === 'pick')
      return !!blade && touchesBlade(row, pick.point, blade.quaternion)
    const digit = digits.indexOf(player)
    const faces = fullMesh ? index : distalTriangles(digit, true)
    const segments: T.Line3[] = []
    box.makeEmpty()
    const z = right.report.fingers[player][3][2]
    for (let j = 1; j < row.points.length; j++) {
      if (row.points[j][2] < z - 32 || row.points[j - 1][2] > z + 32) continue
      load(line.start, row.points[j - 1])
      load(line.end, row.points[j])
      box.expandByPoint(line.start).expandByPoint(line.end)
      segments.push(line.clone())
    }
    if (!segments.length) return false
    box.expandByScalar(row.radius)
    for (let j = 0; j < faces.length; j += 3) {
      if (fullMesh && id[4 * index[j]] !== 4 + 3 * digit) continue
      face.a.fromBufferAttribute(pos, faces[j])
      face.b.fromBufferAttribute(pos, faces[j + 1])
      face.c.fromBufferAttribute(pos, faces[j + 2])
      cell
        .makeEmpty()
        .expandByPoint(face.a)
        .expandByPoint(face.b)
        .expandByPoint(face.c)
      if (!cell.intersectsBox(box)) continue
      face.needsUpdate = true
      for (const seg of segments) {
        if (
          -seg.start.z > -cell.min.z + row.radius ||
          -seg.end.z < -cell.max.z - row.radius
        )
          continue
        if (face.closestPointToSegment(seg) <= row.radius) return true
      }
    }
    return false
  })
}
