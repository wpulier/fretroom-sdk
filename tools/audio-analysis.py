"""Local 48 kHz take analysis. Never sends audio anywhere. Requires NumPy, SciPy and FFmpeg."""

import base64
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

RATE = 48000
HOP = 480


def db(x):
    return 20 * np.log10(np.maximum(1.0e-9, np.abs(x)))


def levels(x):
    # BS.1770, 48 kHz stereo, two-stage K weighting and 400 ms gated blocks.
    y = signal.lfilter(
        [1.53512486, -2.69169619, 1.19839281], [1.0, -1.69065929, 0.73248077], x, axis=0
    )
    y = signal.lfilter([1, -2, 1], [1, -1.99004745, 0.99007225], y, axis=0)
    energy = np.pad((y * y).sum(axis=1), (0, max(0, 19200 - len(y)))).cumsum()
    energy = np.r_[0.0, energy]
    blocks = (energy[19200::4800] - energy[:-19200:4800]) / 19200
    power = lambda b: -0.691 + 10 * np.log10(np.maximum(1.0e-16, b))
    blocks = blocks[power(blocks) > -70]
    if not len(blocks):
        raise ValueError("No measurable audio")
    loudness = power(blocks[power(blocks) > power(blocks.mean()) - 10].mean())
    peak = max(
        np.max(abs(signal.resample_poly(chunk, 4, 1, axis=0)))
        for chunk in np.array_split(x, max(1, len(x) // 480000))
    )
    return dict(
        lufs=round(float(loudness), 2),
        truePeak=round(float(db(peak)), 2),
        clipped=int((abs(x) >= 1.0).sum()),
    )


def frames(x):
    y = signal.resample_poly(x, 1, 4)
    rows = np.lib.stride_tricks.sliding_window_view(np.pad(y, 600), 1200)[::120]
    return abs(np.fft.rfft(rows * np.hanning(1200), axis=1))[:, :501].astype("f")


def features(spec):
    # Track the dominant partial only. Reject ambiguous peaks and silent frames.
    band = spec[:, 7:200]
    ix = band.argmax(axis=1) + 7
    rows = np.arange(len(ix))
    peak = spec[rows, ix]
    a, b, c = [db(spec[rows, ix + k]) for k in [-1, 0, 1]]
    f = 10 * (
        ix + np.clip(0.5 * (a - c) / np.minimum(-0.000001, a - 2 * b + c), -0.5, 0.5)
    )
    ratio = peak / np.maximum(0.00001, np.linalg.norm(band, axis=1))
    good = (ratio > 0.47) & (peak > peak.max() * 0.016)
    return f, good


def align(ref, dry):
    # One global offset in 10 ms hops. No note-level warping.
    def normalized(z):
        z = z[:, 7:190]
        z = z / np.maximum(0.001, np.linalg.norm(z, axis=1)[:, None])
        return z - z.mean(axis=0)

    a, b = normalized(ref), normalized(dry)
    cross = signal.fftconvolve(a, b[::-1], axes=0).sum(axis=1)
    offsets = np.arange(len(cross)) - (len(b) - 1)
    valid = abs(offsets) <= 100
    best = np.argmax(np.where(valid, cross, -np.inf))
    return int(offsets[best]) * 10, round(
        float(cross[best] / max(1.0e-9, np.linalg.norm(a) * np.linalg.norm(b))), 3
    )


def shift(x, offset, n):
    start = round(offset * 48)
    return np.pad(
        x[max(0, start) :], ((max(0, -start), max(0, n - len(x) + start)), (0, 0))
    )[:n]


def timing(reference, render):
    """Estimate local spectral lag on the fixed clock. Never move the audio."""
    def motion(x):
        # De-emphasize kicks and bass. Other instruments can still dominate.
        band = x[:, 15:130]
        row = np.linalg.norm(band, axis=1, keepdims=True)
        norm = band / np.maximum(1e-6, row)
        return norm - norm.mean(axis=0)

    rows = []
    for lo in range(0, len(reference), 400):
        hi = min(len(reference), lo + 400)
        if hi - lo < 100:
            continue
        a, b = motion(reference[lo:hi]), motion(render[lo:hi])
        norm = float(np.linalg.norm(a) * np.linalg.norm(b))
        if norm < 1e-5:
            continue
        # ±150 ms. Positive means the recording trails the render.
        cross = signal.fftconvolve(a, b[::-1], axes=0).sum(axis=1)
        middle = len(b) - 1
        corr = cross[middle - 15:middle + 16] / norm
        peak = int(corr.argmax())
        rows.append(dict(
            atMs=lo * 10, endMs=hi * 10, lagMs=(peak - 15) * 10,
            correlation=round(float(corr[peak]), 3),
            atLimit=peak in (0, 30),
        ))
    return rows


def compare(a, b, voices):
    # Never discard a disagreement on the basis of its size.
    size = min(len(a), len(b))
    a, b = a[:size], b[:size]
    x, y = [np.linalg.norm(z, axis=1) for z in [a, b]]
    # Joint digital silence agrees. A dropout on only one side still costs
    # the full distance. Do not let an absolute floor penalize quiet tails.
    energy = x * y
    cosine = np.divide(
        (a * b).sum(axis=1), energy, out=np.zeros_like(x), where=energy > 0
    )
    cosine[(x == 0) & (y == 0)] = 1
    mask = (x > x.max() * 0.012) & (y > y.max() * 0.012)
    f, u = features(a)
    g, v = features(b)
    cents = 1200 * np.log2(f / g)
    valid = mask & u & v

    def median(z):
        return round(float(np.median(z)), 2) if len(z) else None

    def window(lo, hi):
        r = slice(lo, hi)
        ok = mask[r]
        pitches = valid[r]
        return dict(
            atMs=lo * 10,
            endMs=hi * 10,
            sharedFrames=int(ok.sum()),
            pitchFrames=int(pitches.sum()),
            totalFrames=hi - lo,
            largePartialGaps=int((pitches & (abs(cents[r]) >= 250)).sum()),
            referenceOnlyFrames=int(((x[r] > x.max() * 0.012) & ~ok).sum()),
            candidateOnlyFrames=int(((y[r] > y.max() * 0.012) & ~ok).sum()),
            medianPartialErrorCents=median(abs(cents[r][pitches])),
            medianLevelGapDb=median(abs(db(x[r]) - db(y[r]))[ok]),
            spectralDistance=round(float(1 - np.clip(cosine[r], 0, 1).mean()), 4),
        )

    summary = window(0, size)
    summary["sharedCoverage"] = round(float(mask.mean()), 3)
    summary["partialCoverage"] = round(float(valid.mean()), 3)
    # A band continues over a guitar rest. Separate score-time gaps from
    # missing output *inside* a note. Keep all frames in the original
    # aggregate, including dropouts. Ignore the 50 ms analysis half-window
    # either side of attacks and releases for this extra breakdown.
    if voices:
        changes = np.zeros(size + 1, dtype=int)
        for v in voices:
            lo = min(size, max(0, int(np.ceil(v["at"] / 10))))
            hi = min(size, max(lo, int(np.ceil(v["end"] / 10))))
            changes[lo] += 1
            changes[hi] -= 1
        playing = np.cumsum(changes[:-1]) > 0
        nearby = signal.convolve(playing.astype(int), np.ones(11, int), mode="same")
        inside, gap = nearby == 11, nearby == 0
        summary["scoreWindows"] = dict(
            heldFrames=int(inside.sum()),
            heldDistance=round(float(1 - cosine[inside].mean()), 4) if inside.any() else None,
            heldLevelGapDb=median(abs(db(x[inside]) - db(y[inside]))),
            gapFrames=int(gap.sum()),
            audibleReferenceInGapsMs=10 * int((gap & (x > x.max() * 0.012)).sum()),
        )
    summary["phrases"] = [window(i, min(size, i + 200)) for i in range(0, size, 200)]
    summary["timing"] = timing(a, b)
    summary["events"] = []
    for at in sorted(set(n["at"] for n in voices)):
        group = [n for n in voices if n["at"] == at]
        start, end = round(at / 10), min(size, round(max(n["end"] for n in group) / 10))
        if start >= end:
            continue
        event = window(start, end)
        event["strings"] = [n["s"] for n in group]
        summary["events"].append(event)
    # Include one-sided dropouts, ignore joint silence and guard against ranking short tails.
    audible = (x > x.max() * 0.012) | (y > y.max() * 0.012)
    ranked = []
    for i in range(0, size - 40, 50):
        r = slice(i, i + 50)
        if audible[r].sum() < 30:
            continue
        row = window(i, i + 50)
        row["spectralDistance"] = round(
            float(1 - np.clip(cosine[r][audible[r]], 0, 1).mean()), 4
        )
        ranked.append(row)
    summary["inspect"] = sorted(ranked, key=lambda r: -r["spectralDistance"])[:8]
    return summary


def display(spec, mono):
    # Time-major 56-band spectrogram, peak frequency and waveform envelope.
    f, valid = features(spec)
    bins = np.unique(np.geomspace(2, 500, 72).astype(int))
    thin = spec[::3]
    image = np.maximum.reduceat(thin, bins, axis=1)
    pixels = np.clip((db(image / max(0.001, image.max())) + 64) * 4, 0, 255).astype(
        "uint8"
    )
    trace = np.where(valid, f, 0).round().astype(int)
    wave = abs(np.pad(mono, (0, -len(mono) % 1440))).reshape(-1, 1440).max(axis=1)
    return dict(
        columns=len(thin),
        bands=len(bins),
        image=base64.b64encode(pixels).decode(),
        pitch=trace[::3].tolist(),
        wave=np.round(wave, 4).tolist(),
    )


def motion(x, item):
    """Measure isolated movement on the evaluator's clock, without warping."""
    start, stop = item["startMs"], item["endMs"]
    hz = item.get("hz", 0)
    if not 0 <= start < stop <= len(x) / 48 or stop - start < 80:
        raise ValueError("Invalid measurement interval")
    y = x[round(start * 48):round(stop * 48)]
    if not np.isfinite(y).all() or np.max(abs(y)) < 1e-6:
        raise ValueError("Missing signal in measurement interval")
    if item["kind"] in ("attack", "release"):
        # Adjacent 1 ms bins above -24 dB reject clicks and single spikes.
        env = np.sqrt((y[:len(y)//48*48].reshape(-1, 48) ** 2).mean(axis=1))
        active = env > 0.0631 * env.max()
        edges = np.flatnonzero(active[:-1] & active[1:])
        if not len(edges):
            raise ValueError("No sustained attack detected")
        edge = edges[0] if item["kind"] == "attack" else edges[-1] + 2
        if edge < 5 or edge > len(env)-5:
            raise ValueError("Unbounded attack or release")
        return float(start + edge)
    if item["kind"] == "dynamics":
        env = np.sqrt((y[:len(y)//960*960].reshape(-1, 960) ** 2).mean(axis=1))
        return db(env)
    if not 55 <= hz <= 1500:
        raise ValueError("Invalid pitch tracking frequency")
    # Full-band search. Reject ambiguous frames, including octave substitutions.
    # Never move an annotated target to the closest surviving partial.
    size = int(48 * (120 if item["kind"] == "intonation" else 60))
    if len(y) < size:
        raise ValueError("Short pitch interval")
    win = np.hanning(size)
    contour = []
    for j in range(0, len(y)-size+1, HOP):
        transform = abs(np.fft.rfft(y[j:j+size]*win, n=48000))
        peak = 32 + transform[32:4096].argmax()
        if transform[peak] < 0.001 or not 0.66 * hz < peak < 1.49 * hz:
            raise ValueError("Unconfirmed fundamental in pitch interval")
        radius = int(np.ceil(2 * RATE / size))
        if max(transform[:max(1,peak-radius)].max(), transform[peak+radius:].max()) > 0.91 * transform[peak]:
            raise ValueError("Ambiguous pitch interval")
        a, b, c = db(transform[peak-1:peak+2])
        frequency = peak + 0.5 * (a-c) / (a-2*b+c)
        contour.append(1200*np.log2(frequency/hz))
    return np.array(contour)


def motion_errors(items, reference, candidate):
    errors, static = [], []
    for item in items:
        k = item["kind"]
        a, b = (motion(x, item) for x in (reference, candidate))
        if k == "intonation":
            if np.percentile(abs(a),95) > 20:
                raise ValueError("Reference is not stable at written pitch")
            static.extend(abs(b))
            continue
        row = dict(kind=k, startMs=item["startMs"])
        if k in ("attack", "release"):
            row.update(referenceMs=a, candidateMs=b, error=abs(a-b), unit="ms")
        elif k == "dynamics":
            row.update(error=float(np.percentile(abs((a-a.mean())-(b-b.mean())),95)), unit="dB")
        else:
            row.update(error=float(np.percentile(abs(a-b),95)), unit="cents",
                       referenceCents=np.round(a,2).tolist(), candidateCents=np.round(b,2).tolist())
        limit = item["maxError"]
        if not np.isfinite(limit) or limit <= 0:
            raise ValueError("Predeclare a positive tolerance for each gesture")
        row.update(limit=limit, passed=bool(row["error"] <= limit))
        errors.append(row)
    return dict(trajectory=errors, staticFrames=len(static),
                medianStaticCents=float(np.median(static)) if static else None,
                p95StaticCents=float(np.percentile(static,95)) if static else None)


def annotated(windows, reference, candidate):
    """Only prespecified isolated windows can be scored as notes."""

    def sample(x, at):
        begin = round((at - 50) * 48)
        if begin < 0 or begin + 4800 > len(x):
            raise ValueError("Annotation outside measured audio")
        segment = x[begin : begin + 4800]
        if abs(segment).max() < 1.0e-6:
            raise ValueError("Silent annotated window")
        return segment * np.hanning(4800)

    def loss(x, item):
        carrier = np.exp(2j * np.pi * item["hz"] * np.arange(4800) / RATE)

        def level(at):
            y = sample(x, at)
            peak = abs(y @ carrier)
            # Do not score spectral leakage from an unrelated ringing note.
            if peak < 0.04 * abs(np.fft.rfft(y)).max():
                raise ValueError("Sustain target absent or masked")
            return db(peak)

        return float(level(item["startMs"]) - level(item["endMs"]))

    def pitch(x, item):
        # The reviewer marks the stable target. Search broadly enough to flag
        # a bend that never got there. Reject an out-of-band dominant peak.
        hz = item["hz"]
        spectrum = abs(np.fft.rfft(sample(x, item["atMs"]), n=96000))
        i = int(spectrum[60:].argmax()) + 60
        if not 0.7 * hz < i / 2 < 1.35 * hz:
            raise ValueError("Ambiguous target or wrong pitch")
        return 1200 * np.log2((i / 2) / hz)

    def tone(x, item):
        # Measure relative levels at the written fundamental, octave and
        # third partial. A loud octave is itself a defect we want to see.
        hz = item["hz"]
        y = sample(x, item["atMs"])
        levels = db(abs(np.fft.rfft(y, n=48000)))
        peaks = []
        for harmonic in (1, 2, 3):
            centre = round(hz * harmonic)
            radius = max(3, round(centre * 0.025))
            peaks.append(float(levels[centre - radius:centre + radius + 1].max()))
        if peaks[0] < levels.max() - 24:
            raise ValueError("Fundamental absent or masked")
        return [round(level - peaks[0], 2) for level in peaks[1:]]

    sustain, bends, timbre, gestures = [], [], [], []
    for item in windows:
        if item["kind"] in ("intonation", "vibrato", "pitch", "attack", "release", "dynamics"):
            gestures.append(item)
            continue
        if not 40 < item["hz"] < 3000:
            raise ValueError("Invalid annotation frequency")
        if item["kind"] == "sustain" and item["endMs"] > item["startMs"]:
            sustain.append(round(abs(loss(reference, item) - loss(candidate, item)), 2))
        elif item["kind"] == "tone":
            original, played = tone(reference, item), tone(candidate, item)
            timbre.append(dict(
                atMs=item["atMs"], referenceDb=original, candidateDb=played,
                errorDb=[round(abs(x - y), 2) for x, y in zip(original, played)],
            ))
        elif item["kind"] == "bend":
            if abs(pitch(reference, item)) > 50:
                raise ValueError("Reference does not confirm the written bend target")
            bends.append(round(float(abs(pitch(candidate, item))), 2))
        else:
            raise ValueError("Invalid annotation")
    return dict(
        **motion_errors(gestures, reference, candidate),
        partialBalance=timbre,
        sustainErrorsDb=sustain,
        bendTargetErrorsCents=bends,
        medianSustainErrorDb=float(np.median(sustain)) if sustain else None,
        medianBendErrorCents=float(np.median(bends)) if bends else None,
    )


def live_check(dry, live, timing):
    # Compare at the original clock, before normalization or shift.
    m = min(len(dry), len(live)) // HOP

    def energy(x):
        return db(np.sqrt((x[: m * HOP].reshape(m, -1) ** 2).mean(axis=1)))

    a, b = energy(dry), energy(live)
    active = a > a.max() - 40
    gaps = np.flatnonzero(active & (b < a - 20))
    scheduled = timing["scheduled"]
    # Also detect single missing 128-sample quanta inside the 10 ms frames.
    n = min(len(dry), len(live))
    silent = np.max(abs(live[:n]), axis=1) < 1.0e-7
    low = np.flatnonzero(np.diff(silent.astype(int), prepend=0) == 1)
    high = np.flatnonzero(np.diff(silent.astype(int), append=0) == -1)
    holes = [
        round(float(i) / 48, 2)
        for i, j in zip(low, high)
        if j - i >= 63 and abs(dry[i:j]).max() > 0.001
    ]
    # An on-time schedule can still mask an audible drift. Check every
    # half-second against uninterrupted PCM without moving either signal.
    blocks = []
    for i in range(0, n - 23999, 24000):
        left = dry[i : i + 24000].mean(axis=1)
        right = live[i : i + 24000].mean(axis=1)
        if np.max(abs(left)) < 0.0005:
            continue
        cross = signal.correlate(right, left, method="fft")
        divisor = np.linalg.norm(left) * np.linalg.norm(right)
        blocks.append(
            dict(
                atMs=round(i / 48),
                lagFrames=int(cross.argmax()) - 23999,
                correlation=round(float(cross.max() / max(1.0e-10, divisor)), 6),
            )
        )
    return dict(
        blocks=blocks,
        digitalHolesMs=holes,
        clockAdjustments=timing.get("discontinuities", []),
        expected=timing["expected"],
        played=len(scheduled),
        captureGaps=timing["gaps"],
        late=sum(v["leadMs"] < 0 for v in scheduled),
        maxScheduleErrorMs=round(
            max(abs(v["errorMs"]) for v in scheduled if v["errorMs"] is not None), 3
        ),
        quietFramesMs=(gaps * 10).tolist(),
        medianGapDb=round(float(np.median(abs(a - b)[active])), 3),
    )


def main(root):
    manifest = json.loads((root / "manifest.json").read_text())
    renders = manifest["renders"]
    keys = [k for k in renders if not k.startswith("String")] + list(
        manifest["sources"]
    )

    def read(k):
        rate, x = wavfile.read(root / (k + ".wav"))
        if rate != RATE or x.ndim != 2 or x.shape[1] != 2 or not np.all(np.isfinite(x)):
            raise ValueError("Expected finite stereo 48 kHz PCM")
        return x

    n = len(read("D"))
    offsets = {}
    base = frames(read("D").mean(axis=1))
    for k in manifest["sources"]:
        ms, confidence = align(frames(read(k).mean(axis=1)), base)
        offsets[k] = dict(
            estimatedMs=ms,
            correlation=confidence,
            appliedMs=manifest.get("offsetMs", ms) if k == "Reference" else ms,
        )

    def aligned(k):
        return shift(read(k), offsets.get(k, {}).get("appliedMs", 0), n)

    data = {k: levels(aligned(k)) for k in keys}
    target = min([-20] + [v["lufs"] - v["truePeak"] - 3 for v in data.values()])
    for item in data.values():
        item["gainDb"] = round(target - item["lufs"], 2)

    def matched(k):
        return aligned(k) * 10 ** (data[k]["gainDb"] / 20)

    anchor = "Reference" if "Reference" in keys else "D"
    reference = frames(matched(anchor).mean(axis=1))
    report = dict(
        takes=data,
        alignment=offsets,
        anchor=anchor,
        targetLufs=round(target, 2),
        mixed=manifest["mixed"],
        score=manifest["score"],
        comparisons={},
        stems={},
        warning="Descriptive only. Partial tracking is not fundamental pitch. A mix cannot verify isolated guitar.",
    )
    windows = manifest.get("windows", [])
    if windows and (manifest["mixed"] or anchor != "Reference"):
        raise ValueError("Verified windows need an isolated reference")
    if "Live" in renders and renders["Live"].get("live"):
        report["live"] = live_check(read("D"), read("Live"), renders["Live"]["live"])
    report["hashes"] = {k: v["pcm"] for k, v in renders.items()} | manifest["sources"]
    ui = dict(
        tracks={},
        duration=n / RATE,
        authored=renders["D"]["authoredCues"],
        voices=renders["D"]["voices"],
        report=report,
    )
    for key in keys:
        # The scheduler capture is a technical integrity check only.
        if key == "Live":
            continue
        y = matched(key)
        mono = y.mean(axis=1)
        spec = frames(mono)
        if key != anchor:
            voices = renders.get(key, renders["D"])["voices"]
            span = round(renders["D"]["durationMs"] / 10)
            measurement = compare(reference[:span], spec[:span], voices)
            if windows:
                try:
                    measurement["verified"] = annotated(
                        windows, matched(anchor).mean(axis=1), mono
                    )
                except ValueError as exc:
                    measurement["rejected"] = str(exc)
            report["comparisons"][key] = measurement
        # The metrics above always use raw PCM. Compress only the private listening copy.
        subprocess.check_output(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-f",
                "f32le",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-i",
                "pipe:0",
                "-map_metadata",
                "-1",
                "-b:a",
                "192k",
                "-y",
                str(root / (key + ".mp3")),
            ],
            input=y.astype("<f4").tobytes(),
        )
        ui["tracks"][key] = dict(
            **display(spec, mono),
            audio=base64.b64encode((root / (key + ".mp3")).read_bytes()).decode(),
        )
    for k in renders:
        if k.startswith("String"):
            mono = read(k).mean(axis=1)
            chunks = np.pad(mono, (0, -len(mono) % 4800)).reshape(-1, 4800)
            report["stems"][k] = (
                np.round(db(np.sqrt((chunks**2).mean(axis=1))), 1)
                .astype(float)
                .tolist()
            )
    (root / "analysis.json").write_text(json.dumps(report, indent=2, allow_nan=False))
    template = Path(__file__).with_name("audio-listen.html").read_text()
    (root / "Listen.html").write_text(
        template.replace(
            "__TAKE_DATA__",
            json.dumps(ui, separators=(",", ":"), allow_nan=False).replace(
                "<", "\\u003c"
            ),
        )
    )
    print(root / "Listen.html", "alignment", offsets, "target LUFS", round(target, 2))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
