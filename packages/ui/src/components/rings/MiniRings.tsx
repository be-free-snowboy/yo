import { ActivityRings, type RingValues } from './ActivityRings'

export interface MiniRingsProps {
    readonly values: RingValues
    readonly size?: number
    readonly testID?: string
}

/**
 * Tiny static rings for calendar cells and week strips. Not animated (a month view
 * shows up to 42 of them) and not individually accessible — the cell describes itself.
 */
export function MiniRings({ values, size = 28, testID }: MiniRingsProps) {
    return (
        <ActivityRings
            values={values}
            size={size}
            strokeWidth={Math.max(2, size * 0.13)}
            gap={Math.max(0.5, size * 0.03)}
            animated={false}
            accessible={false}
            style={{ pointerEvents: 'none' }}
            {...(testID === undefined ? {} : { testID })}
        />
    )
}
