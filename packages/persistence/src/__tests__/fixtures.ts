import {
    ActionPlans,
    asId,
    Exercise,
    LANDMARK_COUNT,
    LocalDate,
    MotionTemplate,
    PainScore,
    ReadinessChecks,
    Rpe,
    Session,
    SetLogs,
    SetPiece,
    TEMPLATE_STRIDE,
    UserProfile,
    WeekPlan,
    emptyWeekDays,
    type ActionPlan,
    type Clock,
    type ExerciseId,
    type MotionCapableExercise,
    type PlanId,
    type SessionId,
    type SetLog,
    type SetPieceId,
    type TemplateId,
    type Weekday,
} from '@yo/domain'
import { NodeSqliteDatabase } from '../node'
import { MigrationRunner } from '../schema/migration-runner'
import { YO_MIGRATIONS } from '../schema/migrations'

/** A migrated in-memory database. */
export async function freshDb(location = ':memory:') {
    const db = NodeSqliteDatabase.open(location)
    ;(await new MigrationRunner(YO_MIGRATIONS).migrate(db)).unwrap()
    return db
}

export const fixedClock = (now = 1_766_000_000_000): Clock => ({
    now: () => now,
    today: () => LocalDate.fromInstant(now, 540),
    offsetMinutesAt: () => 540,
})

export const exerciseId = (raw: string) => asId<'Exercise'>(raw)
export const templateId = (raw: string) => asId<'MotionTemplate'>(raw)
export const pieceId = (raw: string) => asId<'SetPiece'>(raw)
export const planId = (raw: string) => asId<'WeekPlan'>(raw)
export const sessionId = (raw: string) => asId<'Session'>(raw)
export const d = (raw: string) => LocalDate.of(raw)

export function timerExercise(
    id = 'ex.plank',
    overrides: Partial<Parameters<typeof Exercise.create>[0]> = {}
): Exercise {
    return Exercise.create({
        id: exerciseId(id),
        name: '플랭크',
        icon: 'figure.core.training',
        modality: 'isometric',
        muscles: [
            { group: 'core', weight: 1 },
            { group: 'shoulders', weight: 0.5 },
        ],
        equipment: ['mat'],
        loads: ['lowerBack'],
        progression: { timeCapSec: 90 },
        ...overrides,
    }).unwrap()
}

/** A complete exercise with every optional field present. */
export function stepUpExercise(
    id = 'ex.step-up',
    templateRef = templateId('tpl.step-up.1')
): MotionCapableExercise {
    return Exercise.create({
        id: exerciseId(id),
        name: '스텝업',
        icon: 'figure.step.training',
        modality: 'strength',
        muscles: [
            { group: 'quads', weight: 1 },
            { group: 'glutes', weight: 1 },
            { group: 'calves', weight: 0.5 },
        ],
        equipment: ['stepBox'],
        loads: ['knee', 'ankle'],
        progression: {
            repFloor: 6,
            repCap: 20,
            maxSets: 4,
            easierVariantId: exerciseId('ex.marching'),
            harderVariantId: exerciseId('ex.lunge'),
        },
        motionTemplateId: templateRef,
        libraryKey: 'step-up',
    })
        .unwrap()
        .withMotionTemplate(templateRef)
}

/** Frames that exercise float corner cases: negatives, tiny, huge, -0, fractions. */
export function sampleFrames(frameCount = 3): Float32Array {
    const size = LANDMARK_COUNT * TEMPLATE_STRIDE
    const frames = new Float32Array(frameCount * size)
    for (let i = 0; i < frames.length; i++)
        frames[i] = Math.fround(Math.sin(i * 0.37) * 10 ** ((i % 7) - 3))
    frames[0] = -0
    frames[1] = 1.401298464324817e-45 // smallest subnormal
    frames[2] = 3.4028234663852886e38 // FLT_MAX
    return frames
}

export function template(
    exercise: ExerciseId = exerciseId('ex.step-up'),
    id = 'tpl.step-up.1',
    version = 1,
    frames = sampleFrames()
): MotionTemplate {
    return MotionTemplate.create({
        id: templateId(id),
        exerciseId: exercise,
        version,
        view: 'side',
        fps: 29.97,
        frames,
        signal: { kind: 'height', joints: [23, 24], side: 'avg' },
        thresholds: { low: 0.1234567, high: 0.4 },
        restSide: 'low',
        repMs: { min: 400, max: 4000 },
        refRange: 0.33,
    }).unwrap()
}

