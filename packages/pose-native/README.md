# @yo/pose-native

On-device pose estimation for Yo's camera rep counter (YO_ARCHITECTURE.md §3, §10,
ADR 0010). A VisionCamera v5 frame-processor plugin runs MediaPipe Pose Landmarker
Lite on the front camera's frames and hands **skeleton numbers only** to the app,
which feeds them to `@yo/motion` through the `PoseSource` port of `@yo/application`.

> **Not compiled here.** The Swift and Kotlin code, the podspec, the Gradle/CMake
> files and the config plugin's native steps were written from the official docs and
> the sources of the pinned libraries, but this repository's Linux container has no
> Xcode or Android SDK. They have not been compiled or run on a device. The TypeScript
> (types, unit tests) is verified; see [Verifying on a device](#verifying-on-a-device).

## Privacy guarantee (invariant 1)

- Camera frames are read by MediaPipe inside the native plugin and nowhere else. iOS
  passes the camera's own sample buffer; Android makes one temporary bitmap, which is
  recycled right after inference. No frame, image or pixel is copied to JavaScript,
  stored, logged or sent.
- What leaves the plugin is a flat array of numbers: 33 landmarks (x, y, z,
  visibility), the frame size, a timestamp and the inference time.
- The camera runs only while a pose source is started; the app stops it in rest
  phases.

## API

```ts
import {
    createPoseSource,
    PoseCameraView,
    usePoseCameraState,
    usePoseSourceRunning,
} from '@yo/pose-native'

// Composition root
const pose = createPoseSource() // PoseSource (+ isRunning)
const app = createYoApplication({ /* …adapters… */ pose })

// Camera-workout (and enrollment) screen
<PoseCameraView style={StyleSheet.absoluteFill} testID="pose-camera" />
```

| Export                                              | What it is                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createPoseSource(options?)`                        | Implements `PoseSource` (`start(onFrame)`, `stop()`, both idempotent, resolving at once) and adds `isRunning`. `options.bus` defaults to `defaultPoseBus`, the bus `PoseCameraView` feeds. Starting a source makes it the only subscriber (a second started source takes over; the first stops). |
| `PoseCameraView`                                    | Props `style?`, `testID?`. Front camera, active only while a source is started (and the app is in the foreground). Shows the Korean permission rationale with an allow / open-settings button, a "camera unavailable" state, and a banner for plugin or model problems.                          |
| `usePoseSourceRunning(bus?)`                        | `true` while a source is started — for the UI.                                                                                                                                                                                                                                                   |
| `usePoseCameraState(bus?)`                          | `{ running, session, issue }`; `issue` is a `PoseIssue` or `null`.                                                                                                                                                                                                                               |
| `usePoseCameraPermission(store?)`                   | `{ status, canRequest, request(), openSettings() }`, shared by every screen (`defaultCameraPermission`) and re-read when the app returns to the foreground. `status` is `'granted' \| 'notDetermined' \| 'denied' \| 'restricted'`; each change is reported to the bus as an issue.              |
| `CameraPermissionStore`, `ScriptedCameraPermission` | The React-Native-free permission state behind the hook (the VisionCamera driver is installed by the React layer) and a scripted driver for tests.                                                                                                                                                |
| `PoseIssue`, `describePoseIssue`                    | `'permissionDenied' \| 'permissionNotDetermined' \| 'cameraUnavailable' \| 'modelMissing' \| 'landmarkerUnavailable' \| 'unsupportedFrame' \| 'inferenceFailed' \| 'pluginUnavailable'` and one Korean sentence for each.                                                                        |
| `toPoseFrame(raw)`                                  | The boundary conversion (below). Never throws.                                                                                                                                                                                                                                                   |
| `PoseFrameBus`, `defaultPoseBus`                    | The single channel from camera to source; `stats` counts delivered / rejected / stale / out-of-order results.                                                                                                                                                                                    |
| `CAMERA_PERMISSION_RATIONALE`, `POSE_CAMERA_TEXT`   | Korean copy. The spec has no verbatim permission sentence; this one restates its privacy row (영상은 저장하지 않고 골격 좌표만 보관, 카메라 영상이 기기 밖으로 나가지 않음).                                                                                                                     |

`@yo/pose-native/core` exports the same React-Native-free parts on their own.

A source that is started while no `PoseCameraView` is mounted, or whose camera never
delivers, is not an error here: no frames arrive, and `@yo/motion`'s 10 Hz gate turns
that into tap counting with a voice notice. The count is never silently wrong.

## Data flow

```
VisionCamera v5 frame output (front, RGB, VGA 4:3, upright, unmirrored, drop while busy)
  └─ onFrame worklet (camera thread)
       raw = plugin.detect(frame)      Swift/Kotlin → MediaPipe Pose Landmarker Lite (VIDEO, CPU)
       frame.dispose()
       scheduleOnRN(deliver, raw, session)
  └─ React Native thread
       PoseFrameBus.publish(raw, session)
         stale session / no subscriber → dropped
         toPoseFrame(raw) → PoseFrame | issue | skipped | rejected
         timestamp not increasing → dropped
         onFrame(frame)  → WorkoutSessionService / FrameRecorder → CameraSetTracker
```

## Raw frame format (version 1)

`src/core/raw-frame.ts` is the reference; `ios/PoseRawResult.swift` and
`android/.../PoseRawResult.kt` mirror it.

| Index | Field             | Meaning                                                                                                                                                             |
| ----- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | `version`         | `1`                                                                                                                                                                 |
| 1     | `status`          | `0` pose, `1` no pose, `2` model missing, `3` landmarker unavailable, `4` unsupported frame, `5` inference failed, `6` busy (dropped), `7` ready (`prepare()` only) |
| 2     | `timestampMs`     | Wall-clock ms since the epoch when native processing started (same clock as `Clock.now()`; the 10 Hz gate mixes both)                                               |
| 3, 4  | `width`, `height` | Pixel size of the image the landmarker saw                                                                                                                          |
| 5     | `inferenceMs`     | Time inside MediaPipe                                                                                                                                               |
| 6     | `rotationCw`      | 0 / 90 / 180 / 270: clockwise turn that makes that image upright                                                                                                    |
| 7     | `mirrored`        | `1` if that image is a selfie mirror of the scene                                                                                                                   |
| 8…139 | landmarks         | Status `pose` only: 33 × [x, y, z, visibility], MediaPipe's normalized coordinates of that image (y down; z in image-width units; visibility 0 if absent)           |

Every other status is the 8-number header alone.

`toPoseFrame` produces `@yo/motion`'s `PoseFrame` in the **upright, unmirrored** image
with the **subject's own** left and right:

1. rotate by `rotationCw` (width/height swap on quarter turns, z rescaled to the
   upright width);
2. if `mirrored`, flip x and swap left/right landmarks (on a mirrored image the model
   calls the subject's left side "right");
3. clamp visibility to [0, 1];
4. a no-pose inference becomes 33 invisible landmarks, so it still counts as an
   inference for the 10 Hz gate and triggers the out-of-frame prompt;
5. anything malformed (not an array, unknown version or status, bad header, wrong
   length, a non-finite landmark value) is `{ kind: 'rejected', reason }`.

The preview is shown mirrored (selfie view) by a view transform while frames stay
unmirrored, so a skeleton overlay drawn over the preview uses `x' = 1 − x`.

## Installing in the app

1. `app/mobile/package.json`: `"@yo/pose-native": "workspace:*"` and the peers at these
   exact versions: `react-native-vision-camera` 5.2.5,
   `react-native-vision-camera-worklets` 5.2.5, `react-native-nitro-modules` 0.37.2,
   `react-native-nitro-image` 0.15.2, `react-native-worklets` 0.14.2.
2. App config: `"plugins": ["@yo/pose-native"]`, or with options
   `["@yo/pose-native", { "modelPath": "./assets/models/pose_landmarker_lite.task", "cameraPermissionText": "…" }]`.
3. The package is consumed from TypeScript source (like `@yo/ui`); Metro transforms it
   with the app's `babel-preset-expo`, which adds the Worklets Babel plugin needed by
   the `'worklet'` frame callback.
4. Wire `createPoseSource()` into `createYoApplication` and mount `PoseCameraView` on
   the camera-workout and enrollment screens.

### Native dependencies (pinned)

| Platform | Dependency                                                              | Version      | Checked on                                                   |
| -------- | ----------------------------------------------------------------------- | ------------ | ------------------------------------------------------------ |
| iOS      | CocoaPods `MediaPipeTasksVision`                                        | `1.0.1`      | CocoaPods trunk (latest there; marked deprecated, see below) |
| Android  | Maven `com.google.mediapipe:tasks-vision`                               | `1.4.0`      | Google Maven listing (newest listed on 2026-12-19)           |
| Android  | `androidx.camera:camera-core`                                           | `1.7.0-rc02` | same version react-native-vision-camera 5.2.5 uses           |
| both     | VisionCamera (pod `VisionCamera`, Gradle `:react-native-vision-camera`) | 5.2.5        | npm                                                          |

Google has deprecated the MediaPipe CocoaPods in favour of Swift Package Manager
(SwiftPM is at 1.5.0); the 1.0.1 pod still installs. Moving the podspec to React
Native's `spm_dependency` is a follow-up (ADR 0010). The Android version can be
overridden with `YoPoseNative_mediapipeVersion` in `gradle.properties`.

### The model

`pose_landmarker_lite.task` is **not committed**. The config plugin downloads it at
`expo prebuild` from Google's model storage, verifies it, caches it in
`node_modules/.cache/yo-pose-native`, and writes it to the iOS app bundle (added to
the Xcode project as a resource) and to `android/app/src/main/assets`:

- URL: `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`
- SHA-256: `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`
- Size: 5,777,746 bytes

(The Pose Landmarker guide now lists a Hugging Face location for the Lite bundle; it
could not be reached from this container, so its checksum was not compared.)

**Offline / manual step:** download the URL above, check `sha256sum` against the value
above, put the file in the app (e.g. `assets/models/`), and pass
`{ "modelPath": "./assets/models/pose_landmarker_lite.task" }` to the plugin. A file
that does not match is refused at prebuild.

Without the model the app still runs: the plugin reports `modelMissing`, the view
shows "자세 인식 기능을 불러오지 못했어요", and counting falls back to taps.

## Native code

- `src/specs/PoseLandmarkerPlugin.nitro.ts` — the HybridObject (`detect(frame)`,
  `prepare()`, `close()`). Bindings in `nitrogen/generated` are generated and
  committed; after changing the spec run `pnpm --filter @yo/pose-native specs`
  (nitrogen 0.37.2, the version VisionCamera 5.2.5 was generated with).
- `ios/HybridPoseLandmarkerPlugin.swift`, `android/.../HybridPoseLandmarkerPlugin.kt` —
  one landmarker per plugin (created on first use), `busy` while a frame is in flight,
  MediaPipe `VIDEO` mode with strictly increasing timestamps, CPU delegate, statuses
  instead of exceptions. Each file names the doc page every API comes from.
- Linking: `YoPoseNative.podspec` and `android/build.gradle` + `CMakeLists.txt`,
  picked up by React Native autolinking (`react-native.config.js`).

## Verifying on a device

Use an Expo development build (Expo Go does not contain the plugin; the view then
shows `pluginUnavailable`).

1. `cd app/mobile && npx expo prebuild --clean` — expect the model download (or the
   `modelPath` copy) to succeed; `ios/<App>/pose_landmarker_lite.task` and
   `android/app/src/main/assets/pose_landmarker_lite.task` exist.
2. `npx expo run:ios --device` and `npx expo run:android --device` — both compile
   (first time this code is compiled at all).
3. Permission: a camera set started without access pauses and shows the app's prompt in
   front of the run screen; iOS's system dialog shows the same rationale; allowing
   resumes the set with the camera; denying shows the settings path, and coming back
   from Settings with the camera allowed resumes it.
4. Start a camera set: the camera indicator turns on; `defaultPoseBus.stats.delivered`
   grows; `PoseFrame.inferenceMs` is plausible (Lite on CPU: tens of ms); the 10 Hz gate
   stays `normal`. Rest phase: the camera indicator turns off.
5. Left/right: facing the phone, raise your **left** hand: landmark 15 (`LEFT_WRIST`)
   must move up (y decreases) and sit on the image's right half (x > 0.5) — the
   unmirrored image. If it is 16 instead, the platform delivered mirrored pixels;
   the `mirrored` flag on that platform needs fixing.
6. Orientation: repeat with the phone in landscape; x/y stay upright and
   `aspectRatio` > 1.
7. Remove the model from the build: no crash, `issue` is `modelMissing`.
8. Phase 0 gate of the spec: 30 minutes continuous, step-up 100 reps, ≥ 10 Hz,
   ≤ 5 % error, no thermal drop below 10 Hz.

## What is and is not verified

Verified in this repository: TypeScript typecheck of the package, Vitest unit tests of
the conversion (including a round trip through `@yo/motion` with rotations and
mirroring), the frame bus and source lifecycle, and the config plugin's pure parts and
Expo mods; oxlint, oxfmt and `scripts/check-architecture.mjs`.

Not verified: compiling and running the Swift and Kotlin code, CocoaPods and Gradle
resolution, the Xcode-project and asset steps of the config plugin against a real
prebuild, the VisionCamera frame worklet and `scheduleOnRN` delivery, the preview
mirror transform, and every on-device behaviour listed above.

Not done yet: lowering the input resolution when the 10 Hz gate degrades (§3; the
view uses a fixed VGA input), a GPU delegate option.
