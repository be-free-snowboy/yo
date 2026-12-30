# Checkpoint p7 — design system and mobile app — self-judgment

## What the phase had to deliver

Plan, Phase 7:

- `@yo/ui`: tokens, rings, circular timer, numerals, cards, buttons and controls, in an
  iOS Fitness look with native-level feel.
- The Expo app: router tabs and modal flows, composition root, adapters, screens.
- The native pose module `@yo/pose-native` (ADR 0010).
- jest-expo component and screen tests; Maestro flows.

Architecture §10. Dependency direction: screens → `@yo/application` use cases and
`@yo/ui`. Native modules are reached only under `app/mobile/src/adapters`, and the pure
`@yo/pose-native/core` never imports React Native. `check-architecture.mjs` enforces both.

## Evidence

| Area | What exists | Tests |
|---|---|---|
| `@yo/ui` | Theme tokens (dark-first, Fitness ring colours), Reanimated 4.8 rings, circular timer, big counter with ±1, cards, inset-grouped lists, large-title header, buttons, stepper, segmented control, toggle, calendar month and week strip, trend chart, stat tiles, status banner, haptics, a component gallery | jest: 18 suites, 183 tests |
| App structure | Expo Router: 4 tabs (오늘, 운동, 리포트, 설정) and modal flows (onboarding, readiness, workout, summary, morning pain, review, enrollment, new exercise); 20 screen components; composition root `YoProvider` | jest: 15 suites, 54 tests (6 screen journeys, adapters, presenters) |
| Adapters | expo-sqlite driver, notifications, expo-audio voice cues with a lock-screen keep-alive, a system-voice fallback for unrendered clips, Live Activity (expo-widgets), secure store, haptics, keep-awake, OpenRouter PKCE, backup files | `src/adapters/__tests__` |
| Pose | `@yo/pose-native`: Swift/Kotlin MediaPipe Pose Landmarker (Lite, VIDEO mode) as a VisionCamera frame-processor plugin; raw frames → `PoseFrame`; config plugin (model download with sha256, camera text, Xcode resource, Android asset) | Vitest: 4 files, 94 tests |
| Maestro | `app/mobile/.maestro`: onboarding, rehab notice, camera-less first workout through to the report, available days, backup | not run (see limits) |

Build checks run at this checkpoint, beyond the tests:

- `expo export --platform ios` and `--platform android` (Metro, Hermes): both bundles
  build with the pose module included (6.7 MB and 6.6 MB).
- `expo prebuild --platform all`: passes. Info.plist has the camera text, the Live
  Activity keys and the dark interface style. The model is in both native projects,
  and its sha256 matches. Android has the camera permission, and `SYSTEM_ALERT_WINDOW`
  is removed. Prebuild had warned that the dark style needed `expo-system-ui`;
  that package is added now.

Fixed during this checkpoint:

- A rehab user could tap "첫 주 플랜 만들기" without accepting the notice and got an
  error afterwards. The button now waits for the notice.
- Android ignored the dark interface style (`expo-system-ui` was missing).
- Without the rendered clips, voice cues were silently skipped. They are now spoken by
  the system voice from the manifest text. `pnpm check:voice` keeps the manifest in step
  with the coach's catalogue.

Checks at c0779e7:

- `pnpm check` (oxlint, oxfmt), `pnpm ts:typecheck` and `check-architecture`: pass.
- Vitest: 79 files, 878 tests. jest: ui 183 tests, mobile 54 tests.

## Verdict (self)

PASS for what can be verified without a Mac or a phone. These limits are honest:

1. **Native code is not compiled.** The Swift and Kotlin pose plugin, CocoaPods and
   Gradle resolution, and the VisionCamera worklet path have not been built here (no
   Xcode or Android SDK). Prebuild output is checked; a native build is not.
2. **Maestro flows have not run.** No simulator is available. Selectors follow the
   screens' testIDs and labels, but they may need fixes on the first development build.
3. **Voice.** The 580 Yuna clips can be rendered only on macOS (`say`). Until then cues
   use system speech, which may stop on a locked iPhone. That is the reason ADR 0005
   chose clips.
4. **Device behaviour.** These are all on the device checklist and unverified: the
   10 Hz pose rate, its thermal limit, Live Activity, lock-screen audio, notification
   timing and haptics feel.
5. **Design feel.** "iOS Fitness, native-level" is judged by people on a device. The
   components follow the Fitness patterns (dark canvas, three rings, large numerals,
   inset lists, haptics on decisions), but nobody has looked at them on a screen yet.

## Open items carried into trial #5

From trial #4 (fixed, for re-trial): E1, M8, G1, H1, I1. See `p6-trial4-fixes.md`.
