import type { WorkoutView } from '@yo/application'
import { asId } from '@yo/domain'
import { toWorkoutModel } from '../workout-model'

const view = (over: Partial<WorkoutView>): WorkoutView => ({
    sessionId: asId('ses-1'),
    phase: 'work',
    completedSets: 0,
    plannedSets: 4,
    minimal: false,
    trialRequired: [],
    exerciseId: asId('ex.step-up'),
    exerciseName: '스텝업',
    setNumber: 1,
    setsInItem: 2,
    ...over,
})

describe('toWorkoutModel', () => {
    it('shows a countdown ring for timed work with its full duration', () => {
        const model = toWorkoutModel(
            view({
                mode: 'timer',
                target: { type: 'time', seconds: 40 },
                endsAt: 30_000,
                remainingMs: 30_000,
                progress: 0.25,
            }),
            undefined
        )
        expect(model).toMatchObject({
            kind: 'timer',
            phase: 'work',
            durationMs: 40_000,
            caption: '목표 40초',
            setLabel: '1/2세트',
        })
    })

    it('keeps the paused phase colour and freezes the remaining time', () => {
        const model = toWorkoutModel(
            view({
                phase: 'paused',
                mode: 'timer',
                remainingMs: 12_000,
                progress: 0.5,
            }),
            'rest'
        )
        expect(model).toMatchObject({
            kind: 'timer',
            phase: 'rest',
            paused: { remainingMs: 12_000 },
        })
    })

    it('counts camera reps with the camera live, and says when the body leaves the frame', () => {
        const model = toWorkoutModel(
            view({
                mode: 'camera',
                target: { type: 'reps', reps: 12 },
                count: 5,
                tracking: 'outOfFrame',
            }),
            'work'
        )
        expect(model).toMatchObject({
            kind: 'counter',
            count: 5,
            target: 12,
            cameraLive: true,
            tapToCount: false,
            status: { message: '몸이 화면 밖이에요', tone: 'warning' },
        })
    })

    it('falls back to tapping when the camera is unreliable (never silently wrong)', () => {
        const model = toWorkoutModel(
            view({ mode: 'camera', tapCounting: true, count: 3 }),
            'work'
        )
        expect(model).toMatchObject({
            kind: 'counter',
            cameraLive: false,
            tapToCount: true,
        })
        expect(model.kind === 'counter' && model.status?.message).toContain(
            '카메라 카운트가 불안정해요'
        )
    })

    it('counts by tapping until the starter template passed its trial', () => {
        const model = toWorkoutModel(
            view({ mode: 'manual', trialRequired: [asId('ex.step-up')] }),
            'work'
        )
        expect(model).toMatchObject({
            kind: 'counter',
            tapToCount: true,
            status: { tone: 'info' },
        })
    })

    it('ends with the summary', () => {
        expect(toWorkoutModel(view({ phase: 'finished' }), 'work')).toEqual({
            kind: 'finished',
            sessionId: 'ses-1',
        })
    })
})
