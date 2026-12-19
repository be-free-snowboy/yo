import { Landmark as L, type SignalSpec } from '@yo/domain'

/**
 * Signals enrollment considers (spec: 무릎 각도, 엉덩이 각도, 팔꿈치 각도, 엉덩이 높이,
 * 손목 높이 …). Joints are left-side; every candidate is evaluated averaged over both
 * sides, which also works when the far side is partly hidden.
 */
export const DEFAULT_CANDIDATES: readonly SignalSpec[] = [
    {
        kind: 'angle',
        joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
        side: 'avg',
    },
    {
        kind: 'angle',
        joints: [L.LEFT_SHOULDER, L.LEFT_HIP, L.LEFT_KNEE],
        side: 'avg',
    },
    {
        kind: 'angle',
        joints: [L.LEFT_SHOULDER, L.LEFT_ELBOW, L.LEFT_WRIST],
        side: 'avg',
    },
    {
        kind: 'angle',
        joints: [L.LEFT_HIP, L.LEFT_SHOULDER, L.LEFT_ELBOW],
        side: 'avg',
    },
    { kind: 'height', joints: [L.LEFT_HIP], side: 'avg' },
    { kind: 'height', joints: [L.LEFT_WRIST], side: 'avg' },
    { kind: 'height', joints: [L.LEFT_HEEL], side: 'avg' },
    { kind: 'distance', joints: [L.LEFT_WRIST, L.LEFT_SHOULDER], side: 'avg' },
]
