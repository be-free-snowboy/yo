'use strict'

const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

/**
 * MediaPipe Pose Landmarker Lite (float16, version 1), from Google's model storage.
 * Listed under "Models" in the Pose Landmarker guide:
 * https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker
 * The checksum and size were recorded from this URL on 2026-12-19.
 */
const POSE_MODEL = Object.freeze({
    fileName: 'pose_landmarker_lite.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
    bytes: 5777746,
})

/** @param {Buffer} data */
function sha256(data) {
    return createHash('sha256').update(data).digest('hex')
}

/**
 * @param {Buffer} data
 * @param {{ sha256: string, bytes: number }} expected
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
function verifyModel(data, expected = POSE_MODEL) {
    if (data.length !== expected.bytes)
        return {
            ok: false,
            reason: `expected ${expected.bytes} bytes, got ${data.length}`,
        }
    const actual = sha256(data)
    if (actual !== expected.sha256)
        return {
            ok: false,
            reason: `sha256 ${actual} does not match ${expected.sha256}`,
        }
    return { ok: true }
}

/**
 * Returns the verified model bytes: from `localPath` when given (offline builds),
 * else from the cache, else downloaded once from `POSE_MODEL.url` into the cache.
 * Throws with the manual step when the file cannot be obtained or does not verify.
 *
 * `model` is only overridden by tests.
 *
 * @param {{ cacheDir: string, localPath?: string, fetchImpl?: typeof fetch, model?: typeof POSE_MODEL }} options
 * @returns {Promise<Buffer>}
 */
async function obtainModel({
    cacheDir,
    localPath,
    fetchImpl = fetch,
    model = POSE_MODEL,
}) {
    if (localPath) {
        const data = fs.readFileSync(localPath)
        assertVerified(data, `modelPath ${localPath}`, model)
        return data
    }
    const cached = path.join(cacheDir, `${model.sha256}.task`)
    if (fs.existsSync(cached)) {
        const data = fs.readFileSync(cached)
        if (verifyModel(data, model).ok) return data
        fs.rmSync(cached)
    }
    let data
    try {
        const response = await fetchImpl(model.url)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        data = Buffer.from(await response.arrayBuffer())
    } catch (error) {
        throw new Error(
            `[@yo/pose-native] Could not download ${model.url} (${String(
                error
            )}). ${manualStep(model)}`,
            { cause: error }
        )
    }
    assertVerified(data, model.url, model)
    fs.mkdirSync(cacheDir, { recursive: true })
    fs.writeFileSync(cached, data)
    return data
}

/**
 * @param {Buffer} data
 * @param {string} from
 * @param {typeof POSE_MODEL} model
 */
function assertVerified(data, from, model) {
    const result = verifyModel(data, model)
    if (!result.ok)
        throw new Error(
            `[@yo/pose-native] The pose model from ${from} failed verification: ${result.reason}. ${manualStep(model)}`
        )
}

/** @param {typeof POSE_MODEL} model */
function manualStep(model) {
    return (
        `Download ${model.url}, check that its SHA-256 is ${model.sha256}, ` +
        `and pass its path as the plugin option "modelPath" ` +
        `(["@yo/pose-native", { "modelPath": "./assets/models/${model.fileName}" }]).`
    )
}

/**
 * Writes `data` to `target` unless an identical file is already there.
 *
 * @param {Buffer} data
 * @param {string} target
 * @param {typeof POSE_MODEL} [model]
 */
function writeModel(data, target, model = POSE_MODEL) {
    if (fs.existsSync(target) && verifyModel(fs.readFileSync(target), model).ok)
        return
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, data)
}

module.exports = { POSE_MODEL, obtainModel, verifyModel, writeModel, sha256 }
