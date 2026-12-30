# Yo MVP — Phase-Based Execution Plan

## Final goal (the gate everything is judged against)

> **Ship Yo v1: a publishable Expo (React Native) app, built on a layered monorepo, that
> delivers the approved MVP spec end to end — automatic rep counting and timers that
> need no touch during a workout, a coach that adapts each week with explained targets
> and stops on pain, reports with three rings — with every behaviour proven by unit,
> integration and end-to-end tests.**

Definition of done for the final gate:

1. **Purpose (P1–P3, [Yo Architecture §0](../architecture/YO_ARCHITECTURE.md))** — every
   MVP feature row of the spec and the five MVP extras (automatic set start/stop, pain
   traffic light, readiness check, minimum session, action-plan reminders) is
   implemented and reachable from the app.
2. **Architecture** — packages respect the dependency rule; pure packages have no I/O;
   invariants 1–6 are enforced by types and tests; data formats are versioned.
3. **Proof** — `pnpm test:ci` is green (build, typecheck, lint, format, unit +
   integration + headless e2e, coverage thresholds), the mobile app type-checks and its
   jest-expo suite passes, Maestro device flows exist for each journey.
4. **Honesty** — what cannot be verified in the Linux container (native pose module on
   device, Live Activity, lock-screen audio, Maestro runs) is listed with the manual
   verification procedure.

## Execution model

- **Strict pipeline.** Phases run in order; each phase ends at a **checkpoint**.
- **Checkpoint judging.** At each checkpoint the implementer self-judges
  (`.trace/yo-mvp/{part}.md`), then hands the checkpoint to the Chief Justice
  (independent sub-agent) whose verdict and fix instructions are recorded in
  `.trace/yo-mvp/{part}_trial_result.md`. Work proceeds to the next phase while the
  trial runs; failed items are fixed and re-judged together with the next checkpoint.
- **Commits.** Every checkpoint (and every significant branch point inside a phase)
  is a commit on `feat/yo-mvp`, pushed to GitHub.
- **Final gate.** A new, independent Final Judge reviews purpose and architecture
  against this plan; the loop repeats until it passes.

## Phases

### Phase 0 — Foundations · checkpoint `p0-foundations`

- [x] Authority docs: Yo Architecture, ADRs, this plan, spec snapshot.
- [x] Workspace: packages `domain, motion, coach, ai, application, persistence, ui`,
      `app/mobile`, `e2e`; shared tsconfig/tsdown/vitest; architecture checker; CI.
- [x] Shared kernel: `Result`, `DomainError`, branded ids, `LocalDate`, `Weekday`,
      `Rpe`, `PainScore`, `Ratio`.

### Phase 1 — Domain model · checkpoint `p1-domain`

- [x] `Exercise` (+ motion-capable type guard), `MotionTemplate`, `SetPiece`
      (type-level reps rule, versioned revisions), `GoalHistory`, `WeekPlan`,
      `Session`, `SetLog`, `ReadinessCheck`, `ActionPlan`, `UserProfile`.
- [x] Exercise library with muscles, variants, contraindications, starter signals.

### Phase 2 — Motion engine · checkpoint `p2-motion`

- [x] Landmarks, normalizer, signal strategies, One Euro filter.
- [x] Hysteresis counter (rest low/high), rep/visibility gates, `RepCountingSession`
      facade with manual corrections.
- [x] Inference-rate monitor (10 Hz gate: degrade → fallback, recovery hysteresis).
- [x] Set activity detector (ready pose → 3 s → start; idle/target → stop).
- [x] Enrollment (signal selection, thresholds, rest side, rep durations), trial +
      advisor.
- [x] Synthetic BlazePose generator; accuracy integration test (100 reps, ≤ 5 %).

### Phase 3 — Workout engine & wellbeing · checkpoint `p3-session`

- [x] `WorkoutRunner` (wall clock, catch-up logging, pause/resume/skip, camera &
      timer modes).
- [x] Voice cue planner + Korean cue catalogue (native numerals 1–50, clip ids).
- [x] Lock-screen projection; phase-end notification schedule.
- [x] Readiness assessment & adjuster; pain traffic light; minimum session;
      first-week planner; action-plan schedule.

### Phase 4 — Progression & reporting · checkpoint `p4-progress`

- [x] Rule chain (8 rules), policy, consistency advisor, deload tracking.
- [x] Theil–Sen, plateau detector; weekly review composer + diff.
- [x] Rings (week/day), calendar, records, muscle balance, feedback composer.

### Phase 5 — AI planning · checkpoint `p5-ai`

- [x] Planning context, prompt, schema, validator, sanitizer.
- [x] Anthropic / OpenAI / Gemini / OpenRouter clients, retry policy, PKCE.

### Phase 6 — Application & persistence · checkpoint `p6-app-core`

- [x] Ports and use cases (onboarding, today, start/run/finish workout, morning pain,
      exercises & enrollment, goals, weekly review, reports, AI connect/plan, backup,
      action plans, settings).
- [x] SQLite schema, migrations, repositories; backup export/import + migrator.
- [x] Integration tests over `node:sqlite`.

### Phase 7 — Design system & mobile app · checkpoint `p7-mobile`

- [x] `@yo/ui`: tokens, rings, circular timer, numerals, cards, buttons, controls.
- [x] Expo app: router tabs and modal flows, composition root, adapters, screens.
- [x] Native pose module `@yo/pose-native` (`packages/pose-native`, ADR 0010): Swift/Kotlin
      MediaPipe plugin + VisionCamera frame processor. Written and unit-tested in Node;
      compile and device verification pending (package README).
- [x] jest-expo component/screen tests; Maestro flows.

### Phase 8 — End-to-end proof · checkpoint `p8-e2e`

- [x] Headless journeys (`e2e/`): onboarding → first week → camera & timer workouts →
      pain red → weekly review → AI proposal (fake provider) → backup/restore.
- [x] CI pipeline green; device verification checklist (`docs/device-verification.md`).

### Final gate — `final`

- [ ] Final Judge verdict recorded in `.trace/yo-mvp/final_trial_result.md`; loop until
      pass.
