"""Blender 4.5 LTS · pose the hand master and write down where its skin goes.

    blender -b --factory-startup -P skin_reference.py -- reference.json

Blender does the work here: its own bones, drivers, shape keys and armature.
tools/skin-test.mjs then asks the player for the same points. The player has to
move the skin exactly as the master does. npm run hands:export runs this after
every export. No .blend is ever saved.
"""
import hashlib
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_hands import ART, BONES, positions, quads, split, weights

FINGERS = ("Index", "Middle", "Ring", "Little")
NAMES = ("index", "middle", "ring", "pinky")
# Degrees. Knuckle flexion and spread, then the two hinges. For the thumb,
# where its metacarpal points in the palm and how far it has rolled.
OPEN = ((0, 0, 0, 0),) * 4
SADDLE = (0.7409, -0.6007, -0.3004)
POSES = [
    (OPEN, (SADDLE, 0, 0, 0)),
    (((35, 0, 45, 30),) * 4, ((0.80, -0.48, -0.36), 6, 15, 10)),
    (((75, 0, 95, 62),) * 4, ((0.86, -0.32, -0.40), 14, 30, 40)),
    (((-15, -10, 20, 10), (30, -3, 60, 35), (45, 4, 70, 40), (10, 12, 35, 20)), ((0.84, -0.30, -0.45), -12, -5, 25)),
    (((62, 6, 28, 14), (15, 0, 92, 58), (70, -4, 40, 22), (25, 10, 100, 62)), ((0.74, -0.62, -0.26), 10, 38, -12)),
    (((5, -12, 88, 60), (80, 3, 12, 0), (-10, 2, 66, 48), (52, 8, 20, 8)), ((0.82, -0.52, -0.22), -20, 8, 55)),
]


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def set_pose(rig, fingers, thumb):
    for digit, (flex, side, middle, end) in zip(FINGERS, fingers):
        for j, turn in enumerate(((flex, 0, side), (middle, 0, 0), (end, 0, 0))):
            rig.pose.bones[f"{digit}.{j}"].rotation_euler = [math.radians(v) for v in turn]
    aim, roll, middle, end = thumb
    bone = rig.data.bones["Thumb.0"]
    along = (bone.tail_local - bone.head_local).normalized()
    aim = Vector(aim).normalized()
    turn = Quaternion(aim, math.radians(roll)) @ along.rotation_difference(aim)
    rest = bone.matrix_local.to_quaternion()
    rig.pose.bones["Thumb.0"].rotation_quaternion = rest.inverted() @ turn @ rest
    for j, angle in ((1, middle), (2, end)):
        rig.pose.bones[f"Thumb.{j}"].rotation_quaternion = Quaternion((1, 0, 0), math.radians(angle))
    bpy.context.view_layer.update()


def evaluated(cage, armature):
    for m in cage.modifiers:
        m.show_viewport = m.type == "ARMATURE" and armature
    bpy.context.view_layer.update()
    shown = cage.evaluated_get(bpy.context.evaluated_depsgraph_get())
    return positions(shown.data.vertices, len(cage.data.vertices)).astype("f8")


def main(target):
    source = ART / "hand.blend"
    bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False)
    cage, skin, rig = (bpy.data.objects[name] for name in ("Cage", "Skin", "Rig"))
    rig.data.pose_position = "POSE"
    n = len(cage.data.vertices)
    base = positions(cage.data.shape_keys.key_blocks[0].data, n).astype("f8")
    full = positions(skin.data.vertices, len(skin.data.vertices)).astype("f8")
    parents = split(quads(cage.data, "Cage"), n)
    order, units = weights(cage)
    table = np.zeros((n, len(BONES)))
    for k in range(4):
        table[np.arange(n), order[:, k]] += units[:, k] / 65535
    # Every 331st point, on the cage and on the finer skin alike.
    vertices = np.arange(331, len(full), 331)
    out = []
    for fingers, thumb in POSES:
        set_pose(rig, fingers, thumb)
        shaped = evaluated(cage, False) - base
        posed = evaluated(cage, True)
        turns = np.array([
            rig.pose.bones[b].matrix @ rig.data.bones[b].matrix_local.inverted() for b in BONES
        ])
        points = []
        for v in vertices:
            if v < n:
                points.append(posed[v])
                continue
            p = np.append(full[v] + shaped[parents[v]].mean(0), 1)
            points.append(np.einsum("b,bij,j->i", table[parents[v]].mean(0), turns, p)[:3])
        angles = {name: [[a, b], [c, d]] for name, (a, b, c, d) in zip(NAMES, fingers)}
        aim, roll, middle, end = thumb
        angles["thumb"] = [[list(aim), roll], [middle, end]]
        out.append({"pose": angles, "points": np.round(points, 4).tolist()})
    Path(target).write_text(json.dumps({
        "source": digest(source), "vertices": vertices.tolist(), "poses": out,
    }) + "\n")
    print("reference", len(vertices), "points in", len(out), "poses")


main(sys.argv[sys.argv.index("--") + 1])
