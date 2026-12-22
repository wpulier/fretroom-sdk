"""Build an editable proportion study from the SDK's Am contact pose."""
from pathlib import Path
import bpy
import json
import struct
import sys
from mathutils import Vector, Matrix
import numpy as np

root = Path(__file__).resolve().parents[1]
model = sys.argv[sys.argv.index("--")+1]
assert model in ("acoustic", "electric")
data = json.loads((root/"evidence"/f"player-{model}.json").read_text())
def skin_channels(side):
    picking = side == "pick"
    name = "picking-hand.bin" if picking else "fretting-hand.bin"
    raw = (root.parent / "src/hands/assets" / name).read_bytes()
    n = struct.unpack_from("<I", raw)[0]
    if picking:
        records = np.frombuffer(raw, "u1", 28*n, 260).reshape(n,28)
        colors = np.tile([.76, .56, .46, 1.], (n, 1))
        nail = np.ndarray(n, dtype="<f4", buffer=raw, offset=284, strides=(28,))
        colors[nail > .5] = [.85, .69, .63, 1.]
        return records[:,12:16], records[:,16:20], colors
    def column(offset):
        return np.frombuffer(raw, "u1", 4*n, 260+offset*n).reshape(n,4)
    return column(12), column(16), column(20) / 255

pose = data["pose"]

def v(point):
    x,y,z = point
    return Vector((x,-z,y)) * .001

bpy.ops.wm.open_mainfile(filepath=str(root/"art"/f"{model}.blend"))
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "MILLIMETERS"
bpy.ops.object.select_all(action="DESELECT")
collection = bpy.data.collections.new("Player · Am at 1.044 s")
scene.collection.children.link(collection)
arm = bpy.data.armatures.new("Proportions")
rig = bpy.data.objects.new("Player",arm)
collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
arm.display_type = "STICK"
rig.show_in_front = True
bpy.ops.object.mode_set(mode="EDIT")

def bone(name,head,tail,parent=None,connected=False):
    item = arm.edit_bones.new(name)
    item.head,item.tail = head,tail
    item.parent = parent
    item.use_connect = connected
    return item

center = (v(pose["fret"]["shoulder"]) + v(pose["pick"]["shoulder"])) / 2
up = Vector((-.96,.29,0)).normalized()
spine = bone("chest",center-up*.39,center)
bone("head",center,center+up*.26,spine,True)
sides = ["fret","pick"]
digits = ["thumb","index","middle","ring","pinky"]
for side in sides:
    hand = pose[side]
    sh,el,wr = (v(hand[key]) for key in ("shoulder","elbow","wrist"))
    collar = bone(side+".clavicle",center,sh,spine,True)
    upper = bone(side+".upper",sh,el,collar,True)
    fore = bone(side+".arm",el,wr,upper,True)
    palm = bone(side+".palm",wr,v(hand["origin"]),fore,True)
    for digit in digits:
        path = [v(p) for p in hand["fingers"][digit]]
        parent = palm
        for i in range(3):
            parent = bone(f"{side}.{digit}.{i+1}",path[i],path[i+1],parent,i>0)
    if side=="pick":
        bone("blade",v(pose["blade"]["grip"]),v(pose["plectrum"]),palm)
bpy.ops.object.mode_set(mode="OBJECT")
for side in sides:
    hand = pose[side]
    controls = [(side+".arm", hand["wrist"], 2)]
    controls += [(f"{side}.{d}.3", hand["fingers"][d][3],3) for d in digits]
    for name,point,length in controls:
        marker = bpy.data.objects.new("target."+name,None)
        collection.objects.link(marker)
        marker.parent = rig
        marker.location = v(point)
        marker.empty_display_type = "SPHERE"
        marker.empty_display_size = .012 if length==2 else .0022
        ik = rig.pose.bones[name].constraints.new("IK")
        ik.name = "Target · raise influence to use"
        ik.target = marker
        ik.chain_count = length
        ik.use_stretch = False
        ik.influence = 0

