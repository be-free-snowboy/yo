import { readableOn, withAlpha, type ColorTokens } from '../../theme/colors'

/** iOS button styles (UIButton.Configuration). */
export type ButtonVariant = 'filled' | 'tinted' | 'gray' | 'plain'

export interface ButtonColors {
    readonly background: string
    readonly foreground: string
}

/**
 * Maps a variant and tint to colours. Kept separate from the component so new variants
 * are one entry here (OCP) and the mapping is unit-tested.
 */
export function buttonColors(
    variant: ButtonVariant,
    tint: string,
    colors: ColorTokens
): ButtonColors {
    switch (variant) {
        case 'filled':
            return { background: tint, foreground: readableOn(tint) }
        case 'tinted':
            return { background: safeAlpha(tint, 0.2), foreground: tint }
        case 'gray':
            return { background: colors.elevated, foreground: tint }
        case 'plain':
            return { background: 'transparent', foreground: tint }
    }
}

function safeAlpha(color: string, alpha: number): string {
    return /^#[0-9a-f]{6}$/i.test(color) ? withAlpha(color, alpha) : color
}
