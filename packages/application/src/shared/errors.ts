import { DomainError } from '@yo/domain'

/**
 * Expected failures of a use case that are not a domain rule (nothing planned today,
 * no profile yet, a workout already running …). `code` is stable for the UI.
 */
export class ApplicationError extends DomainError {}

export const AppErrors = {
    notOnboarded: () =>
        new ApplicationError(
            'app.not_onboarded',
            'Complete onboarding first: there is no profile yet'
        ),
    notFound: (what: string, id: string) =>
        new ApplicationError(`app.${what}_not_found`, `No ${what} "${id}"`, {
            id,
        }),
} as const
