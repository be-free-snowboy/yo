# Yo Architecture

> Status: **Authoritative.** This document is the single source of truth for what Yo
> is, why it exists, and how its code is shaped. When code and this document disagree,
> one of them is wrong: fix the code or amend this document in the same change.
> Product authority: the approved spec "홈 트레이닝 코칭 앱 MVP 스펙" (snapshot in
> [`docs/product/mvp-spec.md`](../product/mvp-spec.md)).
> The approved next step for motion (exercise database and live coach engine) is specified
> in [`MY_COACH_ENGINE.md`](./MY_COACH_ENGINE.md); this document changes as it is built.

---

## 0. Purpose (the ontology of the product)

**Yo is a coach that keeps leading you, without a gym.**
(헬스장 없이도 나를 계속 이끌어 주는 코치)

Everything in this repository exists to serve three pillars. A feature that does not
strengthen at least one of them does not belong in Yo.

| Pillar                                            | Meaning                                                                                                     | What it forces in code                                                                                                                                                                  |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P1. Zero friction between intent and movement** | Wanting to work out and actually moving must be one tap apart; during a workout the phone is never touched. | Automatic rep counting, automatic set start/stop, wall-clock timers that survive locking, voice cues, automatic logging, action-plan reminders, a 5-minute minimum session.             |
| **P2. Adapt to today's body**                     | The coach adjusts the plan to how you are today and to how you did last week.                               | Readiness check, rule-based weekly progression with one-line reasons, consistency-first scheduling, plateau detection, optional AI week planning that may never exceed the rule engine. |
| **P3. Never let you get hurt**                    | Especially in rehabilitation, progress must stop the moment pain says so.                                   | Pain traffic light (red stops progression and removes the exercise), conservative increments, deload weeks, "not medical advice" notice, AI never sees raw pain numbers.                |

Cross-cutting invariants (non-negotiable, enforced by types and tests):

1. **Privacy by construction.** Camera video never leaves the device and is never
   persisted; only normalized skeleton coordinates are stored. AI receives aggregates
   only, pain only as a traffic-light colour. API keys live only in the OS secure
   store and are never written to backups.
2. **Explainability.** Every change to a target carries a one-line, human reason
   (`"3세트 모두 여유 있게 달성"`). No opaque model decides numbers.
3. **Rep targets require a motion template.** A `reps` target can only be created for
   an exercise that has a motion template. This is a type-level rule, not a runtime
   convention.
4. **Goals are versioned, never overwritten.** A set piece change appends a new version
   with `validFrom`, `source` and `reason`, so reports can show when and why.
5. **Local-first.** The device database is the source of truth; no server is required
   for any MVP feature.
6. **Time is computed, not accumulated.** Remaining time is `deadline - now`, never a
   ticking counter, so suspension, locking and process death cannot corrupt a workout.

---

## 1. System overview

```
                      ┌──────────────────────────────────────────────┐
                      │                app/mobile                     │
                      │  Expo Router screens · composition root ·     │
                      │  platform adapters (sqlite, audio, camera,    │
                      │  notifications, live activity, secure store)  │
                      └──────┬──────────────────┬──────────────┬─────┘
                             │ uses             │ renders with │ camera, PoseSource
                      ┌──────▼───────────┐ ┌────▼─────────┐ ┌──▼────────────────┐
                      │ @yo/application  │ │   @yo/ui     │ │ @yo/pose-native   │
                      │ use cases, ports │ │ Fitness-style│ │ VisionCamera v5 + │
                      └──┬────┬────┬─────┘ │ design system│ │ MediaPipe plugin  │
             ┌───────────┘    │    └───────┐└──────────────┘ └───────────────────┘
     ┌───────▼──────┐ ┌───────▼──────┐ ┌───▼──────────┐ ┌──────────────────┐
     │  @yo/motion  │ │  @yo/coach   │ │   @yo/ai     │ │ @yo/persistence  │
     │ pose → reps, │ │ session,     │ │ context,     │ │ SQL schema,      │
     │ enrollment   │ │ progression, │ │ providers,   │ │ migrations,      │
     │              │ │ wellbeing,   │ │ validation   │ │ repositories,    │
     │              │ │ reporting    │ │              │ │ backup           │
     └───────┬──────┘ └───────┬──────┘ └───┬──────────┘ └────────┬─────────┘
             └────────────────┴──────┬─────┴─────────────────────┘
                              ┌──────▼───────┐
                              │  @yo/domain  │  shared kernel + entities
                              └──────────────┘
```

### 1.1 Packages and the dependency rule

| Package           | Path                   | Responsibility                                                                                                                                                                                                                                                                                                                      | May depend on             |
| ----------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `@yo/domain`      | `packages/domain`      | Shared kernel (`Result`, errors, ids, `LocalDate`, `Weekday`), value objects, entities and their invariants, exercise library.                                                                                                                                                                                                      | nothing                   |
| `@yo/motion`      | `packages/motion`      | Pose landmark model, normalization, signals, One Euro filter, hysteresis rep counter, rep gates, inference-rate gate, set activity detection, motion enrollment and trial. Test fixtures (`@yo/motion/testing`) generate synthetic BlazePose streams.                                                                               | domain                    |
| `@yo/coach`       | `packages/coach`       | Workout runner (wall-clock state machine), voice cue planning and the Korean cue catalogue, lock-screen projection, readiness, pain traffic light, minimum session, first-week planner, action-plan schedule, weekly progression rules, trend (Theil–Sen) and plateau, rings, calendar, records, muscle balance, feedback composer. | domain                    |
| `@yo/ai`          | `packages/ai`          | Planning context (aggregates only), prompt and JSON schema, response validation and sanitization against the rule engine, provider clients (Anthropic via its SDK; OpenAI, Gemini, OpenRouter over an `HttpClient` port), OpenRouter OAuth PKCE.                                                                                    | domain, coach             |
| `@yo/application` | `packages/application` | Use cases and the ports they need (repositories, unit of work, clock, local-time resolver, id generation, audio, notifications, live activity, keep-awake, secret store, backup store and files, LLM factory, pose source). The only place where domain services are orchestrated with side effects (§11).                          | domain, motion, coach, ai |
| `@yo/persistence` | `packages/persistence` | `SqlDatabase` port, migration runner, schema, repository implementations of the application ports, backup export/import with versioned migration. Runs on `node:sqlite` in tests and `expo-sqlite` on device.                                                                                                                       | domain, application       |
| `@yo/ui`          | `packages/ui`          | React Native design system modeled on Apple Fitness: tokens (colour, type, spacing, motion), activity rings, circular timer, big numerals, cards, buttons, segmented controls, steppers, list rows, haptics-aware pressables. No business logic.                                                                                    | react-native peers only   |
| `@yo/pose-native` | `packages/pose-native` | Native pose module (§10): VisionCamera v5 frame-processor plugin around MediaPipe Pose Landmarker Lite (Swift/Kotlin, Nitro), `PoseCameraView`, the `PoseSource` implementation, the raw → `PoseFrame` boundary, the Expo config plugin (camera permission, model).                                                                 | motion, application       |
| `@yo/mobile`      | `app/mobile`           | Expo SDK 58 app: Expo Router screens, composition root (DI), platform adapters.                                                                                                                                                                                                                                                     | everything above          |

Rules (checked by `scripts/check-architecture.mjs` in CI):

1. Dependencies point **downwards only** in the diagram. `@yo/domain` imports nothing.
2. `@yo/domain`, `@yo/motion`, `@yo/coach` and `@yo/ai` are **pure**: no I/O, no
   `Date.now()`, no `Math.random()`, no platform globals. Time and randomness enter
   through arguments or ports.
