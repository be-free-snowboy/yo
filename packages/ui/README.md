# @yo/ui

Yo's design system: React Native components modelled on **Apple Fitness**, used by
`app/mobile` as a shared component library (YO_ARCHITECTURE.md §1.1, §10).

- **No business logic.** Components take plain data (numbers, ISO date strings,
  colours) and report intent through callbacks. Pain thresholds, ring maths over
  sessions, progression rules etc. live in `@yo/coach`; the app maps their output
  into props.
- **No `@yo/*` dependencies.** Only `react`, `react-native`,
  `react-native-reanimated`, `react-native-worklets` and `react-native-svg` (peers).
  Enforced by `scripts/check-architecture.mjs`.
- **Readable from 2–3 m (P1).** Workout components use huge rounded tabular numerals,
  rings and phase colours, and every workout control is at least 64 pt.

## Install / wiring

The package is consumed from source (`exports` → `./src/index.ts` under the
`@yo/source`, `react-native` and `default` conditions); Metro transforms it with the
app's `babel-preset-expo`, which adds the Worklets Babel plugin automatically.

```tsx
import { HapticsProvider, ThemeProvider, type HapticsPort } from '@yo/ui'
import * as Haptics from 'expo-haptics'

const expoHaptics: HapticsPort = {
    selection: () => Haptics.selectionAsync(),
    impact: (style) =>
        Haptics.impactAsync(
            {
                light: Haptics.ImpactFeedbackStyle.Light,
                medium: Haptics.ImpactFeedbackStyle.Medium,
                heavy: Haptics.ImpactFeedbackStyle.Heavy,
                soft: Haptics.ImpactFeedbackStyle.Soft,
                rigid: Haptics.ImpactFeedbackStyle.Rigid,
            }[style]
        ),
    notify: (type) =>
        Haptics.notificationAsync(
            {
                success: Haptics.NotificationFeedbackType.Success,
                warning: Haptics.NotificationFeedbackType.Warning,
                error: Haptics.NotificationFeedbackType.Error,
            }[type]
        ),
}

export function Root({ children }) {
    return (
        <ThemeProvider>
            <HapticsProvider haptics={expoHaptics} enabled={settings.haptics}>
                {children}
            </HapticsProvider>
        </ThemeProvider>
    )
}
```

Both providers are optional: without them components use `darkTheme` and no-op
haptics.

### Versions

| Package                       | Version | Note                                                  |
| ----------------------------- | ------- | ----------------------------------------------------- |
| react                         | 19.3.0  | pinned by Expo SDK 58                                 |
| react-native                  | 0.88.2  | pinned by Expo SDK 58                                 |
| react-native-reanimated       | 4.8.1   | latest; Expo 58 pins 4.7.1 (see below)                |
| react-native-worklets         | 0.14.2  | required by Reanimated 4.8.x; Expo 58 pins 0.13.3     |
| react-native-svg              | 15.16.0 | pinned by Expo SDK 58                                 |
| jest-expo                     | 58.0.17 | with jest 30.5.2 and @react-native/jest-preset 0.88.2 |
| @testing-library/react-native | 14.1.1  | async API (`await render`, `await fireEvent`)         |

Reanimated 4.8.x declares `react-native: 0.87 – 0.89` and `react-native-worklets: 0.14.x`
(see its `compatibility.json`), so 4.8.1 + 0.14.2 is a supported pair on RN 0.88. Because
Expo SDK 58's `bundledNativeModules.json` lists 4.7.1 / 0.13.3, `npx expo install --check`
(and `expo-doctor`) in the app will flag them; add both to
`expo.install.exclude` in `app/mobile/package.json` to keep them on purpose. Reanimated 4
requires the New Architecture (the Expo 58 default).

## Tokens (`src/theme`)

| Group        | Contents                                                                                                                                                                                                                                                                                                                    |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `colors`     | iOS dark palette (`background #000`, `surface #1C1C1E`, `elevated #2C2C2E`, labels, separators); `accent`; `ring.{volume,achievement,consistency}` gradients (red `#FA114F`, green `#92E82A→#A0FF0A`, blue `#00D7FF→#1EEAEF`) with dim tracks; `phase.{prepare,work,rest,paused,finished}`; traffic-light and tone colours. |
| `typography` | iOS text styles (`largeTitle 34/41` … `caption 12`), each with a Dynamic Type cap; display-numeral settings (never scaled, shrink-to-fit); tabular figures for every number.                                                                                                                                                |
| `spacing`    | 4-pt grid.                                                                                                                                                                                                                                                                                                                  |
| `radii`      | Continuous corners (`card 14`, `sheet 20`, …).                                                                                                                                                                                                                                                                              |
| `touch`      | `minTarget 44`, `largeTarget 64`, long-press timings for workout screens.                                                                                                                                                                                                                                                   |
| `motion`     | Spring presets (`snappy`, `gentle`, `bouncy`) and durations.                                                                                                                                                                                                                                                                |

