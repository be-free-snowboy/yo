#!/usr/bin/env python3
"""Applies the protocol of README.md to the extracted landmarks.

Usage: python evaluate.py <landmarkDir> [results.json]
Needs numpy only.
"""
import json
import pathlib
import re
import sys
from collections import defaultdict

import numpy as np

DEV_PEOPLE = 8
VIEWS = {"front": r"front", "side": r"side", "diagonal": r"diag"}
SH, EL, WR, HI, KN, AN = (11, 12), (13, 14), (15, 16), (23, 24), (25, 26), (27, 28)
# The app ignores a joint the model is this unsure of (packages/motion, MIN_VISIBILITY).
MIN_VISIBILITY = 0.5
# measure -> the direction that counts as a fault for the absolute reference (+1: larger)
MEASURES = {
    "squat": {"knee": +1, "lean": +1},
    "pushup": {"elbow": +1, "line": +1},
}


def parse(stem):
    s = stem.lower()
    exercise = "squat" if "squat" in s else "pushup"
    quality = "bad" if "bad" in s else "good" if "good" in s else None
    view = next((v for v, pattern in VIEWS.items() if re.search(pattern, s)), None)
    person = re.search(r"\d+", s)
    return exercise, quality, view, int(person.group()) if person else None


def angle(a, b, c):
    u, v = a - b, c - b
    cos = (u * v).sum(-1) / (np.linalg.norm(u, axis=-1) * np.linalg.norm(v, axis=-1) + 1e-9)
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))


