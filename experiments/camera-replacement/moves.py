"""Exercises as joint positions over a repetition, with faults of a chosen size in degrees."""
import numpy as np


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def phase(p, down=0.42, hold=0.10):
    return smooth(p / down) if p < down else 1.0 if p < down + hold else 1 - smooth((p - down - hold) / (0.95 - down - hold))


def knee_between(hip, ankle, thigh, shin, forward):
    d = ankle - hip
    n = min(np.linalg.norm(d), (thigh + shin) * 0.9995)
    u = d / np.linalg.norm(d)
    a = (thigh**2 - shin**2 + n**2) / (2 * n)
    f = forward - u * (forward @ u)
    f = f / (np.linalg.norm(f) + 1e-9)
    return hip + u * a + f * np.sqrt(max(thigh**2 - a**2, 0))


def upright(b, hip, lean, ankles, arms, side=0.0, knees_out=0.15):
    """A standing figure: trunk `lean` forward, `side` to the left; arms = (raise, elbow, out)."""
    lean, side = np.radians(lean), np.radians(side)
    axis = np.array([np.sin(lean), np.sin(side), np.cos(lean) * np.cos(side)])
    axis /= np.linalg.norm(axis)
    left = np.array([0, np.cos(side), -np.sin(side)])
    j = {"pelvis": hip, "chest": hip + axis * b.torso}
    j["neck"] = j["chest"] + axis * b.neck
    j["head"] = j["neck"] + np.array([0.02, 0, b.head * 1.1])
    j["gaze"] = np.array([np.cos(lean * 0.3), 0, -np.sin(lean * 0.3)])
    for s, k in (("L", 1), ("R", -1)):
        j["hip" + s] = hip + left * k * b.hips * 0.8
        j["ankle" + s] = ankles[0 if k > 0 else 1]
        out = np.array([1, k * knees_out, 0])
        j["knee" + s] = knee_between(j["hip" + s], j["ankle" + s], b.thigh, b.shin, out / np.linalg.norm(out))
        j["toe" + s] = j["ankle" + s] + np.array([b.foot, k * 0.03, 0])
        j["sole" + s] = np.array([0, 0, 1.0])
        j["shoulder" + s] = j["chest"] - axis * 0.03 + left * k * b.shoulders * 0.9
        lift, elbow, away = (np.radians(v) for v in arms)
        # Raised forwards by `lift` from hanging down, opened sideways by `away`.
        d = np.array([np.sin(lift) * np.cos(away), k * np.sin(away) * max(np.sin(lift), 0.15), -np.cos(lift)])
        d /= np.linalg.norm(d)
        j["elbow" + s] = j["shoulder" + s] + d * b.upper
        g = lift + elbow
        e = np.array([np.sin(g) * np.cos(away * 0.5), k * np.sin(away * 0.5) * 0.5, -np.cos(g)])
        j["wrist" + s] = j["elbow" + s] + e / np.linalg.norm(e) * b.fore
    j["centre"] = np.array([0.0, 0, 0])
    return j


def squat(b, x, depth=0.0, trunk=0.0, side=0.0):
    """`x` 0 standing, 1 at the bottom. `depth` degrees less knee bend, `trunk` degrees more lean."""
    bend = np.radians((95 - depth) * x + 4)
    a = b.thigh * np.sin(bend * 0.55), b.shin * np.sin(bend * 0.45)
    h = b.thigh * np.cos(bend * 0.55) + b.shin * np.cos(bend * 0.45)
    hip = np.array([a[1] - a[0], 0, b.ankle + h])
    feet = np.array([[0, b.hips * 1.2, b.ankle], [0, -b.hips * 1.2, b.ankle]])
    return upright(b, hip, 3 + (32 + trunk) * x, feet, (5 + 75 * x, 8, 5), side * x)


def press(b, x, depth=0.0, trunk=0.0, side=0.0):
    """Dumbbells from the shoulders to overhead; `depth` degrees short of straight arms."""
    hip = np.array([0, 0, b.ankle + (b.thigh + b.shin) * 0.995])
    feet = np.array([[0, b.hips * 1.2, b.ankle], [0, -b.hips * 1.2, b.ankle]])
    lift = 40 + 130 * x
    return upright(b, hip, 2 - trunk * x, feet, (lift, 135 * (1 - x) + depth * x + 5, 55), side * x)


def curl(b, x, depth=0.0, trunk=0.0, side=0.0):
    """Elbows bend by 130 degrees; `trunk` swings the back, `depth` is missing bend."""
    hip = np.array([0, 0, b.ankle + (b.thigh + b.shin) * 0.995])
    feet = np.array([[0, b.hips * 1.2, b.ankle], [0, -b.hips * 1.2, b.ankle]])
    return upright(b, hip, 2 - trunk * x, feet, (5, 8 + (130 - depth) * x, 8), side * x)


def pushup(b, x, depth=0.0, trunk=0.0, side=0.0):
    """`depth` degrees less elbow bend, `trunk` degrees of sagging hips."""
    bend = np.radians(8 + (92 - depth) * x)
    reach = np.sqrt(b.upper**2 + b.fore**2 + 2 * b.upper * b.fore * np.cos(bend))
    leg = b.thigh + b.shin
    sag = np.radians(trunk) * x
    shoulder = np.array([0.0, 0, reach + 0.03])
    ankle_z = 0.11
    length = np.sqrt(b.torso**2 + leg**2 + 2 * b.torso * leg * np.cos(sag))
    pitch = np.arcsin(np.clip((shoulder[2] - ankle_z) / length, -1, 1))
    ankle = shoulder + np.array([-length * np.cos(pitch), 0, -length * np.sin(pitch)])
    off = np.arcsin(np.clip(leg * np.sin(sag) / length, -1, 1))
    axis = np.array([np.cos(pitch + off), 0, np.sin(pitch + off)])
    hip = shoulder - axis * b.torso
    j = {"pelvis": hip, "chest": shoulder, "neck": shoulder + axis * b.neck}
    j["head"] = j["neck"] + np.array([b.head * 0.9, 0, 0.02])
    j["gaze"] = np.array([0.35, 0, -0.94])
    up = np.array([-axis[2], 0, axis[0]])
    for s, k in (("L", 1), ("R", -1)):
        j["hip" + s] = hip + np.array([0, k * b.hips * 0.8, 0])
        j["ankle" + s] = ankle + np.array([0, k * 0.09, 0])
        j["knee" + s] = j["hip" + s] + (j["ankle" + s] - j["hip" + s]) * b.thigh / leg
        j["toe" + s] = j["ankle" + s] + np.array([0.02, 0, -b.foot * 0.7])
        j["sole" + s] = np.array([1.0, 0, 0.1])
        j["shoulder" + s] = shoulder + np.array([0, k * b.shoulders * 0.9, 0])
        j["wrist" + s] = np.array([0.02, k * b.shoulders * 1.25, 0.03])
        j["elbow" + s] = knee_between(j["shoulder" + s], j["wrist" + s], b.upper, b.fore, np.array([-0.75, k * 0.66, 0.0]))
    j["centre"] = np.array([(shoulder[0] + ankle[0]) / 2, 0, 0])
    del up
    return j


#        pose, fault that matters, angle that shows it, rest and far look height (m)
MOVES = {"squat": squat, "shoulder": press, "bicepcurl": curl, "pushup": pushup}
