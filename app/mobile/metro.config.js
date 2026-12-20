/**
 * Metro for the pnpm monorepo. `expo/metro-config` already watches the workspace root
 * and resolves through pnpm's symlinks. The `@yo/source` export condition lets
 * every `@yo/*` package be bundled from its TypeScript sources (the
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
// The SDK's ESM beta modules hit a circular re-export at startup in Metro.
config.resolver.resolveRequest = (context, moduleName, platform) =>
    context.resolveRequest(
        moduleName === '@anthropic-ai/sdk'
            ? { ...context, isESMImport: false }
            : context,
        moduleName,
        platform
    )
// Pre-rendered voice clips (ADR 0005) are bundled assets.
config.resolver.assetExts = [...new Set([...config.resolver.assetExts, 'm4a'])]

module.exports = config
