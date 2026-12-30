#!/usr/bin/env python3
"""Does "compared with your own repetitions" survive putting the phone down again?

Real people, real pictures. Usage: python evaluate.py <landmarkDir>
"""
import base64
import json
import lzma
import pathlib
import sys
import warnings
from collections import defaultdict

import numpy as np

from legfit import bone_lengths, fit, knee
from measures import (
    EXERCISES, QUIET, REFERENCE, STEADY, STRICTNESS, angles, compare, finite, limit, movement, per_rep, reps,
)

warnings.filterwarnings("ignore")
METHODS = ("flat", "flat-change", "space", "space-change")
MIN_REPS = 4
BODY = {e: "line" if e == "pushup" else "trunk" for e in EXERCISES}
LIMB = {e: {"squat": "knee", "abs": "hip"}.get(e, "elbow") for e in EXERCISES}


def gravity_level(points, aim, aspect):
    """Undoes tilt and roll, which the phone's gravity sensor knows. Pan and zoom stay."""
    f = 0.75 * max(aspect[0], 1)
    tilt, roll = np.radians(aim[1]), np.radians(aim[2])
    c, s = np.cos, np.sin
    rx = np.array([[1, 0, 0], [0, c(tilt), -s(tilt)], [0, s(tilt), c(tilt)]])
    rz = np.array([[c(roll), -s(roll), 0], [s(roll), c(roll), 0], [0, 0, 1]])
    centre = aspect / 2
    ray = np.concatenate([(points - centre) / f, np.ones(points.shape[:-1] + (1,))], -1)
    ray = ray @ (rz @ rx)  # Row vectors: this applies the inverse rotation.
    return ray[..., :2] / ray[..., 2:] * f + centre


def planted_knee(p, world, aim, aspect, t, cycles, c):
    """Knee per repetition from the fit with fixed bones and planted feet (legfit.py)."""
    f = 0.75 * max(aspect[0], 1) * aim[3]  # The lens is not known; the app will know it.
    rays = (p[:, :, :2] * aspect - aspect / 2) / f
    v = p[:, :, 3]
    used = [(11, 12), (13, 14), (23, 24), (25, 26), (27, 28)]
    side = int(np.nanmean(v[:, [q[1] for q in used]]) > np.nanmean(v[:, [q[0] for q in used]]))
    clear = np.isfinite(angles(p[:, :, :2] * aspect, v)["knee"])
    x = knee(fit(rays, world[c], v, f, bone_lengths(world[0])), side)
    near = [np.abs(t - t[low]) <= 0.2 for _, low, _ in cycles]
    return np.array([np.median(x[m & clear]) if clear[m].mean() > 0.5 else np.nan for m in near])


def load(path):
    z = np.load(path)
    exercise, view, person, quality = path.stem.split("-")
    exercise = {"bicep": "bicepcurl"}.get(exercise, exercise)
    t, p, world = z["t"] / 1000, z["p"], z["world"].astype(float)
    aspect = np.array([float(z["aspect"]), 1.0])
    cameras = []
    base = None
    for c in range(len(p)):
        flat = angles(p[c, :, :, :2] * aspect, p[c, :, :, 3])
        level_picture = angles(gravity_level(p[c, :, :, :2] * aspect, z["aims"][c], aspect), p[c, :, :, 3])
        if c == 0:
            level = movement(p[c, :, :, :2], exercise, flat)
            if np.isnan(level).any():
                return None
            cycles = reps(t, level)
            shoulders, hips = p[c, :, 11:13, 1].mean(1), p[c, :, 23:25, 1].mean(1)
            if exercise != "pushup" and np.nanmean(shoulders > hips) > 0.1:
                return None
            base = level, cycles
        # The same repetitions in every camera: what differs is the camera alone.
        level, cycles = base
        found = {}
        for method, values in (("flat", flat), ("level", level_picture), ("space", None)):
            if values is None:
                values = angles(world[c], p[c, :, :, 3])
            r = per_rep(t, level, cycles, values)
            found[method] = {k: v[0] for k, v in r.items()}
            found[method + "-change"] = {k: v[1] for k, v in r.items()}
        if exercise == "squat":
            found["planted"] = {"knee": planted_knee(p[c], world, z["aims"][c], aspect, t, cycles, c)}
        cameras.append(found)
    return dict(
        exercise=exercise, view=view, person=int(person), quality=quality, level=level, t=t,
        cameras=cameras, reps=len(cycles),
    )


