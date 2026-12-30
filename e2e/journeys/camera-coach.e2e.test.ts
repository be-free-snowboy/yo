import { KoreanCueCatalog, VoiceCuePlanner, type VoiceCue } from '@yo/coach'
import { CameraSetCoach } from '@yo/application'
import {
    ExerciseLibrary,
    type ExerciseId,
    type MotionTemplate,
} from '@yo/domain'
import { InferenceRateMonitor } from '@yo/motion'
import { describe, expect, it } from 'vitest'
import { recording } from '../harness/recordings'

/**
 * The whole coach on skeletons the real MediaPipe model read from videos of a drawn person
 * (e2e/pose-lab): from an empty picture to the end of the set, against the script's truth.
 * A drawn person proves the logic, not the accuracy on real people.
 */
const library = new ExerciseLibrary()

function coachSet(name: string, key: string, gentle = false) {
    const starter = library.all().find((e) => e.key === key)!.starter!
    const spoken: VoiceCue[] = []
    let learned = false
    const stages: string[] = []
    const coach = new CameraSetCoach({
        exerciseId: `ex.${key}` as ExerciseId,
        template: {
            ...starter,
            isStarter: () => true,
        } as unknown as MotionTemplate,
        target: 30,
        planner: new VoiceCuePlanner(
            new KoreanCueCatalog(),
            undefined as never
        ),
        rateMonitor: new InferenceRateMonitor(),
        camera: {},
        gentle,
    })
    const rec = recording(name)
    const frames = rec.frames()
    for (const frame of frames) {
        const step = coach.onFrame(frame)
        spoken.push(...step.cues)
        if (step.learned) learned = true
        const { stage } = coach.view(frame.timestampMs)
        if (stages.at(-1) !== stage) stages.push(stage)
    }
    return { rec, coach, spoken, learned, stages }
}

const texts = (cues: readonly VoiceCue[]) => cues.map((c) => c.text)

describe('camera coach on recorded skeletons', () => {
    it.each([
        ['squat-first-set', 'squat', 10],
        ['squat-shallow', 'squat', 13],
        ['squat-lean', 'squat', 12],
        ['squat-walk-off', 'squat', 10],
        ['squat-dark', 'squat', 8],
        ['step-up', 'step-up', 10],
    ] as const)(
        '%s: learns the movement and counts every full repetition',
        (name, key, full) => {
            const { rec, coach, learned } = coachSet(name, key)
            expect(rec.reps.filter((r) => r.full)).toHaveLength(full)
            expect(learned).toBe(true)
            expect(coach.counter.count).toBe(full)
        }
    )

    it('someone who only stands there is never counted', () => {
        const { coach, learned } = coachSet('stand-still', 'squat')
        expect(learned).toBe(false)
        expect(coach.counter.count).toBe(0)
    })

    it('guides into the picture, one instruction at a time, before it learns', () => {
        const { spoken, stages } = coachSet('squat-first-set', 'squat')
        expect(texts(spoken).slice(0, 5)).toEqual([
            '화면 안으로 들어와 주세요.',
            '처음이라 제가 먼저 볼게요. 편하게 다섯 번 해 보세요.',
            '발까지 보이게 한 걸음 뒤로 가 주세요.',
            '처음이라 제가 먼저 볼게요. 편하게 다섯 번 해 보세요.',
            '좋아요. 이제 제가 셀게요.',
        ])
        expect(stages.at(-1)).toBe('active')
    })

    it('says nothing about form when the form is good', () => {
        for (const [name, key] of [
            ['squat-first-set', 'squat'],
            ['squat-dark', 'squat'],
            ['step-up', 'step-up'],
        ] as const) {
            const { coach } = coachSet(name, key)
            const { reps, clean, focus } = coach.review
            expect([name, clean, focus]).toEqual([name, reps, undefined])
        }
    })

    it('corrects a forward lean and notices when it is fixed', () => {
        const { spoken, coach } = coachSet('squat-lean', 'squat')
        expect(texts(spoken).slice(-2)).toEqual([
            '가슴을 들어요.',
            '좋아요, 바로 그거예요.',
        ])
        expect(coach.review.focus).toBe('trunk')
    })

    it('asks for depth on shallow squats, but not in rehabilitation', () => {
        expect(texts(coachSet('squat-shallow', 'squat').spoken)).toContain(
            '조금 더 깊게 앉아요.'
        )
        const gentle = texts(coachSet('squat-shallow', 'squat', true).spoken)
        expect(
            gentle.filter((t) => t === '조금 더 깊게 앉아요.').length
        ).toBeLessThanOrEqual(1)
    })

    it('keeps the count when the user walks off and comes back', () => {
        const { stages, spoken } = coachSet('squat-walk-off', 'squat')
        expect(stages.join(' ')).toContain('active lost active')
        expect(texts(spoken)).toContain('다시 보여요. 이어서 해요.')
    })
})
