import { defineConfig } from 'oxlint'
import { oxlintConfig } from '@freestylejs/config/oxlint'

export default defineConfig({
    ...oxlintConfig,
    ignorePatterns: [
        ...oxlintConfig.ignorePatterns,
        '**/.expo/**',
        '**/ios/**',
        '**/android/**',
    ],
    rules: {
        ...oxlintConfig.rules,
        // Vitest accepts a custom failure message as the second argument.
        'vitest/valid-expect': ['error', { maxArgs: 2 }],
    },
    overrides: [
        ...oxlintConfig.overrides,
        {
            // Build and maintenance scripts report to the terminal by design.
            files: ['scripts/**', 'app/*/scripts/**'],
            rules: { 'no-console': 'off' },
        },
    ],
})
