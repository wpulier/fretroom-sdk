#!/usr/bin/env python3
"""Fretroom on your own computer. It shows the page and keeps every lesson as a file in
lessons/, where an agent can write one too. It needs Python 3.9 and nothing else.

    python3 start.py            start it, and print its address
    python3 start.py --open     the same, and show it in the browser
    python3 start.py check      what is wrong with the lessons, or with one: check my-lesson
    python3 start.py version    which version this is
"""
import argparse
import http.client
import secrets
import json
import math
import os
import re
import socketserver
import sys
import threading
import time
import unicodedata
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

HOME = Path(__file__).resolve().parent
LARGEST = 1_000_000
# An agent may write back what it has read long ago, so many versions are kept. Of a long
# lesson only as many as fit, but never fewer than the last twenty.
FEWEST, MOST, ROOM = 20, 500, 2_000_000
NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,60}")
ASKED = re.compile(r"/lessons/([^/]+?)(/earlier)?")
# What the page is made of. Nothing else in the folder is anybody's business.
KINDS = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".woff2": "font/woff2",
    ".mp3": "audio/mpeg",
    ".glb": "model/gltf-binary",
    ".hdr": "application/octet-stream",
    ".md": "text/plain; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".ts": "text/plain; charset=utf-8",
}


# ------------------------------------------------------------------ lessons as files


def parse(raw, stem=None):
    """A lesson out of the bytes of a file. A ValueError says what is wrong with it."""

    def number(name):
        raise ValueError(f"{name} is not a number in JSON")

    def finite(text):
        # `1e999` would go out as `Infinity`, and no page can read that.
        return number(text) if math.isinf(float(text)) else float(text)

    if len(raw) > LARGEST:
        raise ValueError("A lesson has at most 1 MB")
    try:
        lesson = json.loads(raw.decode("utf-8-sig"), parse_constant=number, parse_float=finite)
    except UnicodeDecodeError:
        raise ValueError("This is not text in UTF-8") from None
    except RecursionError:
        raise ValueError("There are too many brackets in each other") from None
    if not isinstance(lesson, dict) or not isinstance(lesson.get("items", []), list):
        raise ValueError("A lesson is an object with a list of “items”")
    # A standalone SDK score is already enough to play. Present the same
    # set shape to every consumer and leave the source file untouched on read.
    if stem and "kind" in lesson and "items" not in lesson:
        title = stem.replace("-", " ").strip() or "Music"
        return {"name": title, "items": [
            {"id": "score", "play": "music", "title": title, "music": lesson}
        ]}
    return lesson


def replace(path, raw):
    """Writes a file at once, so that nobody ever reads half of it."""
    part = path.with_name(path.name + ".part")
    part.write_bytes(raw)
    for patience in (0.05, 0.1, 0.2, None):
        try:
            return part.replace(path)
        except PermissionError:
            # On Windows somebody may be reading it.
            if patience is None:
                raise
            time.sleep(patience)


def spare(folder, name):
    """A place in this folder that nothing has taken yet."""
    folder.mkdir(exist_ok=True)
    path, n = folder / name, 2
    while path.exists():
        path, n = folder / f"{Path(name).stem}-{n}{Path(name).suffix}", n + 1
    return path


