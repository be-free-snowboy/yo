import type { YoApplication } from '@yo/application'
import { HapticsProvider, ThemeProvider } from '@yo/ui'
import { createContext, useContext, type ReactNode } from 'react'
import { NotificationProvider } from '../components/Notifications'
import type { DeviceServices, YoContainer } from './container'

const ContainerContext = createContext<YoContainer | undefined>(undefined)

export interface YoProviderProps {
    readonly container: YoContainer
    /** Tests switch animations off. */
    readonly reduceMotion?: boolean
    readonly children: ReactNode
}

/**
 * Hands the composed application to every screen (DIP: screens depend on use cases,
 * never on adapters) together with the design system's theme and haptics port.
 */
export function YoProvider({
    container,
    reduceMotion,
    children,
}: YoProviderProps) {
    return (
        <ContainerContext.Provider value={container}>
            <ThemeProvider
                {...(reduceMotion !== undefined ? { reduceMotion } : {})}
            >
                <HapticsProvider haptics={container.haptics}>
                    <NotificationProvider>{children}</NotificationProvider>
                </HapticsProvider>
            </ThemeProvider>
        </ContainerContext.Provider>
    )
}

function useContainer(): YoContainer {
    const container = useContext(ContainerContext)
    if (!container) throw new Error('useYo() must be used inside <YoProvider>')
    return container
}

/** The use cases (YO_ARCHITECTURE §11). */
export function useYo(): YoApplication {
    return useContainer().app
}

export function useDevice(): DeviceServices {
    return useContainer().device
}
