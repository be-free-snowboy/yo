import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { darkTheme, type Theme } from './theme'

interface ThemeContextValue {
    readonly theme: Theme
    /** `undefined` follows the OS Reduce Motion setting. */
    readonly reduceMotion: boolean | undefined
}

const ThemeContext = createContext<ThemeContextValue>({
    theme: darkTheme,
    reduceMotion: undefined,
})

export interface ThemeProviderProps {
    readonly theme?: Theme
    /**
     * Force Reduce Motion on or off (an in-app setting, or tests). Omit to follow the
     * operating system.
     */
    readonly reduceMotion?: boolean
    readonly children: ReactNode
}

/**
 * Supplies design tokens to `@yo/ui`. Components work without a provider (they fall
 * back to `darkTheme`), so the provider is only needed to override tokens or motion.
 */
export function ThemeProvider({
    theme = darkTheme,
    reduceMotion,
    children,
}: ThemeProviderProps) {
    const value = useMemo(
        () => ({ theme, reduceMotion }),
        [theme, reduceMotion]
    )
    return (
        <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
    )
}

export function useTheme(): Theme {
    return useContext(ThemeContext).theme
}

/** @internal Read by `useMotion`; not part of the public API. */
export function useReduceMotionOverride(): boolean | undefined {
    return useContext(ThemeContext).reduceMotion
}
