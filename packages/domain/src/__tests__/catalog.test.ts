import { describe, expect, it } from 'vitest'
import {
    Exercise,
    GoalHistory,
    MuscleLoads,
    SetPiece,
    SignalSpecs,
    Targets,
    asId,
    mirrorLandmark,
    isLandmarkIndex,
    Landmark,
    isBodyArea,
    isEquipment,
} from '../index'
import {
    day,
    motionExercise,
    repsPiece,
    shape,
    template,
    timerExercise,
} from './fixtures'

describe('Exercise', () => {
    it('creates a timer exercise by default and normalizes inputs', () => {
        const ex = timerExercise({
            name: '  플랭크 ',
            equipment: ['mat', 'mat'],
        })
        expect(ex.kind).toBe('timer')
        expect(ex.name).toBe('플랭크')
        expect(ex.equipment).toEqual(['mat'])
        expect(ex.isMotionCapable()).toBe(false)
        expect(ex.primaryMuscles()).toEqual(['core'])
        expect(ex.weightFor('shoulders')).toBe(0.5)
        expect(ex.weightFor('quads')).toBe(0)
        expect(Object.isFrozen(ex)).toBe(true)
    })

    it('enforces kind ⇔ template', () => {
        const bad = Exercise.create({
            ...timerExercise().toInput(),
            kind: 'motion',
        })
        expect(!bad.ok && bad.error.code).toBe('exercise.kind_template')
        const bad2 = Exercise.create({
            ...timerExercise().toInput(),
            kind: 'timer',
            motionTemplateId: asId('t'),
        })
        expect(bad2.ok).toBe(false)
        const inferred = Exercise.create({
            ...timerExercise().toInput(),
            kind: undefined as never,
            motionTemplateId: asId('t'),
        })
        expect(inferred.unwrap().kind).toBe('motion')
    })

    it('attaches and detaches motion templates', () => {
        const motion = timerExercise().withMotionTemplate(asId('tpl-1'))
        expect(motion.isMotionCapable()).toBe(true)
        expect(motion.motionTemplateId).toBe('tpl-1')
        const back = motion.withoutMotionTemplate()
        expect(back.kind).toBe('timer')
        expect(back.motionTemplateId).toBeUndefined()
        expect('motionTemplateId' in back).toBe(false)
    })

    it('validates names, icons, muscles, equipment, areas and limits', () => {
        const input = timerExercise().toInput()
        const cases: [Partial<typeof input>, string][] = [
            [{ name: ' ' }, 'exercise.name'],
            [{ name: 'x'.repeat(41) }, 'exercise.name'],
            [{ icon: '' }, 'exercise.icon'],
            [{ muscles: [{ group: 'wings', weight: 1 }] }, 'muscle.group'],
            [{ muscles: [{ group: 'core', weight: 0.7 }] }, 'muscle.weight'],
            [
                {
                    muscles: [
                        { group: 'core', weight: 1 },
                        { group: 'core', weight: 0.5 },
                    ],
                },
                'muscle.duplicate',
            ],
            [
                { muscles: [{ group: 'core', weight: 0.5 }] },
                'muscle.primary_required',
            ],
            [{ equipment: ['rocket'] }, 'exercise.equipment'],
            [{ loads: ['elbow'] }, 'exercise.loads'],
            [
                { progression: { repFloor: 15, repCap: 15 } },
                'exercise.progression',
            ],
            [{ progression: { maxSets: 0 } }, 'exercise.progression'],
            [{ progression: { maxSets: 11 } }, 'exercise.progression'],
            [
                { progression: { easierVariantId: asId('ex-plank') } },
                'exercise.progression',
            ],
        ]
        for (const [override, code] of cases) {
            const r = Exercise.create({ ...input, ...override })
            expect(!r.ok && r.error.code, JSON.stringify(override)).toBe(code)
        }
    })

    it('answers contraindication and equipment questions', () => {
        const ex = timerExercise()
        expect(ex.isContraindicatedFor(['shoulder'])).toBe(true)
        expect(ex.isContraindicatedFor(['knee'])).toBe(false)
        expect(ex.isDoableWith(['mat', 'chair'])).toBe(true)
        expect(ex.isDoableWith([])).toBe(false)
    })

    it('renames through validation', () => {
        expect(timerExercise().rename('사이드 플랭크').unwrap().name).toBe(
            '사이드 플랭크'
        )
        expect(timerExercise().rename('').ok).toBe(false)
    })
})

