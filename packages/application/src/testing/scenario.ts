import {
    ExerciseLibrary,
    LocalDate,
    MotionTemplate,
    PainScore,
    Rpe,
    Session,
    SetLogs,
    SetPiece,
    UserProfile,
    WeekPlan,
    emptyWeekDays,
    asId,
    type Exercise,
    type Weekday,
} from '@yo/domain'
import { StarterCalibrator, type PoseFrame } from '@yo/motion'
import { Squat, StepUp, SyntheticPoseStream } from '@yo/motion/testing'
import type { Repositories } from '../ports/repositories'

const day = LocalDate.of
const library = new ExerciseLibrary()

/** Synthetic side-view step-ups (a 20 cm box) with frame times from `startMs`. */
export function stepUpFrames(
    reps: number,
    startMs = 0,
    options: {
        readonly randomSeed?: number
        readonly leadMs?: number
        readonly tailMs?: number
    } = {}
): PoseFrame[] {
    return new SyntheticPoseStream(new StepUp(0.2), {
        seed: options.randomSeed ?? 11,
    })
        .still(options.leadMs ?? 2500)
        .reps(reps, 2000)
        .still(options.tailMs ?? 8000)
        .frames(startMs)
}

/** Synthetic squats (for squat-like starters). */
export function squatFrames(
    reps: number,
    startMs = 0,
    randomSeed = 5
): PoseFrame[] {
    return new SyntheticPoseStream(new Squat(), { seed: randomSeed })
        .still(2000)
        .reps(reps, 2500)
        .still(2000)
        .frames(startMs)
}

/** Standing still in front of the camera. */
export function stillFrames(
    ms: number,
    startMs = 0,
    randomSeed = 9
): PoseFrame[] {
    return new SyntheticPoseStream(new StepUp(0.2), { seed: randomSeed })
        .still(ms)
        .frames(startMs)
}

export interface SeedItem {
    readonly key: string
    readonly sets: number
    readonly restSec?: number
    readonly seconds?: number
    readonly reps?: number
    /** For reps: 'calibrated' (camera), 'starter' (needs trial). Default calibrated. */
    readonly template?: 'calibrated' | 'starter'
}

/** A calibrated step-up template built from a synthetic 5-rep trial. */
export function calibratedTemplate(
    exercise: Exercise,
    id = 'tpl.cal'
): MotionTemplate {
    const starter = library.get(exercise.libraryKey ?? 'step-up')?.starter
    if (!starter) throw new Error('no starter for ' + exercise.id)
    const movement =
        exercise.libraryKey === 'step-up' ? new StepUp(0.2) : new Squat()
    const trial = new SyntheticPoseStream(movement, { seed: 7 })
        .still(2000)
        .reps(5, 2000)
        .still(2000)
        .frames()
    const draft = new StarterCalibrator().fromTrial(starter, trial).unwrap()
    return MotionTemplate.create({
        id: asId(id),
        exerciseId: exercise.id,
        version: 2,
        ...draft,
    }).unwrap()
}

export function starterTemplate(
    exercise: Exercise,
    id = 'tpl.start'
): MotionTemplate {
    const starter = library.get(exercise.libraryKey ?? '')?.starter
    if (!starter) throw new Error('no starter for ' + exercise.id)
    return MotionTemplate.create({
        id: asId(id),
        exerciseId: exercise.id,
        version: 1,
        fps: 30,
        frames: new Float32Array(0),
        ...starter,
    }).unwrap()
}

/**
 * A profile and an active plan for the week of `date` (default Friday 2026-12-18, the
 * default test clock's day) whose `days` hold the given
 * items (each a library exercise with a first goal valid from the week start).
 */
