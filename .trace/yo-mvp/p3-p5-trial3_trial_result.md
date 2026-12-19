# Trial #3 — checkpoint p3–p5 (coach engine · progression · reporting · AI planning) — Chief Justice verdict

Judged commit: `3d7d8af` (branch `feat/yo-mvp`, clean tree). Fixes made in this trial: `48b5a2b`,
`2862e37`, `a5e07eb`, `6cebb4f`.

Anchor: Yo Architecture §0, "a coach that keeps leading you, without a gym". Pillars: P1 zero
friction, P2 adapt to today's body, P3 never get hurt. Invariants 1–6. Spec:
`docs/product/mvp-spec.md`.

Not read or touched: `/home/claude/wt-app` and `packages/application`.

## 1. Verdict

**FAIL**: two Majors remain open (N1, N4).

| Severity | Open | Fixed in this trial | Verified fixed (builder) |
| --- | --- | --- | --- |
| Blocker | 0 | 0 | 1 (B1) |
| Major | **2** (N1, N4) | 3: N2 (finishes M8), N3, N6 | M1–M7, M10, M11; M9 partly (its residue is N4) |
| minor | **3** (m8 residue, N7, N8) | 1 (N5, finishes m2) | m1, m3–m7, m9–m11 |

The builder's trial #2 fixes hold up under fresh reproductions:

- runner catch-up;
- the whole notification chain;
- the pain table;
- progression R1–R9;
- the branch revision;
- the calendar;
- the equipment pick.

Two things a real user would hit still remain:

- **N1.** Camera-counted rep goals never progress. The camera ends a set at the target, but the
  increase rule needs reps beyond the target. The headline step-up therefore stays at its
  first-week goal forever.
- **N4.** A user who onboards late in the week keeps that partial week's layout for good. For
  example, onboarding on a Sunday means one training day a week, permanently.

Both are design decisions (motion/runner behaviour, or a `WeekPlan` schema change), so I left
them as written findings.

## 2. Commands and results

| Command (run from `/home/claude/yo`) | Before (3d7d8af) | After (6cebb4f) |
| --- | --- | --- |
| `npx vitest run` | 40 files, 586/586 passed | **43 files, 595/595 passed** |
| `npx oxlint .` | exit 0, no output | exit 0, no output |
| `node scripts/check-architecture.mjs` | `architecture rules hold ✓` | same |
| `npx tsc --noEmit -p tsconfig.json` in domain, motion, coach, ai, persistence | all exit 0 | all exit 0 |
| `npx vitest run --coverage` (report in /tmp) | — | 98.18 % statements, 93.87 % branches, 99.31 % functions, 99.01 % lines (thresholds hold) |
| `npx oxfmt` on every file I changed | — | applied |

I wrote throw-away reproductions as `zz-scratch*` tests inside the package test folders, ran
them, and deleted them; their outputs are quoted below. Each fix I made has a permanent test,
and I checked that each test fails with the fix stashed:

- `packages/ai/src/__tests__/trial3-sanitizer.test.ts`
- `packages/coach/src/__tests__/trial3-progression.test.ts`
- `packages/coach/src/__tests__/trial3-reporting.test.ts`

## 3. Trial #2 items

