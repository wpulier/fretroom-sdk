"""Deterministic fault injection. Synthetic test signals only, never listening evidence."""

import runpy
from pathlib import Path

import numpy as np
from scipy import signal

lab = runpy.run_path(str(Path(__file__).with_name("audio-analysis.py")))
frames, features, compare, align, db = [
    lab[k] for k in ["frames", "features", "compare", "align", "db"]
]
rate = lab["RATE"]
time = np.arange(rate) / rate
rng = np.random.default_rng(42)


def tone(f):
    return np.sin(2 * np.pi * np.cumsum(f + 0 * time) / rate)


def detect(name, probe, minimum):
    scores = [float(probe(severity)) for severity in (0, 0.5, 1)]
    assert abs(scores[0]) < 0.001 and minimum < scores[1] < scores[2], (name, scores)
    print(name, [round(v, 2) for v in scores])


bass = 0.35 * tone(82.4) * np.exp(-time)
upper = (time > 0.5) * 0.45 * tone(330)


def chopped(severity):
    dry = frames(bass + upper)
    cut = frames(bass * 10.0 ** (-severity * (time > 0.5)) + upper)
    return np.median(db(dry[62:90, 8]) - db(cut[62:90, 8]))


detect("premature damping dB", chopped, 7)


def pitch_error(real, bad, severity):
    a, b = [frames(tone(f)) for f in [real, real + (bad - real) * severity]]
    result = compare(a, b, [])
    assert result["partialCoverage"] > 0.85
    return result["medianPartialErrorCents"]


