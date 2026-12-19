import type { WorkoutRunner } from './workout-runner'

/**
 * State for the lock-screen / Dynamic Island Live Activity (iOS) or the ongoing
 * notification (Android). The OS counts down to `endsAt` natively, so the app does not
 * need to run for the timer to stay correct.
 */
export interface LockScreenState {
    readonly title: string
    readonly subtitle: string
    readonly phase: 'prepare' | 'work' | 'rest' | 'paused' | 'finished'
    /** Absolute deadline for timed phases (epoch ms). */
    readonly endsAt?: number
    /** Remaining ms when paused (the OS countdown must stop). */
    readonly pausedRemainingMs?: number
    readonly setNumber?: number
    readonly setsInItem?: number
    readonly completedSets: number
    readonly plannedSets: number
}

export class LockScreenProjection {
    project(runner: WorkoutRunner, now: number): LockScreenState | undefined {
        const snap = runner.snapshot(now)
        if (snap.phase === 'idle') return undefined
        const base = {
            completedSets: snap.completedSets,
            plannedSets: snap.plannedSets,
        }
        if (snap.phase === 'finished' || !snap.item) {
            return {
                ...base,
                title: '운동 완료',
                subtitle: `${snap.completedSets}/${snap.plannedSets}세트`,
                phase: 'finished',
            }
        }
        const name = snap.item.exercise.name
        const sets = `${snap.setNumber}/${snap.setsInItem}세트`
        const phase = snap.phase as LockScreenState['phase']
        const label =
            phase === 'rest'
                ? '휴식'
                : phase === 'prepare'
                  ? '준비'
                  : phase === 'paused'
                    ? '일시정지'
                    : name
        const state = runner.phase
        const timedEnd =
            state.kind === 'prepare' || state.kind === 'rest'
                ? state.endsAt
                : state.kind === 'work'
                  ? state.endsAt
                  : undefined
        return {
            ...base,
            title: label,
            subtitle: phase === 'rest' ? `다음: ${name} ${sets}` : sets,
            phase,
            setNumber: snap.setNumber as number,
            setsInItem: snap.setsInItem as number,
            ...(phase !== 'paused' && timedEnd !== undefined
                ? { endsAt: timedEnd }
                : {}),
            ...(phase === 'paused' && snap.remainingMs !== undefined
                ? { pausedRemainingMs: snap.remainingMs }
                : {}),
        }
    }
}

export interface PlannedNotification {
    readonly id: string
    readonly at: number
    readonly title: string
    readonly body: string
}

/**
 * Local notifications to pre-schedule for the current timed phase (spec: "세트가 끝나는
 * 시각에 로컬 알림을 미리 예약"), so sound and vibration fire even if the app is
 * suspended or killed. Re-plan after every phase change, pause, resume or skip.
 */
export class PhaseEndSchedule {
    plan(runner: WorkoutRunner, now: number): PlannedNotification[] {
        const s = runner.phase
        const snap = runner.snapshot(now)
        if (!snap.item) return []
        const name = snap.item.exercise.name
        if (s.kind === 'work' && s.endsAt !== undefined && s.endsAt > now) {
            return [
                {
                    id: 'yo.phase-end',
                    at: s.endsAt,
                    title: `${name} ${snap.setNumber}세트 완료`,
                    body: '휴식을 시작하세요.',
                },
            ]
        }
        if (s.kind === 'rest' && s.endsAt > now) {
            return [
                {
                    id: 'yo.phase-end',
                    at: s.endsAt,
                    title: '휴식 끝',
                    body: `${name} ${snap.setNumber}세트를 시작하세요.`,
                },
            ]
        }
        if (s.kind === 'prepare' && s.endsAt > now) {
            return [
                {
                    id: 'yo.phase-end',
                    at: s.endsAt,
                    title: `${name} 시작`,
                    body: `${snap.setNumber}세트`,
                },
            ]
        }
        return []
    }
}
