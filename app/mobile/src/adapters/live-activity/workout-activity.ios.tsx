import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import {
    activityBackgroundTint,
    font,
    foregroundStyle,
    monospacedDigit,
    padding,
} from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity, type LiveActivityFactory } from 'expo-widgets'
import type { WorkoutActivityProps } from './workout-activity-props'

/**
 * The workout's Live Activity (lock screen and Dynamic Island). The layout below is
 * compiled by the `'widget'` directive into a string the widget extension evaluates,
 * so it must be self-contained: only its props and the `@expo/ui` SwiftUI globals.
 * `Text timerInterval` lets iOS count down by itself while the app sleeps (§4).
 */
function WorkoutActivityLayout(props: WorkoutActivityProps) {
    'widget'
    const timer =
        props.endsAt !== undefined && props.countFrom !== undefined ? (
            <Text
                timerInterval={{
                    lower: new Date(props.countFrom),
                    upper: new Date(props.endsAt),
                }}
                countsDown
                modifiers={[
                    font({ size: 44, weight: 'bold', design: 'rounded' }),
                    monospacedDigit(),
                    foregroundStyle(props.tint),
                ]}
            />
        ) : (
            <Text
                modifiers={[
                    font({ size: 44, weight: 'bold', design: 'rounded' }),
                    monospacedDigit(),
                    foregroundStyle(props.tint),
                ]}
            >
                {props.staticTime ?? props.progressText}
            </Text>
        )
    const small =
        props.endsAt !== undefined && props.countFrom !== undefined ? (
            <Text
                timerInterval={{
                    lower: new Date(props.countFrom),
                    upper: new Date(props.endsAt),
                }}
                countsDown
                modifiers={[monospacedDigit(), foregroundStyle(props.tint)]}
            />
        ) : (
            <Text modifiers={[foregroundStyle(props.tint)]}>
                {props.staticTime ?? props.phaseLabel}
            </Text>
        )
    return {
        banner: (
            <HStack
                modifiers={[
                    padding({ all: 16 }),
                    activityBackgroundTint('#000000'),
                ]}
            >
                <VStack alignment="leading">
                    <Text
                        modifiers={[
                            font({ textStyle: 'headline' }),
                            foregroundStyle('#FFFFFF'),
                        ]}
                    >
                        {props.title}
                    </Text>
                    <Text
                        modifiers={[
                            font({ textStyle: 'subheadline' }),
                            foregroundStyle('#8E8E93'),
                        ]}
                    >
                        {`${props.phaseLabel} · ${props.subtitle}`}
                    </Text>
                </VStack>
                <Spacer />
                {timer}
            </HStack>
        ),
        compactLeading: (
            <Text modifiers={[foregroundStyle(props.tint)]}>
                {props.phaseLabel}
            </Text>
        ),
        compactTrailing: small,
        minimal: small,
        expandedLeading: (
            <Text modifiers={[font({ textStyle: 'headline' })]}>
                {props.title}
            </Text>
        ),
        expandedTrailing: small,
        expandedBottom: (
            <Text modifiers={[foregroundStyle('#8E8E93')]}>
                {`${props.phaseLabel} · ${props.subtitle} · ${props.progressText}`}
            </Text>
        ),
    }
}

let factory: LiveActivityFactory<WorkoutActivityProps> | undefined

/** Created on first use (never at import time), so the module is safe to load anywhere. */
export function workoutActivityFactory(): LiveActivityFactory<WorkoutActivityProps> {
    factory ??= createLiveActivity<WorkoutActivityProps>(
        'YoWorkout',
        WorkoutActivityLayout
    )
    return factory
}
