# ADR 0010 — Native pose module as the workspace package `@yo/pose-native`

- Status: accepted (amends YO_ARCHITECTURE §1.1 and §10, which placed the module in
  `app/mobile/modules/yo-pose` and named MediaPipe's `LIVE_STREAM` mode)
- Context: the pose module has a boundary worth testing on its own (raw native output
  → `PoseFrame`, mirroring, device orientation, malformed input, the source lifecycle
  that pauses inference in rest phases) and native code that is versioned with its
  config plugin. Inside `app/mobile` that logic would only be testable through the app's
  jest setup, and the native code would be mixed with screens. A second fact surfaced
  while writing the plugin: VisionCamera v5 invalidates a frame's buffer on
  `frame.dispose()`, and MediaPipe's `LIVE_STREAM` mode reads the image after
  `detectAsync` returns.
- Decision:
    1. The module is `packages/pose-native` (`@yo/pose-native`). It may depend on
       `@yo/motion` and `@yo/application` (types); only the app depends on it. It may
       import React Native, except under `src/core`, which holds the conversion and the
       frame bus and runs in plain Node tests (`scripts/check-architecture.mjs`).
    2. The native plugin runs MediaPipe Pose Landmarker in **`VIDEO`** mode: synchronous
       inference inside the frame worklet, before the frame is disposed. "Drop frames while
       one is in flight" is VisionCamera's `dropFramesWhileBusy` plus the plugin's own
       in-flight guard.
    3. Frames reach MediaPipe upright (`enablePhysicalBufferRotation`) and unmirrored
       (`mirrorMode="off"`); the preview alone is mirrored with a view transform. The raw
       result still reports `rotationCw` and `mirrored`, and `toPoseFrame` undoes both, so
       the coordinate space is correct even where a platform delivers otherwise.
    4. Frame timestamps are wall-clock (epoch) milliseconds taken when native processing
       starts, because `CameraSetTracker` feeds the 10 Hz gate with frame timestamps and
       with `Clock.now()` ticks in the same window.
- Consequences: the app adds one workspace dependency and one config plugin. The
  Swift/Kotlin code cannot be compiled in the Linux build container; it is verified on
  devices with an Expo development build (package README). Google has deprecated the
  MediaPipe CocoaPods (last: 1.0.1) in favour of Swift Package Manager; moving the iOS
  dependency to SPM (React Native's `spm_dependency`) is a follow-up.
