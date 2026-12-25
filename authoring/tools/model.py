"""Run in Blender. Construction is in millimeters, with the nut at the origin.
X is bass to treble, -Y runs to the bridge, Z is height. glTF maps to X Y Z = X Z -Y.
"""

import bpy as B, math, json, sys, os
from math import ceil, cos, pi, radians, sin, sqrt
from mathutils import Vector
from pathlib import Path

root = Path(__file__).resolve().parent.parent
os.chdir(root)
args = sys.argv[sys.argv.index("--") + 1 :]
spec = json.load(open("art/spec.json"))


def v(x, d, z):
    return Vector((x / 1000, -d / 1000, z / 1000))


def mat(name, color, rough=0.4, metal=0, wood=None):
    m = B.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    p = n["Principled BSDF"]
    l = m.node_tree.links
    p.inputs["Base Color"].default_value = (*[float(c) for c in color], 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*color, 1)
    if wood:
        m["stock"] = wood
        for label, dest in [("wood", "Base Color"), ("bump", "Normal")]:
            i = n.new("ShaderNodeTexImage")
            i.image = B.data.images.load(
                str(root / "art" / f"{wood}-{label}.jpg"), check_existing=True
            )
            i.location = (-560, 120 if label == "wood" else -290)
            out = i.outputs[0]
            if dest == "Normal":
                i.image.colorspace_settings.name = "Non-Color"
                t = n.new("ShaderNodeNormalMap")
                t.location = (-280, -215)
                t.inputs[0].default_value = 0.78
                l.new(out, t.inputs[1])
                out = t.outputs[0]
            l.new(out, p.inputs[dest])
        rms = n.new("ShaderNodeTexImage")
        rms.image = B.data.images.load(
            str(root / "art" / f"{wood}-rough.jpg"), check_existing=True
        )
        rms.image.colorspace_settings.name = "Non-Color"
        rms.location = (-560, -590)
        split = n.new("ShaderNodeSeparateColor")
        split.location = (-285, -570)
        l.new(rms.outputs[0], split.inputs[0])
        l.new(split.outputs[1], p.inputs["Roughness"])
        weight, blur = {
            "acoustic": (0.07, 0.43),
            "electric": (0.44, 0.27),
            "neck-acoustic": (0.13, 0.425),
            "neck-electric": (0.24, 0.38),
            "sapele": (0.21, 0.34),
            "sides": (0.21, 0.32),
            "veneer": (0.51, 0.24),
            "jacaranda": (0.105, 0.36),
        }[wood]
        p.inputs["Coat Weight"].default_value = weight
        p.inputs["Coat Roughness"].default_value = blur
    if name.startswith("Phosphor") or name == "Wound nickel":
        i = n.new("ShaderNodeTexImage")
        i.image = B.data.images.load(str(root / "art/coil.png"))
        i.image.colorspace_settings.name = "Non-Color"
        t = n.new("ShaderNodeNormalMap")
        l.new(i.outputs[0], t.inputs[1])
        l.new(t.outputs[0], p.inputs["Normal"])
        t.inputs[0].default_value = 0.66
    if name == "Porcelain":
        p.inputs["Coat Weight"].default_value = 0.52
        p.inputs["Coat Roughness"].default_value = 0.16
    return m


def add(o, name, m, bevel=0, smooth=False):
    o.name = name
    o.data.name = name
    o["part"] = name
    o.data.materials.append(m)
    parts[name] = {
        "material": m.name,
        "pivot": [
            round(x, 6)
            for x in (1000 * o.location.x, 1000 * o.location.z, -1000 * o.location.y)
        ],
    }
    if smooth or bevel:
        for f in o.data.polygons:
            f.use_smooth = True
    if bevel:
        mod = o.modifiers.new("Edge polish", "BEVEL")
        mod.width = bevel / 1000
        mod.segments = 4
        mod.harden_normals = True
        o.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    return o


def mesh(name, verts, faces, m, bevel=0, smooth=True, uv=None, center=None):
    me = B.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = B.data.objects.new(name, me)
    B.context.collection.objects.link(o)
    if center:
        o.location = center
        for vert in me.vertices:
            vert.co -= center
    if uv:
        layer = me.uv_layers.new(name="Cut")
        for loop in me.loops:
            layer.data[loop.index].uv = uv[loop.vertex_index]
    return add(o, name, m, bevel, smooth)


