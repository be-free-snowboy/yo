#!/usr/bin/env node
/**
 * Enforces the dependency rule and purity rules of docs/architecture/YO_ARCHITECTURE.md §1.1.
 * Exits non-zero with a list of violations.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Allowed workspace dependencies per package (direction of the layer diagram). */
export const ALLOWED = {
    domain: [],
    motion: ['domain'],
    coach: ['domain'],
    ai: ['domain', 'coach'],
    application: ['domain', 'motion', 'coach', 'ai'],
    persistence: ['domain', 'application'],
    ui: [],
    // Native pose module (§10): only the app depends on it, never another package.
    'pose-native': ['motion', 'application'],
}
/** Packages that may import React, React Native and Expo (rule 3). */
const PLATFORM_PACKAGES = new Set(['ui', 'pose-native'])
/**
 * Directories of platform packages that must stay free of React Native anyway, so
 * they run in plain Node tests (pose-native's raw-frame conversion and frame bus).
 */
const PLATFORM_FREE_DIRS = { 'pose-native': ['src/core'] }
/** Packages that must stay free of I/O, wall-clock time and randomness. */
const PURE = new Set(['domain', 'motion', 'coach', 'ai', 'application'])
const IMPURE_PATTERNS = [
    [
        /\bDate\.now\s*\(/,
        'Date.now() — take time from a Clock port or an argument',
    ],
    [
        /\bnew Date\s*\(\s*\)/,
        'new Date() — take time from a Clock port or an argument',
    ],
    [/\bMath\.random\s*\(/, 'Math.random() — take randomness from a port'],
    [/\bprocess\./, 'process.* — no environment access in pure packages'],
    [/\bglobalThis\.fetch|\bfetch\s*\(/, 'fetch() — use the HttpClient port'],
    [
        /\bsetTimeout\s*\(|\bsetInterval\s*\(/,
        'timers — use a Scheduler/Clock port',
    ],
    [
        /\bperformance\.now\s*\(/,
        'performance.now() — take time from a Clock port or an argument',
    ],
    [
        /\bcrypto\.(randomUUID|getRandomValues|subtle)\b/,
        'crypto — take ids/randomness/hashing from a port',
    ],
    [/\bglobalThis\./, 'globalThis — no ambient globals in pure packages'],
]
const PLATFORM_IMPORT =
    /^(react|react-native|expo|expo-[\w-]+|@expo\/[\w-]+|react-native-[\w-]+)(\/|$)/
const NODE_IMPORT = /^node:/

function* walk(dir) {
    for (const entry of readdirSync(dir)) {
        const path = join(dir, entry)
        if (statSync(path).isDirectory()) {
            if (entry === 'node_modules' || entry === 'dist') continue
            yield* walk(path)
        } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.d.ts'))
            yield path
    }
}

const isTestFile = (path) =>
    /__tests__|__integration__|\.test\.tsx?$|[\\/]testing[\\/]/.test(path)

const violations = []
const packagesDir = join(root, 'packages')
for (const pkg of readdirSync(packagesDir)) {
    const src = join(packagesDir, pkg, 'src')
    if (!existsSync(src)) continue
    if (!(pkg in ALLOWED)) {
        violations.push(
            `packages/${pkg}: not declared in scripts/check-architecture.mjs ALLOWED`
        )
        continue
    }
    const manifest = JSON.parse(
        readFileSync(join(packagesDir, pkg, 'package.json'), 'utf8')
    )
    const declared = Object.keys({
        ...manifest.dependencies,
        ...manifest.peerDependencies,
    })
        .filter((d) => d.startsWith('@yo/'))
        .map((d) => d.slice(4))
    for (const dep of declared) {
        if (!ALLOWED[pkg].includes(dep)) {
            violations.push(
                `packages/${pkg}/package.json: may not depend on @yo/${dep}`
            )
        }
    }
    for (const file of walk(src)) {
        const rel = relative(root, file)
        const text = readFileSync(file, 'utf8')
        const test = isTestFile(file)
        for (const match of text.matchAll(
            /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g
        )) {
            const spec = match[1] ?? match[2]
            if (spec.startsWith('@yo/')) {
                const [target, subpath] = spec.slice(4).split('/')
                // Tests follow the same direction; they may additionally use a lower
                // package's `testing` helpers (trial #2, m11).
                const allowed =
                    target === pkg ||
                    (ALLOWED[pkg].includes(target) &&
                        (!test ||
                            subpath === undefined ||
                            subpath === 'testing'))
                const testOnly =
                    test &&
                    ALLOWED[pkg].includes(target) &&
                    subpath === 'testing'
                if (!allowed && !testOnly) {
                    violations.push(
                        `${rel}: imports ${spec} (not allowed for @yo/${pkg})`
                    )
                }
            }
            const platformFree =
                !PLATFORM_PACKAGES.has(pkg) ||
                (PLATFORM_FREE_DIRS[pkg] ?? []).some((dir) =>
                    relative(join(packagesDir, pkg), file)
                        .split(sep)
                        .join('/')
                        .startsWith(`${dir}/`)
                )
            if (platformFree && PLATFORM_IMPORT.test(spec)) {
                violations.push(`${rel}: imports platform module ${spec}`)
            }
            if (PURE.has(pkg) && NODE_IMPORT.test(spec) && !test) {
                violations.push(`${rel}: imports ${spec} in a pure package`)
            }
        }
        if (PURE.has(pkg) && !test) {
            const code = text
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/\/\/.*$/gm, '')
            for (const [pattern, why] of IMPURE_PATTERNS) {
                if (pattern.test(code)) violations.push(`${rel}: ${why}`)
            }
        }
    }
}

if (violations.length > 0) {
    console.error(`Architecture violations (${violations.length}):`)
    for (const v of violations) console.error(`  ✗ ${v}`)
    process.exit(1)
}
console.log('architecture rules hold ✓')
