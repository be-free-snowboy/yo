# Trial #4 — checkpoint p6 (application layer) + re-trial of trial #3 — Chief Justice verdict

Judged: `2df4c7b` (`feat/yo-mvp`), worked on `judge/trial4`. My fixes: `1d68b8b`, `af4bc82`,
`92e83be`, `43a2ce2`, `031fb7a`.

Anchor: Architecture §0 (a coach that keeps leading an ordinary person, safely, at home, never
silently wrong); P1–P3; invariants 1–6; spec `docs/product/mvp-spec.md`.

## 1. Verdict

**FAIL.** I fixed two Blockers and five other defects. Two Majors remain open:

- **E1.** An exercise the user creates never reaches a plan.
- **M8.** The m8 residue: silent over-counts on low boxes with noisy cameras. Since N1 these
  over-counts feed progression.

Both need a product or motion-design decision, so I left them as findings.

| Severity | Found | Fixed by judge | Open |
|---|---|---|---|
| Blocker | 2 (C1, E2) | 2 | 0 |
| Major | 6 (D1, A1, F1, E3, E1, M8) | 4 | **2** (E1, M8) |
| minor | 4 (B1, G1, H1, I1) | 1 | 3 |

The self-judgment's claims hold for the happy paths it tests. They fail on paths a real user
takes:

- a long break;
- a late review;
- an edit made while the review screen is open;
- a kill while paused;
- pain reported mid-week.

## 2. Findings