def box(name, p, d, m, b=0.1):
    B.ops.mesh.primitive_cube_add(size=1, location=v(*p))
    o = B.context.object
    for q in o.data.vertices:
        q.co = Vector([q.co[i] * d[i] / 1000 for i in range(3)])
    return add(o, name, m, b)


def cyl(name, p, r, h, m, b=0.1, rot=(0, 0, 0)):
    B.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=r / 1000, depth=h / 1000, location=v(*p), rotation=rot
    )
    return add(B.context.object, name, m, b)


def rod(name, a, b, r, m, N=16):
    a, b = v(*a), v(*b)
    B.ops.mesh.primitive_cylinder_add(
        vertices=N, radius=r / 1000, depth=(b - a).length, location=(a + b) / 2
    )
    o = B.context.object
    o.rotation_euler = (b - a).to_track_quat("Z", "Y").to_euler()
    for f in o.data.polygons:
        f.use_smooth = len(f.vertices) == 4
    # The winding has one pitch along the whole string, its short ends included.
    if m.name in ["Phosphor bronze", "Wound nickel"]:
        for loop in o.data.loops:
            co = o.data.vertices[loop.vertex_index].co
            uv = o.data.uv_layers.active.data[loop.index].uv
            uv.y = co.z * 1000 / (16 * (0.18 + r * 0.16))
            uv.x *= 1.7
    return add(o, name, m)


def loft(name, loops, m, b=0, uv=None, c=None):
    # Cross sections in order, cap and align outward normals from signed volume.
    k = len(loops[0])
    L = len(loops)
    faces = [tuple(reversed(range(k))), tuple(range(k * (L - 1), k * L))]
    for j in range(L - 1):
        for i in range(k):
            n = j * k + i
            t = j * k + (i + 1) % k
            faces.append((n, t, t + k, n + k))
    o = mesh(name, sum(loops, []), faces, m, b, True, uv, c)
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(o.data)
    if bm.calc_volume(signed=True) < 0:
        for f in o.data.polygons:
            f.flip()
    bm.free()
    return o


def joint(obj, axis, low, hi, unit, deps):
    part = parts[obj.name]
    part.update(axis=axis, limits=[low, hi], unit=unit, neutral=0, dependencies=deps)
    obj["axis"] = axis
    obj["limits"] = [low, hi]


def curve(start, *segments, n=14, turn=None):
    """Points on joined curves: `n` even steps on each, or one for every `turn`
    degrees that it bends, so that a small corner is as round as a wide one."""
    out = []
    p = Vector(start)
    for segment in segments:
        a, b, c = [Vector(segment[i : i + 2]) for i in range(0, 6, 2)]

        def at(t):
            u = 1 - t
            return tuple(u**3 * p + 3 * u * u * t * a + 3 * u * t * t * b + t**3 * c)

        if turn is None:
            out += [at(j / n) for j in range(n)]
        else:
            fine = [Vector(at(j / 400)) for j in range(401)]
            steps = [q - o for o, q in zip(fine, fine[1:])]
            bend, count = [0], 0
            for o, q in zip(steps, steps[1:]):
                # A straight run still takes a step now and then.
                bend.append(bend[-1] + abs(o.angle_signed(q)) + radians(turn) * q.length / 24)
            count = max(1, ceil(bend[-1] / radians(turn)))
            for k in range(count):
                j = next(i for i, sum in enumerate(bend) if sum >= bend[-1] * k / count)
                out.append(at(j / 400))
        p = c
    if (p - Vector(start)).length > 0.001:
        out.append(tuple(p))
    return out


