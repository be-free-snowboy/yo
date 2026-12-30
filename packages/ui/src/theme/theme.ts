import { darkColors, type ColorTokens } from './colors'
import {
    radii,
    spacing,
    touch,
    type RadiusTokens,
    type SpacingTokens,
    type TouchTokens,
} from './layout'
import { motion, type MotionTokens } from './motion'
import { typography, type TypographyTokens } from './typography'

/** The complete design-token set consumed by every `@yo/ui` component. */
export interface Theme {
    readonly colors: ColorTokens
    readonly typography: TypographyTokens
    readonly spacing: SpacingTokens
    readonly radii: RadiusTokens
    readonly touch: TouchTokens
    readonly motion: MotionTokens
}

export interface ThemeOverrides {
    readonly colors?: Partial<ColorTokens>
    readonly typography?: Partial<TypographyTokens>
    readonly touch?: Partial<TouchTokens>
    readonly motion?: Partial<MotionTokens>
}

/** Yo ships one appearance: the Apple Fitness dark look. */
export const darkTheme: Theme = Object.freeze({
    colors: darkColors,
    typography,
    spacing,
    radii,
    touch,
    motion,
})

/**
 * Builds a theme from `base` with group-level overrides (for tests, accessibility
 * variants or a future light appearance). Groups are merged one level deep.
 */
export function createTheme(
    overrides: ThemeOverrides = {},
    base: Theme = darkTheme
): Theme {
    return Object.freeze({
        colors: Object.freeze({ ...base.colors, ...overrides.colors }),
        typography: Object.freeze({
            ...base.typography,
            ...overrides.typography,
        }),
        spacing: base.spacing,
        radii: base.radii,
        touch: Object.freeze({ ...base.touch, ...overrides.touch }),
        motion: Object.freeze({ ...base.motion, ...overrides.motion }),
    })
}
