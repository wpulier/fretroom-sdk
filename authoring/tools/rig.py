"""Create the editable bind mesh and two pose rigs, or export edited positions and weights."""
import bpy
import numpy as np
from pathlib import Path
from mathutils import Vector
import sys
import struct

root = Path(__file__).resolve().parents[1]
binary = root / "src/hand.bin"
digits = ["thumb", "index", "middle", "ring", "pinky"]
names = ["palm", "arm"] + [f"{d}.{i}" for d in digits for i in (1, 2, 3)]


def export():
    # Base geometry and its vertex groups are shared by both hands. Pose transforms
    # and optional IK targets are authoring aids, never baked into the bind mesh.
    obj = bpy.data.objects["fret.skin"]
    mesh = obj.data
    rig = bpy.data.objects["fret.rig"]
    bones = rig.data.bones
    chain = [v for d in digits for v in [bones[d+".1"].head_local,
        bones[d+".2"].head_local, bones[d+".3"].head_local, bones[d+".3"].tail_local]]
    chain.append(bones["palm"].head_local)
    vertices = np.array([v.co[:] for v in mesh.vertices], dtype="<f4")
    n = len(vertices)
    assert 0 < n < 65536 and np.isfinite(vertices).all()
    mesh.calc_loop_triangles()
    indices = np.array([t.vertices[:] for t in mesh.loop_triangles], dtype="<u2")
    ids = np.zeros((n,4), dtype="u1")
    weights = np.zeros((n,4), dtype="u1")
    for v in mesh.vertices:
        groups = sorted([(g.weight, names.index(obj.vertex_groups[g.group].name))
                         for g in v.groups if g.weight > 0 and obj.vertex_groups[g.group].name in names],
                        key=lambda pair:-pair[0])[:4]
        assert groups, f"Unweighted vertex {v.index}"
        total = sum(w for w, _ in groups)
        for j,(w,idx) in enumerate(groups):
            ids[v.index,j] = idx
            weights[v.index,j] = round(255*w/total)
    color = np.array([v.color_srgb[:] for v in mesh.color_attributes["Skin"].data])
    assert color.shape == (n,4)
    with binary.open("wb") as out:
        out.write(struct.pack("<II", n, indices.size))
        for arr in (np.array(chain,dtype="<f4"), vertices, ids, weights,
                    np.rint(color*255).clip(0,255).astype("u1"), indices):
            out.write(arr.tobytes())
    print("Exported", n, "vertices", indices.size//3, "triangles")


def build():
    raw = binary.read_bytes()
    n, e = struct.unpack_from("<II",raw)
    def read(kind,offset,count):
        return np.frombuffer(raw,kind,count,offset)
    chains=read("<f4",8,60).reshape(5,4,3)
    wrist=Vector(read("<f4",248,3))
    positions=read("<f4",260,n*3).reshape(n,3)
    ids=read("u1",260+12*n,n*4).reshape(n,4)
    weights=read("u1",260+16*n,n*4).reshape(n,4)
    colors=read("u1",260+20*n,n*4).reshape(n,4)/255
    faces=read("<u2",260+24*n,e).reshape(-1,3)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system="METRIC"
    scene.unit_settings.scale_length=.001
    scene.unit_settings.length_unit="MILLIMETERS"
    mesh=bpy.data.meshes.new("HM08 · Hand")
    mesh.from_pydata(positions.tolist(),[],faces.tolist())
    mesh.update()
    mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
    color=mesh.color_attributes.new(name="Skin",type="BYTE_COLOR",domain="POINT")
    for attr,rgba in zip(color.data,colors):
        attr.color_srgb=rgba
    mat=bpy.data.materials.new("Skin · nail mask in alpha")
    mat.use_nodes=True
    mat.diffuse_color=(.61,.32,.21,1)
    nodes,links=mat.node_tree.nodes,mat.node_tree.links
    skin=nodes.new("ShaderNodeVertexColor")
    skin.layer_name=color.name
    skin.location=(-600,220)
    rough=nodes.new("ShaderNodeMath")
    rough.operation="MULTIPLY_ADD"
    rough.inputs[1].default_value=-.28
    rough.inputs[2].default_value=.5
    rough.location=(-350,-100)
    bsdf=nodes["Principled BSDF"]
    links.new(skin.outputs["Color"],bsdf.inputs["Base Color"])
    links.new(skin.outputs["Alpha"],rough.inputs[0])
    links.new(rough.outputs[0],bsdf.inputs["Roughness"])
    mesh.materials.append(mat)
    for side,offset,flip in [("fret",85,1),("pick",-85,-1)]:
        coll=bpy.data.collections.new(side)
        scene.collection.children.link(coll)
        arm=bpy.data.armatures.new(side)
        rig=bpy.data.objects.new(side+".rig",arm)
        coll.objects.link(rig)
        rig.location.y=offset
        rig.scale.y=flip
        rig.show_in_front=True
        arm.display_type="STICK"
        bpy.context.view_layer.objects.active=rig
        bpy.ops.object.mode_set(mode="EDIT")
        def bone(name,head,tail,parent=None):
            b=arm.edit_bones.new(name)
            b.head=head
            b.tail=tail
            b.align_roll(Vector((0,0,1)))
            b.parent=parent
            return b
        arm_bone=bone("arm",wrist-Vector((115,0,0)),wrist)
        palm=bone("palm",wrist,(0,0,0),arm_bone)
        for digit,chain in zip(digits,chains):
            parent=palm
            for i in range(3):
                parent=bone(f"{digit}.{i+1}",chain[i],chain[i+1],parent)
                parent.use_connect=i>0
        bpy.ops.object.mode_set(mode="OBJECT")
        for digit,chain in zip(digits,chains):
            target=bpy.data.objects.new(f"{side}.target.{digit}",None)
            coll.objects.link(target)
            target.empty_display_type="SPHERE"
            target.empty_display_size=2.6
            target.parent=rig
            target.location=chain[-1]
            distal=rig.pose.bones[digit+".3"]
            ik=distal.constraints.new("IK")
            ik.name="Contact · enable with influence"
            ik.target=target
            ik.chain_count=3
            ik.use_stretch=False
            ik.influence=0
        obj=bpy.data.objects.new(side+".skin",mesh)
        coll.objects.link(obj)
        obj.parent=rig
        for name in names:
            obj.vertex_groups.new(name=name)
        if side=="fret":
            for i in range(n):
                for index,weight in zip(ids[i],weights[i]):
                    if weight: obj.vertex_groups[int(index)].add([i],float(weight)/255,"REPLACE")
        deform=obj.modifiers.new("Bind · four weights","ARMATURE")
        deform.object=rig
        deform.use_deform_preserve_volume=False
    for area in bpy.context.screen.areas:
        if area.type=="VIEW_3D":
            space=area.spaces.active
            space.region_3d.view_location=(-54,0,0)
            space.region_3d.view_distance=516
            space.region_3d.view_rotation=(1,0,0,0)
            space.region_3d.view_perspective="ORTHO"
            space.shading.color_type="VERTEX"
            space.overlay.show_floor=False
    bpy.ops.wm.save_as_mainfile(filepath=str(root/"art/hands.blend"),compress=True)


if "--export" in sys.argv:
    export()
else:
    build()
