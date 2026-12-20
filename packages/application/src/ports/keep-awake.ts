/** Keeps the screen on while the camera counts (spec "화면 켜둠"). */
export interface KeepAwake {
    activate(tag: string): Promise<void>
    deactivate(tag: string): Promise<void>
}
