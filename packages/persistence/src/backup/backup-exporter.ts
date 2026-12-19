import type { Clock } from '@yo/domain'
import { Base64 } from '../codec/base64'
import { Float32Blob } from '../codec/float32-blob'
import { ActionPlanCodec } from '../records/action-plan-record'
import { ExerciseCodec } from '../records/exercise-record'
import { MotionTemplateCodec } from '../records/motion-template-record'
import { ProfileCodec } from '../records/profile-record'
import { SessionCodec } from '../records/session-record'
import { SetPieceCodec } from '../records/set-piece-record'
import { WeekPlanCodec } from '../records/week-plan-record'
import { SqliteRepositories } from '../repositories/sqlite-repositories'
import { CURRENT_SCHEMA_VERSION } from '../schema/migrations'
import type { SqlDatabase } from '../sql/sql-database'
import {
    BACKUP_FORMAT,
    CURRENT_BACKUP_VERSION,
    type BackupDocument,
} from './backup-document'

/**
 * Reads everything the user owns into a `BackupDocument`, from one consistent
 * snapshot (a single transaction). Every row is rehydrated through the domain first,
 * so a backup that exports is a backup that imports; a corrupt row raises
 * `PersistenceCorruptionError` instead of producing an unrestorable file.
 * Credential-like settings are never exported (Yo invariant 1).
 */
export class BackupExporter {
    private readonly exerciseCodec = new ExerciseCodec()
    private readonly templateCodec = new MotionTemplateCodec()
    private readonly setPieceCodec = new SetPieceCodec()
    private readonly planCodec = new WeekPlanCodec()
    private readonly sessionCodec = new SessionCodec()
    private readonly profileCodec = new ProfileCodec()
    private readonly actionPlanCodec = new ActionPlanCodec()

    constructor(
        private readonly db: SqlDatabase,
        private readonly clock: Clock
    ) {}

    export(): Promise<BackupDocument> {
        return this.db.transaction(async (tx) => {
            const repos = new SqliteRepositories(tx)
            const profile = await repos.profile.get()
            const exercises = await repos.exercises.allWithStatus()
            const templates = await repos.templates.all()
            const setPieces = await repos.setPieces.all()
            const plans = await repos.plans.all()
            const sessions = await repos.sessions.all()
            const actionPlans = await repos.actionPlans.list()
            const settings = await repos.settings.entries()
            return {
                format: BACKUP_FORMAT,
                version: CURRENT_BACKUP_VERSION,
                exportedAt: this.clock.now(),
                schemaVersion: CURRENT_SCHEMA_VERSION,
                data: {
                    profile: profile ? this.profileCodec.toData(profile) : null,
                    exercises: exercises.map(({ exercise, archived }) => ({
                        ...this.exerciseCodec.toData(exercise),
                        archived,
                    })),
                    motionTemplates: templates.map((template) => ({
                        ...this.templateCodec.toFields(template),
                        frames: Base64.encode(
                            Float32Blob.encode(template.frames)
                        ),
                    })),
                    setPieces: setPieces.map((p) =>
                        this.setPieceCodec.toData(p)
                    ),
                    weekPlans: plans.map((p) => this.planCodec.toData(p)),
                    sessions: sessions.map((s) => this.sessionCodec.toData(s)),
                    actionPlans: actionPlans.map((a) =>
                        this.actionPlanCodec.toData(a)
                    ),
                    settings,
                },
            }
        })
    }
}
