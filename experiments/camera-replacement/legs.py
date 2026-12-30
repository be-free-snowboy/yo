#!/usr/bin/env python3
"""Does a body with fixed bones and planted feet make the squat knee trustworthy?

Usage: python legs.py <folder with sets>
"""
import json
import pathlib
import sys
import warnings
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from judge import ASPECT, CLEAR, upper
from legfit import bone_lengths, fit, knee
from measures import REFERENCE, STRICTNESS, angles, compare, finite, limit, movement, reps
from truth import replay

warnings.filterwarnings("ignore")
WAYS = ("picture", "model 3D", "planted fit", "truth")
USED = [(11, 12), (13, 14), (23, 24), (25, 26), (27, 28)]


def one(path):
    z = np.load(path)
    meta = json.loads(str(z["meta"]))
    true, sets, lengths = replay(path), [], None
    for i, s in enumerate(meta["sets"]):
        t, p, w = (z[f"{k}{i}"].astype(float) for k in "tpw")
        if np.isnan(p[:, 0, 0]).mean() > 0.4:
            sets.append(None)
            continue
        if i == 0:
            lengths = bone_lengths(w)
        if lengths is None:
            return meta, []
        focal = 0.5 / np.tan(np.radians(s["camera"]["fovy"]) / 2)
        rays = np.stack([(p[..., 0] - 0.5) * ASPECT, p[..., 1] - 0.5], -1) / focal
        v = p[:, :, 2]
        side = int(np.nanmean(v[:, [q[1] for q in USED]]) > np.nanmean(v[:, [q[0] for q in USED]]))
        flat = angles(p[:, :, :2] * [ASPECT, 1], v)
        level = movement(p, "squat", flat)
        cycles = [] if np.isnan(level).any() else reps(t, level)
        series = dict(zip(WAYS, (flat["knee"], angles(w, v)["knee"],
                                 knee(fit(rays, w, v, focal, lengths), side), knee(true[i], side))))
        clear = np.isfinite(flat["knee"])
        found = {}
        for way, x in series.items():
            near = [(np.abs(t - t[low]) <= 0.2) for _, low, _ in cycles]
            found[way] = np.array([
                np.median(x[m & clear]) if clear[m].mean() > 0.5 else np.nan for m in near
            ])
        sets.append(dict(kind=s["kind"], fault=s.get("fault"), values=found))
    return meta, sets


def main():
    paths = sorted(p for p in pathlib.Path(sys.argv[1]).rglob("*.npz") if "-squat-" in p.name)
    with ProcessPoolExecutor() as pool:
        everyone = list(pool.map(one, paths))
    print(len(paths), "person-views,", len({m["person"] for m, _ in everyone}), "people")
    for view in (None, "side", "diagonal", "front"):
        for way in WAYS:
            noise, shift, false, found, silent, asked = [], [], [], [], 0, 0
            for meta, sets in everyone:
                if (view and meta["view"] != view) or not sets or not sets[0]:
                    continue
                home = np.nanmedian(sets[0]["values"][way] - sets[0]["values"]["truth"])
                for i, s in enumerate(sets):
                    if not s:
                        continue
                    e = finite(s["values"][way] - s["values"]["truth"])
                    if len(e) >= 4:
                        noise.append(np.var(e, ddof=1))
                        if i % 2 and s["kind"] in (5, 10, 15, 20) and np.isfinite(home):
                            shift.append(abs(np.median(e) - home))
                    if not i % 2 or i == 0:
                        continue
                    own = s["values"][way]  # A clean set, and the faulty one filmed after it.
                    later = sets[i + 1] if i + 1 < len(sets) else None
                    trials = [(own[REFERENCE:], None)]
                    if later and later["fault"][0] == "depth" and later["fault"][1] >= CLEAR:
                        trials.append((later["values"][way], later["fault"]))
                    for judged, fault in trials:
                        asked += 1
                        c = compare(own[:REFERENCE], judged)
                        allowed = c and limit(c[1], STRICTNESS["session"])
                        if not allowed:
                            silent += 1
                        else:
                            (found if fault else false).append(abs(c[0]) > allowed)
            print(f"LEGS {view or 'all':8s} {way:11s} | noise {np.sqrt(np.mean(noise)):4.1f} | moved phone: median"
                  f" {np.median(shift):4.1f} p90 {np.percentile(shift, 90):4.1f} | this set's first 4: false"
                  f" {sum(false)}/{len(false)} (up to {upper(sum(false), len(false)):.0%}) found {sum(found)}/{len(found)}"
                  f" silent {silent / asked:.0%}")


if __name__ == "__main__":
    main()