3. React, React Native and Expo are imported only by `@yo/ui`, `@yo/pose-native`
   (outside its `src/core`) and `@yo/mobile`. No package depends on `@yo/pose-native`;
   only the app does.
4. Platform adapters live only in `app/mobile/src/adapters` (device),
   `packages/persistence` (SQL) and `packages/pose-native` (camera and pose model; its
   `src/core` stays platform-free). Everything else is testable in plain Node.
5. The headless journeys in `e2e/` (§12) may use every package and its `testing`
   helpers except the apps, `@yo/ui` and `@yo/pose-native`, and nothing from React
   Native or Expo.

### 1.2 Design principles in code

- **OOP with SOLID.** Behaviour lives in small classes with one reason to change
  (SRP). Rules, signals, providers and cue catalogues are strategies behind interfaces
  so new ones are added, not edited in (OCP). Implementations are substitutable for
  their interfaces in tests (LSP). Ports are narrow and role-specific (ISP). Use cases
  depend on ports, never on adapters; the composition root wires them (DIP).
- **Errors are values.** Expected failures return `Result<T, DomainError>`; exceptions
  are reserved for programmer errors (violated preconditions) and are never used for
  control flow.
- **Immutability.** Entities expose intention-revealing methods that return new
  instances or explicit events; value objects are frozen.
- **Determinism.** Every algorithm is a pure function of its inputs, so tests are exact
  and replays reproduce bugs.
- **Versioned data.** Database schema and backup format both carry versions and
  forward-only migrations so a 10-year-old backup still restores.

---

## 2. Domain model (`@yo/domain`)

### 2.1 Shared kernel

| Type                                            | Notes                                                                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `Result<T, E>`                                  | `Result.ok`, `Result.err`, `map`, `flatMap`, `unwrapOr`, `match`.                                                                       |
| `DomainError`                                   | `code` (stable, machine-readable), `message` (developer), optional `details`. Subclasses per subdomain.                                 |
| `Id<Brand>`                                     | Branded string ids (`ExerciseId`, `TemplateId`, `SetPieceId`, `PlanId`, `SessionId`, `ActionPlanId`). Created by an `IdGenerator` port. |
| `LocalDate`                                     | Calendar date (`YYYY-MM-DD`) with no time zone; arithmetic in days, `weekday()`, `startOfWeek(weekStartsOn)`.                           |
| `Weekday`                                       | `'mon' … 'sun'`, ISO order.                                                                                                             |
| `Rpe` (1–10), `PainScore` (0–10), `Ratio` (0–1) | Validated value objects.                                                                                                                |

### 2.2 Entities and value objects

The canonical shapes from the spec, with the invariants each one owns:

- **`Exercise`** — `id, name, icon, kind ('motion'|'timer'), modality
  ('strength'|'aerobic'|'isometric'|'mobility'), muscles[{group, weight}],
  equipment[], motionTemplateId?, progression {repFloor, repCap, maxSets,
  easierVariantId?, harderVariantId?}, contraindications[]`.
  Invariant: `kind === 'motion'` ⇔ `motionTemplateId` is set. `isMotionCapable()` is a
  type guard producing `MotionCapableExercise`.
- **`MotionTemplate`** — `id, exerciseId, version, view ('front'|'side'), fps,
  frames (Float32Array, frame × 33 × 3, normalized), signal {kind, joints, side},
  thresholds {high, low}, restSide ('low'|'high'), repMs {min, max}, refRange`.
  Invariants: `low < high`; `repMs.min < repMs.max`; frames length is a multiple of 99.
  `restSide` is an addition to the spec so one counter handles both "rest low"
  (step-up hip height) and "rest high" (squat knee angle) motions.
- **`SetPiece`** (goal for one exercise) — `id, exerciseId, sets, target
  ({type:'time', seconds} | {type:'reps', reps}), restSec, validFrom, source
  ('user'|'rule'|'ai'), reason?`. Constructed only via
  `SetPiece.forTime(exercise, …)` or `SetPiece.forReps(exercise: MotionCapableExercise, …)`
  — the compiler rejects reps for timer exercises (invariant 3).
  `revise(changes, {validFrom, source, reason})` returns a **new version** (invariant 4).
- **`GoalHistory`** — ordered versions per exercise; `currentAt(date)`.
- **`WeekPlan`** — `id, weekStart, days: Record<Weekday, SetPieceId[]>, status
  ('proposed'|'active'|'archived'), rationale?`. Invariant: one active plan per week.
- **`Session`** — `id, date, planId?, startedAt, endedAt?, rpe?, readiness?,
  painAfter?, painNextMorning?, light?, minimal, setLogs[]`. (The spec's
  `pain: 'none'|'mild'|'stop'` is superseded by the pain traffic light, as the spec's
  "추가 기능" section states.)
- **`SetLog`** — `sessionId, exerciseId, setPieceId, setIndex, achieved, countedBy
  ('camera'|'timer'|'manual'), corrections, range?, avgHz?, startedAt, endedAt`.
- **`ReadinessCheck`** — `sleep 1|2|3, fatigue 1|2|3, pain 0–10`.
- **`ActionPlan`** — `id, weekday, time 'HH:mm', place`.
- **`UserProfile`** — `goal ('rehab'|'fitness'|'strength'), availableDays, equipment,
  soreAreas, weekStartsOn, locale, timeZone, voiceEnabled, medicalNoticeAcceptedAt`.

### 2.3 Exercise library

A curated, versioned library of starter exercises (step-up, squat, wall push-up, glute
bridge, plank, side plank, bird dog, dead bug, calf raise, reverse lunge, wall sit,
marching, …) with muscles (primary 1.0, secondary 0.5), equipment, easier/harder
variants and contraindicated sore areas. Step-up and squat ship **starter motion
signal specs** so a first workout can count reps after a 5-rep trial, before any
reference video is recorded.

---

## 3. Motion pipeline (`@yo/motion`)

Per frame: `PoseFrame → BodyNormalizer → SignalExtractor → OneEuroFilter →
HysteresisRepCounter (+ RepGate, VisibilityGate) → RepEvent`, with
`InferenceRateMonitor` watching the frame cadence.

- **Landmarks.** MediaPipe BlazePose, 33 points, image coordinates (x, y ∈ [0,1],
  y down) plus `visibility`. Indices are named constants (`Landmark.LEFT_HIP = 23` …).
