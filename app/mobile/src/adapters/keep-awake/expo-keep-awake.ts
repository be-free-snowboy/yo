import type { KeepAwake } from '@yo/application'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'

/** Keeps the screen on while the camera counts (spec "화면 켜둠"); tagged per caller. */
export class ExpoKeepAwake implements KeepAwake {
    activate(tag: string): Promise<void> {
        return activateKeepAwakeAsync(tag)
    }

    deactivate(tag: string): Promise<void> {
        return deactivateKeepAwake(tag)
    }
}