class Lessons:
    """Every lesson is a file, `<id>.json`. `earlier/` has the last versions of each."""

    def __init__(self, folder):
        self.folder = folder
        # One at a time: two windows may ask for the same lesson.
        self.lock = threading.RLock()
        # The file of each lesson that was looked at last.
        self.seen = {}

    def paths(self):
        """The file of every lesson. One with an odd name gets an id that is none."""
        files = sorted(
            path
            for path in self.folder.glob("*.json")
            if not path.name.startswith(".")
            and path.is_file()
            and path.resolve().parent == self.folder
        )
        found = {path.stem: path for path in files if NAME.fullmatch(path.stem)}
        for path in files:
            if path.stem in found:
                continue
            plain = unicodedata.normalize("NFKD", path.stem).encode("ascii", "ignore")
            name = re.sub(r"[^a-z0-9]+", "-", plain.decode().lower()).strip("-")
            name = name[:50].strip("-") or "lesson"
            key, n = name, 2
            while key in found:
                key, n = f"{name}-{n}", n + 1
            found[key] = path
        return found

    @staticmethod
    def rev(path):
        made = path.stat()
        return f"{made.st_mtime_ns}-{made.st_size}"

    def read(self, key, path):
        """A lesson as the page wants it. One that an agent is still writing is `broken`."""
        made = path.stat()
        born = getattr(made, "st_birthtime", made.st_mtime)
        ours = {"id": key, "rev": self.rev(path), "file": str(path)}
        try:
            lesson = {"created": int(born * 1000), **parse(path.read_bytes(), path.stem), **ours}
            lesson.pop("broken", None)
            return lesson
        except ValueError as fault:
            return {
                **{"created": int(born * 1000), "name": path.stem, "items": []},
                **{**ours, "broken": str(fault)},
            }

    def all(self):
        with self.lock:
            paths = self.paths()
            for old in (self.folder / "earlier").glob("*.json"):
                # Whatever comes next under this name has nothing to do with it. What the
                # lesson was like is with the other deleted ones.
                if old.stem not in paths:
                    self.bury(old)
            for key, path in paths.items():
                rev = self.rev(path)
                if self.seen.get(key) != rev:
                    self.versions(key, path)
                    self.seen[key] = rev
            return [self.read(key, path) for key, path in sorted(paths.items())]

    def versions(self, key, path):
        """The last versions. What the page has not written is by somebody else."""
        try:
            known = json.loads((self.folder / "earlier" / f"{key}.json").read_text("utf-8"))
        except (OSError, ValueError):
            known = []
        now = self.read(key, path)
        if "broken" in now or (known and known[-1]["rev"] == now["rev"]):
            return known
        # The same once more is still by the same.
        same = known and all(known[-1][x] == self.said(now)[x] for x in ("name", "items"))
        return self.add(key, now, known[-1]["by"] if same else "other", known)

    @staticmethod
    def said(lesson):
        return {"name": lesson.get("name"), "items": lesson.get("items", [])}

    def bury(self, old):
        try:
            last = self.said(json.loads(old.read_text("utf-8"))[-1])
            replace(spare(self.folder / "deleted", old.name), json.dumps(last).encode())
        except (ValueError, LookupError):
            pass
        old.unlink()

    def add(self, key, lesson, by, known):
        known = [*known, {"by": by, **self.said(lesson), "rev": lesson["rev"]}][-MOST:]
        room, first = ROOM, len(known)
        while first and (room > 0 or len(known) - first < FEWEST):
            first -= 1
            room -= len(json.dumps(known[first]))
        known = known[first:]
        (self.folder / "earlier").mkdir(exist_ok=True)
        replace(self.folder / "earlier" / f"{key}.json", json.dumps(known).encode())
        return known

    def earlier(self, key):
        with self.lock:
            path = self.paths().get(key)
            return self.versions(key, path) if path else None

    def put(self, key, raw, rev):
        """Keeps a lesson, or gives nothing back when its file is not the one with `rev`."""
        parse(raw)
        with self.lock:
            path, known = self.paths().get(key), []
            if not path and rev is not None:
                return None
            if path:
                known = self.versions(key, path)
                if self.rev(path) != rev or "broken" in self.read(key, path):
                    return None
            place = self.folder / f"{key}.json"
            if path and path != place:
                path.replace(spare(self.folder / "deleted", path.name))
            replace(place, raw)
            now = self.read(key, place)
            self.add(key, now, "page", known)
            return {"rev": now["rev"], "file": now["file"]}

    def remove(self, key):
        with self.lock:
            path = self.paths().get(key)
            if not path:
                return False
            path.replace(spare(self.folder / "deleted", path.name))
            old = self.folder / "earlier" / f"{key}.json"
            if old.exists():
                old.unlink()
            return True


# ----------------------------------------------------------------------- the server


def version(page):
    return json.loads((page / "sdk" / "package.json").read_text("utf-8"))["version"]


