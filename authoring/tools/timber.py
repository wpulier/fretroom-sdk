"""Bookmatched sapele, dark bridge stock, maple veneer and tortoiseshell for the model."""

import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from PIL import Image
from grain import blank

rng = np.random.default_rng(68311)


def save(name, channels):
    Image.fromarray(np.clip(channels, 0, 255).astype("uint8")).save(
        "art/" + name + ".jpg", quality=93, subsampling=0
    )


H, W = 2560, 2048
y, x = np.mgrid[:H, :W].astype("f")


def noise(n, m, x=x, y=y):
    return map_coordinates(
        rng.standard_normal((n + 2, m + 2), dtype="f"),
        [y * (n / H), x * (m / W)],
        order=1,
        mode="reflect",
    )


blank("sapele", "sapele", 405, 526, 2048, 2688, 553, book=True)
blank("sides", "sapele", 113, 742, 544, 3072, 112)
blank("veneer", "maple", 94, 201, 448, 1024, 243)
blank("jacaranda", "rose", 62, 182, 352, 1088, 678)
red = (
    noise(39, 41)
    + noise(80, 91) * 0.69
    + noise(206, 205) * 0.58
    + noise(428, 475) * 0.44
    + noise(1172, 1204) * 0.3
)
save(
    "shell",
    (
        np.array([37, 18, 14])
        + np.clip(red - 0.16, 0, 4)[..., None] * np.array([45, 18, 5])
    )[::2, ::2],
)
