# Trial #2 — checkpoint p3–p4 (coach engine · progression · reporting) — Chief Justice verdict

Judged commit: `e832d47` (branch `feat/yo-mvp`, working tree clean). Anchor: Yo Architecture §0 —
"a coach that keeps leading you, without a gym"; P1 zero friction, P2 adapt to today's body,
P3 never get hurt; invariants 1–6. Spec: `docs/product/mvp-spec.md` (타이머, 음성, 통증 신호등,
컨디션 체크, 최소 버전 세션, 실행 계획, 점진적 과부하, 리포트, 처음 시작).

## 1. Verdict

| Scope                                         | Verdict |
| --------------------------------------------- | ------- |
| Phase 3 — workout engine, voice, wellbeing, first week | **FAIL** (M1, M2, M7, M9, M10) |
| Phase 4 — progression and reporting           | **FAIL** (B1, M3–M6, M8, M11) |
| Trial #1 carry-over                           | **mostly fixed**. Not fixed: m5. Partly fixed: M5, M6, M4 (caveat), m6, m8 |
| **Overall**                                   | **FAIL**: 1 Blocker, 11 Major, 11 minor |

The code is clean, pure, well-typed and deterministic. All five quality commands pass and
there are 341 green tests. The motion fixes from trial #1 hold up under fresh reproductions
I wrote myself. The product logic of Phase 4 does not yet do what the spec asks:

- the weekly review **crashes** on the pain path (B1);
- the coach **cuts goals for users who exceed every set** but miss a planned day (M3);
- it **raises goals after weak or painful weeks** (M4, M5);
- it **grows timed and aerobic goals past the spec's caps** (M6);
- it **can stop leading the user entirely** after one painful session (M8).

In Phase 3:

- the runner does not catch up before a command, so sets that elapsed during a suspension are
  lost (M1);
- only one phase-end notification is ever scheduled (M2);
- the pain light ignores the next-morning baseline (M7);
- onboarding mid-week is punished in the first review (M9);
- a user who owns a step box and a chair never gets step-ups (M10).

Several of these are enshrined by the builder's own tests. Examples: `progression.test.ts`
asserts 40 s → 45 s (+12.5 %) as "5–10 %", and asserts that a user edit beats a red light.

## 2. Commands run (judge, `/home/claude/yo`)

| Command | Result |
| --- | --- |
| `npx vitest run` | 31 files, **341/341 passed** (4.5 s) |
| `npx oxlint .` | exit 0, no diagnostics |
| `node scripts/check-architecture.mjs` | `architecture rules hold ✓` |
| `npx tsc --noEmit -p tsconfig.json` in `packages/coach`, `packages/domain` (also motion, persistence, application) | all exit 0 |
| `npx vitest run --coverage --coverage.include='packages/coach/src/**/*.ts' packages/coach` (report written to /tmp) | coach: 96.7 % statements, **89.97 % branches**, 99.1 % functions |
| Reproductions: `npx vitest run --config /tmp/trial2/vitest.config.mts --disableConsoleIntercept /tmp/trial2/*.test.ts` | Throw-away tests outside the repo (`runner`, `progression`, `wellbeing`, `reporting`, `feedback`, `firstweek`, `domain`, `motion`, `motion2`, `motion3`). Outputs are quoted below. |

`git status` was clean before and after. The only file this trial writes is this verdict.

## 3. Findings

Format: id · severity · location · what is wrong · evidence · FIX.

### BLOCKER

**B1 — The weekly review throws (not a `Result`) when a pain-red exercise's easier variant already has goal history.**
`progression/weekly-review.ts:183-217` together with `variantGoal` at `:366-382`.

What happens:

1. `variantGoal` returns the variant's **existing** version (`current`) unchanged.
2. The caller compares `next !== current`, but there `current` is the *original* exercise's goal,
   so the check is always true.
3. The existing version is pushed into `newGoals` and re-appended to its history.
4. `GoalHistory` throws `InvariantViolation: … two versions with revision 1`.

