import { parseId, Result, type Id, type ValidationError } from '@yo/domain'

/** Validates an id that may be absent. */
export function optionalId<Brand extends string>(
    raw: string | undefined
): Result<Id<Brand> | undefined, ValidationError> {
    return raw === undefined ? Result.ok(undefined) : parseId<Brand>(raw)
}

/** `{ [key]: value }` when `value` is defined, `{}` otherwise (exact optional props). */
export function present<K extends string, V>(
    key: K,
    value: V | undefined
): { [P in K]?: V } {
    return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V }
}
