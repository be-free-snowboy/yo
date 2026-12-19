# Final trial — Yo MVP — Final Judge verdict

- Judged: `1643767` (`feat/yo-mvp`), worked on `judge/final` in `/home/claude/yo-final`.
- Anchor: Architecture §0 ("a coach that keeps leading an ordinary person, safely, at
  home, and is never silently wrong"), pillars P1–P3, invariants 1–6, and the spec
  `docs/product/mvp-spec.md`.
- Personas: P1, the beginner who keeps quitting; P2, the busy worker; P3, the
  rehabilitation user.

My fix commits, each with a test that fails before it and passes after:

| Commit    | Finding | What                                                                                   |
| --------- | ------- | -------------------------------------------------------------------------------------- |
| `aff2c97` | F1      | A red light that arrives after the week was planned still stops the exercise           |
| `9b1d930` | F2      | A sore area never reaches the AI model                                                 |
| `5f6218c` | F3      | 오늘 no longer calls a week waiting for its review a "rest day"                         |
| `3af5e51` | F4      | 오늘 offers a missed planned day's workout on a day without a plan                     |
| `15f7019` | F5      | Voice off and tap counting survive an app kill                                         |
| `04adf27` | F6      | Action-plan reminders are re-planned on every return to the foreground; §3 degrade text |
| (this)    | F8, F9  | §3 and the device checklist state the motion limits measured in this trial            |

## 1. Verdict

**PASS.** No Blocker or Major finding stays open. The answer to both questions is yes,
with the limits in §7 and §8.

I found two Majors, F1 and F4, and fixed both. The remaining open items are minor or
observations. Each has FIX instructions in §7. The device-only limits are listed in
`docs/device-verification.md` and in Architecture §3.

**Q1. Does Yo achieve its purpose? Yes, on everything that can be checked without a
phone.**

I followed each persona through weeks of real use on a migrated SQLite database, with the
use cases composed as on the device.

- **P3, the rehab user.** The medical notice gates onboarding, and the first week spares
  the sore area.
  - Red pain stops the exercise at once, names it on 오늘, removes it at the review with
    "전문가와 상담", and brings it back gently.
  - Sore areas and lost equipment changed in 설정 reach the review without pain wording.
  - One real hole was in this path. A red answered the morning after the week's last day
    was lost once that week's review had been accepted: the new week offered the same
    exercises at the increased dose (F1, fixed).
- **P2, the busy worker.** The schedule shrinks to the days actually trained, and the
  5-minute session keeps consistency.
  - Before F4, a worker who missed Monday found only "오늘은 쉬는 날이에요" on Tuesday,
    with no way to move. The rule engine already counted such a day as making up the
    missed one, but nothing in the UI reached it (fixed).
  - The Monday after an unreviewed week also read as a rest day (F3, fixed).
- **P1, the beginner who keeps quitting.** A comeback after weeks away gives one review in
  the current week, at the recovery dose.
  - Reminders could silently run out for an app the OS kept suspended (F6, fixed).
  - They still stop for someone who never opens the app for two weeks (F7, open, a
    product decision).
- **Counting.** On my unseen white-noise scripts the camera never counted more than was
  made.
  - With time-correlated synthetic noise it did, on 8–10 cm boxes (F8).
  - A long stand on the box loses that rep without the "+1" notice (F9).
  - Both are stated in §3 and in the device checklist. Only a phone can settle them.

**Q2. Is the architecture sustainable, and does it meet the spec? Yes.**

- **Structure.** Dependencies point one way, and the pure packages hold no I/O, time or
  randomness. All of this is checked in CI.
- **Use cases.** They return values with stable error codes. Ports are narrow, and the
  composition root is single.
- **Data.**
  - Goal versions are append-only.
  - The DB uses forward-only migrations and refuses a database from a newer build.
  - The backup carries its own version and a migrator chain, and excludes secrets twice
    (by design and by `SecretKeyPolicy`).
  - The workout journal now evolves with optional fields.
- **Privacy.** Keys live only in the secure store (`THIS_DEVICE_ONLY`), and Android's
  backup rules exclude it. The AI sees aggregates. After F2 it no longer sees sore areas.
- **Tests.** Coverage is 97 % of statements. The suite has 969 Vitest tests, 183 UI-kit
  tests and 74 mobile tests, plus four multi-week e2e journeys, and now three more.
- **What 10 years and many users would strain:**
  - two very large classes;
  - reports that read up to ten years of sessions on every open.
- Both are listed in §7. Neither blocks.

## 2. Severity table

| Severity    | Found | Fixed by judge                           | Open                    |
| ----------- | ----- | ---------------------------------------- | ----------------------- |
| Blocker     | 0     | 0                                        | 0                       |
| Major       | 2     | 2 (F1, F4)                               | 0                       |
| minor       | 9     | 4 (F2, F3, F5, F6); F10 doc part         | 5 (F7, F8, F9, F10, F11) |
| observation | 7     | 0                                        | 7 (F12–F18)             |

## 3. Findings

| Id  | Severity    | Status                     | Where                                                                                                                               | Description and reproduction                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ----------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | **Major**   | fixed `aff2c97`            | `application/src/shared/pain-pauses.ts:30`; `coach/src/progression/weekly-review.ts:743`                                           | **P3. A red light that arrives after next week is planned is lost.** The review is due on the week's last day, and the morning question for that day's workout comes the next day. Repro: Wed/Sun schedule, Sunday workout with pain 1, the review accepted Sunday evening (march and bird-dog increased). Monday morning pain 7 gives `red`, "이 운동은 쉬고 전문가와 상담해 보세요". On Wednesday, 오늘 offered all four exercises with `painPaused: []`, march at 130 s (increased). Week 2's review never saw the red, so the exercises came back. It happens the same way after a workout done after the review was accepted. Fix: `PainPauses` reads the week before the plan week. A red the review knew about never leaves an exercise planned, so only late reds match. `ExerciseWeek.light` carries such a late red, so the next review removes it with `pain-red`. Test: `e2e/journeys/late-red.e2e.test.ts` (2 of 3 fail before). |
| F2  | minor       | fixed `9b1d930`            | `ai/src/planning/planning-context.ts:310`                                                                                          | **The AI saw sore areas.** The payload carried the rule engine's reasons verbatim: "무릎에 부담이 커서 다음 주 계획에서 빼요.", "허리에 부담이 커서 …". A sore area is health information. The spec sends pain only as a colour. Repro: strength user; knee and lower back marked in 설정; review with Anthropic connected; the request JSON contains 무릎 and 허리. Fix: a sore-area decision's reason is sent without the body part. §8 now also says that the name of an exercise the user created is sent. Test: `planning-context.test.ts` "never names a sore area" (fails before). |
| F3  | minor       | fixed `5f6218c`            | `app/mobile/src/screens/today/TodayScreen.tsx:285`                                                                                 | **The Monday after an unreviewed week read "오늘은 쉬는 날이에요 · 쉬는 것도 운동의 일부예요"** under the review card. No plan covers that day until the review is decided, so the user is misled into leaving. It now reads "리뷰를 마치면 이번 주 운동이 나와요". Test: `final-today.test.tsx` (fails before). |
| F4  | **Major**   | fixed `3af5e51`            | `application/src/today/get-today-overview.ts`; `TodayScreen.tsx`; `ReadinessScreen.tsx`                                            | **P1 and P2: no way to move on a day without a plan.** Repro: Mon/Wed/Fri plan, Monday missed. On Tuesday, 오늘 shows no items, no start button and no minimum session. The spec's rings count "계획이 없던 날의 추가 운동" (a star). The coach already counts an extra day as making up a missed one (`RingCalculator`, review adherence), and `workout.start` takes `planDay`, but nothing in the app reached it. Fix: `TodayOverview.makeUp` names the latest missed planned day of the week, unless an extra day already made up for it. 오늘 offers "놓친 월요일 운동 하기 · N분" through the readiness check with that `planDay`. Tests: `e2e/journeys/make-up-day.e2e.test.ts` and `final-today.test.tsx` (fail before). |
| F5  | minor       | fixed `15f7019`            | `application/src/workout/workout-session.ts:350,384,532`                                                                           | **A muted or tap-counted workout forgot its choice after a kill.** `voice` and `handCounting` lived only in memory. Repro: start a timed workout, `setVoice(false)`, kill, then `resumeUnfinished`: `voice: true` and 11 cues scheduled. A user who refused the camera was put back on camera counting. Both choices are now optional fields of the journal. Test: `final-workout-choices.test.ts` (2 of 2 fail before). |
| F6  | minor       | fixed `04adf27`            | `app/mobile/src/composition/StartupEffects.tsx`                                                                                    | **실행 계획 reminders ran out silently for an app kept in memory.** They are planned 14 days ahead (`REMINDER_HORIZON_DAYS`) and were re-planned only on a cold launch. An app the OS keeps suspended can be opened for weeks without one. They are now re-planned on every return to the foreground. Test: `final-reminders.test.tsx` (fails before). |
| F7  | minor       | open                       | `application/src/action-plans/action-plans.ts:25`                                                                                  | **P1: the coach stops reminding a user who stops opening the app.** Two weeks after the last launch or foreground there is no reminder left, which is exactly when the quitter needs one. This is a product decision; see §7. |
| F8  | minor       | open (device)              | `motion/src/counting/*`; Architecture §3                                                                                           | **Invented reps under time-correlated noise (synthetic).** The step-up starter was calibrated by the 5-rep trial. On top of white σ 0.004 I added AR(1) landmark noise: τ 80/150/250 ms, σ 0.006/0.008/0.010, seeds 81–86, boxes 8/10/15 cm, torsos 0.45/0.58, scripts S1, S4 and S6. Result: **12 over-counts of 698 camera-counted sets** (972 trials, 822 calibrated, 124 fell back to taps). S4 (standing still 25 s, 8 cm box) counted 2–4 reps, and S6 (half step, 8–10 cm) counted 11 of 10. The other 150 trials were refused, and the app asks for a new one. With white noise only, on unseen scripts and seeds, there were 0 over-counts (§4). Real pose noise is correlated, so this needs a phone. §3 and the device checklist now say so. |
| F9  | minor       | open                       | `motion/src/counting/rest-baseline.ts`, `rep-counting-session.ts`                                                                  | **Reps lost without the "+1" notice.** White noise, seeds 91–92, the whole box, torso and noise grid. A 4 s stand on the box mid-set (J2) lost 1–2 reps in 73 of 130 sets, mostly with no `rejected` event. A phone bumped by 3 % of the image (J5) lost 1 rep in 81 of 130 sets. The count is visible and the voice skips a number, but the notice that P8 introduced does not appear. A rehab user who rests on the box is a natural case. |
| F10 | minor       | open (§3 corrected)        | `pose-native/src/react/PoseCameraView.tsx:101`; Architecture §3                                                                    | **Spec "카메라 실행 … 골격 표시는 켜고 끌 수 있음" and the 10 Hz gate's "degrade" step.** No skeleton overlay or toggle exists, and the input stays at VGA. The pose-native README said so, but §3 claimed that degrade "lower[s] input resolution, hide[s] skeleton". §3 is corrected in `04adf27`. |
| F11 | minor       | open                       | `EnrollmentScreen.tsx`; ADR 0005                                                                                                   | **Spec flow 2, partly met.** A reference clip can be recorded, but a video cannot be uploaded ("찍거나 올리고"). There is no skeleton preview of the "1회" segment the app picked. The name of a user-created exercise gets no voice clip; its cue plays without the name. The last point is documented in §10. |
| F12 | observation | open                       | `coach/src/progression/rules.ts` (`IncreaseRule`)                                                                                  | A rehab user progresses at the fitness rate: +1–2 reps on 10 is 10–20 %, and time +5–10 %. The spec's pain-light source ("초록 … 활동을 1~5% 늘림") points lower. This is a product decision. |
| F13 | observation | open                       | `application/src/reports/reports.ts:124,280`                                                                                       | Performance over 10 years. The week report reads 52 weeks of sessions, and `GetExerciseProgress` reads up to 520 weeks on every open, then decodes every set log. At 3 sessions a week that is ~1 500 sessions and ~20 k logs. This is fine for the MVP, but it grows linearly forever. Queries are batched and indexed (`sessions_date`, `set_logs` IN batches). The pose hot path is ~0.1 ms a frame in Node and has no per-frame I/O. |
| F14 | observation | open                       | `application/src/workout/workout-session.ts` (1 225 lines), `coach/src/progression/weekly-review.ts` (1 040 lines)                 | These two classes carry most of the product's behaviour and changes. They are SRP pressure points for a 10-year codebase. Split them: camera-set orchestration, the journal and resume, and effects (cues, notifications, Live Activity) out of the service; layout, resume-after-pain and feedback out of the composer. |
| F15 | observation | open                       | `.github/workflows/release.yml`; CI                                                                                                | `release.yml` is a template leftover: every package is private, so it publishes nothing. CI runs neither `expo export` nor `prebuild`, and the Maestro flows run nowhere. `pnpm audit` reports 11 moderate issues and no high ones. |
| F16 | observation | open (device step 0)       | `app/mobile/assets/voice`                                                                                                          | At this commit only the two sound effects are bundled. The 578 spoken clips need `voice:render` on a Mac. Until then, cues fall back to system speech, which stops on a locked iPhone. That was the reason for ADR 0005. It is listed as step 0 of the device checklist. |
| F17 | observation | open                       | `application/src/settings/preferences.ts`                                                                                          | The goal (재활 / 체력 / 근력) cannot be changed after onboarding. A fitness user who gets injured cannot move to the rehab planner and its medical notice. |
| F18 | observation | open                       | `coach/src/wellbeing/pain-traffic-light.ts`                                                                                        | A user whose usual pain is 3 or more is yellow after every session, so they never progress. This is deliberate (trial #2, M7), but the coach never says why the goal never grows. |

## 4. Re-trial of the trial #5 items

Each verdict comes from my own reproduction, not the builder's tests.

| Item | Verdict                         | Reproduction                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M8   | **holds** for white noise; see F8, F9 | The regression matrix (6 552 sets, 13 seeds) is in CI and passes. My unseen scripts J1–J5 (§3, F9), over all boxes, torsos and noises at seeds 91–92, gave **0 over-counts** in 720 trials, of which 650 were calibrated. Standing still (S4) at seeds 41–42 produced no rejection that offers "+1". With AR(1) correlated noise, 12 of 698 camera-counted sets over-counted (F8): a synthetic, device-only question, now stated in §3. |
| P6   | **holds**; F2 found in it       | Strength user on Mon/Wed/Fri, all sets met at RPE 6. Knee and lower back marked in 설정 on Friday. The review: step-up and squat `sore-area` remove "무릎에 부담이 커서 …", glute bridge "허리에 …", no pain wording. The AI payload carried the body parts (F2, fixed).                                                                                                                                                                                       |
| P8   | **holds**; gap F9               | Code path at `workout-session.ts:925`. A lone `unconfirmed` rep is excluded. In the matrix, S4 gave no offers and S1 gave 13 of 144 sets with a `brief` offer. A long stand on the box or a bumped phone loses reps with no offer (F9).                                                                                                                                                                                                                                |
| P9   | **holds** (logic); device       | `countByHand`, pause without tripping the 10 Hz gate, and the prompt in front of the counter, read and run in the application and screen tests. After a kill, tap counting was lost (F5, fixed). The native dialog needs a device.                                                                                                                                                                                                                                 |
| P10  | **holds**; F5                   | `setVoice` cancels cues and re-plans the phase. Repro of a kill: the voice came back on (F5, fixed).                                                                                                                                                                                                                                                                                                                                                                   |
| P11  | **holds**                       | An untouched RPE is stored as `undefined`. "통증 없이 기록하기" stores 0 explicitly (timer-workout flow).                                                                                                                                                                                                                                                                                                                                                               |
| P12  | **holds** for the same day      | `summaryDue` covers today's sessions only. A workout that ends at 23:50 while the app is closed is not offered on the next day; only its morning question is. Minor, not raised.                                                                                                                                                                                                                                                                                       |
| P13  | **holds**                       | `ReviewScreen` re-applies the schedule suggestion after `reload()` once it was taken (`useEffect` on `loaded`), checked by reading and by `weekly-review.test.tsx`.                                                                                                                                                                                                                                                                                                   |
| P14  | **holds**                       | Red, sore-area, equipment and archive exits each have their own line. My late-red journey (F1) reaches `pain-red` with the restart reason.                                                                                                                                                                                                                                                                                                                            |
| P15  | open (device)                   | Mirroring combined with rotation; listed in `docs/device-verification.md` §1.                                                                                                                                                                                                                                                                                                                                                                                          |

## 5. Spec requirements walk-through

| Spec item                                                    | Status                                                                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Platform: Expo SDK 58, RN 0.88, Expo Router, 4 tabs          | met (exports and prebuilds)                                                                                                  |
| Camera/pose: VisionCamera v5 + MediaPipe Lite, own Nitro plugin | met in code; device-only (Swift and Kotlin never compiled here)                                                              |
| Rep counting: one signal + hysteresis, ±1 always             | met                                                                                                                          |
| Enrollment: 1 clip → skeleton → signal/thresholds → 5-rep trial | partly met: record only, no upload, no rep-segment preview (F11)                                                             |
| 10 Hz gate: measure, degrade, fall back to taps (`manual`)   | partly met: measure and fallback met; degrade lowers nothing, no skeleton (F10)                                              |
| Camera screen: half-screen count, m/n, status, skeleton toggle | partly met: no skeleton overlay (F10)                                                                                        |
| Goals: sets × time/reps, reps only with a template (type-level), versioned | met                                                                                                                          |
| Timer: full-screen ring, auto phases, voice toggle, lock screen | met in code; Live Activity and lock-screen audio are device-only; spoken clips need the Mac render (F16)                     |
| Set-end local notifications                                  | met (device-only delivery)                                                                                                   |
| Weekly rule table, consistency < 60 %, Theil–Sen, plateau    | met                                                                                                                          |
| Pain light (after + next morning; red removes, advises a professional) | met (F1 fixed the week-boundary case)                                                                                        |
| Readiness, minimum session, action plans                     | met (F6 fixed; F7 open)                                                                                                      |
| Automatic set start/stop                                     | met (synthetic)                                                                                                              |
| Reports: 3 rings, month calendar with day rings, star for extra days, trends, records, range trend, feedback, correction hint | met; the extra-day star became reachable with F4                                                                             |
| AI: BYOK + OpenRouter PKCE, JSON schema, sanitizer, rules fallback, colour-only pain | met (F2 fixed)                                                                                                               |
| Keys only in Keychain/Keystore, never in backups             | met                                                                                                                          |
| Storage: SQLite + backup export/import, backup offered after each accepted review, OS backup | met; Android `allowBackup` with secure-store exclusion rules confirmed by `prebuild`                                         |
| Video never stored or sent; only normalized skeleton         | met (by construction; native code unverified)                                                                                |
| Settings: voice, AI, backup, storage                         | met                                                                                                                          |
| Onboarding: goal, days, equipment, sore areas → first week; rehab notice | met                                                                                                                          |
| Weekly review "무엇이 왜 바뀌었는지", accept or edit           | met                                                                                                                          |
| Accuracy gate: 100 step-ups ≤ 5 % error                      | met in synthetic (`accuracy.int.test.ts`); the phone gate is Phase 0                                                         |

## 6. Commands run

| Command (in `/home/claude/yo-final`)                     | At `1643767`                                       | At `04adf27` (after the fixes)                      |
| -------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------- |
| `pnpm test:ci`                                           | EXIT 0                                             | EXIT 0                                             |
| ↳ `pnpm check`, `pnpm ts:typecheck` (10 tasks)           | pass                                               | pass                                               |
| ↳ `check:architecture`                                   | rules hold ✓                                       | rules hold ✓                                       |
| ↳ `check:voice`                                          | 580 clips ✓                                        | 580 clips ✓                                        |
| ↳ `test:coverage` (Vitest)                               | 92 files, 960 tests; statements 97.44 %, branches 93.2 % | 95 files, 969 tests; statements 97.45 %, branches 93.17 % |
| ↳ `test:ui` (jest)                                       | 18 suites, 183                                     | 18 suites, 183                                     |
| ↳ `test:mobile` (jest)                                   | 18 suites, 70                                      | 21 suites, 74                                      |
| ↳ `verify:package`                                       | passed                                             | passed                                             |
| `npx expo export --platform ios`                         | —                                                  | Hermes bundle 6.7 MB, exit 0                       |
| `npx expo prebuild --no-install --platform android`      | —                                                  | done; model downloaded into assets; `CAMERA`, `POST_NOTIFICATIONS` and `allowBackup` with secure-store rules present; `android/` deleted |
| `pnpm audit --prod --audit-level=high`                   | —                                                  | 11 moderate, 0 high                                |
| Throw-away probes (deleted)                              | correlated-noise matrix (F8), unseen scripts J1–J5 (F9), rejections while standing still (P8), the P6 + AI payload journey (F2), week-start change mid-week (holds) | — |

Each new test was run against the code with its fix stashed, and it failed:

- `late-red.e2e` 2 of 3;
- `planning-context` 1;
- `final-today` 1 (F3) and 1 (F4);
- `make-up-day.e2e` 2 of 3;
- `final-workout-choices` 2 of 2;
- `final-reminders` 1.

## 7. Open items — FIX instructions

- **F7 (minor, product decision).** Choose one:
  - (a), preferred: schedule each action plan as a repeating weekly calendar trigger
    (expo-notifications `WEEKLY`, weekday + hour + minute). Reminders then continue
    without launches. Add `scheduleWeekly` to `NotificationScheduler`, keep the id prefix,
    and accept that it follows the device's zone (`Clock` already does).
  - (b): plan 6–8 weeks ahead. Stay under iOS's 64 pending notifications: at most 7
    plans a week, plus a workout's phase ends, which fire sooner and are kept first.
  - Test: no launch for 30 days still leaves a reminder pending.
- **F8 (minor, device).** Add time-correlated landmark noise to the M8 matrix:
  - AR(1) per landmark, τ 80–250 ms, σ 0.006–0.010;
  - scripts S1, S4 and S6;
  - boxes 8–15 cm.
  Tune the hold and the opening pair until it gives 0 over-counts, for instance a hold
  measured in time beyond the far threshold *with* a minimum excursion area, or a
  still-window tail guard computed over correlated windows. Then confirm on a phone
  (checklist §1).
- **F9 (minor).** Two changes:
  - When the baseline heals during a set, or a candidate rep is dropped as `tooSlow`,
    emit `rejected` so that "세지 않은 1회가 있어요 · 맞으면 +1" shows.
  - Consider excluding a long top hold from `repMs.max` (measure the rep from the
    departure to the far side to its return), so resting on the box still counts.
  Test: J2 (4 s top hold) and J5 (3 % camera shift) produce either the right count or a
  notice in every set.
- **F10 (minor).** Build a skeleton overlay with a toggle on the camera run screen, hidden
  on `rateLevel: 'degraded'`. Add an input-resolution step for degrade in
  `PoseCameraView`, for example 480p → 360p.
- **F11 (minor).** Add "영상 올리기" (pick a video, run the landmarker in VIDEO mode over
  it, discard the file) and a skeleton preview of the chosen rep. Synthesize the name of a
  created exercise at registration, or accept the name-less cue and amend the spec.
- **F12–F18 (observations).**
  - F12: a rehab `ProgressionPolicy` with smaller steps.
  - F13: a weekly aggregate table, or bound the progress query to the trend window plus
    records kept incrementally.
  - F14: split the two large classes as described.
  - F15: drop or repurpose `release.yml`; add `expo export` to CI; run Maestro on an EAS
    build.
  - F16: render the clips on a Mac before any device build.
  - F17: allow a goal change in 설정; moving to 재활 requires the notice.
  - F18: say once on the review why a yellow-every-week goal holds.

## 8. What is not verifiable here

- **Native code.**
  - The Swift and Kotlin pose plugin was never compiled.
  - VisionCamera frame delivery, the 10 Hz rate and thermal behaviour over 30 minutes.
  - Mirroring with rotation (P15).
  - The camera permission dialogs.
- **Lock screen and notifications.** Live Activity, lock-screen and background audio,
  notification delivery and Android's media session.
- **Real camera noise.** All motion evidence is synthetic, including mine (F8, F9). Real
  pose noise and its time structure decide both the over-count and the under-count rates.
- **Audio.** The spoken clips need macOS `say` (F16).
- **Look and feel.** The Apple-Fitness look, haptics, Dynamic Type and VoiceOver need a
  person with a phone.
- **Maestro.** The flows were read, not run.

Everything in this list is in `docs/device-verification.md`.

## Addendum (builder, after the verdict)

- **F12 fixed.** `REHAB_PROGRESSION_POLICY` (`weeklyIncreaseCap` 0.05, time and aerobic
  steps 5 %) is chosen by `progressionPolicyFor(profile.goal)` in `PrepareWeeklyReview`.
  A rehab user's 10-rep goal grows by +1 every second week, and a 60 s hold by 3 s.
- Evidence: `coach/__tests__/progression.test.ts` "rehabilitation progression"; the
  rehab e2e journey now shows march 120 → 125 s and bird dog 40 → 42 s in week 2.
- Every check passes: 95 files and 970 tests.
- Not changed: `RepCapRule` still adds one set at the rep cap for rehab users too. That
  step is larger than 5 %, but it comes only after many small steps; it remains a
  product decision.
