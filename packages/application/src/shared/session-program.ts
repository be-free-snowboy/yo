import {
    MinimumSessionBuilder,
    ProgramItems,
    ReadinessAdjuster,
    ReadinessAssessor,
    WorkoutProgram,
    type ProgramItem,
    type ReadinessAssessment,
} from '@yo/coach'
import type {
    Exercise,
    ExerciseId,
    LocalDate,
    MotionTemplate,
    ReadinessCheck,
    SetPiece,
    WeekPlan,
    Weekday,
} from '@yo/domain'
import type { Repositories } from '../ports/repositories'
import { planFor } from './plans'

export interface ProgramRequest {
    /** The camera can be used now (permission granted, phone set up). */
    readonly cameraAvailable: boolean
    readonly readiness?: ReadinessCheck
    /** The 5-minute minimum version. */
    readonly minimal?: boolean
    /** Train another weekday of this week's plan (an extra, unplanned workout). */
    readonly planDay?: Weekday
}

export interface ComposedProgram {
    readonly date: LocalDate
    readonly plan: WeekPlan | undefined
    /** Today's goals as written (before readiness and the minimum session). */
    readonly baseItems: readonly ProgramItem[]
    /** What will actually be trained. */
    readonly items: readonly ProgramItem[]
    readonly assessment?: ReadinessAssessment
    readonly minimal: boolean
    /**
     * Motion exercises whose starter template has not passed the 5-rep trial: they are
     * counted by hand until it runs (an uncalibrated starter never counts a workout).
     */
    readonly trialRequired: readonly ExerciseId[]
    readonly estimatedSeconds: number
}

type Reads = Pick<
    Repositories,
    'plans' | 'setPieces' | 'exercises' | 'templates'
>

/**
 * Turns the plan into today's workout: the goal *in effect today* for every planned
 * exercise (so an edit or a removed motion template applies at once), the counting mode
 * (camera only with a calibrated template), then the readiness adjustment (P2) and the
 * 5-minute version (P1). Goals are never rewritten here: only today's dose changes.
 */
export class SessionProgramComposer {
    private readonly assessor = new ReadinessAssessor()
    private readonly adjuster = new ReadinessAdjuster()
    private readonly minimum = new MinimumSessionBuilder()

    constructor(private readonly repos: Reads) {}

    async compose(
        date: LocalDate,
        request: ProgramRequest
    ): Promise<ComposedProgram> {
        const plan = await planFor(this.repos.plans, date)
        const active = new Map(
            (await this.repos.exercises.list()).map((e) => [e.id, e])
        )
        const trialRequired: ExerciseId[] = []
        const day = request.planDay ?? date.weekday()
        const pieceIds = plan?.setPiecesOn(day) ?? []
        const baseItems: ProgramItem[] = []
        const seen = new Set<ExerciseId>()
        for (const id of pieceIds) {
            const planned = await this.repos.setPieces.get(id)
            const exercise = planned && active.get(planned.exerciseId)
            if (!planned || !exercise || seen.has(exercise.id)) continue
            const item = await this.itemFor(
                exercise,
                planned,
                date,
                request.cameraAvailable,
                trialRequired
            )
            if (!item) continue
            seen.add(exercise.id)
            baseItems.push(item)
        }

        let items: ProgramItem[] = [...baseItems]
        const assessment = request.readiness
            ? this.assessor.assess(request.readiness)
            : undefined
        if (assessment) {
            const variants = await this.easierVariants(
                baseItems,
                active,
                date,
                request.cameraAvailable
            )
            items = this.adjuster.adjust(items, assessment, (item) =>
                variants.get(item.exercise.id)
            )
        }
        const minimal = request.minimal ?? false
        if (minimal) items = this.minimum.build(items)
        return {
            date,
            plan,
            baseItems,
            items,
            ...(assessment ? { assessment } : {}),
            minimal,
            trialRequired,
            estimatedSeconds: WorkoutProgram.estimateTotalSeconds(items),
        }
    }

    private async itemFor(
        exercise: Exercise,
        planned: SetPiece,
        date: LocalDate,
        cameraAvailable: boolean,
        trialRequired: ExerciseId[]
    ): Promise<ProgramItem | undefined> {
        const history = await this.repos.setPieces.historyFor(exercise.id)
        const goal = history.currentAt(date) ?? planned
        if (!goal.isCompatibleWith(exercise)) return undefined
        const template = await this.templateOf(exercise)
        const calibrated = template !== undefined && !template.isStarter()
        if (
            goal.target.type === 'reps' &&
            template?.isStarter() &&
            !trialRequired.includes(exercise.id)
        )
            trialRequired.push(exercise.id)
        return ProgramItems.of(
            exercise,
            goal,
            WorkoutProgram.modeFor(
                goal,
                exercise,
                cameraAvailable && calibrated
            )
        )
    }

    private async templateOf(
        exercise: Exercise
    ): Promise<MotionTemplate | undefined> {
        return exercise.motionTemplateId
            ? this.repos.templates.get(exercise.motionTemplateId)
            : undefined
    }

    /** Today's item for each exercise's easier variant, when the user has one set up. */
    private async easierVariants(
        items: readonly ProgramItem[],
        active: ReadonlyMap<ExerciseId, Exercise>,
        date: LocalDate,
        cameraAvailable: boolean
    ): Promise<Map<ExerciseId, ProgramItem>> {
        const out = new Map<ExerciseId, ProgramItem>()
        for (const item of items) {
            const variantId = item.exercise.progression.easierVariantId
            const variant = variantId && active.get(variantId)
            if (!variant) continue
            const history = await this.repos.setPieces.historyFor(variant.id)
            const goal = history.currentAt(date) ?? history.latest()
            if (!goal) continue
            const made = await this.itemFor(
                variant,
                goal,
                date,
                cameraAvailable,
                []
            )
            if (made) out.set(item.exercise.id, made)
        }
        return out
    }
}
