import {
    Result,
    type ActionPlan,
    type Exercise,
    type MotionTemplate,
    type Session,
    type SetPiece,
    type UserProfile,
    type ValidationError,
    type WeekPlan,
} from '@yo/domain'
import { Base64 } from '../codec/base64'
import { D, type Decoder } from '../codec/decoder'
import { Float32Blob } from '../codec/float32-blob'
import { BackupValidationError, type BackupIssue } from '../errors'
import {
    ACTION_PLAN_DATA,
    ActionPlanCodec,
} from '../records/action-plan-record'
import { EXERCISE_DATA, ExerciseCodec } from '../records/exercise-record'
import {
    MOTION_TEMPLATE_FIELDS,
    MotionTemplateCodec,
} from '../records/motion-template-record'
import { PROFILE_DATA, ProfileCodec } from '../records/profile-record'
import { SESSION_DATA, SessionCodec } from '../records/session-record'
import { SET_PIECE_DATA, SetPieceCodec } from '../records/set-piece-record'
import { SETTING_DATA, type SettingData } from '../records/setting-record'
import { WEEK_PLAN_DATA, WeekPlanCodec } from '../records/week-plan-record'
import { SecretKeyPolicy } from '../secret-key-policy'
import {
    BACKUP_FORMAT,
    CURRENT_BACKUP_VERSION,
    type VersionedDocument,
} from './backup-document'

/** A backup's content as validated domain objects, ready to write. */
export interface BackupContents {
    readonly exportedAt: number
    readonly profile: UserProfile | undefined
    readonly exercises: readonly {
        readonly exercise: Exercise
        readonly archived: boolean
    }[]
    readonly templates: readonly MotionTemplate[]
    /** In saved order. */
    readonly setPieces: readonly SetPiece[]
    readonly plans: readonly WeekPlan[]
    readonly sessions: readonly Session[]
    readonly actionPlans: readonly ActionPlan[]
    readonly settings: readonly SettingData[]
    /** Credential-like settings found in the file and dropped (Yo invariant 1). */
    readonly skippedSecretSettings: number
}

const ENVELOPE = D.object({
    format: D.oneOf([BACKUP_FORMAT]),
    version: D.oneOf([CURRENT_BACKUP_VERSION]),
    exportedAt: D.integer(),
    schemaVersion: D.integer(),
    data: D.object({
        profile: D.unknown(),
        exercises: D.array(D.unknown()),
        motionTemplates: D.array(D.unknown()),
        setPieces: D.array(D.unknown()),
        weekPlans: D.array(D.unknown()),
        sessions: D.array(D.unknown()),
        actionPlans: D.array(D.unknown()),
        settings: D.array(D.unknown()),
    }),
})
const ARCHIVED = D.object({ archived: D.boolean() })
const FRAMES = D.object({ frames: D.string() })

/** Accumulates every problem instead of stopping at the first. */
class IssueLog {
    readonly issues: BackupIssue[] = []

    add(path: string, code: string, message: string): undefined {
        this.issues.push({ path, code, message })
        return undefined
    }

    shape<T>(path: string, decoder: Decoder<T>, input: unknown): T | undefined {
        const decoded = decoder.decode(input, path)
        return decoded.ok
            ? decoded.value
            : this.add(
                  decoded.error.path,
                  'backup.shape',
                  decoded.error.message
              )
    }

    domain<T>(path: string, result: Result<T, ValidationError>): T | undefined {
        return result.ok
            ? result.value
            : this.add(path, result.error.code, result.error.message)
    }

    /** Registers `id` in `seen`; reports a duplicate. */
    unique<T>(path: string, seen: Map<string, T>, id: string, value: T) {
        if (seen.has(id))
            this.add(path, 'backup.duplicate', `Duplicate id "${id}"`)
        else seen.set(id, value)
    }
}

/**
 * Validates a current-version backup document completely — structure, every record
 * through its domain constructor, and the cross-record rules the database enforces
 * (references, uniqueness) — and returns domain objects only if *everything* is
 * valid. Otherwise a `BackupValidationError` lists every issue with its JSON path.
 */
export class BackupDecoder {
    private readonly exerciseCodec = new ExerciseCodec()
    private readonly templateCodec = new MotionTemplateCodec()
    private readonly setPieceCodec = new SetPieceCodec()
    private readonly planCodec = new WeekPlanCodec()
    private readonly sessionCodec = new SessionCodec()
    private readonly profileCodec = new ProfileCodec()
    private readonly actionPlanCodec = new ActionPlanCodec()

