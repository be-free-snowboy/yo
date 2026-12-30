# Maestro flows

UI flows for Yo on a simulator or emulator. They drive the app through its `testID`s
and accessibility labels.

```sh
# once: build and install the development build (native pose module included)
pnpm --filter @yo/mobile exec expo run:ios        # or expo run:android
# keep Metro running for the development build
pnpm --filter @yo/mobile exec expo start --dev-client
# in another shell
maestro test app/mobile/.maestro
```

| Flow                 | What it proves                                                      |
| -------------------- | ------------------------------------------------------------------- |
| `onboarding.yaml`    | Spec flow 1: five questions → today's plan                          |
| `rehab-notice.yaml`  | Rehabilitation waits for the "not medical advice" notice (P3)       |
| `first-workout.yaml` | Spec flow 3 without a camera: tap counting, timers, summary, report |
| `settings-days.yaml` | Available days change after onboarding (trial #4, H1)               |
| `backup.yaml`        | Export starts from 설정 → 백업                                      |

`_launch.yaml` and `_onboard.yaml` are excluded from direct runs. Each flow starts
with fresh Yo data.

Camera counting is not driven here: it needs a person in front of the camera. The
device checklist in `docs/` covers it.

Run these flows locally. The repository's CI has no simulator.