def knees(clips):
    """Squat knees of real people, in the picture and through the planted fit."""
    squats = {k: c for k, c in clips.items() if k[0] == "squat"}
    for way in ("flat", "space", "planted"):
        shift = [
            abs(np.nanmedian(camera[way]["knee"]) - np.nanmedian(c["cameras"][0][way]["knee"]))
            for c in squats.values() for camera in c["cameras"][1:]
        ]
        shift = finite(shift)
        for quality in ("good", "bad"):
            rows = [
                compare(camera[way]["knee"][:REFERENCE], camera[way]["knee"][REFERENCE:])
                for k, c in squats.items() if k[3] == quality for camera in c["cameras"]
            ]
            rows = [r for r in rows if r]
            heard = [(d, limit(w, STRICTNESS["session"])) for d, w in rows if w <= QUIET]
            false = sum(abs(d) > most for d, most in heard)
            hit = np.mean([x for d, most in heard for x in (d + 15 > most, d - 15 < -most)])
            print(f"KNEE {way} | camera re-aimed: median {np.median(shift):.1f} p90 {np.percentile(shift, 90):.1f}"
                  f" | {quality} clips: wobble {np.median([w for _, w in rows]):.1f} false {false}/{len(heard)}"
                  f" found {hit:.0%} silent {1 - len(heard) / len(rows):.0%}")


