import type { ExerciseSummary } from '@yo/application'
import type { Tone } from '@yo/ui'
import { ko } from '../copy/ko'
import { formatDose } from './format'

export interface ExerciseTileModel {
    readonly id: string
    readonly name: string
    readonly goal: string
    readonly status: { readonly label: string; readonly tone: Tone }
}

/** One tile of the 운동 grid: name, current goal and template status (spec "운동 목록"). */
export function toExerciseTile(summary: ExerciseSummary): ExerciseTileModel {
    const goal = summary.goal
    return {
        id: summary.exercise.id,
        name: summary.exercise.name,
        goal: goal ? formatDose(goal.sets, goal.target) : ko.exercises.noGoal,
        status: summary.needsTrial
            ? { label: ko.exercises.needsTrial, tone: 'warning' }
            : summary.hasTemplate
              ? { label: ko.exercises.hasTemplate, tone: 'success' }
              : { label: ko.exercises.noTemplate, tone: 'neutral' },
    }
}
