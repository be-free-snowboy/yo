"""Recovers the exact pose of every frame that synth.py filmed, by replaying its random numbers."""
import json

import numpy as np

from moves import MOVES, phase
from person import Body, scene
from synth import FAULTS, FPS, HEIGHT, REPS, TURNS, VIEWS, WIDTH, WOBBLE

NAMES = "shoulderL shoulderR elbowL elbowR wristL wristR hipL hipR kneeL kneeR ankleL ankleR".split()


def replay(path):
    """Joint positions per set, (n, 12, 3) each; raises when the replay went another way."""
    z = np.load(path)
    meta = json.loads(str(z["meta"]))
    person, move, view = meta["person"], meta["move"], meta["view"]
    rng = np.random.default_rng([person, list(MOVES).index(move), list(VIEWS).index(view)])
    body = Body(np.random.default_rng(person))
    habit = {"depth": rng.normal(0, 8), "trunk": rng.normal(0, 4), "side": rng.normal(0, 1.5)}
    rng.uniform(50, 68)
    low, noise = move == "pushup", np.empty((HEIGHT, WIDTH, 3))

    def camera():
        rng.uniform(2.5, 3.4)
        rng.uniform(0.15, 0.7) if low else rng.uniform(0.3, 1.2)
        if not low:
            rng.uniform(0.85, 1.0)

    def room():
        scene(body, rng, WIDTH, HEIGHT)
        rng.uniform(0.35, 0.95, 3)

    def film(fault):
        rng.uniform(1, 6), rng.uniform(0.7, 1.4)
        found = []

        def frame(x, amounts):
            j = MOVES[move](body, x, **amounts)
            found.append([j[k] for k in NAMES])
            rng.standard_normal(out=noise)

        for _ in range(8):
            frame(0.0, {})
        for _ in range(REPS):
            amounts = {k: habit[k] + rng.normal(0, s) for k, s in WOBBLE[move].items()}
            if fault:
                amounts[fault[0]] += fault[1]
            seconds = rng.normal(1.8, 0.12)
            for i in range(round(seconds * FPS)):
                frame(phase(i / FPS / seconds), amounts)
        for _ in range(4):
            frame(0.0, {})
        return np.array(found)

    def pair():
        for faulty in (False, True):
            fault = (str(rng.choice(FAULTS[move, view])), float(rng.uniform(8, 30))) if faulty else None
            sign = float(rng.choice([-1, 1])) if fault and fault[0] == "side" else 1.0
            sets.append(film(fault and (fault[0], fault[1] * sign)))
            faults.append(fault and [fault[0], fault[1] * sign])

    sets, faults = [], [None]
    room()
    rng.uniform(-5, 5)
    camera()
    sets.append(film(None))
    pair()
    for _ in TURNS:
        room()
        camera()
        rng.choice([-1, 1])
        pair()
    for i, s in enumerate(sets):
        if len(s) != len(z[f"t{i}"]) or faults[i] != meta["sets"][i].get("fault"):
            raise ValueError(f"{path}: the replay differs in set {i}")
    return sets
