# ADR 0006 — `restSide` on motion templates

- Status: accepted (extends the spec's MotionTemplate)
- Context: The spec counts a rep when the signal returns below the low threshold. That
  fits step-ups (hip height rests low) but not squats measured by knee angle (rest is a
  straight knee, i.e. high).
- Decision: templates carry `restSide: 'low' | 'high'`; a rep is counted on return to
  the rest side after crossing the far threshold. Enrollment infers it from the start and
  end of the reference clip.
