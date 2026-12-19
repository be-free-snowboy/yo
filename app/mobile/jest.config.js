/**
 * jest-expo drives the React Native test environment (as in `@yo/ui`).
 *
 * - `testEnvironment`: jest-expo's environment with the `@yo/source` export condition
 *   added, so every `@yo/*` package is tested from source, like Metro bundles it.
 * - `resolver`: Reanimated 4 / Worklets select their JS implementations under Jest.
 * - Native-only modules (camera, SQLite, audio …) are never reached: screens render
 *   with a container built from `createTestApplication`, and adapter tests mock the
 *   one Expo module they wrap.
 *
 * @type {import('jest').Config}
 */
module.exports = {
    preset: 'jest-expo',
    testEnvironment: '<rootDir>/jest/environment.js',
    resolver: 'react-native-reanimated/jest/resolver',
    setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
    testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts?(x)'],
    collectCoverageFrom: [
        'src/**/*.{ts,tsx}',
        '!src/**/__tests__/**',
        '!src/**/index.ts',
    ],
    coverageReporters: ['text-summary', 'json-summary'],
}