describe('MuscleLoads', () => {
    it('accepts primary and secondary loads', () => {
        expect(
            MuscleLoads.parse([
                { group: 'glutes', weight: 1 },
                { group: 'core', weight: 0.5 },
            ]).unwrap()
        ).toHaveLength(2)
    })
})

describe('MotionTemplate', () => {
    it('creates valid templates and counts frames', () => {
        const t = template().unwrap()
        expect(t.frameCount).toBe(2)
        const source = new Float32Array(99).fill(1)
        const copy = template({ frames: source }).unwrap()
        source[0] = 42
        expect(copy.frames[0]).toBe(1)
        expect(t.signal.joints).toEqual([23])
        const next = t
            .nextVersion({
                id: asId('tpl-2'),
                thresholds: { low: 0.1, high: 0.3 },
            })
            .unwrap()
        expect(next.version).toBe(2)
        expect(next.exerciseId).toBe(t.exerciseId)
    })

    it('rejects invalid templates', () => {
        const cases: [Parameters<typeof template>[0], string][] = [
            [{ version: 0 }, 'template.version'],
            [{ fps: 0 }, 'template.fps'],
            [{ frames: new Float32Array(10) }, 'template.frames'],
            [
                { frames: new Float32Array(99).fill(Number.NaN) },
                'template.frames',
            ],
            [{ thresholds: { low: 0.3, high: 0.1 } }, 'template.thresholds'],
            [{ repMs: { min: 100, max: 50 } }, 'template.rep_ms'],
            [{ refRange: 0 }, 'template.ref_range'],
            [{ restSide: 'middle' as never }, 'template.rest_side'],
            [{ view: 'top' as never }, 'template.view'],
            [
                { signal: { kind: 'angle', joints: [1, 2], side: 'L' } },
                'signal.joints',
            ],
            [
                { signal: { kind: 'speed' as never, joints: [1], side: 'L' } },
                'signal.kind',
            ],
            [
                { signal: { kind: 'height', joints: [40], side: 'L' } },
                'signal.joints',
            ],
            [
                {
                    signal: {
                        kind: 'height',
                        joints: [23],
                        side: 'both' as never,
                    },
                },
                'signal.side',
            ],
        ]
        for (const [override, code] of cases) {
            const r = template(override)
            expect(!r.ok && r.error.code, code).toBe(code)
        }
    })
})

describe('pose helpers', () => {
    it('mirrors landmarks and keys signals', () => {
        expect(mirrorLandmark(Landmark.LEFT_HIP)).toBe(Landmark.RIGHT_HIP)
        expect(mirrorLandmark(Landmark.RIGHT_KNEE)).toBe(Landmark.LEFT_KNEE)
        expect(mirrorLandmark(Landmark.NOSE)).toBe(Landmark.NOSE)
        expect(isLandmarkIndex(33)).toBe(false)
        expect(
            SignalSpecs.parse({ kind: 'constructor', joints: [1], side: 'L' })
                .ok
        ).toBe(false)
        const a = SignalSpecs.parse({
            kind: 'angle',
            joints: [23, 25, 27],
            side: 'avg',
        }).unwrap()
        expect(SignalSpecs.key(a)).toBe('angle:23-25-27:avg')
        expect(SignalSpecs.equals(a, { ...a })).toBe(true)
        expect(isEquipment('mat') && !isEquipment('x')).toBe(true)
        expect(isBodyArea('knee') && !isBodyArea('x')).toBe(true)
    })
})

