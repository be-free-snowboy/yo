import { Targets } from '@yo/domain'
import type { Cursor, WorkoutRunner } from './workout-runner'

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

/** Every id this schedule uses starts with this, so the app can cancel them all at once. */
export const PHASE_END_ID_PREFIX = 'yo.phase-end'

/**
 * Local notifications to pre-schedule (spec "세트가 끝나는 시각에 로컬 알림을 미리
 * 예약해, 앱이 멈춰도 소리와 진동으로 알립니다"): every deadline of the timed chain
 * ahead — countdown, timed sets and rests — up to the next camera/manual set (whose end
 * depends on the user) or the end of the workout. So the user keeps hearing the workout
 * even if the app is killed (trial #2, M2).
 *
 * Re-plan after every phase change, pause, resume or skip: cancel by
 * `PHASE_END_ID_PREFIX`, then schedule the returned list. Paused → nothing.
 */
export class PhaseEndSchedule {
    plan(runner: WorkoutRunner, now: number): PlannedNotification[] {
        const items = runner.program.items
        const name = (c: Cursor) => items[c.item]?.exercise.name ?? ''
        const label = (c: Cursor) => `${name(c)} ${c.set + 1}세트`
        const isTimed = (c: Cursor) => items[c.item]?.mode === 'timer'
        const workMs = (c: Cursor) =>
            items[c.item]?.dose.target.type === 'time'
                ? Targets.amount(items[c.item]!.dose.target) * 1000
                : 0
        const next = (c: Cursor): Cursor | undefined => {
            const item = items[c.item]
            if (item && c.set + 1 < item.dose.sets)
                return { item: c.item, set: c.set + 1 }
            return c.item + 1 < items.length
                ? { item: c.item + 1, set: 0 }
                : undefined
        }
        const id = (c: Cursor, kind: string) =>
            `${PHASE_END_ID_PREFIX}.${c.item}.${c.set}.${kind}`
        const out: PlannedNotification[] = []

        /** From the end of a timed work set at `t`, follow the chain. */
        const afterWork = (c: Cursor, t: number): void => {
            const n = next(c)
            if (!n) {
                out.push({
                    id: id(c, 'work'),
                    at: t,
                    title: '오늘 운동 끝',
                    body: `${label(c)}까지 모두 마쳤어요.`,
                })
                return
            }
            const restMs = (items[c.item]?.dose.restSec ?? 0) * 1000
            if (restMs === 0) {
                out.push({
                    id: id(c, 'work'),
                    at: t,
                    title: `${label(c)} 완료`,
                    body: `바로 ${label(n)}를 시작해요.`,
                })
                workFrom(n, t)
                return
            }
            out.push({
                id: id(c, 'work'),
                at: t,
                title: `${label(c)} 완료`,
                body: `휴식 ${restMs / 1000}초.`,
            })
            restEnd(n, t + restMs)
        }
        const restEnd = (n: Cursor, t: number): void => {
            out.push({
                id: id(n, 'rest'),
                at: t,
                title: '휴식 끝',
                body: `${label(n)}를 시작하세요.`,
            })
            workFrom(n, t)
        }
        const workFrom = (c: Cursor, t: number): void => {
            if (isTimed(c)) afterWork(c, t + workMs(c))
        }

        const s = runner.phase
        if (s.kind === 'prepare') {
            out.push({
                id: id(s.cursor, 'prepare'),
                at: s.endsAt,
                title: `${name(s.cursor)} 시작`,
                body: `${s.cursor.set + 1}세트`,
            })
            workFrom(s.cursor, s.endsAt)
        } else if (s.kind === 'work' && s.endsAt !== undefined) {
            afterWork(s.cursor, s.endsAt)
        } else if (s.kind === 'rest') {
            restEnd(s.next, s.endsAt)
        }
        return out.filter((n) => n.at > now)
    }
}
