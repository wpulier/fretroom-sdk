import * as T from 'three/webgpu'
import { clamp as limited, type StringPose } from '../performance.ts'
import { ExtendedTriangle } from 'three-mesh-bvh'
import {
  smoothstep,
  float,
  output,
  vec4,
  uniform,
  dot,
  normalWorld,
  positionWorld,
  clamp as limit,
} from 'three/tsl'
import { type Vec } from './math.ts'

const shape = new T.Shape()
shape.moveTo(0, 0)
shape.bezierCurveTo(-2, 0, -12, 14, -11, 21)
shape.bezierCurveTo(-10, 29, 10, 29, 11, 21)
shape.bezierCurveTo(12, 14, 2, 0, 0, 0)
export const outline = (steps: number) => shape.getPoints(steps)
// How far a place on the face of the pick lies outside its outline, below 0
// inside. Measured once, every half millimetre around the grip.
const span = 97
let distances: Float32Array | undefined
function measure() {
  const edge = outline(12)
  return Float32Array.from({ length: span * span }, (_, i) => {
    const x = (i % span) / 2 - 24,
      y = Math.floor(i / span) / 2 - 10
    let best = Infinity,
      inside = false
    edge.forEach((b, k) => {
      const a = edge.at(k - 1)!
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = limited(
        ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1),
      )
      best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy))
      if (a.y > y !== b.y > y && x < (dx * (y - a.y)) / dy + a.x)
        inside = !inside
    })
    return inside ? -best : best
  })
}
export function beyondEdge(x: number, y: number) {
  distances ??= measure()
  const u = Math.min(span - 1.001, Math.max(0, 2 * (x + 24))),
    v = Math.min(span - 1.001, Math.max(0, 2 * (y + 10)))
  const i = Math.floor(u),
    j = Math.floor(v)
  const at = j * span + i,
    s = u - i,
    t = v - j
  return (
    (distances[at] * (1 - s) + distances[at + 1] * s) * (1 - t) +
    (distances[at + span] * (1 - s) + distances[at + span + 1] * s) * t
  )
}
let blade: T.BufferGeometry | undefined
const bladeGeometry = () =>
  (blade ??= new T.ExtrudeGeometry(shape, {
    depth: 0.74,
    bevelThickness: 0.13,
    bevelSize: 0.2,
    bevelSegments: 4,
    curveSegments: 18,
  }).translate(0, 0, -0.37))

// The contact surface is the same rounded extrusion used by the renderer.
// Work in blade space and reject distant string segments before narrow phase.
let bevel: ExtendedTriangle[] | undefined
export function touchesBlade(
  row: StringPose,
  point: Vec,
  rotation: T.Quaternion,
) {
  if (!bevel) {
    const g = bladeGeometry()
    const p = g.attributes.position
    bevel = []
    for (let i = 0; i < p.count; i += 3) {
      const tri = new ExtendedTriangle()
      tri.a.fromBufferAttribute(p, i)
      tri.b.fromBufferAttribute(p, i + 1)
      tri.c.fromBufferAttribute(p, i + 2)
      bevel.push(tri)
    }
  }
  const inv = rotation.clone().invert()
  const line = new T.Line3()
  const box = new T.Box3()
  const r = row.radius
  for (let i = 1; i < row.points.length; i++) {
    if (row.points[i][2] < point.z - 31 || row.points[i - 1][2] > point.z + 31)
      continue
    line.start
      .fromArray(row.points[i - 1])
      .sub(point)
      .applyQuaternion(inv)
    line.end.fromArray(row.points[i]).sub(point).applyQuaternion(inv)
    box.setFromPoints([line.start, line.end]).expandByScalar(r)
    if (
      box.min.z > 0.501 ||
      box.max.z < -0.501 ||
      box.max.y < -0.21 ||
      box.min.y > 28 ||
      box.max.x < -12 ||
      box.min.x > 12
    )
      continue
    for (const tri of bevel) {
      if (
        Math.min(tri.a.y, tri.b.y, tri.c.y) > box.max.y ||
        Math.max(tri.a.y, tri.b.y, tri.c.y) < box.min.y
      )
        continue
      if (tri.closestPointToSegment(line) <= r) return true
    }
  }
  return false
}
// The rim is polished round, so light runs along it. Facet by facet it would flash.
// Both faces stay flat.
function polished(source: T.BufferGeometry) {
  const g = new T.BufferGeometry().copy(source)
  const { position, normal } = g.attributes
  const rim = g.groups[1]
  const sums = new Map<string, T.Vector3>()
  const at = (i: number) =>
    [position.getX(i), position.getY(i), position.getZ(i)]
      .map((v) => Math.round(v * 1e3))
      .join()
  const n = new T.Vector3()
  const each = (use: (i: number) => void) => {
    for (let i = rim.start; i < rim.start + rim.count; i++) use(i)
  }
  each((i) => {
    n.fromBufferAttribute(normal, i)
    const sum = sums.get(at(i))
    if (sum) sum.add(n)
    else sums.set(at(i), n.clone())
  })
  each((i) => {
    n.copy(sums.get(at(i))!).normalize()
    normal.setXYZ(i, n.x, n.y, n.z)
  })
  return g
}
export function plectrum() {
  const g = polished(bladeGeometry())
  const material = new T.MeshPhysicalNodeMaterial({
    color: 0x227a64,
    roughness: 0.34,
    clearcoat: 0.54,
  })
  // The thumb and index shade opposite faces. The occluders travel
  // with the distal bones, even when a developer releases the blade.
  const pads = ['thumb', 'index'].map((_, i) => {
    const root = uniform(new T.Vector3())
    const tip = uniform(new T.Vector3())
    const ray = positionWorld.sub(root)
    const bone = tip.sub(root)
    const u = limit(dot(ray, bone).div(dot(bone, bone).max(0.001)), 0, 1)
    const delta = ray.sub(bone.mul(u))
    const radius = i ? 7.38 : 9.86
    const facing = smoothstep(
      0.4,
      radius * 0.72,
      dot(delta, normalWorld).negate(),
    )
    const amount = float(1)
      .sub(smoothstep(radius - 0.9, radius + 5.6, delta.length()))
      .mul(facing)
    return { root, tip, amount }
  })
  const shadow = pads[0].amount.max(pads[1].amount)
  material.outputNode = vec4(
    output.rgb.mul(float(1).sub(shadow.mul(0.72))),
    output.a,
  )
  const blade = new T.Mesh(g, material)
  blade.userData.pads = pads
  return blade
}
