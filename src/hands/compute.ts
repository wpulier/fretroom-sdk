import { anatomy, nearest, spots } from './bind.ts'
import { clamp, smooth } from '../performance.ts'
import { digitOf, type laid } from './flesh.ts'
import { master } from './master.ts'
import type { Segment } from './shade.ts'
const ease = 'fn ease(x:f32)->f32{return smoothstep(0.,1.,x);}'
// Where the bones carry the skin, the same sum as `lay` in flesh.ts. Skin that
// touches something was worked out there, and takes its place afterwards.
const bend = `
struct Pose { turn:array<vec4f,51>, start:f32, stretch:f32, hem:f32, hidden:f32, sleeve:f32, mirror:f32, spots:u32, stays:u32 }
struct ShadeSource { pos:vec3f, contact:f32, x:f32, y:f32, z:f32, digit:f32 }
struct Spot { pos:vec3f, contact:f32, x:f32, y:f32, z:f32, digit:f32 }
@group(0) @binding(0) var<uniform> pose: Pose;
@group(0) @binding(1) var<storage,read_write> points: array<ShadeSource>;
@group(0) @binding(2) var<storage,read_write> place: array<f32>;
@group(0) @binding(3) var<storage,read> rest: array<vec4f>;
@group(0) @binding(4) var<storage,read> who: array<vec4u>;
@group(0) @binding(5) var<storage,read> links: array<vec2f>;
@group(0) @binding(6) var<storage,read> offsets: array<f32>;
${ease}
fn moved(v:u32)->vec3f{return vec3f(offsets[3u*v],offsets[3u*v+1u],offsets[3u*v+2u]);}
@compute @workgroup_size(128) fn carry(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  if(i>=arrayLength(&rest)){return;}
  let w=who[i];
  var p=rest[i].xyz+(moved(w.x&65535u)+moved(w.x>>16u)+moved(w.y&65535u)+moved(w.y>>16u))/4.;
  if(p.x<pose.start){
    var x=pose.start+(p.x-pose.start)*pose.stretch;
    if(pose.sleeve>0.){
      if(x<pose.hidden){x=pose.hidden+.02*(x-pose.hidden);}
      p=vec3f(x,p.yz*(1.-.4*ease((pose.hem-x)/26.)));
    }
    p.x=x;
  }
  let q=vec4f(p,1.);
  var at=vec3f(0.);
  for(var l=w.z;l<w.z+w.w;l++){
    let b=3u*u32(links[l].x);
    at+=links[l].y*vec3f(dot(pose.turn[b],q),dot(pose.turn[b+1u],q),dot(pose.turn[b+2u],q));
  }
  points[i]=ShadeSource(at,0.,p.x,p.y,p.z,rest[i].w);
  place[3u*i]=at.x; place[3u*i+1u]=at.y; place[3u*i+2u]=pose.mirror*at.z;
}
@group(0) @binding(7) var<storage,read> spots: array<Spot>;
@group(0) @binding(8) var<storage,read> which: array<u32>;
@compute @workgroup_size(128) fn touch(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=pose.spots){return;}
  let s=spots[id.x]; let i=which[id.x];
  // Where it is, or how far from where the bones have just carried it.
  let bones=f32(1u-pose.stays);
  points[i].pos=bones*points[i].pos+s.pos; points[i].contact=s.contact; points[i].digit=s.digit;
  place[3u*i]=bones*place[3u*i]+s.x; place[3u*i+1u]=bones*place[3u*i+1u]+s.y; place[3u*i+2u]=bones*place[3u*i+2u]+s.z;
}
`
const shader = `
struct Edge { v:u32, start:u32, count:u32, w:f32 }
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read_write> dst: array<f32>;
@group(0) @binding(2) var<storage,read> edges: array<Edge>;
@group(0) @binding(3) var<storage,read> neighbors: array<u32>;
fn load3(i:u32) -> vec3f {return vec3f(src[i],src[i+1u],src[i+2u]);}
fn save3(i:u32,v:vec3f){dst[i]=v.x; dst[i+1u]=v.y; dst[i+2u]=v.z;}
@compute @workgroup_size(128) fn normal(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  if(i>=arrayLength(&edges)){return;}
  let e=edges[i];
  let p=load3(e.v);
  var acc=vec3f(0.);
  for(var k=0u;k<e.count;k+=2u){
    let a=load3(neighbors[e.start+k]); let b=load3(neighbors[e.start+k+1u]);
    acc+=cross(a-p,b-p);
  }
  if(dot(acc,acc)>0.){acc=normalize(acc);}
  save3(e.v,acc);
}
`
// Light in a fold bounces from skin to skin, so shaded skin reddens instead of going
// grey. How much depends on how much of each colour skin sends back: its lit colour in
// shade.ts times its tone in skin.ts, and a little more red, which also comes through.
// The cubics are the usual fit of many bounces to that share (Jimenez and others, 2016).
const sentBack = [0.72, 0.39, 0.3]
export const bounces = sentBack.map((share) => [
  2.0404 * share - 0.3324,
  -4.7951 * share + 0.6417,
  2.7552 * share + 0.6903,
])
const cubic = (k: number) => bounces.map((c) => c[k]).join()
/** Blood under the skin. Small differences look like stains, so they shrink. */
export const warmth = (flush: number) =>
  flush * Math.min(1, Math.abs(flush) / 0.34)