export function timeGoal(
    exercise: Exercise,
    id: string,
    validFrom: string,
    seconds = 30,
    extra: { reason?: string; source?: 'user' | 'rule' | 'ai' } = {}
): SetPiece {
    return SetPiece.forTime(pieceId(id), exercise, seconds, {
        sets: 3,
        restSec: 45,
        validFrom: d(validFrom),
        source: extra.source ?? 'user',
        ...(extra.reason !== undefined ? { reason: extra.reason } : {}),
    }).unwrap()
}

export function repsGoal(
    exercise: MotionCapableExercise,
    id: string,
    validFrom: string,
    reps = 10
): SetPiece {
    return SetPiece.forReps(pieceId(id), exercise, reps, {
        sets: 2,
        restSec: 60,
        validFrom: d(validFrom),
        source: 'rule',
        reason: '3세트 모두 여유 있게 달성',
    }).unwrap()
}

export function plan(
    id: string,
    weekStart: string,
    status: 'proposed' | 'active' | 'archived',
    days: Partial<Record<Weekday, readonly SetPieceId[]>> = {},
    rationale?: string
): WeekPlan {
    return WeekPlan.create({
        id: planId(id),
        weekStart: d(weekStart),
        days: { ...emptyWeekDays(), ...days },
        status,
        ...(rationale !== undefined ? { rationale } : {}),
    }).unwrap()
}

export function setLog(
    session: SessionId,
    exercise: ExerciseId,
    piece: SetPieceId,
    setIndex: number,
    overrides: Partial<SetLog> = {}
): SetLog {
    return SetLogs.create({
        sessionId: session,
        exerciseId: exercise,
        setPieceId: piece,
        setIndex,
        achieved: 10,
        target: 10,
        targetType: 'reps',
        countedBy: 'camera',
        corrections: 1,
        range: 0.31,
        avgHz: 14.5,
        startedAt: 1_000 + setIndex * 100,
        endedAt: 1_050 + setIndex * 100,
        ...overrides,
    }).unwrap()
}

/** A finished session with every optional field set. */
export function fullSession(
    id = 'ses.1',
    date = '2026-03-02',
    planRef: PlanId | undefined = planId('plan.w1')
): Session {
    const sid = sessionId(id)
    return Session.restore({
        id: sid,
        date: d(date),
        ...(planRef ? { planId: planRef } : {}),
        startedAt: 1_000,
        endedAt: 9_000,
        rpe: Rpe.of(7),
        readiness: ReadinessChecks.parse({
            sleep: 2,
            fatigue: 1,
            pain: 3,
        }).unwrap(),
        painAfter: PainScore.of(2),
        painNextMorning: PainScore.of(1),
        light: 'yellow',
        painfulExercises: [exerciseId('ex.step-up')],
        minimal: false,
        setLogs: [
            setLog(sid, exerciseId('ex.step-up'), pieceId('sp.step.1'), 0),
            setLog(sid, exerciseId('ex.step-up'), pieceId('sp.step.1'), 1, {
                achieved: 8,
                countedBy: 'manual',
                adjusted: true,
            }),
            setLog(sid, exerciseId('ex.plank'), pieceId('sp.plank.1'), 0, {
                achieved: 30,
                target: 30,
                targetType: 'time',
                countedBy: 'timer',
                corrections: 0,
            }),
        ],
    }).unwrap()
}

/** A running session with only the required fields. */
export function bareSession(
    id = 'ses.2',
    date = '2026-03-04',
    startedAt = 5_000
) {
    return Session.start({ id: sessionId(id), date: d(date), startedAt })
}

export function profile(): UserProfile {
    return UserProfile.create({
        goal: 'rehab',
        availableDays: ['mon', 'wed', 'fri'],
        equipment: ['stepBox', 'mat'],
        soreAreas: ['knee'],
        weekStartsOn: 'sun',
        locale: 'ko-KR',
        timeZone: 'Asia/Seoul',
        voiceEnabled: false,
        medicalNoticeAcceptedAt: 1_765_000_000_123,
    }).unwrap()
}

export function actionPlan(
    id: string,
    weekday: Weekday,
    time: string,
    place = '거실'
): ActionPlan {
    return ActionPlans.create({
        id: asId<'ActionPlan'>(id),
        weekday,
        time,
        place,
    }).unwrap()
}

/** Structural equality for frozen domain objects (Float32Array compared by bits). */
export function plain(value: unknown): unknown {
    return JSON.parse(
        JSON.stringify(value, (_key, v: unknown) =>
            v instanceof Float32Array
                ? {
                      f32: [
                          ...new Uint8Array(
                              v.buffer,
                              v.byteOffset,
                              v.byteLength
                          ),
                      ],
                  }
                : v
        )
    )
}

export type { TemplateId }
