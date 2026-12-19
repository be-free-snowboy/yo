import { Button, StatusBanner, YoText, useTheme } from '@yo/ui'
import { View } from 'react-native'
import { defined } from '../presentation/defined'
import { errorMessage } from '../copy/error-copy'
import { ko } from '../copy/ko'
import type { ShownError } from '../hooks/outcome'

export interface ErrorNoticeProps {
    readonly error: ShownError
    readonly onRetry?: () => void
    readonly testID?: string
}

/** A use case's `Err` in Korean, with its stable code (for support) and an optional retry. */
export function ErrorNotice({ error, onRetry, testID }: ErrorNoticeProps) {
    const theme = useTheme()
    return (
        <View style={{ gap: theme.spacing.sm }} {...defined({ testID })}>
            <StatusBanner tone="danger" message={errorMessage(error)} />
            <YoText
                variant="caption"
                tone="tertiary"
                accessibilityLabel={`오류 코드 ${error.code}`}
            >
                {error.code}
            </YoText>
            {onRetry ? (
                <Button
                    title={ko.common.retry}
                    variant="gray"
                    onPress={onRetry}
                />
            ) : null}
        </View>
    )
}