/**
 * How near each vertex lies to where the thumb grows out of the hand, from one
 * at that border to none. Thumb and palm are one sheet of skin there, so no shade
 * may start or end where the one takes over from the other.
 */
let border: Float32Array | undefined
export function thumbRoot() {
  if (border) return border
  const { n, p, id, index } = anatomy()
  const thumb = (i: number) => Math.floor((id[4 * i] - 2) / 3) === 0
  const edge = new Set<number>(),
    at = new T.Vector3()
  for (let i = 0; i < index.length; i += 3) {
    const own = thumb(index[i])
    if (own === thumb(index[i + 1]) && own === thumb(index[i + 2])) continue
    for (let j = i; j < i + 3; j++) edge.add(index[j])
  }
  border = new Float32Array(n)
  const reach = 22
  const box = new T.Box3()
  for (const k of edge) box.expandByPoint(at.fromArray(p, 3 * k))
  box.expandByScalar(reach)
  const rim = spots(p, edge)
  // The next vertex is hardly nearer than the one before it.
  const last = new T.Vector3()
  let gap = 0
  for (let i = 0; i < n; i++) {
    if (!box.containsPoint(at.fromArray(p, 3 * i))) continue
    if (gap - at.distanceTo(last) > reach) continue
    gap = Math.sqrt(nearest(rim, at.x, at.y, at.z))
    last.copy(at)
    border[i] = 1 - smooth((gap - 3) / (reach - 3))
  }
  return border
}
/** How far each finger is bent out of the palm, from none to a right angle. */
export function rootBends(near: Segment[]) {
  const across = near[12].pivot.clone().sub(near[3].pivot).normalize()
  return [1, 2, 3, 4].map((d) => {
    const { pivot, line } = near[3 * d]
    const palm = pivot.clone().sub(near[0].pivot)
    palm.addScaledVector(across, -palm.dot(across)).normalize()
    const along = Math.min(1, palm.dot(line) / (line.length() || 1))
    // The root of a straight finger already leans this far, the index most.
    const flat = [0.46, 0.36, 0.22, 0.18][d - 1]
    return along < 0
      ? 1
      : clamp((Math.sqrt(1 - along * along) - flat) / (0.92 - flat))
  })
}
/**
 * What shades the skin is the hand itself: each bone with its flesh is a round bar,
 * and the palm is a thick one from the big knuckles to the wrist. How much of the
 * room such a bar hides from skin that faces a given way has an exact answer. How
 * thick the bars are and how much each shade counts was fitted to rays sent out from
 * the skin in 14 frames of the songs: the thickness for the three bones of a finger
 * and of the thumb, the share for a digit's own bones, for other digits, and for what
 * the palm sees. Shades that lie over each other count for more, `over`.
 */
