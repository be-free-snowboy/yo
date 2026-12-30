#!/usr/bin/env python3
"""Runs the real MediaPipe Pose Landmarker on the rendered videos.

Same settings as packages/pose-native: VIDEO mode, one pose, all confidences 0.5, CPU.
Writes one gzipped JSON per video: times, inference ms and 33 x [x, y, z, visibility]
as integers (x, y, z in 1/10000, visibility in 1/100). No pixels are kept.

Usage: python detect-pose.py <model.task> <videoDir> <outDir> [suffix]
Needs: pip install mediapipe opencv-python-headless
"""
import gzip, json, pathlib, sys, time

import cv2
import mediapipe as mp
from mediapipe.tasks import python as tasks
from mediapipe.tasks.python import vision

model, videos, out = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
suffix = sys.argv[4] if len(sys.argv) > 4 else ""
out.mkdir(parents=True, exist_ok=True)

for video in sorted(videos.glob("*.mp4")):
    truth = json.loads(video.with_suffix(".truth.json").read_text())
    detector = vision.PoseLandmarker.create_from_options(
        vision.PoseLandmarkerOptions(
            base_options=tasks.BaseOptions(model_asset_path=model),
            running_mode=vision.RunningMode.VIDEO,
            num_poses=1,
            min_pose_detection_confidence=0.5,
            min_pose_presence_confidence=0.5,
            min_tracking_confidence=0.5,
        )
    )
    capture = cv2.VideoCapture(str(video))
    frames, found, spent, i = [], 0, 0.0, 0
    while True:
        ok, bgr = capture.read()
        if not ok:
            break
        t = round(i * 1000 / truth["fps"])
        i += 1
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
        started = time.perf_counter()
        result = detector.detect_for_video(image, t)
        ms = (time.perf_counter() - started) * 1000
        spent += ms
        row = [t, round(ms)]
        if result.pose_landmarks:
            found += 1
            for p in result.pose_landmarks[0]:
                row += [round(p.x * 1e4), round(p.y * 1e4), round(p.z * 1e4), round((p.visibility or 0) * 100)]
        frames.append(row)
    detector.close()
    h, w = capture.get(cv2.CAP_PROP_FRAME_HEIGHT), capture.get(cv2.CAP_PROP_FRAME_WIDTH)
    target = out / f"{video.stem}{suffix}.json.gz"
    payload = {**truth, "aspectRatio": w / h, "frames": frames}
    with open(target, "wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", mtime=0) as f:
        f.write(json.dumps(payload, separators=(",", ":")).encode())
    print(video.stem, f"{found}/{len(frames)} poses", f"{spent / max(1, len(frames)):.0f} ms", flush=True)
