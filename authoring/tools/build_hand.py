"""Blender 4.5 LTS · lay a fitted hand out as an editable master.

    blender -b --factory-startup -P build_hand.py -- fitted.npz hand.blend

The .npz holds the simulated flesh. After this the .blend is the source: sculpt
it, paint it and move its joints, then run npm run hands:export.

Cage   the coarse skin, its weights, and one shape key per term of the flesh.
Skin   the same surface with every quad split in four, for sculpted detail.
Rig    17 bones. X flexes, Y runs along the bone, Z faces the pad.

Each shape key is driven by the angles of its own joint, so posing the rig in
Blender moves the flesh exactly as the player does.
"""
import math
import sys

import bpy
from mathutils import Matrix, Vector
import numpy as np

DIGITS = ["Thumb", "Index", "Middle", "Ring", "Little"]
BONES = ["Palm", "Forearm"] + [f"{d}.{j}" for d in DIGITS for j in range(3)]
# Degrees of flexion, roll and side to side travel for each joint.
FINGER = [[[-30, 95], [-12, 12], [-25, 25]], [[-8, 116], [0, 0], [0, 0]], [[-12, 86], [0, 0], [0, 0]]]
THUMB = [[[-45, 45], [-30, 30], [-45, 45]], [[-15, 70], [0, 0], [0, 0]], [[-45, 90], [0, 0], [0, 0]]]


def clamp(x, low, high):
    return f"min(max({x},{low}),{high})"


def terms():
    """name, bone variables, expression. Keep in step with src/hands/flesh.ts."""
    out = []
    deg = 57.29577951308232
    for d in DIGITS[1:]:
        a = f"({clamp(f'x0*{deg}', -20, 92)}/60)"
        s = f"({clamp(f'z0*{deg}', -17, 17)}/15)"
        c = f"({clamp(f'x1*{deg}', -5, 112)}/70)"
        e = f"({clamp(f'x2*{deg}', -12, 76)}/50)"
        for name, f in [
            ("knuckle bend", a), ("knuckle bend 2", f"{a}*{a}"), ("knuckle bend 3", f"{a}*{a}*{a}"),
            ("knuckle spread", s), ("knuckle bend and spread", f"{a}*{s}"),
            ("middle bend", c), ("middle bend 2", f"{c}*{c}"), ("middle bend 3", f"{c}*{c}*{c}"),
            ("end bend", e), ("end bend 2", f"{e}*{e}"),
        ]:
            out.append((f"{d} {name}", d, f))
    y = f"(({clamp('AIMY', -0.85, 0.12)}+0.5)/0.4)"
    z = f"(({clamp('AIMZ', -0.85, 0.2)}+0.25)/0.4)"
    t = f"({clamp(f'tw*{deg}', -45, 45)}/25)"
    c = f"({clamp(f'x1*{deg}', -14, 52)}/40)"
    e = f"({clamp(f'x2*{deg}', -28, 68)}/45)"
    for name, f in [
        ("saddle across", y), ("saddle down", z), ("saddle across 2", f"{y}*{y}"),
        ("saddle across and down", f"{y}*{z}"), ("saddle down 2", f"{z}*{z}"), ("saddle roll", t),
        ("middle bend", c), ("middle bend 2", f"{c}*{c}"), ("end bend", e), ("end bend 2", f"{e}*{e}"),
    ]:
        out.append((f"Thumb {name}", "Thumb", f))
    return out


def armature(rest, wrist, hinge):
    rig = bpy.data.objects.new("Rig", bpy.data.armatures.new("Rig"))
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    edit = rig.data.edit_bones
    palm = edit.new("Palm")
    palm.head, palm.tail = Vector(wrist), Vector(rest[2][0])
    palm.align_roll(Vector((0, 0, 1)))
    arm = edit.new("Forearm")
    arm.head, arm.tail = Vector(wrist), Vector(wrist) - Vector((210, 0, 0))
    arm.parent = palm
    for i, digit in enumerate(DIGITS):
        parent = palm
        for j in range(3):
            bone = edit.new(f"{digit}.{j}")
            bone.head, bone.tail = Vector(rest[i][j]), Vector(rest[i][j + 1])
            along = (bone.tail - bone.head).normalized()
            bone.align_roll(Vector(hinge[i][j]).cross(along))
            bone.parent, bone.use_connect = parent, j > 0
            parent = bone
    bpy.ops.object.mode_set(mode="OBJECT")
    for i, digit in enumerate(DIGITS):
        for j in range(3):
            bone = rig.pose.bones[f"{digit}.{j}"]
            bone.rotation_mode = "ZYX" if i else "QUATERNION"
            # The axis at full precision. The bone's own frame is single precision.
            bone.bone["hinge"] = [float(v) for v in hinge[i][j]]
            limit = bone.constraints.new("LIMIT_ROTATION")
            limit.name, limit.owner_space = "Joint range", "LOCAL"
            for axis, (low, high) in zip("xyz", (FINGER if i else THUMB)[j]):
                setattr(limit, f"use_limit_{axis}", True)
                setattr(limit, f"min_{axis}", math.radians(low))
                setattr(limit, f"max_{axis}", math.radians(high))
    return rig


