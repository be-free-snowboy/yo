# @yo/persistence

The device database of Yo: the SQL port, schema and forward-only migrations,
repository implementations of the `@yo/application` ports, and versioned backups.

For many users this database is **the only copy of years of training history**. Every
rule below exists so that it is never silently corrupted, always migrates forward, and
so that a backup written today still restores in ten years.
See [Yo Architecture §9](../../docs/architecture/YO_ARCHITECTURE.md) and
[ADR 0004](../../docs/adr/0004-local-first-storage.md).

```ts
import {
    MigrationRunner,
    YO_MIGRATIONS,
    createRepositories,
    SqliteUnitOfWork,
} from '@yo/persistence'
import { NodeSqliteDatabase } from '@yo/persistence/node' // tests / tooling only

const db = NodeSqliteDatabase.open('yo.db')
const migrated = await new MigrationRunner(YO_MIGRATIONS).migrate(db) // Result<…, SchemaTooNewError>
const repos = createRepositories(db)
const uow = new SqliteUnitOfWork(db)
```

## Layers

| Layer        | Files                                    | Responsibility                                                                                                                                                                    |
| ------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQL port     | `sql/`                                   | `SqlDatabase` (`exec`, `run`, `get`, `all`, `transaction`). `SerializedDatabase` adds statement serialization and nested transactions (SAVEPOINTs) over a raw `SqlDriver`.        |
| Adapters     | `node/` (subpath `@yo/persistence/node`) | `NodeSqliteDatabase` over `node:sqlite`. Never imported by the main entry, so the mobile bundle never sees `node:sqlite`. The device adapter lives in `app/mobile`.               |
| Records      | `records/`                               | Plain JSON-safe shape of each entity (`ExerciseData`, …), a structural `Decoder` for it, and a codec to/from the domain. Rehydration always goes through the domain constructors. |
| Rows         | `repositories/rows/`                     | Table rows ⇄ domain. Anything wrong becomes `PersistenceCorruptionError { table, rowId }`.                                                                                        |
| Repositories | `repositories/`                          | One class per application port, `SqliteRepositories`/`createRepositories`, `SqliteUnitOfWork`.                                                                                    |
| Schema       | `schema/`                                | `MigrationRunner`, `YO_MIGRATIONS`, `ConnectionPragmas`, `IntegrityCheck`.                                                                                                        |
| Backup       | `backup/`                                | `BackupExporter`, `BackupImporter`, `BackupDecoder`, `BackupMigrator`, `BackupSerializer`.                                                                                        |

## Transactions and concurrency

- One connection; every level (the database and each open transaction) runs its
  statements **one at a time in call order**. A statement on the database waits while a
  transaction is open, so it can never leak into — or be rolled back with — someone
  else's transaction.
- `db.transaction(work)` is `BEGIN IMMEDIATE … COMMIT`; `tx.transaction(work)` is a
  SAVEPOINT. A thrown error rolls back that level and propagates. A failing `COMMIT`
  (e.g. a deferred foreign key) is rolled back explicitly.
- Inside `transaction(work)` / `uow.run(work)` use **only** the handle or repositories
  passed to `work`. Using the outer database from inside would wait for the
  transaction forever.
- A transaction handle is dead once its transaction ends (`InvariantViolation`).

### Writing the device adapter (expo-sqlite)

Implement `SqlDriver` with `execAsync`, `runAsync` (→ `{ changes, lastInsertRowId }`),
`getFirstAsync` (`null` → `undefined`) and `getAllAsync`, then
`new SerializedDatabase(driver)`. Do **not** wrap calls in `withTransactionAsync`:
transactions are issued as plain SQL by `SerializedDatabase`. Return BLOBs as
`Uint8Array` (zero-length blobs as an empty `Uint8Array`, never `null`). Run the
integration suite's scenarios against it on device.

## Schema (v1)

All tables are `STRICT`. `LocalDate` is `TEXT 'YYYY-MM-DD'` (sorts chronologically),
instants are `INTEGER` epoch ms, `TimeOfDay` is `TEXT 'HH:mm'`, booleans are `INTEGER
0/1`, small structured values are JSON `TEXT` guarded by `json_valid`.

