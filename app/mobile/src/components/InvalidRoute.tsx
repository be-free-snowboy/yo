import { AppErrors } from '@yo/application'
import { ErrorNotice } from './ErrorNotice'
import { Screen } from './Screen'

/** A screen opened with a missing or malformed id (a stale deep link): say so, never crash. */
export function InvalidRoute({
    what,
    raw,
}: {
    readonly what: string
    readonly raw: unknown
}) {
    return (
        <Screen>
            <ErrorNotice error={AppErrors.notFound(what, String(raw ?? ''))} />
        </Screen>
    )
}
