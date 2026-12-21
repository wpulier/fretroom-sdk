"""Fingerboard and carved neck stock for both instruments."""

from grain import blank, spec

for name, board in spec.items():
    wood = "rose" if name == "acoustic" else "maple"
    length = board["scale"] * (1 - 2 ** (-board["frets"] / 12)) + 9
    blank(
        name, wood, 74, length, 768, 5120, 229 if wood == "rose" else 228, board=board
    )
    blank(
        "neck-" + name,
        "sapele" if wood == "rose" else "maple",
        77,
        length,
        384,
        2048,
        610 if wood == "rose" else 228,
    )
