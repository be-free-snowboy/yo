import type { LlmClient, LlmCompletion, LlmError, LlmRequest } from '@yo/ai'
import type { LockScreenState, ScheduledCue, VoiceCue } from '@yo/coach'
import {
    LocalDate,
    Result,
    type Clock,
    type DomainError,
    type TimeOfDay,
} from '@yo/domain'
import type { PoseFrame } from '@yo/motion'
import type { AudioCuePlayer } from '../ports/audio'
import type {
    BackupFileRef,
    BackupFiles,
    BackupRestoreSummary,
    BackupStore,
} from '../ports/backup'
import type { LocalTimeResolver } from '../ports/clock'
import type { KeepAwake } from '../ports/keep-awake'
import type { LiveActivity } from '../ports/live-activity'
import type { AiProvider, LlmClientFactory } from '../ports/llm'
import type {
    LocalNotification,
    NotificationScheduler,
} from '../ports/notifications'
import type { PoseSource, PoseSourceStatus } from '../ports/pose'
import type { SecretStore } from '../ports/secrets'

/** A clock the test moves by hand, at a fixed UTC offset (default Seoul, +9 h). */
export class ManualClock implements Clock {
    constructor(
        private instant: number,
        readonly offsetMinutes = 540
    ) {}

    /** The instant of a local wall-clock time, e.g. `ManualClock.at('2026-12-18', '19:30')`. */
    static at(date: string, time = '09:00', offsetMinutes = 540): ManualClock {
        return new ManualClock(
            localInstant(date, time, offsetMinutes),
            offsetMinutes
        )
    }

    now(): number {
        return this.instant
    }

    today(): LocalDate {
        return LocalDate.fromInstant(this.instant, this.offsetMinutes)
    }

    offsetMinutesAt(): number {
        return this.offsetMinutes
    }

    advance(ms: number): void {
        this.instant += ms
    }

    set(instant: number): void {
        this.instant = instant
    }

    /** Moves to a local wall-clock time. */
    setLocal(date: string, time: string): void {
        this.instant = localInstant(date, time, this.offsetMinutes)
    }
}

function localInstant(date: string, time: string, offsetMinutes: number) {
    const [h, m] = time.split(':').map(Number) as [number, number]
    return (
        LocalDate.of(date).toEpochDay() * 86_400_000 +
        (h * 60 + m - offsetMinutes) * 60_000
    )
}

/** Converts local times at a fixed offset (no DST); real adapters use the tz database. */
export class FixedOffsetTimeResolver implements LocalTimeResolver {
    readonly calls: { date: string; time: string; timeZone: string }[] = []

    constructor(private readonly offsetMinutes = 540) {}

    instantOf(date: LocalDate, time: TimeOfDay, timeZone: string): number {
        this.calls.push({
            date: date.toString(),
            time: time.toString(),
            timeZone,
        })
        return localInstant(
            date.toString(),
            time.toString(),
            this.offsetMinutes
        )
    }
}

export class RecordingAudio implements AudioCuePlayer {
    readonly scheduled: ScheduledCue[] = []
    readonly played: VoiceCue[] = []
    cancels = 0

    async schedule(cues: readonly ScheduledCue[]): Promise<void> {
        this.scheduled.push(...cues)
    }

    async playNow(cues: readonly VoiceCue[]): Promise<void> {
        this.played.push(...cues)
    }

    async cancelScheduled(): Promise<void> {
        this.cancels++
        this.scheduled.length = 0
    }
}

/** Pending notifications by id, like the OS keeps them. */
export class RecordingNotifications implements NotificationScheduler {
    readonly pending = new Map<string, LocalNotification>()
    readonly cancelled: string[] = []

    async schedule(notifications: readonly LocalNotification[]): Promise<void> {
        for (const n of notifications) this.pending.set(n.id, n)
    }

    async cancelByPrefix(prefix: string): Promise<void> {
        this.cancelled.push(prefix)
        for (const id of this.pending.keys())
            if (id.startsWith(prefix)) this.pending.delete(id)
    }

    withPrefix(prefix: string): LocalNotification[] {
        return [...this.pending.values()]
            .filter((n) => n.id.startsWith(prefix))
            .toSorted((a, b) => a.at - b.at)
    }
}

export class RecordingLiveActivity implements LiveActivity {
    readonly states: {
        kind: 'start' | 'update' | 'end'
        state?: LockScreenState
    }[] = []
    running = false

