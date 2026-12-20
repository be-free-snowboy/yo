import type { DomainError, Result } from '@yo/domain'
import { useHaptics } from '@yo/ui'
import { useNavigation } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNotification } from '../components/Notifications'
import { errorNotification } from '../copy/error-copy'
import { settle, type Settled } from './outcome'

interface ActionOptions<T> {
    /** Success haptic after the commit (default true; buttons already tap on press). */
    readonly successHaptic?: boolean
    readonly successMessage?: string | ((value: T) => string)
}

export interface Action {
    readonly pending: boolean
    /** Runs one commit (a write use case); a second tap while pending is ignored. */
    run<T>(
        work: () => Promise<Result<T, DomainError>>,
        options?: ActionOptions<T>
    ): Promise<Settled<T> | undefined>
}

/**
 * A screen's commit action: pending state for the button, the failure to show, and a
 * success or error haptic once the use case answers (haptics on every commit, §10).
 */
export function useAction(): Action {
    const haptics = useHaptics()
    const navigation = useNavigation()
    const notify = useNotification()
    const [pending, setPending] = useState(false)
    const busy = useRef(false)
    const mounted = useRef(true)
    const dismissError = useRef<() => void>(undefined)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
            dismissError.current?.()
        }
    }, [])

    const run = useCallback(
        async <T>(
            work: () => Promise<Result<T, DomainError>>,
            options: ActionOptions<T> = {}
        ): Promise<Settled<T> | undefined> => {
            if (busy.current) return undefined
            busy.current = true
            setPending(true)
            dismissError.current?.()
            dismissError.current = undefined
            const settled = await settle(work)
            busy.current = false
            if (!settled.ok) haptics.notify('error')
            else if (options.successHaptic ?? true) haptics.notify('success')
            if (mounted.current) {
                setPending(false)
                if (navigation.isFocused()) {
                    if (!settled.ok) {
                        dismissError.current = notify(
                            errorNotification(settled.error)
                        )
                    } else if (options.successMessage) {
                        const message =
                            typeof options.successMessage === 'function'
                                ? options.successMessage(settled.value)
                                : options.successMessage
                        notify({ message, tone: 'success' })
                    }
                }
            }
            return settled
        },
        [haptics, navigation, notify]
    )

    return { pending, run }
}