detect(
    "flattened vibrato cents",
    lambda v: pitch_error(440 * 2 ** (0.04 * np.sin(10 * np.pi * time)), 440, v),
    15,
)
detect(
    "linear bend cents",
    lambda v: pitch_error(
        440 * 2 ** ((1 - (1 - time) ** 3) / 6), 440 * 2 ** (time / 6), v
    ),
    10,
)
# Short, independently excited noise bursts with a silent gap after each.
noise = rng.normal(size=(4, rate // 4))
bursts = noise * np.exp(-time[: rate // 4] * 41)
weights = np.array([1.0, 0.3, 0.8, 0.5])[:, None]


def dynamics(v):
    strength = lambda x: np.ptp(db(np.linalg.norm(x, axis=1)))
    return strength(bursts * weights) - strength(bursts * (weights * (1 - v) + v))


detect("flattened attack range dB", dynamics, 3)


def repeated(v):
    correlation = lambda x: np.corrcoef(x)[0, 1:].mean()
    return correlation(bursts * (1 - v) + bursts[:1] * v) - correlation(bursts)


detect("copied attacks correlation", repeated, 0.4)
dry = (bursts * weights).ravel()
detect(
    "onset lag ms",
    lambda v: align(frames(np.pad(dry, (int(v * 9600), 0))), frames(dry))[0],
    80,
)


def tail(v):
    response = rng_fixed * np.exp(-time * 6)
    wet = dry + signal.fftconvolve(dry, response)[: len(dry)] * 0.01 * v

    def energy(x):
        return db(np.linalg.norm(x.reshape(4, -1)[:, 8500:]))

    return energy(wet) - energy(dry)


rng_fixed = rng.normal(size=rate)
detect("excess room tail dB", tail, 12)
identical = compare(frames(dry), frames(dry), [])
assert identical["spectralDistance"] < 0.001 and identical["medianLevelGapDb"] == 0
with_rest = frames(np.r_[dry, np.zeros(rate)])
assert compare(with_rest, with_rest, [])["spectralDistance"] < 0.001
assert compare(with_rest, frames(np.r_[dry, dry]), [])["spectralDistance"] > 0.35
held = frames(np.r_[upper, upper])
active = [dict(at=500, end=1000, s=1)]
gap = compare(held, frames(np.r_[upper, np.zeros(rate)]), active)["scoreWindows"]
assert gap["audibleReferenceInGapsMs"] >= 400 and gap["heldDistance"] < 0.001
cut = compare(held, frames(np.r_[np.zeros(rate), upper]), active)["scoreWindows"]
assert cut["heldDistance"] > 0.99 and cut["heldLevelGapDb"] > 80
stereo = np.repeat(dry[:, None], 2, axis=1)
assert (
    abs(lab["levels"](stereo)["lufs"] - lab["levels"](stereo * 0.5)["lufs"] - 6.02)
    < 0.02
)
annotations = [dict(kind="sustain", hz=82.4, startMs=200, endMs=700)]
checked = lab["annotated"](annotations, bass, bass * 10.0 ** (-1 * (time > 0.5)))
assert abs(checked["medianSustainErrorDb"] - 20) < 0.01
bends = [dict(kind="bend", hz=440, atMs=500)]
assert lab["annotated"](bends, tone(440), tone(440))["medianBendErrorCents"] == 0
assert 36 < lab["annotated"](bends, tone(440), tone(450))["medianBendErrorCents"] < 42
with np.testing.assert_raises_regex(ValueError, "absent or masked"):
    lab["annotated"](annotations, bass, tone(330))
with np.testing.assert_raises_regex(ValueError, "Reference does not confirm"):
    lab["annotated"](bends, tone(390), tone(440))
fault = stereo.copy()
fault[480:960] = 0
timing = {"scheduled": [{"leadMs": 50, "errorMs": 0}], "expected": 1, "gaps": 0}
assert lab["live_check"](stereo, fault, timing)["quietFramesMs"] == [10]
shifted = np.roll(stereo, 240, axis=0)
assert lab["live_check"](stereo, shifted, timing)["blocks"][0]["lagFrames"] == 240

# Large disagreements must count even if most of the passage agrees.
octave = compare(frames(tone(220)), frames(tone(440)), [])
assert octave["largePartialGaps"] >= 95
assert abs(octave["medianPartialErrorCents"] - 1200) < 3
assert octave["partialCoverage"] > 0.95
missing = compare(frames(upper), frames(upper * 0), [])
assert missing["referenceOnlyFrames"] >= 45 and missing["pitchFrames"] == 0
# The two phrases have opposite shifts. Report both without warping either.
sweep = tone(400 + 120 * np.sin(time * 9) + 110 * time)
line = np.tile(sweep, 4)
late = np.roll(line, 7 * 480)
early = np.roll(line, -5 * 480)
drift = compare(frames(np.r_[late, early]), frames(np.tile(line, 2)), [])
assert [row["lagMs"] for row in drift["timing"]] == [70, -50]
assert drift["spectralDistance"] > 0.3
print("PASS large partial differences, missing signal and opposite phrase shifts")

# The octave overwhelms a correctly tuned fundamental. A uniform gain
# change must not affect the result and a missing root cannot pass.
timbre = [dict(kind="tone", hz=220, atMs=400)]
clear = tone(220) + 0.25 * tone(440) + 0.1 * tone(660)
boomy = clear + tone(440)
balance = lab["annotated"](timbre, clear * 0.25, boomy)["partialBalance"][0]
assert 13.9 < balance["errorDb"][0] < 14.1 and balance["errorDb"][1] < 0.01
assert balance["referenceDb"][0] < 0 < balance["candidateDb"][0]
with np.testing.assert_raises_regex(ValueError, "absent or masked"):
    lab["annotated"](timbre, clear, tone(440))
print("PASS octave dominance and gain independence")

# Each threshold is checked against a clean control and a known defect.
measure = lab["annotated"]
stable = dict(kind="intonation", startMs=100, endMs=900, hz=220)
for amount in [0, 5, 15, 30]:
    result = measure([stable], tone(220), tone(220 * 2 ** (amount / 1200)))
    assert abs(result["p95StaticCents"] - amount) < 0.1, result
    assert result["staticFrames"] == 69
for missing in [np.zeros(rate), tone(440), tone(220)+tone(330)]:
    with np.testing.assert_raises(ValueError):
        measure([stable], tone(220), missing)
rock = dict(stable, kind="vibrato", maxError=12)
wobble = lambda width: tone(220*2**(width * np.sin(10*np.pi*time) / 1200))
for size in [0, 40, 80]:
    row = measure([rock], wobble(40), wobble(size))["trajectory"][0]
    assert row["passed"] == (size == 40), row
ramp = tone(220 * 2**(time/6))
assert not measure([dict(rock,kind="pitch")], ramp, tone(220))["trajectory"][0]["passed"]
gated = tone(220) * ((time > .18) & (time < .70))
late = tone(220) * ((time > .21) & (time < .64))
edges = [dict(kind=k, startMs=0, endMs=1000, maxError=12) for k in ["attack", "release"]]
bad = measure(edges, gated, late)["trajectory"]
assert all(not x["passed"] for x in bad)
assert np.allclose([x["error"] for x in bad], [30, 60], atol=1)
assert all(x["passed"] for x in measure(edges,gated,gated)["trajectory"])
envelope = [dict(kind="dynamics",startMs=10,endMs=990,maxError=3)]
accented = tone(220) * (0.2+0.8*(time > 0.35))
assert not measure(envelope, accented, tone(220))["trajectory"][0]["passed"]
assert measure(envelope, accented, accented*0.32)["trajectory"][0]["passed"]
print("PASS 5/15/30 cent shifts, ambiguous pitches, motion, attack, release and dynamics")
