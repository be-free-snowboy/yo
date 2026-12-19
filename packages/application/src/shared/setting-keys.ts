/**
 * Keys of the application's own rows in the settings table. None of them holds a
 * credential (keys live in the `SecretStore`; invariant 1).
 */
export const SettingKeys = {
    aiProvider: 'ai.provider',
    aiModel: 'ai.model',
    /** The command journal of the running workout (crash-safe resume). */
    workoutJournal: 'workout.journal',
    /** The count of the set in progress (a kill mid-set keeps its reps). */
    setProgress: 'workout.set_progress',
    lastBackupAt: 'backup.last_exported_at',
    /**
     * The local day the current schedule started (YYYY-MM-DD): onboarding, or a comeback
     * after a long break. Tells a partial week apart (trial #3, N4).
     */
    scheduleStartedOn: 'plan.schedule_started_on',
    /** Exercises registered since the last review, waiting to join a plan (JSON ids). */
    pendingExercises: 'plan.pending_exercises',
} as const
