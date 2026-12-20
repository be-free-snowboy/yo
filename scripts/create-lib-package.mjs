#!/usr/bin/env node
/**
 * Scaffolds a pure TypeScript library package that follows the workspace contract
 * (tsdown dual build, `@yo/source` export condition for in-repo consumers).
 *
 * Usage: node scripts/create-lib-package.mjs <dir> "<description>" [dep ...]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const [dir, description, ...deps] = process.argv.slice(2)
if (!dir || !description) {
    console.error('usage: create-lib-package <dir> "<description>" [dep ...]')
    process.exit(1)
}
const pkgDir = join(root, 'packages', dir)
if (existsSync(join(pkgDir, 'package.json'))) {
    console.error(`packages/${dir} already exists`)
    process.exit(1)
}
const name = `@yo/${dir}`
const write = (rel, content) => {
    const path = join(pkgDir, rel)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, content)
}
const json = (value) => `${JSON.stringify(value, null, 4)}\n`

write(
    'package.json',
    json({
        name,
        version: '0.0.0',
        description,
        license: 'MIT',
        author: 'be-free-snowboy',
        type: 'module',
        sideEffects: false,
        private: true,
        repository: {
            type: 'git',
            url: 'git+https://github.com/be-free-snowboy/yo.git',
            directory: `packages/${dir}`,
        },
        engines: { node: '^22.18.0 || ^24.11.0 || >=26.0.0' },
        files: ['dist', 'src', '!src/**/__tests__', '!src/**/__integration__'],
        main: './dist/index.js',
        module: './dist/index.js',
        types: './dist/index.d.ts',
        exports: {
            '.': {
                '@yo/source': './src/index.ts',
                import: {
                    types: './dist/index.d.ts',
                    default: './dist/index.js',
                },
                require: {
                    types: './dist/index.d.cts',
                    default: './dist/index.cjs',
                },
            },
        },
        scripts: {
            build: 'tsdown',
            'build:fast': 'tsdown --no-dts',
            dev: 'tsdown --watch --sourcemap',
            'ts:typecheck': 'tsc --noEmit -p tsconfig.json',
        },
        dependencies: Object.fromEntries(
            deps.map((d) => [`@yo/${d}`, 'workspace:*'])
        ),
    })
)
write(
    'tsconfig.json',
    json({
        extends: '../../tsconfig.json',
        include: ['src/**/*'],
        compilerOptions: { rootDir: './src' },
    })
)
write(
    'tsconfig.build.json',
    json({
        extends: './tsconfig.json',
        include: ['src/**/*'],
        exclude: [
            'src/**/__tests__/**',
            'src/**/__integration__/**',
            'src/**/*.test.*',
        ],
        compilerOptions: { customConditions: [] },
    })
)
write(
    'tsdown.config.ts',
    `import { defineConfig } from 'tsdown'

export default defineConfig({
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: {
        generator: 'tsgo',
        tsconfig: './tsconfig.build.json',
    },
    fixedExtension: false,
    sourcemap: true,
    target: 'es2022',
    clean: true,
    outDir: 'dist',
})
`
)
write(
    'README.md',
    `# ${name}\n\n${description}\n\nSee [Yo Architecture](../../docs/architecture/YO_ARCHITECTURE.md).\n`
)
write('src/index.ts', `export {}\n`)
console.log(`created ${name}`)
