import { describe, expect, it } from 'vitest'
import { readinessFromRaw, type PoseIssue } from '../pose-issue'
import { RawStatus } from '../raw-frame'
import { describePoseIssue, POSE_CAMERA_TEXT } from '../strings'
import { rawHeader, rawPose } from './raw-helpers'

describe('readinessFromRaw (the plugin prepare() answer)', () => {
    it('is ready on the ready status', () => {
        expect(
            readinessFromRaw(rawHeader({ status: RawStatus.ready }))
        ).toBeNull()
    })

    it('reports why the landmarker is not ready', () => {
        expect(
            readinessFromRaw(rawHeader({ status: RawStatus.modelMissing }))
        ).toBe('modelMissing')
        expect(
            readinessFromRaw(
                rawHeader({ status: RawStatus.landmarkerUnavailable })
            )
        ).toBe('landmarkerUnavailable')
    })

    it('treats anything else as a plugin this package does not know', () => {
        expect(readinessFromRaw(undefined)).toBe('pluginUnavailable')
        expect(readinessFromRaw(rawPose())).toBe('pluginUnavailable')
    })
})

describe('Korean copy', () => {
    const issues: PoseIssue[] = [
        'permissionDenied',
        'cameraUnavailable',
        'modelMissing',
        'landmarkerUnavailable',
        'unsupportedFrame',
        'inferenceFailed',
        'pluginUnavailable',
    ]

    it.each(issues)('describes %s in Korean', (issue) => {
        expect(describePoseIssue(issue)).toMatch(/[가-힣]/)
    })

    it('states the privacy promise in the permission rationale', () => {
        expect(POSE_CAMERA_TEXT.permissionRationale).toContain('저장하지 않고')
        expect(POSE_CAMERA_TEXT.permissionRationale).toContain('기기 밖으로')
    })
})
