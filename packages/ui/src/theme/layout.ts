/** 4-pt spacing grid. */
export interface SpacingTokens {
    readonly none: number
    readonly xxs: number
    readonly xs: number
    readonly sm: number
    readonly md: number
    readonly lg: number
    readonly xl: number
    readonly xxl: number
    readonly xxxl: number
    readonly huge: number
}

/** Corner radii. iOS draws these as continuous (squircle) corners via `borderCurve`. */
export interface RadiusTokens {
    readonly sm: number
    readonly md: number
    readonly card: number
    readonly lg: number
    readonly sheet: number
    readonly pill: number
}

export interface TouchTokens {
    /** Apple HIG minimum hit target. */
    readonly minTarget: number
    /** Workout-time controls are pressed with sweaty hands from a distance: go large. */
    readonly largeTarget: number
    /** Long-press duration for "anywhere" gestures on workout screens. */
    readonly longPressMs: number
    /** Window in which a second long press counts as a double long press. */
    readonly doubleLongPressWindowMs: number
}

export const spacing: SpacingTokens = Object.freeze({
    none: 0,
    xxs: 2,
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
    huge: 48,
})

export const radii: RadiusTokens = Object.freeze({
    sm: 8,
    md: 12,
    card: 14,
    lg: 16,
    sheet: 20,
    pill: 999,
})

export const touch: TouchTokens = Object.freeze({
    minTarget: 44,
    largeTarget: 64,
    longPressMs: 600,
    doubleLongPressWindowMs: 1200,
})

/**
 * Symmetric hit slop that grows a control of `size` points up to `minTarget`, so small
 * visuals still satisfy the 44-pt rule.
 */
export function hitSlopFor(size: number, minTarget: number = touch.minTarget) {
    const pad = Math.max(0, Math.ceil((minTarget - size) / 2))
    return { top: pad, bottom: pad, left: pad, right: pad }
}
