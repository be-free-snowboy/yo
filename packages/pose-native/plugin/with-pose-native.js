'use strict'

const path = require('node:path')
const {
    AndroidConfig,
    IOSConfig,
    createRunOncePlugin,
    withAndroidManifest,
    withDangerousMod,
    withInfoPlist,
    withXcodeProject,
} = require('expo/config-plugins')
const pkg = require('../package.json')
const { POSE_MODEL, obtainModel, writeModel } = require('./model')
const { applyCameraUsage, modelTargetPath } = require('./native-config')

/**
 * Expo config plugin for @yo/pose-native.
 *
 * - iOS: NSCameraUsageDescription (Korean rationale), and the pose model as a
 *   bundle resource of the app target.
 * - Android: the CAMERA permission, and the pose model in app/src/main/assets.
 * - The model (`pose_landmarker_lite.task`) is downloaded once from Google's model
 *   storage at prebuild time and verified against a recorded SHA-256, or taken from
 *   the `modelPath` option for offline builds. It is never committed.
 *
 * MediaPipe itself is linked by the package's podspec (CocoaPods
 * `MediaPipeTasksVision`) and android/build.gradle (`com.google.mediapipe:tasks-vision`),
 * through React Native autolinking; nothing to add here.
 *
 * Options: `{ cameraPermissionText?: string, modelPath?: string }` (`modelPath`
 * relative to the app's project root).
 *
 * @type {import('expo/config-plugins').ConfigPlugin<{ cameraPermissionText?: string, modelPath?: string } | void>}
 */
const withPoseNative = (config, props) => {
    const options = props ?? {}
    let next = withInfoPlist(config, (c) => {
        c.modResults = applyCameraUsage(
            c.modResults,
            options.cameraPermissionText
        )
        return c
    })
    next = withAndroidManifest(next, (c) => {
        AndroidConfig.Permissions.ensurePermission(
            c.modResults,
            'android.permission.CAMERA'
        )
        return c
    })
    next = withDangerousMod(next, [
        'android',
        async (c) => {
            const data = await modelFor(c.modRequest.projectRoot, options)
            writeModel(
                data,
                modelTargetPath({
                    platform: 'android',
                    platformProjectRoot: c.modRequest.platformProjectRoot,
                    fileName: POSE_MODEL.fileName,
                })
            )
            return c
        },
    ])
    next = withDangerousMod(next, [
        'ios',
        async (c) => {
            const data = await modelFor(c.modRequest.projectRoot, options)
            writeModel(
                data,
                modelTargetPath({
                    platform: 'ios',
                    platformProjectRoot: c.modRequest.platformProjectRoot,
                    iosProjectName: IOSConfig.XcodeUtils.getProjectName(
                        c.modRequest.projectRoot
                    ),
                    fileName: POSE_MODEL.fileName,
                })
            )
            return c
        },
    ])
    next = withXcodeProject(next, (c) => {
        const projectName = IOSConfig.XcodeUtils.getProjectName(
            c.modRequest.projectRoot
        )
        // Skips silently when the file is already in the group.
        IOSConfig.XcodeUtils.addResourceFileToGroup({
            filepath: path.join(projectName, POSE_MODEL.fileName),
            groupName: projectName,
            project: c.modResults,
            isBuildFile: true,
        })
        return c
    })
    return next
}

/**
 * @param {string} projectRoot
 * @param {{ modelPath?: string }} options
 */
function modelFor(projectRoot, options) {
    return obtainModel({
        cacheDir: path.join(
            projectRoot,
            'node_modules',
            '.cache',
            'yo-pose-native'
        ),
        ...(options.modelPath
            ? { localPath: path.resolve(projectRoot, options.modelPath) }
            : {}),
    })
}

module.exports = createRunOncePlugin(withPoseNative, pkg.name, pkg.version)
