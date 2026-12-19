import { render } from '@testing-library/react-native'
import type { ReactElement, ReactNode } from 'react'
import { HapticsProvider } from '../haptics/HapticsProvider'
import { RecordingHaptics } from '../haptics/HapticsPort'
import { ThemeProvider } from '../theme/ThemeProvider'

export interface RenderUiOptions {
    readonly reduceMotion?: boolean
}

/** Renders inside the theme and a recording haptics port; returns the port. */
export async function renderUi(
    ui: ReactElement,
    options: RenderUiOptions = {}
) {
    const haptics = new RecordingHaptics()
    const Providers = ({ children }: { readonly children: ReactNode }) => (
        <ThemeProvider reduceMotion={options.reduceMotion ?? false}>
            <HapticsProvider haptics={haptics}>{children}</HapticsProvider>
        </ThemeProvider>
    )
    const result = await render(ui, { wrapper: Providers })
    return { ...result, haptics }
}
