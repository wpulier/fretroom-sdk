"""Prepare isolated attacks for the shared player. See authoring/README.md for sources."""

import argparse
import io
import json
import subprocess
import wave
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from electric import OPEN, OUT, RATE, cents, response, through

parser = argparse.ArgumentParser()
parser.add_argument("steel", type=Path, help="Meta Steel Guitar OGG archive")
parser.add_argument("clean", type=Path, help="EGFxSet Clean folder with Neck/*.wav")
parser.add_argument("--out", type=Path, default=Path("public/audio"))
args = parser.parse_args()
index = json.loads((args.out / "index.json").read_text())
steel = zipfile.ZipFile(args.steel)


def prepare(job):
    kind, string, fret, layer, source = job
    midi = OPEN[string] + fret
    data = (
        steel.read(source) if kind == "acoustic" else (args.clean / source).read_bytes()
    )
    if kind == "electric":
        # Repack complete PCM frames only. A source WAV includes a pad byte in its data count.
        output = io.BytesIO()
        with wave.open(io.BytesIO(data)) as wav, wave.open(output, "wb") as clean:
            clean.setparams(wav.getparams())
            clean.writeframes(wav.readframes(wav.getnframes()))
        data = output.getvalue()
    decoded = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            "pipe:0",
            "-ac",
            "1",
            "-ar",
            str(RATE),
            "-f",
            "f32le",
            "-",
        ],
        input=data,
        stdout=subprocess.PIPE,
        check=True,
    )
    x = np.frombuffer(decoded.stdout, dtype="<f4").astype(float)
    first = np.argmax(abs(x) > 0.08 * np.max(abs(x)))
    strike = np.argmax(abs(x) > 0.15 * np.max(abs(x)))
    start = max(0, first - 72, strike - 240)
    x = x[start : start + int(4.8 * RATE)]
    hz = 440 * 2 ** ((midi - 69) / 12)
    off = cents(x, hz)
    # Remove DC and low frequency handling noise. No amplifier, cabinet or compression.
    x = through(x, response([(20, -50), (0.52 * hz, -30), (0.88 * hz, 0), (18000, 0)]))
    x *= min(0.86 / np.max(abs(x)), 0.11 / np.sqrt(np.mean(x[: RATE // 3] ** 2)))
    x[:32] *= np.linspace(0, 1, 32)
    x[-12000:] *= np.linspace(1, 0, 12000) ** 2
    name = f"{kind}-{string}-{fret}-{layer}.mp3"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "f32le",
            "-ar",
            str(RATE),
            "-ac",
            "1",
            "-i",
            "pipe:0",
            "-ar",
            str(OUT),
            "-b:a",
            "80k",
            "-y",
            str(args.out / name),
        ],
        input=x.astype("<f4").tobytes(),
        check=True,
    )
    semis = round(off / 100)
    return (
        kind,
        string,
        fret,
        layer,
        dict(
            file=name,
            source=source,
            midi=midi,
            sourceMidi=midi + semis,
            cents=round(off - semis * 100, 1),
            trim=round(start / RATE, 5),
        ),
    )


def jobs():
    for s in range(1, 7):
        for f in range(16):
            src = index[f"acoustic:{s}:{f}"]["source"]
            for n, layer in [(1, "soft"), (3, "hard")]:
                yield "acoustic", s, f, layer, src.replace("Vel02", f"Vel0{n}")
        for f in range(23):
            yield "electric", s, f, "pickup", f"Neck/{s}-{f}.wav"


with ThreadPoolExecutor(3) as pool:
    for kind, s, f, layer, sample in pool.map(prepare, jobs()):
        base = index[f"{kind}:{s}:{min(15, f)}"]
        key = layer if f <= 15 else layer + str(f)
        base.setdefault("layers", {})[key] = sample
        if sample["sourceMidi"] != sample["midi"] or abs(sample["cents"]) > 25:
            print(
                sample["file"], sample["sourceMidi"] - sample["midi"], sample["cents"]
            )
(args.out / "index.json").write_text(json.dumps(index, indent=1) + "\n")
