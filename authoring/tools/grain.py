"""Bake surface slices of a warped timber blank at millimetre scale.

The growth field and the longitudinal derivative used for fiber direction
are evaluated together. +v on the exported GLB follows the long fibers.
R/B of the packed roughness map store signed slopes, never display color.
"""

import json
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from PIL import Image

ART = Path(__file__).resolve().parents[1] / "art"
spec = json.loads((ART / "spec.json").read_text())


def save(name, array, quality):
    Image.fromarray(np.clip(array, 0, 255).astype("uint8")).save(
        ART / (name + ".jpg"), quality=quality, subsampling=0
    )


def blank(name, stock, width, length, w, h, seed, board=None, book=False):
    rng = np.random.default_rng(seed)
    dx, dy = width / w, length / h
    y, x = np.mgrid[:h, :w].astype("f")
    y = (y + 0.5) * dy
    x = (x + 0.5) * dx - width / 2
    # Follow the board across its rolled edges. The UV margin is the drop to
    # the bottom of the board. Thin the curve where it meets the face.
    depth = np.zeros_like(x)
    if board:
        half = (
            board["width"][0]
            + np.diff(board["width"])[0].item() * y / (board["scale"] * 0.5)
        ) * 0.5
        depth = np.maximum(np.abs(x) - half, 0)
        x = np.clip(x, -half, half)
        depth += x * x / (2 * board["radius"])
    maple = stock == "maple"
    rose = stock == "rose"
    sapele = stock == "sapele"

    # A single continuous random field per scale. Coordinates are lengths,
    # independent of bake resolution. The border keeps cut fibers from mirroring.
    def field(a, b, X=None, Y=None):
        wx = width * 0.5 + 32
        X = x if X is None else X
        Y = y if Y is None else Y
        grid = rng.standard_normal(
            (int((length + 48) / b) + 4, int(2 * wx / a) + 4), dtype="f"
        )
        return map_coordinates(
            grid,
            [(Y + 24) / b, (X + wx) / a],
            mode="reflect",
            order=3 if a > 1 and b > 1 else 1,
        )

    # Adjacent cuts flip at the glue line. Match major figure but let individual
    # vessels change through the thickness of the saw cut.
    face = np.abs(x) if book else x
    hand = np.sign(x) if book else 1
    section = depth + (0.46 * hand if book else 0)
    sweep = field(17, 93, face) * 0.92 + field(6.5, 27, face) * 0.15
    lean = 0.041 if rose else -0.014 if maple else 0.018
    spine = face + lean * y + sweep
    # Corrugation of the fiber bundles beneath the plane of the cut.
    if maple:
        phase = (
            y * 0.348
            + 0.047 * face
            + field(24, 36, face) * 1.65
            + field(10, 11, face) * 0.29
        )
        figure = np.sin(phase) * 0.30 + np.sin(phase * 1.64 + 0.4) * 0.086
        figure *= np.clip(0.73 + 0.34 * field(17, 47, face), 0.18, 1.46)
        figure += 0.52 * field(9, 70, spine)
    elif sapele:
        # Alternating interlocked growth of ribbon mahogany.
        ribbon = gaussian_filter(
            field(8, 205, spine) + 0.37 * field(2.3, 102, spine), (3, 2)
        )
        figure = np.sin((y * 0.025 + field(21, 140, spine) * 0.91)) * ribbon * 3.14
        figure += 0.23 * field(3.2, 24, spine)
    else:
        figure = 0.77 * field(6, 58, spine) + 0.26 * field(2.6, 17, spine)
    # Slope of a bundle at a constant material coordinate. The derivatives
    # deliberately exclude the shape of the fretboard bevel itself.
    lateral = -np.gradient(spine, dy, axis=0) * hand
    tilt = np.gradient(figure, dy, axis=0) * hand
    if sapele:
        tilt += ribbon * 0.088 * hand
    radial = section + figure
    u = spine + radial * (0.44 if maple else 0.27)
    u += (
        radial * radial / 260
        + 0.032 * field(1.1, 4.8, spine)
        + 0.019 * field(0.43, 1.23, spine)
    )
    # Irregular ray flecks, latewood, longitudinal streaks, broken vessel ends.
    spacing = 2.45 if maple else 1.85 if rose else 3.23
    t = u / spacing + 0.27 * field(8.3, 156, u)
    band = np.exp(-(((t - np.round(t)) / 0.132) ** 2))
    ribbons = field(3.7, 109, u) + 0.39 * field(1.48, 47, u)
    thread = field(0.206, 18, u) * 0.66 + field(0.086, 5.7, u) * 0.65
    vessels = field(0.157 if rose else 0.129, 2.6 if rose else 1.64, u)
    gate = np.clip(0.71 + 0.36 * field(1.26, 18, u), 0.24, 1)
    pits = np.clip((vessels + 0.34 * field(0.106, 0.42, u) - 0.85) * 2.26, 0, 1) * gate
    traces = field(0.13, 0.98, u) + 0.43 * field(0.08, 0.38, u)
    rays = field(0.93, 0.14, u, y + u * 0.063 + field(4, 17, u) * 0.53)
    dust = rng.standard_normal((h, w), dtype="f")
    if maple:
        # Fine-pored, slightly amber sealed maple. Keep its surface much
        # smoother than the underlying curling and medullary rays.
        base = (236, 176, 103)
        paper = field(5.5, 22, u) * 3.4 + field(1.5, 4.1, u) * 1.91
        value = (
            paper
            + ribbons * 4.5
            - thread * 2.7
            - band * 6.3
            - pits * 13
            + traces * 3.3
            + rays * 6.2
            + dust * 3.1
        )
        height = thread * 0.0016 - pits * 0.004 + rays * 0.0008 + dust * 0.00063
        rough = 0.395 + 0.042 * field(5, 21, u) + 0.027 * thread + 0.04 * pits
        dyes = (0.62, 1, 0.91)
    elif rose:
        base = (99, 72, 53) if board else (75, 48, 33)
        value = (
            ribbons * 11
            + thread * 12
            + traces * 6
            + field(0.58, 63, u) * 7
            - band * 9
            - pits * 61
            + rays * 3.7
            + dust * 3.4
        )
        height = (
            thread * 0.0038
            - pits * 0.039
            + traces * 0.0024
            + rays * 0.0008
            + dust * 0.00091
        )
        rough = 0.483 + thread * 0.043 + field(2.9, 17, u) * 0.032 + pits * 0.29
        dyes = (1, 0.86, 0.69)
    else:
        base = (147, 75, 40) if book else (134, 62, 31)
        value = (
            ribbons * 9.1
            + thread * 10
            + traces * 7
            + field(0.72, 64, u) * 6
            - band * 7
            - pits * 49
            + rays * 5.1
            + dust * 4.4
        )
        height = thread * 0.0082 - pits * 0.062 + traces * 0.0054 + dust * 0.0014
        rough = 0.437 + 0.029 * field(4, 63, u) + thread * 0.052 + pits * 0.24
        dyes = (1, 0.72, 0.47)
    rgb = np.array(base, dtype="f") + value[..., None] * np.array(dyes, dtype="f")
    save(name + "-wood", rgb, 95)
    # Baking the slope in millimetres avoids more relief simply from
    # increasing the texture resolution. Blender uses +V towards the nut.
    hy, hx = np.gradient(gaussian_filter(height, 0.5), dy, dx)
    normal = np.stack([-hx, hy, np.ones_like(hx)], axis=-1)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    save(name + "-bump", normal * 127 + 128, 94)
    # Red and blue are spare in a dielectric metallic-roughness texture.
    # G remains usable in Blender, B is suppressed by metallicFactor=0.
    packed = np.stack(
        [
            128 + gaussian_filter(tilt, (1.6, 1.1)) * 393,
            255 * np.clip(rough, 0.23, 0.88),
            128 + gaussian_filter(lateral, (1.1, 1.1)) * 593,
        ],
        axis=-1,
    )
    save(name + "-rough", packed, 93)
    print(
        name,
        "slope/rms",
        round(float(tilt.std()), 4),
        "RGB",
        np.round(rgb.mean((0, 1)), 1),
        flush=True,
    )
