import { describe, expect, it } from 'vitest'
import {
    CameraPermissionStore,
    ScriptedCameraPermission,
    fromVisionCameraStatus,
    permissionIssue,
} from '../camera-permission'
import { PoseFrameBus } from '../frame-bus'
import { describePoseIssue } from '../strings'

function setUp(
    status: ConstructorParameters<typeof ScriptedCameraPermission>[0]
) {
    const bus = new PoseFrameBus()
    const store = new CameraPermissionStore(bus)
    const driver = new ScriptedCameraPermission(status)
    store.install(driver)
    return { bus, store, driver }
}

describe('camera permission (trial #5 P9)', () => {
    it('maps VisionCamera statuses', () => {
        expect(fromVisionCameraStatus('authorized')).toBe('granted')
        expect(fromVisionCameraStatus('not-determined')).toBe('notDetermined')
        expect(fromVisionCameraStatus('denied')).toBe('denied')
        expect(fromVisionCameraStatus('restricted')).toBe('restricted')
        expect(permissionIssue('restricted')).toBe('permissionDenied')
        expect(permissionIssue('granted')).toBeNull()
    })

    it('reports a never-asked permission as its own issue', () => {
        const { bus, store } = setUp('notDetermined')
        expect(store.getSnapshot()).toEqual({
            status: 'notDetermined',
            canRequest: true,
        })
        expect(bus.getSnapshot().issue).toBe('permissionNotDetermined')
        expect(describePoseIssue('permissionNotDetermined')).toBe(
            '카메라 권한을 아직 허용하지 않았어요.'
        )
    })

    it('a grant from the system prompt clears the issue and tells every reader', async () => {
        const { bus, store, driver } = setUp('notDetermined')
        let changes = 0
        store.subscribe(() => changes++)
        expect(await store.request()).toBe(true)
        expect(driver.requests).toBe(1)
        expect(store.getSnapshot().status).toBe('granted')
        expect(bus.getSnapshot().issue).toBeNull()
        expect(changes).toBe(1)
    })

    it('after a refusal only Settings can grant it; coming back re-reads the state', async () => {
        const { bus, store, driver } = setUp('notDetermined')
        driver.answer = 'denied'
        expect(await store.request()).toBe(false)
        expect(store.getSnapshot()).toEqual({
            status: 'denied',
            canRequest: false,
        })
        expect(bus.getSnapshot().issue).toBe('permissionDenied')
        // No system prompt any more.
        expect(await store.request()).toBe(false)
        expect(driver.requests).toBe(1)
        // Allowed in Settings, then back in the app.
        driver.current = 'granted'
        store.refresh()
        expect(store.getSnapshot().status).toBe('granted')
        expect(bus.getSnapshot().issue).toBeNull()
    })

    it('leaves issues of other reporters alone', () => {
        const { bus, store } = setUp('granted')
        bus.reportIssue('cameraUnavailable')
        store.refresh()
        expect(bus.getSnapshot().issue).toBe('cameraUnavailable')
    })

    it('without a driver (no native camera module) it reads as granted', () => {
        const store = new CameraPermissionStore(new PoseFrameBus())
        expect(store.getSnapshot().status).toBe('granted')
    })
})
