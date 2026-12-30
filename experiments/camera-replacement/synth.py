#!/usr/bin/env python3
"""The controlled half: the same person, the same movement, the phone put down again.

Rendered people do 6 repetitions in front of camera A (their reference), then again after
the phone has been re-placed, once cleanly and once with a fault of known size. The app's
pose model reads the pictures; nothing but the camera and the fault differ.

Usage: python synth.py <model.task> <outDir> <part> <parts> [first-last person]
"""
import json
import os
import pathlib
import sys
import time
from concurrent.futures import ProcessPoolExecutor

os.environ.setdefault("MUJOCO_GL", "egl")
os.environ.setdefault("LP_NUM_THREADS", "1")

import numpy as np

from moves import MOVES, phase
from person import Body, Studio

FPS, REPS, WIDTH, HEIGHT = 15, 6, 288, 384
VIEWS = {"side": 90, "diagonal": 45, "front": 0}
TURNS = (0, 5, 10, 15, 20, 30, 45)
FAULTS = {
    ("squat", "side"): ("trunk", "depth"),
    ("squat", "diagonal"): ("trunk", "depth"),
    ("squat", "front"): ("side", "depth"),
    ("shoulder", "side"): ("trunk", "depth"),
    ("shoulder", "diagonal"): ("trunk", "depth"),
    ("shoulder", "front"): ("side", "depth"),
    ("bicepcurl", "side"): ("trunk", "depth"),
    ("bicepcurl", "diagonal"): ("trunk", "depth"),
    ("bicepcurl", "front"): ("side", "depth"),
    ("pushup", "side"): ("trunk", "depth"),
    ("pushup", "diagonal"): ("trunk", "depth"),
}
# How much people vary from repetition to repetition, in degrees: set so that the spread the
# model reads matches the real clips (python evaluate.py, "rep spread").
WOBBLE = {
    "squat": {"depth": 5.0, "trunk": 3.0, "side": 1.2},
    "shoulder": {"depth": 6.0, "trunk": 1.2, "side": 0.8},
    "bicepcurl": {"depth": 6.0, "trunk": 1.2, "side": 0.8},
    "pushup": {"depth": 5.0, "trunk": 2.0, "side": 0.0},
}


def landmarker(model):
    from mediapipe.tasks import python as tasks
    from mediapipe.tasks.python import vision

    return vision.PoseLandmarker.create_from_options(
        vision.PoseLandmarkerOptions(
            base_options=tasks.BaseOptions(model_asset_path=model),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=1,
        )
    )


def film(model, studio, move, camera, fault, rng, habit):
    """One set in front of one camera, read by the pose model."""
    import mediapipe as mp

    body, pose = studio.body, MOVES[move]
    times, seen, world, t = [], [], [], 0.0
    noise, gamma = rng.uniform(1, 6), rng.uniform(0.7, 1.4)
    kind, size = fault or (None, 0.0)

    def frame(x, amounts):
        shot = studio.shot(pose(body, x, **amounts), **camera)
        shot = 255 * (shot / 255.0) ** gamma + rng.normal(0, noise, shot.shape)
        picture = mp.Image(
            image_format=mp.ImageFormat.SRGB,
            data=np.ascontiguousarray(np.clip(shot, 0, 255).astype(np.uint8)),
        )
        r = reader.detect_for_video(picture, round(t * 1000))
        found = bool(r.pose_landmarks)
        times.append(t)
        seen.append(
            [[p.x, p.y, p.z, p.visibility] for p in r.pose_landmarks[0]] if found else np.full((33, 4), np.nan)
        )
        world.append(
            [[p.x, p.y, p.z] for p in r.pose_world_landmarks[0]] if found else np.full((33, 3), np.nan)
        )

    with landmarker(model) as reader:
        for _ in range(8):
            frame(0.0, {})
            t += 1 / FPS
        for _ in range(REPS):
            # People never repeat exactly: every repetition differs by a few degrees.
            amounts = {k: habit[k] + rng.normal(0, s) for k, s in WOBBLE[move].items()}
            if kind:
                amounts[kind] += size
            seconds = rng.normal(1.8, 0.12)
            for i in range(round(seconds * FPS)):
                frame(phase(i / FPS / seconds), amounts)
                t += 1 / FPS
        for _ in range(4):
            frame(0.0, {})
            t += 1 / FPS
    p = np.array(seen, np.float32)
    return dict(
        t=np.array(times, np.float32),
        p=p[:, :, [0, 1, 3]].astype(np.float16),
        w=np.array(world, np.float32).astype(np.float16),
    )


def job(args):
    model, person, move, view, out = args
    rng = np.random.default_rng([person, list(MOVES).index(move), list(VIEWS).index(view)])
    body = Body(np.random.default_rng(person))
    habit = {"depth": rng.normal(0, 8), "trunk": rng.normal(0, 4), "side": rng.normal(0, 1.5)}
    fovy = rng.uniform(50, 68)

    def camera(turn):
        low = move == "pushup"
        return dict(
            azimuth=VIEWS[view] + turn,
            distance=rng.uniform(2.5, 3.4),
            lens=rng.uniform(0.15, 0.7) if low else rng.uniform(0.3, 1.2),
            look=0.35 if low else rng.uniform(0.85, 1.0),
            fovy=fovy,
        )

    def room():
        return Studio(body, rng, WIDTH, HEIGHT)

    studio, home = room(), camera(rng.uniform(-5, 5))
    films = [film(model, studio, move, home, None, rng, habit)]
    records = [dict(camera=home, kind="reference")]

    def pair(where, turn):
        for faulty in (False, True):
            fault = (str(rng.choice(FAULTS[move, view])), float(rng.uniform(8, 30))) if faulty else None
            sign = float(rng.choice([-1, 1])) if fault and fault[0] == "side" else 1.0
            used = (fault[0], fault[1] * sign) if fault else None
            films.append(film(model, studio, move, where, used, rng, habit))
            records.append(dict(camera=where, kind=turn, fault=used))

    pair(home, "same")
    for turn in TURNS:
        # A new day: other clothes and light, the phone somewhere near the old place.
        studio = room()
        where = camera(0)
        where["azimuth"] = home["azimuth"] + turn * float(rng.choice([-1, 1]))
        pair(where, turn)
    arrays = {f"{k}{i}": v for i, f in enumerate(films) for k, v in f.items()}
    np.savez_compressed(
        pathlib.Path(out) / f"{person}-{move}-{view}.npz",
        meta=json.dumps(dict(person=person, move=move, view=view, sets=records)),
        **arrays,
    )
    return f"{person} {move} {view} seen {np.mean([(~np.isnan(f['p'][:, 0, 0])).mean() for f in films]):.2f}"


if __name__ == "__main__":
    model, out, part, parts = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
    first, last = map(int, sys.argv[5].split("-")) if len(sys.argv) > 5 else (0, 59)
    pathlib.Path(out).mkdir(parents=True, exist_ok=True)
    jobs = [(model, p, m, v, out) for p in range(first, last + 1) for m, v in FAULTS][part::parts]
    began = time.time()
    print(len(jobs), "jobs", flush=True)
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        for line in pool.map(job, jobs):
            print(f"{time.time() - began:.0f}s", line, flush=True)
