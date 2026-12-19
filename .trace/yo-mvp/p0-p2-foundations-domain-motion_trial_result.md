# Trial #1 — checkpoint p0–p2 (foundations · domain · motion) — Chief Justice verdict

Judged commit: `11084a3` (branch `feat/yo-mvp`). Anchor: Yo Architecture §0 — P1 zero friction
(the phone is never touched during a set), P2 adapt, P3 never hurt; invariants 1–6.

## 1. Verdict

| Scope                       | Verdict             |
| --------------------------- | ------------------- |
| Phase 0 — foundations       | **PASS**            |
| Phase 1 — domain model      | **PASS WITH FIXES** |
| Phase 2 — motion engine     | **FAIL** (2 blockers) |
| **Overall**                 | **FAIL → carry B1, B2 and every MAJOR into trial #2** |

The engineering base is strong: clean layering, pure packages, errors-as-values, frozen
entities, a real type-level guard for invariant 3, seeded synthetic BlazePose streams, 99
green tests (domain+motion coverage 99 % stmt / 95 % branch). But the motion engine — the
part that *is* P1 — silently counts **zero** reps in two realistic situations that the
synthetic suite never exercises. The self-judgment's "pass" on auto start/stop and the 10 Hz
gate is not supported by behaviour (§3).

Tooling (all re-run by the judge): `npx vitest run` 99/99 ✓ · `node scripts/check-architecture.mjs` ✓ ·
`npx oxlint --deny-warnings` ✓ · `tsc --noEmit` domain ✓ motion ✓.

## 2. Requirement → verdict → evidence

| Requirement | Verdict | Evidence |
| --- | --- | --- |
| Authority docs, ADRs, plan with final goal on top | pass (1 drift, M1) | `docs/architecture/YO_ARCHITECTURE.md`, `docs/adr/0001–0007`, `docs/plan/YO_MVP_PLAN.md:3` |
| Dependency rule + purity checker | pass | `scripts/check-architecture.mjs:13-40` |
| Shared kernel (Result, DomainError, ids, LocalDate, Weekday, Rpe/Pain/Ratio) | pass | `domain/src/shared/*`, DST/epoch-day arithmetic `local-date.ts` |
| Invariant 3: reps only with template, type level | pass | `set-piece.ts:83-95` `forReps(…MotionCapableExercise…)`; `@ts-expect-error` `catalog.test.ts:227` |
| Invariant 4: goals versioned, never overwritten | pass with fixes (M5, M6) | `set-piece.ts:125-160` `revise`; `goal-history.ts` |
| Entities: Exercise, MotionTemplate, SetPiece, GoalHistory, WeekPlan, Session, SetLog, Readiness, ActionPlan, UserProfile | pass | `domain/src/{catalog,plan,session,profile}` |
| Library: muscles 1.0/0.5, variants, contraindications, starter signals | pass with fix (B2) | `library/exercise-library.ts`, `library.test.ts` |
| Normalization: hip-mid origin, torso scale, y up, aspect ratio | pass with fix (M2) | `pose/body-normalizer.ts:53-101` |
| Signals angle/height/distance, side L/R/avg mirroring | pass | `signals/signal-extractor.ts`, `landmarks.ts:49-87` |
| One Euro filter on real timestamps | pass | `signals/one-euro-filter.ts` |
| Hysteresis counter, rest low/high (ADR 0006), count on return | pass | `counting/hysteresis-counter.ts:68-107` |
| Rep duration gate + out-of-frame gate (500 ms) | pass | `counting/rep-gate.ts`, `rep-counting-session.ts:159-208` |
| Height rest baseline | **fail** (B1) | `rest-baseline.ts:36-46`, `rep-counting-session.ts:167` |
| 10 Hz gate: 2 s window, 3 s sustain, degrade→fallback, recovery 12 Hz, avgHz | pass with fixes (M3, M7, M8) | `quality/inference-rate-monitor.ts` |
| Auto set start (ready pose 1 s → 3 s countdown) / stop (target, idle 6 s) | **fail** in practice (B1, M4) | `activity/set-activity-detector.ts`, `camera-set-tracker.ts:315-367` |
| Enrollment: candidates, periodicity×amplitude, 30/70 %, rest side, repMs | pass with fix (M9) | `enrollment/motion-enrollment.ts:157-254` |
| 5-rep trial + advice (next signal / other view / re-record) | pass with fix (B2) | `enrollment/enrollment-trial.ts` |
| Raw clip discarded, only normalized frames kept | pass (motion never sees video; draft holds normalized `Float32Array`) | `motion-enrollment.ts:272-287` |
| Accuracy gate 100 reps ≤ 5 % (synthetic) | pass on synthetic only (see §4) | `__integration__/accuracy.int.test.ts:29-51` |
| Application repository / UoW ports | pass (M6 affects contract) | `application/src/ports/repositories.ts` |

