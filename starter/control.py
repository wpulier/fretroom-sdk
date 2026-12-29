"""Loopback bridge and stdio tools. Uses only the Python standard library."""
import argparse
import base64
import http.client
import json
import os
from pathlib import Path
import queue
import secrets
import sys
import threading
import time

SCORE = {
    "type": "object",
    "description": "Fretroom MusicInput. Supply only notation. Use kind notes with notes, events or tab with events, textTab or sheet with text, scale with root, chord with chord, progression with chords, or song with named sections containing music. Optional bpm, meter, tuning, capo and style. Notes may give pitch or string and fret, plus finger, player and technique.",
    "properties": {
        "kind": {"enum": ["note", "notes", "events", "tab", "textTab", "sheet",
                          "chord", "progression", "scale", "song"]},
        "text": {"type": "string", "description": "Six-line TAB or a chord sheet such as [C:2] [G:2]."},
        "bpm": {"type": "number"},
        "sections": {"type": "array", "items": {
            "type": "object", "required": ["name", "music"],
            "properties": {"name": {"type": "string"}, "music": {"type": "object"},
                           "repeat": {"type": "integer", "minimum": 1}}}},
        "notes": {"type": "array", "items": {"type": ["object", "string", "number"]}},
        "events": {"type": "array", "items": {"type": "object"}},
        "chords": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["kind"],
}

TOOLS = {
    "save_music": ("Save and open a playable score in one call. Only music is required. The app validates and chooses a title, IDs, fingering and loop sections. Return the saved file, set, pieceId and URL. Music alone fills a selected empty lesson or saves a standalone piece. For a new folder, pass folderName. To append in a folder, pass its set ID. To fill or replace a lesson, pass its set, pieceId and latest rev from list. To save alongside the original, pass set, variationOf (source piece ID) and latest rev.", {
        "music": SCORE, "folderName": "string", "requestId": "string", "title": "string", "set": "string", "pieceId": "string", "variationOf": "string", "rev": "string",
    }),
    "list": ("Find folders and standalone music. Each lesson has a title, source set (folder ID), pieceId and rev. Look for current and empty. When names repeat, confirm the folder before editing.", {}),
    "rename": ("Rename without changing music or playback. Pass name and the folder set ID and rev from list. To rename one lesson instead, use that lesson's set, rev and pieceId.", {
        "set": "string", "rev": "string", "pieceId": "string", "name": "string",
    }),
    "open": ("Open a lesson by its set and pieceId. Use transport to play it.", {"set": "string", "pieceId": "string"}),
    "capabilities": ("List the local guitar's supported music, techniques and controls.", {}),
    "inspect": ("Read the current folder name, lesson, revision and player state. Pass set to inspect a specific folder document.", {"set":"string","lesson": "string", "events": "boolean"}),
    "validate": ("Check a candidate piece or edits without saving or starting playback.", {}),
    "apply": ("Save a piece or edits. Use rev from inspect for an existing set. Use saveAs with a fresh ID to keep the original.", {}),
    "transport": ("Play, pause, seek, stop, loop a whole piece or select a section.", {
        "action": {"enum": ["play", "pause", "seek", "stop"]}, "at": {}, "speed": "number",
        "loop": {}, "section":"string", "phrase": "string", "mode": {"enum": ["perform", "learn", "practice"]}}),
    "direct": ("Change live controls independently. Presets, camera orbit/zoom/target, labels and overlays persist across score edits. Replace clears earlier overrides. Use shot=null to reset.", {"shot": {"type": ["object", "null"]}, "replace":"boolean"}),
    "preview": ("Read the visible guitar frame or up to 10 seconds of audio. Times in ms.", {
        "type": {"enum": ["frame", "audio"]}, "at": {}, "duration": "number"}),
    "undo": ("Undo the last accepted assistant edit, if the set has not changed.", {}),
}

ITEM = {
    "lesson": "string", "name": "string", "rev": "string",
    "item": {"type": "object", "description": "Use id, title, play=music and music (MusicInput). Optional directions and phrases. Example: " +
             '{"id":"study","title":"Study","play":"music","music":{"kind":"scale","root":"C","family":"major"}}'},
    "itemId": "string", "events": "boolean",
    "saveAs": {"type": "object", "description": "Apply edits to a separate copy. Keeps the source.",
               "properties": {"id": {"type": "string"}, "title": {"type": "string"}}, "required": ["id", "title"]},
    "edits": {"type": "array", "items": {"type": "object"}, "description":
              "Replace {directions}, {phrases}, {section,music}, or change {section?,event,patch,occurrence?}. Repeats count from 1. Use {expand:true,section?} first for generated music or textTab."},
}
ITEM.update({"piece": ITEM["item"], "set":"string", "pieceId":"string"})
TOOLS["open_studio"] = ("Return the Fretroom studio link and connection status.", {})
TOOLS["collections"] = ("Manage links in folders. Pass a folder ID in collection and the source lesson set and pieceId to add, remove or reorder its link.", {
    "action": {"enum": ["list", "create", "add", "remove", "up"], "type": "string"},
    "name": "string", "collection": "string", "set": "string", "pieceId": "string"})
TOOLS["apply"][1].update(ITEM)
TOOLS["validate"][1].update(ITEM)


class Bridge:
    """One active tab. Never replay a command into another tab after a disconnect."""

    def __init__(self, folder):
        self.secret = secrets.token_hex(32)
        self.lock = threading.Lock()
        self.client = None
        self.waiting = {}
        path = folder / ".controller"
        temp = folder / (".controller-" + secrets.token_hex(8))
        with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
            f.write(self.secret)
        temp.replace(path)

    def stream(self, handler):
        tab = secrets.token_hex(16)
        commands = queue.Queue(16)
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream")
        handler.send_header("Cache-Control", "no-store")
        handler.end_headers()
        with self.lock:
            self.client = (tab, commands)
        try:
            handler.wfile.write(b": connected\n\n")
            handler.wfile.flush()
            while self.client and self.client[0] == tab:
                try:
                    command = commands.get(timeout=3)
                    if command["id"] not in self.waiting:
                        continue
                    data = json.dumps({**command, "tab": tab})
                    chunk = ("data: " + data + "\n\n").encode()
                except queue.Empty:
                    chunk = b": keepalive\n\n"
                handler.wfile.write(chunk)
                handler.wfile.flush()
            handler.wfile.write(b"event: replaced\ndata: {}\n\n")
            handler.wfile.flush()
        except OSError:
            pass
        finally:
            with self.lock:
                if self.client and self.client[0] == tab:
                    self.client = None

    def send(self, command):
        if not isinstance(command, dict) or not isinstance(command.get("tool"), str) or command["tool"] not in TOOLS:
            return {"ok": False, "error": "Unknown tool"}
        key = secrets.token_hex(16)
        response = queue.Queue(1)
        with self.lock:
            if not self.client:
                return {"ok": False, "error": "Open the local Practice Studio to receive changes."}
            tab, commands = self.client
            if len(self.waiting) >= 16 or commands.full():
                return {"ok": False, "error": "Control queue full"}
            self.waiting[key] = (tab, response)
            commands.put_nowait({"id": key, "command": command, "expires": time.time() + 45})
        try:
            return response.get(timeout=60)
        except queue.Empty:
            return {"ok": False, "error": "No response. Inspect the current revision before retrying."}
        finally:
            with self.lock:
                self.waiting.pop(key, None)

    def complete(self, reply):
        with self.lock:
            waiting = self.waiting.get(reply.get("id"))
            if not waiting or reply.get("tab") != waiting[0] or waiting[1].full():
                return False
            waiting[1].put_nowait(reply["result"])
            return True


def request(folder, tool, args):
    try:
        port = int((folder / ".running").read_text())
        token = (folder / ".controller").read_text().strip()
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=65)
        try:
            conn.request("POST", "/control", json.dumps({"tool": tool, "args": args}),
                         {"Authorization": "Bearer " + token, "Content-Type": "application/json"})
            return json.load(conn.getresponse())
        finally:
            conn.close()
    except (OSError, http.client.HTTPException, ValueError) as e:
        return {"ok": False, "error": "Start the local lesson server and open the page. " + str(e)}


