# Trial #3 — fix record

Trial #3 (`p3-p5-trial3_trial_result.md`) returned FAIL with two Majors and three minors
open. This record lists what was changed for each, with the evidence that it holds.

| Item | Severity | Status | Commit |
|---|---|---|---|
| N1 | Major | fixed | 8576341 |
| N4 | Major | fixed | bf467ed |
| N7 | minor | fixed | 4534b12 |
| N8 | minor | fixed | 52d9e89 |
| m8 residue | minor | fixed | c60d073 |

## N1 — camera-counted rep goals could never increase

- `SetActivityDetector` no longer stops a camera set at the target. It emits
  `targetReached` once ("목표 달성. 여유 있으면 더 해도 좋아요.") and, after the target,
  stops 2.5 s after the user rests (`afterTargetIdleMs`).
- Tap counting (camera fallback) still stops at the target: taps prove nothing more.
- Evidence: `quality-activity` and accuracy tests updated; the judge's four-week step-up
  reproduction now increases (reps beyond the target are logged).

## N4 — a partial first week became the permanent schedule

- `ReviewInput.layoutDays`: the composer lays next week out on those days, every
  exercise on each day, and makes no "fewer days" suggestion for a re-laid week.
- `PrepareWeeklyReview` passes the steady training days
  (`FirstWeekPlanner.trainingDays(availableDays)`) when the reviewed week is the
  partial first week (onboarding day stored as `profile.onboarded_on`, after the week's
  start and no earlier plan) or when its days fall outside the available days.
- Evidence: `coach/__tests__/trial3-n4-layout.test.ts` (3 tests) and
  `application/__tests__/n4-first-week-layout.test.ts` (Sunday onboarding → next week on
  the steady days; a full first week keeps its days; changed available days re-lay).

## N7 — a paused set's start was logged shifted by the pause

- The work phase keeps its real `startedAt` and accumulates `pausedMs`. Skip credits
  only worked seconds; snapshot progress and the half-way voice cue subtract the pause.
- Evidence: `workout-runner.test.ts` "trial #3, N7" (logged start 3000 after a 47 s
  pause; progress 0.5 at 20 of 40 s worked; skip after a pause credits 15 s).

## N8 — small goals could not grow

- When one unit exceeds the weekly cap (time ≤ 9 s at +10 %, aerobic reps < 10), +1 is
  allowed once the goal has stood `ceil(1 / (amount × cap))` weeks, so the average stays
  within the cap. Aerobic rep goals under 10 no longer jump more than 10 % in one week.
- Evidence: `trial3-n8-small-goals.test.ts` (5 s: hold, then 6 s; 9 s: two weeks for
  10 s; 10 s grows every week; step-up 8 reps holds a week, then 9).

## m8 residue — a 10 cm box under noise never idle-stopped, or miscounted

Root cause, measured: the rest baseline's self-healing took p10 of *raw* samples. On a
noisy camera p10 sits about 1.3 σ below the true rest, about one near-threshold on a
10 cm box, so the user's rest read as movement for 35–40 % of frames. The set never
idle-stopped, and a "healed" baseline drifted further.

- `RestBaseline.restLevel`: quantile of a 4-sample moving average, corrected by the
  expected bias `z₀.₉ · σ/√4` (σ from first differences). Square-wave dwell of 5 samples
  still resolves exactly (existing self-heal test).
- `CameraSetTracker` rest-noise guard: when rest is first known (ready pose, still
  window, or the baseline's own history) it compares the rest-to-near-threshold distance
  with the rest noise. Under 3.2 σ it emits `unreliable` and falls back to tap counting
  (`countedBy: 'manual'`, voice notice). Measured on the matrix: the one silent failure
  sat at 2.9 σ; every accurate set at ≥ 3.3 σ.
- The judge's test now runs through `CameraSetTracker` with 9 s of rest before and after:
  box 10/15/20/25 cm × torso 0.45/0.58 × σ 0.004/0.008/0.01/0.012 × seeds 7–9. Every case
  either refuses calibration (new trial), falls back to taps, or counts 14–15 of 15
  (never more) and idle-stops. The old miscount case (10 cm, σ 0.012, seed 8) now falls
  back to taps.
- A conservative miss of one rep in 15 remains on a few low-box noisy sets; the user
  sees the count and can add it with +1. No case over-counts.

## Checks after the fixes

- `vitest run`: 63 files, 746 tests pass.
- `oxlint --deny-warnings`: clean. `tsc --noEmit` per package: clean.
- `node scripts/check-architecture.mjs`: rules hold.

## Honest limits (unchanged)

All pose evidence is synthetic. The 3.2 σ guard and the bias correction are tuned on the
synthetic matrix and must be confirmed on devices (spec Phase 0 gate).