    constructor(private readonly secrets = new SecretKeyPolicy()) {}

    decode(
        document: VersionedDocument
    ): Result<BackupContents, BackupValidationError> {
        const log = new IssueLog()
        const envelope = log.shape('$', ENVELOPE, document)
        if (!envelope) return this.failure(log)
        const { data } = envelope

        const profile =
            data.profile === null ? undefined : this.profile(log, data.profile)
        const exercises = this.exercises(log, data.exercises)
        const templates = this.templates(log, data.motionTemplates, exercises)
        this.checkTemplateLinks(log, exercises, templates)
        const setPieces = this.setPieces(log, data.setPieces, exercises)
        const plans = this.plans(log, data.weekPlans)
        const sessions = this.sessions(log, data.sessions, exercises, plans)
        const actionPlans = this.actionPlans(log, data.actionPlans)
        const { settings, skipped } = this.settings(log, data.settings)

        if (log.issues.length > 0) return this.failure(log)
        return Result.ok({
            exportedAt: envelope.exportedAt,
            profile,
            exercises: [...exercises.values()],
            templates: [...templates.values()],
            setPieces,
            plans: [...plans.values()],
            sessions,
            actionPlans,
            settings,
            skippedSecretSettings: skipped,
        })
    }

    private profile(log: IssueLog, raw: unknown): UserProfile | undefined {
        const path = '$.data.profile'
        const data = log.shape(path, PROFILE_DATA, raw)
        return data && log.domain(path, this.profileCodec.toDomain(data))
    }

    private exercises(log: IssueLog, raws: readonly unknown[]) {
        const out = new Map<string, { exercise: Exercise; archived: boolean }>()
        raws.forEach((raw, i) => {
            const path = `$.data.exercises[${i}]`
            const data = log.shape(path, EXERCISE_DATA, raw)
            const flag = log.shape(path, ARCHIVED, raw)
            const exercise =
                data && log.domain(path, this.exerciseCodec.toDomain(data))
            if (exercise && flag)
                log.unique(path, out, exercise.id, {
                    exercise,
                    archived: flag.archived,
                })
        })
        return out
    }

    private templates(
        log: IssueLog,
        raws: readonly unknown[],
        exercises: ReadonlyMap<string, unknown>
    ) {
        const out = new Map<string, MotionTemplate>()
        const versions = new Set<string>()
        raws.forEach((raw, i) => {
            const path = `$.data.motionTemplates[${i}]`
            const fields = log.shape(path, MOTION_TEMPLATE_FIELDS, raw)
            const encoded = log.shape(path, FRAMES, raw)
            if (!fields || !encoded) return
            const bytes = Base64.decode(encoded.frames)
            if (!bytes.ok)
                return log.add(`${path}.frames`, 'backup.frames', bytes.error)
            const frames = Float32Blob.decode(bytes.value)
            if (!frames.ok)
                return log.add(`${path}.frames`, 'backup.frames', frames.error)
            const template = log.domain(
                path,
                this.templateCodec.toDomain(fields, frames.value)
            )
            if (!template) return
            if (!exercises.has(template.exerciseId))
                log.add(
                    `${path}.exerciseId`,
                    'backup.missing_reference',
                    `Unknown or invalid exercise "${template.exerciseId}"`
                )
            const versionKey = `${template.exerciseId}#${template.version}`
            if (versions.has(versionKey))
                log.add(
                    `${path}.version`,
                    'backup.duplicate',
                    `Duplicate version ${template.version} for exercise "${template.exerciseId}"`
                )
            versions.add(versionKey)
            log.unique(path, out, template.id, template)
        })
        return out
    }

    private checkTemplateLinks(
        log: IssueLog,
        exercises: ReadonlyMap<string, { exercise: Exercise }>,
        templates: ReadonlyMap<string, MotionTemplate>
    ) {
        for (const { exercise } of exercises.values()) {
            const templateId = exercise.motionTemplateId
            if (templateId !== undefined && !templates.has(templateId))
                log.add(
                    `$.data.exercises[id=${exercise.id}].motionTemplateId`,
                    'backup.missing_reference',
                    `Unknown or invalid motion template "${templateId}"`
                )
        }
    }

