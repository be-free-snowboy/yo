#!/usr/bin/env python3
"""Which comparison survives a re-placed phone? Usage: python judge.py <folder with sets>

Nothing is tuned here: the rule in measures.py was fixed on real people.
"""
import json
import pathlib
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from measures import REFERENCE, STRICTNESS, angles, compare, limit, movement, per_rep, reps

warnings.filterwarnings("ignore")
JUDGE = {  # What a coach would say, and the angle that shows it.
    ("squat", "trunk"): "trunk", ("squat", "side"): "trunk", ("squat", "depth"): "knee",
    ("shoulder", "trunk"): "trunk", ("shoulder", "side"): "trunk", ("shoulder", "depth"): "elbow",
    ("bicepcurl", "trunk"): "trunk", ("bicepcurl", "side"): "trunk", ("bicepcurl", "depth"): "elbow",
    ("pushup", "trunk"): "line", ("pushup", "depth"): "elbow",
}
ASPECT = 288 / 384
TURNS = ("same", 0, 5, 10, 15, 20, 30, 45)
CLEAR = 15


def turned(world):
    """How far the body is turned from facing the camera, in degrees, from hips and shoulders."""
    across = np.nanmedian(world[:, 11] - world[:, 12] + world[:, 23] - world[:, 24], 0)
    return float(np.degrees(np.arctan2(across[2], across[0])))


def gravity_level(points, camera):
    """Undoes the tilt that the phone's gravity sensor knows. `points` in picture heights."""
    f = 0.5 / np.tan(np.radians(camera["fovy"]) / 2)
    e = np.arctan2(camera["look"] - camera["lens"], camera["distance"])
    x, y = (points[..., 0] - ASPECT / 2) / f, (points[..., 1] - 0.5) / f
    down, ahead = y * np.cos(e) - np.sin(e), y * np.sin(e) + np.cos(e)
    return np.stack([x / ahead, down / ahead], -1)


def summary(move, camera, t, p, w):
    """Per repetition: every angle at the far end, read in each of the ways to be compared."""
    t, p, w = (x.astype(float) for x in (t, p, w))
    if np.isnan(p[:, 0, 0]).mean() > 0.4 or np.isnan(p[:8, 0, 0]).all():
        return {}
    picture = p[:, :, :2] * [ASPECT, 1]
    flat = angles(picture, p[:, :, 2])
    level = movement(p, move, flat)
    if np.isnan(level).any():
        return {}
    cycles = reps(t, level)
    out = {"reps": len(cycles), "turn": turned(w[:8])}
    for name, v in (("flat", flat), ("level", angles(gravity_level(picture, camera), p[:, :, 2])),
                    ("space", angles(w, p[:, :, 2]))):
        r = per_rep(t, level, cycles, v)
        out[name] = {k: x[0] for k, x in r.items()}
        if name == "flat":
            out["change"] = {k: x[1] for k, x in r.items()}
    return out


def read(path):
    z = np.load(path)
    r = json.loads(str(z["meta"]))
    for i, s in enumerate(r["sets"]):
        s |= summary(r["move"], s["camera"], z[f"t{i}"], z[f"p{i}"], z[f"w{i}"])
    return r


WAYS = {  # name: (which angles, strictness)
    "stored": ("level", STRICTNESS["stored"]),
    "stored, no gravity": ("flat", STRICTNESS["stored, no gravity"]),
    "stored, 3D": ("space", STRICTNESS["stored"]),
    "session": ("flat", STRICTNESS["session"]),
}


def upper(k, n):
    """95 % upper limit of a rate (Wilson)."""
    if n == 0:
        return 1.0
    z, p = 1.96, k / n
    return (p + z * z / 2 / n + z * np.sqrt(p * (1 - p) / n + z * z / 4 / n / n)) / (1 + z * z / n)


def verdicts(path):
    """One row per set and per thing a coach could say: spoke or not, silent or not."""
    r = read(path)
    home, sets, rows = r["sets"][0], r["sets"][1:], []
    faults = [f for f in ("trunk", "side", "depth") if any((s["fault"] or [""])[0] == f for s in sets)]
    for clean, faulty in zip(sets[0::2], sets[1::2]):
        for s in (clean, faulty):
            for fault in faults:
                if s["fault"] and s["fault"][0] != fault:
                    continue
                angle = JUDGE[r["move"], fault]
                for way, (kind, strictness) in WAYS.items():
                    spoke, silent = None, True
                    # In a session the set opens cleanly and the fault starts afterwards.
                    base = clean if way == "session" else home
                    if base.get("reps", 0) >= 4 and s.get("reps", 0) >= 4:
                        judged = s[kind][angle]
                        if way == "session" and s is clean:
                            judged = judged[REFERENCE:]
                        c = compare(base[kind][angle][:REFERENCE], judged)
                        allowed = c and limit(c[1], strictness)
                        if allowed:
                            spoke, silent = abs(c[0]) > allowed, False
                    rows.append(dict(
                        move=r["move"], view=r["view"], fault=fault, way=way, moved=s["kind"],
                        size=abs(s["fault"][1]) if s["fault"] else 0.0, spoke=spoke, silent=silent,
                        turn=abs((s.get("turn", np.nan) - home.get("turn", np.nan) + 180) % 360 - 180),
                    ))
    return rows


def rate(rows):
    seen = [r for r in rows if not r["silent"]]
    good = [r["spoke"] for r in seen if r["size"] == 0]
    bad = [r["spoke"] for r in seen if r["size"] >= CLEAR]
    ok = good and bad and np.mean(good) <= 0.05 and upper(sum(good), len(good)) <= 0.10 and np.mean(bad) >= 0.8
    quiet = np.mean([r["silent"] for r in rows]) if rows else 1.0
    return (f"false {sum(good)}/{len(good)} found {sum(bad)}/{len(bad)}"
            f"{f' silent {quiet:.0%}' if quiet > 0.05 else ''}{' PASS' if ok else ''}")


def main():
    with ProcessPoolExecutor() as pool:
        paths = sorted(pathlib.Path(sys.argv[1]).rglob("*.npz"))
        rows = [x for r in pool.map(verdicts, paths, chunksize=2) for x in r]
    print(len(paths), "person-exercise-views", len(rows), "verdicts")
    steps = {"still": ("same",), "0-5": (0, 5), "10-15": (10, 15), "20": (20,), "30": (30,), "45": (45,)}
    for way in WAYS:
        for fault in ("trunk", "side", "depth"):
            g = [r for r in rows if r["way"] == way and r["fault"] == fault]
            print("ALL", way, "|", fault, "|", " | ".join(f"{k}: {rate([r for r in g if r['moved'] in v])}" for k, v in steps.items()))
    for key in dict.fromkeys((r["way"], r["fault"], r["move"], r["view"]) for r in rows):
        g = [r for r in rows if (r["way"], r["fault"], r["move"], r["view"]) == key]
        print("EACH", *key, "|", " | ".join(f"{k}: {rate([r for r in g if r['moved'] in v])}" for k, v in steps.items()))
    # The phone cannot know how far it was moved, but it can ask the skeleton.
    for most in (8, 12, 16, 20, 25):
        g = [r for r in rows if r["way"] == "stored" and r["fault"] != "depth" and r["moved"] != "same" and r["turn"] <= most]
        print("GATE measured turn up to", most, rate(g), "| real turns let through",
              {t: f"{np.mean([r['turn'] <= most for r in rows if r['way'] == 'stored' and r['moved'] == t]):.0%}" for t in TURNS[1:]})


if __name__ == "__main__":
    main()
