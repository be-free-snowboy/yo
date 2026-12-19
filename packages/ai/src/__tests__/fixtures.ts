import {
    ExerciseLibrary,
    GoalHistory,
    LocalDate,
    PainScore,
    Rpe,
    SequentialIdGenerator,
    SetLogs,
    SetPiece,
    Session,
    UserProfile,
    WeekPlan,
    asId,
    emptyWeekDays,
    type BodyArea,
    type Exercise,
    type ExerciseId,
    type PainLight,
    type SetLog,
    type Weekday,
} from '@yo/domain'
import { WeeklyReviewComposer, type WeeklyReview } from '@yo/coach'
import { HttpTransportError } from '../ports'
import type {
    Clock,
    HttpClient,
    HttpRequest,
    HttpResponse,
    RandomSource,
    SecretStore,
    Sha256,
    Sleeper,
} from '../ports'
import type { PlanningContextInput } from '../planning/planning-context'

// ── domain fixtures ─────────────────────────────────────────────────────────────────

const library = new ExerciseLibrary()
const day = LocalDate.of
export const exercise = (key: string): Exercise =>
    library.instantiate(key).unwrap()
export const motion = (key: string) =>
    exercise(key).withMotionTemplate(asId(`tpl.${key}`))

const W1 = '2026-12-07'
const PLAN_DAYS: readonly Weekday[] = ['mon', 'wed', 'fri']

export interface DayLog {
    readonly date: string
    readonly sets: Readonly<
        Record<'step' | 'plank' | 'squat', readonly number[]>
    >
    readonly rpe?: number
    readonly light?: PainLight
}

let sessionSeq = 0
function session(
    dayLog: DayLog,
    goals: ReadonlyMap<string, SetPiece>
): Session {
    const id = asId<'Session'>(`s-${++sessionSeq}`)
    const logs: SetLog[] = []
    for (const [key, sets] of Object.entries(dayLog.sets)) {
        const goal = goals.get(key)
        if (!goal) throw new Error(`no goal for ${key}`)
        sets.forEach((achieved, setIndex) =>
            logs.push(
                SetLogs.create({
                    sessionId: id,
                    exerciseId: goal.exerciseId,
                    setPieceId: goal.id,
                    setIndex,
                    achieved,
                    target: goal.amount,
                    targetType: goal.target.type,
                    countedBy: goal.target.type === 'reps' ? 'camera' : 'timer',
                    corrections: 0,
                    startedAt: 1000 * setIndex,
                    endedAt: 1000 * setIndex + 500,
                }).unwrap()
            )
        )
    }
    return Session.restore({
        id,
        date: day(dayLog.date),
        startedAt: 0,
        endedAt: 10_000,
        minimal: false,
        setLogs: logs,
        ...(dayLog.rpe !== undefined ? { rpe: Rpe.of(dayLog.rpe) } : {}),
        ...(dayLog.light
            ? {
                  light: dayLog.light,
                  painAfter: PainScore.of(
                      dayLog.light === 'red'
                          ? 7
                          : dayLog.light === 'yellow'
                            ? 4
                            : 1
                  ),
                  painNextMorning: PainScore.of(dayLog.light === 'red' ? 8 : 1),
              }
            : {}),
    }).unwrap()
}

export interface Scenario {
    readonly review: WeeklyReview
    readonly input: PlanningContextInput
    readonly profile: UserProfile
    readonly exercises: readonly Exercise[]
    readonly templateFeedback: readonly [string, string, string]
    readonly ids: {
        readonly step: ExerciseId
        readonly plank: ExerciseId
        readonly squat: ExerciseId
        readonly sitToStand: ExerciseId
    }
}

/**
 * A reviewed week of step-up (reps), plank (time) and squat (reps, easier variant
 * sit-to-stand) on Mon/Wed/Fri, reviewed by the real rule engine.
 */