| Table              | Key                                     | Notes                                                                                                                                                                                                                 |
| ------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile`          | `id = 1`                                | Single row.                                                                                                                                                                                                           |
| `exercises`        | `id`                                    | `muscles`, `equipment`, `loads`, `progression` as JSON; `archived` flag; `motion_template_id` → `motion_templates` (deferred FK); `CHECK (kind = 'motion') = (motion_template_id IS NOT NULL)` (invariant 3).         |
| `motion_templates` | `id`                                    | `exercise_id` → `exercises` (deferred); `frames` BLOB of little-endian Float32 (`frame × 33 × 3`); `UNIQUE (exercise_id, version)`.                                                                                   |
| `set_pieces`       | `id`                                    | One row **per goal version**; `revision` (table-wide insertion order) breaks ties between versions with the same `valid_from`; index `(exercise_id, valid_from, revision)`; a trigger forbids `UPDATE` (invariant 4). |
| `week_plans`       | `id`                                    | Partial unique indexes: at most one `active` and one `proposed` plan per `week_start`.                                                                                                                                |
| `week_plan_items`  | `(plan_id, weekday, position)`          | Goals per weekday, in order. No FK to `set_pieces`: a proposal may name versions saved only on acceptance.                                                                                                            |
| `sessions`         | `id`                                    | Readiness columns all-or-nothing; `ended_at ≥ started_at`; partial index on unfinished sessions. `plan_id` → `week_plans` (deferred).                                                                                 |
| `set_logs`         | `(session_id, set_piece_id, set_index)` | `position` keeps recording order; cascade-deleted with the session; `exercise_id` → `exercises` (deferred). No FK to `set_pieces` (a log carries its own target).                                                     |
| `action_plans`     | `id`                                    |                                                                                                                                                                                                                       |
| `settings`         | `key`                                   | Credential-like keys are refused (see below).                                                                                                                                                                         |

Closed vocabularies that the domain may grow (modality, plan status, …) are **not**
`CHECK`ed in SQL — SQLite cannot alter a `CHECK` without rebuilding the table — but
validated on every read through exhaustive lists derived from the domain types (adding a
union member fails compilation in `records/enums.ts` until storage handles it).

### Repository semantics worth knowing

- `ExerciseRepository.list()` returns **non-archived** exercises; `get(id)` also returns
  archived ones (reports). `save` never changes the archived flag; `archive` is
  idempotent.
- A motion exercise references its template and the template references the exercise:
  save an exercise and its new template in **one unit of work** (or the template first,
  while the exercise is still a timer exercise — the library's natural order).
- `SetPieceRepository.save` inserts a new version; saving the same id with identical
  content is a no-op, with different content a `PersistenceConflictError`.
- `WeekPlanRepository.save` of a second active (or proposed) plan for the same week is
  a `PersistenceConflictError` — archive the old one first, in the same unit of work.
- `SessionRepository.save` writes the session and replaces its set logs atomically.
- Corrupt rows throw `PersistenceCorruptionError` (code `persistence.corrupt`) naming
  table and row, with the domain `ValidationError` as `cause`.

## Migrations policy

1. Versions live in `PRAGMA user_version`. `YO_MIGRATIONS` is append-only and numbered
   `1..n`; a released migration is **never edited** — fixes ship as a new migration.
2. Each migration runs in its own transaction together with its version bump, then
   `PRAGMA foreign_key_check` must be clean before commit. A crash leaves the database
   at the previous consistent version; re-running is a no-op.
3. A database whose version is newer than the build is refused with
   `SchemaTooNewError` and not touched (downgrades must never corrupt data).
4. `PRAGMA foreign_keys = ON` and `journal_mode = WAL` are applied on every
   connection by `MigrationRunner.migrate` (via `ConnectionPragmas`).
5. Table changes that SQLite cannot `ALTER` use the documented 12-step rebuild inside
   the migration; any trigger the rebuild touches is dropped and recreated there.
6. `IntegrityCheck` (`quick_check` + foreign keys) can be run before a backup or after
   a crash.

## Backup format and versioning

```jsonc
{
  "format": "yo-backup",
  "version": 1,               // backup document version (not the schema version)
  "exportedAt": 1766000000000, // epoch ms, from the Clock port
  "schemaVersion": 1,          // informational
  "data": {
    "profile": { … } | null,
    "exercises": [{ …ExerciseData, "archived": false }],
    "motionTemplates": [{ …fields, "frames": "<base64 of Float32 LE>" }],
    "setPieces": [ … ],        // in saved order (same-day versions: later wins)
    "weekPlans": [{ …, "days": { "mon": ["sp.1"], … } }],
    "sessions": [{ …, "setLogs": [ … ] }],
    "actionPlans": [ … ],
    "settings": [{ "key": "…", "value": "…" }]
  }
}
```

- Optional fields are **absent**, never `null`. Frames are standard padded base64 of
  the little-endian Float32 bytes (bit-exact on every platform).
- **Secrets never leave the device.** API keys live only in the OS secure store
  (invariant 1). As a second line of defence, settings keys that start with `secret.`
  or contain `apikey`, `token`, `password` or `secret` (case and punctuation ignored)
  are refused by `SettingsStore.set`, never exported, and dropped on import.
- **Export** reads one consistent snapshot (a transaction) and rehydrates every row
  through the domain: a backup that exports is a backup that imports.
- **Import** = parse → `BackupMigrator` → `BackupDecoder` (structure, every record
  through its domain constructor, cross-record references and uniqueness) → replace
  **all** data in one transaction. Any invalid record ⇒ nothing is written and a
  `BackupValidationError` lists every issue with its JSON path. A failing write is
  rolled back, leaving the previous data intact.
- Errors: `BackupFormatError` (not a Yo backup), `BackupVersionError` (newer than the
  build, or no migration path), `BackupValidationError` (invalid records).

Versioning rules:

1. The record types in `records/` **are** the current backup format. Any change to
   them (a field added, renamed, re-typed, re-interpreted) bumps
   `CURRENT_BACKUP_VERSION` and adds a `BackupMigration` from the previous version.
2. Migrations are pure JSON transformations (no database, no clock), chained one
   version at a time, and never removed: a v1 file must still restore when the format
   is at v9.
3. `__integration__/fixtures/backup-v1.json` is a committed golden file. It must keep
   importing forever; never regenerate it — add `backup-v2.json` next to it instead.

## Known domain gaps (proposed upstream changes)

- `SetPiece.restore` re-checks the repetition rule against the exercise **as it is
  now**. If an exercise later loses its motion template, its historical `reps` goal
  versions can no longer be read (history, `currentAt`, and backups fail with
  `PersistenceCorruptionError`). History is a fact: restoring a stored version should
  only require the exercise id to match.
- `Session.restore` does not reject duplicate `(setPieceId, setIndex)` logs; the
  database does (primary key).
- Several closed vocabularies are only type-level in the domain (exercise kind and
  modality, camera view, goal source, plan status, pain light, set-log `countedBy`/
  `targetType`, `weekStartsOn`); persistence validates them on read.
