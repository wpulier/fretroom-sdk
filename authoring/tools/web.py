"""Spans the web of the thumb and writes src/hands/web-shape.ts.

    python authoring/tools/web.py

From the root of the repository. The sheet of skin between the thumb and the index is
the one with the least bending over 28 mm around the notch at the root of the thumb.
Its rim is held where it lies, its edge is drawn out a little, and one shape on the
straight hand has to serve a bare hand and a hand with a pick at once. Run it again
after hand.bin has changed: the table counts places of the cage.
"""
import base64
from pathlib import Path
import subprocess
import tempfile

import numpy as np
import scipy.sparse as sparse
from scipy.sparse.linalg import spsolve

NOTCH = np.array([-24.0, -36.0, -28.0])  # millimetres on the straight hand
REACH, RIM = 28.0, 6.0
EDGE, OUT = np.array([-26.5, -37.0, -33.5]), np.array([0.93, 0.1, 0.35])
PULL, WIDE = 0.012, 8.0
KEEP, HOLD = 0.002, 4.0
# The back of the thumb around its middle joint. Smoothed all the way it is a wedge without
# a knuckle, and left alone the bone is a knob with a dip on either side.
BACK, AROUND, BONE, SMOOTH = np.array([-53.0, -42.0, -26.5]), 30.0, 0.001, 0.8

node = ["node", "--no-warnings", "--experimental-strip-types", "authoring/tools/web.mjs"]
with tempfile.TemporaryDirectory() as folder:
    subprocess.run([*node, folder], check=True)
    read = lambda name: np.fromfile(Path(folder) / name, "<f4").astype(float)
    rest, sides = read("rest").reshape(-1, 3), read("index").reshape(-1, 3).astype(int)
    poses = {
        name: (read(name).reshape(-1, 3), read(name + "-turn").reshape(-1, 3, 3))
        for name in ("bass", "treble", "motor")
    }
n = len(rest)

# How far each place lies from the middle of its neighbours, by the angles of the skin.
rows, cols, shares = [], [], []
for a, b, c in ((0, 1, 2), (1, 2, 0), (2, 0, 1)):
    a, b, c = sides[:, a], sides[:, b], sides[:, c]
    u, v = rest[a] - rest[c], rest[b] - rest[c]
    flat = (u * v).sum(1) / (np.linalg.norm(np.cross(u, v), axis=1) + 1e-9)
    rows += [a, b]
    cols += [b, a]
    shares += [np.clip(flat, 0.05, 8) / 2] * 2
near = sparse.coo_matrix(
    (np.concatenate(shares), (np.concatenate(rows), np.concatenate(cols))), (n, n)
).tocsr()
total = np.maximum(np.asarray(near.sum(1)).ravel(), 1e-9)
bend = sparse.diags(1 / total) @ near - sparse.eye(n)

def smoothest(middle, reach, names, keep, pull):
    """The move on the straight hand with the least bending within reach of a point."""
    gap = np.linalg.norm(rest - middle, axis=1)
    free = np.where(gap < reach)[0]
    pick = sparse.coo_matrix((np.ones(len(free)), (free, np.arange(len(free)))), (n, len(free)))
    held = keep + HOLD * np.clip((gap[free] - (reach - RIM)) / RIM, 0, 1) ** 3
    left = sparse.diags(np.repeat(held, 3)).tocsr()
    drawn = pull * np.exp(-((np.linalg.norm(rest[free] - EDGE, axis=1) / WIDE) ** 2))
    right = (drawn[:, None] * OUT).ravel()
    for place, turn in (poses[name] for name in names):
        move = sparse.kron(bend @ pick, sparse.eye(3)) @ sparse.block_diag([sparse.csr_matrix(t) for t in turn[free]])
        left = left + move.T @ move
        right -= move.T @ (bend @ place).ravel()
    shape = np.zeros((n, 3))
    shape[free] = spsolve(left.tocsc(), right).reshape(-1, 3)
    return shape


def table(shape):
    far = np.linalg.norm(shape, axis=1)
    at = np.where(far > 0.02)[0]
    print(f"{len(at)} places move, up to {far.max():.2f} mm")
    return base64.b64encode(at.astype("<u2").tobytes() + np.round(shape[at] * 1000).astype("<i2").tobytes()).decode()


web = smoothest(NOTCH, REACH, ("bass", "treble", "motor"), KEEP, PULL)
# The web is there already when the back of the thumb is smoothed.
poses = {k: (place + np.einsum("vij,vj->vi", turn, web), turn) for k, (place, turn) in poses.items()}
back = SMOOTH * smoothest(BACK, AROUND, ("bass", "treble"), BONE, 0)
Path("src/hands/web-shape.ts").write_text(
    "// Written by authoring/tools/web.py: which places of the cage the web of the thumb\n"
    "// moves, then how far on the straight hand, in thousandths of a millimetre. The same\n"
    "// for the back of the thumb.\n"
    f"export const webShape =\n  '{table(web)}'\n"
    f"export const backShape =\n  '{table(back)}'\n"
)
