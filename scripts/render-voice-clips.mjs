#!/usr/bin/env node
/**
 * Pre-renders Yo's Korean voice clips (ADR 0005: iOS system speech stops on a locked
 * iPhone, so every spoken cue is a bundled audio file).
 *
 * 1. Builds the clip manifest from the coach's own catalogue — `KoreanCueCatalog.manifest`
 *    over the exercise library and every amount the app can schedule — and writes
 *    `app/mobile/assets/voice/manifest.json` (clip id → Korean text).
 * 2. Writes the two sound effects that need no speech engine (`sfx.tick`, `sfx.silence`)
 *    as WAV files.
 * 3. Renders speech with macOS `say -v Yuna` when it is available. It never calls a
 *    paid or remote TTS service. Without a local engine it lists exactly which clips
 *    are missing.
 * 4. Regenerates `app/mobile/src/adapters/audio/voice-clip-assets.ts`, the asset map the
 *    audio adapter imports, listing only clips that exist on disk.
 *
 * Usage: node scripts/render-voice-clips.mjs [--manifest-only] [--force] [--check]
 *
 * `--check` writes nothing and fails when the committed manifest no longer matches the
 * catalogue (CI). Unrendered clips are spoken by the system voice from the manifest.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const app = join(root, 'app/mobile')
const voiceDir = join(app, 'assets/voice')
const clipsDir = join(voiceDir, 'clips')
const assetModule = join(app, 'src/adapters/audio/voice-clip-assets.ts')
const args = new Set(process.argv.slice(2))
const VOICE = 'Yuna'

/** Every amount the app can schedule (seconds goals, rests) gets its own clip. */
const range = (from, to, step = 1) =>
    Array.from(
        { length: Math.floor((to - from) / step) + 1 },
        (_, i) => from + i * step
    )

async function load(path) {
    const { module } = await runnerImport(join(root, path), {
        root,
        configFile: false,
        logLevel: 'error',
        // Inline the workspace packages from their TypeScript sources.
        environments: {
            inline: {
                resolve: { noExternal: true, conditions: ['@yo/source'] },
            },
        },
    })
    return module
}

async function buildManifest() {
    const coach = await load('packages/coach/src/index.ts')
    const domain = await load('packages/domain/src/index.ts')
    const library = new domain.ExerciseLibrary()
    const limits = domain.SET_PIECE_LIMITS
    const subjects = library.all().map((entry) => ({
        exerciseId: domain.libraryExerciseId(entry.key),
        name: entry.name,
    }))
    const seconds = [...range(5, 120), ...range(125, 600, 5)]
    const reps = range(1, 99)
    const clips = new coach.KoreanCueCatalog().manifest({
        subjects,
        amounts: [
            ...seconds.map((s) => ({ type: 'time', seconds: s })),
            ...reps.map((r) => ({ type: 'reps', reps: r })),
        ],
        restSeconds: [
            ...new Set([...range(5, 180, 5), ...range(195, 600, 15)]),
        ],
        maxSets: limits.sets.max,
        maxReps: 99,
        secondsLeft: [coach.VOICE_PLAN_DEFAULTS.secondsLeft],
        maxPlannedSets: 60,
    })
    return Object.fromEntries(
        clips
            .map((c) => [c.id, c.text])
            .toSorted(([a], [b]) => a.localeCompare(b))
    )
}

/** 16-bit mono PCM WAV. */
function wav(samples, rate = 22050) {
    const data = Buffer.alloc(samples.length * 2)
    samples.forEach((s, i) =>
        data.writeInt16LE(
            Math.round(Math.max(-1, Math.min(1, s)) * 32767),
            i * 2
        )
    )
    const header = Buffer.alloc(44)
    header.write('RIFF', 0)
    header.writeUInt32LE(36 + data.length, 4)
    header.write('WAVEfmt ', 8)
    header.writeUInt32LE(16, 16)
    header.writeUInt16LE(1, 20)
    header.writeUInt16LE(1, 22)
    header.writeUInt32LE(rate, 24)
    header.writeUInt32LE(rate * 2, 28)
    header.writeUInt16LE(2, 32)
    header.writeUInt16LE(16, 34)
    header.write('data', 36)
    header.writeUInt32LE(data.length, 40)
    return Buffer.concat([header, data])
}

