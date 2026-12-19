import type { BackupFileRef, BackupFiles } from '@yo/application'
import { Directory, File, Paths } from 'expo-file-system'
import { isAvailableAsync, shareAsync } from 'expo-sharing'

/** Folder in the app's documents (kept by the OS, included in device backups). */
const BACKUP_FOLDER = 'backups'

/**
 * Backup files on the device: written to `Documents/backups`, handed to the share sheet
 * (Files, iCloud Drive, Google Drive …) and picked back with the system document picker
 * (expo-file-system's picker; no extra module).
 */
export class ExpoBackupFiles implements BackupFiles {
    async write(fileName: string, text: string): Promise<BackupFileRef> {
        const folder = new Directory(Paths.document, BACKUP_FOLDER)
        if (!folder.exists) folder.create({ intermediates: true })
        const file = new File(folder, fileName)
        if (file.exists) file.delete()
        file.create()
        file.write(text)
        return { uri: file.uri, fileName }
    }

    async share(file: BackupFileRef): Promise<void> {
        if (!(await isAvailableAsync())) return
        await shareAsync(file.uri, {
            mimeType: 'application/json',
            UTI: 'public.json',
            dialogTitle: file.fileName,
        })
    }

    async pick(): Promise<string | undefined> {
        const picked = await File.pickFileAsync({
            mimeTypes: ['application/json', 'text/plain', '*/*'],
        })
        if (picked.canceled) return undefined
        return picked.result.text()
    }
}