for part in data["parts"]:
    name = part["id"]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([v(q) for q in part["vertices"]],[],part["faces"])
    mesh.update()
    mesh.polygons.foreach_set("use_smooth",[True]*len(mesh.polygons))
    ob = bpy.data.objects.new(name,mesh)
    collection.objects.link(ob)
    ob.parent = rig
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*part["rgb"],1)
    mesh.materials.append(mat)
    if name.endswith(".skin"):
        side = name.split(".")[0]
        ids, weights, colors = skin_channels(side)
        count = len(ids)
        assert len(mesh.vertices) == count
        names = ["palm","arm"] + [f"{d}.{j}" for d in digits for j in (1,2,3)]
        groups = [ob.vertex_groups.new(name=side+"."+n) for n in names]
        attr = mesh.color_attributes.new(name="Skin",type="BYTE_COLOR",domain="POINT")
        mat.diffuse_color = (.54,.246,.148,1)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        color = mat.node_tree.nodes.new("ShaderNodeVertexColor")
        color.layer_name = "Skin"
        color.location = (-500,200)
        mat.node_tree.links.new(color.outputs["Color"],bsdf.inputs["Base Color"])
        for i in range(count):
            attr.data[i].color_srgb = colors[i]
        # The first deform group allocation can invalidate color layer handles.
        # Finish writing the layer before populating any groups.
        for i in range(count):
            total = int(weights[i].sum())
            for j,w in zip(ids[i],weights[i]):
                if w:
                    groups[j].add([i],int(w)/total,"REPLACE")
    else:
        driver = name
        if ".sleeve." in name:
            driver = name.split(".")[0] + (".upper" if name.endswith(".upper") else ".arm")
        if name=="collar":
            driver = "chest"
        assert driver in rig.pose.bones, driver
        ob.vertex_groups.new(name=driver).add(list(range(len(mesh.vertices))),1,"REPLACE")
    mod = ob.modifiers.new("Linked to player","ARMATURE")
    mod.object = rig
    mod.use_deform_preserve_volume = True

camera = scene.camera
camera.data.ortho_scale = 1.74
camera.data.clip_end = 100
scene.render.resolution_x,scene.render.resolution_y = 1600,1000
scene.render.resolution_percentage = 100
target = v([-171,-35,396])
z = Vector((-.04,.11,1)).normalized()
x = Vector((-1,.14,0)).cross(z).normalized()
y = z.cross(x)
camera.matrix_world = Matrix((x,y,z)).transposed().to_4x4()
camera.location = target + 2*z
for area in bpy.context.screen.areas:
    if area.type=="VIEW_3D":
        view = area.spaces.active
        view.clip_start = .0001
        view.region_3d.view_perspective = "CAMERA"
        view.region_3d.view_camera_zoom = 13
        view.shading.color_type = "MATERIAL"
        view.overlay.show_overlays = False
scene["study"] = "Am, G string · 1044 ms. Enable overlays for the editable armature and target controls."
bpy.context.view_layer.update()
for side in sides:
    assert abs(arm.bones[side+".upper"].length-.308)<1e-5
    assert abs(arm.bones[side+".arm"].length-.254)<1e-5
    for key in ["arm","palm"]:
        assert arm.bones[side+"."+key].use_connect
    # Exercise a shoulder rotation and verify that the evaluated hand skin moves.
    pb = rig.pose.bones[side+".upper"]
    obj = bpy.data.objects[side+".skin"]
    def first_vertex():
        bpy.context.view_layer.update()
        return obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices[0].co.copy()
    start = first_vertex()
    pb.rotation_quaternion = Vector((0,1,0)).rotation_difference(Vector((.15,1,0)))
    assert (first_vertex()-start).length>.001
    pb.rotation_quaternion.identity()
    pb.rotation_quaternion = (1,0,0,0)
    assert (first_vertex()-start).length<1e-5
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root/"art"/f"player-{model}.blend"),compress=True)
print("Checked",model,len(arm.bones),"bones and both hand deformations")