def main():
    clips = {}
    for path in sorted(pathlib.Path(sys.argv[1]).rglob("*.npz")):
        c = load(path)
        if c and c["reps"] >= MIN_REPS:
            clips[c["exercise"], c["view"], c["person"], c["quality"]] = c
    print(len(clips), "usable clips")
    if "--tables" in sys.argv:  # The angles per repetition, small enough for a log.
        table = {
            "-".join(map(str, k)): [
                {m: {a: np.round(x, 1).tolist() for a, x in v.items()} for m, v in camera.items()}
                for camera in c["cameras"]
            ]
            for k, c in clips.items()
        }
        packed = base64.b64encode(lzma.compress(json.dumps(table).encode(), preset=9)).decode()
        for i in range(0, len(packed), 8000):
            print("TABLE", packed[i : i + 8000])
        return

    if "--knees" in sys.argv:
        return knees(clips)

    # 1. Were the three views filmed at the same time? Then they are one movement seen by
    #    three cameras, which is the strongest test there is.
    together = defaultdict(list)
    for (e, v, p, q), c in clips.items():
        for other in ("side", "diagonal"):
            o = clips.get((e, other, p, q))
            if o is None or v == other or (v == "diagonal" and other == "side"):
                continue
            n = 15 * 60
            grid = np.arange(0, min(c["t"][-1], o["t"][-1]), 1 / 15)[:n]
            a = np.interp(grid, c["t"], c["level"])
            b = np.interp(grid, o["t"], o["level"])
            a, b = (x - x.mean() for x in (a, b))
            r = np.correlate(a, b, "full") / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9)
            together[v, other].append((r.max(), abs(np.argmax(r) - len(b) + 1) / 15, c["reps"] - o["reps"]))
    for k, x in together.items():
        x = np.array(x)
        print("TOGETHER", k, len(x), "peak correlation quartiles", np.percentile(x[:, 0], [25, 50, 75]).round(2),
              "lag s", np.percentile(x[:, 1], [25, 50, 75]).round(1), "same rep count", (x[:, 2] == 0).mean().round(2))

    # 2. How far does a re-aimed camera move each angle, for the same repetitions?
    moved = defaultdict(list)
    spread = defaultdict(list)
    for (e, v, p, q), c in clips.items():
        for m in EXERCISES[e][1]:
            for method in ("flat", "flat-change", "level"):
                a = c["cameras"][0][method][m]
                spread[e, v, method, m].append(np.nanstd(a, ddof=1))
                for other in c["cameras"][1:]:
                    d = np.nanmedian(other[method][m]) - np.nanmedian(a)
                    if not np.isnan(d):
                        moved[e, v, method, m].append(d)
            a = c["cameras"][0]["space"][m]
            spread[e, v, "space", m].append(np.nanstd(a, ddof=1))
    for k in sorted(moved):
        d = np.abs(moved[k])
        print("AIM", *k, "n", len(d), "median", d.mean().round(1) if len(d) else "-", np.median(d).round(1),
              "p90", np.percentile(d, 90).round(1), "rep spread", np.nanmedian(spread[k]).round(1))

    # 3. The rule. Nothing changed between a reference and the repetitions after it, so every
    #    remark is a false alarm; the same distance plus 15 degrees is a fault that must be
    #    found. Strictness is fixed on good clips; bad clips are judged once.
    ways = {"stored": ("level", True), "stored, no gravity": ("flat", True), "session": ("flat", False)}
    for way, (method, stored) in ways.items():
        for part, chosen in (("body line", BODY), ("limb", LIMB)):
            found = {"good": [], "bad": []}
            for (e, v, p, q), c in clips.items():
                m = chosen[e]
                if e == "pushup" and v == "front":
                    continue  # Experiment 1: a push-up cannot be read from the front.
                for n, camera in enumerate(c["cameras"]):
                    if stored and n == 0:
                        continue
                    x = (c["cameras"][0] if stored else camera)[method][m][:REFERENCE]
                    found[q].append((e, v, p, compare(x, camera[method][m][REFERENCE:])))
            steady = [r[3] for r in found["good"] if r[3] and r[3][1] <= QUIET]
            fitted = np.quantile([abs(d) / max(STEADY, w) for d, w in steady], 0.95)
            strictness = STRICTNESS[way] if part == "body line" else fitted
            print(f"RULE {way} | {part} | strictness from good clips {fitted:.2f}, used {strictness:.2f}")
            total = []
            for e in EXERCISES:
                for v in ("front", "diagonal", "side"):
                    possible = [r for r in found["bad"] if r[:2] == (e, v) and r[3]]
                    rows = [(r[2], r[3][0], limit(r[3][1], strictness)) for r in possible]
                    heard = [r for r in rows if r[2]]
                    if not heard:
                        continue
                    false = sum(abs(d) > most for _, d, most in heard)
                    hit = [x for _, d, most in heard for x in (d + 15 > most, d - 15 < -most)]
                    total.append((false, len(heard), sum(hit), len(hit), len(rows)))
                    print(f"  {e} {v}: people {len({r[0] for r in heard})} false {false}/{len(heard)}"
                          f" found {np.mean(hit):.0%} silent {1 - len(heard) / len(rows):.0%}")
            f, n, h, hn, every = np.sum(total, 0)
            print(f"  ALL: false {f}/{n} = {f / n:.1%}, found {h / hn:.0%}, silent {1 - n / every:.0%}")

            if part == "limb":
                continue
            # An exercise the rule has never met: strictness from the other six.
            for e in EXERCISES:
                others = [r[3] for r in found["good"] if r[0] != e and r[3] and r[3][1] <= QUIET]
                blind = np.quantile([abs(d) / max(STEADY, w) for d, w in others], 0.95)
                heard = [r[3] for q in found.values() for r in q if r[0] == e and r[3] and r[3][1] <= QUIET]
                false = [abs(d) > limit(w, blind) for d, w in heard]
                hit = [x for d, w in heard for x in (d + 15 > limit(w, blind), d - 15 < -limit(w, blind))]
                print(f"  NEVER MET {e}: false {sum(false)}/{len(false)} = {np.mean(false):.1%}, found {np.mean(hit):.0%}")
            # Clips of one person belong together: resample people, not clips.
            heard = [(r[2], *r[3]) for r in found["bad"] if r[3] and r[3][1] <= QUIET]
            person = {p: [abs(d) > limit(w, strictness) for q, d, w in heard if q == p] for p, _, _ in heard}
            rng = np.random.default_rng(0)
            draws = [
                np.mean(np.concatenate([person[p] for p in rng.choice(list(person), len(person))]))
                for _ in range(4000)
            ]
            low, high = np.percentile(draws, [2.5, 97.5])
            sizes = {
                z: np.mean([x for _, d, w in heard for x in (d + z > limit(w, strictness), d - z < -limit(w, strictness))])
                for z in (5, 8, 10, 12, 15, 20)
            }
            print(f"  {len(person)} people, false {low:.1%} to {high:.1%}, found by size",
                  " ".join(f"{z}:{x:.0%}" for z, x in sizes.items()))
    knees(clips)


if __name__ == "__main__":
    main()
