import { SqlScriptMigration } from '../migration'

/**
 * Schema v2 (trial #2, M4 and M8):
 * - `set_logs.adjusted`: the set was done at a lighter dose than the goal (readiness or
 *   minimum session), so progression must not read it as evidence that the goal is easy;
 * - `sessions.painful_exercises`: JSON array of exercise ids the user named as painful.
 * Existing rows default to "not adjusted" and "unanswered".
 */
export const migration0002 = new SqlScriptMigration(
    2,
    'adjusted set logs and painful exercises',
    [
        `ALTER TABLE set_logs ADD COLUMN adjusted INTEGER NOT NULL DEFAULT 0 CHECK (adjusted IN (0, 1))`,
        `ALTER TABLE sessions ADD COLUMN painful_exercises TEXT CHECK (painful_exercises IS NULL OR json_valid(painful_exercises))`,
    ]
)