## 3. Findings and FIX instructions

Each finding was reproduced with a throw-away test (removed afterwards) on the synthetic
streams in `@yo/motion/testing`.

### BLOCKER

**B1 — Height baseline is taken from the first 8 visible frames; the ready-pose calibration is dead code → silent 0-rep sets.**
`rest-baseline.ts:36-46`, `rep-counting-session.ts:167`, `camera-set-tracker.ts:341-361`.
`RepCountingSession` auto-calibrates after 8 visible samples (~0.3–0.8 s). The tracker's
`ready` event needs ≥ 0.9 s of stillness, so `!calibrated` is never true and
`calibrateBaseline(e.restValue)` never runs. `RestBaseline`'s comment ("median of the first
*still* samples") is false — there is no stillness check. Reproduction: step-up stream
`.holdTop(1000).still(3000).reps(20)` → `RepCountingSession` counts **0**, `CameraSetTracker`
reports `achieved: 0` and, because `reps === 0`, never idle-stops either: the user does 20
step-ups, the set never ends, the phone must be touched. Any first second that is not the
floor rest level (standing on the box, walking toward a floor-level phone, bending to set it)
poisons the baseline, and drift tracking (`isSettled`) cannot recover from a large offset.
This is the MVP's core signal (step-up), so it breaks P1 at the heart.
FIX:
1. Add `RepCountingOptions.baseline: 'auto' | 'external'`; `CameraSetTracker` and
   `EnrollmentTrial` use `'external'`: no counting until calibrated; calibrate from the
   ready-pose median (`heldStill`) and **re-calibrate on every `ready` event before `active`**.
2. For the `startOnFirstRep` path (no ready pose), calibrate from the most recent still window
   (≥ 600 ms, spread ≤ stillness band) instead of the first frames.
3. Make the baseline self-healing: for `restSide: 'low'` keep a rolling low percentile (p10)
   of raw values over the last ~10 s and move toward it when it differs from the baseline by
   more than the threshold gap (mirror with p90 for `'high'`).
4. Tests: start-on-box, walk-in from close to the camera, phone re-positioned between ready
   and first rep — each must count within ±1 of ground truth and idle-stop.
5. Fix the `RestBaseline` doc comment to match behaviour.

**B2 — Step-up starter template only works for a ~20 cm step; common 10–15 cm steps count 0–55 %, and a failing starter trial has no recovery path.**
`exercise-library.ts:65-90` (`STEP_RISE = 0.4`, high = 0.28 torso), `enrollment-trial.ts:162-186`.
Measured with the starter template (20 reps): box 20 cm → 20, 17 cm → 20, **15 cm → 11,
12 cm → 0, 10 cm → 0**; the rise also scales with torso length (0.52 m in the only body
model). `TrialAdvisor.advise` requires an `EnrollmentProposal`, which a starter template does
not have, so a failed starter trial can only say "change view / re-record" — the user is
pushed into a full reference recording before the first workout, against P1 and the plan's
"first workout counts after a 5-rep trial". (A personal enrollment from a 12 cm clip counts
20/20, so the engine itself is capable.)
FIX: make the 5-rep trial self-calibrating for starters: add
`StarterCalibrator.fromTrial(starter, trialFrames)` that runs `MotionEnrollment.analyze`
restricted to the starter's signal (`candidates: [starter.signal]`), keeps the starter's
view/restSide/repMs defaults when compatible, and returns a `TemplateDraft` with thresholds
at 30/70 % of the user's own trial range; `TrialAdvisor.advise` accepts `proposal | undefined`
and returns `{ kind: 'recalibrated', draft }` before suggesting another view. Also lower
the step-up starter thresholds to a 10 cm-step-safe level only as a pre-trial default.
Tests: box heights 10/12/15/20/25 cm × torso 0.45/0.52/0.58 m → trial recalibration then
100-rep accuracy ≤ 5 %.

### MAJOR

**M1 — Authoritative doc contradicts the code on the core signal.** `YO_ARCHITECTURE.md:191-195`
says step-up hip height is measured "relative to the lower of the two ankles". The code
(`signal-extractor.ts:291-304`, `body-normalizer.ts:14-19`) measures height above the image
bottom in torso units — which is the *correct* choice (with both feet on the box an
ankle-relative height does not rise at all). FIX: rewrite the paragraph to describe the
camera-fixed reference + rest baseline, its assumption (phone does not move during a set) and
why ankle-relative was rejected; record it in ADR 0006 or a new ADR.

