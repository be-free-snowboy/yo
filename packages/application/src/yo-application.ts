import type { OpenRouterAuth } from '@yo/ai'
import type { Clock, IdGenerator } from '@yo/domain'
import {
    ActionPlanReminders,
    CreateActionPlan,
    DeleteActionPlan,
    ListActionPlans,
    RescheduleReminders,
    UpdateActionPlan,
} from './action-plans/action-plans'
import {
    ConnectOpenRouter,
    DisconnectAi,
    GetAiConnection,
    SaveAiApiKey,
} from './ai/ai-connection'
import { ExportBackup, ImportBackup } from './backup/backup'
import { AnalyzeReferenceClip } from './enrollment/analyze-reference-clip'
import { FrameRecorder } from './enrollment/frame-recorder'
import { RunMotionTrial } from './enrollment/run-motion-trial'
import { SaveMotionTemplate } from './enrollment/save-motion-template'
import { ArchiveExercise } from './exercises/archive-exercise'
import { CreateExercise, ListExercises } from './exercises/exercise-catalog'
import { EditGoal } from './goals/edit-goal'
import { RemoveMotionTemplate } from './goals/remove-motion-template'
import { CompleteOnboarding } from './onboarding/complete-onboarding'
import {
    MarkPainfulExercises,
    RecordMorningPain,
    RecordWorkoutSummary,
} from './pain/record-pain'
import type { AudioCuePlayer } from './ports/audio'
import type { BackupFiles, BackupStore } from './ports/backup'
import type { LocalTimeResolver } from './ports/clock'
import type { KeepAwake } from './ports/keep-awake'
import type { LiveActivity } from './ports/live-activity'
import type { LlmClientFactory } from './ports/llm'
import type { NotificationScheduler } from './ports/notifications'
import type { PoseSource } from './ports/pose'
import type { Repositories, UnitOfWork } from './ports/repositories'
import type { SecretStore } from './ports/secrets'
import { BuildMinimumSession } from './readiness/build-minimum-session'
import { CheckReadiness } from './readiness/check-readiness'
import {
    GetDayDetail,
    GetExerciseProgress,
    GetMonthCalendar,
    GetWeekReport,
} from './reports/reports'
import {
    AcceptWeeklyReview,
    KeepCurrentGoals,
} from './review/decide-weekly-review'
import { ApplyScheduleSuggestion } from './review/apply-schedule-suggestion'
import { PrepareWeeklyReview } from './review/prepare-weekly-review'
import { GetPreferences, UpdatePreferences } from './settings/preferences'
import { GetTodayOverview } from './today/get-today-overview'
import { GetWorkoutMoveOptions } from './today/move-workout-date'
import { GetWorkoutSchedule } from './today/workout-schedule'
import {
    WorkoutSessionService,
    type WorkoutOptions,
} from './workout/workout-session'

/** Every adapter the application needs; the composition root provides them. */
export interface ApplicationDeps {
    /** Repositories bound to the database (reads and single writes). */
    readonly repos: Repositories
    /** Atomic multi-row writes. */
    readonly uow: UnitOfWork
    readonly clock: Clock
    readonly ids: IdGenerator
    readonly time: LocalTimeResolver
    readonly audio: AudioCuePlayer
    readonly notifications: NotificationScheduler
    readonly liveActivity: LiveActivity
    readonly keepAwake: KeepAwake
    readonly pose: PoseSource
    readonly secrets: SecretStore
    readonly backupStore: BackupStore
    readonly backupFiles: BackupFiles
    /** Absent: AI planning is off in this build. */
    readonly llm?: LlmClientFactory
    /** Absent: OpenRouter sign-in is off in this build. */
    readonly openRouterAuth?: OpenRouterAuth
    readonly workout?: Partial<WorkoutOptions>
}

/**
 * Builds every use case once from the adapters — one object per user intent, ready for
 * the screens (YO_ARCHITECTURE §10: screens call use cases, never adapters).
 */
export function createYoApplication(deps: ApplicationDeps) {
    const { repos, uow, clock, ids } = deps
    const reminders = new ActionPlanReminders({
        repos,
        clock,
        time: deps.time,
        notifications: deps.notifications,
    })
    const reads = { repos, clock }
    const writes = { uow, clock, ids }
    const ai = { uow, repos, secrets: deps.secrets }
    return {
        onboarding: new CompleteOnboarding(writes),
        today: new GetTodayOverview(reads),
        workoutSchedule: new GetWorkoutSchedule(reads),
        workoutMoveOptions: new GetWorkoutMoveOptions(reads),
        checkReadiness: new CheckReadiness(reads),
        minimumSession: new BuildMinimumSession(reads),
        workout: new WorkoutSessionService(
            {
                repos,
                uow,
                clock,
                ids,
                audio: deps.audio,
                notifications: deps.notifications,
                liveActivity: deps.liveActivity,
                keepAwake: deps.keepAwake,
                pose: deps.pose,
            },
            deps.workout
        ),
        workoutSummary: new RecordWorkoutSummary({ uow }),
        morningPain: new RecordMorningPain({ uow }),
        painfulExercises: new MarkPainfulExercises({ uow }),
        exercises: new ListExercises(reads),
        createExercise: new CreateExercise(writes),
        archiveExercise: new ArchiveExercise({ uow, clock }),
        recorder: new FrameRecorder(deps.pose),
        analyzeReferenceClip: new AnalyzeReferenceClip({ repos }),
        motionTrial: new RunMotionTrial({ repos }),
        saveMotionTemplate: new SaveMotionTemplate(writes),
        editGoal: new EditGoal(writes),
        removeMotionTemplate: new RemoveMotionTemplate(writes),
        prepareReview: new PrepareWeeklyReview({
            repos,
            clock,
            ids,
            ...(deps.llm ? { llm: deps.llm } : {}),
        }),
        applyScheduleSuggestion: new ApplyScheduleSuggestion({ ids }),
        acceptReview: new AcceptWeeklyReview({ uow }),
        keepCurrentGoals: new KeepCurrentGoals({ uow, ids }),
        weekReport: new GetWeekReport(reads),
        monthCalendar: new GetMonthCalendar(reads),
        dayDetail: new GetDayDetail({ repos }),
        exerciseProgress: new GetExerciseProgress(reads),
        actionPlans: new ListActionPlans({ repos }),
        createActionPlan: new CreateActionPlan({ uow, ids, reminders }),
        updateActionPlan: new UpdateActionPlan({ uow, reminders }),
        deleteActionPlan: new DeleteActionPlan({ uow, reminders }),
        rescheduleReminders: new RescheduleReminders(reminders),
        aiConnection: new GetAiConnection(ai),
        saveAiApiKey: new SaveAiApiKey(ai),
        ...(deps.openRouterAuth
            ? {
                  connectOpenRouter: new ConnectOpenRouter({
                      ...ai,
                      auth: deps.openRouterAuth,
                  }),
              }
            : {}),
        disconnectAi: new DisconnectAi(ai),
        exportBackup: new ExportBackup({
            store: deps.backupStore,
            files: deps.backupFiles,
            repos,
            clock,
        }),
        importBackup: new ImportBackup({
            store: deps.backupStore,
            files: deps.backupFiles,
            reminders,
        }),
        preferences: new GetPreferences({ repos }),
        updatePreferences: new UpdatePreferences({ uow }),
    } as const
}

export type YoApplication = ReturnType<typeof createYoApplication>
