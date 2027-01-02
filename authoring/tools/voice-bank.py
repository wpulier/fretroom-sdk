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
parser.add_argument("clean", type=Path, help="EGFxSet Clean folder with Neck, Middle and Bridge WAVs")
parser.add_argument("--out", type=Path, default=Path("public/audio"))
selection = parser.add_mutually_exclusive_group()
selection.add_argument("--electric-only", action="store_true")
selection.add_argument("--upper-only", action="store_true")
args = parser.parse_args()
index = json.loads((args.out / "index.json").read_text())
steel = None if args.electric_only else zipfile.ZipFile(args.steel)


def pickup(x, hz):
    """Voice three sets of dry contacts for one shared pickup and amp.

    Preserve timing, phase, pitch drift and interference inside each recorded
    partial. The pickup positions put deep notches in *different* modes.
    A single gain or shelf cannot compensate for this across the neck.
    """
    size = 1 << int(np.ceil(np.log2(len(x) + RATE // 2)))
    bins = np.fft.rfftfreq(size, 1 / RATE) / hz
    spectrum = np.fft.rfft(x, size)
    t = np.arange(len(x)) / RATE
    step = RATE // 100
    n = len(x) // step
    knots = (np.arange(n) + 0.5) / 100

    def level(z):
        power = np.mean(z[: n * step].reshape(n, step) ** 2, axis=1)
        weights = np.hanning(17)
        mean = np.convolve(np.pad(power, 8, mode="edge"), weights / weights.sum(), "valid")
        return 10 * np.log10(mean + 1e-14)

    def gain(db):
        return 10 ** (np.interp(t, knots, db) / 20)

    def mode(h):
        # Disjoint zero-phase bands. Leave the scrape, blade transient and
        # the high-frequency part of the recorded sound outside these bands.
        band = np.interp(abs(bins - h), [0.0, 0.16, 0.43], [1, 1, 0])
        return np.fft.irfft(spectrum * band, size)[:len(x)]

    fundamental = mode(1)
    total = level(x)
    root = level(fundamental)
    # Retain the sway of the vibrating string. Prevent octave flips in the
    # presence of a pickup null without ironing out the entire decay.
    lift = np.clip(0.91 * (total - root) - 0.5, 0, 15)
    body = root + lift
    seated = np.clip((t - 0.002) / max(0.013, 1.8 / hz), 0, 1)
    blend = seated * seated * (3 - 2 * seated)
    y = x + blend * fundamental * (gain(lift) - 1)
    # Retain the relative strengths of the upper modes through a soft knee.
    # Higher modes lose more energy to the finger and fret. Limit makeup
    # towards the noise floor instead of trying to recover a spent note.
    for h, db in enumerate([-12, -20, -21, -23, -26, -25, -26, -27, -28, -29, -30], 2):
        if h > 6 and h * hz > 1650:
            break
        partial = mode(h)
        natural = level(partial)
        target = body + db - np.minimum(10, knots * (2.3 + h * 0.95))
        correction = np.clip(0.68 * (target - natural), -18, 0 if h > 6 else 14)
        correction *= np.clip((natural - np.max(total) + 61) / 16, 0, 1)
        y += blend * partial * (gain(correction) - 1)

    envelope = level(y)
    # When the two planes of vibration cancel, the lowest mode can drift
    # through a half-cycle while the other five modes stay in tune. A
    # single correction to the playback rate would detune all five.
    if hz < 360:
        phase = 2j * np.pi * hz * t
        # Quadrature envelope of just the dry fundamental. Measure pitch
        # from phase differences over 80 ms, avoiding the blade transient.
        analytic = np.zeros(size, dtype=complex)
        analytic[:len(bins)] = 2 * spectrum * np.interp(
            abs(bins - 1), [0.0, 0.16, 0.43], [1, 1, 0]
        )
        z = np.fft.ifft(analytic)[:len(t)] * np.exp(-phase)
        centers = z[:n * step].reshape(n, step).mean(axis=1)
        smoothed = np.convolve(centers, np.hanning(9) / 4, "same")
        advance = np.angle(smoothed[16:110] * smoothed[8:102].conj())
        if np.max(abs(advance)) > 2 * np.pi * hz * 0.08 * (2 ** (8 / 1200) - 1):
            # Preserve the initial contact and the natural beating. Keep
            # enough energy through the null to avoid a perceived octave jump.
            seed = np.angle(smoothed[8])
            center = np.abs(z) * gain(lift)
            lower = np.sqrt(2) * gain(envelope - 1)
            steady = np.maximum(center, lower) * np.cos(phase.imag + seed)
            fade = np.clip((t - 0.048) / 0.068, 0, 1)
            y += 0.95 * fade**2 * (3 - 2 * fade) * (steady - fundamental * gain(lift))
            envelope = level(y)
    # Slow sustain circuit. Preserve some natural dynamic range and all
    # contact detail. A quiet sample tail must stay quiet.
    base = np.median(envelope[6:16])
    baseline = base - 4.9 * np.maximum(0, knots - 0.08)
    makeup = np.clip(0.78 * (baseline - envelope), -12, 18)
    makeup[:5] = makeup[5]
    return y * gain(makeup)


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
            for layer, position in [("pickup", "Neck"), ("middle", "Middle"), ("bridge", "Bridge")]:
                yield "electric", s, f, layer, f"{position}/{s}-{f}.wav"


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
