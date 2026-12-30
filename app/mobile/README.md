# @yo/mobile

Yo's Expo app (SDK 58, React Native 0.88, Expo Router): the screens, the composition
root and every device adapter. Architecture: [YO_ARCHITECTURE.md §10](../../docs/architecture/YO_ARCHITECTURE.md).

```sh
pnpm --filter @yo/mobile test          # jest-expo screen, adapter and presenter tests
pnpm --filter @yo/mobile ts:typecheck
pnpm --filter @yo/mobile voice:render  # clip manifest + asset map (speech needs macOS `say -v Yuna`)
npx expo export --platform ios         # bundle check with Metro (no native toolchain needed)
npx expo run:ios                       # development build (Xcode); Expo Go cannot run Yo
```

- Workspace packages are bundled from source through the `@yo/source` export condition
  (Metro `unstable_conditionNames`, the Jest environment in `jest/environment.js`).
- `babel.config.js` lets TypeScript `declare` fields through (the domain entities use them).
- The camera comes from `src/adapters/pose`, which re-exports `@yo/pose-native`
  (MediaPipe through VisionCamera). Jest swaps it for the package's pure `./core` and a
  plain view (`jest.setup.ts`).
- UI flows for a development build: [`.maestro/`](.maestro/README.md).
- Reanimated 4.8.1 / Worklets 0.14.2 are newer than SDK 58's pins on purpose
  (`expo.install.exclude` in `package.json`).