export function scenario(
    kind: 'good' | 'red',
    options: {
        readonly plankUserEdit?: boolean
        readonly availableDays?: readonly Weekday[]
        /** Sore areas marked in 설정 (the review's `SoreAreaRule`). */
        readonly soreAreas?: readonly BodyArea[]
    } = {}
): Scenario {
    const stepEx = motion('step-up')
    const plankEx = exercise('plank')
    const squatEx = motion('squat')
    const sitEx = motion('sit-to-stand')
    const meta = { restSec: 45, validFrom: day(W1), source: 'rule' as const }
    const stepGoal = SetPiece.forReps(asId('sp-step'), stepEx, 10, {
        sets: 3,
        ...meta,
    }).unwrap()
    const plankGoal = SetPiece.forTime(asId('sp-plank'), plankEx, 40, {
        sets: 2,
        ...meta,
    }).unwrap()
    const squatGoal = SetPiece.forReps(asId('sp-squat'), squatEx, 10, {
        sets: 2,
        ...meta,
    }).unwrap()
    const goals = new Map([
        ['step', stepGoal],
        ['plank', plankGoal],
        ['squat', squatGoal],
    ])
    const layout = emptyWeekDays()
    for (const d of PLAN_DAYS)
        layout[d] = [stepGoal.id, plankGoal.id, squatGoal.id]
    const plan = WeekPlan.create({
        id: asId('plan-w1'),
        weekStart: day(W1),
        days: layout,
        status: 'active',
    }).unwrap()

    const days: DayLog[] =
        kind === 'good'
            ? ['2026-12-07', '2026-12-09', '2026-12-11'].map((date) => ({
                  date,
                  sets: {
                      step: [12, 12, 11],
                      plank: [40, 40],
                      squat: [10, 10],
                  },
                  rpe: 6,
                  light: 'green' as const,
              }))
            : [
                  {
                      date: '2026-12-07',
                      sets: {
                          step: [11, 11, 11],
                          plank: [40, 40],
                          squat: [10, 10],
                      },
                      rpe: 5,
                      light: 'red' as const,
                  },
              ]
    const histories = new Map<ExerciseId, GoalHistory>()
    for (const g of [stepGoal, plankGoal, squatGoal])
        histories.set(g.exerciseId, new GoalHistory(g.exerciseId, [g]))
    if (options.plankUserEdit) {
        const edit = SetPiece.forTime(asId('sp-plank-user'), plankEx, 30, {
            sets: 2,
            restSec: 30,
            validFrom: day('2026-12-14'),
            source: 'user',
        }).unwrap()
        const v2 = SetPiece.restore(
            { ...edit.toProps(), revision: 2, supersedes: plankGoal.id },
            plankEx
        ).unwrap()
        histories.set(
            plankEx.id,
            (histories.get(plankEx.id) as GoalHistory).append(v2)
        )
    }
    const exercises = [stepEx, plankEx, squatEx, sitEx]
    const review = new WeeklyReviewComposer()
        .compose(
            {
                plan,
                exercises,
                histories,
                sessions: days.map((d) => session(d, goals)),
                ...(options.soreAreas ? { soreAreas: options.soreAreas } : {}),
            },
            new SequentialIdGenerator()
        )
        .unwrap()
    const profile = UserProfile.create({
        goal: 'fitness',
        availableDays: options.availableDays ?? [
            'mon',
            'tue',
            'wed',
            'thu',
            'fri',
        ],
        timeZone: 'Asia/Seoul',
    }).unwrap()
    const templateFeedback = [
        '이번 주 결과예요.',
        '잘한 점이에요.',
        '바꿀 점이에요.',
    ] as const
    return {
        review,
        profile,
        exercises,
        templateFeedback,
        input: {
            review,
            profile,
            exercises,
            histories,
            recentAdherence: [0.5, 1, 0.666],
        },
        ids: {
            step: stepEx.id,
            plank: plankEx.id,
            squat: squatEx.id,
            sitToStand: sitEx.id,
        },
    }
}

// ── port fakes ──────────────────────────────────────────────────────────────────────

export class MemorySecretStore implements SecretStore {
    readonly values = new Map<string, string>()
    failOn?: 'get' | 'set' | 'delete'
    constructor(initial: Record<string, string> = {}) {
        for (const [k, v] of Object.entries(initial)) this.values.set(k, v)
    }
    get(key: string): Promise<string | undefined> {
        if (this.failOn === 'get')
            return Promise.reject(new Error('keychain locked'))
        return Promise.resolve(this.values.get(key))
    }
    set(key: string, value: string): Promise<void> {
        if (this.failOn === 'set')
            return Promise.reject(new Error('keychain locked'))
        this.values.set(key, value)
        return Promise.resolve()
    }
    delete(key: string): Promise<void> {
        if (this.failOn === 'delete')
            return Promise.reject(new Error('keychain locked'))
        this.values.delete(key)
        return Promise.resolve()
    }
}

export class RecordingSleeper implements Sleeper {
    readonly waits: number[] = []
    sleep(ms: number): Promise<void> {
        this.waits.push(ms)
        return Promise.resolve()
    }
}

/** Returns the given byte for every position (0xff → just below 1, 0x80 → 0.5). */
export class FixedRandom implements RandomSource {
    constructor(private readonly byte = 0x80) {}
    bytes(length: number): Uint8Array {
        return new Uint8Array(length).fill(this.byte)
    }
}

export class SequenceRandom implements RandomSource {
    constructor(private readonly sequence: readonly number[]) {}
    bytes(length: number): Uint8Array {
        return Uint8Array.from(this.sequence.slice(0, length))
    }
}

export const fixedClock = (now: number): Clock => ({ now: () => now })

export type HttpStep = HttpResponse | HttpTransportError

export const json = (
    status: number,
    body: unknown,
    headers: Record<string, string> = {}
): HttpResponse => ({
    status,
    headers,
    text: typeof body === 'string' ? body : JSON.stringify(body),
})

/** Replays scripted responses and records requests. */
export class ScriptedHttp implements HttpClient {
    readonly requests: HttpRequest[] = []
    constructor(private readonly steps: HttpStep[]) {}
    request(request: HttpRequest): Promise<HttpResponse> {
        this.requests.push(request)
        const step = this.steps.shift()
        if (!step) return Promise.reject(new Error('no scripted response'))
        return step instanceof HttpTransportError
            ? Promise.reject(step)
            : Promise.resolve(step)
    }
}

export const nodeSha256 = (
    digest: (bytes: Uint8Array) => Uint8Array
): Sha256 => ({
    digest: (bytes) => Promise.resolve(digest(bytes)),
})

export const TEST_KEY = 'sk-test-SECRET-123'

/** The error of a failed result; fails the test when the result is ok. */
export function errorOf<E>(
    result: { readonly ok: true } | { readonly ok: false; readonly error: E }
): E {
    if (result.ok) throw new Error('expected a failed result')
    return result.error
}
