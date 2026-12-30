# Pose lab

Runs the camera coach on what the **real** MediaPipe model sees, without a phone:

1. `render-person.mjs` draws a person doing a scripted exercise (`scenarios.mjs`) as the
   front camera would see it, and writes an MP4 with the ground truth.
2. `detect-pose.py` reads the video with the app's model and settings and keeps only the
   33 landmarks per frame.
3. `recordings/*.lite.json.gz` are checked in; `e2e/journeys/camera-coach.e2e.test.ts`
   plays them through the whole coach and compares with the script.

```bash
node e2e/pose-lab/render-person.mjs <videoDir>
python e2e/pose-lab/detect-pose.py pose_landmarker_lite.task <videoDir> e2e/pose-lab/recordings .lite
```

A drawn person proves the logic (framing, learning, counting, cues, losing the user), not
the accuracy on real people. That is what `experiments/pose-feasibility` measures.
