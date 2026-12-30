import type { SecretStore } from '@yo/application'
import {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    deleteItemAsync,
    getItemAsync,
    setItemAsync,
    type SecureStoreOptions,
} from 'expo-secure-store'

/**
 * API keys in the iOS Keychain / Android Keystore (invariant 1). `THIS_DEVICE_ONLY`
 * keeps them out of iCloud Keychain and device-to-device migration, so a key never
 * travels with a backup; `AFTER_FIRST_UNLOCK` lets the weekly review read it while the
 * phone is locked.
 */
export class ExpoSecretStore implements SecretStore {
    private readonly options: SecureStoreOptions = {
        keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    }

    async get(key: string): Promise<string | undefined> {
        return (await getItemAsync(key, this.options)) ?? undefined
    }

    set(key: string, value: string): Promise<void> {
        return setItemAsync(key, value, this.options)
    }

    delete(key: string): Promise<void> {
        return deleteItemAsync(key, this.options)
    }
}
