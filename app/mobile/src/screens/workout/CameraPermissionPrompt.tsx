import { Button, Icon, YoText, useTheme } from '@yo/ui'
import { StyleSheet, View } from 'react-native'
import type { PoseCameraPermission } from '../../adapters/pose'
import { ko } from '../../copy/ko'

/**
 * Camera access, asked in front of the run screen when a camera set starts without it
 * (trial #5, P9) — never behind the counter. The workout waits (paused) until the user
 * allows the camera, or chooses to count this workout by tapping. After a refusal only
 * the system Settings can grant it; coming back re-reads the permission.
 */
export function CameraPermissionPrompt({
    permission,
    onCountByHand,
}: {
    readonly permission: PoseCameraPermission
    readonly onCountByHand: () => void
}) {
    const theme = useTheme()
    const target = { minHeight: theme.touch.largeTarget }
    return (
        <View
            style={[
                styles.fill,
                { padding: theme.spacing.lg, gap: theme.spacing.lg },
            ]}
            accessibilityViewIsModal
            testID="workout.cameraPermission"
        >
            <View style={[styles.center, { gap: theme.spacing.md }]}>
                <Icon name="person" size={56} color={theme.colors.accent} />
                <YoText
                    variant="title1"
                    rounded
                    align="center"
                    accessibilityRole="header"
                >
                    {ko.workout.permission.title}
                </YoText>
                <YoText variant="body" tone="secondary" align="center">
                    {permission.canRequest
                        ? ko.workout.permission.message
                        : ko.workout.permission.deniedMessage}
                </YoText>
                <YoText variant="footnote" tone="tertiary" align="center">
                    {ko.workout.permission.paused}
                </YoText>
            </View>
            <View style={{ gap: theme.spacing.md }}>
                <Button
                    title={
                        permission.canRequest
                            ? ko.workout.permission.allow
                            : ko.workout.permission.openSettings
                    }
                    size="large"
                    fullWidth
                    haptic="medium"
                    style={target}
                    onPress={() => {
                        if (permission.canRequest) void permission.request()
                        else permission.openSettings()
                    }}
                    testID="workout.cameraPermission.allow"
                />
                <Button
                    title={ko.workout.permission.byHand}
                    variant="gray"
                    size="large"
                    fullWidth
                    style={target}
                    accessibilityHint={ko.workout.permission.byHandHint}
                    onPress={onCountByHand}
                    testID="workout.cameraPermission.byHand"
                />
            </View>
        </View>
    )
}

const styles = StyleSheet.create({
    fill: { flex: 1, justifyContent: 'center' },
    center: { alignItems: 'center' },
})
