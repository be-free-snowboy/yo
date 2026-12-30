#!/usr/bin/env node
/**
 * Enforces the dependency rule and purity rules of docs/architecture/YO_ARCHITECTURE.md §1.1,
 * and for the apps under app/ the composition rules of §10 (adapters only in adapters/).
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

/** Apps under `app/`: they may use every package; no package may depend on them. */
const APPS = {
    mobile: {
        dir: 'app/mobile',
        /** Native platform modules: only adapters (and the Expo config) touch them. */
        adapterOnly:
            /^(expo-(sqlite|audio|notifications|secure-store|keep-awake|widgets|file-system|sharing|haptics|crypto|web-browser)|@expo\/ui)(\/|$)/,
        adapters: 'app/mobile/src/adapters/',
        composition: 'app/mobile/src/composition/',
        /** The one adapter a screen mounts: the camera preview (`PoseCameraView`). */
        viewAdapters: ['adapters/pose'],
    },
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

// ── Apps ────────────────────────────────────────────────────────────────────
const packageNames = new Set(Object.keys(ALLOWED))
for (const [app, rules] of Object.entries(APPS)) {
    const dir = join(root, rules.dir)
    if (!existsSync(dir)) continue
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    for (const dep of Object.keys({
        ...manifest.dependencies,
        ...manifest.devDependencies,
    }).filter((d) => d.startsWith('@yo/'))) {
        if (!packageNames.has(dep.slice(4)))
            violations.push(
                `${rules.dir}/package.json: unknown workspace package ${dep}`
            )
    }
    for (const sub of ['src', 'app']) {
        if (!existsSync(join(dir, sub))) continue
        for (const file of walk(join(dir, sub))) {
            const rel = relative(root, file).split('\\').join('/')
            // Comments may show example imports (the pose placeholder's merge note).
            const text = readFileSync(file, 'utf8')
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/^\s*\/\/.*$/gm, '')
            const test = isTestFile(file)
            const inAdapters = rel.startsWith(rules.adapters)
            const inComposition = rel.startsWith(rules.composition)
            for (const match of text.matchAll(
                /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g
            )) {
                const spec = match[1] ?? match[2]
                if (spec.startsWith('@yo/')) {
                    const [target, subpath] = spec.slice(4).split('/')
                    if (target === app)
                        violations.push(
                            `${rel}: imports its own package by name`
                        )
                    else if (!packageNames.has(target))
                        violations.push(
                            `${rel}: imports unknown package ${spec}`
                        )
                    else if (
                        subpath === 'testing' &&
                        !test &&
                        !rel.includes('/src/testing/')
                    )
                        violations.push(`${rel}: imports ${spec} outside tests`)
                    // Screens call use cases; storage is wired by the composition root only.
                    if (
                        target === 'persistence' &&
                        !inAdapters &&
                        !inComposition
                    )
                        violations.push(
                            `${rel}: imports @yo/persistence outside adapters/composition`
                        )
                }
                if (rules.adapterOnly.test(spec) && !inAdapters && !test)
                    violations.push(
                        `${rel}: imports platform module ${spec} outside ${rules.adapters}`
                    )
                const adapterImport =
                    /(^|\/)adapters\//.test(spec) && spec.startsWith('.')
                if (
                    adapterImport &&
                    !inAdapters &&
                    !inComposition &&
                    !test &&
                    !rules.viewAdapters.some((allowed) =>
                        spec.endsWith(allowed)
                    )
                )
                    violations.push(
                        `${rel}: imports adapter ${spec} (screens use use cases; only the composition root builds adapters)`
                    )
            }
        }
    }
}
// ── Headless e2e journeys (e2e/) ────────────────────────────────────────────
// They drive the composed application over real storage: any pure package, the
// application and persistence (with their `testing` helpers), never an app or the
// native UI / camera packages, and nothing from React Native or Expo (§12).
const E2E = {
    dir: 'e2e',
    forbidden: new Set(['mobile', 'ui', 'pose-native']),
}
const e2eDir = join(root, E2E.dir)
if (existsSync(e2eDir)) {
    const manifest = JSON.parse(
        readFileSync(join(e2eDir, 'package.json'), 'utf8')
    )
    for (const dep of Object.keys({
        ...manifest.dependencies,
        ...manifest.devDependencies,
    }).filter((d) => d.startsWith('@yo/'))) {
        const name = dep.slice(4)
        if (E2E.forbidden.has(name) || !packageNames.has(name))
            violations.push(`e2e/package.json: may not depend on ${dep}`)
    }
    for (const file of walk(e2eDir)) {
        const rel = relative(root, file).split(sep).join('/')
        const text = readFileSync(file, 'utf8')
        for (const match of text.matchAll(
            /(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g
        )) {
            const spec = match[1] ?? match[2]
            if (spec.startsWith('@yo/')) {
                const target = spec.slice(4).split('/')[0]
                if (E2E.forbidden.has(target) || !packageNames.has(target))
                    violations.push(
                        `${rel}: imports ${spec} (not allowed in e2e)`
                    )
            }
            if (PLATFORM_IMPORT.test(spec))
                violations.push(`${rel}: imports platform module ${spec}`)
        }
    }
}

// No package may depend on an app.
for (const pkg of readdirSync(packagesDir)) {
    const path = join(packagesDir, pkg, 'package.json')
    if (!existsSync(path)) continue
    const manifest = JSON.parse(readFileSync(path, 'utf8'))
    for (const app of Object.keys(APPS))
        if (
            `@yo/${app}` in
            {
                ...manifest.dependencies,
                ...manifest.devDependencies,
                ...manifest.peerDependencies,
            }
        )
            violations.push(
                `packages/${pkg}/package.json: may not depend on the app @yo/${app}`
            )
}

if (violations.length > 0) {
    console.error(`Architecture violations (${violations.length}):`)
    for (const v of violations) console.error(`  ✗ ${v}`)
    process.exit(1)
}
console.log('architecture rules hold ✓')