`useTheme()` reads tokens; `createTheme(overrides)` derives a theme. `useMotion()` turns
motion tokens into Reanimated animations and returns target values directly when Reduce
Motion is on (OS setting, or `ThemeProvider reduceMotion`).

**Fonts.** The rounded face is `fontFamily: 'ui-rounded'` (SF Pro Rounded) on iOS. Android
has no rounded system face and uses the default family; no font files are bundled.

## Components

| Area      | Components                                                                                                                                                                                                                                                      |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rings     | `ActivityRing` (laps past 100 % with a shadowed end cap), `ActivityRings` (volume / achievement / consistency), `MiniRings`                                                                                                                                     |
| Workout   | `CircularTimer` (timestamp-driven: `{ phase, endsAt, durationMs, now? }`, last-3-second pulse + haptic, long-press anywhere to pause, double long-press to skip, VoiceOver magic tap), `BigCounter`, `RepAdjuster`, `StatusBanner`, `PhaseLabel`, `SetProgress` |
| Controls  | `Button` (filled / tinted / gray / plain, sizes, loading), `IconButton`, `SegmentedControl`, `Stepper` (VoiceOver adjustable), `Toggle`, `ScalePressable`                                                                                                       |
| Layout    | `Card`, `InsetGroupedList` (`Section`), `ListRow` (chevron, checkmark, value, switch), `LargeTitleHeader`, `EmptyState`, `ModalCard`                                                                                                                            |
| Data      | `StatTile`, `PillBadge`, `ProgressBar`, `TrendChart` (series + trend line + goal-change markers)                                                                                                                                                                |
| Calendar  | `WeekStrip`, `CalendarMonth` (week-summary column, ★ extra workouts)                                                                                                                                                                                            |
| Wellbeing | `TrafficLight` (pain light), `ReadinessPicker` (sleep / fatigue 1–3, pain 0–10)                                                                                                                                                                                 |
| Dev       | `UiGallery` renders everything with sample props — mount it on a dev-only route.                                                                                                                                                                                |

Copy is Korean by default and every visible or spoken string can be overridden through
props (`labels`, `format`, …).

Pure helpers are exported for reuse and are unit-tested exhaustively:
`geometry/ring` (lap splitting, dash offsets, end caps), `geometry/timer`
(`remainingMs`, `remainingFraction`, `displaySeconds`, `formatClock`),
`geometry/calendar` (ISO date maths without `Date`, `buildMonthGrid`, `weekDates`),
`geometry/chart` (`LinearScale`, `buildChartModel`).

## Haptics port

```ts
interface HapticsPort {
    selection(): void | Promise<void>
    impact(
        style: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid'
    ): void | Promise<void>
    notify(type: 'success' | 'warning' | 'error'): void | Promise<void>
}
```

`HapticsProvider` wraps the adapter in `SafeHaptics`, so a throwing or rejecting adapter
never breaks a press handler. Defaults: buttons → light impact, rep adjusters → medium,
selection controls → selection, final countdown seconds → rigid. `Toggle` adds none (the
native switch already plays one). `RecordingHaptics` is exported as a test double.

## Tests

```sh
pnpm test:ui                      # from the repo root
pnpm --filter @yo/ui test:coverage
pnpm --filter @yo/ui ts:typecheck
```

Jest setup (`jest.config.js`, `jest.setup.ts`):

- `preset: 'jest-expo'`.
- `resolver: 'react-native-reanimated/jest/resolver'` — Reanimated 4 / Worklets select
  their JS (web) implementations under Jest, so real animated components render; no
  hand-written mock is needed. `setUpTests()` from Reanimated runs in `jest.setup.ts`.
- RNTL 14 is async: always `await render(...)`, `await fireEvent(...)`.
- Elements hidden from accessibility (e.g. `MiniRings`) need
  `{ includeHiddenElements: true }` in queries.
