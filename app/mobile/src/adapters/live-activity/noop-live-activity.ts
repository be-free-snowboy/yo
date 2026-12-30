import type { LiveActivity } from '@yo/application'

/** Platforms without a lock-screen countdown (web, tests): nothing to show. */
export class NoopLiveActivity implements LiveActivity {
    async start(): Promise<void> {}

    async update(): Promise<void> {}

    async end(): Promise<void> {}
}
