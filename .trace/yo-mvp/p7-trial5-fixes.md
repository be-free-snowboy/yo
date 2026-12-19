# Trial #5 — fix record

Trial #5 (`p7-mobile-app_trial_result.md`) returned FAIL with two Majors open: M8
(re-opened) and P6. Six minors and observations were also open: P8, P9, P10, P11, P12,
P13, plus P14 and P15. This record lists what changed for each, with the evidence that
it holds. All of them carry into the next trial for independent re-trial.

| Item | Severity    | Status                       | Commit           |
| ---- | ----------- | ---------------------------- | ---------------- |
| M8   | Major       | fixed                        | 6fed0e9, 21b18d0 |
| P6   | Major       | fixed                        | 4f0d370          |
| P8   | minor       | fixed                        | 411180b, df13dbc |
| P9   | minor       | fixed                        | 411180b          |
| P10  | minor       | fixed                        | 411180b          |
| P13  | minor       | fixed                        | 4f0d370          |
| P11  | observation | fixed                        | 411180b          |
| P12  | observation | fixed                        | 411180b          |
| P14  | observation | fixed                        | 4f0d370          |
| P15  | observation | open (device check)          | —                |

## M8 — the camera invented reps, even while the user stood still

- **The noise at its source.** The torso-length scale used to follow every frame at
  0.15 and wandered, so the hip seemed to "rise" for 0.5–1 s. That made the noise
  "reps" long. The scale is now a running mean over the first 50 frames, then 0.02 per
  frame. The rest baseline also follows rest downward once the set has settled.
- **A hold on the far side.** A rep must stay beyond the far threshold for 0.3 ×
  `repMs.min`; otherwise it is rejected as `brief`. The hold comes from the user's own
  trial tempo, so no template or backup schema changes.
- **An opening pair.** The first rep of every set waits for a second rep of the same
  shape within `repMs.max`, and then both count. A lone first rep is rejected as
  `unconfirmed`. The event contract is unchanged; the count can go 0 → 2.
- **A tail-sensitive noise check.** On still windows, p99 of |level − median| is
  compared with the far threshold.
- **Evidence.** The judge's matrix is a regression test: `m8-matrix-*.int.test.ts`, 7
  scripts, seeds 41–53, 6 552 sets, 24 fps and 15 fps with 10 % dropped frames. It
  requires no over-count and at least 75 % exact camera counts per seed.
  - Before: OVER 105, UNDER 343, exact 4 075.
  - After: **OVER 0**, UNDER 310, exact 4 826.
  - Standing still for 25 s: 31 sets counted 1–7 reps before; none now.
  - Unseen seeds 61–70 (5 040 sets): 0 over.
- §3 states the residual and that all of this is synthetic.
- Limits: a camera set of a single rep is never counted by the camera, since the second
  rep confirms the first. The user adds it with +1.

## P6 — sore areas and equipment changed in 설정 were ignored

- `SoreAreaRule` and `EquipmentRule` run right after `PainRedRule`, reading the profile's
  current sore areas and equipment.
  - An exercise that loads a sore area switches to an easier variant that spares it.
    Otherwise it leaves next week ("무릎에 부담이 커서 다음 주 계획에서 빼요.").
  - Missing equipment works the same way, with a doable variant.
- These rules are a plan condition, not pain, so progression is not marked stopped and
  no 통증 wording appears. An emptied plan restarts through `FirstWeekPlanner` with
  "계획에 남은 운동이 없어요…".
- The user's own goal edit never overrides them. `KeepCurrentGoals` keeps pain and
  condition removals and switches out. A pain-paused exercise that no longer fits does
  not come back.
- The 설정 hint now says what changes.
- Evidence: `application/__tests__/p6-conditions.test.ts` (2 tests; both fail without
  the wiring) and `coach/__tests__/progression.test.ts` "SoreAreaRule and EquipmentRule".

## P8 — a rejected rep was dropped silently

- `WorkoutView.rejected = { reason, at }` lasts 4 s, or until +1. The screen shows
  "세지 않은 1회가 있어요 · 맞으면 +1" by the ±1. An out-of-frame rep plays the
  `outOfFrame` cue.
- A lone, unconfirmed first rep (M8) is left out: it is most often noise while the
  user stands still.
- Evidence: `application/__tests__/trial5-workout-ux.test.ts` P8 block, including the
  unconfirmed case (fails without df13dbc), and the mobile `CameraRunScreen` tests.

## P9 — camera permission from a workout

- `usePoseCameraPermission()` comes from `@yo/pose-native` (a pure store in `core`).
  A camera set without permission pauses and shows the prompt in place of the counter:
  allow, Settings, or tap counting (`countByHand`).
- Tap counting names the real camera problem.
- The 10 Hz gate is checked only during work, and the rate monitor resets when the
  camera restarts.
- Evidence: the pose-native store tests and the application and screen tests named in
  the P9 commit.
- Limit: the native permission dialog needs a device.

## P10 — voice toggle

- `WorkoutSessionService.setVoice(on)` adds a 64-pt speaker toggle in the workout
  header. It applies to one workout and starts from 설정.

## P11 — the summary stored defaults as answers

- RPE is optional and stays unset when untouched, so the coach's `assumedRpe` applies.
- Pain is a one-tap scale. While no point is chosen, the button reads
  "통증 없이 기록하기" and stores 0, so the answer is explicit.

## P12 — a workout finished while the app was closed lost its summary

- 오늘 shows "운동 요약이 남았어요" until the summary is answered (`summaryDue`).

## P13 — an edit in the review undid the chosen schedule

- The review screen remembers that the schedule was taken and re-applies it after
  고치기 reloads the proposal.
- Evidence: the mobile `weekly-review.test.tsx` P13 test (fails without the change).

## P14 — feedback did not say why an exercise left

- Per-exercise lines say "통증으로 휴식", "무릎 부담으로 빠짐", "도구가 없어 빠짐" or
  "보관해서 빠짐". The change sentences follow the same rules.

## Not done

- P15 (mirroring combined with rotation) needs a device.
- The morning-pain screen still starts at 0 on a stepper. The user opens it to answer,
  and the stored value is their save.

## Checks at 4f0d370

- `pnpm check`, `pnpm ts:typecheck`, `check-architecture` and `check:voice`: pass.
- Vitest: 86 files, 922 tests. Mobile jest: 70 tests. UI jest: 183 tests.
