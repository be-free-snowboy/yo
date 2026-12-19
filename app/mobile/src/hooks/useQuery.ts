import type { DomainError, Result } from '@yo/domain'
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type DependencyList,
} from 'react'
import { settle, type ShownError } from './outcome'

export type QueryState<T> =
    | { readonly status: 'loading' }
    | { readonly status: 'ready'; readonly value: T }
    | { readonly status: 'failed'; readonly error: ShownError }

export type Query<T> = QueryState<T> & {
    /** Loads again; the last value stays on screen meanwhile. */
    readonly reload: () => void
}

/**
 * Loads a read use case when `deps` change. A newer load always wins over an older one
 * that answers late, and nothing is set after unmount.
 */
export function useQuery<T>(
    load: () => Promise<Result<T, DomainError>>,
    deps: DependencyList
): Query<T> {
    const [state, setState] = useState<QueryState<T>>({ status: 'loading' })
    const generation = useRef(0)
    const loadRef = useRef(load)
    loadRef.current = load

    const run = useCallback(() => {
        const mine = ++generation.current
        void settle(() => loadRef.current()).then((settled) => {
            if (generation.current !== mine) return
            setState(
                settled.ok
                    ? { status: 'ready', value: settled.value }
                    : { status: 'failed', error: settled.error }
            )
        })
    }, [])

    useEffect(() => {
        run()
        return () => {
            generation.current++
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- callers pass deps
    }, deps)

    return { ...state, reload: run }
}
