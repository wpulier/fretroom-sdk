import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const assets = new URL('../src/hands/assets/', import.meta.url)
export const handFile = new URL('hand.bin', assets)
export const manifest = new URL('sources.json', assets)
export const rigFile = new URL('rig.ts', assets)
const master = new URL('../authoring/art/hand.blend', import.meta.url)
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

// The joint table ships as a small module so the solver and its tests share it.
export function rigModule(joints) {
  const table = (key) =>
    joints[key].map((row) => '    ' + JSON.stringify(row) + ',\n').join('')
  return `// Written by npm run hands:export from authoring/art/hand.blend. Do not edit.
// Each digit lists three joints from the palm outward. A hinge is the axis that
// flexes the joint in the rest palm. Limits are degrees of flexion, roll, side.
type Joints = {
  hinge: [number, number, number][][]
  limits: [number, number][][][]
}
export const rig: Joints = {
  hinge: [
${table('hinge')}  ],
  limits: [
${table('limits')}  ],
}
`
}
export function readRig(text = readFileSync(rigFile, 'utf8')) {
  const body = text.slice(text.lastIndexOf('= {') + 2)
  return JSON.parse(
    body.replace(/([{,\s])(\w+):/g, '$1"$2":').replace(/,(\s*[\]}])/g, '$1'),
  )
}

// Where each section of hand.bin starts. src/hands/master.ts reads the same.
export function layout(bytes) {
  const [cage, quads, shapes, entries] = [0, 4, 8, 12].map((at) =>
    bytes.length >= 256 ? bytes.readUInt32LE(at) : 0,
  )
  if (!cage || cage > 65535 || !quads || !shapes)
    throw Error('Invalid hand mesh header')
  const at = { joints: 16 }
  let end = 16 + 4 * 63
  const section = (name, size) => {
    at[name] = end
    end += size
  }
  section('scale', 4 * shapes)
  section('sizes', 4 * shapes)
  section('points', 12 * cage)
  section('quads', 8 * quads)
  if (end > bytes.length) throw Error('Invalid hand mesh header')
  const edges = new Set()
  for (let q = 0; q < quads; q++) {
    const quad = [0, 1, 2, 3].map((k) =>
      bytes.readUInt16LE(at.quads + 8 * q + 2 * k),
    )
    if (Math.max(...quad) >= cage) throw Error('Invalid quad index')
    quad.forEach((a, k) => {
      const b = quad[(k + 1) % 4]
      edges.add(Math.min(a, b) * 65536 + Math.max(a, b))
    })
  }
  const vertices = cage + edges.size + quads
  section('weights', 8 * cage)
  section('detail', 6 * (vertices - cage))
  section('shaped', 2 * entries)
  section('offsets', 6 * entries)
  section('bones', 4 * cage)
  section('plate', vertices)
  if (end !== bytes.length || vertices > 65535)
    throw Error('Invalid hand mesh header')
  return { ...at, cage, shapes, entries, vertices, triangles: 8 * quads }
}

export function inspectHandAsset(bytes, joints = readRig()) {
  const at = layout(bytes)
  for (let i = at.joints; i < at.quads; i += 4)
    if (
      (i < at.sizes || i >= at.points) &&
      !Number.isFinite(bytes.readFloatLE(i))
    )
      throw Error('The hand has invalid coordinates')
  let shaped = 0
  for (let k = 0; k < at.shapes; k++)
    shaped += bytes.readUInt32LE(at.sizes + 4 * k)
  if (shaped !== at.entries) throw Error('Invalid shape sizes')
  for (let i = 0; i < at.entries; i++)
    if (bytes.readUInt16LE(at.shaped + 2 * i) >= at.cage)
      throw Error('Invalid shape vertex')
  for (let i = 0; i < at.cage; i++) {
    let total = 0
    for (let k = 0; k < 4; k++) {
      if (bytes[at.bones + 4 * i + k] >= 17)
        throw Error('Invalid hand joint index')
      total += bytes.readUInt16LE(at.weights + 8 * i + 2 * k)
    }
    if (total !== 65535) throw Error('Invalid skin weights at vertex ' + i)
  }
  return {
    cage: at.cage,
    vertices: at.vertices,
    triangles: at.triangles,
    shapes: at.shapes,
    blend: sha(readFileSync(master)),
    binary: sha(bytes),
    joints: sha(JSON.stringify(joints)),
  }
}

export function verifyHandAsset() {
  if (readFileSync(rigFile, 'utf8') !== rigModule(readRig()))
    throw Error('rig.ts was edited by hand. Run npm run hands:export')
  const recorded = JSON.parse(readFileSync(manifest))
  const actual = inspectHandAsset(readFileSync(handFile))
  if (
    Object.keys({ ...actual, ...recorded }).some(
      (k) => actual[k] !== recorded[k],
    )
  )
    throw Error(
      'Stale hand. Save authoring/art/hand.blend, then run npm run hands:export',
    )
}
