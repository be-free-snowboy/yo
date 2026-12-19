# Checkpoint p6 — application layer (`@yo/application`) — self-judgment

## What the phase had to deliver

The spec's user journeys as use cases over ports, so the app (Phase 7) only renders
views and wires adapters. Architecture §11. Dependency direction: application →
domain, motion, coach, ai; never a device API (ports only), never `Date.now()`.

## Evidence

| Area | Use cases | Tests |
|---|---|---|
| Onboarding (처음 시작) | `CompleteOnboarding` (first week from today, medical notice for rehab, schedule start recorded) | `onboarding.test.ts`, `n4-first-week-layout.test.ts` |
| Today (오늘) | `GetTodayOverview`, `CheckReadiness`, `BuildMinimumSession` | `today.test.ts`, `readiness.test.ts` |
| Workout | `WorkoutSessionService` (camera/manual/timer, command journal, set progress, catch-up, cues, notifications, Live Activity, keep-awake) | `workout-camera.test.ts`, `workout-timer.test.ts`, `set-progress.test.ts` |
| Pain (통증 신호등) | `RecordWorkoutSummary`, `RecordMorningPain`, `MarkPainfulExercises` | `pain.test.ts` |
| Exercises and goals | `ListExercises`, `CreateExercise`, `ArchiveExercise`, `EditGoal`, `RemoveMotionTemplate` | `goals.test.ts`, `archive-and-schedule.test.ts` |
| Enrollment | `FrameRecorder`, `AnalyzeReferenceClip`, `RunMotionTrial`, `SaveMotionTemplate` | `enrollment.test.ts` |
| Weekly review | `PrepareWeeklyReview` (rules or AI, restart, steady re-layout, comeback), `ApplyScheduleSuggestion`, `AcceptWeeklyReview`, `KeepCurrentGoals` | `weekly-review.test.ts`, `comeback.test.ts`, `n4-first-week-layout.test.ts` |
| Reports | `GetWeekReport`, `GetMonthCalendar`, `GetDayDetail`, `GetExerciseProgress` | `reports.test.ts` |
| Action plans (P1) | create / update / delete / list / reschedule reminders | `action-plans.test.ts` |
| AI connection | `GetAiConnection`, `SaveAiApiKey`, `ConnectOpenRouter`, `DisconnectAi` (keys only in `SecretStore`) | `ai-connection.test.ts` |
| Backup | `ExportBackup`, `ImportBackup` (`SqliteBackupStore` in persistence) | `backup.test.ts` |
| Settings | `GetPreferences`, `UpdatePreferences` | `settings.test.ts` |

Real-SQLite journeys: `packages/persistence/src/__integration__/application/journeys.int.test.ts`
(onboarding → workouts → review → reports → backup round trip over `node:sqlite`).

Checks at this checkpoint (a694d61): `vitest run` 66 files / 756 tests pass; oxlint clean;
`tsc --noEmit` clean per package; `check-architecture.mjs` rules hold.

## Verdict (self)

PASS with these honest limits:

1. All pose input is synthetic; device adapters (expo-sqlite driver, pose plugin,
   notifications, audio, Live Activity, secure store) arrive in Phase 7.
2. A comeback after weeks away holds the old goals (NotPerformed). A return from a long
   break might deserve an easier first week; the spec does not say so, so the rules
   engine does not invent it.
3. After a comeback or partial week the next review re-lays onto the steady days of the
   available days; a schedule the user had shortened earlier is not remembered there.
4. The rest-noise guard (3.2 σ) and the baseline bias correction are tuned on synthetic
   data; Phase 0 device validation must confirm them.

## Open items carried into trial #4

None from trial #3 (all fixed; see `p3-p5-trial3-fixes.md`).
