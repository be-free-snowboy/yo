/**
 * jest-expo drives the React Native test environment. Reanimated 4 and Worklets ship
 * their own Jest resolver, which selects their web (JS-only) implementations so
 * animated components render in Node without the native runtime.
 *
 * @type {import('jest').Config}
 */
module.exports = {
    preset: 'jest-expo',
    resolver: 'react-native-reanimated/jest/resolver',
    setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
    testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts?(x)'],
    collectCoverageFrom: [
        'src/**/*.{ts,tsx}',
        '!src/**/__tests__/**',
        '!src/**/index.ts',
    ],
    coverageReporters: ['text-summary', 'text', 'json-summary'],
    coverageThreshold: {
        global: { statements: 85, branches: 75, functions: 85, lines: 85 },
    },
}