class Handler(SimpleHTTPRequestHandler):
    page = lessons = None

    def translate_path(self, path):
        """The file that a path of the page stands for, or one that is not there."""
        nothing = str(self.page / "nothing.html")
        if "\0" in unquote(path):
            return nothing
        full = Path(super().translate_path(path)).resolve()
        if full != self.page and self.page not in full.parents:
            return nothing
        inside = full.relative_to(self.page).parts
        # To many computers Lessons and lessons are the same.
        lessons = str(self.lessons.folder).casefold()
        if f"{full}{os.sep}".casefold().startswith(lessons + os.sep):
            return nothing
        if any(part.startswith(".") for part in inside):
            return nothing
        if full.is_dir() or "sdk" in inside[:1] or full.suffix.lower() in KINDS:
            return str(full)
        return nothing

    def guess_type(self, path):
        return KINDS.get(Path(path).suffix.lower(), "text/plain; charset=utf-8")

    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def answer(self, value, status=200):
        body = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def refuse(self, status, why):
        self.answer({"error": why}, status)

    def ours(self):
        """Only this page, on this computer, may read or change lessons."""
        port = self.server.server_address[1]
        here = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        said = {f"http://{host}" for host in here}
        if self.headers.get("Host") in here and (
            origin in said or (origin is None and self.command in ("GET", "HEAD"))
        ):
            return True
        self.refuse(403, "Not from this page")
        return False

    def asked(self):
        """The lesson that is asked for, and whether it is about its earlier versions."""
        found = ASKED.fullmatch(unquote(urlsplit(self.path).path))
        if found and NAME.fullmatch(found[1]):
            return found[1], bool(found[2])
        return None, False

    def do_GET(self):
        if not self.ours():
            return None
        path = urlsplit(self.path).path
        key, earlier = self.asked()
        try:
            if path == "/control/events":
                if self.headers.get("Sec-Fetch-Site") != "same-origin":
                    return self.refuse(403, "Only a local tab may listen")
                return self.server.bridge.stream(self)
            if path == "/space.json":
                place = {"files": True, "version": version(self.page)}
                return self.answer({**place, "folder": str(self.lessons.folder)})
            if path == "/lessons":
                return self.answer(self.lessons.all())
            if earlier:
                versions = self.lessons.earlier(key)
                if versions is None:
                    return self.refuse(404, "No such lesson")
                return self.answer(versions)
        except OSError as fault:
            # A file can go away while it is read.
            return self.refuse(500, str(fault))
        if path.endswith("/") and not Path(self.translate_path(path)).is_dir():
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if self.ours():
            super().do_HEAD()

    def do_POST(self):
        tab = self.path == "/control/reply"
        if self.path not in ("/control", "/control/reply"):
            return self.refuse(404, "Unknown endpoint")
        bridge = self.server.bridge
        if tab:
            if not self.ours():
                return
        elif ("Origin" in self.headers or
              self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}" or
              not secrets.compare_digest(self.headers.get("Authorization", "").encode(),
                                         ("Bearer " + bridge.secret).encode())):
            return self.refuse(403, "Invalid controller session")
        try:
            raw = self.body(16_000_000 if tab else LARGEST)
            if raw is None:
                return self.refuse(413, "Command too large")
            message = json.loads(raw)
            if tab:
                if not bridge.complete(message):
                    return self.refuse(409, "Expired command")
                return self.answer({})
            if isinstance(message, dict) and message.get("tool") == "open_studio":
                entry = "playground.html" if (self.page / "playground.html").exists() else ""
                return self.answer({"ok": True, "connected": bool(bridge.client),
                                    "url": f"http://127.0.0.1:{self.server.server_port}/{entry}"})
            return self.answer(bridge.send(message))
        except (TypeError, ValueError, KeyError, AttributeError, RecursionError):
            return self.refuse(400, "Invalid command")

    def body(self, limit=LARGEST):
        """What is sent along, or nothing when that is too much."""
        try:
            size = max(0, int(self.headers.get("Content-Length", 0)))
        except ValueError:
            size = 0
        if size <= limit:
            return self.rfile.read(size)
        # Whoever sends hears about it only when all of it is taken.
        while size > 0 and self.rfile.read(min(size, 65536)):
            size -= 65536
        return None

    def do_PUT(self):
        raw = self.body()
        if not self.ours():
            return None
        key, earlier = self.asked()
        if not key or earlier:
            return self.refuse(404, "No such lesson")
        if raw is None:
            return self.refuse(413, "A lesson has at most 1 MB")
        try:
            kept = self.lessons.put(key, raw, self.headers.get("If-Match"))
        except ValueError as fault:
            return self.refuse(400, str(fault))
        except OSError as fault:
            return self.refuse(500, str(fault))
        if kept is None:
            return self.refuse(409, "Somebody else has changed it")
        return self.answer(kept)

    def do_DELETE(self):
        if not self.ours():
            return None
        key, earlier = self.asked()
        if not key or earlier or not self.lessons.remove(key):
            return self.refuse(404, "No such lesson")
        return self.answer({})

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    # On Windows this would let two servers have the same port.
    allow_reuse_address = os.name != "nt"
    # The page asks for many files at once.
    request_queue_size = 128

    def server_bind(self):
        # Without asking the network what this computer is called, which can take long.
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


# ------------------------------------------------------------------------ starting it


def already(lessons):
    """The port where these lessons are shown already."""
    try:
        port = int((lessons / ".running").read_text())
        there = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        there.request("GET", "/space.json")
        return port if json.load(there.getresponse())["folder"] == str(lessons) else None
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        return None


