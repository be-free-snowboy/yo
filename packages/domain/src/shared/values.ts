import { Result } from './result'
import { ValidationError } from './errors'

function bounded<Brand extends string>(
    name: string,
    min: number,
    max: number,
    integer: boolean
) {
    type Value = number & { readonly __brand: Brand }
    return {
        min,
        max,
        parse(raw: number): Result<Value, ValidationError> {
            const valid =
                Number.isFinite(raw) &&
                raw >= min &&
                raw <= max &&
                (!integer || Number.isInteger(raw))
            return valid
                ? Result.ok(raw as Value)
                : Result.err(
                      new ValidationError(
                          `${name}.out_of_range`,
                          `${name} must be ${integer ? 'an integer ' : ''}in [${min}, ${max}], got ${raw}`,
                          { raw }
                      )
                  )
        },
        of(raw: number): Value {
            return this.parse(raw).unwrap()
        },
    }
}

/** Rating of perceived exertion, 1 (very easy) to 10 (maximal). */
export const Rpe = bounded<'Rpe'>('rpe', 1, 10, true)
export type Rpe = ReturnType<typeof Rpe.of>

/** Numeric pain rating scale, 0 (none) to 10 (worst imaginable). */
export const PainScore = bounded<'PainScore'>('pain', 0, 10, true)
export type PainScore = ReturnType<typeof PainScore.of>

/** A proportion in [0, 1]. */
export const Ratio = bounded<'Ratio'>('ratio', 0, 1, false)
export type Ratio = ReturnType<typeof Ratio.of>

/** Local wall-clock time of day, "HH:mm". */
export class TimeOfDay {
    private constructor(
        readonly hour: number,
        readonly minute: number
    ) {
        Object.freeze(this)
    }

    static parse(raw: string): Result<TimeOfDay, ValidationError> {
        const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw)
        if (!match) {
            return Result.err(
                new ValidationError('time.invalid', `Invalid time "${raw}"`)
            )
        }
        return Result.ok(new TimeOfDay(Number(match[1]), Number(match[2])))
    }

    static of(raw: string): TimeOfDay {
        return TimeOfDay.parse(raw).unwrap()
    }

    minutesOfDay(): number {
        return this.hour * 60 + this.minute
    }

    toString(): string {
        return `${String(this.hour).padStart(2, '0')}:${String(this.minute).padStart(2, '0')}`
    }

    toJSON(): string {
        return this.toString()
    }
}

/** Clamps `value` into [min, max]. */
export function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value))
}
