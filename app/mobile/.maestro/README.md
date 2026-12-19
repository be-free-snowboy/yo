# Maestro flows

UI flows for a **development build** of Yo on a simulator, emulator or phone. They drive
the app through the `testID`s and accessibility labels the screens already expose.

```sh
# once: build and install the development build (native pose module included)
pnpm --filter @yo/mobile exec expo run:ios        # or expo run:android
# then
maestro test app/mobile/.maestro
```

| Flow                 | What it proves                                                      |
| -------------------- | ------------------------------------------------------------------- |
| `onboarding.yaml`    | Spec flow 1: five questions → today's plan                          |
| `rehab-notice.yaml`  | Rehabilitation waits for the "not medical advice" notice (P3)       |
| `first-workout.yaml` | Spec flow 3 without a camera: tap counting, timers, summary, report |
| `settings-days.yaml` | Available days change after onboarding (trial #4, H1)               |
| `backup.yaml`        | Export starts from 설정 → 백업                                      |

`_onboard.yaml` is a subflow (tag `subflow`, excluded from direct runs).

Camera counting is not driven here: it needs a person in front of the camera. The
device checklist in `docs/` covers it.

These flows have not been run yet: this repository's CI has no simulator. Run them on
the first development build and fix any selector that does not match.
