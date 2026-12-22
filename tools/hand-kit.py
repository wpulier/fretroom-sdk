"""Build the Blender release asset independently of the web deployment."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo
from hashlib import sha256
import json

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "sdk-manifest.json").read_text())["version"]
filename = f"fretroom-hands-{version}"
output = root / "test-results" / "releases"
output.mkdir(parents=True, exist_ok=True)
files = [
    "authoring/art/picking-hand.blend",
    "authoring/art/fretting-hand.blend",
    "authoring/art/player-electric.blend",
    "authoring/art/player-acoustic.blend",
    "authoring/art/hand/hand-cc0.txt",
    "authoring/art/spec.json",
    "authoring/tools/model.py",
    "authoring/tools/export_hands.py",
    "authoring/tools/player.py",
    "authoring/tools/player.mjs",
    "authoring/HANDS.md",
    "ASSETS.md",
    "LICENSE",
    "src/hands/README.md",
    "src/hands/assets/sources.json",
    "public/credits/index.html",
]
files += [f"authoring/previews/{guitar}-{view}.jpg"
          for guitar in ("acoustic", "electric") for view in ("pick", "fret", "thumb")]
archive = output / (filename + ".zip")
with ZipFile(archive, "w") as kit:
    def add(name, data):
        info = ZipInfo(filename + "/" + name)
        info.external_attr = 0o100644 << 16
        kit.writestr(info, data)

    add("START-HERE.txt", (
        f"Fretroom {version} | Blender 4.5 LTS\n\n"
        "Open authoring/art/picking-hand.blend or fretting-hand.blend to edit.\n"
        "Open either player scene to see the hands on a guitar.\n"
        "See authoring/HANDS.md for controls and authoring/previews for the SDK renders.\n"
        "This is an offline art kit. Use the full SDK checkout for browser builds,\n"
        "scripts and links to runtime code. Copy your saved masters into authoring/art/.\n"
        f"https://github.com/wpulier/fretroom-sdk/tree/v{version}\n"
        "See ASSETS.md for attribution and third-party rights.\n").encode())
    for name in sorted(files):
        path = root / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(name)
        add(name, path.read_bytes())
with ZipFile(archive) as kit:
    if kit.testzip() is not None:
        raise ValueError("Corrupt Blender archive")
print(sha256(archive.read_bytes()).hexdigest(), archive.name)
