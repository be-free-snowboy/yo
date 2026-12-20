# ADR 0004 — Local-first SQLite with versioned backups

- Status: accepted
- Decision: expo-sqlite on device behind a `SqlDatabase` port; forward-only migrations
  (`PRAGMA user_version`); JSON backup format with its own version and migrator; API keys
  only in the OS secure store and never in backups. Sync is a phase-2 feature.
