import { useFocusEffect } from 'expo-router'
import { useCallback, useRef } from 'react'

/** Reloads a query whenever the screen comes back into focus (not on the first focus). */
export function useFocusReload(reload: () => void): void {
    const first = useRef(true)
    useFocusEffect(
        useCallback(() => {
            if (first.current) {
                first.current = false
                return
            }
            reload()
        }, [reload])
    )
}
