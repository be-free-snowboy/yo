import type { Migration } from '../migration'
import { migration0001 } from './0001-initial'

/** Every released schema migration, in order. Append only. */
export const YO_MIGRATIONS: readonly Migration[] = Object.freeze([
    migration0001,
])

/** The schema version this build writes. */
export const CURRENT_SCHEMA_VERSION = YO_MIGRATIONS.length
