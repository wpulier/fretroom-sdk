"""Detailed interchangeable fittings, headstock and body. Units are millimeters.
Executed in the Blender construction namespace after exporting the study rig.
"""

import bmesh


def curve(start, *segments, n=14):
    out = []
    p = Vector(start)
    for segment in segments:
        a, b, c = [Vector(segment[i : i + 2]) for i in range(0, 6, 2)]
        for j in range(n):
            t = j / n
            u = 1 - t
            out.append(
                tuple(u**3 * p + 3 * u * u * t * a + 3 * u * t * t * b + t**3 * c)
            )
        p = c
    if (p - Vector(start)).length > 0.001:
        out.append(tuple(p))
    return out


def timber(name, tex, rough):
    color = (0.21, 0.115, 0.05)
    if tex != "shell":
        return mat(name, color, rough, wood=tex)
    m = mat(name, color, rough)
    t = m.node_tree.nodes.new("ShaderNodeTexImage")
    t.image = B.data.images.load(str(root / "art/shell.jpg"))
    t.location = (-460, 60)
    m.node_tree.links.new(
        t.outputs[0], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
    )
    return m


def plate(name, path, bottom, top, m, bevel=0, across=False):
    X, Y = zip(*path)
    x0, x1 = min(X), max(X)
    y0, y1 = min(Y), max(Y)
    uv = [((x - x0) / (x1 - x0), 1 - (d - y0) / (y1 - y0)) for x, d in path]
    if across:
        uv = [(y, x) for x, y in uv]
    return loft(
        name,
        [[v(x, d, z) for x, d in path] for z in (bottom, top)],
        m,
        bevel,
        uv * 2,
        v((x0 + x1) / 2, (y0 + y1) / 2, (bottom + top) / 2),
    )


def closed(name, loops, m, uv=None, center=None):
    k = len(loops[0])
    faces = []
    for j in range(len(loops)):
        a = j * k
        b = (j + 1) % len(loops) * k
        for i in range(k):
            t = (i + 1) % k
            faces.append((a + i, a + t, b + t, b + i))
    o = mesh(name, sum(loops, []), faces, m, 0, False, uv, center)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(o.data)
    bm.free()
    return o


def circle(x, y, r, n=160):
    return [
        (x + r * cos(i * 2 * pi / n), y + r * sin(i * 2 * pi / n)) for i in range(n)
    ]


def ring(name, x, d, z, r, width, m, h=0.14, n=176):
    return closed(
        name,
        [
            [v(u, t, f) for u, t in circle(x, d, w, n)]
            for w, f in ((r, z), (r, z + h), (r + width, z + h), (r + width, z))
        ],
        m,
        None,
        v(x, d, z),
    )


def polished(name, color, rough, weight):
    m = mat(name, color, rough)
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Coat Weight"].default_value = weight
    p.inputs["Coat Roughness"].default_value = 0.15
    return m