def listen(port, handler):
    for each in range(port, port + 100):
        try:
            return Server(("127.0.0.1", each), handler)
        except OSError:
            continue
    raise SystemExit(f"None of the ports from {port} on is free.")


def double_click():
    """A file that opens this without a terminal, once there is one."""
    if os.name == "nt":
        path = HOME / "Open Fretroom.bat"
        text = '@echo off\r\ncd /d "%~dp0" && py start.py --open\r\n'
    else:
        path = HOME / "Open Fretroom.command"
        text = '#!/bin/sh\ncd "$(dirname "$0")" && exec python3 start.py --open\n'
    if not path.exists():
        path.write_bytes(text.encode())
        path.chmod(0o755)
    return path


def start(options):
    page = options.page.resolve()
    lessons = options.lessons.resolve()
    lessons.mkdir(parents=True, exist_ok=True)
    at = "playground.html" if (page / "playground.html").exists() else ""
    port = already(lessons)
    server = None
    if port is None:
        Handler.page, Handler.lessons = page, Lessons(lessons)
        server = listen(options.port, partial(Handler, directory=str(page)))
        sys.dont_write_bytecode = True
        from control import Bridge
        server.bridge = Bridge(lessons)
        port = server.server_address[1]
        (lessons / ".running").write_text(str(port))
    address = f"http://127.0.0.1:{port}/{at}"
    print(f"Fretroom is open at {address}")
    if page == HOME:
        print(f"Next time, double-click “{double_click().stem}” in {HOME}")
    if server:
        print("Leave this running. Ctrl+C stops it.")
    sys.stdout.flush()
    if options.open:
        webbrowser.open(address)
    if server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


def check(options):
    """Says what is wrong with the lessons, a line for each fault."""
    sys.dont_write_bytecode = True
    from check import Check

    lessons = Lessons(options.lessons.resolve())
    paths = lessons.paths()
    if not paths:
        print(f"There is no lesson yet in {lessons.folder}")
        return 1
    if options.name:
        name = Path(options.name).name
        name = name[:-5] if name.endswith(".json") else name
        paths = {key: path for key, path in paths.items() if name in (key, path.stem)}
        if not paths:
            there = ", ".join(sorted(lessons.paths()))
            print(f"There is no lesson called “{name}”. There are: {there}.")
            return 1
    known = json.loads((options.page.resolve() / "format.json").read_text("utf-8"))
    faults, pieces, directed = [], 0, False
    for key, path in sorted(paths.items()):
        if not NAME.fullmatch(path.stem):
            faults.append(
                f"{path.name}: name the file with small letters, numbers and dashes, "
                f"like {key}.json."
            )
        try:
            lesson = parse(path.read_bytes(), path.stem)
        except json.JSONDecodeError as fault:
            faults.append(
                f"{path.name} is not valid JSON. Line {fault.lineno}, column {fault.colno}: "
                f"{fault.msg}."
            )
            continue
        except ValueError as fault:
            faults.append(f"{path.name}: {fault}.")
            continue
        for fault in Check(known).lesson(lesson):
            piece = fault.startswith("piece ")
            faults.append(f"{path.name}{', ' if piece else ': '}{fault}")
        pieces += len(lesson.get("items", []))
        directed |= any(isinstance(i,dict) and i.get("play")=="music" for i in lesson.get("items", []))
    if faults:
        print("\n".join(faults))
        return 1
    lessons, pieces = (
        f"{n} {thing}{'' if n == 1 else 's'}"
        for n, thing in ((len(paths), "lesson"), (pieces, "piece"))
    )
    if directed:
        print(f"{lessons}, {pieces}. Structure checked. Use control.py validate in the open Playground for playability.")
    else:
        print(f"{lessons}, {pieces}. All fine.")
    return 0


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace")
    ask = argparse.ArgumentParser(description="Fretroom on your own computer.")
    ask.add_argument("do", nargs="?", choices=["check", "version"], help="instead of starting")
    ask.add_argument("name", nargs="?", help="the lesson to check, or all of them")
    ask.add_argument("--open", action="store_true", help="show it in the browser")
    ask.add_argument("--port", type=int, default=5231, help="the first port to try")
    ask.add_argument("--lessons", type=Path, default=HOME / "lessons", help="another folder")
    ask.add_argument("--page", type=Path, default=HOME, help="the page, for work on it")
    options = ask.parse_args()
    if options.do == "version":
        print(version(options.page.resolve()))
    elif options.do == "check":
        sys.exit(check(options))
    else:
        start(options)


if __name__ == "__main__":
    main()
