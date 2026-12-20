import type { DomainError, Result } from '@yo/domain'
import { Button, EmptyState, ThemeProvider } from '@yo/ui'
import { useEffect, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { ErrorNotice } from '../components/ErrorNotice'
import { LoadingState } from '../components/LoadingState'
import { ko } from '../copy/ko'
import { settle, type ShownError } from '../hooks/outcome'
import type { YoContainer } from './container'
import { YoProvider } from './YoProvider'

type Boot =
    | { readonly status: 'starting' }
    | { readonly status: 'ready'; readonly container: YoContainer }
    | { readonly status: 'failed'; readonly error: ShownError }

/**
 * Builds the container once (database migrations included) before any screen renders,
 * and shows a retryable error instead of a crash when start-up fails (e.g. a database
 * written by a newer build).
 */
export function AppBootstrap({
    create,
    children,
}: {
    readonly create: () => Promise<Result<YoContainer, DomainError>>
    readonly children: ReactNode
}) {
    const [boot, setBoot] = useState<Boot>({ status: 'starting' })
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        let live = true
        void settle(create).then((settled) => {
            if (!live) return
            setBoot(
                settled.ok
                    ? { status: 'ready', container: settled.value }
                    : { status: 'failed', error: settled.error }
            )
        })
        return () => {
            live = false
        }
    }, [create, attempt])

    if (boot.status === 'ready')
        return <YoProvider container={boot.container}>{children}</YoProvider>
    return (
        <ThemeProvider>
            {boot.status === 'starting' ? (
                <LoadingState />
            ) : (
                <View style={styles.failed}>
                    <EmptyState title={ko.startup.failed} />
                    <ErrorNotice error={boot.error} />
                    <Button
                        title={ko.common.retry}
                        onPress={() => {
                            setBoot({ status: 'starting' })
                            setAttempt(attempt + 1)
                        }}
                    />
                </View>
            )}
        </ThemeProvider>
    )
}

const styles = StyleSheet.create({
    failed: {
        flex: 1,
        justifyContent: 'center',
        padding: 24,
        gap: 16,
        backgroundColor: '#000',
    },
})
