# Trial #1 (p0–p2) — implementer's fix record

Every finding of `p0-p2-foundations-domain-motion_trial_result.md` and how it was
resolved. Regression tests turn the judge's reproductions into permanent tests
(`packages/motion/src/__integration__/robustness.int.test.ts`).

| Finding | Fix | Proof |
| --- | --- | --- |
| B1 baseline poisoning | `RestBaseline` modes (`auto` still-window / `external`), tracker calibrates on every ready pose and from still windows, history-quantile calibration, self-healing (p10/p90 of ~4 s, > gap) | robustness: start on box, no floor pause, phone slips down (±1), phone pushed up (≥ 17/20, ADR 0008) |
| B2 starter only for 20 cm | conservative starter (`STEP_RISE 0.17`); `StarterCalibrator.fromTrial`; `TrialAdvisor` accepts `proposal \| undefined` and returns `recalibrated` first | box 10/12/15/20/25 cm × torso 45/52/58 cm → trial → 100 reps ≤ 5 %; starter counts 10–25 cm ±1; advisor test |
| M1 doc contradiction | YO_ARCHITECTURE §3 rewritten; ADR 0008 | — |
| M2 NaN poisoning | `isCompleteFrame` checks finite timestamp/aspect; `effectiveVisibility` treats non-finite landmarks as invisible; NaN-safe torso check | robustness M2 |
| M3 fallback double count | tracker freezes camera counting after fallback; `tap()` counts without corrections; `countedBy: 'manual'` | robustness M3 |
| M4 idle stop under noise | movement = share of window outside the rest region (not spread); ready band widened by measured noise (capped) | σ 0.002–0.008 matrix |
| M5 same-day order | `SetPiece.revision` + `supersedes`; `GoalHistory` sorts by (validFrom, revision); persisted `UNIQUE(exercise_id, revision)` | domain + persistence tests |
| M6 historical reps unreadable | `restore` records history as-is; `isCompatibleWith` for scheduling | domain + persistence corruption test |
| M7 zero-frame camera | monitor armed by first `evaluate`; tracker `tick` | robustness M7 |
| M8 gate restarts per set | `CameraSetDeps.rateMonitor` injection | robustness M8 |
| M9 noise accepted | biased autocorrelation, lag ≤ n/2, range ≥ 5 × noise | σ 0.003/0.006/0.01 still clips rejected |
| M10 pre-start leak | count offset at start; reps before start ignored | robustness M10 |
| m1–m8 | `Object.hasOwn`; countdown grace 300 ms; One Euro ignores stale timestamps; extractor registry `register()` + injectable normalizer/factory; `replaceSetPiece` validated; frames copied; closed-set validation; checker covers `performance.now`, `crypto`, `globalThis` | unit tests |
| m9 | `ExerciseRepository.list()` excludes archived (persistence README) | persistence tests |
