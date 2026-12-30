import type { LiveActivity } from '@yo/application'
import { NoopLiveActivity } from './noop-live-activity'

/**
 * Platform choice by file extension (Metro picks `.ios.ts` / `.android.ts`); this file
 * serves the remaining platforms and type-checking.
 */
export const createLiveActivity = (): LiveActivity => new NoopLiveActivity()
