import { defineConfig } from 'tsdown'

export default defineConfig({
    entry: ['src/index.ts', 'src/testing/index.ts'],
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
