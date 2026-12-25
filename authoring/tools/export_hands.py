"""Blender 4.5 LTS · export the hand master at rest, never the active pose.

    blender -b --factory-startup -P export_hands.py -- output-folder

The JS runner provides a temporary output directory. No .blend is ever saved.
One file serves both hands. It holds the cage of quads with its skin weights,
one sparse shape per term of the flesh, and the sculpted detail as an offset
from the split cage. Joint axes and limits come from the "Joint range"
constraints, so the player bends each joint exactly as the master does.
"""
import json
import math
from pathlib import Path
import struct
import sys

import bpy
import numpy as np

ART = Path(__file__).resolve().parents[1] / "art"
DIGITS = ("Thumb", "Index", "Middle", "Ring", "Little")
BONES = ["Palm", "Forearm"] + [f"{d}.{j}" for d in DIGITS for j in range(3)]
DETAIL = 4096  # steps per millimetre of sculpted detail


def skeleton(rig):
    bones = rig.data.bones
    rest = []
    for digit in DIGITS:
        chain = [bones[f"{digit}.{j}"] for j in range(3)]
        for j, bone in enumerate(chain):
            if bone.length < 0.01:
                raise ValueError(f"Zero length bone {bone.name}")
            if j and (bone.head_local - chain[j - 1].tail_local).length > 0.001:
                raise ValueError(f"Disconnected rest joint {bone.name}")
        rest += [chain[0].head_local] + [b.tail_local for b in chain]
    rest.append(bones["Palm"].head_local)
    return np.array(rest, "<f4")


def joints(rig):
    hinge, limits = [], []
    for digit in DIGITS:
        axes, ranges = [], []
        for j in range(3):
            name = f"{digit}.{j}"
            limit = rig.pose.bones[name].constraints.get("Joint range")
            if not limit or limit.owner_space != "LOCAL" or limit.mute:
                raise ValueError(f"{name} needs an active local joint range")
            bone = rig.data.bones[name]
            axis = np.array(bone.matrix_local.col[0][:3])
            # The authored axis is kept to full precision beside the bone. Once
            # someone turns the bone, the bone wins.
            exact = np.array(bone.get("hinge", axis))
            axes.append([round(float(v), 6) + 0.0 for v in (exact if np.abs(exact - axis).max() < 2e-3 else axis)])
            ranges.append([
                [round(math.degrees(getattr(limit, f"{end}_{a}")), 3) + 0.0 for end in ("min", "max")]
                for a in "xyz"
            ])
        hinge.append(axes)
        limits.append(ranges)
    return {"hinge": hinge, "limits": limits}


def positions(points, count):
    out = np.empty(3 * count, "f4")
    points.foreach_get("co", out)
    return out.reshape(-1, 3)


def quads(mesh, name):
    if any(p.loop_total != 4 for p in mesh.polygons):
        raise ValueError(f"{name} must be all quads")
    out = np.empty(4 * len(mesh.polygons), "i4")
    mesh.loops.foreach_get("vertex_index", out)
    return out.reshape(-1, 4)


def split(faces, n):
    """Corners first, then edges in the order they are met, then faces."""
    edges = {}
    parents = [(i, i, i, i) for i in range(n)]
    for face in faces.tolist():
        for k in range(4):
            key = tuple(sorted((face[k], face[(k + 1) % 4])))
            if key not in edges:
                edges[key] = len(parents)
                parents.append((key[0], key[0], key[1], key[1]))
    return np.array(parents + [tuple(f) for f in faces.tolist()])


def weights(cage):
    groups = {cage.vertex_groups[name].index: b for b, name in enumerate(BONES)}
    table = np.zeros((len(cage.data.vertices), len(BONES)))
    for v in cage.data.vertices:
        for g in v.groups:
            if g.group in groups:
                table[v.index, groups[g.group]] = g.weight
    order = np.argsort(-table, axis=1, kind="stable")[:, :4]
    top = np.take_along_axis(table, order, 1)
    if not (top[:, 0] > 0).all():
        raise ValueError(f"Missing skin weights at vertex {int(np.argmin(top[:, 0]))}")
    units = np.round(top / top.sum(1, keepdims=True) * 65535).astype(int)
    units[:, 0] += 65535 - units.sum(1)
    return order * (units > 0), units


def export(destination):
    bpy.ops.wm.open_mainfile(filepath=str(ART / "hand.blend"), use_scripts=False)
    cage, skin, rig = (bpy.data.objects[name] for name in ("Cage", "Skin", "Rig"))
    n, fine = len(cage.data.vertices), len(skin.data.vertices)
    keys = cage.data.shape_keys.key_blocks
    base = positions(keys[0].data, n)
    full = positions(skin.data.vertices, fine)
    if np.abs(full[:n] - base).max() > 1e-4:
        raise ValueError("The corners of Skin must sit on the cage")
    faces = quads(cage.data, "Cage")
    parents = split(faces, n)
    if len(parents) != fine or fine > 65535:
        raise ValueError("Skin must be the cage with every quad split in four, up to 65,535 vertices")
    detail = np.round((full[n:].astype("f8") - full[parents[n:]].astype("f8").mean(1)) * DETAIL)
    if np.abs(detail).max() > 32767:
        raise ValueError("Sculpted detail is limited to 8 mm from the cage")
    shapes = []
    for key in keys[1:]:
        if key.relative_key != keys[0]:
            raise ValueError(f"{key.name} must be relative to {keys[0].name}")
        delta = positions(key.data, n).astype("f8") - base
        # Single precision coordinates leave dust where a shape does nothing.
        delta[np.abs(delta).max(1) < 2e-4] = 0
        at = np.where(np.abs(delta).max(1) > 0)[0]
        scale = float(np.abs(delta).max()) / 32767 or 1.0
        shapes.append((scale, at, np.round(delta[at] / scale)))
    bone, share = weights(cage)
    plate = np.empty(fine, "f4")
    skin.data.attributes["Plate"].data.foreach_get("value", plate)
    if not all(np.isfinite(a).all() for a in (full, detail, plate, *(s[2] for s in shapes))):
        raise ValueError("The hand has invalid coordinates")
    parts = [
        struct.pack("<4I", n, len(faces), len(shapes), sum(len(s[1]) for s in shapes)),
        skeleton(rig),
        np.array([s[0] for s in shapes], "<f4"),
        np.array([len(s[1]) for s in shapes], "<u4"),
        base.astype("<f4"),
        faces.astype("<u2"),
        share.astype("<u2"),
        detail.astype("<i2"),
        *(s[1].astype("<u2") for s in shapes),
        *(s[2].astype("<i2") for s in shapes),
        bone.astype("u1"),
        np.round(plate.clip(0, 1) * 255).astype("u1"),
    ]
    data = b"".join(p if isinstance(p, bytes) else p.tobytes() for p in parts)
    (destination / "hand.bin").write_bytes(data)
    (destination / "hand.json").write_text(json.dumps(joints(rig)))
    print("hand", n, "cage", fine, "skin", len(shapes), "shapes", len(data), "bytes")


if __name__ == "__main__":
    export(Path(sys.argv[sys.argv.index("--") + 1]))
