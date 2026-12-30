#!/usr/bin/env python3
"""Reads the clips with the app's pose model, as filmed and as if the phone had been put down
again: turned, tilted, rolled and with another zoom. For a camera that only turns, this
picture is exact (a homography), so the people and their movement stay real.

Usage: python extract.py <model.task> <outDir> <part> <parts> [exercise]
"""
import pathlib
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from fetch import clips, dataset

FPS, SIDE, AIMS = 30, 640, 3
SHOULDERS, HIPS, WRISTS, ANKLES = (11, 12), (23, 24), (15, 16), (27, 28)


def aims(seed):
    """Pan, tilt, roll in degrees and zoom of each re-aimed camera; the first is untouched."""
    rng = np.random.default_rng(seed)
    out = [(0.0, 0.0, 0.0, 1.0)]
    for _ in range(AIMS):
        out.append(
            (rng.uniform(-6, 6), rng.uniform(-10, 10), rng.uniform(-5, 5), rng.uniform(0.8, 1.15))
        )
    return out


def homography(aim, width, height):
    pan, tilt, roll = np.radians(aim[:3])
    f = 0.75 * max(width, height)
    k = np.array([[f, 0, width / 2], [0, f, height / 2], [0, 0, 1]])
    kz = np.array([[f * aim[3], 0, width / 2], [0, f * aim[3], height / 2], [0, 0, 1]])
    c, s = np.cos, np.sin
    ry = np.array([[c(pan), 0, s(pan)], [0, 1, 0], [-s(pan), 0, c(pan)]])
    rx = np.array([[1, 0, 0], [0, c(tilt), -s(tilt)], [0, s(tilt), c(tilt)]])
    rz = np.array([[c(roll), -s(roll), 0], [s(roll), c(roll), 0], [0, 0, 1]])
    return kz @ rz @ rx @ ry @ np.linalg.inv(k)


def turns_to_upright(detect, frames, exercise):
    """Quarter turns that make the picture upright; the stored way wins unless clearly wrong."""
    scores = []
    for turns in range(4):
        score = 0.0
        for frame in frames:
            found = detect(np.rot90(frame, turns))
            if not found:
                continue
            p = found[0]

            def y(pair):
                return (p[pair[0]].y + p[pair[1]].y) / 2

            upright = (
                y(WRISTS) - y(SHOULDERS) > 0.05
                if exercise == "pushup"
                else y(HIPS) - y(SHOULDERS) > 0.05 and y(ANKLES) - y(HIPS) > 0.05
            )
            score += upright * np.mean([q.visibility for q in p])
        scores.append(score)
    best = int(np.argmax(scores))
    return best if scores[best] > 1.4 * scores[0] else 0


def extract(job):
    import cv2
    import mediapipe as mp
    from mediapipe.tasks import python as tasks
    from mediapipe.tasks.python import vision

    cv2.setNumThreads(1)
    model, video, out, exercise, seed = job

    def options(mode):
        return vision.PoseLandmarkerOptions(
            base_options=tasks.BaseOptions(model_asset_path=model),
            running_mode=mode,
            num_poses=1,
            min_pose_detection_confidence=0.5,
            min_pose_presence_confidence=0.5,
            min_tracking_confidence=0.5,
        )

    def image(bgr):
        rgb = cv2.cvtColor(np.ascontiguousarray(bgr), cv2.COLOR_BGR2RGB)
        return mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

    capture = cv2.VideoCapture(str(video))
    fps = capture.get(cv2.CAP_PROP_FPS) or FPS
    step = max(1, round(fps / FPS))
    frames, times, i = [], [], 0
    while capture.grab():
        if i % step == 0:
            _, bgr = capture.retrieve()
            scale = min(1, SIDE / max(bgr.shape[:2]))
            frames.append(cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA))
            times.append(i * 1000 / fps)
        i += 1
    if len(frames) < 45:
        return f"{out.stem}: too short"
    with vision.PoseLandmarker.create_from_options(options(vision.RunningMode.IMAGE)) as d:
        turns = turns_to_upright(
            lambda bgr: d.detect(image(bgr)).pose_landmarks,
            [frames[j] for j in np.linspace(len(frames) * 0.1, len(frames) * 0.9, 9).astype(int)],
            exercise,
        )
    height, width = np.rot90(frames[0], turns).shape[:2]
    cameras = aims(seed)
    seen = np.full((len(cameras), len(frames), 33, 4), np.nan, np.float32)
    world = np.full((len(cameras), len(frames), 33, 3), np.nan, np.float32)
    for c, aim in enumerate(cameras):
        h = homography(aim, width, height)
        with vision.PoseLandmarker.create_from_options(options(vision.RunningMode.VIDEO)) as d:
            for j, bgr in enumerate(frames):
                bgr = np.rot90(bgr, turns)
                if c:
                    bgr = cv2.warpPerspective(
                        np.ascontiguousarray(bgr), h, (width, height), borderValue=(96, 96, 96)
                    )
                r = d.detect_for_video(image(bgr), round(times[j]))
                if r.pose_landmarks:
                    seen[c, j] = [[p.x, p.y, p.z, p.visibility or 0] for p in r.pose_landmarks[0]]
                    world[c, j] = [[p.x, p.y, p.z] for p in r.pose_world_landmarks[0]]
    np.savez_compressed(
        out, t=np.array(times), p=seen, world=world, aims=np.array(cameras), aspect=width / height
    )
    body = 1 - np.isnan(seen[:, :, 0, 0]).mean(1)
    return f"{out.stem}: turned {turns * 90}, {len(frames)} frames, body {np.round(body, 2)}"


if __name__ == "__main__":
    model, out, part, parts = sys.argv[1], pathlib.Path(sys.argv[2]), *map(int, sys.argv[3:5])
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        jobs = []
        with dataset() as archive:
            wanted = [c for c in clips(archive) if len(sys.argv) < 6 or c[1] == sys.argv[5]]
            for n, (person, exercise, quality, view, entry) in enumerate(wanted):
                if n % parts != part:
                    continue
                video = pathlib.Path(folder) / f"{n}.mp4"
                video.write_bytes(archive.read(entry))
                name = f"{exercise}-{view}-{person:02d}-{quality}.npz"
                jobs.append((model, video, out / name, exercise, n))
        print(len(jobs), "clips", flush=True)
        with ProcessPoolExecutor() as pool:
            for line in pool.map(extract, jobs):
                print(line, flush=True)