def detail(sc, a, L, paths, back, steel, wrap, string, bone, ebony, body, camera):
    retain = ("neck", "board", "nut", "string.", "inlay.", "fret.", "slot.", "binding.")
    replaced = []
    for o in list(sc.objects):
        if o.type != "MESH":
            continue
        if not o.name.startswith(retain):
            replaced.append(o.name)
            B.data.objects.remove(o, do_unlink=True)
        else:
            for mod in list(o.modifiers):
                if mod.name == "Export triangles":
                    o.modifiers.remove(mod)
    retained = {o.name for o in sc.objects}
    black = polished("Onyx", (0.018, 0.018, 0.021), 0.33, 0.21)
    ivory = polished("Parchment", (0.77, 0.66, 0.475), 0.35, 0.28)
    chrome = mat("Bright chrome", (0.94, 0.937, 0.92), 0.148, 0.995)
    carbon = mat("Carbon", (0.005, 0.004, 0.003), 0.6)
    gilt = mat("Champagne", (0.82, 0.485, 0.165), 0.29, 0.78)
    maple = timber("Birdseye", "veneer", 0.36)
    rose = timber("Bridge wood", "jacaranda", 0.39)
    mahogany = timber("Sapele", "sapele", 0.49)

    def screw(k, x, d, z, r=2.1, sign=1):
        cyl(k, (x, d, z), r, 1.24, chrome, 0.57)
        for j in range(2):
            o = box(
                k + ".cut" + str(j),
                (x, d, z + sign * 0.624),
                (r * 1.36, r * 0.26, 0.046),
                carbon,
                0.02,
            )
            o.rotation_euler.z = j * pi / 2 + sin(x + 2 * d) * 0.8

    if a:
        half = curve(
            (0, 357),
            (-101, 357, -151, 379, -151, 453),
            (-151, 498, -124, 516, -124, 557),
            (-124, 608, -196, 650, -196, 721),
            (-196, 815, -121, 862, 0, 862),
            n=44,
        )
        outline = half + [(-x, d) for x, d in half[-2:0:-1]]
        hole = L - 128

        def perimeter(f, z):
            return [v(x * f, 610 + (d - 610) * f, z) for x, d in outline]

        def tex(loops):
            return [
                (0.5 + w.x / 0.405, 1 - (-w.y - 0.349) / 0.526)
                for loop in loops
                for w in loop
            ]

        inner = [
            (x / math.hypot(x, d - hole), (d - hole) / math.hypot(x, d - hole))
            for x, d in outline
        ]
        # The bore goes through a separate soundboard into a hollow shell.
        loops = [perimeter(0.99, -7), perimeter(0.99, -10.3)] + [
            [v(x * r, hole + y * r, z) for x, y in inner]
            for r, z in [(49, -10.3), (49, -7.36), (49.32, -7)]
        ]
        closed("body", loops, mahogany, tex(loops), v(0, 610, -7))
        sides = [
            perimeter(f, z)
            for f, z in [(1, -10), (1, -111), (0.986, -111), (0.986, -10)]
        ]
        # Arc-length along each bent side, from neck block to tail.
        arc = [0]
        for left, right in zip(half, half[1:]):
            arc.append(arc[-1] + math.dist(left, right))
        along = [t / arc[-1] for t in arc + arc[-2:0:-1]]
        sideuv = [(0.05 + z / 113, 1 - t) for z in (0, 101, 101, 0) for t in along]
        wall = closed("ribs", sides, timber("Ribbon sides", "sides", 0.42), sideuv)
        for f in wall.data.polygons:
            f.use_smooth = True
        plate("back", outline, -114, -110, mahogany, 1.25)
        lining = mat("Interior wood", (0.052, 0.021, 0.009), 0.74)
        plate(
            "interior",
            [(x * 0.976, 610 + 0.976 * (d - 610)) for x, d in outline],
            -110.3,
            -109.7,
            lining,
            0.2,
        )
        box("back.seam", (0, 610, -114.13), (1.82, 499, 0.34), ebony, 0.1)
        for i, d in enumerate((404, 474, 591, 699, 810)):
            box(f"brace.{i}", (0, d, -103), (195, 7, 15), lining, 2)
        # Edge purfling and a fine multiply inlaid rosette.
        for i, (u, w, m) in enumerate(
            [(0.987, 0.99, ebony), (0.99, 0.993, bone), (0.993, 1, black)]
        ):
            closed(
                f"edge.{i}",
                [
                    perimeter(u, -6.91),
                    perimeter(w, -6.91),
                    perimeter(w, -12),
                    perimeter(u, -12),
                ],
                m,
            )
        for i, (r, w, m) in enumerate(
            [
                (49.25, 0.51, ebony),
                (52, 0.78, black),
                (52.78, 0.51, bone),
                (53.29, 0.7, black),
                (58, 1, black),
                (59, 0.58, bone),
                (59.58, 2.05, black),
                (61.63, 0.7, bone),
                (62.33, 0.91, black),
                (63.24, 0.52, gilt),
                (63.76, 0.54, ebony),
            ]
        ):
            ring(f"rosette.{i}", 0, hole, -7.04, r, w, m, 0.24)
        shell = timber("Tortoiseshell", "shell", 0.248)
        plate(
            "pickguard",
            curve(
                (45, 471),
                (69, 460, 88, 496, 105, 559),
                (126, 657, 78, 596, 22, 610),
                (17, 605, 19, 584, 25, 579),
                (69, 560, 78, 505, 45, 471),
            ),
            -7,
            -6.16,
            shell,
            0.28,
        )
        bridge = curve(
            (-77, 646),
            (-77, 640, -76, 640, -72, 640),
            (0, 640, 25, 640, 72, 640),
            (77, 640, 77, 641, 77, 646),
            (77, 652, 76, 664, 74, 665),
            (45, 662, 30, 680, 0, 680),
            (-30, 680, -45, 662, -74, 665),
            (-76, 665, -77, 652, -77, 646),
        )
        plate("bridge", bridge, -7, 0.36, rose, 1.42, True)
        for u in [-1, 1]:
            screw("bridge.foot." + str(u), u * 41, 649, 0.37, 1.45)
        for path in paths:
            k = str(path["string"])
            x, z, d = path["saddle"]
            g = path["radius"]
            m = wrap if int(k) >= 3 else string
            box("saddle." + k, (x, d, (z - g) / 2), (11.04, 3.36, z - g), bone, 0.5)
            rod("afterlength." + k, (x, d, z), (x, 663, 0.86), g, m)
            cyl("pin." + k, (x, 664.6, 1.95), 3.89, 4.95, black, 1.8)
            cyl("pin.pearl." + k, (x, 664.6, 4.43), 1.27, 0.18, bone, 0.075)
        box("heel", (0, 360, -42), (52, 49, 78), mahogany, 17)
        box("heel.cap", (0, 359, -81), (37, 35, 2), ebony, 0.94)
        cyl("strap", (0, 864, -58), 6.7, 7, chrome, 0.9, (pi / 2, 0, 0))
    else:
        electric(
            L,
            paths,
            body,
            bone,
            chrome,
            steel,
            ivory,
            black,
            carbon,
            gilt,
            wrap,
            string,
            screw,
        )
    machines(
        a,
        paths,
        chrome,
        steel,
        rose,
        mahogany,
        maple,
        gilt,
        black,
        bone,
        carbon,
        string,
        wrap,
        screw,
    )
    B.data.texts.load(str(root / "tools/gallery.py"))
    sc["study_replaced"] = json.dumps(replaced)
    camera.location = v(0, 180, 1800)
    camera.rotation_euler = (
        (v(0, 332, -15) - camera.location).to_track_quat("-Z", "Y").to_euler()
    )
    camera.data.ortho_scale = 1.17
    B.ops.object.select_all(action="DESELECT")
    B.ops.file.pack_all()
    B.ops.wm.save_as_mainfile(
        filepath=str(root / "art" / f"{kind}-studio.blend"), compress=True
    )
    registered = {}
    for o in sc.objects:
        if o.type == "MESH" and o.name not in retained:
            o.select_set(True)
            assert o.name == o["part"], o.name
            registered[o.name] = parts[o.name]
            o.modifiers.new("Export triangles", "TRIANGULATE")
    Path("public/models/" + kind + "-studio.json").write_text(
        json.dumps({"replace": replaced, "parts": registered}, indent=1)
    )
    B.ops.export_scene.gltf(
        filepath=str(root / "art" / f"{kind}-studio.glb"),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_tangents=True,
        export_extras=True,
        export_cameras=False,
        export_yup=True,
    )


