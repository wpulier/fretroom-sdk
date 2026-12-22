// Offline geometry checks in instrument millimetres. No rendering, image
// decoding or audio device is needed to examine the two exported bodies.
import fs from 'node:fs'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshBVH } from 'three-mesh-bvh'
const labels = ['palm', 'thumb', 'index', 'middle', 'ring', 'pinky']
const identity = new T.Matrix4()
function tree(name, g) {
  const bvh = new MeshBVH(g, { maxLeafSize: 4 })
  const bounds = bvh.getBoundingBox(new T.Box3())
  return { name, bvh, bounds }
}
export async function guitarParts(model) {
  const parts = []
  for (const variant of ['', '-studio']) {
    const bytes = fs.readFileSync('public/models/' + model + variant + '.glb')
    const loader = new GLTFLoader()
    loader.register((parser) => {
      parser.json.materials = parser.json.materials.map(() => ({}))
      return { name: 'geometryOnly' }
    })
    const { scene } = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
    )
    scene.scale.setScalar(1000)
    scene.updateMatrixWorld(true)
    scene.traverse((mesh) => {
      if (!mesh.isMesh || mesh.userData.part.startsWith('string.')) return
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
      parts.push(tree((variant ? 'studio.' : 'base.') + mesh.userData.part, g))
    })
  }
  return parts
}
function contact(a, b, neighbor = false) {
  if (!a.bounds.intersectsBox(b.bounds)) return
  const u = a.bvh.geometry.index.array,
    v = b.bvh.geometry.index.array
  const line = new T.Line3()
  let at
  a.bvh.bvhcast(b.bvh, identity, {
    intersectsTriangles(p, q, i, j) {
      // Adjacent skin triangles at a finger seam already share an edge.
      if (neighbor) {
        // The fitted nail, cuticle and underlying skin share a nail bed.
        // Only permit that joint on the same digit. Keep testing folds of
        // each surface and contact with every other digit or object.
        if (a === b && a.component[u[3 * i]] !== b.component[v[3 * j]])
          return false
        for (let s = 3 * i; s < 3 * i + 3; s++)
          if (
            u[s] === v[3 * j] ||
            u[s] === v[3 * j + 1] ||
            u[s] === v[3 * j + 2]
          )
            return false
      }
      if (!p.intersectsTriangle(q, line, true) || line.distanceSq() < 1e-10)
        return false
      at = line.getCenter(new T.Vector3()).toArray()
      return true
    },
  })
  if (at) return { pair: a.name + '/' + b.name, at }
}
// Use the deformed wire, including its radius. A centreline test alone
// would miss glancing contacts on the wound strings.
function touches(piece, row) {
  const box = new T.Box3(),
    line = new T.Line3()
  for (let i = 1; i < row.points.length; i++) {
    line.start.fromArray(row.points[i - 1])
    line.end.fromArray(row.points[i])
    box
      .makeEmpty()
      .expandByPoint(line.start)
      .expandByPoint(line.end)
      .expandByScalar(row.radius)
    if (!piece.bounds.intersectsBox(box)) continue
    if (
      piece.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsBox(box),
        intersectsTriangle: (tri) =>
          tri.closestPointToSegment(line) <= row.radius,
      })
    )
      return {
        pair: piece.name + '/string.' + row.string,
        at: line.getCenter(new T.Vector3()).toArray(),
      }
  }
}
export function inspectHand(hand, side = 'right') {
  const src = hand[side].geometry
  const pos = src.attributes.position.clone()
  const f = src.index.array,
    id = src.attributes.digitId.array
  // Partition the actual skin by majority digit. Preserve the original
  // vertex numbers so shared edges can be identified after BVH sorting.
  const indices = labels.map(() => [])
  for (let i = 0; i < f.length; i += 3) {
    const a = id[f[i]],
      b = id[f[i + 1]],
      c = id[f[i + 2]]
    indices[b === c ? b : a].push(f[i], f[i + 1], f[i + 2])
  }
  const pieces = indices.map((ids, i) =>
    tree(
      labels[i],
      new T.BufferGeometry().setAttribute('position', pos).setIndex(ids),
    ),
  )
  const component = Int32Array.from({ length: pos.count }, (_, i) => i)
  const root = (i) => {
    while (component[i] !== i) i = component[i] = component[component[i]]
    return i
  }
  for (let i = 0; i < f.length; i += 3) {
    const r = root(f[i])
    component[root(f[i + 1])] = component[root(f[i + 2])] = r
  }
  for (let i = 0; i < component.length; i++) component[i] = root(i)
  for (const piece of pieces) piece.component = component
  const blade = side === 'right' && tree('blade', hand.pick.geometry.clone())
  function update() {
    hand.updateMatrixWorld()
    pos.copyArray(src.attributes.position.array)
    pos.applyMatrix4(hand[side].matrixWorld)
    if (blade && hand.pick.visible) {
      blade.bvh.geometry.attributes.position
        .copyArray(hand.pick.geometry.attributes.position.array)
        .applyMatrix4(hand.pick.matrixWorld)
    }
    const all = blade && hand.pick.visible ? [...pieces, blade] : pieces
    for (const p of all) {
      p.bvh.refit()
      p.bvh.getBoundingBox(p.bounds)
    }
    return all
  }
  return (parts = [], rows = [], self = false) => {
    const all = update()
    const issues = []
    for (const [i, a] of all.entries()) {
      // A tightly flexed finger can pass the inter-digit check even
      // while its own skin turns through itself at the inner crease.
      if (self && i && a !== blade) {
        const fold = contact(a, a, true)
        if (fold) issues.push(fold)
      }
      for (const b of all.slice(0, i)) {
        const hit = contact(a, b, a !== blade)
        if (hit) issues.push(hit)
      }
      // Blade to wire contact is intentional and covered by picking-path.
      if (a !== blade)
        for (const row of rows) {
          const hit = touches(a, row)
          if (hit) issues.push(hit)
        }
      for (const b of parts) {
        const hit = contact(a, b)
        if (hit) issues.push(hit)
      }
    }
    return issues
  }
}
