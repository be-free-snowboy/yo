import { IconButton, useTheme } from '@yo/ui'
import { Stack, useRouter } from 'expo-router'
import { ko } from '../../../src/copy/ko'
import { Routes } from '../../../src/navigation/routes'
import { largeTitleStack } from '../../../src/navigation/stack-options'

/** 운동 tab stack: the grid (with + 운동 등록), then one exercise. */
export default function ExercisesStack() {
    const theme = useTheme()
    const router = useRouter()
    return (
        <Stack screenOptions={largeTitleStack(theme)}>
            <Stack.Screen
                name="index"
                options={{
                    title: ko.tabs.exercises,
                    headerRight: () => (
                        <IconButton
                            icon="plus"
                            accessibilityLabel={ko.exercises.add}
                            variant="plain"
                            onPress={() => router.push(Routes.newExercise)}
                        />
                    ),
                }}
            />
            <Stack.Screen
                name="[exerciseId]"
                options={{ title: '', headerLargeTitleEnabled: false }}
            />
        </Stack>
    )
}
