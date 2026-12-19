/**
 * Metro for the pnpm monorepo. `expo/metro-config` already watches the workspace root
 * and resolves through pnpm's symlinks; the one addition is the `@yo/source` export
 * condition, so every `@yo/*` package is bundled from its TypeScript sources (the
 * same condition the root tsconfig, Vitest and this app's Jest use).
 *
 * @type {import('expo/metro-config').MetroConfig}
 */
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)

config.resolver.unstable_conditionNames = [
    '@yo/source',
    ...(config.resolver.unstable_conditionNames ?? []),
]
// Pre-rendered voice clips (ADR 0005) are bundled assets.
config.resolver.assetExts = [...new Set([...config.resolver.assetExts, 'm4a'])]

module.exports = config