def drive(key, digit, expression, rig):
    driver = key.driver_add("value").driver
    driver.type = "SCRIPTED"

    def variable(name, bone, kind, mode):
        v = driver.variables.new()
        v.name, v.type = name, "TRANSFORMS"
        target = v.targets[0]
        target.id, target.bone_target = rig, bone
        target.transform_type, target.rotation_mode = kind, mode
        target.transform_space = "LOCAL_SPACE"

    if "AIM" in expression:
        # Where the metacarpal points, in the frame of the palm.
        for n in "wxyz":
            variable("q" + n, f"{digit}.0", "ROT_" + n.upper(), "QUATERNION")
        local = ["2*(qx*qy-qw*qz)", "(1-2*(qx*qx+qz*qz))", "2*(qy*qz+qw*qx)"]
        frame = rig.data.bones[f"{digit}.0"].matrix_local
        for tag, row in ("AIMY", 1), ("AIMZ", 2):
            world = "+".join(f"{frame[row][c]:.5f}*{part}" for c, part in enumerate(local))
            expression = expression.replace(tag, f"({world})")
    for name, kind, mode in (("x0", "ROT_X", "ZYX"), ("z0", "ROT_Z", "ZYX"), ("tw", "ROT_Y", "SWING_TWIST_Y")):
        if name in expression:
            variable(name, f"{digit}.0", kind, mode)
    for j in (1, 2):
        if f"x{j}" in expression:
            variable(f"x{j}", f"{digit}.{j}", "ROT_X", "ZYX")
    if len(expression) > 250:
        raise ValueError(f"{key.name}: driver is {len(expression)} characters")
    driver.expression = expression


def surface(name, points, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in points.tolist()], [], faces.tolist())
    mesh.shade_smooth()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def main(source, destination):
    data = np.load(source)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.scale_length = 0.001
    bpy.context.scene.unit_settings.length_unit = "MILLIMETERS"
    points, quads, weights = data["p3"].astype(np.float32), data["Q2"], data["W17"]
    n = len(weights)
    rig = armature(data["rest"], data["wrist"], data["hinge"])
    cage = surface("Cage", points[:n], quads)
    for b, name in enumerate(BONES):
        group = cage.vertex_groups.new(name=name)
        for i in np.where(weights[:, b] > 0)[0]:
            group.add([int(i)], float(weights[i, b]), "REPLACE")
    basis = np.empty(3 * n, np.float32)
    cage.data.vertices.foreach_get("co", basis)
    cage.shape_key_add(name="Straight", from_mix=False)
    for k, (name, digit, expression) in enumerate(terms()):
        key = cage.shape_key_add(name=name, from_mix=False)
        key.slider_min, key.slider_max = -10, 10
        key.data.foreach_set("co", basis + data["D"][:, k].astype(np.float32).ravel())
        drive(key, digit, expression, rig)
    cage.parent = rig
    bend = cage.modifiers.new("Rig", "ARMATURE")
    bend.object = rig
    smooth = cage.modifiers.new("Preview", "SUBSURF")
    smooth.levels = smooth.render_levels = 1
    skin = surface("Skin", points, data["Q3"])
    plate = skin.data.attributes.new("Plate", "FLOAT", "POINT")
    plate.data.foreach_set("value", data["plate"].astype(np.float32))
    skin.parent = rig
    skin.hide_viewport = skin.hide_render = True
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=destination, compress=True)
    print("saved", destination, "cage", n, "skin", len(points), "shapes", len(terms()))


main(*sys.argv[sys.argv.index("--") + 1:])
