#!/usr/bin/env python3
"""Reads each video with the app's pose model and keeps 33 landmarks per frame.

Same settings as packages/pose-native: VIDEO mode, one pose, all confidences 0.5, CPU.
Usage: python extract.py <model.task> <videoDir> <outDir> [part parts]
"""
import pathlib
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

FPS = 30
MODEL_SIDE = 640
SHOULDERS, HIPS, WRISTS = (11, 12), (23, 24), (15, 16)


def upright_turns(vision, options, mp, cv2, video, exercise):
    """Quarter turns that make the picture upright.

    Some clips are stored sideways or upside down without saying so. A phone always knows
    which way is up, so this is a defect of the files, not of the pose model. The choice
    looks at where the body is, never at the good/bad label.
    """
    capture = cv2.VideoCapture(str(video))
    count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    frames = []
    for i in np.linspace(count * 0.1, count * 0.9, 9).astype(int):
        capture.set(cv2.CAP_PROP_POS_FRAMES, int(i))
        ok, bgr = capture.read()
        if ok:
            scale = min(1, MODEL_SIDE / max(bgr.shape))
            frames.append(cv2.resize(bgr, None, fx=scale, fy=scale))
    options.running_mode = vision.RunningMode.IMAGE
    scores = []
    with vision.PoseLandmarker.create_from_options(options) as detector:
        for turns in range(4):
            score = 0
            for bgr in frames:
                rgb = np.ascontiguousarray(cv2.cvtColor(np.rot90(bgr, turns), cv2.COLOR_BGR2RGB))
                found = detector.detect(
                    mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
                ).pose_landmarks
                if not found:
                    continue
                p = found[0]

                def y(pair):
                    return (p[pair[0]].y + p[pair[1]].y) / 2

                down = y(HIPS) - y(SHOULDERS) if exercise == "squat" else y(WRISTS) - y(SHOULDERS)
                if down > 0.05:
                    score += np.mean([q.visibility for q in p])
            scores.append(score)
    options.running_mode = vision.RunningMode.VIDEO
    return int(np.argmax(scores))


def extract(job):
    import cv2
    import mediapipe as mp
    from mediapipe.tasks import python as tasks
    from mediapipe.tasks.python import vision

    cv2.setNumThreads(1)
    model, video, out = job
    capture = cv2.VideoCapture(str(video))
    fps = capture.get(cv2.CAP_PROP_FPS) or FPS
    step = max(1, round(fps / FPS))
    options = vision.PoseLandmarkerOptions(
        base_options=tasks.BaseOptions(model_asset_path=model),
        running_mode=vision.RunningMode.VIDEO,
        num_poses=1,
        min_pose_detection_confidence=0.5,
        min_pose_presence_confidence=0.5,
        min_tracking_confidence=0.5,
    )
    turns = upright_turns(
        vision, options, mp, cv2, video, "squat" if "squat" in video.stem.lower() else "pushup"
    )
    times, rows, size, i = [], [], (0, 0), 0
    with vision.PoseLandmarker.create_from_options(options) as detector:
        while capture.grab():
            t = i * 1000 / fps
            i += 1
            if (i - 1) % step:
                continue
            _, bgr = capture.retrieve()
            bgr = np.rot90(bgr, turns)
            size = bgr.shape[1], bgr.shape[0]
            scale = MODEL_SIDE / max(size)
            if scale < 1:
                bgr = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            bgr = np.ascontiguousarray(bgr)
            image = mp.Image(
                image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            )
            found = detector.detect_for_video(image, round(t)).pose_landmarks
            times.append(t)
            rows.append(
                [[p.x, p.y, p.z, p.visibility or 0] for p in found[0]]
                if found
                else np.full((33, 4), np.nan)
            )
    np.savez_compressed(
        out / f"{video.stem}.npz",
        t=np.array(times),
        p=np.array(rows, dtype=np.float32),
        aspect=size[0] / max(1, size[1]),
    )
    seen = np.mean([not np.isnan(r[0][0]) for r in rows]) if rows else 0
    return (
        f"{video.name}: {size[0]}x{size[1]} turned {turns * 90}, {fps:.0f} fps, "
        f"{len(rows)} frames, body in {seen:.0%}"
    )


if __name__ == "__main__":
    model, videos, out = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    out.mkdir(parents=True, exist_ok=True)
    jobs = [
        (model, v, out)
        for v in sorted(videos.iterdir())
        if v.suffix.lower() in {".mp4", ".mov", ".avi", ".mkv", ".m4v"}
    ]
    if len(sys.argv) > 5:
        jobs = jobs[int(sys.argv[4]) :: int(sys.argv[5])]
    with ProcessPoolExecutor() as pool:
        for line in pool.map(extract, jobs):
            print(line, flush=True)