def smooth(x, width):
    x = np.interp(np.arange(len(x)), np.flatnonzero(~np.isnan(x)), x[~np.isnan(x)])
    pad = np.pad(x, width // 2, mode="edge")
    return np.convolve(pad, np.ones(width) / width, "valid")[: len(x)]


def signals(clip, exercise):
    """Time, the movement's phase signal (1 = top, 0 = bottom) and the measures."""
    t, p, aspect = clip["t"] / 1000, clip["p"], float(clip["aspect"])
    ok = ~np.isnan(p[:, 0, 0])
    if ok.mean() < 0.5 or len(t) < 45:
        return None
    xy = p[:, :, :2] * np.array([aspect, 1])
    used = (SH, HI, KN, AN) if exercise == "squat" else (SH, EL, WR, HI, AN)
    side = int(np.nanmean([p[:, j[1], 3] for j in used]) > np.nanmean([p[:, j[0], 3] for j in used]))

    def j(pair):
        return xy[:, pair[side]]

    def clear(*pairs):
        """The measure where its joints are clear, NaN elsewhere: unseen is not judged."""
        return np.where((p[:, [q[side] for q in pairs], 3] >= MIN_VISIBILITY).all(1), 0, np.nan)

    def mid(pair):
        return (xy[:, pair[0]] + xy[:, pair[1]]) / 2

    torso = np.nanmedian(np.linalg.norm(mid(SH) - mid(HI), axis=-1))
    if exercise == "squat":
        height = (mid(AN)[:, 1] - mid(HI)[:, 1]) / torso
        trunk = mid(SH) - mid(HI)
        values = {
            "knee": angle(j(HI), j(KN), j(AN)) + clear(HI, KN, AN),
            "lean": np.degrees(np.arctan2(np.abs(trunk[:, 0]), -trunk[:, 1])) + clear(SH, HI),
        }
    else:
        height = (mid(WR)[:, 1] - mid(SH)[:, 1]) / torso
        values = {
            "elbow": angle(j(SH), j(EL), j(WR)) + clear(SH, EL, WR),
            "line": 180 - angle(j(SH), j(HI), j(AN)) + clear(SH, HI, AN),
        }
    # Read upside down for part of the clip: the model lost the body, whatever the numbers
    # say. Trunk up in a squat, hands below the shoulders in a push-up.
    if np.nanmean(mid(SH)[:, 1] > mid(HI)[:, 1] if exercise == "squat" else height < 0) > 0.1:
        return None
    width = 7
    height = smooth(height, width)
    return t, height, values


def reps(t, height):
    """(start, bottom, end) indices of every down-and-up movement."""
    lo, hi = np.percentile(height, [3, 97])
    if hi - lo < 0.12:
        return []
    level = (height - lo) / (hi - lo)
    found, start, low, last_top = [], None, None, 0
    for i, x in enumerate(level):
        if start is None:
            if x > 0.7:
                last_top = i
            elif x < 0.4:
                start, low = last_top, i
        else:
            if x < level[low]:
                low = i
            if x > 0.7:
                if t[i] - t[start] >= 0.5:
                    found.append((start, low, i))
                start, last_top = None, i
    return found


def measure(clip, exercise):
    s = signals(clip, exercise)
    if s is None:
        return None
    t, height, values = s
    rows = []
    for start, low, end in reps(t, height):
        window = np.abs(t - t[low]) <= 0.2
        if any(np.isnan(v[window]).mean() > 0.5 for v in values.values()):
            continue
        rows.append(
            {
                **{k: float(np.nanmedian(v[window])) for k, v in values.items()},
                "range": float(height[start : end + 1].max() - height[low]),
                "seconds": float(t[end] - t[start]),
            }
        )
    return rows


def auc(good, bad):
    g, b = np.asarray(good), np.asarray(bad)
    if not len(g) or not len(b):
        return float("nan")
    d = b[:, None] - g[None, :]
    return float((d > 0).mean() + 0.5 * (d == 0).mean())


def main():
    clips = defaultdict(dict)
    for path in sorted(pathlib.Path(sys.argv[1]).rglob("*.npz")):
        exercise, quality, view, person = parse(path.stem)
        if None in (quality, view, person):
            print("unreadable name:", path.stem)
            continue
        rows = measure(np.load(path), exercise)
        clips[exercise, view][person, quality] = rows
        flat = "no body" if rows is None else " ".join(
            "/".join(f"{r[m]:.0f}" for m in MEASURES[exercise]) for r in rows
        )
        print(f"CLIP {exercise} {view} p{person} {quality}: {0 if rows is None else len(rows)} reps  {flat}")

    results = []
    for (exercise, view), group in sorted(clips.items()):
        people = sorted({p for p, _ in group})
        dev, test = people[:DEV_PEOPLE], people[DEV_PEOPLE:]

        def rows(p, q):
            r = group.get((p, q)) or []
            return r if len(r) >= 3 else None

        def middle(p, q, m, part=slice(None)):
            r = rows(p, q)
            return None if r is None else float(np.median([x[m] for x in r[part]]))

        usable = [p for p in people if rows(p, "good") and rows(p, "bad")]
        absolute, relative = {}, {}
        for m, sign in MEASURES[exercise].items():
            absolute[m] = max(
                (sign * middle(p, "good", m) for p in dev if rows(p, "good")), default=np.inf
            )
            relative[m] = max(
                (
                    abs(
                        middle(p, "good", m, slice(None, None, 2))
                        - middle(p, "good", m, slice(1, None, 2))
                    )
                    for p in dev
                    if rows(p, "good")
                ),
                default=np.inf,
            )

        def abs_fault(p, q):
            return any(
                s * middle(p, q, m) > absolute[m] for m, s in MEASURES[exercise].items()
            )

        def rel_fault(p):
            return any(
                abs(middle(p, "bad", m) - middle(p, "good", m)) > relative[m]
                for m in MEASURES[exercise]
            )

        def rel_false(p):
            return any(
                abs(
                    middle(p, "good", m, slice(None, None, 2))
                    - middle(p, "good", m, slice(1, None, 2))
                )
                > relative[m]
                for m in MEASURES[exercise]
            )

        good = [p for p in test if rows(p, "good")]
        bad = [p for p in test if rows(p, "bad")]
        pair = [p for p in test if p in usable]
        spread = {
            m: float(
                np.median([np.std([x[m] for x in rows(p, "good")], ddof=1) for p in people if rows(p, "good")])
            )
            for m in MEASURES[exercise]
        }
        both = [p for p in people if p in usable]
        # How the "bad" clip differs from the same person's good one: +/- per measure.
        shifts = {
            m: [round(middle(p, "bad", m) - middle(p, "good", m), 1) for p in both]
            for m in MEASURES[exercise]
        }
        results.append(
            {
                "unreadable": sum(r is None for r in group.values()),
                "clips": len(group),
                "shifts": shifts,
                "exercise": exercise,
                "view": view,
                "people": len(people),
                "spread_deg": spread,
                "absolute_limits": absolute,
                "relative_limits": relative,
                "absolute": {
                    "good_flagged": sum(abs_fault(p, "good") for p in good),
                    "good": len(good),
                    "bad_found": sum(abs_fault(p, "bad") for p in bad),
                    "bad": len(bad),
                },
                "relative": {
                    "good_flagged": sum(rel_false(p) for p in good),
                    "good": len(good),
                    "bad_found": sum(rel_fault(p) for p in pair),
                    "bad": len(pair),
                },
                "auc": {
                    m: auc(
                        [middle(p, "good", m) for p in good], [middle(p, "bad", m) for p in bad]
                    )
                    for m in [*MEASURES[exercise], "range", "seconds"]
                },
            }
        )
    for r in results:
        print("RESULT", json.dumps(r))
    if len(sys.argv) > 2:
        pathlib.Path(sys.argv[2]).write_text(json.dumps(results, indent=4) + "\n")


if __name__ == "__main__":
    main()