export const bars = {
  finger: [0.57, 0.46, 0.6],
  thumb: [1.23, 0.41, 0.8],
  own: 3.52,
  thumbOwn: 3.88,
  other: 1.83,
  thumbOnPalm: 2.18,
  fingerOnPalm: 2.71,
  palm: { radius: 39.4, share: 1.5, long: 46.2 },
  over: 0.64,
  // Even where skin lies on skin a little light comes through it.
  least: 0.04,
  // Skin sees a bar until it is this share of its thickness below the skin.
  sunk: 0.25,
}
// The middle of each web on the straight hand. Skin there joins two fingers, and
// their bones hide less of the room from it than they would from their own.
const middles = [
  [20.5, -14.4, 0.9],
  [18.5, 9, -0.1],
  [14.8, 31.6, -5],
]
/**
 * Four numbers up to 127 for each vertex, so that the graphics chip can keep them in
 * one: which way the skin of the straight hand faces, and how little the hand shades it.
 */
let facings: Int8Array | undefined
export function facing() {
  if (facings) return facings
  const { n, p, normal } = anatomy()
  facings = new Int8Array(4 * n)
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++)
      facings[4 * i + c] = Math.round(127 * normal[3 * i + c])
    const x = p[3 * i]
    if (x < -5 || x > 45) continue
    let far = Infinity
    for (const [a, b, c] of middles)
      far = Math.min(
        far,
        ((x - a) / 9) ** 2 +
          ((p[3 * i + 1] - b) / 2.8) ** 2 +
          ((p[3 * i + 2] - c) / 7) ** 2,
      )
    // Its rim faces the fingertips, as no side of a finger does. A bent finger stands
    // right in front of it, and light comes in from both sides.
    const rim = smooth((normal[3 * i] - 0.3) / 0.35)
    facings[4 * i + 3] = Math.round(
      127 * Math.max(0.5 * Math.exp(-far), 0.72 * rim * Math.exp(-0.35 * far)),
    )
  }
  return facings
}
/** Where the bar of the palm starts at the wrist, and which way it runs. */
export function palmBar(near: Segment[]) {
  const across = near[12].pivot.clone().sub(near[3].pivot).normalize()
  const way = near[6].pivot.clone().sub(near[0].pivot)
  way.addScaledVector(across, -way.dot(across)).normalize()
  const from = near[6].pivot.clone().add(near[9].pivot).divideScalar(2)
  return { way, from: from.addScaledVector(way, -bars.palm.long) }
}
const ao = `
struct Hinge { base:vec3f, inv:f32, line:vec3f, radius:f32 }
struct ShadeSource { pos:vec3f, contact:f32, x:f32, y:f32, z:f32, digit:f32 }
struct Tint { heat:f32, nail:f32, root:f32, facing:u32 }
struct Pose { turn:array<vec4f,51>, rest:array<vec4f,2> }
@group(0) @binding(0) var<storage,read> points:array<ShadeSource>;
@group(0) @binding(1) var<storage,read_write> outc:array<f32>;
@group(0) @binding(2) var<storage,read> segments:array<Hinge>;
@group(0) @binding(3) var<storage,read> tints:array<Tint>;
@group(0) @binding(4) var<uniform> pose:Pose;
@group(0) @binding(5) var<storage,read> who:array<vec4u>;
@group(0) @binding(6) var<storage,read> links:array<vec2f>;
// How much of the room each vertex of the coarse hand sees.
@group(0) @binding(7) var<storage,read_write> lights:array<f32>;
${ease}
// The neck takes light from the skin just above it and close around it, as
// dimAtNeck has it in fretting-skin.ts.
fn atNeck(p:vec3f)->f32{
 let neck=segments[15].base; let end=neck.z;
 if(end==0.||p.z<0.||p.z>=480.){return -1.;}
 let half=neck.x+neck.y*p.z;
 var above=40.;
 if(p.y>0.){if(abs(p.x)<half+3.){above=p.y;}}
 else if(p.z<end){above=max(0.,length(vec2f(p.x/half,min(0.,p.y+5.9)/16.5))-1.)*18.;}
 return select(-1.,.75*exp(-above*.19),above<40.);
}
// The same as hides in shade.ts.
fn hides(to:vec3f, n:vec3f, way:vec3f, long:f32, radius:f32)->f32{
 let start=dot(to,way); let level=dot(way,n);
 let across=to-start*way; let high=dot(across,n); let floor=-${bars.sunk}*radius;
 var lo=start; var hi=start+long;
 let first=high+lo*level; let last=high+hi*level;
 if(max(first,last)<=floor){return 0.;}
 if(first<floor){lo=(floor-high)/level;} else if(last<floor){hi=(floor-high)/level;}
 let away=max(length(across),.9*radius);
 let a=lo/sqrt(lo*lo+away*away); let b=hi/sqrt(hi*hi+away*away);
 let span=.6366*(b-a)-.1366*(b*b*b-a*a*a);
 let faces=span*high/away+(b*b-a*a)*.3183*level;
 let wide=min(radius/away,1.); let edge=${bars.sunk}*wide*span;
 if(faces>=edge){return faces*wide;}
 let part=max(0.,faces+edge);
 return part*part*wide/(4.*edge);
}
@compute @workgroup_size(128) fn light(@builtin(global_invocation_id) tid:vec3u){
 let k=tid.x;
 if(k>=arrayLength(&lights)){return;}
 let q=points[k]; let own=floor(q.digit);
 lights[k]=1.;
 if(q.x<=-100.){return;}
 // The bones turn the skin along with them.
 let rest=unpack4x8snorm(tints[k].facing); let flat=vec4f(rest.xyz,0.);
 var n=vec3f(0.);
 for(var l=who[k].z;l<who[k].z+who[k].w;l++){
   let b=3u*u32(links[l].x);
   n+=links[l].y*vec3f(dot(pose.turn[b],flat),dot(pose.turn[b+1u],flat),dot(pose.turn[b+2u],flat));
 }
 n=normalize(n);
 var shade=0.;
 for(var d=0u;d<5u;d++){
   let thick=select(vec3f(${bars.finger}),vec3f(${bars.thumb}),d==0u);
   var hid=0.;
   for(var i=0u;i<3u;i++){
     let h=segments[3u*d+i]; let short=sqrt(h.inv);
     hid+=hides(h.base-q.pos,n,h.line*short,1./short,h.radius*thick[i]);
   }
   let share=select(select(${bars.other},select(${bars.own},${bars.thumbOwn},d==0u),own==f32(d)),select(${bars.fingerOnPalm},${bars.thumbOnPalm},d==0u),own<0.);
   shade+=share*hid;
 }
 if(own>=0.){let palm=segments[16]; shade+=${bars.palm.share}*hides(palm.base-q.pos,n,palm.line,${bars.palm.long},${bars.palm.radius});}
 shade*=ease((q.x+100.)/23.)*(1.-rest.w);
 lights[k]=${bars.least}+${1 - bars.least}*exp(-shade*(1.+${bars.over}*shade));
}
@compute @workgroup_size(128) fn shade(@builtin(global_invocation_id) tid:vec3u){
 let k=tid.x;
 if(k>=arrayLength(&points)){return;}
 let q=points[k];
 let own=floor(q.digit);
 let pale=fract(q.digit)/.9;
 let t=tints[k];
 let under=atNeck(q.pos);
 let contact=select(q.contact,under,under>=0.);
 let w=who[k];
 let a=(lights[w.x&65535u]+lights[w.x>>16u]+lights[w.y&65535u]+lights[w.y>>16u])/4.;
 let palm=1.-ease((q.z+11.)/17.);
 let v=max(vec3f(a),((a*vec3f(${cubic(0)})+vec3f(${cubic(1)}))*a+vec3f(${cubic(2)}))*a);
 let cool=min(0.,t.heat);
 let c=(1.-.6*contact*select(1.-t.root,ease((q.x-20.)/25.),own!=0.))*mix(vec3f(.548+.02*t.heat+.045*cool+.03*palm,.282-.062*t.heat+.03*cool+.008*palm,.2-.036*t.heat+.02*cool+.022*palm),vec3f(.61,.335,.28),t.nail);
 outc[3u*k]=c.x*v.x; outc[3u*k+1u]=c.y*(v.y+mix(.12,.115,t.nail)*pale); outc[3u*k+2u]=c.z*(v.z+mix(.08,.05,t.nail)*pale);
}
`
type Table = Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>
// The triangles around each vertex, what colours it and what carries it. Both
// hands use the same.
let tables: { sheet: Table[]; tint: Table; bones: Table[] } | undefined
function skinTables() {
  if (tables) return tables
  const { n, index, nail, flush } = anatomy()
  const e = new Uint32Array(4 * n),
    j = new Uint32Array(index.length * 2)
  for (const v of index) e[4 * v + 2] += 2
  for (let i = 0, at = 0; i < n; i++) {
    e[4 * i] = 3 * i
    e[4 * i + 1] = at
    at += e[4 * i + 2]
  }
  const next = Uint32Array.from({ length: n }, (_, i) => e[4 * i + 1])
  for (let i = 0; i < index.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const v = index[i + k]
      j[next[v]++] = 3 * index[i + ((k + 1) % 3)]
      j[next[v]++] = 3 * index[i + ((k + 2) % 3)]
    }
  const tint = new Float32Array(n * 4),
    faces = new Int32Array(tint.buffer),
    root = thumbRoot(),
    to = new Int32Array(facing().buffer)
  for (let i = 0; i < n; i++) {
    tint[4 * i] = warmth(flush[i])
    tint[4 * i + 1] = nail[i] / 255
    tint[4 * i + 2] = root[i]
    faces[4 * i + 3] = to[i]
  }
  const { p, id, parents, links } = anatomy()
  const rest = new Float32Array(4 * n),
    who = new Uint32Array(4 * n)
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = parents.subarray(4 * i, 4 * i + 4)
    rest.set([p[3 * i], p[3 * i + 1], p[3 * i + 2], digitOf[id[4 * i]]], 4 * i)
    who.set(
      [
        a + b * 65536,
        c + d * 65536,
        links.start[i],
        links.start[i + 1] - links.start[i],
      ],
      4 * i,
    )
  }
  const shares = Float32Array.from({ length: 2 * links.bone.length }, (_, k) =>
    k % 2 ? links.share[k >> 1] : links.bone[k >> 1],
  )
  return (tables = { sheet: [e, j], tint, bones: [rest, who, shares] })
}

