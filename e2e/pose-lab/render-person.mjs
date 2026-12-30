#!/usr/bin/env node
/**
 * Draws a person doing a scripted exercise, as the phone's front camera would see it
 * (480 × 640, 24 fps), and writes an MP4 plus the ground truth. The real MediaPipe model
 * then reads the video (`detect-pose.py`), so the app's motion code is exercised with the
 * model's own noise, dropped joints and mistakes instead of ideal numbers.
 *
 * No camera and no real person is involved. See README.md.
 *
 * Usage: node e2e/pose-lab/render-person.mjs <outDir> [scenario …]
 * Needs `@napi-rs/canvas` (path in YO_LAB_CANVAS, or installed) and ffmpeg on PATH.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runnerImport } from 'vite'
import { SCENARIOS } from './scenarios.mjs'

const root = fileURLToPath(new URL('../..', import.meta.url))
const { createCanvas } = createRequire(import.meta.url)(
    process.env.YO_LAB_CANVAS ?? '@napi-rs/canvas'
)
const { module: testing } = await runnerImport(
    join(root, 'packages/motion/src/testing/index.ts'),
    {
        root,
        configFile: false,
        logLevel: 'error',
        environments: {
            inline: {
                resolve: { noExternal: true, conditions: ['@yo/source'] },
            },
        },
    }
)

const W = 480
const H = 640
const FPS = 24
const [outDir = 'pose-lab-out', ...only] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })

const model = new testing.BodyModel()
const SKIN = '#c98f6f'
const SKIN_FAR = '#a8765a'
const SHORTS = '#2b3a4d'
const SHORTS_FAR = '#1f2a38'
const SHIRT = '#d8dde2'

function room(cx, light) {
    const g = cx.createLinearGradient(0, 0, 0, H)
    g.addColorStop(0, '#b7aa9b')
    g.addColorStop(0.9, '#d3c6b6')
    cx.fillStyle = g
    cx.fillRect(0, 0, W, H)
    cx.fillStyle = '#7d6250'
    cx.fillRect(0, H * 0.86, W, H)
    cx.fillStyle = '#efe9df'
    cx.fillRect(W * 0.05, H * 0.12, W * 0.2, H * 0.24)
    cx.fillStyle = '#9db8c4'
    cx.fillRect(W * 0.07, H * 0.135, W * 0.16, H * 0.21)
    cx.fillStyle = '#4c6b4a'
    for (let i = 0; i < 6; i++) {
        cx.beginPath()
        cx.ellipse(
            W * 0.93 + Math.cos(i) * 18,
            H * (0.66 + i * 0.02),
            11,
            36,
            i,
            0,
            7
        )
        cx.fill()
    }
    if (light < 1) {
        cx.fillStyle = `rgba(0,0,0,${1 - light})`
    }
}

function person(cx, pose, view) {
    const joints = model.joints(pose)
    const px = view.scale * H
    // The far side sits slightly up and back: the phone is on the floor, a bit diagonal.
    const at = (i) => {
        const j = joints[i]
        const far = (0.19 - j.z) * view.turn
        return [
            W / 2 + (j.x - view.x + far) * px,
            H * view.ground - (j.y + far * 0.12) * px,
        ]
    }
    const limb = (a, b, width, color) => {
        cx.strokeStyle = color
        cx.lineWidth = width * px
        cx.lineCap = 'round'
        cx.beginPath()
        cx.moveTo(...at(a))
        cx.lineTo(...at(b))
        cx.stroke()
    }
    const side = (s, h, k, a, heel, toe, e, w, skin, shorts) => {
        limb(heel, toe, 0.075, '#f1f1f2')
        limb(k, a, 0.105, skin)
        limb(h, k, 0.155, shorts)
        return () => {
            limb(s, e, 0.09, skin)
            limb(e, w, 0.075, skin)
            cx.fillStyle = skin
            cx.beginPath()
            cx.arc(...at(w), 0.05 * px, 0, 7)
            cx.fill()
        }
    }
    side(12, 24, 26, 28, 30, 32, 14, 16, SKIN_FAR, SHORTS_FAR)()
    const nearArm = side(11, 23, 25, 27, 29, 31, 13, 15, SKIN, SHORTS)
    limb(24, 12, 0.2, SHIRT)
    limb(23, 11, 0.21, SHIRT)
    const [nx, ny] = at(0)
    const [ex, ey] = at(7)
    const [sx, sy] = [(at(11)[0] + at(12)[0]) / 2, (at(11)[1] + at(12)[1]) / 2]
    cx.strokeStyle = SKIN
    cx.lineWidth = 0.1 * px
    cx.beginPath()
    cx.moveTo(sx, sy)
    cx.lineTo(ex, ey)
    cx.stroke()
    const hx = (nx + ex) / 2 - 0.015 * px
    const hy = ey - 0.02 * px
    cx.fillStyle = SKIN
    cx.beginPath()
    cx.ellipse(hx, hy, 0.092 * px, 0.115 * px, 0, 0, 7)
    cx.fill()
    cx.beginPath()
    cx.ellipse(nx - 0.01 * px, ny, 0.024 * px, 0.02 * px, 0, 0, 7)
    cx.fill()
    cx.fillStyle = '#2a1c16'
    cx.beginPath()
    cx.ellipse(
        hx - 0.012 * px,
        hy - 0.03 * px,
        0.1 * px,
        0.1 * px,
        0,
        Math.PI * 0.8,
        Math.PI * 1.95
    )
    cx.fill()
    cx.beginPath()
    cx.arc(at(2)[0] - 0.012 * px, at(2)[1], 0.009 * px, 0, 7)
    cx.fill()
    nearArm()
}

for (const [name, scenario] of Object.entries(SCENARIOS)) {
    if (only.length > 0 && !only.includes(name)) continue
    const script = scenario(model)
    const canvas = createCanvas(W, H)
    const cx = canvas.getContext('2d')
    const video = join(outDir, `${name}.mp4`)
    const ffmpeg = spawn(
        'ffmpeg',
        [
            '-y',
            '-loglevel',
            'error',
            '-f',
            'rawvideo',
            '-pix_fmt',
            'rgba',
            '-s',
            `${W}x${H}`,
            '-r',
            String(FPS),
            '-i',
            '-',
            '-pix_fmt',
            'yuv420p',
            '-crf',
            '24',
            video,
        ],
        { stdio: ['pipe', 'inherit', 'inherit'] }
    )
    for (let i = 0; i < (script.ms / 1000) * FPS; i++) {
        const shot = script.at((i * 1000) / FPS)
        room(cx, 1)
        if (shot.pose) person(cx, shot.pose, shot.view)
        const light = shot.view?.light ?? 1
        if (light < 1) {
            cx.fillStyle = `rgba(0,0,0,${1 - light})`
            cx.fillRect(0, 0, W, H)
        }
        const data = cx.getImageData(0, 0, W, H).data
        if (!ffmpeg.stdin.write(Buffer.from(data.buffer.slice(0))))
            await once(ffmpeg.stdin, 'drain')
    }
    ffmpeg.stdin.end()
    await once(ffmpeg, 'close')
    writeFileSync(
        join(outDir, `${name}.truth.json`),
        JSON.stringify({ name, ms: script.ms, fps: FPS, reps: script.reps })
    )
    process.stdout.write(
        name,
        `${script.ms / 1000}s`,
        `${script.reps.length} reps`
    )
}
