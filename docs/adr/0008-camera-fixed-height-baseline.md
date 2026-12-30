# ADR 0008 — Height signals use a camera-fixed frame and a self-healing rest baseline

- Status: accepted (Chief Justice trial #1, findings B1 and M1)
- Context: Step-up counting watches the hips rise. The normalization origin is the hip
  midpoint, so hip height must be measured in another frame. Measuring relative to the
  ankles fails (both feet stand on the box at the top). Measuring relative to the image
  works because the phone stands still during a set, but the rest level then depends on
  where the user and phone are — and the first frames of a set are often not at rest
  (user on the box, walking in, adjusting the phone).
- Decision: height = elevation of the joints above the image bottom in torso lengths;
  thresholds are rises above a rest baseline. The set tracker calibrates the baseline
  from the ready pose (re-calibrating on every ready pose) or from the most recent still
  window; without either, from the rest-side quantile of ~3 s of history. The baseline
  follows slow drift only while settled at rest and self-heals to the p10 (rest low) /
  p90 (rest high) of the last ~4 s when it is more than one threshold gap away.
- Consequences: counting survives a wrong start and a phone that slips; a user who
  stands on the box for longer than ~4 s re-anchors the baseline there, and it heals
  back as soon as they step down. Moving the phone _up_ mid-set costs a few reps until
  old samples leave the window (documented, tested to ≥ 17 / 20).
