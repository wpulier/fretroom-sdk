"""Blender 4.5 LTS · render every hinge through its range in clay, fixed cameras.

blender --background --factory-startup -P range_sheet.py -- BLEND OUTPUT_DIR

The master is opened read-only. Compare two rigs by running it on both.
"""
import math
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

SHOTS = [
    # name, camera, {bone: (flex, roll, side)}
    ("rest", "thumb", {}),
    ("thumb-mcp-30", "thumb", {"Thumb.1": (30, 0, 0)}),
    ("thumb-mcp-60", "thumb", {"Thumb.1": (60, 0, 0)}),
    ("thumb-ip-20", "thumb", {"Thumb.2": (-20, 0, 0)}),
    ("thumb-ip+45", "thumb", {"Thumb.2": (45, 0, 0)}),
    ("thumb-ip+80", "thumb", {"Thumb.2": (80, 0, 0)}),
    ("thumb-flexed", "palm", {"Thumb.0": (25, 0, 0), "Thumb.1": (45, 0, 0), "Thumb.2": (35, 0, 0)}),
    ("thumb-out", "palm", {"Thumb.0": (-22, 0, 0)}),
    ("thumb-across", "palm", {"Thumb.0": (14, -12, -30), "Thumb.1": (25, 0, 0)}),
    ("thumb-wide", "palm", {"Thumb.0": (0, 0, 25)}),
    ("fingers-45", "side", {f"{d}.{j}": (a, 0, 0) for d in ("Index", "Middle", "Ring", "Little") for j, a in enumerate((25, 45, 25))}),
    ("fingers-90", "side", {f"{d}.{j}": (a, 0, 0) for d in ("Index", "Middle", "Ring", "Little") for j, a in enumerate((45, 95, 60))}),
]
VIEWS = {
    "thumb": ((-0.55, -0.72, 0.42), (0.2, 0.3, 0.9), (-24, -40, -27), 105),
    "palm": ((0.05, -0.55, -0.85), (0, 0.85, -0.5), (-22, -22, -22), 150),
    "side": ((0, -1, 0.12), (0, 0, 1), (8, -20, -22), 175),
}


def main(source, target):
    bpy.ops.wm.open_mainfile(filepath=source, use_scripts=False)
    obj, rig = bpy.data.objects["Cage"], bpy.data.objects["Rig"]
    if not any(m.type == "ARMATURE" for m in obj.modifiers):
        obj.modifiers.new("Rig", "ARMATURE").object = rig
    for m in obj.modifiers:
        m.show_viewport = m.show_render = True
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light, shading.color_type = "STUDIO", "OBJECT"
    shading.show_cavity, shading.cavity_type = True, "BOTH"
    obj.color = (0.78, 0.66, 0.58, 1)
    rig.hide_render = True
    rig.data.pose_position = "POSE"
    if rig.animation_data:
        rig.animation_data_clear()
    scene.render.resolution_x = scene.render.resolution_y = 520
    camera = bpy.data.cameras.new("Range")
    camera.type, camera.clip_end = "ORTHO", 5000
    eye = bpy.data.objects.new("Range", camera)
    scene.collection.objects.link(eye)
    scene.camera = eye
    dots = {}
    for name in [f"{d}.{i}" for d in ("Thumb", "Index", "Middle") for i in range(3)]:
        bpy.ops.mesh.primitive_uv_sphere_add(radius=1.3)
        dot = bpy.context.object
        dot.color, dot.show_in_front = (0.95, 0.1, 0.1, 1), True
        dots[name] = dot
    for k, (label, view, angles) in enumerate(SHOTS):
        for bone in rig.pose.bones:
            bone.matrix_basis = Matrix()
            bone.rotation_mode = "XYZ"
        for name, turn in angles.items():
            rig.pose.bones[name].rotation_euler = [math.radians(v) for v in turn]
        bpy.context.view_layer.update()
        for name, dot in dots.items():
            dot.location = rig.matrix_world @ rig.pose.bones[name].head
        away, up, focus, size = VIEWS[view]
        z = Vector(away).normalized()
        x = Vector(up).cross(z).normalized()
        frame = Matrix((x, z.cross(x), z)).transposed().to_4x4()
        eye.matrix_world = Matrix.Translation(Vector(focus) + z * 700) @ frame
        camera.ortho_scale = size
        scene.render.filepath = str(Path(target) / f"{k:02d}-{label}.png")
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main(*sys.argv[sys.argv.index("--") + 1:])