This is the library's own progression path. sit-to-stand → (`switchHarder`) → squat; then knee
pain makes squat red, and its easier variant sit-to-stand already has history. In that case the
rehab user gets no next-week plan at all, and on the safety path. Even if the exception were
caught, `newGoals` would ask persistence to insert an existing row
(`UNIQUE(exercise_id, revision)`).

Evidence: `/tmp/trial2/progression.test.ts` R7, with squat 3×10 (red) and a sit-to-stand
history (rev 1):

```
R7 threw InvariantViolation: GoalHistory has two versions with revision 1
```

FIX:

1. `variantGoal` returns `{ piece, isNew }`. Push to `newGoals` and append to history only when
   `isNew`.
2. When a revision is needed, take its number from the variant history (`history.nextRevision()`,
   see M11).
3. Wrap `compose` so that no domain exception escapes. Convert to `Result.err` with a stable code.
4. Tests: red → easier variant with existing history; harder variant with existing history; a
   variant whose last goal is incompatible.

### MAJOR

**M1 — Runner commands do not apply elapsed transitions first. Suspension then corrupts the workout (invariant 6, spec "이미 지난 세트는 자동으로 기록됩니다").**
`session/workout-runner.ts:391-481`: `completeSet`, `skip`, `pause`, `resume` and `end` act on
whatever state was last computed.

Evidence (`/tmp/trial2/runner.test.ts`), plank 3×30 s with 20 s rests, app suspended until 10 min:

```
end(600000)            → completedSets 0  (3 sets elapsed, none logged)
pause(600000); resume  → the whole workout replays after resume; sets get fake timestamps (finished.at 193000 < pause time)
skip(200000) on a rest that ended at 53000 → set 2 starts at 200000 instead of having run 53000–83000
```

The first touch after unlocking is likely a long-press (pause) or "끝내기". The engine must not
depend on the UI remembering to call `advance` first.

FIX:

- Every public command begins with `const caught = this.advance(now)` and returns
  `[...caught, ...ownEvents]`. If the catch-up finished the workout, return `invalid` for
  pause/skip/completeSet, and the `finished` events for `end`.
- Tests: each command at 10 min after `start` on a timer program gives 3 logged sets with
  wall-clock `endedAt` (33 000, 83 000, 133 000).

**M2 — `PhaseEndSchedule` pre-schedules only the current phase. With the process gone, the user hears one alert and then nothing.**
`session/lock-screen.ts:85-123`.

The spec says "세트가 끝나는 시각에 로컬 알림을 미리 예약해, 앱이 멈춰도 소리와 진동으로 알립니다".
Architecture §4 says it "lists phase-end instants". The test is titled "pre-schedules one
notification at the end of **every** timed phase" but asserts only the current one. The last
set's alert also says "휴식을 시작하세요." although the workout ends.

Evidence:

```
notifications [{"id":"yo.phase-end","at":33000,"title":"플랭크 1세트 완료","body":"휴식을 시작하세요."}]
last set notification [{"at":133000,"title":"플랭크 3세트 완료","body":"휴식을 시작하세요."}]
```

FIX:

- `plan()` returns every deadline of the contiguous timed chain: prepare/work/rest up to the
  next camera/manual set, or to the finish.
- Give each a unique id (`yo.phase-end.<item>.<set>.<kind>`).
- The final work end reads "오늘 운동 끝"; a work end followed by rest 0 names the next exercise.
- Re-plan after pause, resume and skip (cancel by id prefix).
- Test: a 3×30 s plank gives 6 notifications with the right times and texts; after pause, none.

**M3 — "Completion" mixes up missed days with too-hard goals: users who beat every set get cut, and a skipped week counts as an under-target week.**
`progression/exercise-week.ts:58-73` (completion over all *planned* sets) and `rules.ts:179-208`.