import * as T from 'three/webgpu'
// The one Three r187-specific seam. Only borrow existing vertex buffers.
// The renderer owns their lifetime. No storage binding or readback required.
type Backend = {
  isWebGPUBackend?: boolean
  device: GPUDevice
  get(a: unknown): { buffer?: GPUBuffer }
}
type Context = { device: GPUDevice; dest: GPUBuffer[]; valid: () => boolean }
type Hand = ReturnType<typeof laid>
type Compute = {
  source: Float32Array
  /**
   * Takes in where the skin is that touches something. Of the fretting hand it takes
   * how far that is from where the bones carry it, so it can go on with them.
   */
  touch: (hand: Hand) => void
  /** Carries that along with the bones, and paints it. */
  run: (
    hand: Pick<Hand, 'turns' | 'offsets' | 'arm' | 'mirror'>,
    joints: Segment[],
    neck: number[],
  ) => void
  valid: () => boolean
  dispose: () => void
}
// All skin that something has moved or pressed, one after the other, and how much of it
// there is.
function gather(
  { to, mirror, asked, count, vertex, digit, plain, isShaded }: Hand,
  source: Float32Array,
  spots: Float32Array,
  which: Uint32Array,
) {
  const goes = mirror > 0 ? 1 : 0
  let some = 0
  for (let l = 0; l < count; l++) {
    const k = vertex[asked[l]],
      c = 3 * k,
      j = 8 * k
    const x = plain[3 * l],
      y = plain[3 * l + 1],
      z = plain[3 * l + 2]
    const seen = isShaded[k]
    const contact = seen ? source[j + 3] : 0,
      pale = seen ? source[j + 7] : digit[asked[l]]
    // Skin that nothing has moved or pressed is there already.
    if (
      to[c] === x &&
      to[c + 1] === y &&
      to[c + 2] === z &&
      !contact &&
      pale === Math.floor(pale)
    )
      continue
    const i = 8 * some
    which[some++] = k
    spots[i] = (seen ? source[j] : x) - goes * x
    spots[i + 1] = (seen ? source[j + 1] : y) - goes * y
    spots[i + 2] = (seen ? source[j + 2] : mirror * z) - goes * z
    spots[i + 3] = contact
    spots[i + 4] = to[c] - goes * x
    spots[i + 5] = to[c + 1] - goes * y
    spots[i + 6] = to[c + 2] - goes * z
    spots[i + 7] = pale
  }
  return some
}
const active = new WeakMap<T.Mesh, Compute>()
const preparing = new WeakSet<T.Mesh>()
const stopped = new WeakSet<T.Mesh>()
export function stopCompute(mesh: T.Mesh) {
  stopped.add(mesh)
  active.get(mesh)?.dispose()
  active.delete(mesh)
}
export function computeFor(mesh: T.Mesh) {
  const gpu = active.get(mesh)
  if (!gpu || gpu.valid()) return gpu
  stopCompute(mesh)
}
export function prepareCompute(mesh: T.Mesh, renderer: T.WebGPURenderer) {
  if (
    !mesh.visible ||
    preparing.has(mesh) ||
    stopped.has(mesh) ||
    active.has(mesh)
  )
    return
  const backend = renderer.backend as unknown as Backend
  if (!backend?.isWebGPUBackend || !backend.device || !backend.get) return
  const attrs = ['position', 'normal', 'color'].map(
    (k) => mesh.geometry.attributes[k] as T.BufferAttribute,
  )
  const dest = attrs.map((a) => a && backend.get(a)?.buffer) as GPUBuffer[]
  const device = backend.device
  if (
    dest.some(
      (b, i) =>
        !b ||
        !(b.usage & GPUBufferUsage.COPY_DST) ||
        b.size < attrs[i].array.byteLength,
    )
  )
    return
  const valid = () =>
    !stopped.has(mesh) &&
    attrs.every((a, i) => backend.get(a)?.buffer === dest[i])
  preparing.add(mesh)
  const owned: GPUBuffer[] = []
  const dispose = () => {
    for (const b of owned) b.destroy()
    owned.length = 0
  }
  const refuse = () => {
    dispose()
    stopped.add(mesh)
  }
  // The driver compiles beside the drawing. Until it is done, and every
  // resource passed validation, the hand is worked out here.
  void programs(device)
    .then((made) => {
      if (!valid()) return refuse()
      device.pushErrorScope('validation')
      let candidate: Compute | undefined
      try {
        candidate = createCompute({ device, dest, valid }, made, owned, dispose)
      } finally {
        void device
          .popErrorScope()
          .then((error) => {
            if (!candidate || error || !valid()) return refuse()
            for (const a of attrs) a.setUsage(T.StaticDrawUsage)
            active.set(mesh, candidate)
          })
          .catch(refuse)
      }
    })
    .catch(refuse)
}
type Programs = Record<
  'norm' | 'light' | 'shade' | 'carry' | 'touch',
  GPUComputePipeline
