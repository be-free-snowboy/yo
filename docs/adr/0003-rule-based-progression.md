# ADR 0003 — Explainable rule-based progression, regression for trends only

- Status: accepted
- Context: One user produces 2–3 data points per exercise per week; non-linear models
  would overfit and could not explain their suggestions.
- Decision: an ordered rule chain (pain, consistency, deload, underperformance, hold,
  rep cap, increase, default) with a single editable policy; Theil–Sen trend and
  plateau detection; AI may arrange days and write feedback but never exceeds the rule
  engine's targets.
- Consequences: every target change has a one-line reason; revisit models after ≥ 12
  weeks of data (phase 3 of the product).
