"""Make the electric recordings in public/audio from EGFxSet's clean Stratocaster.

    python3 authoring/tools/electric.py PATH/TO/Clean [--pickup Neck] [--out public/audio]

Needs numpy and ffmpeg. Clean.zip is on https://zenodo.org/records/7044411, CC BY 4.0.
It holds the plain signal of the guitar, before any amplifier. A guitar never sounds
like that in a room, so each note goes through a clean amplifier here: a gentle tone
control, some sustain, a little tube warmth and the response of a twelve inch speaker.
"""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse, json, subprocess
import numpy as np

RATE, OUT = 48000, 24000
OPEN = [0, 64, 59, 55, 50, 45, 40]
SECONDS, FADE = 4.8, 0.42
# Decibels at frequencies in hertz.
TONE = [(20, -30), (45, -12), (75, -1), (120, 0), (250, -1.5), (450, -3), (800, -2), (1600, -0.5), (3000, 0.5), (5000, 0.5), (24000, 0.5)]
SPEAKER = [(20, -30), (50, -14), (80, -3), (110, 1), (180, 0.5), (350, -1), (700, -0.5), (1200, 0), (2000, 1.5), (2800, 2.5), (3600, 1.5), (4500, -2), (5500, -10), (7000, -21), (9000, -33), (12000, -48), (24000, -80)]


