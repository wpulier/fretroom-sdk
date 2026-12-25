import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Line3,
  Matrix4,
  Ray,
  Vector3,
} from 'three/webgpu'
import { MeshBVH } from 'three-mesh-bvh'
import { fretProbe } from './hands.ts'
import {
  digits,
  stringsAt,
  type Playing,
  type StringPose,
  type HandReport,
} from './performance.ts'
import shells from './fingering-solids.json' with { type: 'json' }
import type { Kind, Point } from './music.ts'
import { finish } from './turns.ts'

const bodies = new Map<Kind, { tree: MeshBVH; box: Box3 }>()
function shell(id: Kind) {
  const loaded = bodies.get(id)
  if (loaded) return loaded
  const { vertices, faces } = shells[id]
  const geometry = new BufferGeometry()
    .setAttribute(
      'position',
      new BufferAttribute(
        Float32Array.from(vertices, (v) => v / 1000),
        3,
      ),
    )
    .setIndex(faces.slice())
  const tree = new MeshBVH(geometry)
  const result = { tree, box: tree.getBoundingBox(new Box3()) }
  bodies.set(id, result)
  return result
}
const local = new Matrix4()
const overlap = new Line3()

// Partition the actual skinned mesh once. Only the index buffers are
// private to the trees. Refitting sees the renderer's deformed positions.
function* inspector(): Generator<void, (o: Playing) => string> {
  const probe = fretProbe()
  yield
  const geo = probe.geometry
  const faces = geo.index!.array,
    owner = geo.attributes.digitId.array
  const groups = Array.from({ length: 6 }, () => [] as number[])
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i],
      b = faces[i + 1],
      c = faces[i + 2]
    groups[owner[b] === owner[c] ? owner[b] : owner[a]].push(a, b, c)
  }
  const parts: { tree: MeshBVH; box: Box3; ids: ArrayLike<number> }[] = []
  for (const indices of groups) {
    yield
    const geometry = new BufferGeometry()
      .setAttribute('position', geo.attributes.position)
      .setIndex(indices)
    const tree = new MeshBVH(geometry)
    parts.push({ tree, box: new Box3(), ids: geometry.index!.array })
  }
  function crossing() {
    for (const [i, a] of parts.entries())
      for (let j = 0; j < i; j++) {
        const b = parts[j]
        if (!a.box.intersectsBox(b.box)) continue
        if (
          a.tree.bvhcast(b.tree, local, {
            intersectsTriangles(p, q, u, v) {
              // Ignore triangles connected at the web of a finger.
              for (let k = 3 * u; k < 3 * u + 3; k++) {
                const id = a.ids[k]
                if (
                  id === b.ids[3 * v] ||
                  id === b.ids[3 * v + 1] ||
                  id === b.ids[3 * v + 2]
                )
                  return false
              }
              return (
                p.intersectsTriangle(q, overlap, true) &&
                overlap.distanceSq() > 1e-10
              )
            },
          })
        )
          return true
      }
    return false
  }
  const pad = new Ray(new Vector3(), new Vector3(0, 1, 0))
  const wire = new Line3(),
    box = new Box3()
  function clear(row: StringPose) {
    if (row.finger) {
      pad.origin.fromArray(row.pad)
      pad.origin.y -= 10
      const finger = digits.indexOf(row.finger) + 1
      const contact = parts[finger].tree.raycastFirst(pad, DoubleSide)
      if (!contact) return false
      const gap = contact.distance - 10 - row.radius
      if (gap > 0.2 || gap < -0.3) return false
    }
    // Probe only the sounding portion, leaving the compressed fret crown
    // and the non-speaking length behind the finger out of the query.
    wire.start.fromArray(row.wire)
    wire.end.fromArray(row.saddle)
    wire.start.lerp(wire.end, 3 / (wire.end.z - wire.start.z))
    box.setFromPoints([wire.start, wire.end]).expandByScalar(row.radius)
    for (const part of parts) {
      if (!part.box.intersectsBox(box)) continue
      if (
        part.tree.shapecast({
          intersectsBounds: (b) => b.intersectsBox(box),
          intersectsTriangle: (tri) =>
            tri.closestPointToSegment(wire) < row.radius,
        })
      )
        return false
    }
    return true
  }
  return (o: Playing) => {
    const rows = stringsAt(o)
    const hand = probe.pose(o, rows)
    if (!natural(hand)) return 'joint'
    for (const p of parts) {
      p.tree.refit()
      p.tree.getBoundingBox(p.box)
    }
    if (crossing()) return 'intersection'
    for (const m of o.motions!)
      if (!clear(rows[6 - m.s])) return 'string ' + m.s
    // Reuse the body, headstock and heel triangles from the guitar
    // exports. These queries are in instrument space, independent of zoom.
    const body = shell(o.spec.id)
    for (const part of parts) {
      if (!part.box.intersectsBox(body.box)) continue
      if (
        part.tree.bvhcast(body.tree, local, {
          intersectsTriangles: (a, b) =>
            a.intersectsTriangle(b, overlap, true) &&
            overlap.distanceSq() > 1e-10,
        })
      )
        return 'body'
    }
    return ''
  }
}

const vec = (p: Point) => new Vector3(...p)
function natural(hand: HandReport) {
  if (hand.reachError > 0.05) return false
  const bones: Vector3[][] = []
  for (const d of digits.slice(1)) {
    const chain = hand.fingers[d].map(vec)
    // Hard stop before soft tissue compression. No two phalanges may
    // occupy the same core even if the mesh could be pushed apart.
    for (let i = 0; i < 3; i++) {
      const direction = chain[i + 1].clone().sub(chain[i])
      const length = direction.lengthSq()
      const ray = new Ray(chain[i], direction.normalize())
      const point = new Vector3()
      for (const other of bones)
        for (let j = 0; j < 3; j++) {
          if (ray.distanceSqToSegment(other[j], other[j + 1], point) >= 49)
            continue
          if (point.distanceToSquared(chain[i]) <= length) return false
          new Line3(other[j], other[j + 1]).closestPointToPoint(
            chain[i + 1],
            true,
            point,
          )
          if (point.distanceToSquared(chain[i + 1]) < 49) return false
        }
    }
    bones.push(chain)
    const [a, b, c] = chain
      .slice(1)
      .map((p, i) => p.clone().sub(chain[i]).normalize())
    const n = new Vector3().crossVectors(a, b),
      m = new Vector3().crossVectors(b, c)
    const pip = (a.angleTo(b) * 180) / Math.PI,
      dip = (b.angleTo(c) * 180) / Math.PI
    if (
      pip > 116 ||
      dip > 86 ||
      Math.abs(n.dot(c)) >
        Math.sin((8 * Math.PI) / 180) * Math.max(n.length(), m.length(), 1e-8)
    )
      return false
    if (-Math.min(pip, dip) * n.normalize().dot(m.normalize()) > 15)
      return false
  }
  return true
}
let check: ((o: Playing) => string) | undefined
export function gripIssue(o: Playing) {
  return (check ??= finish(inspector()))(o)
}
/** Makes what `gripIssue` needs, in steps. */
export function* gripTools(kind: Kind): Generator<void, void> {
  check ??= yield* inspector()
  if (bodies.has(kind)) return
  yield
  shell(kind)
}