function writeEffects() {
    const rate = 22050
    const tick = range(0, Math.round(rate * 0.09) - 1).map((i) => {
        const t = i / rate
        const envelope = Math.min(1, t / 0.005) * Math.exp(-t * 30)
        return 0.6 * envelope * Math.sin(2 * Math.PI * 1320 * t)
    })
    writeFileSync(join(clipsDir, 'sfx.tick.wav'), wav(tick, rate))
    writeFileSync(
        join(clipsDir, 'sfx.silence.wav'),
        wav(
            Array.from({ length: rate }, () => 0),
            rate
        )
    )
}

function hasSay() {
    if (process.platform !== 'darwin') return false
    const voices = spawnSync('say', ['-v', '?'], { encoding: 'utf8' })
    return (
        voices.status === 0 &&
        voices.stdout.split('\n').some((l) => l.startsWith(VOICE))
    )
}

function render(manifest) {
    const missing = []
    const say = hasSay()
    for (const [id, text] of Object.entries(manifest)) {
        const out = join(clipsDir, `${id}.m4a`)
        if (existsSync(out) && !args.has('--force')) continue
        if (!say || args.has('--manifest-only')) {
            missing.push(id)
            continue
        }
        execFileSync('say', [
            '-v',
            VOICE,
            '-r',
            '190',
            '--file-format=m4af',
            '--data-format=aac',
            '-o',
            out,
            text,
        ])
    }
    return { say, missing }
}

function writeAssetModule() {
    const files = readdirSync(clipsDir)
        .filter((f) => /\.(m4a|wav)$/.test(f))
        .toSorted()
    const from = relative(join(assetModule, '..'), clipsDir)
        .split('\\')
        .join('/')
    const lines = files.map((file) => {
        const id = file.replace(/\.(m4a|wav)$/, '')
        return `    '${id}': require('${from}/${file}'),`
    })
    writeFileSync(
        assetModule,
        [
            '/**',
            ' * GENERATED by `scripts/render-voice-clips.mjs` — do not edit by hand.',
            ' *',
            ' * Clip id → bundled audio asset (ADR 0005). Only clips that were actually rendered are',
            ' * listed; the player skips any other id. Re-run the script after changing the Korean',
            ' * cue catalogue (`@yo/coach`) or the exercise library.',
            ' */',
            '/* oxlint-disable typescript/no-require-imports -- Metro bundles assets through static require */',
            'export const VOICE_CLIP_ASSETS: Readonly<Record<string, number>> = {',
            ...lines,
            '}',
            '',
        ].join('\n')
    )
    return files.length
}

const manifest = await buildManifest()
const manifestPath = join(voiceDir, 'manifest.json')
const manifestText = `${JSON.stringify({ format: 'yo-voice-manifest', version: 1, locale: 'ko-KR', voice: VOICE, clips: manifest }, null, 4)}\n`
if (args.has('--check')) {
    // CI: the committed manifest must match the coach's catalogue, since the speech
    // fallback and the clip renderer both read it.
    const current = existsSync(manifestPath)
        ? readFileSync(manifestPath, 'utf8')
        : ''
    if (current !== manifestText) {
        console.error(
            'assets/voice/manifest.json is out of date: run `pnpm --filter @yo/mobile voice:render`.'
        )
        process.exit(1)
    }
    console.log(
        `voice manifest matches the cue catalogue (${Object.keys(manifest).length} clips) ✓`
    )
    process.exit(0)
}
mkdirSync(clipsDir, { recursive: true })
writeFileSync(manifestPath, manifestText)
writeEffects()
const { say, missing } = render(manifest)
const listed = writeAssetModule()
const total = Object.keys(manifest).length
console.log(
    `manifest: ${total} speech clips → ${relative(root, join(voiceDir, 'manifest.json'))}`
)
console.log(`asset map: ${listed} files → ${relative(root, assetModule)}`)
if (missing.length > 0) {
    console.log(
        say
            ? `${missing.length} clips not rendered (--manifest-only).`
            : `No local TTS engine (macOS \`say -v ${VOICE}\` not found): ${missing.length} of ${total} speech clips are missing.`
    )
    console.log('Missing clip ids:')
    for (const id of missing) console.log(`  ${id}\t${manifest[id]}`)
    process.exitCode = 0
} else {
    console.log('every speech clip is rendered ✓')
}
