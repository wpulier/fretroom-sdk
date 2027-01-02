"""Rebuild the middle attack on low E, fret 14, from the CC0 steel archive."""

import argparse
import json
import subprocess
import zipfile
from pathlib import Path

import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("steel", type=Path)
parser.add_argument("--out", type=Path, default=Path("public/audio"))
args = parser.parse_args()
entry = json.loads((args.out / "index.json").read_text())["acoustic:6:14"]
rate = 48000
with zipfile.ZipFile(args.steel) as steel:
    x = np.frombuffer(subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", str(rate),
        "-f", "f32le", "-",
    ], input=steel.read(entry["source"])), dtype="<f4").astype(float)
x = x[round(entry["trim"] * rate):]

# In this take the dominant string mode is about 2.1 Hz low. The second
# through fourth harmonics are already in tune. Shifting the whole pluck
# would sharpen all three. Isolate the positive-frequency fundamental,
# translate just that band and add back the difference in phase at contact.
size = 1 << int(np.ceil(np.log2(len(x) + rate)))
hz = 440 * 2 ** ((entry["midi"] - 69) / 12)
freq = np.fft.rfftfreq(size, 1 / rate)
band = np.interp(freq / hz, [0.65, 0.85, 1.15, 1.35], [0, 1, 1, 0])
mode = 2 * np.fft.ifft(np.fft.rfft(x, size) * band, n=size)[:len(x)]
t = np.arange(len(x)) / rate
x += (mode * np.expm1(2j * np.pi * 2.1 * t)).real
x *= 0.11 / np.sqrt(np.mean(x[:rate // 3] ** 2))
x[:32] *= np.linspace(0, 1, 32)
x[-2400:] *= np.linspace(1, 0, 2400) ** 2
subprocess.run([
    "ffmpeg", "-v", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1",
    "-i", "pipe:0", "-ar", "24000", "-b:a", "80k", "-y",
    str(args.out / entry["file"]),
], input=x.astype("<f4").tobytes(), check=True)
