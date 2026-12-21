"""Export the editable picking hand from the Blender master in millimetres.
The master contains the sculpted neutral surface, full skin weights and pose
library. Disable posing to export the same bind from any active action.
"""

from pathlib import Path
import struct

import bpy

ROOT = Path(__file__).resolve().parents[2]
MASTER = ROOT / "authoring/art/picking-hand.blend"
ASSET = ROOT / "src/picking-hand.bin"
names = ["Thumb", "Index", "Middle", "Ring", "Little"]
bones = ["Palm", "Forearm"] + [n + "." + str(i) for n in names for i in range(3)]


def export():
    skin = bpy.data.objects["Performer"]
    skeleton = bpy.data.objects["Picking rig"].data
    skin.modifiers["Player"].show_viewport = False
    bpy.context.view_layer.update()
    obj = skin.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = obj.to_mesh()
    mesh.calc_loop_triangles()
    if len(mesh.vertices) > 65535:
        raise ValueError("Picking hand exceeds the 16-bit vertex index budget")
    tags = mesh.attributes["Plate"].data
    tones = mesh.attributes["Flush"].data
    stream = bytearray(
        struct.pack("<II", len(mesh.vertices), 3 * len(mesh.loop_triangles))
    )
    for j in range(2, 17, 3):
        row = [skeleton.bones[bones[j]].head_local] + [
            skeleton.bones[bones[j + i]].tail_local for i in range(3)
        ]
        for v in row:
            stream.extend(struct.pack("<fff", *v))
    stream.extend(struct.pack("<fff", *skeleton.bones["Palm"].head_local))
    for v in mesh.vertices:
        weights = sorted(
            (
                (g.weight, bones.index(skin.vertex_groups[g.group].name))
                for g in v.groups
                if g.weight > 0
            ),
            reverse=True,
        )[:4]
        total = sum(w for w, i in weights)
        if not total:
            raise ValueError(f"Vertex {v.index} has no skin weights")
        ids = [i for w, i in weights] + [0] * (4 - len(weights))
        wt = [round(w / total * 255) for w, i in weights] + [0] * (4 - len(weights))
        wt[0] += 255 - sum(wt)
        stream.extend(
            struct.pack(
                "<fff4B4Bff",
                *v.co,
                *ids,
                *wt,
                tones[v.index].value,
                tags[v.index].value,
            )
        )
    for tri in mesh.loop_triangles:
        stream.extend(struct.pack("<3H", *tri.vertices))
    obj.to_mesh_clear()
    ASSET.write_bytes(stream)


if __name__ == "__main__":
    bpy.ops.wm.open_mainfile(filepath=str(MASTER), use_scripts=False)
    export()
