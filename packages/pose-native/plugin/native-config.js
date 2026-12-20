'use strict'

const path = require('node:path')
const { CAMERA_PERMISSION_RATIONALE } = require('./strings')

/**
 * Returns the Info.plist with the camera usage description: the plugin option if
 * given, else the app's own value, else the Korean default (spec "개인정보").
 *
 * @param {Record<string, unknown>} infoPlist
 * @param {string | undefined} text
 */
function applyCameraUsage(infoPlist, text) {
    const current = infoPlist.NSCameraUsageDescription
    return {
        ...infoPlist,
        NSCameraUsageDescription:
            text ??
            (typeof current === 'string' && current.length > 0
                ? current
                : CAMERA_PERMISSION_RATIONALE),
    }
}

/**
 * Where prebuild must put the model for each platform.
 *
 * @param {{ platform: 'android' | 'ios', platformProjectRoot: string, iosProjectName?: string, fileName: string }} options
 */
function modelTargetPath({
    platform,
    platformProjectRoot,
    iosProjectName,
    fileName,
}) {
    if (platform === 'android')
        // AssetManager root, read by `context.assets.open(...)` in the Kotlin plugin.
        return path.join(
            platformProjectRoot,
            'app',
            'src',
            'main',
            'assets',
            fileName
        )
    if (!iosProjectName) throw new Error('iosProjectName is required for iOS')
    // Main bundle resource, read by `Bundle.main.path(forResource:ofType:)`.
    return path.join(platformProjectRoot, iosProjectName, fileName)
}

module.exports = { applyCameraUsage, modelTargetPath }
