# Trial #2 fixes — p3–p4 (coach engine · progression · reporting)

Verdict being answered: [`p3-p4-coach-engine-progression-reporting_trial_result.md`](p3-p4-coach-engine-progression-reporting_trial_result.md) (FAIL: 1 Blocker, 11 Major, 11 minor).
Every repro is now a permanent test. Commits `8edce17` … `afc1b98` on `feat/yo-mvp`.

| Id | Fix | Proof |
| --- | --- | --- |
| B1 | `variantGoal` returns `{piece, isNew}`; an existing variant goal is reused, never re-inserted; revisions via `GoalHistory.revise`; `compose` converts domain exceptions to `review.failed` | `trial2-progression.test.ts` "B1 and M11" (red squat → existing sit-to-stand goal, `newGoals` empty; harder variant → rev 3) |
| M1 | Every runner command (`completeSet`, `skip`, `pause`, `end`) first catches up elapsed time; caught-up events are returned, or kept pending if the command is refused | `workout-runner.test.ts` "commands after a suspension" |
| M2 | `PhaseEndSchedule` returns the whole timed chain with unique ids (`PHASE_END_ID_PREFIX`), stops at camera/manual sets, final text "오늘 운동 끝" | `lock-screen.test.ts` (6 notifications for 3×30 s; none while paused; re-planned after resume) |
| M3 | Completion = goal difficulty on full-dose trained days only (`goal.sets × trainedDays`); missed days → consistency; underperform needs a trained previous week with adherence ≥ 60 %; Architecture §6 amended | R1 → increase (+2), R2 → hold, 4/5 days → increase, 2 days at 70 % twice → cut, schedule-short previous week → hold |
| M4 | `SetLog.adjusted` (schema v2) + runner marks lighter doses; minimal and non-`good` readiness days are not evidence; `AdjustedWeekRule` | R6 → hold; minimal week → hold; migration test v1 → v2 |
| M5 | `DeloadReturnRule` requires green, RPE < 9, completion ≥ 80 %; red beats a user edit; yellow holds an edit that adds volume | R3 (yellow, RPE 9 → hold; fine → restore), R4 (red → pain-red; yellow → rev 3 back to 10; lowering edit kept) |
| M6 | `nextSeconds` caps at +10 %, floor-rounds to 5 s only within the band; aerobic add-set keeps volume ≤ +10 % | R5 table 20–60 s × both steps; R9 |
| M7 | Green ⇔ after ≤ 2 and morning ≤ baseline; baseline never widens green | `wellbeing.test.ts` table rows from the verdict |
| M8 | `Session.painfulExercises` + `lightFor`; paused exercises resume at recovery level after a pain-free week; empty proposal → `restart` | `trial2-progression.test.ts` "M8" (scoped removal, unanswered → restart, resume on former days) |
| M9 | `FirstWeekPlanner.plan(profile, startDate, ids)`: rest of the onboarding week (or next week), spaced days, `weekStartsOn` | `planning.test.ts` "onboarding day" (Friday → fri, sun; Saturday → next week; Sunday start) |
| M10 | Stepping slot by pattern (step-up, march) first; owned equipment ranked first | every usable owned item is used; step-box owner gets step-ups (rehab, fitness) |
| M11 | `GoalHistory.revise` stamps `nextRevision()`; supersedes chain validated | `trial2-domain.test.ts` (branch edit → rev 3; foreign supersedes rejected) |
| m1 | Calendar rows scored over their own dates (`RingCalculator.span`), plan per date via `planOn` (active > archived) | Sunday-start row test, archived vs active |
| m2 | Per-action sentences (`changeSentence`), no "모두" for one set, Korean particles | table test of all actions |
| m3 | Countdown numbers that overlap the phase announcement are dropped; manifest built from the program and options; finish line composed from number clips (linear) | voice manifest test (rep 80, `left.15`, 6 count clips) |
| m4 | Caution trims strength items only | wellbeing test |
| m5 | Restore ends the increase streak; deload by amount when fewer sets would miss 65 % ± 5 % | `trial2-progression.test.ts` "m5" |
| m6 | `allMet`/`minSurplus` over the best expected sets | bonus-set test |
| m7 | Minimum session falls back to an amount that fits the budget | 1200 s march → 300 s; 10 s budget |
| m8 | Starter calibration narrows the range by the rest noise (`noiseCorrection`); `MotionTemplate.isStarter()`; box × torso × noise matrix | `robustness.int.test.ts` "m8" (25 cases × 3 seeds within 5 %, quiet at rest and on the box; 10 cm @ σ 0.01 never a silent miscount) |
| m9 | `replaceSetPiece` dedupes and freezes through `WeekPlan.create` | `trial2-domain.test.ts` |
| m10 | `GoalHistory.convertToTimed`; composer converts per exercise | domain test; composer test (template removed) |
| m11 | Checker applies the dependency rule to tests (only a lower package's `/testing` extra) | manual negative check (`coach` test importing `@yo/ai` → violation) |
| trial #1 m6 | Template frames private, copy on read | domain test |

Also from the AI helper's report: a red exercise with a user edit is now removed by the
rule engine itself; the AI sanitizer's red-light guard stays as defence in depth.

Commands: `npx oxfmt`, `npx oxlint .` (clean), `tsc --noEmit` in every package,
`node scripts/check-architecture.mjs`, `npx vitest run` → 586 tests green.

Honest limits that remain: synthetic pose data only (no device run yet); a 10 cm step at
σ 0.01 may need a second trial; pain is still asked per session first and per exercise
only when not green.