    private setPieces(
        log: IssueLog,
        raws: readonly unknown[],
        exercises: ReadonlyMap<string, { exercise: Exercise }>
    ): SetPiece[] {
        const seen = new Map<string, SetPiece>()
        const out: SetPiece[] = []
        raws.forEach((raw, i) => {
            const path = `$.data.setPieces[${i}]`
            const data = log.shape(path, SET_PIECE_DATA, raw)
            if (!data) return
            const owner = exercises.get(data.exerciseId)
            if (!owner)
                return log.add(
                    `${path}.exerciseId`,
                    'backup.missing_reference',
                    `Unknown or invalid exercise "${data.exerciseId}"`
                )
            const piece = log.domain(
                path,
                this.setPieceCodec.toDomain(data, owner.exercise)
            )
            if (!piece) return
            log.unique(path, seen, piece.id, piece)
            out.push(piece)
        })
        return out
    }

    private plans(log: IssueLog, raws: readonly unknown[]) {
        const out = new Map<string, WeekPlan>()
        const weekSlots = new Set<string>()
        raws.forEach((raw, i) => {
            const path = `$.data.weekPlans[${i}]`
            const data = log.shape(path, WEEK_PLAN_DATA, raw)
            const plan = data && log.domain(path, this.planCodec.toDomain(data))
            if (!plan) return
            if (plan.status !== 'archived') {
                const slot = `${plan.weekStart.toString()}#${plan.status}`
                if (weekSlots.has(slot))
                    log.add(
                        `${path}.status`,
                        'backup.duplicate',
                        `More than one ${plan.status} plan for week ${plan.weekStart.toString()}`
                    )
                weekSlots.add(slot)
            }
            log.unique(path, out, plan.id, plan)
        })
        return out
    }

    private sessions(
        log: IssueLog,
        raws: readonly unknown[],
        exercises: ReadonlyMap<string, unknown>,
        plans: ReadonlyMap<string, unknown>
    ): Session[] {
        const seen = new Map<string, Session>()
        const out: Session[] = []
        raws.forEach((raw, i) => {
            const path = `$.data.sessions[${i}]`
            const data = log.shape(path, SESSION_DATA, raw)
            const session =
                data && log.domain(path, this.sessionCodec.toDomain(data))
            if (!session) return
            if (session.planId !== undefined && !plans.has(session.planId))
                log.add(
                    `${path}.planId`,
                    'backup.missing_reference',
                    `Unknown or invalid week plan "${session.planId}"`
                )
            const sets = new Set<string>()
            session.setLogs.forEach((setLog, j) => {
                const logPath = `${path}.setLogs[${j}]`
                if (!exercises.has(setLog.exerciseId))
                    log.add(
                        `${logPath}.exerciseId`,
                        'backup.missing_reference',
                        `Unknown or invalid exercise "${setLog.exerciseId}"`
                    )
                const key = `${setLog.setPieceId}#${setLog.setIndex}`
                if (sets.has(key))
                    log.add(
                        logPath,
                        'backup.duplicate',
                        `Set ${setLog.setIndex} of "${setLog.setPieceId}" recorded twice`
                    )
                sets.add(key)
            })
            log.unique(path, seen, session.id, session)
            out.push(session)
        })
        return out
    }

    private actionPlans(log: IssueLog, raws: readonly unknown[]) {
        const seen = new Map<string, ActionPlan>()
        raws.forEach((raw, i) => {
            const path = `$.data.actionPlans[${i}]`
            const data = log.shape(path, ACTION_PLAN_DATA, raw)
            const plan =
                data && log.domain(path, this.actionPlanCodec.toDomain(data))
            if (plan) log.unique(path, seen, plan.id, plan)
        })
        return [...seen.values()]
    }

    private settings(log: IssueLog, raws: readonly unknown[]) {
        const seen = new Map<string, SettingData>()
        let skipped = 0
        raws.forEach((raw, i) => {
            const path = `$.data.settings[${i}]`
            const setting = log.shape(path, SETTING_DATA, raw)
            if (!setting) return
            if (this.secrets.isSecret(setting.key)) skipped += 1
            else log.unique(path, seen, setting.key, setting)
        })
        return { settings: [...seen.values()], skipped }
    }

    private failure(log: IssueLog): Result<never, BackupValidationError> {
        const count = log.issues.length
        return Result.err(
            new BackupValidationError(
                'backup.invalid',
                `The backup has ${count} invalid record${count === 1 ? '' : 's'}; nothing was restored`,
                log.issues
            )
        )
    }
}
