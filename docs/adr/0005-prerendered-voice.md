# ADR 0005 — Pre-rendered voice clips instead of live speech synthesis

- Status: accepted
- Context: AVSpeechSynthesizer is reported to stop while the iPhone is locked (Apple
  forum 849627); voice guidance must continue with the screen off.
- Decision: cues resolve to pre-rendered clip ids (numbers 1–50, phrases, per-exercise
  names synthesized at registration) played with expo-audio background playback.