The spec's 주간 일관성 says that only adherence **< 60 %** blocks increases. Yet a user who trains
3 of 4 planned days, beating every set, is cut after two weeks with "목표가 너무 높았어요". At
80 % adherence they hold forever (`HoldRule` 80–99 %), and `IncreaseRule` needs `allMet`, meaning
all planned sets. So in practice the consistency threshold is 100 %. A skipped week (completion
0) also arms `UnderperformRule` for the next week, against "a skipped week is never a cut".
Weeks of minimum sessions (1 set) are likewise read as "goal too high".

Evidence (`progression.test.ts` R1, R2):

```
R1 adherence 0.75 (all sets 12/10, RPE 6, two weeks) → {"ruleId":"underperform","action":"decrease","reason":"목표가 너무 높았어요.","change":{"target":{"reps":9}}}
R2 previous week skipped, this week 10,10,10 / 10,10,10 / 10 → underperform, decrease to 9
```

FIX:

- Measure goal difficulty only on days the exercise was trained. Define
  `completion = Σ min(a/goal,1) over (goal.sets × trainedPlannedDays)` and `allMet` likewise.
  Missed days belong to `ConsistencyGateRule` and the schedule suggestion.
- `UnderperformRule` requires `previousMetrics.performedSets > 0`, and the previous week not
  gated by consistency.
- Amend Architecture §6 ("Completion = … over the *planned* sets") in the same change.
- Tests: R1 → increase; R2 → hold; 4/5 days all met → increase; 2 trained days at 70 % twice →
  cut.

**M4 — Progression judges sets against *today's dose*, not the goal: readiness-reduced and minimum sessions produce increases the user never earned (P2/P3).**
The runner logs `target = dose` (`workout-runner.ts:564`). `WeekMetrics` compares
`achieved` with `log.target` (`exercise-week.ts:61-86`). Nothing in progression looks at
`Session.minimal` or at readiness adjustments.

Evidence (R6): goal squat 1×10 on a `poor` day gives a dose of 1×8. The user does 9 on both days:

```
R6 logged target 8 achieved 9 goal 10
R6 decision {"ruleId":"increase","action":"increase","reason":"1세트 모두 여유 있게 달성했어요.","change":{"target":{"reps":11}}}
```

The same happens for minimum sessions of single-set goals.

FIX:

- `WeekMetrics` compares with the goal in effect, resolved through `log.setPieceId`.
- Sets from adjusted doses (minimal or readiness-adjusted) count for adherence and rings, but
  never as evidence for `increase`, `addSet` or `switchHarder`.
- Persist the fact: `SetLog.dose?: {target, sets}`, or `Session.adjusted: 'readiness' | 'minimal'`.
  This needs a domain field, a persistence migration and a backup migrator version.
- Tests: R6 → hold; a minimal week → hold, never decrease (with M3).

**M5 — Unsafe increases under pain or exhaustion: the recovery-week return ignores yellow and RPE 9, and a user's own edit overrides a red light (P3).**
- `rules.ts:133-150`: `DeloadReturnRule` sits before `HoldRule` and checks only completion.
- `weekly-review.ts:130-157`: `userEdit` short-circuits the entire rule chain, including
  `PainRedRule`.

Evidence (R3, R4):

```
R3 {"light":"yellow"} → restore 2×13 → 3×13 (+50 % volume)
R3 {"rpe":9}          → restore 2×13 → 3×13
R4 user raised next week to 14 reps, session red → ruleId "user-edit", plan keeps st-user (14 reps)
```

The repo's own test asserts that a user edit survives a red session (`progression.test.ts`
"…respects user edits").

FIX:

- `DeloadReturnRule` restores only when `light !== 'yellow' && light !== 'red' && rpe < hardRpe`.
  Otherwise it holds the recovery goal, with reason "회복 주간을 한 주 더 해요".
- Evaluate `PainRedRule` before the user-edit short-circuit. Red removes or eases even an edited
  goal: the diff shows the user's edit as superseded, with the red reason.
- With yellow and a user edit that raises volume, keep the current goal and say why.
- Tests for R3, R4 and yellow + user increase.

