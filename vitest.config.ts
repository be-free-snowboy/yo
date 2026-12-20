import { defineConfig } from 'vitest/config'

/**
 * One Vitest run covers every pure package (unit + integration) and the headless
 * end-to-end journeys. `@yo/source` resolves workspace packages to their TypeScript
 * sources, so tests never depend on stale builds.
 */
const conditions = ['@yo/source']

export default defineConfig({
    resolve: { conditions },
    ssr: { resolve: { conditions } },
    test: {
        include: [
            'packages/*/src/**/*.test.ts',
            'packages/*/src/**/*.int.test.ts',
            'e2e/**/*.e2e.test.ts',
        ],
        exclude: [
            '**/node_modules/**',
            '**/dist/**',
            'packages/ui/**',
            'app/**',
        ],
        environment: 'node',
        coverage: {
            provider: 'v8',
            reporter: ['text-summary', 'html', 'json-summary'],
            include: ['packages/*/src/**/*.ts'],
            exclude: [
                'packages/ui/**',
                '**/__tests__/**',
                '**/__integration__/**',
                '**/testing/**',
                '**/index.ts',
                '**/*.d.ts',
            ],
            thresholds: {
                statements: 90,
                branches: 85,
                functions: 90,
                lines: 90,
            },
        },
    },
})