def schemas():
    return [{"name": name, "description": desc,
             "inputSchema": {"type": "object", "properties": {
                 k: {"type": v} if isinstance(v, str) else v for k, v in fields.items()
             }, "additionalProperties": False, **({"required": ["music"]} if name == "save_music" else {"required": ["set", "rev", "name"]} if name == "rename" else {})}}
            for name, (desc, fields) in TOOLS.items()]


def rpc(folder, msg):
    method, params = msg.get("method"), msg.get("params", {})
    if method == "initialize":
        version = params.get("protocolVersion")
        return {"protocolVersion": version if version in ("2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25") else "2025-06-18",
                "capabilities": {"tools": {}}, "serverInfo": {"name": "fretroom", "version": "1.0.0"}}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": schemas()}
    if method == "tools/call":
        result = request(folder, params["name"], params.get("arguments", {}))
        media = result.pop("media", None)
        content = [{"type": "text", "text": json.dumps(result)}]
        if media:
            content.append(media)
        return {"content": content, "isError": not result.get("ok")}
    raise LookupError("Unknown method")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("tool", choices=[*TOOLS, "mcp"])
    parser.add_argument("args", nargs="?", help="JSON arguments, or - for stdin")
    parser.add_argument("--lessons", type=Path, default=Path(__file__).resolve().parent / "lessons")
    parser.add_argument("--output", type=Path, help="save preview to a new file")
    opt = parser.parse_args()
    if opt.tool != "mcp":
        args = json.load(sys.stdin) if opt.args == "-" else json.loads(opt.args or "{}")
        if opt.tool == "save_music" and isinstance(args, dict) and "kind" in args:
            args = {"music": args}
        result = request(opt.lessons, opt.tool, args)
        if opt.output and result.get("media"):
            with opt.output.open("xb") as f:
                f.write(base64.b64decode(result.pop("media")["data"]))
        print(json.dumps(result))
        return 0 if result.get("ok") else 1
    for line in sys.stdin:
        reply = {"jsonrpc": "2.0", "id": None}
        try:
            msg = json.loads(line)
            if "id" not in msg:
                continue
            reply["id"] = msg["id"]
            reply["result"] = rpc(opt.lessons, msg)
        except Exception as e:
            reply["error"] = {"code": -32601 if isinstance(e, LookupError) else -32602, "message": str(e)}
        print(json.dumps(reply), flush=True)


if __name__ == "__main__":
    sys.exit(main())
