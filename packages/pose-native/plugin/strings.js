'use strict'

/**
 * Korean camera permission rationale written into the iOS Info.plist
 * (NSCameraUsageDescription). Must equal `CAMERA_PERMISSION_RATIONALE` in
 * src/core/strings.ts (a unit test checks).
 */
const CAMERA_PERMISSION_RATIONALE =
    '운동 횟수를 자동으로 세기 위해 카메라를 사용해요. 영상은 저장하지 않고 기기 밖으로 보내지 않으며, 골격 좌표만 사용해요.'

module.exports = { CAMERA_PERMISSION_RATIONALE }
