"""Angles, repetitions and the three ways to compare a set with the user's own reference."""
import numpy as np

SH, EL, WR, HI, KN, AN = (11, 12), (13, 14), (15, 16), (23, 24), (25, 26), (27, 28)
MIN_VISIBILITY = 0.5
#            what moves   how it is read       angles worth coaching
EXERCISES = {
    "squat": ("hip_height", ("knee", "hip", "trunk")),
    "pushup": ("shoulder_height", ("elbow", "line", "hip")),
    "shoulder": ("wrist_height", ("elbow", "arm", "trunk")),
    "bicepcurl": ("elbow", ("elbow", "arm", "trunk")),
    "tricep": ("elbow", ("elbow", "arm", "trunk")),
    "back": ("elbow", ("elbow", "arm", "trunk", "hip")),
    "abs": ("trunk", ("trunk", "hip")),
}


def angle(a, b, c):
    u, v = a - b, c - b
    cos = (u * v).sum(-1) / (np.linalg.norm(u, axis=-1) * np.linalg.norm(v, axis=-1) + 1e-9)
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))


def smooth(x, width):
    ok = ~np.isnan(x)
    if ok.sum() < 2:
        return np.full(len(x), np.nan)
    x = np.interp(np.arange(len(x)), np.flatnonzero(ok), x[ok])
    return np.convolve(np.pad(x, width // 2, mode="edge"), np.ones(width) / width, "valid")[: len(x)]


def angles(points, visibility):
    """Every angle, from picture coordinates (n, 33, 2) or metric ones (n, 33, 3).

    `y` points down in both. Limbs come from the side the model sees better, for the whole
    clip; an angle whose joints are unclear is NaN: unseen is never judged.
    """
    used = [j for pair in (SH, EL, HI, KN, AN) for j in pair]
    left, right = used[0::2], used[1::2]
    side = int(np.nanmean(visibility[:, right]) > np.nanmean(visibility[:, left]))

    def j(pair):
        return points[:, pair[side]]

    def mid(pair):
        return (points[:, pair[0]] + points[:, pair[1]]) / 2

    def clear(*pairs):
        seen = (visibility[:, [q[side] for q in pairs]] >= MIN_VISIBILITY).all(1)
        return np.where(seen, 0.0, np.nan)

    up = np.zeros(points.shape[-1])
    up[1] = -1
    trunk = mid(SH) - mid(HI)
    return {
        "knee": angle(j(HI), j(KN), j(AN)) + clear(HI, KN, AN),
        "hip": angle(j(SH), j(HI), j(KN)) + clear(SH, HI, KN),
        "elbow": angle(j(SH), j(EL), j(WR)) + clear(SH, EL, WR),
        "arm": angle(j(EL), j(SH), j(HI)) + clear(EL, SH, HI),
        "line": 180 - angle(j(SH), j(HI), j(AN)) + clear(SH, HI, AN),
        "trunk": np.degrees(
            np.arccos(np.clip(trunk @ up / (np.linalg.norm(trunk, axis=-1) + 1e-9), -1, 1))
        )
        + clear(SH, HI),
    }


def movement(points, exercise, flat):
    """1 at rest, 0 at the far end."""
    kind = EXERCISES[exercise][0]

    def y(pair):
        return -(points[:, pair[0], 1] + points[:, pair[1], 1]) / 2

    if kind == "hip_height":
        x = y(HI) - y(AN)
    elif kind == "shoulder_height":
        x = y(SH) - y(WR)
    elif kind == "wrist_height":
        x = -(y(WR) - y(SH))
    elif kind == "trunk":
        x = -flat["trunk"]
    else:
        x = flat["elbow"]
    x = smooth(x, 7)
    lo, hi = np.nanpercentile(x, [3, 97])
    return (x - lo) / (hi - lo + 1e-9)


def reps(t, level, start_low=0.4, end_high=0.7):
    found, start, low, top = [], None, None, 0
    for i, x in enumerate(level):
        if start is None:
            if x > end_high:
                top = i
            elif x < start_low:
                start, low = top, i
        else:
            if x < level[low]:
                low = i
            if x > end_high:
                if t[i] - t[start] >= 0.6:
                    found.append((start, low, i))
                start, top = None, i
    return found


def per_rep(t, level, cycles, values):
    """{measure: (value at the far end, change from the rep's own start)} arrays over reps."""
    out = {}
    for name, v in values.items():
        far, change = [], []
        for start, low, _ in cycles:
            a, b = np.abs(t - t[low]) <= 0.2, np.abs(t - t[start]) <= 0.2
            seen = np.isnan(v[a]).mean() <= 0.5 and np.isnan(v[b]).mean() <= 0.5
            far.append(np.nanmedian(v[a]) if seen else np.nan)
            change.append(np.nanmedian(v[a]) - np.nanmedian(v[b]) if seen else np.nan)
        out[name] = np.array(far), np.array(change)
    return out


# The one rule for every exercise, person and view. Its numbers were fixed on the good clips of
# real people (evaluate.py) before the bad clips and the rendered people were judged with it.
REFERENCE, WINDOW = 4, 3  # repetitions that make a reference; repetitions behind a verdict
QUIET = 6.0  # a reference that wobbles more than this many degrees is no reference
STEADY, LEAST = 2.0, 3.0
STRICTNESS = {"stored": 2.72, "stored, no gravity": 3.15, "session": 2.18}


def finite(x):
    x = np.asarray(x, float)
    return x[np.isfinite(x)]


def compare(reference, judged):
    """(distance in degrees, wobble of the reference), or None where there is too little to see."""
    r, j = finite(reference), finite(judged)[:WINDOW]
    if len(r) < REFERENCE - 1 or len(j) < 2:
        return None
    return float(np.median(j) - np.median(r)), float(np.std(r, ddof=1))


def limit(wobble, strictness):
    """Degrees a set may differ before the coach speaks; None means the coach stays silent."""
    return None if wobble > QUIET else max(LEAST, strictness * max(STEADY, wobble))