**M2 — One NaN coordinate permanently disables counting for the set.** `body-normalizer.ts:62-83`:
`NaN < MIN_VISIBILITY` and `NaN < minTorsoLength` are false, so a NaN landmark (or NaN
visibility) passes, and the smoothed `scale` becomes NaN forever. Reproduced: one NaN hip x
in frame 5 → squat 10 reps counted **0**, step-up **0**. FIX: validate at the boundary
(`isCompleteFrame` → `isUsableFrame`: finite `timestampMs`, finite `aspectRatio > 0`,
finite x/y/z/visibility for the anchors), never update `scale` with a non-finite torso,
treat `visibility` non-finite as 0. Test with NaN/Infinity in landmark, visibility, aspect ratio.

**M3 — Fallback still counts camera reps, and taps would be recorded as corrections.**
`camera-set-tracker.ts:315-339, 375-391`. After `fallback` the tracker keeps ingesting and
counting (reproduced: 8 camera reps counted after fallback, `countedBy: 'manual'`), while the
spec's fallback means tap counting. If the user taps as told, reps are double-counted, and every
tap increments `corrections`, which the feedback composer reads as "카운트 보정이 많았어요,
동작을 다시 등록해 보세요" — wrong advice for a slow device. FIX: on transition to `fallback`,
freeze camera counting (keep frames only for the rate monitor) and add `tap(at)` that
increments `count` without touching `corrections`; `result()` reports `countedBy: 'manual'`
for the whole set if fallback occurred at any time (or split counts). Test both.

**M4 — Idle stop does not fire for step-up under moderate landmark noise.**
`set-activity-detector.ts:199-208` (`stillness 0.25 × gap`; step-up gap 0.16 torso → 0.04).
Reproduced: step-up, 6 reps then 12 s standing still: noise σ 0.002–0.003 → stops; **σ ≥ 0.004
→ never stops** (counting itself stays 100/100 up to σ 0.008). Squat is fine. The set never
ends → user must touch the phone. FIX: judge movement on a scale-aware basis — e.g. spread of
the filtered value vs `max(stillness × gap, k × robust noise estimate measured during the
ready hold)`, or use the median absolute deviation over the window; tolerate ≥ σ 0.008. Add
the noise matrix as a test.

**M5 — Same-day goal revisions have no deterministic order.** `goal-history.ts:13-20`,
`set-piece.ts:125-160`. Ordering relies on `validFrom` plus *input order*; repositories
(SQL without a sequence) can return same-day versions in any order, so `currentAt` may return
the superseded goal (rule review and user edit on the same Monday is a normal case). FIX: add
`revision: number` (monotonic per exercise) and `supersedes?: SetPieceId` to `SetPiece`; `revise`
sets both; `GoalHistory` sorts by (`validFrom`, `revision`) and validates the chain. Persistence
(in progress) must store them.

**M6 — Historical reps goals become unreadable if an exercise later loses its template.**
`set-piece.ts:115-123` re-checks invariant 3 against the *current* exercise on `restore`; after
`Exercise.withoutMotionTemplate()` (`exercise.ts:192-196`) every past reps version fails to
load, breaking `GoalHistory`, reports and backup restore (invariant 4, 10-year data). FIX:
`restore` must accept historical versions as recorded (validate shape/limits only); enforce
invariant 3 when *creating* or *activating* a goal. Add a domain service rule: removing a
template converts the *current* reps goal to a time goal (new version, `source: 'rule'`,
reason) — never rewrites history. Test the round trip.

**M7 — Rate gate never fires if the camera delivers no frame at all.**
`inference-rate-monitor.ts:69-77`: with `firstAt === undefined`, `evaluate` returns null
forever, so a camera/model that never produces a pose (load failure, thermal) leaves the user
waiting for a ready pose indefinitely. FIX: `arm(now)` when the camera starts (sets `firstAt`);
`CameraSetTracker` calls it on construction/start. Test "zero frames for 8 s → degraded → fallback".

**M8 — The 10 Hz gate restarts every set.** `camera-set-tracker.ts:292` creates a new
`InferenceRateMonitor` per set, so on a slow phone every set spends ~8 s mis-counting before
announcing fallback again. FIX: inject the monitor (DIP) so its level persists across the sets of
one workout (rest-phase `reset()` already keeps `fallback` sticky).

