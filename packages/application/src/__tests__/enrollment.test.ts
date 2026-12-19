import { describe, expect, it } from 'vitest'
import { asId } from '@yo/domain'
import { Squat, StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import { createTestApplication } from '../testing'
import { seed } from './fixtures'

const clip = (randomSeed: number, reps = 6) =>
    new SyntheticPoseStream(new StepUp(0.2), { seed: randomSeed })
        .still(2000)
        .reps(reps, 2000)
        .still(2000)
        .frames()

describe('motion enrollment (spec "동작 등록")', () => {
    it('records frames from the camera port only between start and stop', async () => {
        const t = createTestApplication()
        const frames = clip(1, 2)
        expect(t.pose.emit(frames)).toBe(0)
        await t.app.recorder.start()
        await t.app.recorder.start() // idempotent
        expect(t.app.recorder.isRecording).toBe(true)
        t.pose.emit(frames.toReversed())
        const recorded = await t.app.recorder.stop()
        expect(t.app.recorder.isRecording).toBe(false)
        expect(recorded).toHaveLength(frames.length)
        expect(recorded[0]?.timestampMs).toBe(frames[0]?.timestampMs)
        expect(t.pose.running).toBe(false)
    })

    it('reference clip → draft → 5-rep trial → saved as a new template version with a reps goal', async () => {
        const t = createTestApplication()
        // A timer exercise the user wants counted: march with a time goal.
        const { exercises } = await seed(t.repos, [
            { key: 'march', sets: 2, seconds: 60 },
        ])
        const march = exercises[0]!
        const proposal = (
            await t.app.analyzeReferenceClip.execute({
                exerciseId: march.id,
                frames: clip(2),
                view: 'side',
            })
        ).unwrap()
        expect(proposal.ranked.length).toBeGreaterThan(0)
        const trial = (
            await t.app.motionTrial.execute({
                exerciseId: march.id,
                frames: clip(3, 5),
                draft: proposal.best,
                proposal,
            })
        ).unwrap()
        expect(trial.trial.counted).toBe(5)
        expect(trial.advice.kind).toBe('accept')
        const saved = (
            await t.app.saveMotionTemplate.execute({
                exerciseId: march.id,
                draft: trial.draftToSave!,
                repsGoal: { reps: 12 },
            })
        ).unwrap()
        expect(saved.template.version).toBe(1)
        expect(saved.template.isStarter()).toBe(false)
        const exercise = await t.repos.exercises.get(march.id)
        expect(exercise?.motionTemplateId).toBe(saved.template.id)
        const history = await t.repos.setPieces.historyFor(march.id)
        expect(history.all()).toHaveLength(2)
        expect(history.latest()).toMatchObject({
            target: { type: 'reps', reps: 12 },
            source: 'user',
            revision: 2,
        })
        // The camera now counts it.
        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.items[0]?.mode).toBe('camera')
    })

    it('a starter is calibrated from the trial itself and saved as its next version', async () => {
        const t = createTestApplication()
        const { exercises } = await seed(t.repos, [
            { key: 'step-up', sets: 2, reps: 10, template: 'starter' },
        ])
        const stepUp = exercises[0]!
        const trial = (
            await t.app.motionTrial.execute({
                exerciseId: stepUp.id,
                frames: clip(4, 5),
            })
        ).unwrap()
        expect(trial.advice.kind).toBe('recalibrated')
        expect(trial.trial.counted).toBe(5)
        const saved = (
            await t.app.saveMotionTemplate.execute({
                exerciseId: stepUp.id,
                draft: trial.draftToSave!,
            })
        ).unwrap()
        expect(saved.template.version).toBe(2)
        expect(saved.goal).toBeUndefined()
        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.items[0]).toMatchObject({
            mode: 'camera',
            needsTrial: false,
        })
        // Calibrated now: there is no starter left to calibrate.
        const again = await t.app.motionTrial.execute({
            exerciseId: stepUp.id,
            frames: clip(5, 5),
        })
        expect(!again.ok && again.error.code).toBe('enrollment.no_starter')
    })

    it('a trial that does not show the movement asks for another view, never accepts the starter', async () => {
        const t = createTestApplication()
        const { exercises } = await seed(t.repos, [
            { key: 'step-up', sets: 2, reps: 10, template: 'starter' },
        ])
        const still = new SyntheticPoseStream(new StepUp(0.2), { seed: 9 })
            .still(8000)
            .frames()
        const trial = (
            await t.app.motionTrial.execute({
                exerciseId: exercises[0]!.id,
                frames: still,
            })
        ).unwrap()
        expect(trial.advice.kind).toBe('changeView')
        expect(trial.draftToSave).toBeUndefined()
        const second = (
            await t.app.motionTrial.execute({
                exerciseId: exercises[0]!.id,
                frames: still,
                triedViews: ['side', 'front'],
            })
        ).unwrap()
        expect(second.advice.kind).toBe('reRecord')
    })

    it('a draft that miscounts the trial gets advice, not a template', async () => {
        const t = createTestApplication()
        const { exercises } = await seed(t.repos, [
            { key: 'march', sets: 2, seconds: 60 },
        ])
        const proposal = (
            await t.app.analyzeReferenceClip.execute({
                exerciseId: exercises[0]!.id,
                frames: clip(2),
                view: 'side',
            })
        ).unwrap()
        const squats = new SyntheticPoseStream(new Squat(), { seed: 5 })
            .still(2000)
            .reps(3, 2500)
            .still(2000)
            .frames()
        const trial = (
            await t.app.motionTrial.execute({
                exerciseId: exercises[0]!.id,
                frames: squats,
                draft: proposal.best,
                proposal,
                triedViews: ['side', 'front'],
            })
        ).unwrap()
        expect(trial.trial.matches).toBe(false)
        expect(['reRecord', 'tryNextSignal', 'recalibrated']).toContain(
            trial.advice.kind
        )
    })

    it('unknown exercises and unusable clips are errors', async () => {
        const t = createTestApplication()
        const nope = asId<'Exercise'>('ex.nope')
        expect(
            (
                await t.app.analyzeReferenceClip.execute({
                    exerciseId: nope,
                    frames: [],
                    view: 'side',
                })
            ).ok
        ).toBe(false)
        expect(
            (await t.app.motionTrial.execute({ exerciseId: nope, frames: [] }))
                .ok
        ).toBe(false)
        const { exercises } = await seed(t.repos, [
            { key: 'march', sets: 2, seconds: 60 },
        ])
        const empty = await t.app.analyzeReferenceClip.execute({
            exerciseId: exercises[0]!.id,
            frames: [],
            view: 'side',
        })
        expect(!empty.ok && empty.error.code).toBe('enrollment.no_body')
        const proposal = (
            await t.app.analyzeReferenceClip.execute({
                exerciseId: exercises[0]!.id,
                frames: clip(2),
                view: 'side',
            })
        ).unwrap()
        expect(
            (
                await t.app.saveMotionTemplate.execute({
                    exerciseId: nope,
                    draft: proposal.best,
                })
            ).ok
        ).toBe(false)
        const badGoal = await t.app.saveMotionTemplate.execute({
            exerciseId: exercises[0]!.id,
            draft: proposal.best,
            repsGoal: { reps: 0 },
        })
        expect(badGoal.ok).toBe(false)
        // Rolled back: the template was not attached.
        expect(
            (await t.repos.exercises.get(exercises[0]!.id))?.isMotionCapable()
        ).toBe(false)
    })

    it('creates a timer exercise with its first goal and lists it', async () => {
        const t = createTestApplication()
        const created = (
            await t.app.createExercise.execute({
                name: '내 운동',
                icon: 'star',
                modality: 'strength',
                muscles: [{ group: 'quads', weight: 1 }],
                goal: { sets: 2, seconds: 30, restSec: 30 },
            })
        ).unwrap()
        expect(created.exercise.kind).toBe('timer')
        const list = (await t.app.exercises.execute()).unwrap()
        expect(list[0]).toMatchObject({ hasTemplate: false, needsTrial: false })
        expect(list[0]?.goal?.target).toEqual({ type: 'time', seconds: 30 })
        const invalid = await t.app.createExercise.execute({
            name: '',
            icon: 'star',
            modality: 'strength',
            muscles: [{ group: 'quads', weight: 1 }],
            goal: { sets: 2, seconds: 30, restSec: 30 },
        })
        expect(invalid.ok).toBe(false)
        const badGoal = await t.app.createExercise.execute({
            name: '두 번째',
            icon: 'star',
            modality: 'strength',
            muscles: [{ group: 'quads', weight: 1 }],
            goal: { sets: 0, seconds: 30, restSec: 30 },
        })
        expect(badGoal.ok).toBe(false)
    })
})