| Id | Status | Evidence |
| --- | --- | --- |
| B1 | **verified fixed** | `variantGoal` returns `{piece,isNew}`; `compose` converts domain exceptions to `review.failed` (`weekly-review.ts` compose/variantGoal). Test: `trial2-progression.test.ts` "B1 and M11". |
| M1 | **verified fixed** | Repro (plank 3×30 s, rests 20 s). `end(600000)` logs `[3000,33000],[53000,83000],[103000,133000]`, then `finished at 133000`. `pause(600000)` returns the caught-up chain with `finished`, and `resume` is refused (finished). `skip(200000)` on a rest that ended at 53000 gives sets at `[53000,83000]`, `[103000,133000]`. `completeSet` after a long rest starts the camera set at the rest deadline. |
| M2 | **verified fixed** | Repro: a camera set followed by plank 2×30 s gives 4 chained notifications with unique ids `yo.phase-end.1.0.rest`, …, `1.1.work`; the last reads "오늘 운동 끝 / 플랭크 2세트까지 모두 마쳤어요". It stops at camera sets and plans nothing while paused (`lock-screen.test.ts`). |
| M3 | **verified fixed** | `WeekMetrics.completion` covers `goal.sets × trainedDays` full-dose sets. `UnderperformRule` needs a trained previous week with adherence ≥ 60 %. R1 → increase, R2 → hold (`trial2-progression.test.ts`). |
| M4 | **verified fixed** | `isFullDay` excludes minimal sessions and non-`good` readiness; `SetLog.adjusted` plus `l.target >= goal.amount`; `AdjustedWeekRule`. Migration v2 adds `set_logs.adjusted` and `sessions.painful_exercises`. The backup codec carries both (optional fields of backup v1). |
| M5 | **verified fixed** | `DeloadReturnRule` restores only on green, RPE < 9 and completion ≥ 80 %. Red beats a user edit. Yellow holds an edit that adds volume. |
| M6 | **verified fixed** | `nextSeconds` worked through: 25 → 27, 40 → 42/44, 45 → 49. Never above +10 %, never down-rounded below +1. Aerobic add-set at 3×40 gives 4×33 (+10 %). See also N8. |
| M7 | **verified fixed** | `after 1/morning 2/base 0` → yellow; `2/2/0` → yellow; `5/5/5` → yellow; baseline only relaxes the morning check (`pain-traffic-light.ts`). |
| M8 | builder fixed (a), (c) and most of (b); **the residue was fixed by me in `2862e37` (N2)** | See N2. |
| M9 | **partly fixed**; residue is **N4 (open, Major)** | Friday onboarding gives `['fri','sun']` and adherence 2/2 in the first review (repro). The partial layout is then copied into every later week. |
| M10 | **verified fixed** | Equipment `stepBox, mat` and `stepBox, mat, chair, wall` both pick step-up first (`planning.test.ts` and repro). |
| M11 | **verified fixed** | `GoalHistory.revise` stamps `nextRevision()`; the supersedes chain is validated (`goal-history.ts`). Branch edit → rev 3 (`trial2-domain.test.ts`). |
| m1 | **verified fixed** | `RingCalculator.span` scores each row date by date; `planOn` prefers active over archived. |
| m2 | builder fixed every action; **the residue was fixed by me in `a5e07eb` (N5)** | See N5. |
| m3 | **verified fixed** | `withoutOverlaps` drops countdown numbers that overlap the announcement. The manifest is built from program and options. |
| m4 | **verified fixed** | A caution day trims strength items only. |
| m5 | **verified fixed** | A restore ends the increase streak (`goal-trend.ts`). A 2-set goal deloads by amount. |
| m6 | **verified fixed** | Best `expected` sets only. |
| m7 | **verified fixed** | The fallback cuts the amount to fit the budget. |
| m8 | **still open (minor)**, partly fixed | Independent matrix through `CameraSetTracker` (calibrated from a 5-rep trial, seeds 7–9, 15-rep set, 9 s rest after). Boxes 15–25 cm at torso 0.45 and 0.58, σ 0.004–0.01: **15/15 every time, idle-stop every time**. A **10 cm box** behaves differently: at σ 0.008 the counts are right (15/15) but **the set never idle-stops**. At σ 0.01 the counts are **18, 17, 16** with no idle-stop. Torso 0.45, σ 0.01, seed 9: the 5-rep trial counted 5 (accepted), yet the set counted 17/15. That is the "silent miscount" `robustness.int.test.ts:387` says cannot happen; that test uses only 1.5 s of rest, so rest noise is never exercised. FIX: add 9 s of rest before and after the set to that test, and assert idle-stop. Widen the starter's near-threshold band by measured rest noise for low boxes, or have `TrialAdvisor` require a re-trial when the calibrated gap is < 4σ. |
| m9 | **verified fixed** | `replaceSetPiece` goes through `WeekPlan.create` (deduplicates and freezes). |
| m10 | **verified fixed** | `GoalHistory.convertToTimed`; the composer converts per exercise. |
| m11 | **verified fixed** | `check-architecture.mjs:95-120`: tests may use only allowed packages plus `/testing`. |

## 4. New findings

### N1 — MAJOR — open — Camera-counted rep goals can never increase

The camera ends a set exactly at the target, and the increase rule demands reps beyond it.

- `packages/motion/src/counting/camera-set-tracker.ts:274` (`stopAtTarget`). Architecture §3/§4
  say "the set stops when the target is reached".
- `packages/coach/src/progression/rules.ts:392` (`if (m.minSurplus < 1) return undefined`).
- `RepCapRule` needs the goal at the cap, which an un-increasable goal never reaches.

So every camera-counted reps goal (step-up, squat, sit-to-stand, …) is held forever. The reason
reads "목표를 채웠어요. 한 주 더 안정적으로 해 보고 올려요." every week. After three flat weeks the
plateau detector then blames the user and suggests a variant.

Evidence: step-up 3×10, three days a week, every set 10/10 camera, RPE 5, green, reviewed four
weeks running:

```
S1 ["10->10 default-hold","10->10 default-hold","10->10 default-hold","10->10 default-hold"]
```

The spec's own automatic stop is "동작이 멈추면 세트를 끝내고" (stop when movement stops), not
"stop at the target". The weekly rule needs "목표보다 1~2회 더 함". The test
`progression.test.ts:178` ("Exactly on target: one more week") encodes the spec's repetition
principle, so I did not weaken it.

