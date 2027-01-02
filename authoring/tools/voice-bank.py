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
selection = parser.add_mutually_exclusive_group()
selection.add_argument("--electric-only", action="store_true")
selection.add_argument("--upper-only", action="store_true")
args = parser.parse_args()
index = json.loads((args.out / "index.json").read_text())
steel = None if args.electric_only else zipfile.ZipFile(args.steel)


def pickup(x, hz):
    """Balance a recorded pluck before the shared amp. Never synthesize a note."""
    # Some neck positions suppress the fundamental or let the second
    # harmonic take over as the note decays. Extract the recorded mode
    # with a zero-phase band so it adds back with the original polarity.
    size = 1 << int(np.ceil(np.log2(len(x) + RATE // 2)))
    relative = np.fft.rfftfreq(size, 1 / RATE) / hz
    band = np.interp(relative, [0.68, 0.92, 1.09, 1.39], [0, 1, 1, 0])
    fundamental = np.fft.irfft(np.fft.rfft(x, size) * band)[:len(x)]
    # Measure energy on a 10 ms grid, smoothed over 130 ms. Keep the
    # attack intact and avoid gain changes at the period of the string.
    step = RATE // 100
    n = len(x) // step
    t = (np.arange(n) + 0.5) * 0.01
    samples = np.arange(len(x)) / RATE

    def level(y):
        energy = np.mean(y[:n * step].reshape(n, step) ** 2, axis=1)
        return np.sqrt(np.convolve(np.pad(energy, 6, mode="edge"), np.ones(13) / 13, "valid") + 1e-14)

    def gain(db):
        return 10 ** (np.interp(samples, t, db) / 20)

    rms = level(x)
    # No correction before contact. Open the shelf over the first
    # few cycles, retain the original pick noise, and bound the lift
    # as the signal approaches the noise floor.
    body = level(fundamental)
    ratio = 20 * np.log10(rms / body)
    weight = np.clip(1.25 * ratio + 1.5, 1.5, 14.0)
    u = np.clip((samples - 0.004) / max(0.015, 2 / hz), 0, 1)
    y = x + fundamental * (gain(weight) - 1) * (u * u * (3 - 2 * u))
    envelope = level(y)
    # Compress departures from a gently decaying string, with limited
    # makeup gain so that a spent string never brings up the noise floor.
    baseline = np.median(envelope[6:18])
    target = baseline * 10 ** (-4.5 * np.maximum(0, t - 0.08) / 20)
    correction = np.clip(0.83 * 20 * np.log10(target / envelope), -10, 19)
    correction[:5] = correction[5]
    return y * gain(correction)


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
    if kind == "electric":
        x = pickup(x, hz * 2 ** (off / 1200))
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
        if not args.electric_only:
            names = "C Cs D Ds E F Fs G Gs A As B".split()
            prefix = index[f"acoustic:{s}:0"]["source"].split("_Vel")[0]
            for f in range(16, 21):
                midi = OPEN[s] + f
                pitch = names[midi % 12] + str(midi // 12 - 1)
                for n, layer in enumerate(["soft", "medium", "hard"], 1):
                    source = f"{prefix}_Vel0{n}_{pitch}_01.ogg"
                    yield "acoustic", s, f, layer, source
        if args.upper_only:
            continue
        for f in range(0 if args.electric_only else 16):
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
