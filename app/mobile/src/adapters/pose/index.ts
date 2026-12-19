/**
 * PLACEHOLDER for `@yo/pose-native` (built in parallel). When the two branches merge,
 * this file becomes nothing but re-exports:
 *
 *     export { createPoseSource, PoseCameraView } from '@yo/pose-native'
 *     export type { PoseCameraViewProps } from '@yo/pose-native'
 *
 *     export const isPoseCameraAvailable = (): boolean => true
 *
 * Every screen and the composition root import the camera only through this module, so
 * the merge touches one file. Until then there is no camera: `start` resolves and never
 * emits a frame (the workout falls back to tap counting through the 10 Hz gate, as on a
 * device whose camera delivers nothing), and the view is an empty dark area.
 */
import type { PoseSource } from '@yo/application'
import type { PoseFrame } from '@yo/motion'
import { createElement } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'

export interface PoseCameraViewProps {
    readonly style?: StyleProp<ViewStyle>
    readonly testID?: string
}

class PlaceholderPoseSource implements PoseSource {
    async start(_onFrame: (frame: PoseFrame) => void): Promise<void> {}

    async stop(): Promise<void> {}
}

/**
 * Whether workouts may count with the camera on this build. The placeholder has no
 * camera, so exercises are counted by tapping (never silently wrong, P3).
 */
export const isPoseCameraAvailable = (): boolean => false

/** The pose source for the composition root (`PoseSource` port of `@yo/application`). */
export function createPoseSource(): PoseSource {
    return new PlaceholderPoseSource()
}

/** The live camera preview to mount while the pose source runs. */
export function PoseCameraView({ style, testID }: PoseCameraViewProps) {
    return createElement(View, {
        style: [{ flex: 1, backgroundColor: '#0A0A0A' }, style],
        accessible: true,
        accessibilityRole: 'image',
        accessibilityLabel: '카메라 미리보기',
        ...(testID !== undefined ? { testID } : {}),
    })
}