FIX — a product decision; pick one and amend Architecture §3/§4/§6 in the same change:

- **(a), preferred, matches the spec.** When a camera set reaches the target, play
  "목표 달성" and keep counting until idle-stop. That means:
  - `CameraSetTracker` takes `stopAtTarget: false` (or `targetReps` becomes a cue, not a stop);
  - the runner logs `achieved` > target;
  - surplus reps never count against the user.

  Tests:
  - a 12-rep set on a 10 target gives `achieved 12` and idle-stop;
  - four reviewed weeks of +2 surplus grow 10 → 11 → 12 (aerobic cap).
- **(b) Treat a reps set stopped at the target like a timed set.** With a *known* session
  RPE ≤ `bigStepRpe`, give +1 (`IncreaseRule`). This needs `stoppedAt: 'target'` recorded per
  set (`SetLog` field, schema v3, and a backup field) so manual or tap sets keep the surplus
  rule.

### N2 — MAJOR — fixed in `2862e37` — A pain-paused exercise was lost forever if anything else hurt the next week

`packages/coach/src/progression/weekly-review.ts` (`resumePaused`).

Before the fix, paused exercises were found only in `previousPlan`, and any red in the reviewed
week blocked the return. So: week 0 squat red (named) → removed; week 1 glute-bridge red →
squat not resumed. In week 2 the previous plan no longer contains squat, so squat never comes
back. `restart.excluded` also omitted it, so a restart week could schedule squat immediately.

```
S2 r1 ["글루트 브리지:remove"] [] {"excluded":["ex.glute-bridge"]}
```

Fix:

- "paused" is now derived from the sessions: the exercise's last session was red for it, and
  neither it nor its easier variant is planned now;
- it stays paused through red weeks;
- it returns at 65 % on the days it was last trained (or its previous-plan days);
- it is part of `restart.excluded`.

Test: `trial3-progression.test.ts` "N2" (both exercises resume at 7 reps on Mon/Thu after a
pain-free week; restart excludes both).

### N3 — MAJOR — fixed in `48b5a2b` — The AI sanitizer could schedule days the user cannot train

`packages/ai/src/planning/sanitizer.ts` (`fillMissing`). Exercises the model left out were put
back on the rule engine's `ruleDays` without an availability check. The rule layout is copied
from last week, so after a user changes their days (Mon/Wed/Fri → Tue/Thu/Sat) an
`source: 'ai'` plan held unavailable days:

```
available ["tue","thu","sat"] → plan days ["mon","tue","wed","fri"], only missing_placement reported
```