    async start(state: LockScreenState): Promise<void> {
        this.running = true
        this.states.push({ kind: 'start', state })
    }

    async update(state: LockScreenState): Promise<void> {
        this.states.push({ kind: 'update', state })
    }

    async end(state?: LockScreenState): Promise<void> {
        this.running = false
        this.states.push({ kind: 'end', ...(state ? { state } : {}) })
    }

    get last(): LockScreenState | undefined {
        return this.states.at(-1)?.state
    }
}

export class RecordingKeepAwake implements KeepAwake {
    readonly active = new Set<string>()

    async activate(tag: string): Promise<void> {
        this.active.add(tag)
    }

    async deactivate(tag: string): Promise<void> {
        this.active.delete(tag)
    }
}

/** A camera the test feeds frame by frame. */
export class ManualPoseSource implements PoseSource {
    private listener: ((frame: PoseFrame) => void) | undefined
    private onStatus: ((status: PoseSourceStatus) => void) | undefined
    retries = 0
    starts = 0
    stops = 0

    get running(): boolean {
        return this.listener !== undefined
    }

    async start(
        onFrame: (frame: PoseFrame) => void,
        onStatus?: (status: PoseSourceStatus) => void
    ): Promise<void> {
        this.starts++
        this.listener = onFrame
        this.onStatus = onStatus
    }

    /** What the camera's supervisor would report. */
    report(status: PoseSourceStatus): void {
        this.onStatus?.(status)
    }

    retry(): void {
        this.retries++
    }

    async stop(): Promise<void> {
        this.stops++
        this.listener = undefined
        this.onStatus = undefined
    }

    /** Delivers frames while running; returns how many were delivered. */
    emit(frames: readonly PoseFrame[]): number {
        let delivered = 0
        for (const frame of frames) {
            if (!this.listener) break
            this.listener(frame)
            delivered++
        }
        return delivered
    }
}

export class MemorySecretStore implements SecretStore {
    readonly values = new Map<string, string>()

    async get(key: string): Promise<string | undefined> {
        return this.values.get(key)
    }

    async set(key: string, value: string): Promise<void> {
        this.values.set(key, value)
    }

    async delete(key: string): Promise<void> {
        this.values.delete(key)
    }
}

export class MemoryBackupFiles implements BackupFiles {
    readonly written = new Map<string, string>()
    readonly shared: BackupFileRef[] = []
    /** What the next `pick` returns (`undefined` = the user cancelled). */
    nextPick: string | undefined

    async write(fileName: string, text: string): Promise<BackupFileRef> {
        this.written.set(fileName, text)
        return { uri: `memory://${fileName}`, fileName }
    }

    async share(file: BackupFileRef): Promise<void> {
        this.shared.push(file)
    }

    async pick(): Promise<string | undefined> {
        return this.nextPick
    }
}

/** A backup store that keeps the last restored text (unit tests of the use cases). */
export class MemoryBackupStore implements BackupStore {
    restored: string | undefined

    constructor(
        private text = '{"format":"yo-backup","version":2}',
        private readonly restoreResult: Result<
            BackupRestoreSummary,
            DomainError
        > = Result.ok({
            fromVersion: 2,
            exportedAt: 0,
            counts: {},
            skippedSecretSettings: 0,
        })
    ) {}

    async exportText(): Promise<string> {
        return this.text
    }

    async restoreText(
        text: string
    ): Promise<Result<BackupRestoreSummary, DomainError>> {
        if (this.restoreResult.ok) {
            this.restored = text
            this.text = text
        }
        return this.restoreResult
    }
}

/** An LLM client that answers with scripted completions (or errors) in order. */
export class ScriptedLlmClient implements LlmClient {
    readonly requests: LlmRequest[] = []

    constructor(
        readonly provider: string,
        private readonly answers: Result<LlmCompletion, LlmError>[]
    ) {}

    async complete(
        request: LlmRequest
    ): Promise<Result<LlmCompletion, LlmError>> {
        this.requests.push(request)
        const next = this.answers.shift()
        if (!next) throw new Error('ScriptedLlmClient: no answer left')
        return next
    }
}

export class FakeLlmClientFactory implements LlmClientFactory {
    readonly created: { provider: AiProvider; model: string | undefined }[] = []

    constructor(private readonly client: LlmClient) {}

    create(provider: AiProvider, model: string | undefined): LlmClient {
        this.created.push({ provider, model })
        return this.client
    }
}
