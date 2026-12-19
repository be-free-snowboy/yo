import type { Clock } from '@yo/domain'

const DAY_MS = 86_400_000

/** Minutes since local midnight at `instantMs`, in the clock's (device) time zone. */
export function localMinutesAt(clock: Clock, instantMs: number): number {
    const local = instantMs + clock.offsetMinutesAt(instantMs) * 60_000
    return Math.floor((((local % DAY_MS) + DAY_MS) % DAY_MS) / 60_000)
}
