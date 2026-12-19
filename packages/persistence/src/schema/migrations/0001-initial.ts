import { SqlScriptMigration } from '../migration'

const DATE = (column: string) =>
    `CHECK (${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`
const FLAG = (column: string) => `CHECK (${column} IN (0, 1))`
const JSON_TEXT = (column: string) => `CHECK (json_valid(${column}))`

/**
 * Schema v1. Conventions: STRICT tables (column types are enforced); LocalDate as
 * TEXT `YYYY-MM-DD` (sorts chronologically); instants as INTEGER epoch ms; TimeOfDay as
 * TEXT `HH:mm`; booleans as INTEGER 0/1. Closed vocabularies that the domain may grow
 * (modality, status, …) are validated by the domain on read, not by CHECKs, so adding
 * a value never needs a table rebuild. Foreign keys that may be satisfied later in the
 * same transaction are DEFERRABLE INITIALLY DEFERRED.
 */
export const migration0001 = new SqlScriptMigration(1, 'initial schema', [
    `CREATE TABLE profile (
        id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
        goal TEXT NOT NULL,
        available_days TEXT NOT NULL ${JSON_TEXT('available_days')},
        equipment TEXT NOT NULL ${JSON_TEXT('equipment')},
        sore_areas TEXT NOT NULL ${JSON_TEXT('sore_areas')},
        week_starts_on TEXT NOT NULL,
        locale TEXT NOT NULL,
        time_zone TEXT NOT NULL,
        voice_enabled INTEGER NOT NULL ${FLAG('voice_enabled')},
        medical_notice_accepted_at INTEGER
    ) STRICT`,

    `CREATE TABLE exercises (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        kind TEXT NOT NULL,
        modality TEXT NOT NULL,
        muscles TEXT NOT NULL ${JSON_TEXT('muscles')},
        equipment TEXT NOT NULL ${JSON_TEXT('equipment')},
        loads TEXT NOT NULL ${JSON_TEXT('loads')},
        progression TEXT NOT NULL ${JSON_TEXT('progression')},
        motion_template_id TEXT
            REFERENCES motion_templates (id) DEFERRABLE INITIALLY DEFERRED,
        library_key TEXT,
        archived INTEGER NOT NULL DEFAULT 0 ${FLAG('archived')},
        -- Yo invariant 3: counted by the camera exactly when a template is attached.
        CHECK ((kind = 'motion') = (motion_template_id IS NOT NULL))
    ) STRICT`,
    `CREATE INDEX exercises_library_key ON exercises (library_key)
        WHERE library_key IS NOT NULL`,

    `CREATE TABLE motion_templates (
        id TEXT PRIMARY KEY NOT NULL,
        exercise_id TEXT NOT NULL
            REFERENCES exercises (id) DEFERRABLE INITIALLY DEFERRED,
        version INTEGER NOT NULL CHECK (version >= 1),
        view TEXT NOT NULL,
        fps REAL NOT NULL,
        -- frame × 33 × (x, y, z), Float32 little-endian
        frames BLOB NOT NULL CHECK (length(frames) % 4 = 0),
        signal TEXT NOT NULL ${JSON_TEXT('signal')},
        threshold_low REAL NOT NULL,
        threshold_high REAL NOT NULL,
        rest_side TEXT NOT NULL,
        rep_ms_min REAL NOT NULL,
        rep_ms_max REAL NOT NULL,
        ref_range REAL NOT NULL,
        UNIQUE (exercise_id, version)
    ) STRICT`,

    `CREATE TABLE set_pieces (
        id TEXT PRIMARY KEY NOT NULL,
        -- domain revision: 1 for the first goal, +1 per version of the same exercise
        revision INTEGER NOT NULL CHECK (revision >= 1),
        supersedes TEXT,
        exercise_id TEXT NOT NULL
            REFERENCES exercises (id) DEFERRABLE INITIALLY DEFERRED,
        sets INTEGER NOT NULL,
        target_type TEXT NOT NULL,
        target_amount INTEGER NOT NULL,
        rest_sec INTEGER NOT NULL,
        valid_from TEXT NOT NULL ${DATE('valid_from')},
        source TEXT NOT NULL,
        reason TEXT,
        UNIQUE (exercise_id, revision),
        CHECK ((revision = 1) = (supersedes IS NULL))
    ) STRICT`,
    `CREATE INDEX set_pieces_history ON set_pieces (exercise_id, valid_from, revision)`,
    // Yo invariant 4: a goal version is never overwritten; changes are new rows.
    `CREATE TRIGGER set_pieces_immutable BEFORE UPDATE ON set_pieces
        BEGIN SELECT RAISE(ABORT, 'set_pieces rows are immutable goal versions'); END`,

    `CREATE TABLE week_plans (
        id TEXT PRIMARY KEY NOT NULL,
        week_start TEXT NOT NULL ${DATE('week_start')},
        status TEXT NOT NULL,
        rationale TEXT
    ) STRICT`,
    `CREATE INDEX week_plans_week_start ON week_plans (week_start)`,
    `CREATE UNIQUE INDEX week_plans_one_active ON week_plans (week_start)
        WHERE status = 'active'`,
    `CREATE UNIQUE INDEX week_plans_one_proposed ON week_plans (week_start)
        WHERE status = 'proposed'`,
    // No foreign key to set_pieces: a proposal may name goal versions that are only
    // saved when the user accepts it.
    `CREATE TABLE week_plan_items (
        plan_id TEXT NOT NULL REFERENCES week_plans (id) ON DELETE CASCADE,
        weekday TEXT NOT NULL,
        position INTEGER NOT NULL CHECK (position >= 0),
        set_piece_id TEXT NOT NULL,
        PRIMARY KEY (plan_id, weekday, position),
        UNIQUE (plan_id, weekday, set_piece_id)
    ) STRICT, WITHOUT ROWID`,
    `CREATE INDEX week_plan_items_set_piece ON week_plan_items (set_piece_id)`,

    `CREATE TABLE sessions (
        id TEXT PRIMARY KEY NOT NULL,
        date TEXT NOT NULL ${DATE('date')},
        plan_id TEXT REFERENCES week_plans (id) DEFERRABLE INITIALLY DEFERRED,
        started_at INTEGER NOT NULL,
        ended_at INTEGER,
        rpe INTEGER,
        readiness_sleep INTEGER,
        readiness_fatigue INTEGER,
        readiness_pain INTEGER,
        pain_after INTEGER,
        pain_next_morning INTEGER,
        light TEXT,
        minimal INTEGER NOT NULL ${FLAG('minimal')},
        CHECK (ended_at IS NULL OR ended_at >= started_at),
        CHECK ((readiness_sleep IS NULL) = (readiness_fatigue IS NULL)
           AND (readiness_sleep IS NULL) = (readiness_pain IS NULL))
    ) STRICT`,
    `CREATE INDEX sessions_date ON sessions (date, started_at)`,
    `CREATE INDEX sessions_unfinished ON sessions (started_at) WHERE ended_at IS NULL`,
    // set_piece_id has no foreign key: logs carry their own target, and a set may be
    // performed against a goal that is not stored (e.g. a scaled minimum session).
    `CREATE TABLE set_logs (
        session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
        set_piece_id TEXT NOT NULL,
        set_index INTEGER NOT NULL CHECK (set_index >= 0),
        position INTEGER NOT NULL CHECK (position >= 0),
        exercise_id TEXT NOT NULL
            REFERENCES exercises (id) DEFERRABLE INITIALLY DEFERRED,
        achieved INTEGER NOT NULL,
        target INTEGER NOT NULL,
        target_type TEXT NOT NULL,
        counted_by TEXT NOT NULL,
        corrections INTEGER NOT NULL,
        range_of_motion REAL,
        avg_hz REAL,
        started_at INTEGER NOT NULL,
        ended_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, set_piece_id, set_index),
        UNIQUE (session_id, position)
    ) STRICT`,
    `CREATE INDEX set_logs_exercise ON set_logs (exercise_id)`,

    `CREATE TABLE action_plans (
        id TEXT PRIMARY KEY NOT NULL,
        weekday TEXT NOT NULL,
        time TEXT NOT NULL CHECK (time GLOB '[0-2][0-9]:[0-5][0-9]'),
        place TEXT NOT NULL,
        enabled INTEGER NOT NULL ${FLAG('enabled')}
    ) STRICT`,

    `CREATE TABLE settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
    ) STRICT, WITHOUT ROWID`,
])
