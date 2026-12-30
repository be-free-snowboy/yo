/**
 * With `exactOptionalPropertyTypes`, an optional prop may be omitted but not set to
 * `undefined`. `defined` drops undefined entries so optional values can be forwarded
 * with a spread: `<View {...defined({ testID })} />` (same helper as `@yo/ui`'s).
 */
export type Defined<T> = { [K in keyof T]?: Exclude<T[K], undefined> }

export function defined<T extends Record<string, unknown>>(
    props: T
): Defined<T> {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(props)) {
        const value = props[key]
        if (value !== undefined) out[key] = value
    }
    return out as Defined<T>
}