# Offset horns and the cutaway. The plain and detailed electrics share this edge,
# so a hand that fits one fits the other.
def solid_body(n, steps, back):
    shape = curve(
        (-28, 420),
        (-65, 432, -81, 399, -83, 360),
        (-85, 318, -120, 343, -129, 382),
        (-148, 440, -110, 467, -110, 525),
        (-110, 585, -162, 630, -162, 687),
        (-162, 783, -111, 812, -8, 812),
        (109, 812, 166, 774, 163, 682),
        (161, 617, 103, 578, 103, 518),
        (103, 483, 150, 429, 123, 391),
        (114, 377, 106, 381, 104, 399),
        (99, 446, 44, 462, 31, 441),
        (29, 425, 33, 405, 24, 406),
        (12, 407, -12, 413, -28, 420),
        n=n,
    )

    # Round-over cutter follows the local perimeter normal. Ease its radius at the horns.
    k = len(shape)
    points = [Vector(p) for p in shape]
    normals = []
    radii = []
    for i, (x, y) in enumerate(shape):
        tangent = (points[(i + 1) % k] - points[i - 1]).normalized()
        normals.append((tangent.y, -tangent.x))
        r = 2.15 + 8.25 * min(1, max(0, (y - 422) / 63))
        # The bass side has one radius all round. Beside the neck it grows
        # evenly out of the small one, or the horn shows a dent.
        t = min(1, max(0, (-28 - x) / 36))
        r += (9.6 - r) * t * t * (3 - 2 * t)
        # A cutter wider than the tip of a horn would fold the edge over itself.
        before, after = points[i] - points[i - 2], points[(i + 2) % k] - points[i]
        turn = abs(before.angle_signed(after, 0))
        radii.append(min(r, 0.85 * (before.length + after.length) / 2 / max(turn, 0.001)))
    # Never a step from one place to the next.
    for _ in range(6):
        radii = [min(r, (radii[i - 1] + 2 * r + radii[(i + 1) % k]) / 4) for i, r in enumerate(radii)]

    def contour(offset, height):
        return [
            v(x + r * offset * nx, y + r * offset * ny, height(r))
            for (x, y), (nx, ny), r in zip(shape, normals, radii)
        ]

    # One more ring just inside the edge. A face as large as the top takes the
    # slope of the edge along, and shows it as streaks all over the lacquer.
    top = [contour(1.03, lambda r: -7)]
    bottom = [contour(1.03, lambda r: -back)]
    for i in range(steps):
        a = i * pi / (2 * steps - 2)
        top.append(contour(1 - sin(a), lambda r: -7 - r * (1 - cos(a))))
        bottom.append(contour(1 - sin(a), lambda r: -back + r * (1 - cos(a))))
    return top, bottom


