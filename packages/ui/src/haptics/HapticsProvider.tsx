import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { NoopHaptics, SafeHaptics, type HapticsPort } from './HapticsPort'

const HapticsContext = createContext<HapticsPort>(
    new SafeHaptics(new NoopHaptics())
)

export interface HapticsProviderProps {
    readonly haptics: HapticsPort
    /** Global kill switch (an in-app "haptics" setting). Defaults to on. */
    readonly enabled?: boolean
    readonly children: ReactNode
}

/** Injects the app's haptics adapter into every `@yo/ui` component below it. */
export function HapticsProvider({
    haptics,
    enabled = true,
    children,
}: HapticsProviderProps) {
    const port = useMemo<HapticsPort>(
        () => new SafeHaptics(enabled ? haptics : new NoopHaptics()),
        [haptics, enabled]
    )
    return (
        <HapticsContext.Provider value={port}>
            {children}
        </HapticsContext.Provider>
    )
}

export function useHaptics(): HapticsPort {
    return useContext(HapticsContext)
}
