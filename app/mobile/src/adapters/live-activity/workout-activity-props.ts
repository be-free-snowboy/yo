import type { LockScreenState } from '@yo/coach'

/**
 * What the lock screen shows, as plain JSON (Live Activity content and the Android
 * ongoing notification are serialized). Times are epoch ms.
 */
export interface WorkoutActivityProps {
    readonly title: string
    readonly subtitle: string
    readonly phaseLabel: string
    /** `#RRGGBB` of the phase (work green, rest blue …). */
    readonly tint: string
    /** Timed phases: the OS counts down from `countFrom` to `endsAt` by itself. */
    readonly countFrom?: number
    readonly endsAt?: number
    /** Paused (or untimed) phases show this text instead of a running timer. */
    readonly staticTime?: string
    readonly progressText: string
}

const PHASE: Readonly<
    Record<LockScreenState['phase'], { label: string; tint: string }>
> = {
    prepare: { label: '준비', tint: '#FFD60A' },
    work: { label: '운동', tint: '#92E82A' },
    rest: { label: '휴식', tint: '#1EEAEF' },
    paused: { label: '일시정지', tint: '#8E8E93' },
    finished: { label: '완료', tint: '#FA114F' },
}

const clock = (ms: number) => {
    const total = Math.max(0, Math.ceil(ms / 1000))
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Maps the coach's lock-screen projection into the activity's JSON props. */
export function toWorkoutActivityProps(
    state: LockScreenState,
    now: number
): WorkoutActivityProps {
    const phase = PHASE[state.phase]
    const timed =
        state.endsAt !== undefined &&
        state.phase !== 'paused' &&
        state.endsAt > now
    return {
        title: state.title,
        subtitle: state.subtitle,
        phaseLabel: phase.label,
        tint: phase.tint,
        progressText: `${state.completedSets}/${state.plannedSets}세트`,
        ...(timed && state.endsAt !== undefined
            ? { countFrom: now, endsAt: state.endsAt }
            : {}),
        ...(state.pausedRemainingMs !== undefined
            ? { staticTime: clock(state.pausedRemainingMs) }
            : {}),
    }
}
