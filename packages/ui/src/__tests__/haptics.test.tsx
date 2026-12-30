import { renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import {
    HapticsProvider,
    NoopHaptics,
    RecordingHaptics,
    SafeHaptics,
    useHaptics,
    type HapticsPort,
} from '../haptics'
import { triggerHaptic } from '../primitives/haptic'

describe('SafeHaptics', () => {
    it('forwards calls to the inner port', () => {
        const inner = new RecordingHaptics()
        const safe = new SafeHaptics(inner)
        safe.selection()
        safe.impact('heavy')
        safe.notify('success')
        expect(inner.events).toEqual([
            { kind: 'selection' },
            { kind: 'impact', style: 'heavy' },
            { kind: 'notify', type: 'success' },
        ])
        inner.clear()
        expect(inner.events).toEqual([])
    })

    it('swallows thrown errors and rejected promises', async () => {
        const failing: HapticsPort = {
            selection: () => {
                throw new Error('unsupported')
            },
            impact: () => Promise.reject(new Error('no engine')),
            notify: () => Promise.resolve(),
        }
        const safe = new SafeHaptics(failing)
        expect(() => safe.selection()).not.toThrow()
        expect(() => safe.impact('light')).not.toThrow()
        expect(() => safe.notify('error')).not.toThrow()
        await Promise.resolve()
    })

    it('noop does nothing', () => {
        const noop = new NoopHaptics()
        expect(noop.selection()).toBeUndefined()
        expect(noop.impact('soft')).toBeUndefined()
        expect(noop.notify('warning')).toBeUndefined()
    })
})

describe('HapticsProvider', () => {
    it('injects the adapter', async () => {
        const port = new RecordingHaptics()
        const wrapper = ({ children }: { readonly children: ReactNode }) => (
            <HapticsProvider haptics={port}>{children}</HapticsProvider>
        )
        const { result } = await renderHook(() => useHaptics(), { wrapper })
        result.current.impact('medium')
        expect(port.events).toEqual([{ kind: 'impact', style: 'medium' }])
    })

    it('can be switched off', async () => {
        const port = new RecordingHaptics()
        const wrapper = ({ children }: { readonly children: ReactNode }) => (
            <HapticsProvider haptics={port} enabled={false}>
                {children}
            </HapticsProvider>
        )
        const { result } = await renderHook(() => useHaptics(), { wrapper })
        result.current.selection()
        expect(port.events).toEqual([])
    })

    it('defaults to a safe no-op without a provider', async () => {
        const { result } = await renderHook(() => useHaptics())
        expect(() => result.current.notify('success')).not.toThrow()
    })
})

describe('triggerHaptic', () => {
    it('maps feedback kinds to port calls', () => {
        const port = new RecordingHaptics()
        triggerHaptic(port, 'none')
        triggerHaptic(port, 'selection')
        triggerHaptic(port, 'rigid')
        expect(port.events).toEqual([
            { kind: 'selection' },
            { kind: 'impact', style: 'rigid' },
        ])
    })
})
