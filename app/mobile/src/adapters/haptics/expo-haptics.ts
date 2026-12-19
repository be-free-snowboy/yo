import type { HapticsPort, ImpactStyle, NotificationType } from '@yo/ui'
import {
    ImpactFeedbackStyle,
    NotificationFeedbackType,
    impactAsync,
    notificationAsync,
    selectionAsync,
} from 'expo-haptics'

const IMPACT: Readonly<Record<ImpactStyle, ImpactFeedbackStyle>> = {
    light: ImpactFeedbackStyle.Light,
    medium: ImpactFeedbackStyle.Medium,
    heavy: ImpactFeedbackStyle.Heavy,
    soft: ImpactFeedbackStyle.Soft,
    rigid: ImpactFeedbackStyle.Rigid,
}

const NOTIFY: Readonly<Record<NotificationType, NotificationFeedbackType>> = {
    success: NotificationFeedbackType.Success,
    warning: NotificationFeedbackType.Warning,
    error: NotificationFeedbackType.Error,
}

/** `@yo/ui`'s haptics port over expo-haptics (the design system wraps it in `SafeHaptics`). */
export class ExpoHaptics implements HapticsPort {
    selection(): Promise<void> {
        return selectionAsync()
    }

    impact(style: ImpactStyle): Promise<void> {
        return impactAsync(IMPACT[style])
    }

    notify(type: NotificationType): Promise<void> {
        return notificationAsync(NOTIFY[type])
    }
}
