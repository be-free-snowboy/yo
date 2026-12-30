# Device verification checklist

This is everything about Yo that has been built and tested without a phone, but that
only a real device can confirm. Go through it on the first development build, once on an
iPhone and once on an Android phone. Record the date, device, OS version and the result
of each line.

Expo Go cannot run Yo, because it lacks the native pose module. Use a development build.

## 0. Build

- [ ] On a Mac: `pnpm --filter @yo/mobile voice:render`. This renders the 580 Korean
      clips with `say -v Yuna`. Commit the regenerated `voice-clip-assets.ts`.
- [ ] `cd app/mobile && npx expo prebuild --clean`. The MediaPipe model is downloaded,
      its sha256 is checked, and it lands in both native projects.
- [ ] `npx expo run:ios --device` and `npx expo run:android --device`. This is the
      first time the Swift and Kotlin pose code is compiled at all.
- [ ] `maestro test app/mobile/.maestro`. All flows pass; fix any selector that does
      not match.

## 1. Camera counting (ADR 0006, 0008, 0010; Architecture §3)

Follow the steps in `packages/pose-native/README.md` → "Verifying on a device". In
short:

- [ ] Permission: a camera set started without access pauses and asks. Allowing
      resumes the set. Refusing offers Settings or tap counting, and the counter says
      why it counts by taps.
- [ ] Rate: inference stays at 10 Hz or more over 30 minutes of continuous use, with
      no thermal drop below 10 Hz (spec Phase 0 gate).
- [ ] Accuracy: 100 step-ups with at most 5 % error. Also try 20 cm and 10 cm boxes.
- [ ] Standing still in front of the camera for 30 s counts nothing (trial #5, M8).
      Repeat it on an 8 cm and a 10 cm box, and add a set with a half step: the
      synthetic matrix with time-correlated noise over-counted exactly there (final
      trial, F8).
- [ ] Standing on the box for about 4 s in the middle of a set, and bumping the phone
      mid-set: count the reps the camera loses and whether "+1" is offered (F9).
- [ ] Left/right and mirroring: on the front camera, in portrait and in landscape, a
      raised **left** wrist is landmark 15 and moves up (P15).
- [ ] Too dark, out of frame, or the phone moved: the coach says so, and repeated
      trouble falls back to taps. A rejected movement shows "세지 않은 1회가 있어요 ·
      맞으면 +1".

## 2. Voice, lock screen and timers (ADR 0005)

- [ ] With the clips rendered, every cue in a timed workout plays with the phone
      locked: countdown, 절반, 남은 시간 and finish.
- [ ] Without the clips (a fresh build), cues are spoken by the system voice while the
      screen is on.
- [ ] The voice toggle in the workout header mutes and unmutes the coach for this
      workout only.
- [ ] The app is killed mid-set: on reopening, the set's elapsed time and reps survive,
      and the summary is offered on 오늘 if it was not answered.
- [ ] Phase-end notifications arrive on time with the app closed.
- [ ] iOS Live Activity, and Android's lock-screen media session, show the current set
      and remaining time.

## 3. Look, feel and accessibility (Architecture §10)

- [ ] It looks and feels like iOS Fitness, judged by a person: the dark canvas, the
      three rings, large numerals, inset lists and haptics on decisions.
- [ ] Dark interface style on both platforms (Android needs `expo-system-ui`).
- [ ] Dynamic Type at the largest sizes: nothing clips; the exercise grid drops to one
      column.
- [ ] VoiceOver and TalkBack: every control has a label. Steppers are adjustable. The
      escape gesture closes modals. Magic tap counts a rep.
- [ ] Reduce Motion: rings and timers appear without their animations.

## 4. Data and accounts

- [ ] Backup: the export opens the share sheet. Importing the file on a second phone
      shows the same 오늘, reports and calendar, and asks for the AI key again.
- [ ] OpenRouter sign-in (PKCE) returns to the app through `yo://openrouter-callback`.
      Each direct provider key is stored only in the secure store.
- [ ] Notifications for 실행 계획 arrive at the chosen weekday and time.

## 5. Safety

- [ ] Rehabilitation onboarding cannot finish without accepting the notice.
- [ ] A red pain answer pauses the exercise. 오늘 names it, and the next review removes
      it or makes it lighter, with the "전문가와 상담" sentence.
- [ ] A sore area added in 설정 takes loading exercises out of next week's plan, with
      no pain wording.
