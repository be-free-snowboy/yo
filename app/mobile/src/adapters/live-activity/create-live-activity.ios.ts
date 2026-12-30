import type { LiveActivity } from '@yo/application'
import { IosLiveActivity } from './ios-live-activity.ios'

/** iOS: a real Live Activity through expo-widgets. */
export const createLiveActivity = (): LiveActivity => new IosLiveActivity()
