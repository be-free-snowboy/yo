import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CAMERA_PERMISSION_RATIONALE } from '../core/strings'

const require = createRequire(import.meta.url)
const model =
    require('../../plugin/model.js') as typeof import('../../plugin/model.js')
const nativeConfig =
    require('../../plugin/native-config.js') as typeof import('../../plugin/native-config.js')
const strings =
    require('../../plugin/strings.js') as typeof import('../../plugin/strings.js')

const dirs: string[] = []
function tempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), 'yo-pose-native-'))
    dirs.push(dir)
    return dir
}
afterEach(() => {
    for (const dir of dirs.splice(0))
        rmSync(dir, { recursive: true, force: true })
})

const fakeBytes = Buffer.from('not really a model, but bytes')
const fakeModel = {
    fileName: 'pose_landmarker_lite.task',
    url: 'https://example.invalid/pose_landmarker_lite.task',
    sha256: model.sha256(fakeBytes),
    bytes: fakeBytes.length,
}

function fetchReturning(body: Buffer, status = 200) {
    const calls: string[] = []
    const fetchImpl = (url: string) => {
        calls.push(url)
        return Promise.resolve({
            ok: status >= 200 && status < 300,
            status,
            arrayBuffer: () => {
                const copy = new ArrayBuffer(body.length)
                new Uint8Array(copy).set(body)
                return Promise.resolve(copy)
            },
        })
    }
    return { calls, fetchImpl }
}

describe('config plugin — model', () => {
    it('pins the official Lite model with a recorded checksum', () => {
        expect(model.POSE_MODEL).toEqual({
            fileName: 'pose_landmarker_lite.task',
            url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
            sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
            bytes: 5_777_746,
        })
    })

    it('verifies size and SHA-256', () => {
        expect(model.verifyModel(fakeBytes, fakeModel)).toEqual({ ok: true })
        expect(model.verifyModel(Buffer.from('x'), fakeModel).ok).toBe(false)
        const tampered = Buffer.from(fakeBytes)
        tampered[0] = 0
        const result = model.verifyModel(tampered, fakeModel)
        expect(result.ok).toBe(false)
        expect(result.ok ? '' : result.reason).toContain('sha256')
    })

    it('downloads once, verifies, and serves the cache afterwards', async () => {
        const cacheDir = tempDir()
        const { calls, fetchImpl } = fetchReturning(fakeBytes)
        const first = await model.obtainModel({
            cacheDir,
            fetchImpl,
            model: fakeModel,
        })
        const second = await model.obtainModel({
            cacheDir,
            fetchImpl,
            model: fakeModel,
        })
        expect(first.equals(fakeBytes)).toBe(true)
        expect(second.equals(fakeBytes)).toBe(true)
        expect(calls).toEqual([fakeModel.url])
    })

    it('replaces a corrupted cache entry', async () => {
        const cacheDir = tempDir()
        writeFileSync(join(cacheDir, `${fakeModel.sha256}.task`), 'corrupt')
        const { calls, fetchImpl } = fetchReturning(fakeBytes)
        const data = await model.obtainModel({
            cacheDir,
            fetchImpl,
            model: fakeModel,
        })
        expect(data.equals(fakeBytes)).toBe(true)
        expect(calls).toHaveLength(1)
    })

    it('refuses a download that does not verify, naming the manual step', async () => {
        const { fetchImpl } = fetchReturning(Buffer.from('tampered!'))
        await expect(
            model.obtainModel({
                cacheDir: tempDir(),
                fetchImpl,
                model: fakeModel,
            })
        ).rejects.toThrow(/failed verification.*modelPath/)
    })

    it('reports a failed download with the manual step', async () => {
        const { fetchImpl } = fetchReturning(fakeBytes, 404)
        await expect(
            model.obtainModel({
                cacheDir: tempDir(),
                fetchImpl,
                model: fakeModel,
            })
        ).rejects.toThrow(/Could not download.*HTTP 404.*modelPath/)
    })

    it('uses a local model file instead of the network', async () => {
        const dir = tempDir()
        const localPath = join(dir, 'model.task')
        writeFileSync(localPath, fakeBytes)
        const { calls, fetchImpl } = fetchReturning(Buffer.alloc(0))
        const data = await model.obtainModel({
            cacheDir: dir,
            localPath,
            fetchImpl,
            model: fakeModel,
        })
        expect(data.equals(fakeBytes)).toBe(true)
        expect(calls).toHaveLength(0)
        writeFileSync(localPath, 'wrong')
        await expect(
            model.obtainModel({
                cacheDir: dir,
                localPath,
                fetchImpl,
                model: fakeModel,
            })
        ).rejects.toThrow(/failed verification/)
    })

    it('writes the model to its target, creating folders', () => {
        const target = join(tempDir(), 'app', 'src', 'main', 'assets', 'm.task')
        model.writeModel(fakeBytes, target, fakeModel)
        model.writeModel(fakeBytes, target, fakeModel)
        expect(readFileSync(target).equals(fakeBytes)).toBe(true)
    })
})

