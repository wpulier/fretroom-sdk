"""Validate the package before it can be promoted to the public output."""
import hashlib
import json
import re
import struct
import sys
import tarfile
import zipfile
from pathlib import Path


SITE = "https://wpulier.github.io/fretroom-sdk/"
FOLDER = "Fretroom-lessons/"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def files(root):
    paths = {}
    for f in root.rglob("*"):
        require(not f.is_symlink(), f"Symlink in release: {f}")
        if f.is_file():
            paths[f.relative_to(root).as_posix()] = f
    return paths


def check_models(sdk):
    for kind in ("acoustic", "electric"):
        for variant in ("", "-studio"):
            name = f"{kind}{variant}.glb"
            data = (sdk / "models" / name).read_bytes()
            magic, version, size, length, first = struct.unpack_from("<5I", data)
            require((magic, version, size, first) == (0x46546C67, 2, len(data), 0x4E4F534A), name)
            doc = json.loads(data[20:20+length])
            require(doc["meshes"] and doc["images"] and doc["buffers"], name)
            require(all("uri" not in item for item in doc["buffers"] + doc["images"]),
                    f"External resource in {name}")
            require(set(doc.get("extensionsUsed", [])) <= {"KHR_materials_clearcoat"}, name)
    bank = json.loads((sdk / "audio/index.json").read_text())
    for sample in [item for base in bank.values() for item in [base,*base.get("layers",{}).values()]]:
        name = sample["file"]
        require(re.fullmatch(r"(?:acoustic|electric)-[1-6]-[0-9]+(?:-(?:pickup|middle|bridge|soft|medium|hard))?\.mp3", name), name)
        require((sdk / "audio" / name).is_file(), "Missing sample")


def check_manifest(manifest):
    forbidden = {"scripts", "bin", "dependencies", "devDependencies",
                 "optionalDependencies", "peerDependencies", "bundledDependencies", "gypfile"}
    require(not forbidden.intersection(manifest), "Unexpected executable or dependency in SDK")
    require(manifest["name"] == "@fretroom/guitar" and manifest["main"] == "./guitar.js",
            "Unexpected package entry")
    require(re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"]), "Unexpected version")


def check_package(archive, source):
    seen = set()
    with tarfile.open(archive, "r:gz") as tar:
        for item in tar:
            name = item.name.removeprefix("package/")
            require(item.name == "package/"+name and item.isfile() and not item.mode & 0o111, item.name)
            require(name in source and name not in seen, name)
            require(item.size == source[name].stat().st_size, name)
            require(tar.extractfile(item).read() == source[name].read_bytes(), name)
            seen.add(name)
    require(seen == set(source), "Incomplete package")


def page_files(out):
    """The Playground as the site has it, without what only the site needs."""
    page = (out / "playground.html").read_text("utf-8")
    docs = 'href="guide.html"'
    require(page.count(docs) == 1, "The page has one link to the Docs")
    page = page.replace(docs, f'href="{SITE}guide.html"')
    items = {"index.html": page.encode(), "format.json": (out / "format.json").read_bytes()}
    # Every script that the page loads, and those that they load.
    waiting = re.findall(r'(?:href|src)="(?:\./)?([\w-]+\.(?:css|js))', page)
    while waiting:
        name = waiting.pop()
        if name in items:
            continue
        items[name] = (out / name).read_bytes()
        if name.endswith(".js"):
            code = items[name].decode()
            waiting += re.findall(r"""(?:from|import|URL\()\s*\(?'\./([\w-]+\.js)""", code)
    return items


def folder_files(out, source):
    """What somebody unpacks: the page, what starts it, and the guitar."""
    items = {"sdk/"+key: path.read_bytes() for key, path in source.items()}
    items.update(page_files(out))
    items["reader-licenses.txt"] = (out / "reader-licenses.txt").read_bytes()
    for key in ("start.py", "control.py", "check.py", "README.md", "lessons/README.md",
                "example/index.html", "example/app.js"):
        path = Path("starter") / key
        require(path.is_file() and not path.is_symlink(), key)
        items[key] = path.read_bytes()
    return items


def build_zip(target, items):
    with zipfile.ZipFile(target, "w") as archive:
        for key, data in sorted(items.items()):
            entry = zipfile.ZipInfo(FOLDER+key, (2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=zipfile.ZIP_STORED)


def check_zip(target, items):
    with zipfile.ZipFile(target) as archive:
        require(len(archive.infolist()) == len(items), "Unexpected ZIP size")
        for key, data in items.items():
            meta = archive.getinfo(FOLDER+key)
            require(meta.external_attr >> 16 == 0o100644, key)
            require(archive.read(meta) == data, key)


def main(out, build):
    sdk = out / "sdk"
    manifest = json.loads((sdk / "package.json").read_text())
    check_manifest(manifest)
    check_models(sdk)
    source = files(sdk)
    downloads = out / "downloads"
    version = manifest["version"]
    archive = downloads / f"fretroom-guitar-{version}.tgz"
    folder = downloads / f"fretroom-lessons-{version}.zip"
    check_package(archive, source)
    items = folder_files(out, source)
    if build:
        build_zip(folder, items)
    check_zip(folder, items)
    checks = "".join(f"{digest(f)}  {f.name}\n" for f in (archive, folder))
    # Where the page on the site finds the folder, for the text that somebody copies.
    space = out / "space.json"
    offer = {"files": False, "version": version, "zip": "downloads/"+folder.name,
             "sha256": digest(folder)}
    if build:
        space.write_text(json.dumps(offer))
    require(json.loads(space.read_text()) == offer, "The page offers another folder")
    checksums = downloads / "SHA256SUMS"
    if build:
        checksums.write_text(checks)
    require(checksums.read_text() == checks, "Integrity mismatch")
    print("Verified models, recordings, install metadata and both archives.")


if __name__ == "__main__":
    main(Path(sys.argv[1]), "--build" in sys.argv)