export async function seed(
    repos: Repositories,
    items: readonly SeedItem[],
    options: {
        date?: string
        days?: readonly Weekday[]
        voiceEnabled?: boolean
        goal?: 'fitness' | 'rehab' | 'strength'
    } = {}
) {
    const date = day(options.date ?? '2026-12-18')
    const weekStart = date.startOfWeek('mon')
    const profile = UserProfile.create({
        goal: options.goal ?? 'fitness',
        availableDays: ['mon', 'wed', 'fri', 'sun'],
        equipment: ['stepBox', 'mat'],
        timeZone: 'Asia/Seoul',
        voiceEnabled: options.voiceEnabled ?? true,
        ...(options.goal === 'rehab' ? { medicalNoticeAcceptedAt: 1 } : {}),
    }).unwrap()
    await repos.profile.save(profile)
    const pieces: SetPiece[] = []
    const exercises: Exercise[] = []
    for (const [i, item] of items.entries()) {
        let exercise = library.instantiate(item.key).unwrap()
        // Exercise first, then its template, then the link (foreign keys outside a transaction).
        await repos.exercises.save(exercise)
        if (item.reps !== undefined) {
            const template =
                item.template === 'starter'
                    ? starterTemplate(exercise, `tpl.${item.key}`)
                    : calibratedTemplate(exercise, `tpl.${item.key}`)
            await repos.templates.save(template)
            exercise = exercise.withMotionTemplate(template.id)
            await repos.exercises.save(exercise)
        }
        const shape = {
            sets: item.sets,
            restSec: item.restSec ?? 30,
            validFrom: weekStart,
            source: 'rule' as const,
        }
        const id = asId<'SetPiece'>(`sp.${item.key}.${i}`)
        const piece =
            item.reps !== undefined && exercise.isMotionCapable()
                ? SetPiece.forReps(id, exercise, item.reps, shape).unwrap()
                : SetPiece.forTime(
                      id,
                      exercise,
                      item.seconds ?? 30,
                      shape
                  ).unwrap()
        await repos.setPieces.save(piece)
        pieces.push(piece)
        exercises.push(exercise)
    }
    const days = emptyWeekDays()
    for (const d of options.days ?? [date.weekday()])
        days[d] = pieces.map((p) => p.id)
    const plan = WeekPlan.create({
        id: asId(`plan.${weekStart.toString()}`),
        weekStart,
        days,
        status: 'active',
    }).unwrap()
    await repos.plans.save(plan)
    return { profile, plan, pieces, exercises, weekStart }
}

/** Writes one finished session per date with every set of `pieces` at `achieved`. */
export async function trained(
    repos: Repositories,
    dates: readonly string[],
    pieces: readonly SetPiece[],
    options: {
        achieved?: (piece: SetPiece, set: number) => number
        rpe?: number
        light?: 'green' | 'yellow' | 'red'
        painAfter?: number
        painful?: readonly string[]
    } = {}
): Promise<Session[]> {
    const out: Session[] = []
    for (const date of dates) {
        const id = asId<'Session'>(`ses.${date}.${out.length}`)
        const startedAt = day(date).toEpochDay() * 86_400_000
        let session = Session.start({ id, date: day(date), startedAt })
        for (const piece of pieces)
            for (let set = 0; set < piece.sets; set++)
                session = session
                    .recordSet(
                        SetLogs.create({
                            sessionId: id,
                            exerciseId: piece.exerciseId,
                            setPieceId: piece.id,
                            setIndex: set,
                            achieved:
                                options.achieved?.(piece, set) ?? piece.amount,
                            target: piece.amount,
                            targetType: piece.target.type,
                            countedBy:
                                piece.target.type === 'time'
                                    ? 'timer'
                                    : 'camera',
                            corrections: 0,
                            startedAt: startedAt + set * 1000,
                            endedAt: startedAt + set * 1000 + 500,
                        }).unwrap()
                    )
                    .unwrap()
        session = session
            .finish(startedAt + 3_600_000, Rpe.of(options.rpe ?? 7))
            .unwrap()
        if (options.light)
            session = session.withPainAfter(
                PainScore.of(
                    options.painAfter ?? (options.light === 'red' ? 7 : 0)
                ),
                options.light
            )
        if (options.painful)
            session = session
                .withPainfulExercises(
                    options.painful.map((p) => asId<'Exercise'>(p))
                )
                .unwrap()
        await repos.sessions.save(session)
        out.push(session)
    }
    return out
}
