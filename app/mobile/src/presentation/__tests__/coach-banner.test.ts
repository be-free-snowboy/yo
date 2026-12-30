import type { CameraCoachView, WorkoutView } from '@yo/application'
import { asId } from '@yo/domain'
import { toWorkoutModel } from '../workout-model'

const banner = (
    camera: Partial<CameraCoachView>,
    over: Partial<WorkoutView> = {}
) => {
    const model = toWorkoutModel(
        {
            sessionId: asId('ses-1'),
            phase: 'work',
            mode: 'camera',
            completedSets: 0,
            plannedSets: 2,
            minimal: false,
            trialRequired: [],
            voice: true,
            cameraOpen: true,
            exerciseId: asId('ex.squat'),
            camera: {
                stage: 'active',
                posture: 'standing',
                pendingRep: false,
                ...camera,
            },
            ...over,
        },
        undefined
    )
    return model.kind === 'counter' ? model.coach : undefined
}

describe('the coach line on the run screen', () => {
    it.each([
        [{ stage: 'starting' }, '카메라를 켜는 중'],
        [{ stage: 'framing', issue: 'feetOut' }, '한 걸음 뒤로'],
        [{ stage: 'hold' }, '좋아요, 그대로'],
        [
            { stage: 'learning', learning: { seen: 2, target: 5 } },
            '편하게 5번 해 보세요 · 2/5',
        ],
        [{ stage: 'lost' }, '화면 안으로 와 주세요'],
        [{ stage: 'recovering' }, '카메라를 다시 켜는 중'],
    ] as const)('%j shows one instruction', (camera, text) => {
        expect(banner(camera)).toEqual({ text, tone: 'guide' })
    })

    it('counts down hands-free from the deadline', () => {
        expect(banner({ stage: 'countdown', startsAt: 9000 })).toMatchObject({
            startsAt: 9000,
        })
    })

    it('is quiet during good repetitions', () => {
        expect(banner({ stage: 'active' })).toBeUndefined()
    })

    it('shows the one correction, and that it worked', () => {
        const message = { cue: 'trunk', at: 0 } as const
        expect(banner({ message: { kind: 'correct', ...message } })).toEqual({
            text: '가슴을 들어요',
            tone: 'correct',
        })
        expect(banner({ message: { kind: 'fixed', ...message } })).toEqual({
            text: '좋아요, 바로 그거예요',
            tone: 'good',
        })
    })

    it('has nothing to say while paused or counted by taps', () => {
        expect(
            banner({ stage: 'framing' }, { phase: 'paused' })
        ).toBeUndefined()
        expect(
            banner({ stage: 'tapping' }, { tapCounting: true })
        ).toBeUndefined()
    })
})
