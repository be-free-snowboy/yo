# ADR 0007 — Achievement ring averages performed sets

- Status: accepted (clarifies the spec)
- Context: "세트별 (달성치 ÷ 목표치)의 평균" is ambiguous about skipped sets. Counting skipped
  sets as 0 would make the green ring duplicate the red (volume) ring.
- Decision: the achievement ring averages `min(achieved/target, 1)` over performed sets;
  skipped sets are already reflected by the volume ring. A week with no performed sets
  has achievement 0.
