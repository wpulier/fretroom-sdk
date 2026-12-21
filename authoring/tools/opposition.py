"""Author or export independent thumb correctives, in rest-space millimetres.
Run inside Blender or via its bpy module. --seed makes a separate editable file.
The original hands.blend and the runtime bind topology are never overwritten.
"""
import bpy
import hashlib
import json
import numpy as np
from pathlib import Path
import struct
import sys

root = Path(__file__).resolve().parents[1]
binary = (root / 'src/hand.bin').read_bytes()
n, count = struct.unpack_from('<II', binary)
rest = np.frombuffer(binary,'<f4',12,8).reshape((4,3))
xyz = np.frombuffer(binary,'<f4',n*3,260).reshape((n,3))
ids = np.frombuffer(binary,'u1',n*4,260+12*n).reshape((n,4))[:,0]
indices = np.frombuffer(binary,'<u2',count,260+24*n)
runtime = (root.parent/'src/hand.bin').read_bytes()
# Influence weights may be repainted independently. The rest positions,
# joint pivots and triangle order must be identical on export.
for region in [slice(0,260+12*n),slice(260+24*n,None)]:
    if binary[region]!=runtime[region]:
        raise ValueError('Blender source and runtime hand vertex layout differ')
scene = root / 'art/opposition.blend'
target = root.parent / 'src/opposition.json'

def unit(x):
    return x / np.linalg.norm(x)

def seed():
    bpy.ops.wm.open_mainfile(filepath=str(root/'art/hands.blend'))
    # Taper the thenar mound into the web. Widen the proximal shaft and
    # distribute joint volume over the two sides of the knuckle.
    a = unit(rest[3]-rest[1])
    side = unit(np.cross([0,0,1],a))
    back = np.cross(a,side)
    s,y,z = ((xyz-rest[2])@np.stack([a,side,back],axis=1)).T
    radius = np.hypot(y,z)
    mask = (ids>=2)&(ids<=4)
    def fall(x):
        t=np.clip(x,0,1)
        return t*t*(3-2*t)
    local = mask*fall((s+43)/21)*fall((10-s)/9)
    ry = y - 0.58
    radial = (np.outer(ry,side)+np.outer(z,back))/np.maximum(radius[:,None],1.)
    shaft = local*(.85*np.exp(-((s+14)/10)**2)+.48*np.exp(-((s+4)/9)**2))
    web = fall((-18-s)/19)*fall((s+72)/19)*fall((22-radius)/10)*fall((-xyz[:,1]-22)/15)
    volume = radial*(shaft+1.18*web)[:,None]
    crease = local*np.exp(-((s+1)/6.5)**2)
    flex = radial*(crease*(.85-0.42*fall(z/8)))[:,None]
    for sideName in ('pick','fret'):
        obj=bpy.data.objects[sideName+'.skin']
        obj.data=obj.data.copy()
        obj.shape_key_add(name='Basis')
        for label,delta in [('Oppose',volume),('Flex',flex)]:
            key=obj.shape_key_add(name=label, from_mix=False)
            # Free-thumb changes are isolated from the fretting hand.
            if sideName=='pick':
                key.data.foreach_set('co',np.ascontiguousarray(xyz+delta,dtype='<f4').reshape(-1))
            key.value=0
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(scene),compress=True)

def export():
    payload={'version':1,'vertices':n,'triangles':count//3,
             'sha256':hashlib.sha256(binary).hexdigest(),'units':'um','sides':{}}
    for side in ['pick','fret']:
        obj=bpy.data.objects[side+'.skin']
        mesh=obj.data
        mesh.calc_loop_triangles()
        tri=np.array([t.vertices[:] for t in mesh.loop_triangles],dtype='<u2').ravel()
        if not np.array_equal(tri,indices):
            raise ValueError('Vertex order or topology changed on '+side)
        def points(name):
            data=np.empty(n*3,dtype='<f4')
            mesh.shape_keys.key_blocks[name].data.foreach_get('co',data)
            return data.reshape((-1,3))
        basis=points('Basis')
        if not np.allclose(basis,xyz,atol=.0001,rtol=0):
            raise ValueError('Bind mesh changed on '+side)
        shapes=payload['sides'][side]={}
        for name in ['Oppose','Flex']:
            offset=points(name)-basis
            if not np.isfinite(offset).all() or abs(offset).max()>6:
                raise ValueError('Invalid corrective displacement')
            q=np.rint(offset*1000).astype(int)
            affected=np.flatnonzero(np.any(q!=0,axis=1))
            shapes[name]=np.c_[affected,q[affected]].ravel().tolist()
            for weight in [0,.5,1]:
                assert np.abs((q/1000-offset)*weight).max()<.00051
            print(side,name,len(affected),'vertices')
    target.write_text(json.dumps(payload,separators=(',',':'))+'\n')

if '--seed' in sys.argv:
    seed()
elif Path(bpy.data.filepath)!=scene:
    bpy.ops.wm.open_mainfile(filepath=str(scene))
export()
