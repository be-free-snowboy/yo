# @yo/application

Use cases and ports that orchestrate the Yo core with side effects: one use case per
user intent, each returning a `Result`. `createYoApplication(adapters)` wires them all
for the composition root.

| Area         | Use cases                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| Onboarding   | `CompleteOnboarding`                                                                                 |
| Today        | `GetTodayOverview`, `CheckReadiness`, `BuildMinimumSession`                                          |
| Workout      | `WorkoutSessionService` (start, tick, camera/manual counting, pause, skip, end, resume)              |
| Pain         | `RecordWorkoutSummary`, `RecordMorningPain`, `MarkPainfulExercises`                                  |
| Exercises    | `ListExercises`, `CreateExercise`                                                                    |
| Enrollment   | `FrameRecorder`, `AnalyzeReferenceClip`, `RunMotionTrial`, `SaveMotionTemplate`                      |
| Goals        | `EditGoal`, `RemoveMotionTemplate`                                                                   |
| Review       | `PrepareWeeklyReview`, `AcceptWeeklyReview`, `KeepCurrentGoals`                                      |
| Reports      | `GetWeekReport`, `GetMonthCalendar`, `GetDayDetail`, `GetExerciseProgress`                           |
| Action plans | `ListActionPlans`, `CreateActionPlan`, `UpdateActionPlan`, `DeleteActionPlan`, `RescheduleReminders` |
| AI           | `GetAiConnection`, `SaveAiApiKey`, `ConnectOpenRouter`, `DisconnectAi`                               |
| Backup       | `ExportBackup`, `ImportBackup`                                                                       |
| Settings     | `GetPreferences`, `UpdatePreferences`                                                                |

`@yo/application/testing` provides recording fakes for every port, in-memory
repositories and a unit of work, scenario seeders and synthetic pose frames
(`createTestApplication`). Use-case tests over real SQLite live in
`packages/persistence/src/__integration__/application`.

See [Yo Architecture §11](../../docs/architecture/YO_ARCHITECTURE.md).