def machines(
    a,
    paths,
    chrome,
    steel,
    rose,
    mahogany,
    maple,
    gilt,
    black,
    bone,
    carbon,
    string,
    wrap,
    screw,
):
    if a:
        outline = curve(
            (-21.5, 0),
            (-21.5, -21, -33, -26, -38, -32),
            (-35, -110, -37, -138, -40, -171),
            (-30, -177, 30, -177, 40, -171),
            (37, -138, 35, -110, 38, -32),
            (33, -26, 21.5, -21, 21.5, 0),
        )
        plate("head", outline, -22, -5.7, mahogany, 1.52)
        plate("head.face", outline, -6, -5, rose, 0.41)
    else:
        outline = curve(
            (-21, 0),
            (-21, -16, -39, -12, -33, -30),
            (-23, -69, -6, -137, 10, -181),
            (22, -211, 70, -192, 59, -156),
            (53, -139, 37, -146, 39, -123),
            (41, -94, 53, -64, 53, -51),
            (31, -41, 21, -21, 21, 0),
        )
        plate("head", outline, -22, -5, maple, 2.1)
        plate(
            "trusschannel",
            curve((0, -8), (-8, -8, -5, -25, 0, -31), (5, -25, 8, -8, 0, -8)),
            -5,
            -4.74,
            rose,
            0.11,
        )
        cyl("trussrod", (0, -16, -4.41), 3.47, 1.07, black, 0.5)
        box("tree", (14, -77, 0.21), (12, 4.8, 1.3), chrome, 0.5)
        cyl("tree.stand", (14, -77, -2.47), 1.94, 5, steel, 0.3)
        screw("tree.lock", 14, -77, 0.93, 1.36)
    # Inlaid compass star, free of third-party branding.
    cx, cy = (0, -150) if a else (34, -171)
    star = [
        (
            cx + (0.32 if i % 2 else 1) * 7 * cos(i * pi / 4),
            cy + (0.32 if i % 2 else 1) * 13 * sin(i * pi / 4),
        )
        for i in range(8)
    ]
    plate("crest", star, -5.12, -4.86, bone if a else black, 0.05)
    ring("crest.rim", cx, cy, -5.08, 8.8, 0.49, gilt if a else black, 0.23, 80)
    for i, p in enumerate(paths):
        k = str(p["string"])
        r = p["radius"]
        m = wrap if i < (4 if a else 3) else string
        sign = -1 if i < 3 or not a else 1
        u, h, _ = p["nut"]
        x = (sign * 24) if a else (u - 2.9)
        d = -42 - min(i, 5 - i) * 42 if a else -38 - 25 * i
        cyl("collar." + k, (x, d, -4.34), 7.32, 1.72, chrome, 0.48)
        cyl("collar.inner." + k, (x, d, -3.01), 5.77, 1.82, steel, 0.4)
        plate("collar.nut." + k, circle(x, d, 5.43, 6), -3.5, -1.69, chrome, 0.25)
        cyl("post." + k, (x, d, 1.35), 3.22, 7.46, chrome, 0.5)
        cyl("post.bore." + k, (x, d, 5.1), 1.13, 0.1, carbon, 0.032)
        rod("leader." + k, (u, -4.4, h), (x - sign * 3.1, d, 0.09), r, m)
        for j in range(2):
            ring(
                "wind." + k + "." + str(j),
                x,
                d,
                -0.36 + j * r * 2,
                3.09,
                r * 1.56,
                gilt if a and i < 4 else steel,
                r * 1.84,
                42,
            )
        box("gear." + k, (x, d, -28), (18, 20, 13.5), chrome, 4.8)
        cyl("gear.cap." + k, (x, d, -34.5), 7.34, 1.94, steel, 0.64)
        nx = x + sign * (28 if a else 23)
        rod("stem." + k, (x, d, -27), (nx, d, -27), 2.78, chrome)
        rod(
            "bushing." + k,
            (nx - sign * 7, d, -27),
            (nx - sign * 4, d, -27),
            3.65,
            steel,
        )
        key = box("tuner." + k, (nx, d, -27), (8.9, 19.5, 13.2), chrome, 4.25)
        joint(key, [sign, 0, 0], -180, 180, "degrees", ["post." + k])
        cyl(
            "tuner.lock." + k,
            (nx + sign * 4.5, d, -27),
            2.03,
            0.95,
            steel,
            0.35,
            (0, pi / 2, 0),
        )


