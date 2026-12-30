import { Paths } from 'expo-file-system'

/** Free space on the device ("저장 공간 상태" in settings). */
export function availableStorageBytes(): number | undefined {
    try {
        const free = Paths.availableDiskSpace
        return Number.isFinite(free) && free >= 0 ? free : undefined
    } catch {
        return undefined
    }
}
