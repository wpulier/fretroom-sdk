"""Summarize local marker and event files. See guitar-motion-research.md.

Requires NumPy. Does not fetch, copy or export any recordings or poses.
"""
import argparse
from pathlib import Path

import numpy as np


def unit(x):
    return x / np.linalg.norm(x, axis=1, keepdims=True)


def markers(path):
    with path.open() as source:
        labels = source.readline().strip().split(",")[::3]
        xyz = np.loadtxt(source, delimiter=",").reshape(-1, len(labels), 3)

    def point(name):
        return xyz[:, labels.index(name + "-X")]

    origin = point("Marker1")
    longitudinal = unit(origin - point("Marker3"))
    up = unit(np.cross(longitudinal, point("Marker2") - origin))
    across = unit(np.cross(up, longitudinal))

    def project(points):
        delta = points.mean(axis=1) - origin
        return [(delta * axis).sum(axis=1) for axis in (across, longitudinal)]

    wrist, _ = project(xyz[:, [i for i, s in enumerate(labels) if s.startswith("R-Wan")]])
    hand, along = project(np.stack([point("R-B3"), point("R-C3")], axis=1))
    for start, stop in [(180, 714), (720, 1800), (1800, 1921)]:
        x, z = hand[start:stop], along[start:stop]
        ratio = np.std(wrist[start:stop]) / np.std(x)
        slope = np.degrees(np.arctan(np.polyfit(x, z, 1)[0]))
        # Require at least 5 mm of travel on either side within eight frames.
        dx = np.diff(x)
        turns = [i for i in np.flatnonzero(dx[1:] * dx[:-1] < 0) + 1
                 if 8 < i < len(dx) - 8 and
                 min(abs(x[i] - x[i - 8]), abs(x[i] - x[i + 8])) > 5]
        gap = 1000 * np.median(np.diff(turns)) / 120
        print(f"{start}..{stop-1}  wrist/hand {ratio:.3f}  slope {slope:.1f}°  "
              f"{len(turns)} turns  median interval {gap:.1f} ms")


def acoustic(folder):
    gaps, periods = [], []
    count = 0
    for path in sorted(folder.glob("*.strums")):
        events = np.loadtxt(path, usecols=0, ndmin=1)
        ticks = np.loadtxt(path.with_suffix(".csv"), delimiter=",", usecols=0)
        count += len(events)
        gaps.extend(np.diff(events))
        periods.extend(np.diff(ticks))
    low, mid, high = 1000 * np.percentile(gaps, [5, 50, 95])
    print(f"{count} labels  median sensor interval {1000*np.median(periods):.2f} ms  "
          f"stroke gaps p5/50/95 {low:.0f}/{mid:.0f}/{high:.0f} ms  "
          f"{sum(gap < 0.18 for gap in gaps)} under 180 ms")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("marker_csv", type=Path)
    parser.add_argument("sensor_folder", type=Path)
    args = parser.parse_args()
    markers(args.marker_csv)
    acoustic(args.sensor_folder)
