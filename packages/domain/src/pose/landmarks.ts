/**
 * MediaPipe BlazePose landmark indices (33 points). Left/right are the subject's own
 * sides, as MediaPipe reports them.
 */
export const Landmark = {
    NOSE: 0,
    LEFT_EYE_INNER: 1,
    LEFT_EYE: 2,
    LEFT_EYE_OUTER: 3,
    RIGHT_EYE_INNER: 4,
    RIGHT_EYE: 5,
    RIGHT_EYE_OUTER: 6,
    LEFT_EAR: 7,
    RIGHT_EAR: 8,
    MOUTH_LEFT: 9,
    MOUTH_RIGHT: 10,
    LEFT_SHOULDER: 11,
    RIGHT_SHOULDER: 12,
    LEFT_ELBOW: 13,
    RIGHT_ELBOW: 14,
    LEFT_WRIST: 15,
    RIGHT_WRIST: 16,
    LEFT_PINKY: 17,
    RIGHT_PINKY: 18,
    LEFT_INDEX: 19,
    RIGHT_INDEX: 20,
    LEFT_THUMB: 21,
    RIGHT_THUMB: 22,
    LEFT_HIP: 23,
    RIGHT_HIP: 24,
    LEFT_KNEE: 25,
    RIGHT_KNEE: 26,
    LEFT_ANKLE: 27,
    RIGHT_ANKLE: 28,
    LEFT_HEEL: 29,
    RIGHT_HEEL: 30,
    LEFT_FOOT_INDEX: 31,
    RIGHT_FOOT_INDEX: 32,
} as const

export type LandmarkIndex = (typeof Landmark)[keyof typeof Landmark]

export const LANDMARK_COUNT = 33
/** Values per landmark in stored templates: x, y, z. */
export const TEMPLATE_STRIDE = 3

const MIRROR: ReadonlyMap<number, number> = new Map([
    [1, 4],
    [2, 5],
    [3, 6],
    [7, 8],
    [9, 10],
    [11, 12],
    [13, 14],
    [15, 16],
    [17, 18],
    [19, 20],
    [21, 22],
    [23, 24],
    [25, 26],
    [27, 28],
    [29, 30],
    [31, 32],
    [4, 1],
    [5, 2],
    [6, 3],
    [8, 7],
    [10, 9],
    [12, 11],
    [14, 13],
    [16, 15],
    [18, 17],
    [20, 19],
    [22, 21],
    [24, 23],
    [26, 25],
    [28, 27],
    [30, 29],
    [32, 31],
])

/** The same joint on the other side of the body (the nose mirrors to itself). */
export function mirrorLandmark(index: number): number {
    return MIRROR.get(index) ?? index
}

export function isLandmarkIndex(value: number): value is LandmarkIndex {
    return Number.isInteger(value) && value >= 0 && value < LANDMARK_COUNT
}
