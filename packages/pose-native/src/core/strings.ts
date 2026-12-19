import type { PoseIssue } from './pose-issue'

/**
 * Korean copy for the camera permission and the camera's states. The permission
 * rationale restates the spec's privacy promise (mvp-spec.md, "개인정보": 영상은
 * 저장하지 않고 골격 좌표만 보관 — 카메라 영상이 기기 밖으로 나가지 않음) and its
 * purpose (P1: 횟수 세기를 앱이 대신). The config plugin writes the same rationale
 * into the iOS Info.plist (`plugin/strings.js` must stay identical; a test checks).
 */
export const CAMERA_PERMISSION_RATIONALE =
    '운동 횟수를 자동으로 세기 위해 카메라를 사용해요. 영상은 저장하지 않고 기기 밖으로 보내지 않으며, 골격 좌표만 사용해요.'

export const POSE_CAMERA_TEXT = {
    permissionTitle: '카메라 권한이 필요해요',
    permissionRationale: CAMERA_PERMISSION_RATIONALE,
    permissionAllow: '카메라 허용',
    permissionOpenSettings: '설정에서 허용하기',
    unavailableTitle: '카메라를 사용할 수 없어요',
    unavailableHint: '탭해서 세기로 운동을 계속할 수 있어요.',
} as const

/** One line explaining an issue to the user (Korean). */
export function describePoseIssue(issue: PoseIssue): string {
    switch (issue) {
        case 'permissionDenied':
            return '카메라 권한이 꺼져 있어요. 설정에서 카메라를 허용해 주세요.'
        case 'permissionNotDetermined':
            return '카메라 권한을 아직 허용하지 않았어요.'
        case 'cameraUnavailable':
            return '전면 카메라를 사용할 수 없어요.'
        case 'modelMissing':
        case 'landmarkerUnavailable':
        case 'pluginUnavailable':
            return '자세 인식 기능을 불러오지 못했어요.'
        case 'unsupportedFrame':
        case 'inferenceFailed':
            return '자세 인식이 잠시 멈췄어요.'
    }
}