**M6 — Increments exceed the spec's caps: timed goals grow 11–20 % a week, and aerobic exercises gain +33 % through an added set.**
- `rules.ts:311-325`: `Math.round(… / timeRounding) * timeRounding` rounds *up* past the
  +10 % ceiling (spec "시간 목표는 +5~10%"). The small step returns 31 s and 41 s, so rounding to
  5 s is not achieved either.
- `RepCapRule` (`:236-257`) adds a set without the aerobic cap (spec "유산소 운동은 … 주당 10% 이내").

Evidence (R5, R9):

```
R5 25s → 30s (+20.0%)  30s → 35s (+16.7%)  35s → 40s (+14.3%)  40s → 45s (+12.5%)  45s → 50s (+11.1%)
R9 step-up 3×40 (aerobic) all met → addSet 4×40 (+33 % volume)
```

The existing test (`progression.test.ts` "grows timed goals 5–10 %") asserts 40 → 45.

FIX:

- `next = clamp(roundToStep(amount × (1+step)), amount+1, floor(amount × (1+timeStepBig)))`,
  where the rounding goes *down* (floor) and is used only when the result stays within the band.
  Otherwise use `ceil(amount × (1+step))`.
- For `modality === 'aerobic'`, `RepCapRule` keeps weekly volume ≤ +10 %. For example, add a set
  and lower the amount to `floor(1.1 × sets × amount / (sets+1))`, or hold.
- Table tests for 20–60 s at both RPE levels and for the aerobic add-set.

**M7 — The pain traffic light ignores "back to baseline next morning", and the baseline makes pain up to 5 green (P3).**
`wellbeing/pain-traffic-light.ts:111-141`. Architecture §5 says "pain after ≤ 2 **and back to
baseline next morning** → green; 3–5, **or not back to baseline** → yellow".

Evidence (`/tmp/trial2/wellbeing.test.ts`):

```
after 1 morning 2 baseline 0 → green      (should be yellow)
after 2 morning 2 baseline 0 → green      (should be yellow)
after 5 morning 5 baseline 5 → green      (pain 5 after exercise allows increases)
```

FIX:

- green ⇔ `after ≤ greenMax` and (`nextMorning` unknown, or `nextMorning ≤ baseline`).
- yellow ⇔ worst in (greenMax, yellowMax], or `nextMorning > baseline`.
- red as today.
- `baseline` only relaxes the *morning* comparison. It never raises `greenMax`.
- Table tests for each row above.

**M8 — One red session removes every exercise in it, with no way back. The proposed plan can be empty, so the coach stops leading.**
`weekly-review.ts:160-170` and `:299-338`. The light is per session, so every exercise in that
session is red. `remove` drops the goal from the proposed plan, and a removed exercise is never
reconsidered (only planned goals are reviewed).

The spec says "빨강이면 다음 주 제안에서 **해당 운동을** 빼고": next week, that exercise. The
builder lists the per-session attribution as open item 1 but not its consequence.

Evidence (R8):

```
R8 [ '스텝업:remove', '버드독:remove' ] plan ids []
```

FIX:

- (a) Record the light per exercise performed, or ask which exercise hurt when it is red. The
  three taps stay session-level, and the red follow-up asks "어느 운동이 아팠나요?".
- (b) A removed exercise becomes `paused`. The next review after a green or unanswered week
  re-proposes it at the recovery level (or its easier variant), with a reason and the "전문가
  상담" notice.
- (c) Never propose an empty week. Fall back to exercises that load none of the painful areas,
  or to the minimum session, and flag it in the diff.
- Tests.

**M9 — The first week ignores the onboarding day. A user who starts on a Friday is told to cut to one day a week.**
`planning/first-week-planner.ts:125-204` (no start date; training days span the whole week) and
`weekly-review.ts:272-288`.

Evidence (`/tmp/trial2/firstweek.test.ts`): weekStart Monday 12-14, onboarding and the full
workout on Friday 12-18:

```
adherence {"plannedDays":3,"trainedDays":1,"ratio":0.333}
suggestion "주 3일 대신 1일로 줄일까요?" ; every goal → consistency-gate
feedback "이번 주는 계획한 3일 중 1일 운동했고 …"
```

