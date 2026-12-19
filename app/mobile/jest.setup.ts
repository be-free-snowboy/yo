import { setUpTests } from 'react-native-reanimated'

setUpTests()

/**
 * The camera and MediaPipe are native-only (VisionCamera v5 / Nitro). Screen tests use
 * the package's React-Native-free core (real `createPoseSource` and frame bus) and a
 * plain view in place of the camera preview; tests can push frames through the bus.
 */
jest.mock('@yo/pose-native', () => {
    const core = jest.requireActual('@yo/pose-native/core')
    const { createElement } = jest.requireActual('react')
    const { View } = jest.requireActual('react-native')
    return {
        ...core,
        PoseCameraView: ({
            style,
            testID,
        }: {
            style?: unknown
            testID?: string
        }) =>
            createElement(View, {
                style,
                testID,
                accessible: true,
                accessibilityLabel: '카메라 미리보기',
            }),
    }
})