def carve_body(body):
    """Knife sections for the forearm bevel and rear belly relief. Leave the
    center block under the hardware full thickness. Dimensions in mm."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for nx, nd, start, end in [(-0.80, 0.60, 491, 595), (-1, -0.095, 21, 123)]:
        for i in range(22):
            k = start + (end - start) * i / 21
            normal = Vector((nx, -nd, 0))
            center = normal * (k * 0.001 / normal.length_squared) - body.location
            bmesh.ops.bisect_plane(
                bm,
                geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                plane_co=center,
                plane_no=normal,
                dist=0.00000012,
            )
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.00000018)
    for vert in bm.verts:
        p = (vert.co + body.location) * 1000
        x, d, z = p.x, -p.y, p.z
        t = min(1, max(0, (z + 51) / 44))
        arm = max(0, (-0.8 * x + 0.60 * d - 491) / 92)
        belly = max(0, (-x - 0.095 * d - 21) / 84)
        waist = math.exp(-(((d - 532) / 115) ** 2))
        # Ease the carve into the flat landing at the bridge. Apply it to
        # the whole cross-section to preserve the rounded edge.
        vert.co.z += 0.001 * (
            -min(20, 16.5 * arm**2) * t + min(17, 16 * belly**2) * waist * (1 - t)
        )
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()


def electric(
    L, paths, body, bone, chrome, steel, ivory, black, carbon, gilt, wrap, string, screw
):
    # Offset horns, a bound three-ply guard and a two-post vibrato.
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
        n=19,
    )

    # Round-over cutter follows the local perimeter normal. Ease its radius at the horns.
    def contour(offset, height):
        row = []
        for i, (x, y) in enumerate(shape):
            tangent = (
                Vector(shape[(i + 1) % len(shape)]) - Vector(shape[i - 1])
            ).normalized()
            r = 2.15 + 8.25 * min(1, max(0, (y - 422) / 63))
            if x < -38:
                r = 9.6
            row.append(
                v(x + r * offset * tangent.y, y - r * offset * tangent.x, height(r))
            )
        return row

    top = []
    bottom = []
    for i in range(12):
        a = i * pi / 22
        top.append(contour(1 - sin(a), lambda r: -7 - r * (1 - cos(a))))
        bottom.append(contour(1 - sin(a), lambda r: -51 + r * (1 - cos(a))))
    o = loft("body", top + list(reversed(bottom)), body, 0, None, v(0, 576, -29))
    carve_body(o)
    box("heel", (0, 422, -14), (56, 64, 19), body, 7)
    box("joint.plate", (0, 437, -52), (49, 64, 2.48), chrome, 1.15)
    for i in range(4):
        screw(
            "joint.lock." + str(i), 19 * (-1) ** i, 412 + 50 * (i // 2), -53.4, 3.5, -1
        )
    box("back.panel", (0, 694, -51.84), (90, 137, 1.82), bone, 0.83)
    box("back.slot", (0, 742, -52.9), (64, 12, 0.34), carbon, 0.12)
    for j in range(6):
        screw("panel." + str(j), 39 * (-1) ** j, 632 + 62 * (j // 2), -52.72, 2, -1)
    cyl("strap.heel", (0, 814, -29), 6.35, 8, chrome, 0.86, (pi / 2, 0, 0))
    cyl("strap.treble", (-97, 343, -29), 6.35, 8, chrome, 0.86, (pi / 2, 0, 0))
    guard = curve(
        (-28, 436),
        (-42, 431, -55, 418, -51, 441),
        (-45, 475, -42, 523, -58, 566),
        (-87, 644, -62, 649, -33, 649),
        (1, 649, 49, 640, 80, 668),
        (159, 741, 160, 674, 117, 597),
        (78, 528, 112, 502, 125, 444),
        (132, 406, 115, 383, 110, 406),
        (101, 453, 61, 469, 31, 450),
        (18, 443, -8, 444, -28, 436),
    )
    for i, m in enumerate([black, bone, black]):
        plate(
            f"pickguard.{i}",
            [
                (x * (1 - 0.008 * i), 555 + (d - 555) * (1 - 0.007 * i))
                for x, d in guard
            ],
            -7 + 0.78 * i,
            -6.21 + 0.78 * i,
            m,
            0.25,
        )
    for j, p in enumerate(
        [
            (-45, 435),
            (-46, 550),
            (-65, 601),
            (-49, 640),
            (43, 642),
            (132, 681),
            (106, 592),
            (89, 553),
            (111, 451),
            (115, 403),
            (36, 458),
        ]
    ):
        screw("guard.screw." + str(j), *p, -4.55)
    for i, d in enumerate([485, 546, 604]):

        def pos(x):
            return d + (x * 0.173 if i == 2 else 0)

        name = f"pickup.{i}"
        path = [(x - 26, pos(x - 26) + y) for x, y in circle(0, 0, 9.6, 66)[16:50]] + [
            (x + 26, pos(x + 26) + y)
            for x, y in circle(0, 0, 9.6, 66)[49:] + circle(0, 0, 9.6, 66)[:17]
        ]
        plate(name, path, -4.8, 0.37, ivory, 0.93)
        for j in range(6):
            x = 10.3 * (j - 2.5)
            cyl(name + ".socket." + str(j), (x, pos(x), 0.31), 2.96, 0.4, black, 0.07)
            cyl(
                name + ".pole." + str(j),
                (x, pos(x), 0.8),
                2.52,
                0.89 + 0.18 * (j % 3),
                steel,
                0.21,
            )
        for j in (-38.5, 38.5):
            screw(name + ".set." + str(j), j, pos(j), -4.12, 2.54)
    joint(
        box("bridge", (0, 654, -4.67), (80, 45, 4.66), chrome, 1.85),
        [1, 0, 0],
        -5,
        5,
        "degrees",
        [f"saddle.{i}" for i in range(1, 7)],
    )
    box("bridge.lip", (0, 674, -0.82), (78, 3, 5.7), steel, 0.62)
    for j in (-30, 30):
        cyl(f"mount.{j}", (j, 636, -1.86), 4.28, 2.78, steel, 0.78)
        screw(f"mount.screw.{j}", j, 636, -0.32, 3.36)
    for i, p in enumerate(paths):
        x, z, d = p["saddle"]
        g = p["radius"]
        k = str(p["string"])
        joint(
            box(
                "saddle." + k,
                (x, d - 1.3, (z - g - 2.56) / 2),
                (9.88, 16.8, z - g + 2.56),
                chrome,
                0.78,
            ),
            [0, 0, 1],
            -2,
            2,
            "mm",
            ["string." + k],
        )
        box(
            "guide." + k, (x, d + 4.2, z - g + 0.028), (2.67, 5.45, 0.12), carbon, 0.059
        )
        rod(
            "tail." + k,
            (x, d, z),
            (x, d + 5, z - g + 0.13),
            g,
            wrap if i < 3 else string,
        )
        for j in [-3.26, 3.26]:
            cyl(
                "height." + k + "." + str(j),
                (x + j, d - 5, z - g),
                1.3,
                0.73,
                steel,
                0.17,
            )
            cyl(
                "hex." + k + "." + str(j),
                (x + j, d - 5, z - g + 0.38),
                0.69,
                0.08,
                carbon,
                0.024,
            )
        rod("bolt." + k, (x, d + 7, -0.4), (x, 677, -0.4), 1.27, steel)
        for j in range(7):
            cyl(
                f"spring.{k}.{j}",
                (x, 662 + j * 1.47, -0.4),
                2.22,
                0.97,
                chrome,
                0.41,
                (pi / 2, 0, 0),
            )
    for j, (x, d) in enumerate([(51, 612), (94, 636), (119, 664)]):
        k = ["volume", "tone.1", "tone.2"][j]
        knob = cyl(k, (x, d, -2.3), 13.46, 4.8, ivory, 1.86)
        joint(knob, [0, 1, 0], -136, 136, "degrees", [])
        cyl(k + ".grip", (x, d, 4.26), 8.84, 11, ivory, 1.2)
        ring(k + ".gold", x, d, 9.72, 6.54, 0.37, gilt, 0.14, 62)
        for i in range(11):
            t = (i - 5) * 0.48
            code = k + ".dial." + str(i)
            stamp = B.data.curves.new(code, "FONT")
            stamp.body = str(i)
            stamp.size = 0.0032
            stamp.align_x = "CENTER"
            stamp.align_y = "CENTER"
            stamp.extrude = 0.000016
            o = B.data.objects.new(code, stamp)
            B.context.collection.objects.link(o)
            o.location = v(x + 10.83 * sin(t), d - 10.83 * cos(t), 0.121)
            o.rotation_euler.z = -t
            B.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            B.context.view_layer.objects.active = o
            B.ops.object.convert(target="MESH")
            add(B.context.object, code, gilt)
        for i in range(32):
            t = i * pi / 16
            o = box(
                k + ".flute." + str(i),
                (8.84 * cos(t) + x, d + 8.84 * sin(t), 4.7),
                (0.43, 0.53, 7),
                ivory,
                0.18,
            )
            o.rotation_euler.z = -t
        # Stamped control legend. Keep the label as a mesh in the handoff.
        font = B.data.curves.new(k + ".lettering", "FONT")
        font.body = "VOLUME" if j == 0 else "TONE"
        font.align_x = "CENTER"
        font.align_y = "CENTER"
        font.size = 0.00321
        font.extrude = 0.000021
        label = B.data.objects.new(k + ".stamp", font)
        B.context.collection.objects.link(label)
        label.location = v(x, d, 9.82)
        B.ops.object.select_all(action="DESELECT")
        label.select_set(True)
        B.context.view_layer.objects.active = label
        B.ops.object.convert(target="MESH")
        add(B.context.object, k + ".stamp", gilt)
        box(k + ".indicator", (x, d - 5, 9.87), (0.81, 3, 0.33), gilt, 0.15)
    rod("switch.track", (92, 543, -4.78), (60, 593, -4.78), 1.41, carbon)
    rod("lever", (76, 568, -5), (76, 559, 20), 1.47, steel)
    joint(
        cyl("selector", (76, 558, 22), 3.67, 11, ivory, 2.67, (-0.33, 0, 0)),
        [1, 0, 0],
        -17,
        17,
        "degrees",
        [],
    )
    for i, (x, d) in enumerate([(95, 539), (58, 596)]):
        screw(f"selector.lock.{i}", x, d, -4.26)
    # Arched whammy bar and elliptical chrome jack plate.
    arm = [(33, 666, 0), (33, 666, 20), (38, 661, 24), (73, 607, 24), (88, 574, 22)]
    for j in range(4):
        rod(f"arm.{j}", arm[j], arm[j + 1], 2.33, chrome, 24)
    cyl("arm.socket", (33, 666, -0.36), 4.8, 3.69, steel, 1)
    rod("arm.grip", (86, 578, 22), (100, 542, 21), 4.49, ivory, 28)

    # Park the arm past the bridge, outside the picking hand's sweep.
    # Blender -Y points toward the bridge, so a negative Z rotation moves
    # the grip in the positive length direction of the SDK.
    from mathutils import Quaternion
    pivot = v(33, 666, 0)
    turn = Quaternion((0, 0, 1), -1.86)
    for name in ("arm.1", "arm.2", "arm.3", "arm.grip"):
        piece = B.data.objects[name]
        piece.location = pivot + turn @ (piece.location - pivot)
        piece.rotation_euler = (turn @ piece.rotation_euler.to_quaternion()).to_euler()
        parts[name]["pivot"] = [round(q * 1000, 6) for q in
                                (piece.location.x, piece.location.z, -piece.location.y)]
    path = [
        (88 + 33 * x - 8 * y, 709 + 26 * x + 12 * y) for x, y in circle(0, 0, 1, 70)
    ]
    plate("jack", path, -7, -4.21, chrome, 1.24)
    path = [(88 + 22 * x - 6 * y, 709 + 17 * x + 9 * y) for x, y in circle(0, 0, 1, 58)]
    plate("jack.well", path, -4.42, -3.95, steel, 0.194)
    for j in [-1, 1]:
        screw("jack.lock." + str(j), 88 + j * 27, 709 + j * 21, -3.8)
    cyl("jack.collar", (82, 705, -3.1), 8.51, 2.97, chrome, 1.23)
    cyl("jack.port", (82, 705, -1.58), 4.57, 0.49, black, 0.16)
