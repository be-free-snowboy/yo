# ADR 0001 — React Native (Expo) over PWA

- Status: accepted (2026-12-19, user approval)
- Context: Yo's two reasons to exist — automatic step-box rep counting and a workout
  that needs no timer or notebook — hit the web's weakest points: the installed-PWA
  camera freeze on iOS (WebKit 275527) and timers/audio that stop when the screen locks.
- Decision: Expo SDK 58 (RN 0.88, New Architecture), development builds, upgrade to SDK
  59 when stable. Pose detection through a custom VisionCamera v5 frame-processor plugin
  around the MediaPipe Pose Landmarker native SDK.
- Consequences: a native module must be written and maintained (Swift/Kotlin); Expo Go
  cannot run the app; iOS builds need Xcode or EAS.
