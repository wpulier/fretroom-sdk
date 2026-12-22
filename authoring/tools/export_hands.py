"""Blender 4.5 LTS · export the saved rest cages, never the active action.

The JS runner provides a temporary output directory. No .blend is ever saved.
Both formats use millimetres, 17 influences, four slots per vertex and u16 faces.
"""
import math
from pathlib import Path
import struct
import sys

import bpy

ART = Path(__file__).resolve().parents[1] / "art"


def skeleton(rig, names):
    bones = rig.data.bones
    joints = []
    for start in range(2, 17, 3):
        chain = [bones[name] for name in names[start:start + 3]]
        for i, bone in enumerate(chain):
            if bone.length < 0.01:
                raise ValueError(f"Zero length bone {bone.name}")
            if i and (bone.head_local - chain[i-1].tail_local).length > 0.001:
                raise ValueError(f"Disconnected rest joint {bone.name}")
        joints.extend([chain[0].head_local] + [b.tail_local for b in chain])
    joints.append(bones[names[0]].head_local)
    return b"".join(struct.pack("<3f", *point) for point in joints)


def influences(vertex, groups, picking):
    pairs = [(g.weight, groups[g.group]) for g in vertex.groups
             if g.weight > 0 and g.group in groups]
    pairs.sort(key=lambda pair: -pair[0])
    pairs = pairs[:4]
    total = sum(w for w, _ in pairs)
    if not total or not math.isfinite(total):
        raise ValueError(f"Missing skin weights at vertex {vertex.index}")
    ids = [index for _, index in pairs]
    # Preserve the authored byte grid on the fretting rig. The solver normalizes
    # its influences at runtime. Picking always uses exactly 255 units.
    scale = 255 if not picking and abs(total - 1) <= 1.01/255 else 255 / total
    weights = [round(w * scale) for w, _ in pairs]
    if picking:
        weights[0] += 255 - sum(weights)
    return bytes(ids).ljust(4, b"\0"), bytes(weights).ljust(4, b"\0")


def point_attribute(mesh, name):
    attr = mesh.attributes.get(name)
    if not attr or attr.domain != "POINT":
        raise ValueError(f"Expected point attribute {name}")
    return attr.data


def export(side, destination):
    picking = side == "picking"
    stem = side + "-hand"
    bpy.ops.wm.open_mainfile(filepath=str(ART / (stem + ".blend")), use_scripts=False)
    obj = bpy.data.objects["Performer" if picking else "fret.skin"]
    rig = bpy.data.objects["Picking rig" if picking else "fret.rig"]
    mesh = obj.data
    if not 0 < len(mesh.vertices) <= 65535:
        raise ValueError(f"{stem} needs 1–65,535 rest vertices")
    if any(m.type != "ARMATURE" and m.show_viewport for m in obj.modifiers):
        raise ValueError("Apply geometry modifiers to the rest mesh before exporting")
    if picking:
        names = ["Palm", "Forearm"] + [
            f"{d}.{i}" for d in ("Thumb", "Index", "Middle", "Ring", "Little") for i in range(3)
        ]
        flush = point_attribute(mesh, "Flush")
        plate = point_attribute(mesh, "Plate")
    else:
        names = ["palm", "arm"] + [
            f"{d}.{i}" for d in ("thumb", "index", "middle", "ring", "pinky") for i in (1, 2, 3)
        ]
        skin = point_attribute(mesh, "Skin")
    groups = {obj.vertex_groups[name].index: i for i, name in enumerate(names)}
    mesh.calc_loop_triangles()
    header = struct.pack("<II", len(mesh.vertices), 3 * len(mesh.loop_triangles))
    stream = bytearray(header + skeleton(rig, names))
    # Picking uses interleaved vertex records, fretting uses contiguous arrays.
    columns = [bytearray() for _ in range(4)]
    for i, vertex in enumerate(mesh.vertices):
        xyz = struct.pack("<3f", *vertex.co)
        ids, weights = influences(vertex, groups, picking)
        if picking:
            stream.extend(xyz + ids + weights + struct.pack("<ff", flush[i].value, plate[i].value))
        else:
            rgba = bytes(round(c*255) for c in skin[i].color_srgb)
            for column, field in zip(columns, (xyz, ids, weights, rgba)):
                column.extend(field)
    stream.extend(b"".join(columns))
    for triangle in mesh.loop_triangles:
        stream.extend(struct.pack("<3H", *triangle.vertices))
    (destination / (stem + ".bin")).write_bytes(stream)
    print(f"{stem} · {len(mesh.vertices)} vertices · {len(mesh.loop_triangles)} triangles")


if __name__ == "__main__":
    directory, *sides = sys.argv[sys.argv.index("--") + 1:]
    for side in sides:
        if side not in ("fretting", "picking"):
            raise ValueError(side)
        export(side, Path(directory))
