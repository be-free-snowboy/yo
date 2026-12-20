import type { TodayItem, TodayOverview } from '@yo/application'
import type { Tone } from '@yo/ui'
import { ko } from '../copy/ko'
import { formatDate, formatDose, formatWeekdays, minutesOf } from './format'

export interface TodayItemRow {
    readonly exerciseId: string
    readonly name: string
    readonly dose: string
    readonly badges: readonly { readonly label: string; readonly tone: Tone }[]
}

export interface TodayModel {
    readonly dateLabel: string
    readonly rings?: {
        volume: number
        achievement: number
        consistency: number
    }
    readonly items: readonly TodayItemRow[]
    readonly estimatedLabel?: string
    readonly startLabel: string
    readonly askReadiness: boolean
    readonly minimumLabel?: string
    readonly trainedToday: boolean
    readonly reviewDue: boolean
    readonly emptyState?: { readonly title: string; readonly message?: string }
    /** Nothing planned today; a missed planned day this week can be made up (F4). */
    readonly makeUp?: { readonly day: string; readonly label: string }
    readonly morningPainSessionId?: string
    /** Today's finished workout whose summary is still unanswered (trial #5, P12). */
    readonly summary?: { readonly sessionId: string; readonly detail: string }
    readonly unfinishedSessionId?: string
    /** Planned today but held back for red pain this week (P3): named, never silent. */
    readonly painPaused?: string
}

const modeBadge = (item: TodayItem): { label: string; tone: Tone } =>
    item.mode === 'camera'
        ? { label: ko.today.cameraCount, tone: 'success' }
        : item.mode === 'manual'
          ? { label: ko.today.tapCount, tone: 'info' }
          : { label: ko.today.timer, tone: 'neutral' }

function emptyStateFor(overview: TodayOverview): TodayModel['emptyState'] {
    if (overview.items.length > 0) return undefined
    if (overview.painPaused.length > 0) return { title: ko.today.painRestDay }

    const { schedule, planId, reviewDue } = overview
    const next = schedule?.nextWorkoutDate
    const nextWorkout = next
        ? ko.today.nextWorkout(formatDate(next))
        : ko.today.nextWorkoutUnknown

    if (planId !== undefined) {
        const wasPlanned = schedule?.current?.days.includes(
            overview.date.weekday()
        )
        return {
            title: wasPlanned ? ko.today.noWorkoutAvailable : ko.today.restDay,
            message: nextWorkout,
        }
    }

    const days = schedule?.upcoming?.days
    if (days) {
        return {
            title: ko.today.planNotStarted,
            message:
                days.length > 0
                    ? `${nextWorkout}\n${ko.today.confirmedDays(formatWeekdays(days))}`
                    : nextWorkout,
        }
    }
    if (reviewDue) {
        return {
            title: ko.today.reviewFirst,
            message: ko.today.reviewFirstMessage,
        }
    }
    return { title: ko.today.noPlan }
}

/** The 오늘 screen's content from `GetTodayOverview` (no rules, only wording). */
export function toTodayModel(overview: TodayOverview): TodayModel {
    const items = overview.items.map((item) => ({
        exerciseId: item.exerciseId,
        name: item.name,
        dose: formatDose(item.sets, item.target),
        badges: [
            modeBadge(item),
            ...(item.needsTrial
                ? [{ label: ko.today.needsTrial, tone: 'warning' as const }]
                : []),
        ],
    }))
    const morning = overview.morningPainDue[0]
    const emptyState = emptyStateFor(overview)
    return {
        dateLabel: formatDate(overview.date),
        ...(overview.weekRings
            ? {
                  rings: {
                      volume: overview.weekRings.volume,
                      achievement: overview.weekRings.achievement,
                      consistency: overview.weekRings.consistency,
                  },
              }
            : {}),
        items,
        ...(items.length > 0
            ? {
                  estimatedLabel: ko.today.estimated(
                      minutesOf(overview.estimatedSeconds)
                  ),
              }
            : {}),
        startLabel: overview.trainedToday
            ? ko.today.trainAgain
            : ko.today.start,
        askReadiness: overview.askReadiness,
        ...(overview.minimumSession.available
            ? {
                  minimumLabel: ko.today.minimum(
                      minutesOf(overview.minimumSession.estimatedSeconds)
                  ),
              }
            : {}),
        trainedToday: overview.trainedToday,
        reviewDue: overview.reviewDue,
        ...(overview.makeUp && overview.items.length === 0
            ? {
                  makeUp: {
                      day: overview.makeUp.day,
                      label: ko.today.makeUp(
                          ko.weekdaysLong[overview.makeUp.day],
                          minutesOf(overview.makeUp.estimatedSeconds)
                      ),
                  },
              }
            : {}),
        ...(emptyState ? { emptyState } : {}),
        ...(morning !== undefined ? { morningPainSessionId: morning } : {}),
        ...(overview.summaryDue
            ? {
                  summary: {
                      sessionId: overview.summaryDue.sessionId,
                      detail: ko.today.summarySets(
                          overview.summaryDue.completedSets,
                          overview.summaryDue.metSets
                      ),
                  },
              }
            : {}),
        ...(overview.unfinishedSessionId !== undefined
            ? { unfinishedSessionId: overview.unfinishedSessionId }
            : {}),
        ...(overview.painPaused.length > 0
            ? {
                  painPaused: ko.today.painPaused(
                      overview.painPaused.map((p) => p.name).join(', ')
                  ),
              }
            : {}),
    }
}
