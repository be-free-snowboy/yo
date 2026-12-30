export interface PoseModel {
    readonly fileName: string
    readonly url: string
    readonly sha256: string
    readonly bytes: number
}
export declare const POSE_MODEL: PoseModel
export type ModelVerification = { ok: true } | { ok: false; reason: string }
export declare function sha256(data: Buffer): string
export declare function verifyModel(
    data: Buffer,
    expected?: { readonly sha256: string; readonly bytes: number }
): ModelVerification
export declare function obtainModel(options: {
    cacheDir: string
    localPath?: string
    fetchImpl?: (url: string) => Promise<{
        ok: boolean
        status: number
        arrayBuffer(): Promise<ArrayBuffer>
    }>
    model?: PoseModel
}): Promise<Buffer>
export declare function writeModel(
    data: Buffer,
    target: string,
    model?: PoseModel
): void
