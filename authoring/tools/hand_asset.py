"""Build just the left hand and wrist from the CC0 MakeHuman HM08 assets.
The artist coordinate system is +X along the middle finger, +Y to the little finger,
+Z out of the back of the hand. Bone pivots and positions are millimetres.
"""
import json
import struct
from pathlib import Path
from collections import defaultdict
import subprocess
import numpy as np

path=Path('art/hand')
sk=json.loads((path/'default.mhskel').read_text())
weights=json.loads((path/'default_weights.mhw').read_text())['weights']
v,uv,faces=[],[],[]
body=False
for line in (path/'base.obj').read_text().splitlines():
    if line.startswith('v '): v.append(list(map(float,line.split()[1:])))
    if line.startswith('vt '): uv.append(list(map(float,line.split()[1:3])))
    if line.startswith('g '):body=line=='g body'
    if body and line.startswith('f '):faces.append([[int(k)-1 for k in s.split('/')[:2]] for s in line.split()[1:]])
v=np.array(v)*100
uv=np.array(uv)
def joint(b,end='head'):return v[sk['joints'][b+'.L____'+end]].mean(0)
def unit(p):return p/np.linalg.norm(p)
mid=joint('finger3-1')
f=unit(mid-joint('wrist'))
back=unit(np.cross(f,joint('finger5-1')-joint('finger2-1')))
basis=np.stack([f,np.cross(back,f),back],axis=1)
def local(p):return (p-mid)@basis
chains=np.array([local(np.array([joint(f'finger{i}-{j}') for j in [1,2,3]]+[joint(f'finger{i}-3','tail')])) for i in range(1,6)])
coords=local(v)
bones=['palm','arm']+[f'finger{i}-{j}' for i in range(1,6) for j in [1,2,3]]
skin=np.zeros((len(v),len(bones)))
for name,ws in weights.items():
    part=name.split('.')[0]
    if not name.endswith('.L'):continue
    if part.startswith('lowerarm'):b=1
    elif part.startswith('metacarpal') or part=='wrist':b=0
    elif part in bones:b=bones.index(part)
    else:continue
    for i,w in ws:skin[i,b]+=w
ids={}
tex=defaultdict(list)
quads=[]
for face in faces:
    if not all(skin[i].sum()>.92 and coords[i,0]>-224 for i,t in face):continue
    for i,t in face:
        ids.setdefault(i,len(ids));tex[i].append(t)
    quads.append([ids[i] for i,t in face])
# Bake the surface colour into the mesh. No non-hand geometry or texture leaves the build folder.
raw=subprocess.check_output(['node','-e',"""require('sharp')('art/hand/skin.png').removeAlpha().raw().toBuffer().then(b=>process.stdout.write(b))"""])
pixels=np.frombuffer(raw,dtype=np.uint8).reshape(2048,2048,3)/255.
def sample(i):
    u=uv[tex[i]];x,y=(u*2047).round().astype(int).T
    return np.median(pixels[2047-y,x],axis=0)
data=np.concatenate([coords[list(ids)],np.stack([sample(i) for i in ids]),skin[list(ids)]],axis=1)
def subdivide(p,q):
    face=np.array([p[a].mean(0) for a in q])
    edges=defaultdict(list);around=defaultdict(set);touch=defaultdict(set)
    for i,a in enumerate(q):
        for j,k in zip(a,a[1:]+[a[0]]):
            edges[tuple(sorted((j,k)))].append(i)
            around[j].add(k);around[k].add(j);touch[j].add(i)
    mid=[];ei={}
    for (a,b),fs in edges.items():
        ei[a,b]=ei[b,a]=len(p)+len(face)+len(mid)
        mid.append((p[a]+p[b]+face[fs].sum(0))/4 if len(fs)==2 else (p[a]+p[b])*.5)
    result=p.copy()
    for i,ns in around.items():
        n=len(ns)
        if n==len(touch[i]): result[i]=(face[list(touch[i])].mean(0)+p[list(ns)].mean(0)+(n-2)*p[i])/n
    faces=[[b,ei[b,a[(j+1)%len(a)]],len(p)+i,ei[a[j-1],b]] for i,a in enumerate(q) for j,b in enumerate(a)]
    return np.concatenate([result,face,mid]),faces
for _ in range(2):data,quads=subdivide(data,quads)
p,c,w=data[:,:3],data[:,3:6],data[:,6:]
w=w/w.sum(1)[:,None]
# Bake curvature and skin perfusion near the distal pads and the nail folds.
q=np.array(quads)
tri=np.concatenate([q[:,[0,1,2]],q[:,[2,3,0]]])
norm=np.zeros_like(p)
poly=np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]])
for j in range(3):np.add.at(norm,tri[:,j],poly)
norm/=np.maximum(1e-8,np.linalg.norm(norm,axis=1)[:,None])
neighbors=np.zeros_like(p);counts=np.zeros(len(p))
for j in range(4):
    np.add.at(neighbors,q[:,j],p[q[:,(j+1)%4]])
    np.add.at(counts,q[:,j],1)
curve=((neighbors/np.maximum(counts[:,None],1)-p)*norm).sum(1)
print('colours',np.round(np.percentile(c,[5,50,95],axis=0),2),'vertices',len(p))
c=np.clip(c/np.median(c,axis=0)*[.776,.548,.427],.1,.98)
c*=np.clip(1-curve[:,None]*.7,.65,1.025)
nails=np.zeros(len(p))
for i,chain in enumerate(chains):
    tip=chain[-2]
    a=unit(chain[-1]-tip)
    lateral=unit(np.cross([0,0,1],a))
    d=unit(np.cross(a,lateral))
    x,y,z=((p-tip)@np.stack([a,lateral,d],axis=1)).T
    length=np.linalg.norm(chain[-1]-tip)
    within=w[:,4+3*i]>.4
    # Match the individual nail beds in the realtime material. Keep relief
    # in the mesh so that the free edges cast real shadows from grazing angles.
    nx=(x/length-.70)/.246
    ny=(y+[0,.12,1.2,.35,.18][i])/[5.6,5.12,5.25,4.93,4.1][i]
    shape=nx**4+.74*ny**2+.26*ny**4
    mask=within*np.clip((z-.6)/1.55,0,1)
    nail=np.clip((1.09-shape)/.19,0,1)*mask
    relief=.29*nail+.11*np.clip(nx,0,1)*nail-.116*np.exp(-((shape-1.24)*2.3)**2)*mask
    p+=relief[:,None]*d
    nails+=nail
    red=np.clip(x/length,0,1)*within
    c*=1+red[:,None]*[.04,-.05,-.013]
    c=c*(1-nail[:,None])+nail[:,None]*([.836,.606,.551]+np.clip((x/length-.85)*13,0,1)[:,None]*[.06,.16,.15])
ind=np.argsort(-w,axis=1)[:,:4]
ww=np.take_along_axis(w,ind,axis=1)
assert ww.sum(1).min()>.85 and len(p)<65536
ww/=ww.sum(1)[:,None]
with open('src/hand.bin','wb') as fp:
    fp.write(struct.pack('<II',len(p),tri.size))
    for arr,t in [(chains,'<f4'),(local(joint('wrist')),'<f4'),(p,'<f4'),(ind,'u1'),(ww*255+.5,'u1'),(np.clip(np.c_[c,nails],0,1)*255,'u1'),(tri,'<u2')]:
        fp.write(np.array(arr,dtype=t).tobytes())