**M9 — Enrollment accepts pure noise as a repetition.** `series.ts:54-80`,
`motion-enrollment.ts:184-207`. A 10 s *still* clip with σ 0.006 noise returns OK
(`height:23`, periodicity 0.66–0.80, 4–5 "reps"): `n/(n−lag)` inflates autocorrelation at long
lags (up to `n−2`), and `minAmplitude` is relative to `naturalScale`, not to measured noise.
FIX: cap `maxLag` at `n/2` (≥ 2 periods), drop the unbiased factor or require the peak at lag L
to be confirmed at 2L, and require amplitude ≥ max(`minAmplitude`, 6 × noise MAD of the first
differences). Test: still clips at σ 0.003/0.006/0.01 → `enrollment.no_repetition`.

**M10 — `startOnFirstRep: false` leaks pre-start reps into `achieved`.**
`camera-set-tracker.ts:324-339`: `continue` only hides the event; `RepCountingSession` has
already incremented `count`. Reproduced: 3 reps before the ready pose + 5 after → `achieved: 8`.
The code comment claims the opposite. FIX: do not feed the counter before `active` (or keep a
`countAtStart` offset and report `count − offset`, including the target check). Test.

### MINOR

- m1 `signal-spec.ts:128-129` `kind in ARITY` accepts `'constructor'`/`'toString'` (verified); a
  corrupt backup then throws in `SignalExtractorFactory.create`. Use `Object.hasOwn(ARITY, kind)`.
- m2 `set-activity-detector.ts:129-132` one null/out-of-band sample cancels the countdown; allow
  ≤ 300 ms of loss so a single occluded frame does not restart the 3 s countdown.
- m3 `one-euro-filter.ts:186-193` a duplicate or backwards timestamp resets the filter to the raw
  value; ignore such samples (return the previous filtered value) and test it.
- m4 `SignalExtractorFactory` registry and `RepCountingSession`'s `new BodyNormalizer()/RestBaseline()`
  are not injectable — open the registry (`register(kind, build)`) and accept collaborators (OCP/DIP).
- m5 `week-plan.ts:128-133` `replaceSetPiece` can create a same-day duplicate and returns unfrozen
  arrays; route through `create`.
- m6 `MotionTemplate.frames` is a mutable `Float32Array` inside a frozen entity; copy on create
  and expose read-only access (document it).
- m7 `UserProfile.create` does not validate `weekStartsOn` from raw input; `SetLogs.create`
  accepts `avgHz: Infinity`; `Session.restore` does not reject duplicate (setPiece, setIndex) logs.
- m8 `check-architecture.mjs` misses `performance.now()`, `crypto.*`, `globalThis` timers; tests may
  import any `@yo/*` package (could hide a cycle).
- m9 `RepositoryPorts`: say whether `ExerciseRepository.list()` includes archived exercises.

## 4. What the tests do not prove (honest limits)

- **Real-world counting accuracy.** The step-up generator and the starter thresholds are built
  from the same numbers (20 cm box ↔ `STEP_RISE 0.4`, one torso of 0.52 m), with an
  orthographic camera, iid Gaussian noise, and occlusions that never touch the hips; the far-side
  visibility is always ≥ 0.55. 100/100 at every seed means the task is easy, not that the
  spec's 5 % gate is met. Untested: other box heights and body proportions (B2), perspective,
  tilted/low phone, front view, mirrored selfie camera (left/right label swap), loose clothing,
  temporally correlated MediaPipe jitter, slow rehab tempos (> 3 s), users entering the frame (B1).
- **Auto start/stop robustness**: only clean `still → reps → still` scripts; not walk-in,
  hesitation, partial reps near the target, noise ≥ σ 0.004 (M4).
- **10 Hz gate**: a constant 7 fps stream; not jittery rates around 10 Hz, zero frames (M7), or
  multi-set behaviour (M8).
- **Enrollment**: synthetic clean clips; not noise-only or non-periodic-but-large motions (M9);
  the trial advisor is never exercised for starter templates (B2).
- **Device**: nothing here proves the native pose module, its timestamps or visibility semantics;
  the plan correctly lists on-device validation as a manual gate — keep the step-up 100-rep
  on-device test as a release gate and feed its recordings back as replay fixtures.

## 5. Re-judgment checklist for trial #2

B1, B2 and M1–M10 fixed with the listed tests; re-run the five commands of §1; the judge will
re-run the reproductions (start on box, box heights, NaN frame, noise-idle matrix, still-clip
enrollment, fallback taps, `startOnFirstRep: false`).
