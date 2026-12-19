import { createYoApplication } from '@yo/application'
import { Result, type DomainError } from '@yo/domain'
import {
    SqliteBackupStore,
    SqliteUnitOfWork,
    createRepositories,
} from '@yo/persistence'
import { FetchHttpClient, TimerSleeper } from '../adapters/ai/fetch-http-client'
import { ExpoAuthSession } from '../adapters/ai/auth-session'
import {
    OPENROUTER_CALLBACK_URL,
    createOpenRouterAuth,
} from '../adapters/ai/openrouter-sign-in'
import { YoLlmClientFactory } from '../adapters/ai/yo-llm-client-factory'
import { ExpoAudioCuePlayer } from '../adapters/audio/expo-audio-cue-player'
import { ExpoBackupFiles } from '../adapters/backup/expo-backup-files'
import { ExpoRandomSource, ExpoSha256 } from '../adapters/crypto/random-source'
import { ExpoHaptics } from '../adapters/haptics/expo-haptics'
import { UuidV7IdGenerator } from '../adapters/ids/uuid-v7-id-generator'
import { ExpoKeepAwake } from '../adapters/keep-awake/expo-keep-awake'
import { createLiveActivity } from '../adapters/live-activity/create-live-activity'
import { ExpoNotificationScheduler } from '../adapters/notifications/expo-notification-scheduler'
import { createPoseSource, isPoseCameraAvailable } from '../adapters/pose'
import { ExpoSecretStore } from '../adapters/secrets/expo-secret-store'
import { openYoDatabase } from '../adapters/sqlite/open-yo-database'
import { availableStorageBytes } from '../adapters/storage/expo-storage-status'
import { IntlLocalTimeResolver } from '../adapters/time/intl-local-time-resolver'
import { SystemClock } from '../adapters/time/system-clock'
import { ZoneOffsets } from '../adapters/time/zone-offsets'
import type { YoContainer } from './container'

/**
 * The composition root (YO_ARCHITECTURE §10): builds every device adapter, opens and
 * migrates the database, and wires `createYoApplication` exactly once. Nothing else in
 * the app constructs an adapter; screens receive the result through `YoProvider`.
 */
export async function createMobileContainer(): Promise<
    Result<YoContainer, DomainError>
> {
    ExpoNotificationScheduler.configureForeground()
    const opened = await openYoDatabase()
    if (!opened.ok) return Result.err(opened.error)
    const { db } = opened.value

    const clock = new SystemClock()
    const random = new ExpoRandomSource()
    const secrets = new ExpoSecretStore()
    const http = new FetchHttpClient()
    const sleeper = new TimerSleeper()
    const authSession = new ExpoAuthSession()

    const app = createYoApplication({
        repos: createRepositories(db),
        uow: new SqliteUnitOfWork(db),
        clock,
        ids: new UuidV7IdGenerator(random, () => clock.now()),
        time: new IntlLocalTimeResolver(),
        audio: new ExpoAudioCuePlayer(),
        notifications: new ExpoNotificationScheduler(),
        liveActivity: createLiveActivity(),
        keepAwake: new ExpoKeepAwake(),
        pose: createPoseSource(),
        secrets,
        backupStore: new SqliteBackupStore(db, clock),
        backupFiles: new ExpoBackupFiles(),
        llm: new YoLlmClientFactory({
            http,
            fetch: (input, init) => fetch(input, init),
            secrets,
            clock,
            random,
            sleeper,
        }),
        openRouterAuth: createOpenRouterAuth({
            http,
            secrets,
            random,
            sha256: new ExpoSha256(),
        }),
    })

    return Result.ok({
        app,
        haptics: new ExpoHaptics(),
        device: {
            cameraAvailable: isPoseCameraAvailable(),
            signIn: (url) => authSession.open(url, OPENROUTER_CALLBACK_URL),
            timeZone: ZoneOffsets.deviceTimeZone,
            availableStorageBytes,
        },
    })
}
