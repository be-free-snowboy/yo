# `@yo/e2e` — headless end-to-end journeys

Phase 8 of the MVP plan: proof that Yo does what it is for (YO_ARCHITECTURE §0 — a coach
that keeps leading an ordinary person, safely, at home, and is never silently wrong)
over weeks of real use.

Each journey is one person's continuous story. The clock moves day by day, state is
carried across days in a real migrated SQLite database (`node:sqlite`), and every step
goes through the application's use cases composed exactly as the app's composition root
composes them (`createYoApplication`). Only the device ports are fakes: audio,
notifications, Live Activity, keep-awake, the secure store, backup files, the pose camera
(fed with synthetic skeleton frames) and the AI provider (a scripted model at the
`LlmClient` boundary). Assertions are on what the person sees — 오늘, the workout view,
the summary, review diffs and their Korean reasons, reports, rings and the calendar —
and on what is stored.

## Run

From the repository root (never inside `e2e/`, which would pick up stale builds):

```sh
npx vitest run e2e
```

The whole suite runs in a few seconds.

## Journeys

| File                                  | Who                                                | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `journeys/rehab-knee.e2e.test.ts`     | P3: a rehab user with a sore knee, 3 weeks + a day | Onboarding refuses rehab without the medical notice; the first week loads nothing on the knee and starts on the days left. A 5-rep trial teaches the camera her wall push-up, then camera, tap and timer sets are logged untouched. The app is killed mid camera set: the reps survive the restart and the summary is still asked. A red answer scoped to the glute bridge pauses it for the rest of the week (the screen says so) and the review removes it with "통증이 있어서 다음 주는 쉬어요."; after a pain-free week it returns at the recovery level (10 → 7) with the "전문가" sentence. Week reports, the calendar rows and every day's ring match what was logged. |
| `journeys/busy-user.e2e.test.ts`      | P1/P2: a busy user, 8 weeks                        | Trains 1 of 3 days; the review suggests fewer days; a goal edit (고치기) reloads the review and the taken schedule survives. A sore knee and a missing chair in 설정 reach the next review (sore-area and equipment removals, no 통증 wording). Archiving an exercise drops its sets from today's and this week's rings, while the week it was done keeps its score. A registered exercise joins next week, not this one. After four weeks away, one review moves the plan into the current week at the recovery dose ("오래 쉬었으니 … 가볍게 다시 시작해요").                                                                                                               |
| `journeys/ai-proposal.e2e.test.ts`    | §8: AI planning with a fake provider               | The key is stored only in the secure store. A good answer is sanitized: unknown refs, a red exercise, an unavailable day and extra numeric fields are dropped, URLs and Markdown are cleaned; the numbers stay the rule engine's. The model sees refs, aggregates and light colours — never a pain score, a stored id, the time zone or the key. An unusable answer and an unreachable provider both fall back to the rules with the reason. The backup never holds the key; a restored phone keeps the provider but must reconnect.                                                                                                                                          |
| `journeys/backup-restore.e2e.test.ts` | Invariants 1 and 5: a new phone                    | Two weeks of varied use (camera template, pain, a minimal session, a review, a reminder, an archive, a new exercise, an AI key) are exported and imported on an empty phone. A damaged or cancelled import changes nothing. Afterwards every screen — today, week reports, calendars, each day's history, trends, exercises, settings, action plans — is identical at three moments, goal histories and the motion template are identical, reminders are booked again; only the API key is missing. The new phone carries on: its camera counts with the restored template and its review works.                                                                              |

## Harness

- `harness/phone.ts` — `Phone`: one install (a migrated SQLite database opened through
  `@yo/persistence`'s public entries, a `ManualClock`, device-unique ids) with the
  composed application. `restart()` is the OS killing the app: a new process over the
  same database, clock and secure store.
- `harness/workout.ts` — plays a workout the way a person does: countdowns and rests run
  out on the wall clock, camera sets get synthetic reps, manual sets get taps, timed sets
  are held.
- `harness/camera.ts` — synthetic skeleton streams: step-ups (from
  `@yo/application/testing`) and a side-view wall push-up built on
  `@yo/motion/testing`'s body model.
- `harness/ai.ts` — `FakeModel`, a provider stand-in that reads the key from the secure
  store at call time like the real clients, and plays scripted turns against the payload
  it receives.
- `harness/screens.ts` — small readers for the 오늘 screen, morning pain and plans.

## Product bugs these journeys found

1. **Rings counted sets paused for pain** (rehab journey, Friday of week 2). After a red
   light the 오늘 screen held the exercise back but still scored the day out of the
   paused sets, and the week's red ring showed them as missed. Fixed in
   `@yo/application` (`shared/pain-pauses.ts`, used by 오늘, the week report, the calendar
   and the review context); test `packages/application/src/__tests__/pain-paused-rings.test.ts`.
2. **A resumed exercise came back on days the schedule had dropped** (AI journey, week
   3 review). Squats paused in a Mon/Wed/Fri week returned on Friday after the schedule
   had moved to Mon/Wed/Sun, adding a fourth training day. Fixed in `@yo/coach`
   (`WeeklyReviewComposer.proposePlan`); test
   `packages/coach/src/__tests__/resume-on-schedule.test.ts`.
