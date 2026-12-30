import { useTheme } from '@yo/ui'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { ko } from '../copy/ko'

/** Centered system spinner, announced to VoiceOver. */
export function LoadingState() {
    const theme = useTheme()
    return (
        <View
            style={[
                styles.center,
                { backgroundColor: theme.colors.background },
            ]}
            accessible
            accessibilityLabel={ko.common.loading}
            accessibilityRole="progressbar"
        >
            <ActivityIndicator color={theme.colors.label.secondary} />
        </View>
    )
}

const styles = StyleSheet.create({
    center: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 160,
    },
})
