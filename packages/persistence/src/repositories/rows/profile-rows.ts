import type { UserProfile } from '@yo/domain'
import { PROFILE_DATA, ProfileCodec } from '../../records/profile-record'
import type { SqlRow } from '../../sql/sql-database'
import { StatementBuilder, type RowValues } from '../../sql/statements'
import { CorruptionGuard, flag, nullable } from './corruption-guard'

const COLUMNS = [
    'id',
    'goal',
    'available_days',
    'equipment',
    'sore_areas',
    'week_starts_on',
    'locale',
    'time_zone',
    'voice_enabled',
    'medical_notice_accepted_at',
] as const
type Column = (typeof COLUMNS)[number]

/** The single-row `profile` table ⇄ `UserProfile`. */
export class ProfileRows {
    static readonly ROW_ID = 1
    readonly statements = new StatementBuilder<Column>('profile', COLUMNS)
    private readonly guard = new CorruptionGuard('profile')
    private readonly codec = new ProfileCodec()

    toRow(profile: UserProfile): RowValues<Column> {
        const data = this.codec.toData(profile)
        return {
            id: ProfileRows.ROW_ID,
            goal: data.goal,
            available_days: JSON.stringify(data.availableDays),
            equipment: JSON.stringify(data.equipment),
            sore_areas: JSON.stringify(data.soreAreas),
            week_starts_on: data.weekStartsOn,
            locale: data.locale,
            time_zone: data.timeZone,
            voice_enabled: data.voiceEnabled ? 1 : 0,
            medical_notice_accepted_at: data.medicalNoticeAcceptedAt ?? null,
        }
    }

    fromRow(row: SqlRow): UserProfile {
        const id = String(ProfileRows.ROW_ID)
        const data = this.guard.shape(id, PROFILE_DATA, {
            goal: row.goal,
            availableDays: this.guard.json(
                id,
                'available_days',
                row.available_days
            ),
            equipment: this.guard.json(id, 'equipment', row.equipment),
            soreAreas: this.guard.json(id, 'sore_areas', row.sore_areas),
            weekStartsOn: row.week_starts_on,
            locale: row.locale,
            timeZone: row.time_zone,
            voiceEnabled: flag(row.voice_enabled),
            medicalNoticeAcceptedAt: nullable(row.medical_notice_accepted_at),
        })
        return this.guard.domain(id, this.codec.toDomain(data))
    }
}