This broke the stated guarantee "only available days" (Architecture §8, spec "가능 요일 밖
배치는 거부").

Fix: available rule days first, then other available days, never more than the rule day
count. Unavailable rule days are reported as `unavailable_day`. Architecture §8 amended.

Test: `trial3-sanitizer.test.ts`.

Note: the rules fallback (`review.proposedPlan`) has the same stale layout. That belongs to
the application, which must re-lay a plan when `availableDays` change (see section 5).

### N4 — MAJOR — open — A partial first week becomes the permanent schedule (M9 residue)

- `packages/coach/src/planning/first-week-planner.ts:88` (`spacedDays` of the remaining days)
  builds the first plan from the days left in the onboarding week.
- `packages/coach/src/progression/weekly-review.ts:743` (`proposePlan`) copies the reviewed
  plan's day layout into next week.
- `scheduleSuggestion` can only reduce days.

Evidence (repro, all days available):

```
sunday     ["sun"]        -> ["sun"]          (1 day a week, every week after)
friday     ["fri","sun"]  -> ["fri","sun"]
thursday-3 ["thu","sat"]  -> ["thu","sat"]    (available tue/thu/sat: 2 days instead of 3)
```

The spec and ACSM say beginners train 2–3 days a week. The coach silently trains a Sunday
starter once a week.

FIX:

- Give `WeekPlan` an optional `startsOn: LocalDate`. The first plan carries the **full**
  `trainingDays(availableDays)` layout; `plannedDates()` and `setPiecesOnDate()` ignore dates
  before `startsOn`. Domain field, persistence migration v3 (`week_plans.starts_on`), and a
  backup v2 or optional field.
- Alternatively, `FirstWeek` returns `steadyDays` and the application passes them to the
  first review (`ReviewInput.layoutDays`).

Tests:

- Sunday onboarding → week 2 has 3 spaced days;
- Friday onboarding → first review adherence 2/2 and week 2 on the full layout.

### N5 — minor — fixed in `a5e07eb` — Broken Korean for held goals in the "change" sentence (m2 residue)

`packages/coach/src/reporting/feedback.ts` (`changeSentence` default, `change()` order).

- A goal converted after its template was removed read "다음 주에는 스쿼트 30초 목표로 변경으로
  해요."; an unchanged goal read "…유지로 해요."
- `hold` (not in the order list, index −1) sorted *first*, so it displaced real rule-engine
  changes.

Fix:

- "…를 30초 목표로 바꿔요." and "다음 주에도 …같은 목표로 해요.";
- unknown actions rank last.

Test: `trial3-reporting.test.ts`.

### N6 — MAJOR — fixed in `6cebb4f` — The user's latest edit for next week was ignored

`packages/coach/src/progression/weekly-review.ts`: `userEdit = history.all().find(...)` took the
*first* user version dated next week. A user who raised next week to 14 reps and then lowered
it to 11 was proposed 14 (`expected ['edit-1'] to equal ['edit-2']`). That is a higher goal
than the user chose, which matters on the safety side.

Fix: the user's goal is the version in effect on next week's first day, when the user made it
for that week.

Test: `trial3-progression.test.ts` "N6".

### N7 — minor — open — A paused set is logged with a shifted start

`packages/coach/src/session/workout-runner.ts:310` (`resume` shifts the work phase's
`startedAt`, and `finishSet` logs it).

Repro: plank 2×30 s, pause at 10 s into set 1 (which started at 3000), resume at 70000. The set
is logged as `[63000, 93000]`, although it started at 3000. `SetLog.startedAt` is wrong for
every paused set. It does not affect counts or timing, but any future duration or record
report would be wrong.

FIX: keep the real start in the phase (`setStartedAt`, never shifted) and log that. Shift only
the deadline and the elapsed base.

Test: pause mid-set, then check that `startedAt` equals the original start.

### N8 — observation (minor) — Timed goals under 10 s can never grow

`nextSeconds` caps at `floor(amount × 1.1)`, which equals `amount` for 5–9 s (`SET_PIECE_LIMITS`
allows 5 s). Likewise an aerobic reps goal < 10 gets +1 (> 10 %).

FIX: allow +1 s below 10 s, or set the timed-goal floor at 10 s, and document the integer
rounding exception to the 10 % cap.

### AI package (Phase 5) — judged, no other defect found

- **Privacy.** `PlanningContextBuilder` assembles the payload field by field. It carries goal,
  available weekdays, four adherence ratios, exercise refs, names, modality, muscles,
  rule-engine targets and days, completion, session RPE, the **pain light colour only**, and
  the rule decision and its fixed reason. There are no ids, time zone, pain scores or
  skeleton data; reasons contain no pain numbers.
  - Residual risk: a user-named custom exercise is free text. The spec allows exercise names.
  - OpenAI sends `store: false`; OpenRouter sends `data_collection: 'deny'`.
- **Sanitizer.** Placements use only the rule engine's SetPiece ids, and no exercise goes on
  more days than the rule engine planned. Red-light exercises are never placed (even if the
  rule plan kept one). Extra fields are ignored and text is cleaned. Available days are now
  enforced on refill too (N3).
- **Fallback.** `AiPlanningService.plan` wraps everything in try/catch. A context error, LLM
  error, rejected answer or exception returns the rule plan and template feedback with
  `source: 'rules'`.
- **Anthropic SDK.** I checked against the claude-api skill:
  - beta Messages with `betas: ['server-side-fallback-2026-07-01']` and `fallbacks: 'default'`
    (the scalar form needs that beta);
  - `output_config: { effort: 'medium', format: { type: 'json_schema', schema } }`;
  - no `thinking` field (it cannot be disabled on Opus 5.5), no sampling parameters, no
    prefill, non-streaming `max_tokens` 16 000, SDK retries only;
  - `stop_reason === 'refusal'` is checked before `content` is read, and `max_tokens`
    truncation is rejected;
  - the text block is found with `find(type === 'text')`, which also skips `fallback` blocks;
  - errors are classified through typed SDK classes, most specific first, and the key never
    appears in an error.

  Correct.

## 5. What I could not verify

- Anything on a device: native pose, Live Activity countdown, lock-screen audio,
  notifications firing after process death, real camera noise. All motion evidence is
  synthetic (`@yo/motion/testing`).
- The application layer (`packages/application`, the other agent's worktree), which I was
  told not to read or edit. Several guarantees depend on it:
  - re-planning notifications after every command;
  - setting `Session.minimal`;
  - asking "어느 운동이 아팠나요?";
  - building the restart week from `restart.excluded`;
  - re-laying a plan when `availableDays` change (N3 note);
  - never counting with an uncalibrated starter (`MotionTemplate.isStarter`).
- Real provider calls. Anthropic, OpenAI, Gemini and OpenRouter were judged from code and
  recorded-fixture tests only; no network call was made.
- I did not re-run the trial #1 motion carry-overs beyond the starter matrix above.
