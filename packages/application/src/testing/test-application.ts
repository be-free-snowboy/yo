import { SequentialIdGenerator, type IdGenerator } from '@yo/domain'
import type { BackupStore } from '../ports/backup'
import type { LlmClientFactory } from '../ports/llm'
import type { Repositories, UnitOfWork } from '../ports/repositories'
import type { WorkoutOptions } from '../workout/workout-session'
import { createYoApplication } from '../yo-application'
import {
    FixedOffsetTimeResolver,
    ManualClock,
    ManualPoseSource,
    MemoryBackupFiles,
    MemoryBackupStore,
    MemorySecretStore,
    RecordingAudio,
    RecordingKeepAwake,
    RecordingLiveActivity,
    RecordingNotifications,
} from './fakes'
import {
    InMemoryRepositories,
    InMemoryUnitOfWork,
} from './in-memory-repositories'

export interface TestApplicationOptions {
    readonly clock?: ManualClock
    /** Real repositories (e.g. SQLite) instead of the in-memory ones. */
    readonly storage?: {
        readonly repos: Repositories
        readonly uow: UnitOfWork
    }
    readonly ids?: IdGenerator
    readonly backupStore?: BackupStore
    readonly llm?: LlmClientFactory
    readonly workout?: Partial<WorkoutOptions>
}

/**
 * The whole application wired to recording fakes — the same wiring as the app's
 * composition root, so tests (and the headless e2e suite) drive real use cases.
 */
export function createTestApplication(options: TestApplicationOptions = {}) {
    const memory = new InMemoryRepositories()
    const repos = options.storage?.repos ?? memory
    const uow = options.storage?.uow ?? new InMemoryUnitOfWork(memory)
    const fakes = {
        clock: options.clock ?? ManualClock.at('2026-12-18', '09:00'),
        ids: options.ids ?? new SequentialIdGenerator(),
        time: new FixedOffsetTimeResolver(),
        audio: new RecordingAudio(),
        notifications: new RecordingNotifications(),
        liveActivity: new RecordingLiveActivity(),
        keepAwake: new RecordingKeepAwake(),
        pose: new ManualPoseSource(),
        secrets: new MemorySecretStore(),
        backupStore: options.backupStore ?? new MemoryBackupStore(),
        backupFiles: new MemoryBackupFiles(),
    }
    const app = createYoApplication({
        repos,
        uow,
        ...fakes,
        ...(options.llm ? { llm: options.llm } : {}),
        workout: { prepareMs: 3000, ...options.workout },
    })
    return { app, repos, uow, memory, ...fakes }
}

export type TestApplication = ReturnType<typeof createTestApplication>
