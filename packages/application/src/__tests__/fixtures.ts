import { ExerciseLibrary, LocalDate } from '@yo/domain'
import type { TestApplication } from '../testing'

export {
    calibratedTemplate,
    seed,
    starterTemplate,
    trained,
    type SeedItem,
} from '../testing'

export const day = LocalDate.of
export const library = new ExerciseLibrary()

export const FRIDAY = '2026-12-18'
export const MONDAY = '2026-12-14'

export async function onboard(
    t: TestApplication,
    answers: Partial<
        Parameters<TestApplication['app']['onboarding']['execute']>[0]
    > = {}
) {
    return (
        await t.app.onboarding.execute({
            goal: 'fitness',
            availableDays: ['mon', 'wed', 'fri', 'sun'],
            equipment: ['stepBox', 'mat'],
            timeZone: 'Asia/Seoul',
            ...answers,
        })
    ).unwrap()
}
