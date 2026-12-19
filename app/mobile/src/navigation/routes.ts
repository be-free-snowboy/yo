import type { Href } from 'expo-router'

/**
 * Every route the screens navigate to, in one place (Expo Router file routes under
 * `app/`). Screens never build paths by hand.
 */
export const Routes = {
    today: '/today',
    exercises: '/exercises',
    exercise: (exerciseId: string): Href => ({
        pathname: '/exercises/[exerciseId]',
        params: { exerciseId },
    }),
    newExercise: '/exercise-new',
    report: '/report',
    day: (date: string): Href => ({
        pathname: '/report/day/[date]',
        params: { date },
    }),
    settings: '/settings',
    ai: '/settings/ai',
    backup: '/settings/backup',
    actionPlans: '/settings/action-plans',
    onboarding: '/onboarding',
    readiness: '/readiness',
    /** The readiness check before making up a missed planned day (final trial, F4). */
    readinessFor: (planDay: string): Href => ({
        pathname: '/readiness',
        params: { planDay },
    }),
    workout: '/workout',
    summary: (sessionId: string): Href => ({
        pathname: '/summary',
        params: { sessionId },
    }),
    morningPain: (sessionId: string): Href => ({
        pathname: '/morning-pain',
        params: { sessionId },
    }),
    review: '/review',
    enrollment: (exerciseId: string): Href => ({
        pathname: '/enrollment/[exerciseId]',
        params: { exerciseId },
    }),
} as const satisfies Record<string, Href | ((...args: string[]) => Href)>
