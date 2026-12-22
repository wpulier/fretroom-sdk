import { anatomy } from './picking-bind.ts'
const shader = `
struct Edge { v:u32, start:u32, count:u32, w:f32 }
struct Hinge { base:vec3f, inv:f32, line:vec3f, radius:f32 }
struct ShadeSource { pos:vec3f, contact:f32, x:f32, y:f32, z:f32, digit:f32 }
struct Tint { heat:f32, nail:f32 }
@group(0) @binding(0) var<storage,read> src: array<f32>;
@group(0) @binding(1) var<storage,read_write> dst: array<f32>;
@group(0) @binding(2) var<storage,read> edges: array<Edge>;
@group(0) @binding(3) var<storage,read> neighbors: array<u32>;
fn load3(i:u32) -> vec3f {return vec3f(src[i],src[i+1u],src[i+2u]);}
fn save3(i:u32,v:vec3f){dst[i]=v.x; dst[i+1u]=v.y; dst[i+2u]=v.z;}
@compute @workgroup_size(128) fn relax(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  if(i>=arrayLength(&edges)){return;}
  let e=edges[i];
  // Accumulate local offsets. Absolute world Z can exceed 500 mm and
  // averaging it in f32 amplifies rounding error along the thumb web.
  let here=load3(e.v);
  var v=vec3f(0.0);
  for(var k=0u;k<e.count;k++){v+=load3(neighbors[e.start+k])-here;}
  save3(e.v,here+e.w*(v/f32(e.count)));
}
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
// Normals use the final deformed mesh. Shading uses the pre-relaxation
// skin position, matching the CPU lighting and fingertip pressure colour.
const fretShader =
  shader +
  `