| Id | Sev. | Status | Where | Evidence and reproduction |
|---|---|---|---|---|
| C1 | Blocker | fixed `1d68b8b` | `application/src/review/weekly-review-schedule.ts:5,23` | **The coach went silent for good after a long break.** `due()` looked back only 56 days. After more than 8 weeks away no week was ever due again and today stayed empty. Onboarding refuses a second run (`onboarding.already_done`). Repro: plan in the week of 2026-10-05, app opened 2026-12-16 → `items 0, reviewDue false`, `prepareReview` → `review.not_due`. Fix: when the usual window holds no ended active week, search the whole history. Test: `trial4-review.test.ts` "ten weeks away". |
| E2 | Blocker | fixed `43a2ce2` | `application/src/review/decide-weekly-review.ts:89` | **A stale review broke the goal history.** §11's own review flow is "EditGoal for next week, then prepare again". A screen that accepted the proposal it already held stored the rule version with the revision the edit had just taken. On SQLite this threw `UNIQUE constraint failed: set_pieces.exercise_id, set_pieces.revision` out of the use case (an exception, not a `Result`). On the in-memory fake every later `historyFor` threw `GoalHistory has two versions with revision 2`, so today, workouts and reviews all crashed. Fix: `AcceptWeeklyReview` checks each exercise's `nextRevision()` against the proposal and returns `review.stale`. The in-memory fake now enforces the same uniqueness as SQLite. Tests: `trial4-review-decide.test.ts`, `persistence/.../application/trial4.int.test.ts`. |
| D1 | Major | fixed `1d68b8b`, `031fb7a` | `application/src/review/prepare-weekly-review.ts:163` | **A late review blamed the user.** Sunday's review done on Thursday proposed Mon/Wed/Fri for the week already under way, and Mon–Wed had no plan to train. The next review read adherence 1/3 → `consistency-gate`, goals held, "주 3일 대신 1일로 줄일까요?". The user had beaten the goal on every day they could train. Fix: a proposed week that started before today is trimmed from today, like a comeback, and recorded as a partial week. The review after it re-lays onto the full week before it (the user's own, possibly shortened, days), else onto the steady days. Tests: `trial4-review.test.ts` (adherence 1, `increase`, no suggestion; a 2-day schedule stays 2 days; a Monday review changes nothing). |
| A1 | Major | fixed `af4bc82` | `application/src/workout/workout-session.ts:485` | **A kill while paused lost the set.** Set progress was restored only if the replayed runner stood in that set's work phase. A set paused at kill time came back paused with a fresh counter: 4 camera reps became `count 0`, and the set logged `[0]`. Manual: 3 taps became 1 after the next tap. Fix: end the paused set with its saved reps at the pause, keep the workout paused, and journal resume, completeSet and pause at that instant (a second kill replays to the same state). Test: `trial4-set-progress.test.ts`. |
| F1 | Major (P3) | fixed `92e83be` | `application/src/shared/session-program.ts:89,174` | **Red pain did not stop the exercise this week.** Pain 8 named on squats on Monday (red, "전문가 상담"), and Wednesday's 오늘 still offered `['스쿼트','플랭크']` at the same goal; red acted only at the weekly review. Fix: an exercise whose latest session in the current plan week was red for it is left out, and `TodayOverview.painPaused` names it. Red from an earlier plan week does not hold back an exercise that came back after a pain-free week. Architecture §5 amended. Test: `trial4-pain.test.ts`. |
| E3 | Major | fixed `43a2ce2` | `application/src/review/prepare-weekly-review.ts:240` | **A restart week could bring back an archived exercise.** When every exercise stopped for pain, the restart week was built from the whole library. It could pick an exercise the user had archived (step-up, archived weeks ago) as "new": that re-activated it and gave it a second revision-1 goal. Before E2 that corrupted the history; with only the E2 guard the review could never be accepted. Fix: archived library exercises are excluded from the restart. Test: `trial4-review-decide.test.ts` (E3). |
| B1 | minor | fixed `af4bc82` | `application/src/workout/workout-session.ts:1001` | **A rep taken back came back after a kill.** Tap 1, then −1 to 0: `workout.set_progress` kept `achieved 1`, so a restart logged a phantom rep and ended the set. Fix: a zero count clears the row. Test: `trial4-set-progress.test.ts`. |
| E1 | **Major** | **open** | `application/src/exercises/exercise-catalog.ts:80`; `coach/src/progression/weekly-review.ts:780` | **A created exercise is never scheduled.** `CreateExercise` (spec flow 2, "운동 등록") stores an exercise and a goal, but no use case places a goal in any `WeekPlan`. `proposePlan` carries only the plan's own pieces. Repro: seed squat on Friday, create "벽 밀기" → 오늘 `['스쿼트']`, and every later week is the same. Side effect: if such an exercise is the user's other active one, archiving the last planned exercise empties the plan, and the review returns `restart` with the false reason "통증 때문에…". |
| M8 | **Major** (was m8 minor) | **open** | `motion/src/counting/camera-set-tracker.ts`, `motion/src/enrollment/starter-calibrator.ts:55` | **Silent over-counts remain.** Independent matrix: boxes 8/10/12/15/20/25 cm × torso 0.45/0.52/0.58 × σ 0.003–0.015 × seeds 21–25 (not the builder's 7–9), 6 s lead, 10 s tail, 17 reps on 15 at 2 s and 10 on 10 at 3.2 s. Results: **OVER (silent, no fallback) in 13/150 at 8 cm, 23/150 at 10 cm, 17/150 at 12 cm, 18/150 at 15 cm**, all at σ ≥ 0.009; none at 20–25 cm. Cases: 10 cm, σ 0.009, seed 22: 17 → **18**, with idle-stop. 15 cm, σ 0.012, seed 21, 10 at 3.2 s → **11**. Mechanism seen: no ready pose, so the baseline was calibrated from history, and a 535 ms "rep" (range 0.18) was counted while the user stood still. The starter's `repMs.min` 800 is overridden by the trial's 250 (`Math.min`), so the gate accepts it. The 3.2 σ guard compares rest with the *near* threshold only. Since N1 a camera set is no longer capped at the target, so phantom reps become "+1 beyond target" evidence for `IncreaseRule`. §3's claim "the app never counts silently wrong" is false on this matrix. A quick experiment (min = max(draft, starter)) cut OVER by ~70 % but broke an existing test and added misses on 20 cm boxes, so I reverted it. |
| G1 | minor | open | `application/src/today/get-today-overview.ts:147`, `reports/reports.ts` | **Rings count archived exercises as planned.** After an exercise is archived mid-week, the rings still count it as planned for that week: volume 0.75 / day 0.5 with everything else done. The weekly "result" sentence is computed from these rings. |
| H1 | minor | open | `application/src/settings/preferences.ts:33` | **Available days cannot be changed.** No use case changes `availableDays`, equipment or sore areas after onboarding. The N3/N4 re-layout for "days the user no longer has" is unreachable from the app, and a user whose week changes can only shrink the old days through the suggestion. |
| I1 | observation | open | `coach` `NotPerformedRule` + comeback | **A long break resumes at the old dose.** After 10 weeks away the comeback week resumes at the last goals (the builder's limit 2). For rehab (P3) this is a product decision: the spec is silent. |

## 3. Re-trial of trial #3 items (independent reproductions, not the builder's tests)

| Id | Verdict | Reproduction |
|---|---|---|
| N1 | **holds** | Through `WorkoutSessionService` with synthetic camera frames: step-up 2×10, 12 reps each set → logs `[12,10,camera]` twice and idle-stops. Three camera workouts a week, reviewed: goals 10 → 11 → 12, then `default-hold` at 12 (the user still does 12). See M8 for what this now exposes. |
| N4 | **holds** | Real onboarding on Sun/Sat/Fri/Thu/Mon with every day available: first weeks `[sun]`, `[sat]`, `[fri,sun]`, `[thu,sat]`, `[mon,wed,fri]` → next week `[mon,wed,fri]` each time, adherence 1, no suggestion. |
| N7 | **holds** | Through the app: plank 2×30 s, paused at 13 s for 47 s → set 1 logged `[3000, 80000]` (real start), set 2 `[100000, 130000]`. |
| N8 | **holds** | 5 s plank reviewed five weeks (all met, RPE 6) → 5, 6, 6, 7, 7. |
| m8 residue | **not fixed** → M8 (Major) | See M8. The builder's matrix passes only for its own seeds and script (9 s still lead). |

## 4. New behaviour since trial #3

| Area | Verdict |
|---|---|
| `ArchiveExercise` | Works: today and lists update, the next review removes the exercise with a reason, and the last one is refused. Gaps: G1, and E3 (fixed). |
| `ApplyScheduleSuggestion` | Correct, and still unsaved until accepted. The chosen days used to be lost after a partial week; now kept (`031fb7a`). |
| Comeback / `schedule_started_on` | Correct within 8 weeks. Broken beyond that (C1) and for late reviews (D1); both fixed. |
| Set progress (`set-progress.ts`) | Correct for a running set. Broken when paused (A1) or after −1 (B1); both fixed. |
| `SqliteBackupStore` | Round trip over `node:sqlite` passes (`journeys.int.test.ts`). The exporter skips secret-like keys. `SettingKeys` hold no credential, and keys live only in `SecretStore`. No defect found. |
| Invariants | No `Date.now`, `Math.random` or timers in `@yo/application`; `check-architecture.mjs` holds. Time comes from timestamps. |

## 5. Commands

| Command (in `/home/claude/wt-judge4`) | Before (`2df4c7b`) | After (`031fb7a`) |
|---|---|---|
| `npx vitest run` | 66 files, 756 passed | **71 files, 768 passed** |
| `npx oxlint --deny-warnings` | clean | clean |
| `npx tsc --noEmit -p tsconfig.json` (application, persistence) | exit 0 | exit 0 |
| `node scripts/check-architecture.mjs` | rules hold ✓ | rules hold ✓ |
| `npx oxfmt` on every file I touched | — | applied |

I checked every regression test I added: each fails with its fix stashed (7/8 in
`trial4-review/set-progress/pain`, 3/3 for E2/E3, 1/1 for the schedule follow-up). The one
that passes without a fix is a guard test: a review on the first day of the proposed week
changes nothing. I wrote throw-away reproductions (`zz-*`) and deleted them.

## 6. Open items — FIX instructions

- **E1 (Major).** Decide how a created exercise enters the week, then implement it in one
  transaction with a test that a created exercise appears in 오늘. Two options:
  - **(a), preferred: "next week".** `CreateExercise` records the id in a pending list.
    `PrepareWeeklyReview` passes it as `ReviewInput.added`. The composer puts each added
    exercise on every layout day with the reason "새로 등록한 운동을 다음 주부터 넣어요". It
    is cleared on accept or keep.
  - **(b) "from today".** `CreateExercise` takes `days` and writes a new version of the
    active plan.

  Do not add "every active exercise that is in no plan": pain-paused exercises and switched
  variants are in no plan by design.

  When an archive empties the plan, the review must not report pain. Return an empty plan
  without `restart`, or with a non-pain reason.
- **M8 (Major).** Add my matrix as a regression test, and require no OVER in it:
  - boxes 8–15 cm, σ 0.009–0.015, seeds 21–25;
  - 6 s still lead and 10 s tail;
  - 17 reps on a 15 target at 2 s, and 10 on 10 at 3.2 s.

  Then, in this order:
  1. A rep that *starts the set* without a ready pose must last at least the starter's
     `repMs.min × 0.7`. Keep the trial's shorter minimum only for reps inside an active set.
  2. Extend the rest-noise guard to the far threshold: the excursion margin of the high
     crossing in σ.
  3. Estimate rest noise over ≥ 2 s (MAD of first differences / √2), not the last 1 s.

  Amend §3 so that it no longer states "never counts silently wrong" until the matrix passes.
- **G1 (minor).** Count only sets of exercises still active on each date. Give the ring goal
  lookup the archive date, or drop pieces of exercises archived on or before the date from
  `plannedSets` for the remaining days.
- **H1 (minor).** Add `availableDays`, `equipment` and `soreAreas` to `UpdatePreferences`
  (`profile.update`). The next review then re-lays through the existing N4 path. Test: change
  the days to weekends → next week on weekend days only.
- **I1 (observation).** A product decision: for example, after ≥ 3 weeks without a session, a
  comeback week at the recovery level (65 %) with its own reason.

## 7. Not verifiable here

On-device behaviour (pose, notifications after a process kill, Live Activity, audio, real
camera noise), real AI providers, and the Expo SQLite driver. All motion evidence is
synthetic.
