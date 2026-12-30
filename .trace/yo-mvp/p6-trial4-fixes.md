# Trial #4 — fix record

Trial #4 (`p6-application_trial_result.md`) returned FAIL with two Majors (E1, M8), two
minors (G1, H1) and one observation (I1) open. This record lists what was changed for
each, with the evidence that it holds. All five are carried into trial #5 for
independent re-trial.

| Item | Severity    | Status | Commit  |
| ---- | ----------- | ------ | ------- |
| E1   | Major       | fixed  | 37662b2 |
| M8   | Major       | fixed  | 027883d |
| G1   | minor       | fixed  | 067750c |
| H1   | minor       | fixed  | 4cbbf38 |
| I1   | observation | fixed  | 6131eb2 |

## E1 — a created exercise never reached a plan

- `CreateExercise` adds the new exercise to the pending list (setting
  `plan.pending_exercises`). `PrepareWeeklyReview` passes it as `ReviewInput.added`;
  the composer places it on every training day of next week with a diff
  (`ruleId 'added'`, action `add`, "새로 등록한 운동을 다음 주부터 넣어요.").
  Deciding the review clears the list; `KeepCurrentGoals` adds them too; archiving
  removes the exercise from the list.
- An archive that empties the plan no longer reports pain: the restart reason is
  "계획에 남은 운동이 없어요. 가벼운 운동으로 다시 짤게요."
- Evidence: `application/__tests__/e1-created-exercise.test.ts` (4 tests): created →
  next week holds it with the sentence and today shows it; keeping the current goals
  adds it; archived before the review → not added; archiving the only planned exercise
  → next week holds the new one, no restart and no pain sentence.

## M8 — silent over-counts on low boxes with noisy cameras

- `RepConsistency`: the first rep of a set must last `repMs.min` and travel 1.4 × the
  far distance; later reps are checked against the medians of accepted reps (share of
  range 0.6, of duration 0.45). Rejections are `tooFast` / `shallow`.
- Rest noise is measured as 1.4826 × MAD of the level over 2 s (`NOISE_WINDOW_MS`).
  A rest level within 1.3 × noise of a threshold falls back to taps (`unreliable`).
  During a set, rest is widened to 2.5 σ for baseline signals.
- `RestBaseline` corrects the quantile bias and re-centres on the median of samples
  within max(0.5 × gap, 2σ); healing needs a jump beyond gap + 3σ.
- The starter calibrator floors `repMs.min` at 0.6 × the starter's minimum.
- Evidence: `motion/__tests__/rep-consistency.test.ts`;
  `robustness.int.test.ts` now runs the judge's matrix (boxes 8–15 cm, σ 0.009–0.015,
  seeds 21–25, both protocols) and requires zero over-counts. Result on 900 sets:
  OVER 0 (was 30), UNDER 37, tap fallback 54. Out of sample (seeds 31–35): 4 over-counts
  of ~750 counted sets, all seed 33 at σ ≥ 0.012 on boxes ≤ 10 cm, each one rep after
  the target. §3 states this residual instead of "never counts silently wrong".
- Trade-off chosen on purpose: a missed rep is visible and fixed with "+1"; an
  invented one is not.

## G1 — rings counted archived exercises as planned

- `ArchiveExercise` records the day (setting `exercise.archived_on`).
  `RingCalculator` and `MonthCalendarBuilder` take a `RetiredLookup(exercise, date)`:
  from the archive day on, an archived exercise's planned sets count only where the
  user still logged them. Weeks before the archive day keep their score.
- The month calendar now indexes goals of archived exercises that sessions logged
  (it dropped them before, so their past sets vanished from the calendar).
- Evidence: `application/__tests__/g1-archived-rings.test.ts` (2 tests): archive on
  Tuesday → week planned sets 12 → 8, calendar week and Wednesday agree; an earlier
  week's rings are unchanged by a later archive.

## H1 — available days, equipment and sore areas could not be changed

- `UpdatePreferences` takes `availableDays`, `equipment` and `soreAreas`; the next
  review re-lays outside days through the N4 path. 설정 has a "내 운동 조건" group with
  chips for each.
- Evidence: `application/__tests__/settings.test.ts` (the three fields change, empty
  days are refused; weekend-only days → next week on Saturday and Sunday only); mobile
  `SettingsScreen` test (toggling 화요일).

## I1 — a long break resumed at the old dose

- Product decision taken: after three or more weeks without any training, the week back
  starts at the recovery dose (`LongBreakRule`, right after `PainRedRule`;
  `ProgressionPolicy.longBreakWeeks = 3`), then builds up through the ordinary rules.
  Pain still comes first.
- `weeksAway` is counted from the latest of the last trained day, the schedule start and
  the reviewed week's first day, so a new user who has not trained yet is not "away".
- The sentence names no week ("오래 쉬었으니 스쿼트를 가볍게 다시 시작해요."), because
  the comeback week may already be under way.
- Evidence: `application/__tests__/i1-long-break.test.ts` (10 weeks away → 2 × 10 to
  2 × 7 with the sentence; two weeks away keeps the dose; a new user is not away);
  `coach/__tests__/progression.test.ts` "LongBreakRule".

## Checks after these fixes

- `pnpm check` (oxlint, oxfmt), `pnpm ts:typecheck`, `check-architecture`: pass.
- Vitest: 79 files, 878 tests pass. Mobile jest: 15 suites, 51 tests pass.