- **Normalization.** Origin at the hip midpoint (23, 24); scale by torso length
  (shoulder midpoint 11/12 → hip midpoint); y flipped so "up" is positive. Removes
  body size and camera distance. The torso length is a running mean over the first 50
  frames, then an exponential average (0.02 a frame, ~2 s at 24 fps). Every height is
  divided by it, so its noise is the height signal's noise: at 0.15 a noisy camera's
  torso estimate made the hip "rise" for half a second at a time, far enough to cross
  both thresholds of a low step (trial #5, M8). A frame is _usable_ only if every joint
  the signal needs has `visibility ≥ 0.5`.
- **Signals (strategy).** `AngleSignal` (angle at the middle of three joints, degrees),
  `HeightSignal` (vertical position of a joint or joint midpoint in torso units),
  `DistanceSignal` (distance between two joints in torso units). Side `'L' | 'R' | 'avg'`
  maps left-side joint indices to their mirror.
  _Step-up uses `HeightSignal` of the hip midpoint._ Because the hip midpoint is the
  normalization origin, heights are measured in a **camera-fixed frame**: elevation
  above the image bottom in torso lengths, relative to a **rest baseline** (ADR 0008).
  An ankle-relative height was rejected: with both feet on the box it does not rise.
  The baseline is calibrated from the ready pose (or a still window), follows slow
  drift while settled at rest, and self-heals to the rest-side quantile (p10 / p90 of
  the last ~4 s) when it is off by more than one threshold gap — a user who starts on
  the box or a phone that slips cannot silence the counter. The quantile is taken over
  a 4-sample moving average and corrected by its expected noise bias (z₀.₉ · σ/√4):
  a raw p10 sits ~1.3 σ below rest, which on a low box and a noisy camera put rest
  above the near threshold, so the set never idle-stopped (trial #3, m8). Frames are
  validated at the boundary: a non-finite coordinate or visibility makes that landmark
  invisible.
- **Filter.** One Euro filter (Casiez et al. 2012) with `minCutoff`, `beta`, `dCutoff`;
  timestamps are real frame times, so variable frame rates are handled.
- **Counter.** Two states plus `unknown` before the first decisive crossing. With
  `restSide: 'low'` the signal leaves rest by crossing `high` and returns by crossing
  `low`; a rep is counted **on return to rest**. `restSide: 'high'` mirrors it.
  Values between the two thresholds never change state (hysteresis), so jitter at a
  boundary cannot double-count.
- **Gates.** A candidate rep is rejected if its duration is outside
  `[repMs.min × 0.7, repMs.max × 1.5]` (`tooFast` / `tooSlow`), or if usable frames
  were missing for more than 500 ms of it (`outOfFrame`, triggering the
  "화면 안으로 들어와 주세요" prompt).
- **10 Hz gate (`InferenceRateMonitor`).** Measures inferences in a sliding 2 s window.
  Below 10 Hz for 3 s → `degrade` (the run screen says "속도 부족"; the spec's lower
  input resolution and hidden skeleton are not built: the camera keeps a fixed VGA
  input and the app draws no skeleton overlay, see `packages/pose-native/README.md`
  and the final trial's open items). Still below
  for another 3 s → `fallback` (voice notice, tap counting; logs record
  `countedBy: 'manual'`). Recovery requires 3 s above 12 Hz (hysteresis).
- **Set activity (automatic start/stop).** `SetActivityDetector`: the ready pose
  (all required joints visible, signal within the rest band and still for 1 s, with a
  stillness band widened by measured sensor noise) starts a 3 s countdown (300 ms of
  lost tracking tolerated), then the set. Reaching the target is announced
  (`targetReached`, "목표 달성. 여유 있으면 더 해도 좋아요.") but does not stop a camera set:
  reps past the target are the evidence a goal needs to increase (trial #3, N1). The
  set stops when, after at least one rep, there is no rep progress and the signal stays
  in the rest region for `idleStopMs` (6 s; 2.5 s once the target was reached). Tap
  counting has no such evidence, so it alone stops at the target. A user who just starts moving starts the
  set with the first two reps (the opening pair, below); reps before the set starts
  never count. `CameraSetTracker` composes counter, activity and the 10 Hz gate per
  set; the rate monitor is shared across the sets of a workout so `fallback` persists,
  after which camera counting freezes and reps come from taps (which are not
  corrections). The monitor is also ticked on a timer, so a camera that delivers no
  frame at all is detected.
- **Rest-noise guard.** When the rest level is first known (ready pose, still window,
  or the baseline's own history), the tracker compares the distance from rest to the
  near threshold with the rest noise — the spread of the smoothed level (1.4826 × MAD
  over the still window, or 2 s of history), not a first-difference estimate, which
  understates the noise of a smoothed signal several times. Below 1.3 σ the set emits
  `unreliable` and falls back to tap counting with the same voice notice as the 10 Hz
  gate (`countedBy: 'manual'`). On a still window (ready pose or still calibration)
  the far threshold is also judged against the noise's tail, the p99 of
  |level − median|: if the noise of a user standing still already reaches the far
  side, the set falls back the same way (trial #5, M8). A window taken from history
  may hold movement, so its tail is not judged. The activity detector also reads values
  within 2.5 σ of rest as rest, so a noisy rest cannot keep a set from stopping.
- **No invented reps (trials #4 and #5, M8).** Noise on a low box can cross both
  thresholds. Missing a rep shows on screen and is fixed with +1; an invented rep is
  silent, and since N1 it is evidence for a goal increase. So the camera prefers to
  miss a rep, or to fall back to taps, over inventing one:
    1. _Steady scale._ The torso-length smoothing above takes most of the noise out of
       the hip height at its source.
    2. _Hold at the far side._ A rep must stay beyond the far threshold for
       0.3 × `repMs.min` (`RepGate`, else `brief`). A step-up stands on the box for about
       a third of the rep; noise crosses the threshold and comes back within a few
       frames. `repMs.min` is half the user's quickest trial rep (kept at least 60 % of
       the starter's), so the hold follows the tempo the 5-rep trial showed. It is
       derived rather than stored, so templates already on a phone get it without a
       migration.
    3. _Opening pair._ The first camera rep of a set waits until the next rep that
       passes the gate has the same shape (the smaller of the two reaches 50 % of the
       other's range, 40 % of its duration and 15 % of its hold) within `repMs.max`;
       then both count at once. The count goes 0 → 2 and both are spoken ("하나", "둘"),
       so the first cue comes one rep late. A lone rep is dropped (`unconfirmed`); so
       is a rep still waiting when the set starts from the ready pose, and while a rep
       waits no ready pose is taken. A set of a single rep is therefore never counted by
       the camera.
    4. `RepConsistency`: the first rep must last the template's whole `repMs.min` and
       overshoot the far threshold by 1.4×; later reps are judged against the median of
       the reps accepted so far (shallower than 60 % or shorter than 45 % of it is
       `shallow` / `tooFast`).
    5. The baseline heals only when the rest estimate is off by the gap plus 3 σ of its
       own noise, re-centred on the median of the samples near it (a height is a ratio to
       a noisy torso length, so its rest cluster is skewed). It follows the signal down
       whenever it sits above the true rest, so a baseline taken while the scale was
       still settling does not stay stuck above rest.
    6. The noise-aware rest region and the rest-noise guard above.

    A rejected rep is not yet surfaced by the app (no cue, no status), so the user is
    not told to add it with +1 (trial #5, P8).

    The trial #4 matrix (8–15 cm boxes, σ 0.009–0.015, seeds 21–25) stays a regression
    test that requires no set to count more reps than were made.

    **What the regression matrix measures (trial #5, M8).**
    `m8-matrix-*.int.test.ts` runs the Chief Justice's matrix: a step-up starter
    calibrated by a 5-rep trial, then one camera set per script (a 6 s lead and 17 reps
    on 15; a 3 s lead and 12 quick reps on 12; no lead and 10 on 10; 25 s standing
    still on 10; 8 reps, a 5 s pause, 7 reps on 15; 5 reps, a 3 s half step, 5 reps on
    10; 12 slow reps on 10; each with an 8–12 s still tail) for every box (8–25 cm) ×
    torso (0.45–0.58 m) × landmark noise (σ 0.006–0.015) × seed 41–53: 6 552 sets,
    seeds 41–50 at 24 fps, 51–53 at 15 fps with 10 % of frames dropped. The scripts are
    rebuilt from the judge's description; on the old code the rebuild gives the
    judge's 4 523 camera-counted sets and 105 over-counts (the judge counted 107). The
    test requires that no set counts more reps than were made, and that per seed at
    least 75 % of camera-counted sets are exact and at least 75 % of calibrated sets
    are counted by the camera. Results, before → after:
    - over-counts: 105 → **0**; standing still for 25 s: 31 sets with 1–7 reps → none;
    - exact: 4 075 → 4 826 of 4 523 → 5 136 camera-counted sets;
    - under-counts: 343 → 310, of which the set with no still moment before the first
      rep (it never counted exactly, before or after) 170 → 285; all others 173 → 25;
      93 % of all under-counts miss one or two reps;
    - tap fallback: 867 → 541 (526 of them the no-lead set); a refused trial (the app
      asks for a new one): 1 162 → 875.

    On seeds 61–70 (5 040 sets, not used for tuning): 0 over-counts, 195 under-counts
    (160 in the no-lead set). At σ 0.018–0.022 (seeds 41–44): 0 over-counts; most
    trials are refused. In these matrices the tail guard never fired (a noisy camera
    rarely gives a still window), and the hold alone removes every over-count once the
    scale is steady; the opening pair is the second line, which on its own keeps a user
    standing still at zero.

    What this does not show: all of it is synthetic. The landmark noise is white per
    frame, with occlusions and dropped frames; real pose noise is correlated in time and
    its excursions may be longer. The hold and the pair assume only that noise neither
    holds the far side nor repeats a rep's shape, but their margins were tuned on this
    simulation. "Never silently wrong" on low boxes and noisy cameras holds in this
    matrix; it needs device validation (spec Phase 0) before it can be claimed for
    phones.

    The final trial measured both directions out of sample. With white noise, five new
    scripts (3 reps on 3; a 4 s stand on the box mid-set; 20 quick reps; 3 s out of
    frame; the phone bumped 3 % of the image) over seeds 91–92 gave 0 over-counts. With
    time-correlated landmark noise (AR(1), τ 80–250 ms, σ 0.006–0.010 on top of white
    σ 0.004), 12 of 698 camera-counted sets over-counted by 1–4: standing still on an
    8 cm box, and a half step on 8–10 cm boxes (final trial, F8). A 4 s stand on the box
    loses that rep in about half the sets, and a bumped phone loses one, both without the
    "+1" notice (F9). Real pose noise is correlated, so low boxes are the case to check
    first on a phone (`docs/device-verification.md`).

- **Enrollment.** From a reference clip: extract and normalize frames, compute every
  candidate signal, score each by periodicity (normalized autocorrelation peak in the
  plausible rep-period band) × amplitude (robust p95 − p5 relative to the signal's
  natural scale), pick the best, place thresholds at 30 % and 70 % of the robust range,
  infer `restSide` from where the clip starts and ends, derive `repMs` from the detected
  rep durations (`min × 0.5`, `max × 3` — generous, because rehab users move slower
  than their reference clip). A 5-rep trial replays the counter on live frames; on
  mismatch `TrialAdvisor` first recalibrates the same signal to the user's range, then
  proposes the next-best signal, then a different view, then a new recording.
  The raw clip is discarded; only normalized frames are kept. Starter templates (no
  clip) are personalized by `StarterCalibrator` from the 5-rep trial itself — same
  signal, thresholds at 30 / 70 % of the user's own range, narrowed by the noise
  measured while the user stands at rest — so any step height or body size works
  without a recording. An uncalibrated starter (`MotionTemplate.isStarter()`) never
  counts a workout: the app runs the trial first and stores its result as the next
  template version. Enrollment rejects still / noise clips: the range
  must exceed 5 × the measured noise and autocorrelation peaks are limited to half the
  clip.
- **Accuracy budget.** Synthetic step-up streams with noise, jitter, tempo variation and
  occlusion must count **100 reps with ≤ 5 % error** (spec week-1 gate) in the
  integration suite; on-device validation is Phase 0 of the spec and is listed as a
  manual gate in `docs/plan`.

---

## 4. Workout engine (`@yo/coach/session`)

`WorkoutRunner` is a deterministic state machine over a `WorkoutProgram` (ordered
items: exercise, set piece, mode `camera | timer`). Phases:
`idle → prepare(3 s) → work → rest → … → finished`, plus `paused`.

- **Wall clock.** Each phase stores its `startedAt` and (for timed phases) `deadline`.
  `advance(now)` computes the state from timestamps and returns the ordered events that
  happened since the last call — including whole sets that elapsed while the app was
  suspended, which are logged automatically (invariant 6).
- **Camera mode.** The work phase ends when `SetActivityDetector` reports idle (reps
  past the target keep counting; see §3) or on manual `completeSet()`. `adjust(±1)`
  records corrections.
- **Pause.** A pause shifts every deadline, never the logged start: the work phase keeps
  its real `startedAt` and accumulates `pausedMs`, which elapsed work (skip), progress
  and the half-way cue subtract (trial #3, N7).
- **Timer mode.** The work phase ends at its deadline. Long-press anywhere toggles
  pause; double long-press skips (UI concern, engine exposes `pause/resume/skip`).
- **Voice cues.** `VoiceCuePlanner` turns runner events into `VoiceCue`s: set start
  (`"플랭크, 2세트 시작. 40초."`), half, 10 s left, 3-2-1 + tick, rest (`"휴식 30초. 다음은
  스텝업."`), rep counts (native Korean numerals 1–50), last 3 reps, finish (`"오늘 운동
  끝. 목표 6개 중 6개 완료."`). Each cue resolves to **pre-rendered audio clip ids**
  through a `CueCatalog` (Korean implementation first), because system speech synthesis
  stops on a locked iPhone. Exercise-name clips are synthesized at registration.
- **Lock screen.** `LockScreenProjection` maps state to a Live Activity payload
  (`exercise, set m/n, phase, endsAt`) so the OS counts down natively.
- **Notifications.** `PhaseEndSchedule` lists every phase-end instant of the timed
  chain ahead (countdown, timed sets, rests) up to the next camera/manual set or the end
  of the workout, with unique ids under one prefix; re-planned (cancel by prefix) after
  every pause, resume, skip and phase change, so the user keeps hearing the workout even
  if the app is killed. Every runner command first catches up elapsed time.

## 5. Wellbeing and planning (`@yo/coach`)

- **Readiness check (P2).** Three taps → `ReadinessAssessment` (`good | caution |
  poor`). `caution`: −1 set on strength items (min 1). `poor` or pain ≥ 5: also swap to
  the easier variant where one exists and offer the minimum session.
- **Pain traffic light (P3).** Policy (configurable, defaults from the Shirley Ryan
  AbilityLab pain-monitoring model): pain after ≤ 2 and back to baseline next morning →
  **green** (continue); 3–5, or not back to baseline → **yellow** (hold); > 5, or
  next-morning pain higher than after the session by ≥ 2 → **red** (stop progression,
  exclude from next week, show "전문가 상담" guidance). The usual (baseline) pain only
  relaxes the morning comparison, never the green band. When the light is not green the
  app asks "어느 운동이 아팠나요?"; `Session.painfulExercises` scopes the light to those
  exercises (`Session.lightFor`), and an unanswered question applies it to the whole
  session. A red exercise is not offered again for the rest of that plan week (the
  application lists it as `painPaused` on the 오늘 screen) — red means stop, not "skip
  progression and carry on Wednesday" (trial #4, F1). A red that arrives after the next week
  was planned (the next-morning answer to a workout on the week's last day, whose review
  is due that evening, or a workout after the review was decided) holds the exercise
  back in the new week too, and that week's review takes it out like any red one
  (`PainPauses` reads the week before; `ExerciseWeek.light` carries such a late red;
  final trial, F1). An exercise removed for pain comes back at the recovery level after a
  pain-free week, on the current schedule (its former days that are still training days,
  then the others, as often as before; never a day the schedule dropped); if every exercise stopped, the review returns `restart` and the
  application builds a gentle week without them (never an empty week).
- **Minimum session (P1).** `MinimumSessionBuilder` compresses today's plan into ≤ 5
  minutes (one set each, scaled targets, short rests, highest-priority exercises
  first; never over the budget). It counts for the consistency ring and is flagged
  `minimal`. Sets done at a lighter dose than the goal (minimum session, lowered
  readiness) are logged `adjusted` and never count as evidence that a goal is easy.
- **First-week planner.** From goal, available days, equipment and sore areas: pick
  library exercises (filtering contraindications and missing equipment; owned
  equipment first, so a step-box owner gets step-ups), beginner targets, 2–3 training
  days for beginners (ACSM), balanced coverage (stepping, legs, hips, core, push). The
  first plan starts on the onboarding day (or next week if no available day is left),
  so the first review never counts days before the user arrived. Such a partial week
  is not the schedule: its review lays next week out on the steady training days
  (`ReviewInput.layoutDays`, every exercise on each day, no "fewer days" suggestion),
  as does a week planned on days the user no longer has (trial #3, N4). The onboarding
  day is kept as a setting to tell a partial week apart.
- **Action plans (P1).** `ActionPlanSchedule` yields upcoming local reminder instants
  for "weekday + time + place"; the application converts them through the
  `LocalTimeResolver` port with the profile's time zone (DST-safe in the adapter).

## 6. Progression (`@yo/coach/progression`)

Weekly, per exercise, an ordered **rule chain** (Chain of Responsibility; first match
wins) turns last week's `ExerciseWeekRecord` into a `ProgressionDecision {action, next
SetPiece draft, reason, ruleId}`:

| Order | Rule                  | Condition                                                   | Action                                                             |
| ----- | --------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------ |
| 1     | `PainRedRule`         | light red (for this exercise)                               | remove / easier variant (if set up), progression stopped           |
| 2     | `SoreAreaRule`        | loads a sore area from 설정 (trial #5, P6)                  | easier variant that spares it, else remove ("무릎에 부담이 커서…") |
| 3     | `EquipmentRule`       | needs equipment the user no longer has (P6)                 | doable easier variant, else remove                                 |
| 4     | `LongBreakRule`       | ≥ 3 weeks without any training (trial #4, I1)               | recovery dose (as `DeloadRule`), "오래 쉬었으니 가볍게 다시 시작"  |
| 5     | `NotPerformedRule`    | no set this week                                            | keep (a skipped week is never a cut)                               |
| 6     | `AdjustedWeekRule`    | only lighter-dose sets (minimum session, lowered readiness) | keep                                                               |
| 7     | `ConsistencyGateRule` | adherence < 60 % (plan level)                               | keep; the review proposes fewer days, never below 2 a week         |
| 8     | `DeloadReturnRule`    | current goal is a recovery week                             | restore if green, RPE < 9, completion ≥ 80 %; else keep            |
| 9     | `DeloadRule`          | three consecutive weekly increases                          | volume to ~65 % (fewer sets if within ±5 %, else amount)           |
| 10    | `UnderperformRule`    | completion < 80 % two trained weeks running, same goal      | −10 % (at least −1)                                                |
| 11    | `HoldRule`            | completion 80–99 %, RPE ≥ 9, or light yellow                | keep                                                               |
| 12    | `RepCapRule`          | all sets met at `repCap`/`timeCapSec`, RPE ≤ 8              | +1 set (aerobic: volume ≤ +10 %), else harder variant              |
| 13    | `IncreaseRule`        | all sets met, reps +1–2 beyond target, RPE ≤ 8              | reps +1/+2; time +5–10 % (≤ +10 %, known RPE); aerobic ≤ +10 %     |
| 14    | `DefaultHoldRule`     | otherwise                                                   | keep                                                               |

**Completion** measures the goal, not the schedule: Σ min(achieved/goal, 1) over the best
`goal.sets × trainedDays` full-dose sets, divided by that number. Days not trained are a
consistency matter (rule 7 and the schedule suggestion). "Increase" and "recovery week"
are derived from the goal versions themselves (`GoalTrend`; a return from a recovery
week is not an increase). New versions are made only through `GoalHistory.revise`, which
stamps the history's next revision. A user's own edit for next week is kept, except that
red always wins and yellow holds an edit that adds volume. A reps goal whose template
was removed is converted to a timed goal (`GoalHistory.convertToTimed`). A goal so
small that one unit (+1 s, +1 rep) exceeds a weekly cap grows by that unit only after
standing long enough for the average to stay within the cap (5 s: +1 s every 2 weeks;
trial #3, N8). After three or more weeks without any training (`ReviewInput.weeksAway`,
computed by the application from the last trained day, the schedule start and the
reviewed week's first day), the week back starts at the recovery dose and builds up
again through the ordinary rules (trial #4, I1); a goal never trained has nothing to
lose and keeps its dose. Sore areas and equipment changed in
설정 reach the next review through rules 2–3; a user's own edit never overrides them or
pain, "이번 주 목표 유지" keeps their removals and switches out, and a pain-paused exercise
that no longer fits does not come back (trial #5, P6). The composer never throws.

All thresholds live in one `ProgressionPolicy` value (settings-editable).
`progressionPolicyFor(goal)` picks it: rehabilitation uses `REHAB_PROGRESSION_POLICY`, in
which every increase stays within 5 % a week on average (`weeklyIncreaseCap`; the pain
light's "green → 1–5 %"), so 10 reps grow by +1 every second week (FINAL, F12). Trends use a
**Theil–Sen** estimator over the last 6 weekly volumes; `PlateauDetector` flags the
longest trailing run (≥ 3 weeks, no skipped week) of near-zero slope that starts at the
same level, and suggests a variant or a change to a timed goal. No non-linear model is
used in the MVP (insufficient single-user data; see spec).

`WeeklyReviewComposer` assembles the next `WeekPlan` proposal plus a diff
("무엇이 왜 바뀌었는지"); nothing changes until the user accepts.

## 7. Reporting (`@yo/coach/reporting`)

- **Rings.** Volume (red) = completed sets ÷ planned sets. Achievement (green) = mean of
  `min(achieved/target, 1)` over **performed** sets (so it measures quality and does not
  duplicate volume). Consistency (blue) = days trained ÷ planned days. Unplanned extra
  workouts are marked with a star.
- **Archived exercises (trial #4, G1).** `ArchiveExercise` records the day in the
  `exercise.archived_on` setting. From that day on, an archived exercise's planned sets
  count only where the user still logged them, so archiving mid-week never reads as
  missed sets; weeks before the archive day keep their score. Reports, today and the
  calendar all build the predicate through `RetiredExercises.predicate`.
- **Pain pauses (P3, found by the e2e journeys).** An exercise held back for the rest of
  a plan week after a red light (`painPaused` on 오늘) is left out of the rings the same
  way from the day it is paused (`PainPauses.predicate`, combined with the archive
  predicate): the 오늘 screen never scores a day against an exercise it did not offer,
  and a pause the coach made never reads as a missed set. `SessionProgramComposer` and
  the rings share `PainPauses.on`.
- **Calendar.** Month grid of day rings; week rows with week rings and the number of
  changed goals.
- **Records.** Most reps in a set, longest hold, largest weekly volume.
- **Muscle balance.** Weekly sets per muscle group weighted 1.0 / 0.5.
- **Feedback.** Three sentences (result, one strength, one change) + one line per
  exercise; "카운트 보정이 많았어요, 동작을 다시 등록해 보세요" when corrections exceed
  15 % of counted reps.

## 8. AI planning (`@yo/ai`)

Optional. The rule engine always produces a complete plan and template feedback without
AI. The model may only (a) place the rule engine's exercises on the user's available
days and (b) word the change reasons and the three feedback sentences.

1. `PlanningContextBuilder` → JSON built field by field from an allow-list: exercises
   as opaque refs (`"e1"`) with Korean name, modality and muscle groups, the rule
   engine's next-week target (sets + reps/seconds) and days, last-4-weeks adherence,
   session RPE, **pain light colour only**, available weekdays, goal, and the rule
   engine's decision with its reason. No user name, time zone, raw pain, sore areas
   (a reason for a sore area is sent without the body part; final trial, F2), video,
   skeleton, stored ids or notes. The one free text is the name of an exercise the user
   created, which is the label they gave it. The ref ↔ id table stays on the device.
2. Provider returns JSON conforming to `AI_PLAN_SCHEMA`: `days[{weekday, exercises}]`,
   `changes[{ref, reason}]`, `weeklyFeedback{result, strength, change}`. The schema has
   no numeric field and uses only keywords every provider accepts (closed objects,
   every property required).
3. `AiPlanSanitizer` drops unknown refs, red-light exercises, days outside
   availability, duplicate placements and placements beyond the rule engine's day count
   (more days would raise weekly volume); re-places rule-engine exercises the answer left
   out on the rule engine's own days that are still available (else on other available
   days, never on an unavailable one); ignores any extra field (so a model can never set a
   number); strips control characters, URLs and markup and bounds text length. Every
   correction is a reported violation. The result is a `proposed` `WeekPlan` over the
   rule engine's own SetPiece ids. A red-light exercise is never scheduled, even if the
   rule plan kept it.
4. `AiPlanningService` runs context → `LlmClient.complete` → sanitizer and never throws:
   any failure (no key, network, refusal, unusable answer, a bug) returns the rule-engine
   plan and template feedback with `source: 'rules'` and the reason.
5. The user sees the diff and accepts; nothing changes before acceptance.

Providers implement `LlmClient` (`auth | rate_limited | refused | invalid_response |
network | timeout | unavailable`; error messages are fixed strings, never the key).
Keys are read from `SecretStore` at call time.

- **Anthropic** uses the official `@anthropic-ai/sdk` with the platform `fetch` injected
  (ADR 0009): beta Messages with server-side refusal fallback (`fallbacks: "default"`),
  `output_config` effort `medium` and a JSON-schema format; default model
  `claude-opus-5-5`; retries are the SDK's own.
- **OpenAI** (Responses API, `store: false`), **Gemini** (`generateContent`) and
  **OpenRouter** (Chat Completions, `require_parameters`, `data_collection: deny`) run
  over the `HttpClient` port with `RetryPolicy`: at most 3 attempts, exponential backoff
  with full jitter, `Retry-After` honoured, only 408/429/5xx/network/timeout retried. Their
  model id is configuration with no default.
- **OpenRouter sign-in** is OAuth PKCE (S256): verifier from `RandomSource`, challenge via
  the `Sha256` port + base64url; verifier and `state` wait in `SecretStore`; the key from
  the code exchange is stored there.

All of time, randomness, sleeping, hashing, HTTP and secrets enter through ports
(`Clock`, `RandomSource`, `Sleeper`, `Sha256`, `HttpClient`, `SecretStore`).

## 9. Persistence (`@yo/persistence`)

- `SqlDatabase` port (`exec`, `run`, `all`, `get`, `transaction`). Adapters:
  `NodeSqliteDatabase` (tests, `node:sqlite`) and `ExpoSqliteDatabase` (device).
- Forward-only migrations tracked by `PRAGMA user_version`, each in a transaction
  (v1 initial schema; v2 adds `set_logs.adjusted` and `sessions.painful_exercises`).
- Motion template frames stored as `BLOB` (Float32 little-endian).
- **Backup** `BackupDocument` (`format: 'yo-backup', version`) — all user data except
  secrets; `BackupMigrator` upgrades older versions; import validates before replacing
  everything in one transaction. A backup is offered after every accepted weekly
  review.

## 10. Mobile app (`app/mobile`) and design system (`packages/ui`)

- **Stack.** Expo SDK 58 (React Native 0.88, New Architecture), Expo Router (native
  stacks and native tabs), TypeScript, Reanimated 4.8.1 + react-native-worklets 0.14.2
  (newer than SDK 58's pins, kept on purpose through `expo.install.exclude`),
  react-native-svg, expo-sqlite, expo-audio (background playback, lock-screen session on
  Android), expo-notifications, expo-secure-store, expo-keep-awake, expo-widgets + `@expo/ui`
  (Live Activity), expo-file-system (files and its document picker) + expo-sharing
  (backup), expo-haptics, expo-crypto (UUID v7 and PKCE randomness, SHA-256) and
  expo-web-browser (OpenRouter sign-in sheet). Camera and pose come from `@yo/pose-native`
  (VisionCamera v5, built separately). Every version is pinned exactly. Move to SDK 59
  when it is stable.
- **Design language: Apple Fitness.** Black background, large rounded numerals, the
  three rings (move red `#FA114F`, exercise green `#92E82A`, stand blue `#1EEAEF`
  families), cards on `#1C1C1E`, SF-style system font, haptics on every commit action,
  native navigation (large titles that collapse, swipe back, form sheets, full-screen
  modals). All of it lives in `@yo/ui` and is consumed by the app as a component library;
  the few app-level compositions (`ChoiceChips`, `TextField`, `GoalEditor`,
  `RingSummary`, `Screen`) are built from `@yo/ui` primitives.
- **Navigation (`app/`, Expo Router).** Native tabs 오늘 · 운동 · 리포트 · 설정, each a native
  stack with a large title (exercise detail, calendar day, AI 연결, 백업 and 실행 계획 are
  pushed with swipe back). Modal flows on the root stack: 처음 시작 and the workout run
  and summary as full-screen modals without swipe-to-dismiss, the readiness check and
  the next-morning pain question as iOS modals and Android form sheets, and 주간 리뷰,
  운동 등록 and 동작 등록 as modals. Route files only re-export screens from `src/screens`.
- **Layout of `app/mobile/src`.**

    | Folder         | Contents                                                                                                                                                                                                                                                                          |
    | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `composition`  | `createMobileContainer` (the composition root), `YoProvider` (context: use cases, device services, theme, haptics), `AppBootstrap` (builds once, shows a retryable start-up error), `StartupEffects` (reminders on launch and on every return to the foreground, workout resume). |
    | `adapters`     | Every device port, one folder each (below). The only code that imports a native module (checked).                                                                                                                                                                                 |
    | `screens`      | One folder per feature; screens call use cases through `useYo()` and render `@yo/ui`.                                                                                                                                                                                             |
    | `presentation` | Pure mappers from use-case results to UI props (`toTodayModel`, `toWorkoutModel`, `toReviewModel` …) and formatters — no rules, only wording.                                                                                                                                     |
    | `hooks`        | `useQuery` (reads; newest load wins), `useAction` (commits: pending, error, success/error haptic), `useWorkout` (subscribes to the session, ticks, foreground catch-up), `useFocusReload`.                                                                                        |
    | `copy`         | All Korean copy (`ko.ts`, spec wording) and `errorMessage(code)` for every stable error code.                                                                                                                                                                                     |
    | `navigation`   | Route table and the native-stack options.                                                                                                                                                                                                                                         |
    | `testing`      | `createTestContainer` (the composition over `createTestApplication`) for screen tests.                                                                                                                                                                                            |

- **Composition root.** `src/composition/create-mobile-container.ts` opens and migrates
  the database, builds every adapter and calls `createYoApplication` exactly once; the
  result reaches screens through `YoProvider`. Screens call use cases, never adapters;
  their only device needs (`DeviceServices`: camera present, sign-in sheet, time zone,
  free storage) are capabilities without rules. `scripts/check-architecture.mjs` enforces
  that native modules are imported only under `src/adapters`, that screens import no
  adapter (except the camera preview view) and no `@yo/persistence`, and that no package
  depends on the app.
- **Adapters.**

    | Port                             | Adapter                                                                                                                                                                                                                                                                     |
    | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | `SqlDatabase`                    | `ExpoSqliteDriver` under persistence's `SerializedDatabase` (same serialization and nested transactions as tests); `openYoDatabase` runs `MigrationRunner(YO_MIGRATIONS)` before anything else.                                                                             |
    | `Clock`                          | `SystemClock`: device time, today in the device's zone (`Intl`).                                                                                                                                                                                                            |
    | `LocalTimeResolver`              | `IntlLocalTimeResolver`: gap → moved forward, overlap → first occurrence.                                                                                                                                                                                                   |
    | `IdGenerator`                    | `UuidV7IdGenerator` (`<prefix>-<UUID v7>`, time-sortable) on `expo-crypto` randomness.                                                                                                                                                                                      |
    | `AudioCuePlayer`                 | `ExpoAudioCuePlayer`: clips by id from the generated asset map, `CueQueue` (high priority drops queued normal cues, missing clips skipped) and `CueTimeline` (absolute instants, stale cues dropped); a silent loop keeps the audio session alive while cues are scheduled. |
    | `NotificationScheduler`          | `ExpoNotificationScheduler`: application ids, cancel by id prefix, Android channels, set-end alerts hidden in the foreground (the voice says it).                                                                                                                           |
    | `LiveActivity`                   | iOS: `IosLiveActivity` over expo-widgets (`Text timerInterval` counts down natively). Android: an ongoing silent notification naming the phase end time. Elsewhere: no-op.                                                                                                  |
    | `KeepAwake`, `SecretStore`       | expo-keep-awake; expo-secure-store with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (keys never leave the device).                                                                                                                                                                |
    | `BackupStore`, `BackupFiles`     | persistence's `SqliteBackupStore`; `ExpoBackupFiles` (Documents/backups, share sheet, system picker).                                                                                                                                                                       |
    | `LlmClientFactory`, OpenRouter   | `YoLlmClientFactory` over `@yo/ai`'s clients (`fetch` for Anthropic's SDK, `FetchHttpClient` + `RetryPolicy` for the others); `OpenRouterAuth` with `expo-crypto` PKCE and the system sign-in sheet.                                                                        |
    | haptics (`@yo/ui` `HapticsPort`) | `ExpoHaptics`.                                                                                                                                                                                                                                                              |
    | `PoseSource`, camera view        | `src/adapters/pose`: the single import point of `@yo/pose-native` (`createPoseSource`, `PoseCameraView`).                                                                                                                                                                   |

- **Native pose module.** The workspace package `packages/pose-native`
  (`@yo/pose-native`, ADR 0010), so the boundary is tested and versioned on its own;
  the app depends on it and adds its config plugin. See its README.
    - _Native plugin._ A Nitro HybridObject (`PoseLandmarkerPlugin`, Swift and Kotlin)
      called from VisionCamera v5's frame worklet. It wraps MediaPipe Pose Landmarker
      Lite on the CPU delegate in `VIDEO` mode (synchronous, so the frame is never read
      after VisionCamera disposes it), keeps one landmarker, and answers `busy` for a
      frame that arrives while one is in flight. A missing model, an unusable frame or a
      failed inference is a status code, never a crash. Pixels are read in place (iOS) or
      through one temporary bitmap (Android); no frame is stored or sent (invariant 1).
    - _Raw format._ A flat number array: an 8-number header (version, status, epoch
      timestamp, image size, inference ms, clockwise rotation to upright, mirrored) and,
      for a pose, 33 × [x, y, z, visibility]. `toPoseFrame` (no React Native) turns it into
      a `PoseFrame` in the upright, unmirrored image with the subject's own left/right,
      rejects malformed input as a value, and turns a no-pose inference into a frame of
      invisible landmarks so the 10 Hz gate still counts it. Timestamps are wall-clock
      milliseconds because the gate mixes them with `Clock.now()` ticks.
    - _Camera and source._ `PoseCameraView` runs the front camera (upright RGB VGA frames,
      unmirrored for the landmarker; only the preview is flipped) and is active only while
      the `PoseSource` from `createPoseSource()` is started: the workout stops the source
      in rest phases, so inference is paused there (thermal budget). Results reach the
      source through a frame bus with one subscriber; results of a stopped session and
      non-increasing timestamps are dropped. Camera permission (Korean rationale),
      camera-unavailable and plugin/model problems are shown in the view and exposed as
      `usePoseCameraState().issue`. The permission itself is one shared store
      (`usePoseCameraPermission()`: status, request, open Settings; re-read on
      foreground) that reports `permissionNotDetermined` / `permissionDenied` to the bus.
    - _Build._ The config plugin adds `NSCameraUsageDescription` and the Android `CAMERA`
      permission and puts `pose_landmarker_lite.task` (downloaded from Google at prebuild,
      SHA-256 verified, never committed) in the iOS bundle and Android assets. MediaPipe
      comes from CocoaPods `MediaPipeTasksVision` and Maven
      `com.google.mediapipe:tasks-vision` through autolinking.
- **Workout screens.** Read from 2–3 m: the timer screen is a full-screen `CircularTimer`
  (work green, rest blue, paused grey); the camera screen shows the preview while the
  pose source runs, a count about half the screen high, set m/n and the tracking status
  (인식 중 · 몸이 화면 밖 · 속도 부족 · 카메라 카운트가 불안정해요, or the camera problem that
  made it count by taps). Long-press anywhere pauses, a double long-press skips, every
  control is ≥ 64 pt, and hand counting turns the whole count area into one tap target.
  A rep the camera did not count shows "세지 않은 1회가 있어요 · 맞으면 +1" by the ±1 for
  4 s. The header holds the 64-pt voice toggle (this workout only; 설정 keeps the
  default). A camera set that starts without camera access pauses the workout and puts
  the permission prompt in place of the counter: allowing resumes it, "탭해서 세기"
  counts the rest of the workout by taps. The summary preselects nothing: an untouched
  RPE is skipped (the coach assumes one), and until a pain point is tapped the button
  reads "통증 없이 기록하기". 오늘 offers the summary of today's finished workout that
  was never answered (e.g. it ended while the app was closed). `useWorkout` ticks the service (timed phases and the
  10 Hz monitor) and catches up whenever the app returns to the foreground.
- **Voice clips (ADR 0005).** `scripts/render-voice-clips.mjs` builds the clip manifest
  from `KoreanCueCatalog.manifest` over the exercise library and every schedulable
  amount (seconds 5–120 by 1, then by 5 to 600; reps 1–99; rests by 5 s, then 15 s),
  writes `assets/voice/manifest.json`, synthesizes the two sound effects (`sfx.tick`,
  `sfx.silence`), renders speech with macOS `say -v Yuna` when available (never a remote
  service) and regenerates the asset map `src/adapters/audio/voice-clip-assets.ts`.
  Exercises the user creates have no name clip; that cue plays without the name.
- **Tests.** jest-expo + Testing Library: screen flows rendered through Expo Router's
  `renderRouter` with `createTestContainer` (onboarding, today, readiness → timer workout
  → summary and pain light, tap-counted workout, weekly review accept and edit,
  settings/backup/AI), plus adapter and presenter unit tests. Native behaviour (Live
  Activity, background audio, notifications, camera) is verified on devices only.

## 11. Application layer (`@yo/application`)

One use case per user intent; screens call nothing else. Every use case is a class with
constructor-injected ports (narrow `Pick<Repositories, …>` views, ISP) and an
`execute(input)` that returns `Result<T, DomainError>` — expected failures are values with
stable codes (`app.not_onboarded`, `workout.nothing_today`, `review.stale`, …).
`createYoApplication(adapters)` builds them all once for the composition root.

- **Ports.** Repositories and `UnitOfWork` (persistence implements them), `Clock` and
  `IdGenerator` (re-exported from the domain), `LocalTimeResolver` (local date + time +
  IANA zone → instant, DST in the adapter), `AudioCuePlayer`, `NotificationScheduler`
  (cancel by id prefix), `LiveActivity`, `KeepAwake`, `PoseSource` (skeleton frames only),
  `SecretStore` (from `@yo/ai`), `BackupStore` (wraps the persistence exporter/importer)
  and `BackupFiles` (write / share / pick), `LlmClientFactory`.
- **Transactions.** Multi-row writes run in `transact(uow, work)`: an `Err` returned by
  the work rolls back every write and comes back as a value. Inside a unit of work only
  the repositories passed to it are used (the root ones would wait for the transaction on
  the serialized SQLite connection; the in-memory test double throws instead).
- **Today's program.** `SessionProgramComposer` resolves each planned goal to the version
  _in effect today_ (an edit or a removed template applies at once), picks the counting
  mode (camera only with a calibrated template; an uncalibrated starter is counted by hand
  and reported as `trialRequired`), then applies readiness (P2) and the minimum session
  (P1) to today's dose only. On a day without a plan, when a planned day earlier in the
  week was missed (and no extra day made up for it yet), 오늘 offers that day's workout
  (`TodayOverview.makeUp`, started with `planDay` through the readiness check); the rings
  and the review count it as making up the missed day (final trial, F4).
- **Workout.** `WorkoutSessionService` wraps `WorkoutRunner`: after every set (and every
  pause, resume, skip and end) the session and a _command journal_ (the program as
  started + every command with its instant) are written in one transaction. Because the
  runner is deterministic, `resumeUnfinished` after an app restart replays the journal and
  catches up to the wall clock, logging timed sets that elapsed while the app was dead
  (invariant 6). The count of a camera or manual set in progress is saved as it changes
  (`workout.set_progress`); on restart that set ends with those reps at the moment the
  count last changed — or, if the set was paused, at the pause, and the workout stays
  paused — so a kill mid-set loses nothing (trial #4, A1). A count corrected back to zero
  clears the saved row. A rep the camera rejected stays in the view for
  `REJECTION_NOTICE_MS` (cleared by +1), and one out of frame plays "화면 안으로 들어와
  주세요". `setVoice(on)` cancels the scheduled cues or re-plans the current phase's;
  `countByHand()` turns this workout's camera sets into tap counting, keeping the count
  of the set in progress. Both choices are kept in the journal, so a workout resumed after a kill
  stays quiet or tap-counted (final trial, F5). The 10 Hz gate is judged only while the camera runs (not in
  a pause) and restarts its window whenever inference restarts. After every change it
  re-plans voice cues, phase-end notifications
  (cancel by `PHASE_END_ID_PREFIX`) and the Live Activity; the camera runs only during
  camera work (one `CameraSetTracker` per set, one shared `InferenceRateMonitor`), and
  the screen is kept awake for camera workouts.
- **Pain.** The summary and the next-morning answer classify with `PainTrafficLight`
  (baseline = median readiness pain of the last 28 days); when not green the use case
  asks which exercises hurt (`Session.withPainfulExercises`).
- **Weekly review.** `PrepareWeeklyReview` finds the due week (last day reached, next week
  not active), composes it, optionally lets the connected AI re-place it
  (`AiPlanningService`, falling back to the rules), and for `restart` builds a gentle
  week with `FirstWeekPlanner` over the library minus the painful exercises — exercises
  the user already has get a new goal version, never a second first one. Nothing is
  stored before `AcceptWeeklyReview` (new goals, restart exercises and templates, plan
  activated, reviewed plan archived — one transaction) or `KeepCurrentGoals` (same
  layout and goals; a pain-removed exercise stays out). Editing during the review is
  `EditGoal` with `effectiveFrom` = next week's start, then preparing again (the rule
  engine keeps a user's own edit except against pain). A proposal whose goal histories
  changed after it was prepared (such an edit, a removed template) is refused as
  `review.stale` instead of storing a second version with the same revision (trial #4,
  E2). A restart week never brings back an exercise the user archived (E3). A backup is
  offered after acceptance. `ApplyScheduleSuggestion` lays the proposal on the suggested fewer days
  (still unsaved). After a partial week (onboarding or a comeback mid-week) or when the
  planned days are no longer available, next week is laid on the steady days, and
  `KeepCurrentGoals` uses the same days.
- **Comeback.** When the due week's next week is already past (the user was away), the
  one review moves its proposal into the current week, from today (next week when no
  planned day is left), and deciding records the day as `plan.schedule_started_on`. The
  user never reviews a string of empty weeks. A review done late inside the proposed
  week (after its first day) is handled the same way, so days that had no plan are never
  counted as missed (trial #4, D1); the review after such a week lays the next one on
  the days of the full week before it (the user's schedule, possibly shortened), and
  only falls back to the steady days when there is none. The due week is found however long the user was away
  (the search widens to the whole history; trial #4, C1).
- **New exercises.** `CreateExercise` records the exercise as pending
  (`plan.pending_exercises`); the next review puts it on every training day of next week
  with the reason "새로 등록한 운동을 다음 주부터 넣어요" (action `add`), also when the user
  keeps the current goals, and deciding the review clears it (trial #4, E1).
- **Archive.** `ArchiveExercise` takes an exercise out of today and every list at once
  (the last active one cannot go); the next review removes it from the plan with a
  stated reason, and its history stays for reports.
- **Enrollment.** `FrameRecorder` collects frames from `PoseSource`;
  `AnalyzeReferenceClip` → `RunMotionTrial` (draft + `TrialAdvisor`, or a starter
  calibrated by `StarterCalibrator` — never accepted uncalibrated) →
  `SaveMotionTemplate` (next template version, optional switch to a reps goal).
- **Integration tests** of the use cases over real SQLite live in
  `packages/persistence/src/__integration__/application`: persistence already depends on
  application, so a test-only dependency the other way would make the workspace graph
  cyclic (turbo refuses it). They use `@yo/application/testing` (recording fakes for
  every device port, in-memory repositories, scenario seeders and synthetic pose frames).

## 12. Quality strategy

| Level          | Where                                                     | What it proves                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit           | each package `src/**/__tests__`                           | Every rule, invariant, state transition and calculation.                                                                                                                                        |
| Integration    | `packages/*/src/**/__integration__`                       | Motion accuracy on synthetic streams; use cases over real SQLite (`node:sqlite`); backup round-trip and migration; AI providers against recorded HTTP fixtures.                                 |
| E2E (headless) | `e2e/` (Vitest)                                           | Whole user journeys through the composed application exactly as the app wires it, with a simulated clock and pose camera: onboarding → workouts → weekly review → AI proposal → backup/restore. |
| E2E (device)   | `app/mobile/e2e/*.yaml` (Maestro)                         | Same journeys on simulators/devices; run in CI on macOS runners and before release. Not executable in the Linux build container.                                                                |
| UI             | `packages/ui`, `app/mobile` (jest-expo + Testing Library) | Components and screens render and respond correctly.                                                                                                                                            |

Coverage thresholds are enforced per package; architecture rules are enforced by
`scripts/check-architecture.mjs`.

## 13. Decision records

See [`docs/adr`](../adr). Changes to this document that alter a decision require a new
ADR.
