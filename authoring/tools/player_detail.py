"""Export a cropped, clothed-at-runtime HM08 head and neck. No reference photographs."""
import json
from pathlib import Path
import subprocess
import numpy as np
from collections import defaultdict

root = Path(__file__).resolve().parents[1]
v, uv, faces = [], [], []
group = ''
for line in (root/'art/hand/base.obj').read_text().splitlines():
    if line.startswith('v '):
        v.append(list(map(float,line.split()[1:4])))
    if line.startswith('vt '):
        uv.append(list(map(float,line.split()[1:3])))
    if line.startswith('g '):
        group = line[2:]
    if line.startswith('f ') and group=='body':
        faces.append([[int(c)-1 for c in ref.split('/')[:2]] for ref in line.split()[1:]])
v = np.array(v)*100
uv = np.array(uv)
table, tex, tris = {}, defaultdict(list), []
for face in faces:
    if not all(v[i,1]>580 and abs(v[i,0])<93 for i,t in face):
        continue
    ids=[]
    for i,t in face:
        ids.append(table.setdefault(i,len(table)))
        tex[i].append(t)
    for j in range(2,len(ids)):
        tris.extend((ids[0],ids[j-1],ids[j]))
raw = subprocess.check_output(['node','-e',"""require('sharp')('art/hand/skin.png').removeAlpha().raw().toBuffer().then(b=>process.stdout.write(b))"""],cwd=root)
pixels=np.frombuffer(raw,dtype=np.uint8).reshape(2048,2048,3)
def color(i):
    x,y=(uv[tex[i]]*2047).round().astype(int).T
    return np.median(pixels[2047-y,x],axis=0)
p=v[list(table)]
x,y,z=p.T.copy()
rgb=np.stack([color(i) for i in table]) * [.95,.89,.86]
def smooth(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)
# Short tapered hair, with a higher front hairline and swept crown.
edge=656+137*smooth((z-23)/112)+10*np.sin(x*.068)*smooth((z-90)/40)
hair=smooth((y-edge+3)/14)*smooth((y-658)/25)
hair*=1-smooth((abs(x)-71)/4)*smooth((756-y)/12)
grain=np.sin(x*.32+.1*y+.21*z)
body=(5+9*smooth((y-760)/50)+1.3*grain)*hair
radial=p-[0,725,55]
p+=radial/np.maximum(1,np.linalg.norm(radial,axis=1)[:,None])*body[:,None]
p[:,0]+=hair*smooth((y-765)/60)*6
brow=smooth((5-abs(y-748+.019*(abs(x)-32)**2))/3)*smooth((24-abs(abs(x)-32))/7)*smooth((z-119)/9)
stubble=smooth((675-y+.43*abs(x))/27)*smooth((z-76)/57)*smooth((y-617)/21)
stubble*=1-smooth((25-abs(x))/8)*smooth((10-abs(y-664))/6)
mix=np.maximum.reduce([hair,brow*.92,stubble*.41])
rgb=rgb*(1-mix[:,None])+np.outer(mix*(1+.14*grain),[42,32,29])
# Positive Y down, positive Z facing the soundboard.
# Relax the upper lids with a downward gaze.
lid=smooth((z-124)/13)*smooth((20-abs(abs(x)-31))/8)*smooth((745-y)/11)*smooth((y-722)/10)
p[:,1]-=5*lid
p=(p-[0,542,27])*[-1,-1,1]
# Extend the last neck ring into the garment.
p[:,1]+=17*smooth((604-y)/19)
# Fit the eye globes under the eyelid edges. Colour directly in the gaze frame.
for k in [-1,1]:
    center=np.array([k*30.8,-186.4,97.5])
    start=len(p)
    for i in range(23):
        theta=i*np.pi/22
        for j in range(32):
            phi=j*np.pi/16
            axis=np.array([np.sin(theta)*np.cos(phi),np.sin(theta)*np.sin(phi),np.cos(theta)])
            look=np.array([-.08,.25,.965])
            d=np.dot(axis,look)
            tint=([30,21,20] if d>.982 else [77+13*np.cos(j*7),54,38] if d>.925 else [146,128,116])
            p=np.vstack((p,center+axis*16.3))
            rgb=np.vstack((rgb,tint))
            if i:
                a=start+(i-1)*32+j
                b=start+(i-1)*32+(j+1)%32
                tris.extend([a,a+32,b,b,a+32,b+32])
out=dict(points=np.rint(p.ravel()*100).astype(int).tolist(),colors=np.clip(np.rint(rgb.ravel()),0,255).astype(int).tolist(),indices=tris)
(root.parent/'src/player-head.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