describe('config plugin — native configuration', () => {
    it('writes the Korean camera rationale, keeping an app value or an explicit option', () => {
        expect(nativeConfig.applyCameraUsage({}, undefined)).toEqual({
            NSCameraUsageDescription: CAMERA_PERMISSION_RATIONALE,
        })
        expect(
            nativeConfig.applyCameraUsage(
                { NSCameraUsageDescription: 'app text', Other: 1 },
                undefined
            )
        ).toEqual({ NSCameraUsageDescription: 'app text', Other: 1 })
        expect(
            nativeConfig.applyCameraUsage(
                { NSCameraUsageDescription: 'app text' },
                'option text'
            )
        ).toEqual({ NSCameraUsageDescription: 'option text' })
        expect(
            nativeConfig.applyCameraUsage(
                { NSCameraUsageDescription: '' },
                undefined
            )
        ).toEqual({ NSCameraUsageDescription: CAMERA_PERMISSION_RATIONALE })
    })

    it('keeps the plugin copy of the rationale identical to the app copy', () => {
        expect(strings.CAMERA_PERMISSION_RATIONALE).toBe(
            CAMERA_PERMISSION_RATIONALE
        )
    })

    it('puts the model where each native plugin reads it', () => {
        expect(
            nativeConfig.modelTargetPath({
                platform: 'android',
                platformProjectRoot: '/app/android',
                fileName: 'pose_landmarker_lite.task',
            })
        ).toBe('/app/android/app/src/main/assets/pose_landmarker_lite.task')
        expect(
            nativeConfig.modelTargetPath({
                platform: 'ios',
                platformProjectRoot: '/app/ios',
                iosProjectName: 'Yo',
                fileName: 'pose_landmarker_lite.task',
            })
        ).toBe('/app/ios/Yo/pose_landmarker_lite.task')
        expect(() =>
            nativeConfig.modelTargetPath({
                platform: 'ios',
                platformProjectRoot: '/app/ios',
                fileName: 'pose_landmarker_lite.task',
            })
        ).toThrow('iosProjectName')
    })
})

describe('config plugin — Expo mods', () => {
    type ModConfig = Record<string, unknown> & {
        modResults: unknown
        modRequest: Record<string, unknown>
    }
    type ModFn = (config: ModConfig) => Promise<ModConfig>
    interface Applied {
        mods: { ios: Record<string, ModFn>; android: Record<string, ModFn> }
    }
    const plugin = require('../../app.plugin.js') as (
        config: Record<string, unknown>,
        props?: Record<string, unknown>
    ) => Applied

    const apply = (props?: Record<string, unknown>) =>
        plugin({ name: 'Yo', slug: 'yo', ios: {}, android: {} }, props)

    it('registers the iOS and Android mods', () => {
        const { mods } = apply()
        expect(Object.keys(mods.ios).toSorted()).toEqual([
            'dangerous',
            'infoPlist',
            'xcodeproj',
        ])
        expect(Object.keys(mods.android).toSorted()).toEqual([
            'dangerous',
            'manifest',
        ])
    })

    it('sets NSCameraUsageDescription through the Info.plist mod', async () => {
        const { mods } = apply()
        const infoPlist = mods.ios.infoPlist
        if (!infoPlist) throw new Error('no infoPlist mod')
        const result = await infoPlist({
            modResults: {},
            modRequest: { platform: 'ios', modName: 'infoPlist' },
        })
        expect(result.modResults).toEqual({
            NSCameraUsageDescription: CAMERA_PERMISSION_RATIONALE,
        })
    })

    it('adds the CAMERA permission through the manifest mod', async () => {
        const { mods } = apply()
        const manifest = mods.android.manifest
        if (!manifest) throw new Error('no manifest mod')
        const result = await manifest({
            modResults: { manifest: { $: {} } },
            modRequest: { platform: 'android', modName: 'manifest' },
        })
        expect(JSON.stringify(result.modResults)).toContain(
            'android.permission.CAMERA'
        )
    })

    it('fails prebuild with the manual step when a local model does not verify', async () => {
        const projectRoot = tempDir()
        writeFileSync(join(projectRoot, 'model.task'), 'not the model')
        const { mods } = apply({ modelPath: 'model.task' })
        const dangerous = mods.android.dangerous
        if (!dangerous) throw new Error('no dangerous mod')
        await expect(
            dangerous({
                modResults: {},
                modRequest: {
                    platform: 'android',
                    modName: 'dangerous',
                    projectRoot,
                    platformProjectRoot: join(projectRoot, 'android'),
                },
            })
        ).rejects.toThrow(/failed verification.*SHA-256/)
    })
})
