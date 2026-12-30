/** Recursively freezes plain data (payloads, schemas). */
export function deepFreeze<T>(value: T): T {
    if (
        typeof value === 'object' &&
        value !== null &&
        !Object.isFrozen(value)
    ) {
        for (const child of Object.values(value)) deepFreeze(child)
        Object.freeze(value)
    }
    return value
}
