# Checkpoint p8: end-to-end proof (self-judgment)

## What the phase had to deliver

- Headless journeys in `e2e/`: onboarding → first week → camera and timer workouts →
  pain red → weekly review → AI proposal (fake provider) → backup and restore.
- A green CI pipeline.
- A device verification checklist.

## Evidence

The `@yo/e2e` package holds four continuous, multi-week stories of one person each. They
run over a migrated `node:sqlite` database through the composed application, and the
clock moves day by day.

| Journey | What it proves |
| --- | --- |
| `rehab-knee` | P3 rehab user with a sore knee: the medical notice is required; the first week loads nothing on the knee; camera, tap and timer sets; a kill mid camera set; red pain → paused → removed → back at the recovery level after a pain-free week; reports, calendar and day rings match the stored logs for 4 weeks |
| `busy-user` | 8 weeks: 1 of 3 days → the schedule suggestion (now 2 days at least) survives a goal edit; a sore area and lost equipment in 설정 change the next review with no pain wording; an archive mid-week stops counting it in the rings from that day; a registered exercise joins next week; 4 weeks away → one review, this week, recovery dose; a never-trained goal keeps its dose |
| `ai-proposal` | Fake provider: the key is only in the secure store; a good answer is sanitized; the request has no time zone, ids, key or pain score; a bad answer and a network error fall back to the rules with their reasons; a backup carries no key |
| `backup-restore` | A new phone after import shows every screen deep-equal to the old one at three moments; goal histories and the motion template match; only the API key differs; the new phone carries on counting and reviewing |

The journeys found two real bugs, and both are fixed with unit tests: rings counted sets
paused for pain, and a resumed exercise came back on dropped days. Follow-ups fixed in
the same phase:

- the schedule suggestion now stops at two days a week;
- a never-trained goal keeps its dose after a break;
- the archive wording no longer reads as a missed week.

CI (`.github/workflows/ci.yml`, `pnpm test:ci`):

- `verify:package` now points at the existing script, and its consumer contract checks
  real `@yo/domain` exports (ESM, CJS and types).
- `check:architecture`, `check:voice` (manifest in step with the cue catalogue) and the
  UI-kit and mobile jest suites are added.

Run locally, every step passes:

- sync check, build, typecheck and lint/format;
- coverage: 92 files, 960 tests; statements 97.5 %, branches 93.2 %; thresholds 90/85/90/90;
- UI jest 183 tests, mobile jest 70 tests;
- `verify:package`;
- `pnpm audit --prod --audit-level=high` (11 moderate, none high).

`docs/device-verification.md` lists everything only a phone can confirm.

## Verdict (self)

PASS, with these limits:

1. **Synthetic poses.** The journeys use synthetic poses and faked devices: audio,
   notifications, Live Activity and the secure store.
2. **GitHub Actions.** The pipeline has not run on Actions yet. It will on the pull
   request.
3. **Stale-proposal check.** `acceptReview` refuses a stale proposal only when one of
   its new goals conflicts. A proposal prepared before an `EditGoal` on an exercise
   without a new version is still accepted. The screen always reloads after 고치기, so
   the app cannot reach this.

## Open items carried into the final gate

All trial #5 items are fixed (see `p7-trial5-fixes.md`) and await independent re-trial.
P15 (mirroring with rotation) needs a device.
