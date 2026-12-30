# ADR 0011 — Exercise specs, a generated motion database and an uncertainty-aware matcher

- Status: accepted (design); implementation starts with the experiment in
  `experiments/pose-feasibility`
- Context: camera coaching must work for every exercise, not for the nine whose limits
  were typed by hand. No public dataset covers home exercises with correct and incorrect
  repetitions under terms this project can use. Phone pose models are off by about 9–13°
  at the hip and knee, and that error is mostly bias: it repeats in every repetition, so
  averaging does not remove it. Learned quality judges do poorly on unseen exercises, and
  vision-language coaches invent faults in 74–97 % of cases (`docs/research`).
- Decision: two independent designs (data first, live engine first) were written and then
  reviewed against each other. The result:
    1. An exercise is **data** (`ExerciseSpec` → `MotionPack`), produced by a deterministic
       generator on a 33-DoF rig and by automatic gates. The engine has no per-exercise code.
    2. Every number carries an **evidence tier**. Only measured numbers may support an
       absolute correction; assumed numbers never support one.
    3. The live engine is a **comparator, not a learned judge**. Each joint is `ok`, `off`
       or `unseen`; `unseen` is never counted as good. Bias and noise are kept apart, and at
       most three declared faults per exercise are judged.
    4. Only angles one camera can measure are judged live. A full rig fit on the phone was
       rejected: published fitting improved angles only from 12.3° to 10.6°.
    5. "120 Hz" is a **compute and determinism gate** on a capture-time grid (one step
       p99 ≤ 2 ms, identical decisions under any batching), not a sensing rate.
    6. The app learns only body proportions, a bounded personal range and habits. Half of
       the non-safety cues are delayed by two repetitions at random, which is the only way
       to tell coaching from natural recovery.
- Rejected: collecting recordings (no usable licence, no coverage); a learned matcher;
  counting a fault at "2σ" with one mixed error term (it would accuse a user at the edge of
  the band in every repetition); withholding cues entirely; judging knee valgus, lumbar
  rounding or limb rotation.
- Consequences: three new packages (`rig`, `motion-db`, `motion-lab`) and new rules in
  `scripts/check-architecture.mjs`. Many exercises will first ship with counting only. If
  the first experiment fails in both modes, the form part of the database is not built.