describe('SetPiece', () => {
    it('creates time targets for any exercise and reps only for motion-capable ones', () => {
        const time = SetPiece.forTime(
            asId('sp-1'),
            timerExercise(),
            40,
            shape()
        ).unwrap()
        expect(time.target).toEqual({ type: 'time', seconds: 40 })
        expect(time.amount).toBe(40)
        expect(time.volume()).toBe(120)
        const reps = repsPiece(12)
        expect(reps.target).toEqual({ type: 'reps', reps: 12 })
        // @ts-expect-error — a timer exercise cannot receive a repetition target.
        SetPiece.forReps(asId('sp-x'), timerExercise(), 10, shape())
    })

    it('validates bounds', () => {
        const ex = timerExercise()
        expect(SetPiece.forTime(asId('a'), ex, 4, shape()).ok).toBe(false)
        expect(SetPiece.forTime(asId('a'), ex, 30, shape({ sets: 0 })).ok).toBe(
            false
        )
        expect(
            SetPiece.forTime(asId('a'), ex, 30, shape({ sets: 2.5 })).ok
        ).toBe(false)
        expect(
            SetPiece.forTime(asId('a'), ex, 30, shape({ restSec: 601 })).ok
        ).toBe(false)
        expect(
            SetPiece.forTime(
                asId('a'),
                ex,
                30,
                shape({ reason: 'x'.repeat(121) })
            ).ok
        ).toBe(false)
        expect(
            SetPiece.forReps(asId('a'), motionExercise(), 201, shape()).ok
        ).toBe(false)
        expect(
            SetPiece.forTime(
                asId('a'),
                ex,
                30,
                shape({ reason: '  ' })
            ).unwrap().reason
        ).toBeUndefined()
    })

    it('revises into a new version without mutating the old one', () => {
        const v1 = repsPiece(15)
        const v2 = v1
            .revise(
                asId('sp-step-2'),
                { target: { type: 'reps', reps: 17 } },
                {
                    validFrom: day('2026-12-21'),
                    source: 'rule',
                    reason: '3세트 모두 여유 있게 달성',
                },
                motionExercise()
            )
            .unwrap()
        expect(v1.amount).toBe(15)
        expect(v2.amount).toBe(17)
        expect(v2.sets).toBe(3)
        expect(v2.source).toBe('rule')
        expect(v2.reason).toBe('3세트 모두 여유 있게 달성')
        expect(v2.sameGoalAs(v1)).toBe(false)
        expect(
            v2
                .revise(
                    asId('sp-3'),
                    {},
                    { validFrom: day('2026-12-28'), source: 'user' },
                    motionExercise()
                )
                .unwrap()
                .sameGoalAs(v2)
        ).toBe(true)
    })

    it('guards revisions', () => {
        const v1 = repsPiece()
        expect(
            v1.revise(
                asId('x'),
                {},
                { validFrom: day('2026-12-01'), source: 'user' },
                motionExercise()
            ).ok
        ).toBe(false)
        expect(
            v1.revise(
                asId('x'),
                {},
                { validFrom: day('2026-12-21'), source: 'user' },
                timerExercise()
            ).ok
        ).toBe(false)
        const time = SetPiece.forTime(
            asId('sp-1'),
            timerExercise(),
            40,
            shape()
        ).unwrap()
        const r = time.revise(
            asId('x'),
            { target: { type: 'reps', reps: 5 } },
            { validFrom: day('2026-12-21'), source: 'ai' },
            timerExercise()
        )
        expect(!r.ok && r.error.code).toBe('set_piece.reps_need_template')
    })

    it('restores historical versions as recorded, even after the template is gone (M6)', () => {
        const props = repsPiece().toProps()
        expect(SetPiece.restore(props, motionExercise()).ok).toBe(true)
        const detached = motionExercise().withoutMotionTemplate()
        const restored = SetPiece.restore(props, detached).unwrap()
        expect(restored.amount).toBe(15)
        expect(restored.isCompatibleWith(detached)).toBe(false)
        expect(restored.isCompatibleWith(motionExercise())).toBe(true)
        expect(SetPiece.restore(props, timerExercise()).ok).toBe(false)
        const bad: [Partial<typeof props>, string][] = [
            [{ revision: 0 }, 'set_piece.revision'],
            [{ revision: 2 }, 'set_piece.supersedes'],
            [{ supersedes: asId('x') }, 'set_piece.supersedes'],
            [{ source: 'robot' as never }, 'set_piece.source'],
            [{ target: { type: 'distance' } as never }, 'set_piece.target'],
        ]
        for (const [override, code] of bad) {
            const r = SetPiece.restore(
                { ...props, ...override },
                motionExercise()
            )
            expect(!r.ok && r.error.code, code).toBe(code)
        }
    })

    it('numbers revisions and links each version to the one it supersedes (M5)', () => {
        const v1 = repsPiece()
        expect([v1.revision, v1.supersedes]).toEqual([1, undefined])
        const v2 = v1
            .revise(
                asId('sp-2'),
                { sets: 4 },
                { validFrom: day('2026-12-14'), source: 'rule' },
                motionExercise()
            )
            .unwrap()
        expect([v2.revision, v2.supersedes]).toEqual([2, 'sp-step-1'])
        expect(
            v2.revise(
                asId('sp-2'),
                {},
                { validFrom: day('2026-12-14'), source: 'user' },
                motionExercise()
            ).ok
        ).toBe(false)
    })

    it('Targets helpers', () => {
        expect(Targets.withAmount({ type: 'time', seconds: 1 }, 30)).toEqual({
            type: 'time',
            seconds: 30,
        })
        expect(Targets.withAmount({ type: 'reps', reps: 1 }, 9)).toEqual({
            type: 'reps',
            reps: 9,
        })
        expect(Targets.describe({ type: 'reps', reps: 9 })).toBe('9회')
        expect(Targets.describe({ type: 'time', seconds: 40 })).toBe('40초')
        expect(
            Targets.equals(
                { type: 'reps', reps: 9 },
                { type: 'time', seconds: 9 }
            )
        ).toBe(false)
    })
})

