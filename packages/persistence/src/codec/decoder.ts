import { Result } from '@yo/domain'

/** Why an untrusted value did not have the expected shape, and where. */
export interface DecodeIssue {
    /** JSON path of the offending value, e.g. `$.sessions[3].setLogs[0].achieved`. */
    readonly path: string
    readonly message: string
}

type DecodeFn<T> = (input: unknown, path: string) => Result<T, DecodeIssue>

/**
 * Checks that an untrusted value (a JSON column, a backup record) has a given
 * structure and narrows its type. Only *shape* is checked here — types, enums, required
 * fields; business invariants stay in the domain constructors that run afterwards.
 * Unknown object keys are dropped from the output.
 */
export class Decoder<T> {
    constructor(private readonly fn: DecodeFn<T>) {}

    decode(input: unknown, path = '$'): Result<T, DecodeIssue> {
        return this.fn(input, path)
    }

    map<U>(transform: (value: T) => U): Decoder<U> {
        return new Decoder((input, path) => this.fn(input, path).map(transform))
    }

    /** Marks an object field that may be absent. */
    optional(): OptionalField<T> {
        return new OptionalField(this)
    }
}

/** An object field that may be missing (but, if present, must decode). */
export class OptionalField<T> {
    constructor(readonly decoder: Decoder<T>) {}
}

type Field = Decoder<unknown> | OptionalField<unknown>
type Shape = Readonly<Record<string, Field>>
type RequiredKeys<S extends Shape> = {
    [K in keyof S]: S[K] extends OptionalField<unknown> ? never : K
}[keyof S]
type OptionalKeys<S extends Shape> = {
    [K in keyof S]: S[K] extends OptionalField<unknown> ? K : never
}[keyof S]
type FieldType<F> =
    F extends Decoder<infer T>
        ? T
        : F extends OptionalField<infer T>
          ? T
          : never
export type ObjectOf<S extends Shape> = {
    -readonly [K in RequiredKeys<S>]: FieldType<S[K]>
} & { -readonly [K in OptionalKeys<S>]?: FieldType<S[K]> }

const fail = <T>(path: string, message: string): Result<T, DecodeIssue> =>
    Result.err({ path, message })

const describe = (value: unknown): string =>
    value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

/** Decoder constructors. */
export const D = {
    /** Accepts anything (to be decoded later, element by element). */
    unknown(): Decoder<unknown> {
        return new Decoder((input) => Result.ok(input))
    },

    string(): Decoder<string> {
        return new Decoder((input, path) =>
            typeof input === 'string'
                ? Result.ok(input)
                : fail(path, `expected string, got ${describe(input)}`)
        )
    },

    /** A finite number (no NaN, no ±Infinity). */
    number(): Decoder<number> {
        return new Decoder((input, path) =>
            typeof input === 'number' && Number.isFinite(input)
                ? Result.ok(input)
                : fail(path, `expected finite number, got ${describe(input)}`)
        )
    },

    integer(): Decoder<number> {
        return new Decoder((input, path) =>
            typeof input === 'number' && Number.isSafeInteger(input)
                ? Result.ok(input)
                : fail(path, `expected integer, got ${String(input)}`)
        )
    },

    boolean(): Decoder<boolean> {
        return new Decoder((input, path) =>
            typeof input === 'boolean'
                ? Result.ok(input)
                : fail(path, `expected boolean, got ${describe(input)}`)
        )
    },

    /** One of a closed set of string or number literals. */
    oneOf<const L extends string | number>(values: readonly L[]): Decoder<L> {
        return new Decoder((input, path) =>
            (values as readonly unknown[]).includes(input)
                ? Result.ok(input as L)
                : fail(
                      path,
                      `expected one of ${values.map((v) => JSON.stringify(v)).join(', ')}, got ${JSON.stringify(input) ?? 'undefined'}`
                  )
        )
    },

    array<T>(item: Decoder<T>): Decoder<T[]> {
        return new Decoder((input, path) => {
            if (!Array.isArray(input))
                return fail(path, `expected array, got ${describe(input)}`)
            const out: T[] = []
            for (const [index, element] of input.entries()) {
                const decoded = item.decode(element, `${path}[${index}]`)
                if (!decoded.ok) return Result.err(decoded.error)
                out.push(decoded.value)
            }
            return Result.ok(out)
        })
    },

    object<const S extends Shape>(shape: S): Decoder<ObjectOf<S>> {
        return new Decoder((input, path) => {
            if (!isPlainObject(input))
                return fail(path, `expected object, got ${describe(input)}`)
            const out: Record<string, unknown> = {}
            for (const [key, field] of Object.entries(shape)) {
                const value = input[key]
                const fieldPath = `${path}.${key}`
                if (field instanceof OptionalField) {
                    if (value === undefined) continue
                    const decoded = field.decoder.decode(value, fieldPath)
                    if (!decoded.ok) return Result.err(decoded.error)
                    out[key] = decoded.value
                } else {
                    if (value === undefined)
                        return fail(fieldPath, 'is required')
                    const decoded = field.decode(value, fieldPath)
                    if (!decoded.ok) return Result.err(decoded.error)
                    out[key] = decoded.value
                }
            }
            return Result.ok(out as ObjectOf<S>)
        })
    },

    /** An object with exactly the given keys, all decoded by `value`. */
    record<const K extends string, T>(
        keys: readonly K[],
        value: Decoder<T>
    ): Decoder<Record<K, T>> {
        return new Decoder((input, path) => {
            if (!isPlainObject(input))
                return fail(path, `expected object, got ${describe(input)}`)
            const unexpected = Object.keys(input).find(
                (k) => !(keys as readonly string[]).includes(k)
            )
            if (unexpected !== undefined)
                return fail(`${path}.${unexpected}`, 'unexpected key')
            const out = {} as Record<K, T>
            for (const key of keys) {
                const decoded = value.decode(input[key], `${path}.${key}`)
                if (!decoded.ok) return Result.err(decoded.error)
                out[key] = decoded.value
            }
            return Result.ok(out)
        })
    },

    /** Tries each alternative in order; reports the last failure. */
    union<T>(...alternatives: readonly Decoder<T>[]): Decoder<T> {
        return new Decoder((input, path) => {
            let last: Result<T, DecodeIssue> = fail(path, 'no alternative')
            for (const alternative of alternatives) {
                last = alternative.decode(input, path)
                if (last.ok) return last
            }
            return last
        })
    },
} as const

/** The type a decoder produces. */
export type Infer<X> = X extends Decoder<infer T> ? T : never
