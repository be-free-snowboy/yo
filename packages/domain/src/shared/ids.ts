import { Result } from './result'
import { ValidationError } from './errors'

declare const brand: unique symbol

/** A string id that cannot be confused with ids of other entities. */
export type Id<Brand extends string> = string & { readonly [brand]: Brand }

export type ExerciseId = Id<'Exercise'>
export type TemplateId = Id<'MotionTemplate'>
export type SetPieceId = Id<'SetPiece'>
export type PlanId = Id<'WeekPlan'>
export type SessionId = Id<'Session'>
export type ActionPlanId = Id<'ActionPlan'>

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/

/** Validates and brands an id coming from storage, a backup file or a test. */
export function parseId<Brand extends string>(
    raw: string
): Result<Id<Brand>, ValidationError> {
    return ID_PATTERN.test(raw)
        ? Result.ok(raw as Id<Brand>)
        : Result.err(
              new ValidationError('id.invalid', `Invalid id "${raw}"`, { raw })
          )
}

/** Brands an id known to be valid (generated ids, literals in the exercise library). */
export function asId<Brand extends string>(raw: string): Id<Brand> {
    return parseId<Brand>(raw).unwrap()
}

/** Source of fresh ids; implemented by the platform (UUID v7) and by tests (counter). */
export interface IdGenerator {
    next<Brand extends string>(prefix: string): Id<Brand>
}

/** Deterministic generator for tests and replays. */
export class SequentialIdGenerator implements IdGenerator {
    private counter = 0
    next<Brand extends string>(prefix: string): Id<Brand> {
        this.counter += 1
        return asId<Brand>(
            `${prefix}-${this.counter.toString().padStart(6, '0')}`
        )
    }
}
