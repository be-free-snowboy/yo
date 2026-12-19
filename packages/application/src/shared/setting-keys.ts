/**
 * Keys of the application's own rows in the settings table. None of them holds a
 * credential (keys live in the `SecretStore`; invariant 1).
 */
export const SettingKeys = {
    aiProvider: 'ai.provider',
    aiModel: 'ai.model',
    /** The command journal of the running workout (crash-safe resume). */
    workoutJournal: 'workout.journal',
    lastBackupAt: 'backup.last_exported_at',
    /** The local day onboarding finished (YYYY-MM-DD): tells a partial first week apart. */
    onboardedOn: 'profile.onboarded_on',
} as const