describe('GoalHistory', () => {
    it('answers the goal at a date and lists changes', () => {
        const v1 = repsPiece(15)
        const v2 = v1
            .revise(
                asId('sp-2'),
                { target: { type: 'reps', reps: 17 } },
                { validFrom: day('2026-12-21'), source: 'rule' },
                motionExercise()
            )
            .unwrap()
        const history = new GoalHistory(v1.exerciseId, [v2, v1])
        expect(history.currentAt(day('2026-12-13'))).toBeUndefined()
        expect(history.currentAt(day('2026-12-15'))?.amount).toBe(15)
        expect(history.currentAt(day('2026-12-21'))?.amount).toBe(17)
        expect(history.latest()?.id).toBe('sp-2')
        expect(
            history
                .changesBetween(day('2026-12-14'), day('2026-12-27'))
                .map((v) => v.id)
        ).toEqual(['sp-2'])
        const v3 = v2
            .revise(
                asId('sp-3'),
                { sets: 4 },
                { validFrom: day('2026-12-28'), source: 'user' },
                motionExercise()
            )
            .unwrap()
        expect(history.append(v3).all()).toHaveLength(3)
        expect(() => new GoalHistory(asId('other'), [v1])).toThrow(
            /mixes exercises/
        )
    })

    it('orders same-day versions by revision whatever the load order, and rejects duplicate revisions (M5)', () => {
        const v1 = repsPiece(15)
        const sameDay = (from: typeof v1, id: string, reps: number) =>
            from
                .revise(
                    asId(id),
                    { target: { type: 'reps', reps } },
                    { validFrom: day('2026-12-21'), source: 'user' },
                    motionExercise()
                )
                .unwrap()
        const v2 = sameDay(v1, 'sp-2', 16)
        const v3 = sameDay(v2, 'sp-3', 18)
        for (const order of [
            [v3, v2, v1],
            [v2, v3, v1],
            [v1, v3, v2],
        ]) {
            const history = new GoalHistory(v1.exerciseId, order)
            expect(history.currentAt(day('2026-12-21'))?.id).toBe('sp-3')
            expect(history.all().map((v) => v.revision)).toEqual([1, 2, 3])
        }
        const clash = sameDay(v1, 'sp-2b', 20)
        expect(() => new GoalHistory(v1.exerciseId, [v1, v2, clash])).toThrow(
            /revision 2/
        )
    })
})
