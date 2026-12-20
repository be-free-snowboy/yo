import Svg, { Path } from 'react-native-svg'
import { defined } from '../internal/props'
import { useTheme } from '../theme/ThemeProvider'

interface GlyphSpec {
    readonly d: string
    readonly mode: 'stroke' | 'fill'
}

/**
 * Small SF-Symbols-like glyph set drawn on a 24-pt grid. New glyphs are added to this
 * registry, not by editing components (OCP).
 */
export const GLYPHS = Object.freeze({
    chevronRight: { d: 'M9 5l7 7-7 7', mode: 'stroke' },
    chevronLeft: { d: 'M15 5l-7 7 7 7', mode: 'stroke' },
    plus: { d: 'M12 5v14M5 12h14', mode: 'stroke' },
    minus: { d: 'M5 12h14', mode: 'stroke' },
    check: { d: 'M5 12.5l4.5 4.5L19 7.5', mode: 'stroke' },
    close: { d: 'M6 6l12 12M18 6L6 18', mode: 'stroke' },
    pause: { d: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', mode: 'fill' },
    play: { d: 'M7 4.5v15l12.5-7.5z', mode: 'fill' },
    forward: { d: 'M4 5.5v13l8-6.5zM12 5.5v13l8-6.5z', mode: 'fill' },
    arrowUp: { d: 'M12 19V5M5.5 11.5L12 5l6.5 6.5', mode: 'stroke' },
    arrowDown: { d: 'M12 5v14M5.5 12.5L12 19l6.5-6.5', mode: 'stroke' },
    star: {
        d: 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z',
        mode: 'fill',
    },
    exclamation: { d: 'M12 5v9M12 18.5v.5', mode: 'stroke' },
    person: {
        d: 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM5.5 20a6.5 6.5 0 0 1 13 0',
        mode: 'stroke',
    },
    figure: {
        d: 'M12 3.5a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM8 10l4-1.5 4 1.5M12 8.5v6l-3 5.5M12 14.5l3 5.5',
        mode: 'stroke',
    },
    speed: {
        d: 'M4.5 16a7.5 7.5 0 1 1 15 0M12 16l3.5-4.5',
        mode: 'stroke',
    },
    speaker: {
        d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10',
        mode: 'stroke',
    },
    speakerSlash: {
        d: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9.5l5 5M20.5 9.5l-5 5',
        mode: 'stroke',
    },
} satisfies Record<string, GlyphSpec>)

export type IconName = keyof typeof GLYPHS

export interface IconProps {
    readonly name: IconName
    readonly size?: number
    readonly color?: string
    /** Stroke weight for outline glyphs, in 24-pt grid units. */
    readonly weight?: number
    readonly testID?: string
}

/** Decorative glyph. Hidden from accessibility: the control around it is labelled. */
export function Icon({
    name,
    size = 20,
    color,
    weight = 2.4,
    testID,
}: IconProps) {
    const { colors } = useTheme()
    const glyph: GlyphSpec = GLYPHS[name]
    const tint = color ?? colors.label.primary
    return (
        <Svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            {...defined({ testID })}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            {glyph.mode === 'stroke' ? (
                <Path
                    d={glyph.d}
                    stroke={tint}
                    strokeWidth={weight}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                />
            ) : (
                <Path d={glyph.d} fill={tint} />
            )}
        </Svg>
    )
}
