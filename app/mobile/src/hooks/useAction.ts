import type { DomainError, Result } from '@yo/domain'
import { useHaptics } from '@yo/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { settle, type Settled, type ShownError } from './outcome'

export interface ActionOptions {
    /** Success haptic after the commit (default true; buttons already tap on press). */
    readonly successHaptic?: boolean
}

export interface Action {
    readonly pending: boolean
    readonly error: ShownError | undefined
    /** Runs one commit (a write use case); a second tap while pending is ignored. */
    run<T>(
        work: () => Promise<Result<T, DomainError>>,
        options?: ActionOptions
    ): Promise<Settled<T> | undefined>
    clearError(): void
}

/**
 * A screen's commit action: pending state for the button, the failure to show, and a
 * success or error haptic once the use case answers (haptics on every commit, §10).
 */
export function useAction(): Action {
    const haptics = useHaptics()
    const [pending, setPending] = useState(false)
    const [error, setError] = useState<ShownError | undefined>(undefined)
    const busy = useRef(false)
    const mounted = useRef(true)
    useEffect(
        () => () => {
            mounted.current = false
        },
        []
    )

    const run = useCallback(
        async <T>(
            work: () => Promise<Result<T, DomainError>>,
            options: ActionOptions = {}
        ): Promise<Settled<T> | undefined> => {
            if (busy.current) return undefined
            busy.current = true
            setPending(true)
            setError(undefined)
            const settled = await settle(work)
            busy.current = false
            if (!settled.ok) haptics.notify('error')
            else if (options.successHaptic ?? true) haptics.notify('success')
            if (mounted.current) {
                setPending(false)
                if (!settled.ok) setError(settled.error)
            }
            return settled
        },
        [haptics]
    )

    const clearError = useCallback(() => setError(undefined), [])
    return { pending, error, run, clearError }
}