def generate():
    global parts
    B.ops.wm.read_factory_settings(use_empty=True)
    sc = B.context.scene
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.length_unit = "MILLIMETERS"
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 12
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 760
    sc.render.resolution_y = 960
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "Khronos PBR Neutral"
    sc.render.film_transparent = True
    w = sc.world = B.data.worlds.new("Studio")
    w.use_nodes = True
    hdr = w.node_tree.nodes.new("ShaderNodeTexEnvironment")
    hdr.image = B.data.images.load(str(root / "public/studio.hdr"))
    w.node_tree.links.new(hdr.outputs[0], w.node_tree.nodes["Background"].inputs[0])
    parts = {}
    a = kind == "acoustic"
    s = spec[kind].copy()
    if trial:
        s["scale"] -= 20
        s["span"] = [s["span"][0] - 1, s["span"][1] - 2]
    R = s["radius"]
    L = s["scale"]
    F = s["frets"]
    c = s["crown"]
    wood = mat(
        "Laurel" if a else "Maple",
        (0.17, 0.07, 0.032) if a else (0.74, 0.42, 0.19),
        0.51 if a else 0.33,
        0,
        kind,
    )
    back = mat("Heel", (0.24, 0.086, 0.035) if a else (0.71, 0.38, 0.14), 0.45)
    edge = mat("Binding", (0.014, 0.01, 0.007) if a else (0.82, 0.43, 0.15), 0.42)
    dot = mat(
        "Pearl" if a else "Ebony",
        (0.042, 0.18, 0.22) if trial else ((0.44, 0.413, 0.399) if a else (0.024, 0.014, 0.009)),
        0.3,
    )
    crown = mat("Fret wire", (0.87, 0.745, 0.575), 0.265, 0.995)
    steel = mat("Nickel", (0.81, 0.78, 0.72), 0.21, 1)
    string = mat("Plain steel", (0.86, 0.85, 0.81), 0.28, 0.93)
    wrap = mat(
        "Phosphor bronze" if a else "Wound nickel",
        (0.865, 0.519, 0.218) if a else (0.808, 0.794, 0.76),
        0.295,
        0.93,
    )
    bone = mat("Bone", (0.87, 0.795, 0.63), 0.39)
    ebony = mat("Ebony trim", (0.016, 0.011, 0.008))
    body = mat(
        "Natural" if a else "Porcelain",
        (0.39, 0.148, 0.048) if a else (0.975, 0.953, 0.896),
        0.44 if a else 0.24,
    )

    def fret(n):
        return L * (1 - 2 ** (-n / 12))

    def width(d):
        return s["width"][0] + (s["width"][1] - s["width"][0]) * d / fret(12)

    def z(x, d):
        return sqrt(R * R - x * x) - R - s["relief"] * sin(min(d / fret(15), 1) * pi)

    end = fret(F) + 9
    loops = []
    uv = []
    for j in range(57):
        d = end * j / 56
        h = width(d) * 0.5
        xs = [h * (2 * i / 44 - 1) for i in range(45)]
        sec = [v(x, d, z(x, d)) for x in xs] + [v(h, d, -6), v(-h, d, -6)]
        loops.append(sec)
        uv.extend([(0.5 + x / 74, 1 - d / end) for x in xs + [h + 6, -h - 6]])
    loft("board", loops, wood, 0.68 if a else 0.92, uv)
    loops = []
    neck_uv = []
    for j in range(24):
        d = (fret(s["joint"]) + 10) * j / 23
        h = width(d) / 2
        loops.append(
            [
                v(h * cos(i * pi / 36), d, -5.9 - (15 + 3 * j / 23) * sin(i * pi / 36))
                for i in range(37)
            ]
        )
        neck_uv.extend([(i / 36, 1 - d / end) for i in range(37)])
    rear = mat(
        "Mahogany neck" if a else "Satin maple",
        (0.24, 0.086, 0.035),
        0.4,
        wood="neck-" + kind,
    )
    loft("neck", loops, rear, 0.48, neck_uv)
    for sign in [-1, 1]:
        rod(
            "binding." + str(sign),
            (sign * width(0) / 2, 0, -3.85),
            (sign * width(end) / 2, end, -3.85),
            0.47 if a else 0.02,
            edge,
        )
    for n in range(1, F + 1):
        d = fret(n)
        h = width(d) / 2 - 0.32
        loops = []
        # A dressed fret has a narrow plateau, round shoulders and a filed bevel
        # at the end. The end cuts follow the radius of the wood below the wire.
        half = 1.12 if a else 1.235
        edge_samples = [-h, -h + 0.08, -h + 0.24, -h + 0.61, -h + 1.08]
        for x in (
            edge_samples
            + [(-h + 1.38) * (1 - i / 30) for i in range(61)]
            + [-i for i in reversed(edge_samples)]
        ):
            gap = h - abs(x)
            bevel = min(1, 0.17 + gap * 0.87)
            ring = []
            for t in range(29):
                a0 = t * pi / 28
                side = cos(a0)
                top = sin(a0) ** 0.82
                polish = (
                    0.006 * sin(1.57 * x + n) + 0.003 * sin(2.8 * x + 2 * n)
                ) * top
                cap = (c + 0.09) * top - 0.09 + polish
                if gap < 1.08:
                    cap = min(cap, bevel * c - 0.13 * side * side)
                ring.append(
                    v(x, d + half * side * min(1, 0.68 + gap * 0.65), z(x, d) + cap)
                )
            loops.append(ring)
        loft(f"fret.{n:02}", loops, crown, 0, None, v(0, d, 0))
        at = (fret(n - 1) + d) / 2
        if n in s["markers"]:
            for j, x in enumerate(
                (
                    [
                        -width(at) * (0.354 if a else 0.207),
                        width(at) * (0.354 if a else 0.207),
                    ]
                    if n == 12
                    else [0]
                )
            ):
                cyl(
                    f"inlay.{n}.{j}",
                    (x, at, z(x, at) - 0.18),
                    2.04 if a else 3.18,
                    0.47,
                    dot,
                    0.055,
                    (0, math.asin(x / R), 0),
                )
            for index, offset in enumerate((-3.1, 3.1) if n == 12 else (0,)):
                cyl(
                    f"inlay.side.{n}" + (".b" if index else ""),
                    (-width(at + offset) / 2, at + offset, -3.12),
                    0.89 if a else 1.02,
                    0.19,
                    dot,
                    0.025,
                    (0, pi / 2, 0),
                )
    # Keep bodies economical until review. Use the neck heel and bridge for real contact geometry.
    j = fret(s["joint"])
    box("heel", (0, j + 10, -24), (width(j), 55, 37), back, 8)
    if a:
        outline = [
            (j, 51),
            (j + 26, 100),
            (j + 76, 142),
            (j + 130, 139),
            (j + 205, 110),
            (j + 280, 161),
            (j + 345, 192),
            (j + 408, 173),
            (j + 465, 123),
            (j + 485, 56),
        ]
        loops = [
            [v(-r, d, -7), v(r, d, -7), v(r, d, -106), v(-r, d, -106)]
            for d, r in outline
        ]
        loft("body", loops, body, 8)
    else:
        top, bottom = solid_body(7, 4, 50)
        o = loft("body", top + list(reversed(bottom)), body)
        o.modifiers.new("Face normals", "WEIGHTED_NORMAL")
    if a:
        cyl("rosette", (0, L - 128, -6.9), 55, 0.65, bone, 0.1)
        cyl("soundhole", (0, L - 128, -6.15), 51, 0.5, ebony, 0.2)
        box("bridge", (0, L + 7, -3), (149, 36, 9.1), ebony, 3)
    else:
        for i in range(3):
            # Match the study model's string clearance. Scale the beveled shell
            # about its own pivot, keeping the mounting height unchanged.
            pickup = box("pickup." + str(i), (0, L - 52 - i * 52, -2), (86, 19, 10), bone, 4)
            pickup.scale.z = 0.48
        o = box("bridge", (0, L + 9, -3.2), (81, 36, 7), steel, 1.4)
        joint(o, [1, 0, 0], -5, 5, "degrees", [f"saddle.{i}" for i in range(1, 7)])
        joint(
            cyl("volume", (68, L - 23, 2), 12, 18, bone, 0.9),
            [0, 1, 0],
            -130,
            130,
            "degrees",
            [],
        )
        joint(
            box("selector", (95, L + 3, 7), (7, 5, 27), ebony, 2),
            [1, 0, 0],
            -24,
            24,
            "degrees",
            [],
        )
    box("head", (0, -89, -14), (79 if a else 69, 180, 16), back, 7)
    # Cut each bearing to its own gauge. Back edge drops off toward the tuners.
    cuts = [(-0.5 + i / 5) * s["span"][0] for i in range(6)]
    radii = [g * 0.0127 + 0.04 for g in s["gauges"]]
    xx = [-width(0) / 2, width(0) / 2]
    for x, r in zip(cuts, radii):
        xx.extend(x + r * sin(j * pi / 22) for j in range(-11, 12))
        xx.extend([x - r - 0.045, x + r + 0.045])
    sections = []
    for x in sorted(xx):
        cap = z(x, 0) + c + 1.065
        for slot, r in zip(cuts, radii):
            if abs(x - slot) < r + 0.00001:
                cap = min(
                    cap,
                    z(slot, 0) + c + 0.38 + r - sqrt(max(0, r * r - (x - slot) ** 2)),
                )
        sections.append(
            [
                v(x, 0, -5.88),
                v(x, 0, cap - 0.075),
                v(x, -0.18, cap),
                v(x, -2.7, cap - 0.15),
                v(x, -4.4, cap - 0.45),
                v(x, -4.4, -5.88),
            ]
        )
    loft("nut", sections, bone, 0.014, None, v(0, -2.2, -1.58))
    paths = []
    frames = {}
    for i in range(6):
        sn = 6 - i
        k = i / 5 - 0.5
        g = s["gauges"][i] * 0.0254 / 2
        x = k * s["span"][0]
        X = k * s["span"][1]
        D = L + s["comp"][i]
        lo = z(x, 0) + c + 0.38 + g
        H = (
            z((x + X) / 2, L / 2)
            + c
            + s["action"][0] * (1 - i / 5)
            + s["action"][1] * i / 5
            + g
        )
        hi = lo + (H - lo) * D / (L / 2)
        A = (x, 0, lo)
        Z = (X, D, hi)
        name = "string." + str(sn)
        paths.append(dict(string=sn, nut=[x, lo, 0], saddle=[X, hi, D], radius=g))
        m = wrap if i < (4 if a else 3) else string
        rod(name, A, Z, g, m, 24)
        nx = (-1 if (a and i < 3) or not a else 1) * (29 if a else 23)
        nd = -36 - (i if i < 3 else 5 - i) * 47 if a else -25 - i * 26
        cyl(f"post.{sn}", (nx, nd, -4), 4, 12, steel, 0.35)
        joint(
            box(f"tuner.{sn}", (nx * 1.56, nd, -12), (15, 19, 6), steel, 2.8),
            [1, 0, 0],
            -180,
            180,
            "degrees",
            [name],
        )
        rod(f"leader.{sn}", (x, -4.4, lo), (nx, nd, -0.56), g, m)
        rod(f"slot.{sn}", (x, -4.4, lo), (x, 0, lo), g, m)
        o = box(
            f"saddle.{sn}",
            (X, D, (hi - g - 1) / 2),
            (9 if a else 9.6, 3.2 if a else 12, hi - g + 1),
            bone if a else steel,
            0.6,
        )
        if not a:
            joint(o, [0, 0, 1], -2, 2, "mm", [name])
        if a:
            cyl("pin." + str(sn), (X, D + 13, 2.1), 3.5, 4.3, bone, 1.5)
        for n in range(F + 1):
            dc = fret(n)
            mid = (fret(max(0, n - 1)) + dc) / 2 if n else -4

            def cx(t):
                return x + (X - x) * t / D

            def path(t):
                return [cx(t), lo + (hi - lo) * t / D, t]

            def unit(q):
                return list(Vector(q).normalized())

            along = unit([X - x, hi - lo, D])
            normal = unit([cx(mid) / R, 1, 0])
            cross = unit(Vector(normal).cross(Vector(along)))
            frames[f"{sn}:{n}"] = dict(
                label=path(mid),
                contact=[cx(dc), z(cx(dc), dc) + c + g, dc] if n else path(0),
                finger=path(dc - 3) if n else None,
                pick=path(D - 78),
                along=along,
                cross=cross,
                normal=unit(Vector(along).cross(Vector(cross))),
            )
    key = kind + ("-trial" if trial else "")
    meta = dict(
        version=1,
        id=key,
        units="mm",
        axes=["treble", "up", "bridge"],
        handedness="right",
        tuning=[40, 45, 50, 55, 59, 64],
        requires=[],
        capabilities=[
            "pluck",
            "fret",
            "bend",
            "slide",
            "mute",
            "release",
            "tension",
            "rotate",
            "select",
            "highlight",
        ],
        paths=paths,
        frames=frames,
        parts=parts,
        **s,
    )
    Path(("art/" if trial else "public/models/") + key + ".json").write_text(
        json.dumps(meta, indent=1)
    )
    sc["construction"] = json.dumps(s)
    sc["instrument"] = key
    B.data.texts.load(str(root / "tools/model.py"))
    B.data.texts.load(str(root / "art/spec.json"))
    B.ops.object.camera_add()
    camera = B.context.object
    sc.camera = camera
    camera.data.type = "ORTHO"
    camera.data.clip_start = 0.001

    def aim(center, span, oblique=False):
        camera.data.ortho_scale = span / 1000
        camera.location = v(
            112 if oblique else 0,
            center + (89 if oblique else 0),
            147 if oblique else 240,
        )
        camera.rotation_euler = (
            (v(0, center, 0) - camera.location).to_track_quat("-Z", "Y").to_euler()
        )

    aim((fret(3) + fret(6)) / 2, 112)
    for area in B.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.clip_start = 0.0005
            area.spaces.active.region_3d.view_perspective = "CAMERA"
            area.spaces.active.shading.color_type = "TEXTURE"
    B.ops.file.pack_all()
    if not trial:
        B.ops.wm.save_as_mainfile(
            filepath=str(root / "art" / f"{key}.blend"), compress=True
        )
    for ob in sc.objects:
        if ob.type == "MESH":
            ob.modifiers.new("Export triangles", "TRIANGULATE")
    B.ops.export_scene.gltf(
        filepath=str(root / "art" / f"{key}.glb"),
        export_format="GLB",
        export_apply=True,
        export_tangents=True,
        export_extras=True,
        export_cameras=False,
        export_yup=True,
    )
    if "render" in args and not trial:
        for label, center, span, obl in [
            ("5", (fret(3) + fret(6)) / 2, 112, False),
            ("12", (fret(11) + fret(15)) / 2, 104, False),
            ("angle", fret(5), 92, True),
        ]:
            aim(center, span, obl)
            sc.render.filepath = str(root / "evidence" / f"{key}-{label}-cycles.png")
            B.ops.render.render(write_still=True)

    if "gallery" in args and not trial:
        detail(sc, a, L, paths, back, steel, wrap, string, bone, ebony, body, camera)


if "gallery" in args:
    exec(compile(Path("tools/gallery.py").read_text(), "tools/gallery.py", "exec"))

for kind in ["acoustic", "electric"]:
    if not ("acoustic" in args or "electric" in args) or kind in args:
        trial = False
        generate()
        if kind == "acoustic" and "trial" in args:
            trial = True
            generate()