FIX:

- `plan(profile, weekStart, ids, { startDate })` schedules only days on or after `startDate`,
  re-spacing them, and uses `profile.weekStartsOn` to compute `weekStart`.
- The `WeekPlan` carries `startsOn`, or days before it stay empty, so adherence counts only
  dates on or after it.
- Test: onboarding on Friday → plan Fri (+ Sat/Sun if available); review → adherence 1/1, no
  suggestion.

**M10 — A user who owns a step box and a chair never gets step-ups (the spec's headline workout).**
`first-week-planner.ts:207-236`.

The "legs" slot ties sit-to-stand and step-up on rank and level, and alphabetical order picks
sit-to-stand. Step-up's primary muscles (quads, glutes) never match the "stepping" slot
(hipFlexors, calves), so calf-raise takes it. The spec's MVP criterion is "스텝박스 횟수를 자동으로
세고"; onboarding asks for equipment precisely so it can be used.

Evidence: rehab with `stepBox, mat, chair, wall` gives

```
['의자 앉았다 일어서기','글루트 브리지','버드독','벽 푸시업','카프 레이즈']
```

The same happens for fitness.

FIX:

- Rank equipment the user selected above equipment-free alternatives in the same slot (a
  stepBox-owner gets step-up).
- Define the "stepping" slot by movement pattern (`step-up`, `march`) rather than by muscles.
- Test: every equipment item chosen at onboarding is used by at least one exercise when a
  matching safe entry exists.

**M11 — Trial #1 M5 is only partly fixed: `revise` derives `revision` from its parent, not from the history, so branches collide.**
`domain/src/catalog/set-piece.ts:197` (`revision: this.revision + 1`); `GoalHistory.nextRevision()`
exists but nothing uses it.

Evidence (`/tmp/trial2/domain.test.ts`): history v1 (rev 1) and v2 for next week (rev 2). A
mid-week user edit of the current goal gives:

```
edit revision 2 nextRevision 3
append threw InvariantViolation: GoalHistory has two versions with revision 2
```

Persistence would reject it too (`UNIQUE(exercise_id, revision)`). B1 is one instance of this
family.

FIX:

- Make the history the only producer of versions: `GoalHistory.revise(base, nextId, changes,
  meta, exercise)` stamps `nextRevision()` and validates `supersedes`, or `revise` takes a
  required `revision`.
- The composer uses it, and so must the application in Phase 6.
- `GoalHistory` validates the `supersedes` chain (trial #1 asked for it).
- Test: branch edit after a future version → rev 3.

### MINOR

| id | location | problem → FIX |
| --- | --- | --- |
| m1 | `reporting/calendar.ts:176-187` | The week ring goes to the wrong row when plan alignment ≠ `weekStartsOn`. With Sunday start and Monday plans, the row of 12-06 (all three workouts) has no ring and the empty row 12-13 shows "3/3". With an archived and an active plan in the same week, whichever comes first wins (0.4 instead of 1.0). → Compute row rings from the plan(s) overlapping the row (or from the row's day rings), and prefer `active` over `archived`. Add tests for both. |
| m2 | `reporting/feedback.ts:324-343, 349-366`; `rules.ts:308` | Broken or misleading Korean. "다음 주에는 의자 앉았다 일어서기 스쿼트로 변경으로 올려요." (switch). After an easier-variant swap, "스쿼트는 통증 때문에 쉬어 가요" although the exercise is replaced, not rested. "1세트 모두 여유 있게…". → Give switch and stop actions their own sentence templates ("…를 스쿼트로 바꿔요", "…는 통증 때문에 의자 앉았다 일어서기로 가볍게 해요"), and skip "모두" for 1 set. Snapshot-test every action. |
| m3 | `voice/voice-cue-planner.ts:220-232`; `voice/cue-catalog.ts:194-220` | "플랭크, 준비." and the high-priority "3" are scheduled at the same instant (t=0), so the countdown preempts the prepare cue. The manifest lacks `rep.N` for N > `maxReps` (`rep.51` missing), `left.N` for a non-default `secondsLeft`, and the finish clips grow quadratically. → Start the countdown at `max(endsAt−3000, startedAt+prepareCueMs)` or drop "3" when it collides. Build the manifest from the options. Compose "목표 N개 중 M개 완료" from number clips. |
| m4 | `wellbeing/readiness.ts:204-235` | `caution` removes a set from aerobic, isometric and mobility items too. Architecture §5 says strength items only. → Filter by `exercise.modality === 'strength'`, or amend the architecture. Test. |
| m5 | `progression/goal-trend.ts:139-144`; `rules.ts:161-173` | A `restore` counts as an increase, so the next recovery week comes after only 2 real increases. A 2-set goal deloads to 1 set (−50 %, spec −30–40 %). → Exclude a restore (volume equal to the pre-deload peak) from the streak. Clamp the deload to [0.6, 0.7] of volume, or change the amount instead. |
| m6 | `progression/exercise-week.ts:74-86` | An extra bonus set below target makes `allMet` false and blocks a deserved increase. → Judge `allMet`/`minSurplus` on the best `plannedSets` sets, as completion already does. |
| m7 | `wellbeing/minimum-session.ts:61-62` | If nothing fits, it silently returns the first item at 30 % even when that exceeds 5 minutes (e.g. a 600 s march). → Cap the time target so the estimate stays ≤ budget, and test it. |
| m8 | `motion` starter (trial #1 B2/M4 caveat) | The uncalibrated step-up starter counts noise at rest and never idle-stops at σ ≥ 0.006 with a 0.45 m torso (any box). Example: box 0.2, σ 0.006 → 6-,6-,5-; σ 0.01 → 10,9,9 counted for 6 reps. On a 10 cm box at σ 0.008, `StarterCalibrator` fails 1/3 (`no_repetition`) and under-counts 4/6. Calibrated templates are fine everywhere else. → Use the starter only inside the trial, never to count a workout. Add the torso × noise matrix (with `fromTrial`) to `robustness.int.test.ts`. |
| m9 | `domain/src/plan/week-plan.ts:136-141` (trial #1 m5, **not fixed**) | `replaceSetPiece('a','b')` on a day with `[a, b]` gives `['b','b']`, and the arrays are not frozen (`Object.isFrozen` false). The fix record claims "validated". → Route through `WeekPlan.create` (dedupe and freeze). Test. |
| m10 | `domain/src/catalog/exercise.ts:216` and `weekly-review.ts:194-205` (trial #1 M6, half) | The domain service that turns the current reps goal into a time goal when a template is removed is missing ("must be converted by the caller"). An exercise left with an incompatible current goal makes any `change` decision return `Err` for the **whole** review. → Add the service and test it. The composer should hold or convert per exercise instead of failing the whole review. |
| m11 | `scripts/check-architecture.mjs:98-105` (trial #1 m8, half) | Test files are still exempt from the dependency rule. → Allow tests only their package's own dependencies plus `@yo/*/testing`. |

## 4. Trial #1 carry-over

| Item | Status | Evidence |
| --- | --- | --- |
| B1 baseline poisoning | **verified fixed** | `robustness.int.test.ts:40-92`. Judge repro at σ 0.004, seeds 1–3: holdTop 6 s → 20/20 idle-stop; walk-in camera shifts → 19/20; absent 2 s → 20; slow 4 s tempo → 15/15; partial reps → 10/10. A walk-in test is still missing from the repo suite (asked in trial #1). |
| B2 starter for 10–25 cm boxes | **fixed** (caveat m8) | `StarterCalibrator.fromTrial`, `TrialAdvisor` → `recalibrated` (`robustness.int.test.ts:94-173`). With calibration, 15–20 cm boxes count 6/6 and stop at σ ≤ 0.008 for torsos 0.45 and 0.52 m. |
| M1 doc contradiction | **fixed** | Architecture §3 rewritten; ADR 0008. |
| M2 NaN poisoning | **fixed** | `robustness.int.test.ts:175-205`. |
| M3 fallback double count | **fixed** | `tap()` adds no corrections; `countedBy: 'manual'` (`:208-231`). |
| M4 idle stop under noise | **partly fixed** | σ 0.002–0.008 pass on the default body only. Other bodies fail uncalibrated (m8). |
| M5 same-day order | **partly fixed** | (validFrom, revision) sort and duplicate detection exist. `revise` still branches revisions (M11, B1). |
| M6 historical reps goals | **partly fixed** | `restore` accepts history (`catalog.test.ts:338`). The conversion service is missing (m10). |
| M7 zero-frame camera | **fixed** | `tick()` detection (`:233-240`). |
| M8 gate per set | **fixed** | injected monitor (`:242-258`). |
| M9 noise enrollment | **fixed** | still clips σ 0.003–0.01 rejected (`:283-296`). |
| M10 pre-start leak | **fixed** | Judge repro with target 5 and `startOnFirstRep:false` → achieved 5, stop `target`. |
| m1 `Object.hasOwn` | **fixed** | `signal-spec.ts:38` |
| m2 countdown grace | **fixed** | `countdownGraceMs: 300`, test `quality-activity.test.ts:95` |
| m3 stale timestamps | **fixed** | `one-euro-filter.ts:45`, test `pose-signals.test.ts:196` |
| m4 registry and injection | **fixed** | `register()`, injectable normalizer (`rep-counting-session.ts:140`) |
| m5 `replaceSetPiece` | **not fixed** | m9 |
| m6 template frames | **partly fixed** | Copied on create (`motion-template.ts:99`), but still exposed as a mutable `Float32Array` and not documented. |
| m7 input validation | **fixed** | `weekStartsOn` parsed, `avgHz` finite, duplicate set logs rejected |
| m8 checker | **partly fixed** | `performance.now`, `crypto` and `globalThis` added; tests still exempt (m11) |
| m9 repository docs | **fixed** | `persistence/README.md:88` |

## 5. Self-judgment claims I could not confirm

- **"coach coverage ≈ 98 % statements / 95 % branches"**: measured 96.7 % / **89.97 %**.
- **"Weekly rule table … each row: pass"**: the time row exceeds +10 % (M6); the 80 % row cuts
  users for missed days (M3); the red row is overridden by user edits (M5).
- **"Consistency < 60 % → no increase"**: in practice anything below 100 % blocks increases and
  60–79 % cuts (M3).
- **"Deload after 3 increase weeks; return afterwards: pass"**: the return ignores pain and RPE
  (M5), and a restore counts as an increase (m5).
- **"Pain traffic light … baseline-aware: pass"**: the baseline-aware rule contradicts
  Architecture §5 (M7).
- **"Pre-schedules … every timed phase" / "phase-end local notification: pass"**: only the
  current phase is scheduled (M2).
- **"Elapsed sets auto-logged after suspension: pass"**: only through `advance()`. `end`,
  `pause` and `skip` lose or replay them (M1).
- **"First week … 2–3 spaced days: pass"**: true, but blind to the onboarding day (M9) and to
  the step box (M10).
- **"Weekly review: … nothing saved before acceptance: pass"**: `newGoals` can contain an
  existing version, and compose can throw (B1).
- **"Trial #1 m1–m8 fixed (`replaceSetPiece` validated …)"**: m5 not fixed (m9), m6 and m8
  partial.
- Open item 1 ("a red light stops every exercise of that session — this is the spec's model"):
  the spec says "해당 운동". The consequence, an empty plan with no way back, is M8 and was not
  disclosed.

## 6. Re-judgment checklist for trial #3

- Turn every repro above into a permanent test.
- Rerun the five commands.
- The judge will rerun:
  - runner: suspension then `end`, `pause` and `skip`;
  - the notification chain;
  - progression R1–R9;
  - the pain table;
  - onboarding on Friday and the equipment pick;
  - Sunday-start calendar;
  - feedback sentences for every action;
  - the branch revision;
  - the starter noise matrix.