def response(points, size=8192):
    """A filter without pre-ringing that has the given response."""
    hz = np.fft.rfftfreq(size, 1 / RATE)
    x, y = np.log(np.array([p[0] for p in points])), [p[1] for p in points]
    level = np.interp(np.log(np.maximum(hz, 1)), x, y)
    log = np.fft.irfft(level * np.log(10) / 20)
    log[1 : size // 2] *= 2
    log[size // 2 + 1 :] = 0
    return np.fft.irfft(np.exp(np.fft.rfft(log)))[: size // 2]


def through(x, taps):
    size = 1 << int(np.ceil(np.log2(len(x) + len(taps))))
    return np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(taps, size), size)[: len(x)]


def resample(x, a, b):
    """Change the rate with a clean cut at the lower half rate."""
    n = len(x) // (a // 1000) * (a // 1000)
    m = n * b // a
    old = np.fft.rfft(x[:n])
    new = np.zeros(m // 2 + 1, complex)
    k = min(len(old), len(new))
    new[:k] = old[:k]
    return np.fft.irfft(new, m) * m / n


def unbuzz(x, hz, base):
    """Take out a buzz at every multiple of one frequency. Single coils pick up the
    mains, 60 Hz, and this recorder added 62.5 Hz of its own. Both are faint, but a
    note that has nearly faded doesn't hide them. Each second is measured by itself,
    since the mains drift. What lies on an overtone stays."""
    frame, hop = RATE, RATE // 4
    window = np.hanning(frame + 1)[:frame]
    t = np.arange(frame) / RATE
    size = 1 << 20

    def clear(k):
        n = max(1, round(k * base / hz))
        return min(abs(k * base - n * hz * np.sqrt(1 + b * n * n)) for b in (0, 6e-5, 1.2e-4)) > 5

    ks = [k for k in range(1, int(7000 / base)) if clear(k)]
    hum = np.zeros(len(x) + frame)
    for start in range(RATE // 2, len(x) - frame + 1, hop):
        level = np.fft.rfft(x[start : start + frame] * window, size)
        at = lambda k, f: level[int(round(k * f * size / RATE))]
        true = max(np.arange(base - 0.1, base + 0.1, 0.005), key=lambda f: sum(abs(at(k, f)) for k in ks))
        for k in ks:
            wave = 2 * at(k, true) / window.sum() * np.exp(2j * np.pi * k * true * t)
            hum[start : start + frame] += wave.real * window / 2
    return x - hum[: len(x)]


def tube(x, drive=1.5, lean=0.16):
    """Round off the peaks, one side more than the other."""
    y = resample(x, RATE, RATE * 4)
    y = np.tanh(drive * y + lean) - np.tanh(lean)
    return resample(y, RATE * 4, RATE) / drive


def sustain(x, ratio=1.8, most=15):
    """What a player's compressor does. The pick keeps its bite, and the note after it
    fades more slowly than the bare string."""
    step = RATE // 100
    n = len(x) // step
    power = (x[: n * step].reshape(n, step) ** 2).mean(1)
    wide = np.ones(15) / 15
    smooth = np.convolve(np.pad(power, 7, mode='edge'), wide, 'valid')
    level = 10 * np.log10(smooth + 1e-12)
    lost = np.maximum(0, level[:15].max() - level)
    gain = np.minimum(most, lost * (1 - 1 / ratio))
    return x * 10 ** (np.interp(np.arange(len(x)), (np.arange(n) + 0.5) * step, gain) / 20)


def loudness(x):
    """How loud the first half second is to the ear, as one number."""
    p = np.abs(np.fft.rfft(x[: RATE // 2])) ** 2
    f = np.fft.rfftfreq(RATE // 2, 1 / RATE)[1:] ** 2
    ear = 12194**2 * f**2 / ((f + 20.6**2) * np.sqrt((f + 107.7**2) * (f + 737.9**2)) * (f + 12194**2))
    # A quiet ear overrates the bass less than this curve does. Meet it halfway.
    return np.sqrt((p[1:] * ear).sum()) / (RATE // 2)


def cents(x, hz):
    """How far the note is from its pitch. Eight overtones find the note, which may be
    another fret than the label says (6-9 of the neck pickup is fret 10). The lowest
    three then place it exactly."""
    size = 1 << 20
    level = np.abs(np.fft.rfft(x[RATE // 10 : RATE // 10 + RATE] * np.hanning(RATE), size))
    bin = lambda n, c: int(hz * n * 2 ** (c / 1200) * size / RATE)
    near = max(range(-150, 151), key=lambda c: sum(np.log(level[bin(n, c) - 1 : bin(n, c) + 2].max() + 1e-9) for n in range(1, 9)))
    off, weight = [], []
    for n in (1, 2, 3):
        a, b = bin(n, near - 35), bin(n, near + 35)
        k = a + int(np.argmax(level[a:b]))
        off.append(1200 * np.log2(k * RATE / size / (hz * n)))
        weight.append(level[k])
    return float(np.average(off, weights=weight))


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument('clean', type=Path)
    ask.add_argument('--pickup', default='Neck')
    ask.add_argument('--out', type=Path, default=Path('public/audio'))
    ask.add_argument('--treble', type=float, default=0, help='decibels at 3 kHz')
    given = ask.parse_args()
    tone = response([(f, d + given.treble * np.clip((np.log2(f / 700)) / 2, 0, 1)) for f, d in TONE])
    speaker = response(SPEAKER)

    def note(key):
        s, f = key
        midi = OPEN[s] + f
        file = given.clean / given.pickup / f'{s}-{f}.wav'
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(file), '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
        x = np.frombuffer(raw, np.float32).astype(float)
        first = int(np.argmax(np.abs(x) > 0.08 * np.abs(x).max()))
        start = max(0, first - RATE // 500)
        x = np.concatenate([np.zeros(max(0, RATE // 500 - first)), x[start:]])
        off = cents(x, 440 * 2 ** ((midi - 69) / 12))
        # Every note meets the amplifier at the same strength.
        hz = 440 * 2 ** ((midi - 69 + off / 100) / 12)
        for base in (60, 62.495):
            x = unbuzz(x, hz, base)
        # Below the note there is only hum and the ringing of the open strings.
        x = through(x, response([(20, -30), (hz * 0.4, -24), (hz * 0.85, 0), (24000, 0)]))
        y = through(x, tone)
        y *= 0.2 / np.sqrt((y[: RATE * 35 // 100] ** 2).mean())
        y = through(tube(sustain(y)), speaker)
        y = resample(y, RATE, OUT)[: int(SECONDS * OUT)]
        y[:24] *= np.linspace(0, 1, 24)
        n = int(FADE * OUT)
        y[-n:] *= np.linspace(1, 0, n) ** 2
        return key, y, off, start / RATE

    with ThreadPoolExecutor(8) as pool:
        notes = list(pool.map(note, [(s, f) for s in range(1, 7) for f in range(16)]))
    loud = {key: loudness(resample(y, OUT, RATE)) for key, y, _, _ in notes}
    middle = np.median(list(loud.values()))
    index = json.loads((given.out / 'index.json').read_text())
    # Even the loudness, but leave some of the difference between the strings.
    notes = [(key, y * (middle / loud[key]) ** 0.75, off, trim) for key, y, off, trim in notes]
    level = 0.126 / np.median([np.sqrt((y[: OUT * 35 // 100] ** 2).mean()) for _, y, _, _ in notes])
    level = min(level, 0.89 / max(np.abs(y).max() for _, y, _, _ in notes))
    for (s, f), y, off, trim in notes:
        played = OPEN[s] + f + round(off / 100)
        index[f'electric:{s}:{f}'] = dict(
            file=f'electric-{s}-{f}.mp3',
            midi=OPEN[s] + f,
            source=f'EGFxSet Clean/{given.pickup}/{s}-{f}.wav',
            sourceMidi=played,
            trim=round(trim, 4),
            cents=round(off - 100 * (played - OPEN[s] - f), 1),
        )
        subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(OUT), '-ac', '1', '-i', 'pipe:0', '-b:a', '80k', '-y', str(given.out / f'electric-{s}-{f}.mp3')], input=(y * level).astype('f4').tobytes(), check=True)
    (given.out / 'index.json').write_text(json.dumps(index, indent=1))
    print(len(notes), 'notes. Over 20 cents from pitch:', {key: round(off, 1) for key, _, off, _ in notes if abs(off) > 20})


if __name__ == "__main__":
    main()
