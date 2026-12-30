# Checkpoint p3–p4 — self-judgment

Scope: Phase 3 (workout engine, voice, wellbeing, first week) and Phase 4 (progression
and reporting) of [`docs/plan/YO_MVP_PLAN.md`](../../docs/plan/YO_MVP_PLAN.md), all in
`@yo/coach` (pure; depends on `@yo/domain` only). Also carried over: trial #1 items.

## Evidence

| Requirement (spec / architecture) | Evidence | Verdict |
| --- | --- | --- |
| Timer from timestamps, never accumulated (inv. 6); elapsed sets auto-logged after suspension | `session/workout-runner.ts` (`advance` catch-up), `workout-runner.test.ts` "catches up whole sets" | pass |
| Prepare 3 s only before the first non-camera set; camera sets start immediately; rest uses the finished item's rest | runner + tests | pass |
| Pause/resume shift deadlines; skip; end early keeps completed sets | tests | pass |
| Today's dose ≠ goal (P2); readiness changes dose only, with a reason | `wellbeing/readiness.ts`, `wellbeing.test.ts` | pass |
| Voice: spec sentences verbatim, native numerals for reps, Sino for numbers, pre-rendered clip manifest covers every cue (ADR 0005) | `voice/*`, `voice.test.ts` manifest-completeness test | pass |
| Voice timeline: start, half, 10 s left (not stacked on short sets), 3-2-1, re-plan after resume without repeating the start | `voice-cue-planner.ts`, tests | pass |
| Lock screen (Live Activity) state with absolute `endsAt`; phase-end local notification | `session/lock-screen.ts`, `lock-screen.test.ts` | pass (native side → Phase 7) |
| Pain traffic light (green ≤ 2, yellow ≤ 5, red > 5 or morning rise ≥ 2; baseline-aware) | `wellbeing/pain-traffic-light.ts`, table tests | pass |
| Minimum 5-minute session; counts for consistency | `minimum-session.ts`, tests (≤ 300 s, drops from the end) | pass |
| First week from onboarding (goal, days, equipment, sore areas), starter templates so reps can be counted on day 1, 2–3 spaced days | `planning/first-week-planner.ts`, `planning.test.ts` | pass |
| Action-plan reminders (implementation intentions) | `planning/action-plan-schedule.ts`, tests | pass (time-zone conversion → platform adapter) |
| Weekly rule table (spec) as a rule chain with one policy value | `progression/rules.ts`, `policy.ts`, `progression.test.ts` (each row) | pass |
| Consistency < 60 % → no increase + "주 N일 대신 M일" suggestion keeping used days | `weekly-review.ts`, tests | pass |
| Deload after 3 increase weeks; return afterwards | `goal-trend.ts`, rules, tests | pass |
| Theil–Sen 6-week trend; plateau ≥ 3 flat weeks | `theil-sen.ts`, `plateau.ts`, tests (single outlier ignored) | pass |
| Weekly review: diff "무엇이 왜 바뀌었는지", new goal *versions*, proposed plan, nothing saved before acceptance | `WeeklyReviewComposer`, tests | pass |
| Rings (volume, achievement over performed sets, consistency), day rings with star for unplanned days | `reporting/rings.ts`, tests | pass |
| Month calendar with week rows (rings + changed goals) | `reporting/calendar.ts`, test | pass |
| Records, muscle balance (1.0/0.5), trend with goal markers and camera range | `reporting/*`, tests | pass |
| Three-sentence feedback + one line per exercise + recount hint > 15 % | `reporting/feedback.ts`, tests | pass |
| Korean particles correct for any exercise name | `voice/josa.ts`, tests | pass |
| Trial #1 M5 (same-day order, duplicate revisions) | Found incomplete during this phase: `GoalHistory` sorted by date only. Fixed: sort by (validFrom, revision), duplicates throw; new domain test | pass (late) |

Commands: `npx oxfmt`, `npx oxlint .` (clean), `tsc --noEmit` per package,
`node scripts/check-architecture.mjs`, `npx vitest run` → 341 tests green; coach coverage
≈ 98 % statements / 95 % branches.

## Open items / risks

1. Pain is recorded per session, so a red light stops every exercise of that session.
   This is the spec's model; a per-exercise pain prompt would be more precise (stage 2).
2. Timed goals grow only with a recorded RPE (conservative). If users skip RPE, timed
   goals hold; the app should make the RPE tap part of the finish screen (Phase 7).
3. Month calendar picks the week's active plan by `weekStart`; plans with a different
   week start than the user's setting fall back to `contains`.
4. Voice clip rendering and playback, Live Activity and notifications are pure plans here;
   their native execution is Phase 7 and needs device validation.
