import { Button, Card, YoText } from '@yo/ui'
import { defined } from '../presentation/defined'
import { errorMessage } from '../copy/error-copy'
import { ko } from '../copy/ko'
import type { ShownError } from '../hooks/outcome'

export interface ErrorNoticeProps {
    readonly error: ShownError
    readonly onRetry?: () => void
    readonly testID?: string
}

/** Recovery content for a screen that could not load. */
export function ErrorNotice({ error, onRetry, testID }: ErrorNoticeProps) {
    return (
        <Card {...defined({ testID })}>
            <YoText variant="headline" accessibilityRole="header">
                {errorMessage(error)}
            </YoText>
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
        </Card>
    )
}
