import type { ActionPlanData } from '../records/action-plan-record'
import type { ExerciseData } from '../records/exercise-record'
import type { MotionTemplateFields } from '../records/motion-template-record'
import type { ProfileData } from '../records/profile-record'
import type { SessionData } from '../records/session-record'
import type { SetPieceData } from '../records/set-piece-record'
import type { SettingData } from '../records/setting-record'
import type { WeekPlanData } from '../records/week-plan-record'

export const BACKUP_FORMAT = 'yo-backup'

/** The backup document version this build writes. */
export const CURRENT_BACKUP_VERSION = 1

/** Any Yo backup, of any version, before migration. */
export interface VersionedDocument {
    readonly format: typeof BACKUP_FORMAT
    readonly version: number
    readonly [field: string]: unknown
}

export type ExerciseEntry = ExerciseData & { archived: boolean }
/** `frames`: base64 of the Float32 little-endian bytes. */
export type MotionTemplateEntry = MotionTemplateFields & { frames: string }

/** Everything the user owns, as plain JSON. Secrets are never included. */
export interface BackupData {
    profile: ProfileData | null
    exercises: ExerciseEntry[]
    motionTemplates: MotionTemplateEntry[]
    /** In the order they were saved (later same-day versions supersede earlier ones). */
    setPieces: SetPieceData[]
    weekPlans: WeekPlanData[]
    /** Each with its set logs, in recording order. */
    sessions: SessionData[]
    actionPlans: ActionPlanData[]
    settings: SettingData[]
}

/**
 * Backup format v1. A backup made today must restore in ten years: the version is
 * bumped for every change to this shape, and `BackupMigrator` upgrades old documents
 * step by step before import.
 */
export interface BackupDocument extends VersionedDocument {
    readonly version: typeof CURRENT_BACKUP_VERSION
    /** Epoch ms. */
    readonly exportedAt: number
    /** Database schema version of the exporting build (informational). */
    readonly schemaVersion: number
    readonly data: BackupData
}