struct Surface { pos:vec3f, blanch:f32, tone:f32, vein:f32, x:f32, digit:f32 }
@group(0) @binding(4) var<storage,read> skin: array<Surface>;
@group(0) @binding(5) var<storage,read> crown: array<vec4f>;
@group(0) @binding(6) var<storage,read> tips: array<f32>;
@group(0) @binding(7) var<storage,read> base: array<f32>;
@compute @workgroup_size(128) fn finish(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;
  let n=arrayLength(&edges);
  if(i>=n){return;}
  let k=3u*i;
  let edge=edges[i];
  let p=load3(k);
  var acc=vec3f(0.);
  for(var j=0u;j<edge.count;j+=2u){
    let a=load3(neighbors[edge.start+j]); let b=load3(neighbors[edge.start+j+1u]);
    acc+=cross(a-p,b-p);
  }
  if(dot(acc,acc)>0.){acc=normalize(acc);}
  let plate=crown[i];
  if(plate.w>0.){acc=normalize(mix(acc,plate.xyz,plate.w));}
  save3(k,acc);
  let s=skin[i];
  var light=1.;
  if(s.pos.y>0. && abs(s.pos.x)<26. && s.pos.z>=0. && s.pos.z<480.){
    light-=0.39*exp(-s.pos.y*0.19);
  }
  if(s.digit>=0. || s.x > -80.){
    var dist=600.;
    for(var j=0u;j<15u;j++){
      if(i32(s.digit)==i32(j/3u) || (s.digit<0. && j%3u==0u)){continue;}
      let a=j*3u;
      let d=s.pos-vec3f(tips[a],tips[a+1u],tips[a+2u]);
      dist=min(dist,dot(d,d));
    }
    let fade=select(1.,0.48*smoothstep(-80.,-30.,s.x),s.digit<0.);
    let t=clamp((680.-dist)/620.,0.,1.);
    light*=1.-fade*0.77*t*t;
  }
  let tint=vec3f(0.18+0.82*light-0.025*s.tone-0.113*s.vein,
    light+0.12*s.blanch-0.123*s.tone+0.022*s.vein,
    light+0.11*s.blanch-0.117*s.tone-0.036*s.vein);
  save3(k+3u*n, tint*vec3f(base[k],base[k+1u],base[k+2u]));
}
`
const ao = `
struct Hinge { base:vec3f, inv:f32, line:vec3f, radius:f32 }
struct ShadeSource { pos:vec3f, contact:f32, x:f32, y:f32, z:f32, digit:f32 }
struct Tint { heat:f32, nail:f32 }
@group(0) @binding(0) var<storage,read> points:array<ShadeSource>;
@group(0) @binding(1) var<storage,read_write> outc:array<f32>;
@group(0) @binding(2) var<storage,read> segments:array<Hinge>;
@group(0) @binding(3) var<storage,read> tints:array<Tint>;
fn ease(x:f32)->f32{return smoothstep(0.,1.,x);}
@compute @workgroup_size(128) fn shade(@builtin(global_invocation_id) tid:vec3u){
 let k=tid.x;
 if(k>=arrayLength(&points)){return;}
 let q=points[k];
 var a=1.-q.contact*.43;
 if(q.x > -100.){
   for(var d=0u;d<5u;d++){
     if(q.digit==f32(d)||(q.digit<0.&&d==0u&&q.y < -20.&&q.x < -9.)){continue;}
     var occ=0.;
     for(var j=3u*d;j<3u*d+3u;j++){
       let h=segments[j];
       let r=q.pos-h.base;
       let f=clamp(dot(r,h.line)*h.inv,0.,1.);
       let diff=r-f*h.line;
       let len2=dot(diff,diff);
       if(len2>1050.){continue;}
       let gap=max(0.,sqrt(len2)-h.radius);
       let fade=select(1.,ease((f-.21)/.67),j%3u==0u)*ease((1050.-len2)/450.);
       occ=max(occ,(fade*.62)/(1.+gap*.17+gap*gap*.022));
     }
     a*=1.-occ*ease((q.x+100.)/23.);
   }
 }
 let t=tints[k];
 let v=a*(1.+.12*(1.-a));
 let palm=1.-ease((q.z+11.)/17.);
 let c=select(vec3f(.555+.023*t.heat+.048*palm,.277-.046*t.heat+.023*palm,.184-.021*t.heat+.031*palm),vec3f(.643,.317,.246),t.nail!=0.);
 outc[3u*k]=c.x*v; outc[3u*k+1u]=c.y*a; outc[3u*k+2u]=c.z*a;
}
`
function dataFor(stencil: Uint32Array, weights: Float32Array) {
  const edge = new Uint32Array(weights.length * 4),
    floats = new Float32Array(edge.buffer)
  let adj = []
  for (let i = 0, j = 0; i < stencil.length; j += 4) {
    const v = stencil[i++],
      n = stencil[i++]
    edge[j] = v
    edge[j + 1] = adj.length
    edge[j + 2] = n
    floats[j + 3] = weights[j / 4]
    for (let k = 0; k < n; k++) adj.push(stencil[i++])
  }
  return [edge, new Uint32Array(adj)]
}
function normalData(n: number, index: ArrayLike<number>) {
  const adj = Array.from({ length: n }, () => [] as number[])
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2]
    adj[a].push(3 * b, 3 * c)
    adj[b].push(3 * c, 3 * a)
    adj[c].push(3 * a, 3 * b)
  }
  const e = new Uint32Array(4 * n),
    j = new Uint32Array(index.length * 2)
  let at = 0
  for (let i = 0; i < n; i++) {
    e[4 * i] = 3 * i
    e[4 * i + 1] = at
    e[4 * i + 2] = adj[i].length
    j.set(adj[i], at)
    at += adj[i].length
  }
  return [e, j]
}

import * as T from 'three/webgpu'
type Hinge = { pivot: T.Vector3; line: T.Vector3; inv: number; radius: number }
// The one Three r187-specific seam. Only borrow existing vertex buffers.
// The renderer owns their lifetime. No storage binding or readback required.
type Backend = {
  isWebGPUBackend?: boolean
  device: GPUDevice
  get(a: unknown): { buffer?: GPUBuffer }
}
type Context = { device: GPUDevice; dest: GPUBuffer[]; valid: () => boolean }
type Compute = {
  source: Float32Array
  fret?: {
    crown: Float32Array
    run: (dst: Float32Array, occluders: Float64Array) => void
  }
  run?: (dst: Float32Array, joints: Hinge[]) => void
  valid: () => boolean
  dispose: () => void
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
export function prepareCompute(
  mesh: T.Mesh,
  renderer: T.WebGPURenderer,
  fret = false,
) {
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
  device.pushErrorScope('validation')
  let candidate: Compute | undefined
  const dispose = () => {
    for (const b of owned) b.destroy()
    owned.length = 0
  }
  try {
    candidate = createCompute(
      { device, dest, valid },
      owned,
      dispose,
      fret ? mesh : undefined,
    )
  } catch {
    stopped.add(mesh)
  }
  // Only switch to compute once every resource passed validation.
  void device
    .popErrorScope()
    .then((error) => {
      if (!candidate || error || !valid()) {
        dispose()
        stopped.add(mesh)
        return
      }
      for (const a of attrs) a.setUsage(T.StaticDrawUsage)
      active.set(mesh, candidate)
    })
    .catch(() => {
      dispose()
      stopped.add(mesh)
    })
}
function createCompute(
  { device, dest, valid }: Context,
  owned: GPUBuffer[],
  dispose: () => void,
  fret?: T.Mesh,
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
  const filled = (
    data: Uint32Array<ArrayBuffer> | Float32Array<ArrayBuffer>,
  ) => {
    let b = raw(data.byteLength)
    q.writeBuffer(b, 0, data)
    return b
  }
  if (fret) {
    // Fretting positions already include the neck profile, pad spacing,
    // string grooves and fret crowns. Keep those constraints on the CPU.
    const n = fret.geometry.attributes.position.count,
      len = n * 12
    const source = new Float32Array(n * 8),
      crown = new Float32Array(n * 4)
    const tips = new Float32Array(45)
    const pos = raw(len)
    const surface = raw(source.byteLength),
      nail = raw(crown.byteLength),
      fingers = raw(tips.byteLength)
    const base = filled(fret.userData.base.slice())
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ code: fretShader }),
        entryPoint: 'finish',
      },
    })

    // Pack the two outputs into one storage binding to stay within
    // the baseline eight storage buffers per shader stage.
    const result = raw(len * 2)
    const buffers = [
      pos,
      result,
      ...normalData(n, fret.geometry.index!.array).map(filled),
      surface,
      nail,
      fingers,
      base,
    ]
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: buffers.map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    })
    return {
      source,
      dispose,
      valid,
      fret: {
        crown,
        run(arr, occluders) {
          tips.set(occluders)
          q.writeBuffer(fingers, 0, tips)
          q.writeBuffer(surface, 0, source)
          q.writeBuffer(nail, 0, crown)
          q.writeBuffer(pos, 0, arr as Float32Array<ArrayBuffer>)
          const cmd = device.createCommandEncoder(),
            pass = cmd.beginComputePass()
          pass.setPipeline(pipeline)
          pass.setBindGroup(0, group)
          pass.dispatchWorkgroups(Math.ceil(n / 128))
          pass.end()
          cmd.copyBufferToBuffer(pos, 0, dest[0], 0, len)
          cmd.copyBufferToBuffer(result, 0, dest[1], 0, len)
          cmd.copyBufferToBuffer(result, len, dest[2], 0, len)
          q.submit([cmd.finish()])
        },
      },
    }
  }
  const { n, stencil, influence, web, webFade, index, nail, flush } = anatomy()
  const len = n * 12
  const pos = raw(len),
    tmp = raw(len),
    normal = raw(len),
    color = raw(len)
  const source = new Float32Array(n * 8),
    hinges = new Float32Array(15 * 8)
  const points = raw(source.byteLength),
    segs = raw(hinges.byteLength)
  const tint = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    tint[2 * i] = flush[i]
    tint[2 * i + 1] = nail[i]
  }
  const mod = device.createShaderModule({ code: shader })
  const compile = (module: GPUShaderModule, entryPoint: string) =>
    device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint },
    })
  const smooth = compile(mod, 'relax'),
    norm = compile(mod, 'normal'),
    shade = compile(device.createShaderModule({ code: ao }), 'shade')
  const group = (pipe: GPUComputePipeline, bufs: GPUBuffer[]) =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: bufs.map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    })
  const main = dataFor(stencil, influence).map(filled),
    thumb = dataFor(web, webFade).map(filled)
  const pair = (b: GPUBuffer[]) => [
    group(smooth, [pos, tmp, ...b]),
    group(smooth, [tmp, pos, ...b]),
  ]
  const wholeG = pair(main),
    thumbG = pair(thumb)
  const normG = group(norm, [tmp, normal, ...normalData(n, index).map(filled)])
  const colorG = group(shade, [points, color, segs, filled(tint)])
  return {
    source,
    valid,
    dispose,
    run(arr, H) {
      for (let i = 0; i < 15; i++) {
        const { pivot, line, inv, radius } = H[i]
        const a = i * 8
        pivot.toArray(hinges, a)
        hinges[a + 3] = inv
        line.toArray(hinges, a + 4)
        hinges[a + 7] = radius
      }
      q.writeBuffer(points, 0, source)
      q.writeBuffer(segs, 0, hinges)
      q.writeBuffer(pos, 0, arr as Float32Array<ArrayBuffer>)
      const cmd = device.createCommandEncoder()
      cmd.copyBufferToBuffer(pos, 0, tmp, 0, len)
      let pass = cmd.beginComputePass()
      pass.setPipeline(shade)
      pass.setBindGroup(0, colorG)
      pass.dispatchWorkgroups(Math.ceil(n / 128))
      pass.setPipeline(smooth)
      for (let i = 0; i < 3; i++) {
        pass.setBindGroup(0, wholeG[i % 2])
        pass.dispatchWorkgroups(Math.ceil(influence.length / 128))
      }
      pass.end()
      cmd.copyBufferToBuffer(tmp, 0, pos, 0, len)
      pass = cmd.beginComputePass()
      pass.setPipeline(smooth)
      for (let i = 0; i < 28; i++) {
        pass.setBindGroup(0, thumbG[1 - (i % 2)])
        pass.dispatchWorkgroups(Math.ceil(webFade.length / 128))
      }
      pass.setPipeline(norm)
      pass.setBindGroup(0, normG)
      pass.dispatchWorkgroups(Math.ceil(n / 128))
      pass.end()
      ;[tmp, normal, color].forEach((x, i) =>
        cmd.copyBufferToBuffer(x, 0, dest[i], 0, len),
      )
      q.submit([cmd.finish()])
    },
  }
}
