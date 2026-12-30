export const EQUIPMENT = [
    'stepBox',
    'mat',
    'chair',
    'wall',
    'band',
    'dumbbell',
] as const
export type Equipment = (typeof EQUIPMENT)[number]

/** Body areas a user can mark as sore; exercises list the ones they load. */
export const BODY_AREAS = [
    'knee',
    'hip',
    'lowerBack',
    'shoulder',
    'wrist',
    'ankle',
    'neck',
] as const
export type BodyArea = (typeof BODY_AREAS)[number]

export function isEquipment(value: string): value is Equipment {
    return (EQUIPMENT as readonly string[]).includes(value)
}

export function isBodyArea(value: string): value is BodyArea {
    return (BODY_AREAS as readonly string[]).includes(value)
}