>
const compiled = new WeakMap<GPUDevice, Promise<Programs>>()
/** Has the programs compiled ahead of the first hand. */
export function askCompute(renderer: T.WebGPURenderer) {
  const backend = renderer.backend as unknown as Backend
  // A refusal is dealt with by the first hand that needs them.
  if (backend.isWebGPUBackend) programs(backend.device).catch(() => {})
}
// Both hands run the same programs.
function programs(device: GPUDevice) {
  const old = compiled.get(device)
  if (old) return old
  const compile = (code: string, entryPoint: string) =>
    device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: device.createShaderModule({ code }), entryPoint },
    })
  const job = Promise.all([
    compile(shader, 'normal'),
    compile(ao, 'light'),
    compile(ao, 'shade'),
    compile(bend, 'carry'),
    compile(bend, 'touch'),
  ]).then(([norm, light, shade, carry, touch]) => ({
    norm,
    light,
    shade,
    carry,
    touch,
  }))
  compiled.set(device, job)
  return job
}
function createCompute(
  { device, dest, valid }: Context,
  { norm, light, shade, carry, touch }: Programs,
  owned: GPUBuffer[],
  dispose: () => void,
): Compute {
  const q = device.queue
  const raw = (size: number) => {
    const b = device.createBuffer({
      size,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_DST |
        GPUBufferUsage.COPY_SRC,
    })
    owned.push(b)
    return b
  }
  const filled = (data: Table) => {
    const b = raw(data.byteLength)
    q.writeBuffer(b, 0, data)
    return b
  }
  const { n } = anatomy()
  const { sheet, tint, bones } = skinTables()
  const [rest, who, links] = bones.map(filled)
  const len = n * 12
  const pos = raw(len),
    normal = raw(len),
    color = raw(len)
  const source = new Float32Array(n * 8),
    hinges = new Float32Array(17 * 8)
  const points = raw(source.byteLength),
    segs = raw(hinges.byteLength)
  // Twelve numbers for each bone, eight more, and the skin that touches something.
  const pose = new Float32Array(17 * 12 + 8),
    counts = new Uint32Array(pose.buffer),
    spotted = 17 * 12 + 6,
    spots = new Float32Array(n * 8),
    which = new Uint32Array(n)
  const poses = device.createBuffer({
    size: pose.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  owned.push(poses)
  const moved = raw(master().cage.n * 12),
    touching = raw(spots.byteLength),
    touched = raw(which.byteLength)
  const group = (
    pipe: GPUComputePipeline,
    bufs: GPUBuffer[],
    at = (i: number) => i,
  ) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: bufs.map((buffer, i) => ({
        binding: at(i),
        resource: { buffer },
      })),
    })
  const carryG = group(carry, [poses, points, pos, rest, who, links, moved])
  const touchG = group(touch, [poses, points, pos, touching, touched], (i) =>
    i < 3 ? i : i + 4,
  )
  const normG = group(norm, [pos, normal, ...sheet.map(filled)])
  const tints = filled(tint),
    coarse = master().cage.n,
    lights = raw(4 * coarse)
  const lightG = group(
    light,
    [points, segs, tints, poses, who, links, lights],
    (i) => (i ? i + 1 : 0),
  )
  const colorG = group(
    shade,
    [points, color, segs, tints, who, lights],
    (i) => [0, 1, 2, 3, 5, 7][i],
  )
  return {
    source,
    valid,
    dispose,
    touch(hand) {
      const some = gather(hand, source, spots, which)
      counts[spotted] = some
      // The fretting hand goes on with its bones, the picking hand stays put.
      counts[spotted + 1] = hand.mirror > 0 ? 0 : 1
      if (!some) return
      q.writeBuffer(touching, 0, spots, 0, 8 * some)
      q.writeBuffer(touched, 0, which, 0, some)
    },
    run({ turns, offsets, arm, mirror }, H, neck) {
      for (let i = 0; i < 15; i++) {
        const { pivot, line, inv, radius } = H[i]
        const a = i * 8
        pivot.toArray(hinges, a)
        hinges[a + 3] = inv
        line.toArray(hinges, a + 4)
        hinges[a + 7] = radius
      }
      hinges.set(neck, 15 * 8)
      const { from, way } = palmBar(H)
      from.toArray(hinges, 16 * 8)
      way.toArray(hinges, 16 * 8 + 4)
      pose.set(turns)
      pose.set([...arm.numbers, mirror], turns.length)
      q.writeBuffer(poses, 0, pose)
      q.writeBuffer(moved, 0, offsets as Float32Array<ArrayBuffer>)
      q.writeBuffer(segs, 0, hinges)
      const count = counts[spotted]
      const cmd = device.createCommandEncoder()
      const pass = cmd.beginComputePass()
      pass.setPipeline(carry)
      pass.setBindGroup(0, carryG)
      pass.dispatchWorkgroups(Math.ceil(n / 128))
      if (count) {
        pass.setPipeline(touch)
        pass.setBindGroup(0, touchG)
        pass.dispatchWorkgroups(Math.ceil(count / 128))
      }
      pass.setPipeline(norm)
      pass.setBindGroup(0, normG)
      pass.dispatchWorkgroups(Math.ceil(n / 128))
      pass.setPipeline(light)
      pass.setBindGroup(0, lightG)
      pass.dispatchWorkgroups(Math.ceil(coarse / 128))
      pass.setPipeline(shade)
      pass.setBindGroup(0, colorG)
      pass.dispatchWorkgroups(Math.ceil(n / 128))
      pass.end()
      ;[pos, normal, color].forEach((x, i) =>
        cmd.copyBufferToBuffer(x, 0, dest[i], 0, len),
      )
      q.submit([cmd.finish()])
    },
  }
}
