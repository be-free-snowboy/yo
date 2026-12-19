# Checkpoint p0–p2 — self-judgment

Scope: Phase 0 (foundations), Phase 1 (domain model), Phase 2 (motion engine) of
[`docs/plan/YO_MVP_PLAN.md`](../../docs/plan/YO_MVP_PLAN.md).

## Evidence

| Requirement | Evidence | Verdict |
| --- | --- | --- |
| Authority docs (architecture, ADRs, plan, spec snapshot) | `docs/architecture/YO_ARCHITECTURE.md`, `docs/adr/0001–0007`, `docs/plan/YO_MVP_PLAN.md`, `docs/product/mvp-spec.md` | pass |
| Workspace packages + architecture checker | `packages/{domain,motion,coach,ai,application,persistence}`, `scripts/check-architecture.mjs` (dependency direction, purity patterns, platform imports) | pass (ui/app/e2e pending → Phase 7/8) |
| Shared kernel | `packages/domain/src/shared/*` + tests | pass |
| Invariant 3 (reps need template) at type level | `SetPiece.forReps(…, exercise: MotionCapableExercise, …)`; `@ts-expect-error` test in `catalog.test.ts` | pass |
| Invariant 4 (versioned goals) | `SetPiece.revise` returns new version; `GoalHistory` | pass |
| Entities (Exercise, MotionTemplate, SetPiece, GoalHistory, WeekPlan, Session, SetLog, Readiness, ActionPlan, UserProfile) | `packages/domain/src/**` | pass |
| Library with muscles/variants/contraindications/starter signals | `library/exercise-library.ts`, `library.test.ts` (variant integrity, starter templates valid) | pass |
| Normalization (hip origin, torso scale, aspect ratio) | `pose/body-normalizer.ts`, tests | pass |
| Signals + One Euro | `signals/*`, tests | pass |
| Hysteresis counter, gates, manual corrections | `counting/*`, tests | pass |
| 10 Hz gate (degrade → fallback, recovery hysteresis, stalled camera) | `quality/inference-rate-monitor.ts`, tests | pass |
| Automatic set start/stop (MVP extra #1) | `activity/set-activity-detector.ts`, `CameraSetTracker`, integration tests | pass |
| Enrollment (signal choice, 30/70, rest side, rep durations) + 5-rep trial + advisor | `enrollment/*`, `enrollment.int.test.ts` | pass |
| Accuracy gate: 100 reps ≤ 5 % | `accuracy.int.test.ts` (step-up, squat, calf raise × 3 seeds, 12 fps noisy, partials, out-of-frame) | pass on synthetic data; **on-device validation is a manual gate** |

Commands: `pnpm build`, `npx tsc` per package, `npx oxlint --deny-warnings`, `node scripts/check-architecture.mjs`, `npx vitest run` → 99 tests green; coverage domain ≈ 99 %, motion ≈ 98 % statements / 93 % branches.

## Open items / risks

1. Synthetic kinematics cannot prove real MediaPipe behaviour (occlusion patterns, far-side visibility). Mitigation: Phase 7 native module + documented device protocol.
2. `UserProfile.timeZone` validation is a shape check only; the platform adapter must verify with `Intl`.
3. `verify:package` script still targets the template's single package — to rewrite in Phase 8.
