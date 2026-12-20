import type { Migration } from '../migration'
import { migration0001 } from './0001-initial'
import { migration0002 } from './0002-adjusted-sets-and-painful-exercises'

/** Every released schema migration, in order. Append only. */
export const YO_MIGRATIONS: readonly Migration[] = Object.freeze([
    migration0001,
    migration0002,
])

/** The schema version this build writes. */
export const CURRENT_SCHEMA_VERSION = YO_MIGRATIONS.length
