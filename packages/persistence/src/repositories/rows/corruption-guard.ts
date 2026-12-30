import type { Result, ValidationError } from '@yo/domain'
import type { Decoder } from '../../codec/decoder'
import { PersistenceCorruptionError } from '../../errors'
import type { SqlValue } from '../../sql/sql-database'

/**
 * Turns every way a stored row can be wrong into a `PersistenceCorruptionError`
 * naming the table and row, so bad data never becomes an invalid domain object.
 */
export class CorruptionGuard {
    constructor(readonly table: string) {}

    /** Parses a JSON column. */
    json(rowId: string, column: string, value: SqlValue | undefined): unknown {
        if (typeof value !== 'string')
            throw this.corrupt(rowId, `${column} is not JSON text`)
        try {
            return JSON.parse(value) as unknown
        } catch (error) {
            throw this.corrupt(rowId, `${column} is not valid JSON`, error)
        }
    }

    /** Checks the shape of the assembled row data. */
    shape<T>(rowId: string, decoder: Decoder<T>, input: unknown): T {
        const decoded = decoder.decode(input)
        if (!decoded.ok)
            throw this.corrupt(
                rowId,
                `${decoded.error.path} ${decoded.error.message}`
            )
        return decoded.value
    }

    /** Unwraps a domain constructor's result. */
    domain<T>(rowId: string, result: Result<T, ValidationError>): T {
        if (!result.ok)
            throw this.corrupt(
                rowId,
                `${result.error.code}: ${result.error.message}`,
                result.error
            )
        return result.value
    }

    corrupt(
        rowId: string,
        reason: string,
        cause?: unknown
    ): PersistenceCorruptionError {
        return new PersistenceCorruptionError(this.table, rowId, reason, cause)
    }
}

/** SQL NULL → absent. */
export function nullable<T>(value: T | null | undefined): T | undefined {
    return value === null ? undefined : value
}

/** 0/1 column → boolean; anything else passes through for the decoder to reject. */
export function flag(value: SqlValue | undefined): unknown {
    return value === 1 ? true : value === 0 ? false : value
}

/** Row id for error messages. */
export function rowIdOf(value: SqlValue | undefined): string {
    return typeof value === 'string' || typeof value === 'number'
        ? String(value)
        : '?'
}
