export declare function applyCameraUsage(
    infoPlist: Record<string, unknown>,
    text: string | undefined
): Record<string, unknown>
export declare function modelTargetPath(options: {
    platform: 'android' | 'ios'
    platformProjectRoot: string
    iosProjectName?: string
    fileName: string
}): string
