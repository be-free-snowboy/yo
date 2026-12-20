import type {
    CameraView,
    CountedBy,
    ExerciseKind,
    GoalSource,
    Modality,
    PainLight,
    RestSide,
    Target,
    WeekPlanStatus,
} from '@yo/domain'

/**
 * Closed sets the domain types declare but its constructors do not re-check at
 * runtime. Each list is derived from an exhaustive `Record<Union, true>`, so adding a
 * member to the domain union fails compilation here until storage learns it.
 */
function members<U extends string>(all: Record<U, true>): readonly U[] {
    return Object.freeze(Object.keys(all) as U[])
}

export const EXERCISE_KINDS = members<ExerciseKind>({
    motion: true,
    timer: true,
})
export const MODALITIES = members<Modality>({
    strength: true,
    aerobic: true,
    isometric: true,
    mobility: true,
})
export const CAMERA_VIEWS = members<CameraView>({ front: true, side: true })
export const REST_SIDES = members<RestSide>({ low: true, high: true })
export const GOAL_SOURCES = members<GoalSource>({
    user: true,
    rule: true,
    ai: true,
})
export const TARGET_TYPES = members<Target['type']>({ time: true, reps: true })
export const PLAN_STATUSES = members<WeekPlanStatus>({
    proposed: true,
    active: true,
    archived: true,
})
export const PAIN_LIGHTS = members<PainLight>({
    green: true,
    yellow: true,
    red: true,
})
export const COUNTED_BY = members<CountedBy>({
    camera: true,
    timer: true,
    manual: true,
})
