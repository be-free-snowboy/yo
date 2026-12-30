import { Result } from '../shared/result'
import { ValidationError } from '../shared/errors'
import { asId, type ExerciseId } from '../shared/ids'
import { Landmark } from '../pose/landmarks'
import type { SignalSpec } from '../pose/signal-spec'
import type {
    CameraView,
    RepDurationRange,
    RepThresholds,
    RestSide,
} from '../catalog/motion-template'
import type { BodyArea, Equipment } from '../catalog/equipment'
import type { MuscleGroup } from '../catalog/muscles'
import {
    Exercise,
    type Modality,
    type ProgressionLimits,
} from '../catalog/exercise'
import type { TrainingGoal } from '../profile/user-profile'

/**
 * How a library exercise can be counted before the user records a reference clip.
 * The user still confirms it with a 5-rep trial.
 */
export interface StarterMotion {
    readonly view: CameraView
    readonly signal: SignalSpec
    readonly thresholds: RepThresholds
    readonly restSide: RestSide
    readonly repMs: RepDurationRange
    readonly refRange: number
}

export interface BeginnerDose {
    readonly sets: number
    readonly amount: number
    readonly type: 'reps' | 'time'
    readonly restSec: number
}

export interface LibraryEntry {
    readonly key: string
    readonly name: string
    readonly icon: string
    readonly modality: Modality
    readonly primary: readonly MuscleGroup[]
    readonly secondary: readonly MuscleGroup[]
    readonly equipment: readonly Equipment[]
    readonly loads: readonly BodyArea[]
    readonly goals: readonly TrainingGoal[]
    /** 1 easiest … 3 hardest; beginners start at level ≤ 2. */
    readonly level: 1 | 2 | 3
    readonly limits?: Partial<
        Omit<ProgressionLimits, 'easierVariantId' | 'harderVariantId'>
    >
    readonly easier?: string
    readonly harder?: string
    readonly dose: BeginnerDose
    readonly starter?: StarterMotion
}

const L = Landmark
const side = (view: CameraView) => view

/**
 * Pre-trial step-up defaults, deliberately conservative: a 10 cm step raises the hips
 * of a tall adult by ≈ 0.17 torso lengths, so thresholds sit below that. The 5-rep trial
 * then recalibrates them to the user's own step (StarterCalibrator in @yo/motion).
 */
const STEP_RISE = 0.17

const ENTRIES: readonly LibraryEntry[] = [
    {
        key: 'step-up',
        name: '스텝업',
        icon: 'figure.step.training',
        modality: 'aerobic',
        primary: ['quads', 'glutes'],
        secondary: ['hamstrings', 'calves'],
        equipment: ['stepBox'],
        loads: ['knee', 'ankle'],
        goals: ['rehab', 'fitness', 'strength'],
        level: 1,
        limits: { repFloor: 10, repCap: 40 },
        easier: 'march',
        dose: { sets: 3, amount: 15, type: 'reps', restSec: 60 },
        starter: {
            view: side('side'),
            signal: { kind: 'height', joints: [L.LEFT_HIP], side: 'avg' },
            thresholds: { low: STEP_RISE * 0.3, high: STEP_RISE * 0.7 },
            restSide: 'low',
            repMs: { min: 800, max: 6000 },
            refRange: STEP_RISE,
        },
    },
    {
        key: 'march',
        name: '제자리 걷기',
        icon: 'figure.walk',
        modality: 'aerobic',
        primary: ['hipFlexors'],
        secondary: ['quads', 'calves', 'core'],
        equipment: [],
        loads: [],
        goals: ['rehab', 'fitness'],
        level: 1,
        limits: { timeCapSec: 600 },
        harder: 'step-up',
        dose: { sets: 2, amount: 120, type: 'time', restSec: 45 },
    },
    {
        key: 'sit-to-stand',
        name: '의자 앉았다 일어서기',
        icon: 'chair.fill',
        modality: 'strength',
        primary: ['quads', 'glutes'],
        secondary: ['core'],
        equipment: ['chair'],
        loads: ['knee', 'hip'],
        goals: ['rehab', 'fitness'],
        level: 1,
        harder: 'squat',
        dose: { sets: 2, amount: 8, type: 'reps', restSec: 60 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
                side: 'avg',
            },
            thresholds: { low: 115, high: 145 },
            restSide: 'high',
            repMs: { min: 1200, max: 8000 },
            refRange: 80,
        },
    },
    {
        key: 'squat',
        name: '스쿼트',
        icon: 'figure.strengthtraining.functional',
        modality: 'strength',
        primary: ['quads', 'glutes'],
        secondary: ['hamstrings', 'core', 'adductors'],
        equipment: [],
        loads: ['knee', 'hip', 'lowerBack'],
        goals: ['fitness', 'strength'],
        level: 2,
        easier: 'sit-to-stand',
        harder: 'reverse-lunge',
        dose: { sets: 3, amount: 10, type: 'reps', restSec: 60 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
                side: 'avg',
            },
            thresholds: { low: 114, high: 146 },
            restSide: 'high',
            repMs: { min: 1000, max: 6000 },
            refRange: 80,
        },
    },
    {
        key: 'reverse-lunge',
        name: '리버스 런지',
        icon: 'figure.strengthtraining.functional',
        modality: 'strength',
        primary: ['quads', 'glutes'],
        secondary: ['hamstrings', 'adductors', 'core'],
        equipment: [],
        loads: ['knee', 'hip'],
        goals: ['fitness', 'strength'],
        level: 3,
        easier: 'squat',
        dose: { sets: 3, amount: 8, type: 'reps', restSec: 75 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE],
                side: 'avg',
            },
            thresholds: { low: 117, high: 147 },
            restSide: 'high',
            repMs: { min: 1200, max: 7000 },
            refRange: 75,
        },
    },
    {
        key: 'wall-push-up',
        name: '벽 푸시업',
        icon: 'figure.wall.pushup',
        modality: 'strength',
        primary: ['chest', 'triceps'],
        secondary: ['shoulders', 'core'],
        equipment: ['wall'],
        loads: ['shoulder', 'wrist'],
        goals: ['rehab', 'fitness'],
        level: 1,
        harder: 'incline-push-up',
        dose: { sets: 2, amount: 10, type: 'reps', restSec: 60 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_SHOULDER, L.LEFT_ELBOW, L.LEFT_WRIST],
                side: 'avg',
            },
            thresholds: { low: 115, high: 145 },
            restSide: 'high',
            repMs: { min: 800, max: 5000 },
            refRange: 75,
        },
    },
    {
        key: 'incline-push-up',
        name: '인클라인 푸시업',
        icon: 'figure.strengthtraining.traditional',
        modality: 'strength',
        primary: ['chest', 'triceps'],
        secondary: ['shoulders', 'core'],
        equipment: ['chair'],
        loads: ['shoulder', 'wrist'],
        goals: ['fitness', 'strength'],
        level: 2,
        easier: 'wall-push-up',
        harder: 'push-up',
        dose: { sets: 3, amount: 8, type: 'reps', restSec: 75 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_SHOULDER, L.LEFT_ELBOW, L.LEFT_WRIST],
                side: 'avg',
            },
            thresholds: { low: 115, high: 145 },
            restSide: 'high',
            repMs: { min: 800, max: 5000 },
            refRange: 75,
        },
    },
    {
        key: 'push-up',
        name: '푸시업',
        icon: 'figure.strengthtraining.traditional',
        modality: 'strength',
        primary: ['chest', 'triceps'],
        secondary: ['shoulders', 'core'],
        equipment: ['mat'],
        loads: ['shoulder', 'wrist'],
        goals: ['strength'],
        level: 3,
        easier: 'incline-push-up',
        dose: { sets: 3, amount: 6, type: 'reps', restSec: 90 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_SHOULDER, L.LEFT_ELBOW, L.LEFT_WRIST],
                side: 'avg',
            },
            thresholds: { low: 112, high: 145 },
            restSide: 'high',
            repMs: { min: 700, max: 5000 },
            refRange: 80,
        },
    },
    {
        key: 'glute-bridge',
        name: '글루트 브리지',
        icon: 'figure.core.training',
        modality: 'strength',
        primary: ['glutes'],
        secondary: ['hamstrings', 'lowerBack', 'core'],
        equipment: ['mat'],
        loads: ['lowerBack'],
        goals: ['rehab', 'fitness', 'strength'],
        level: 1,
        dose: { sets: 2, amount: 10, type: 'reps', restSec: 45 },
        starter: {
            view: 'side',
            signal: {
                kind: 'angle',
                joints: [L.LEFT_SHOULDER, L.LEFT_HIP, L.LEFT_KNEE],
                side: 'avg',
            },
            thresholds: { low: 145, high: 162 },
            restSide: 'low',
            repMs: { min: 1000, max: 6000 },
            refRange: 50,
        },
    },
    {
        key: 'calf-raise',
        name: '카프 레이즈',
        icon: 'figure.stand',
        modality: 'strength',
        primary: ['calves'],
        secondary: [],
        equipment: [],
        loads: ['ankle'],
        goals: ['rehab', 'fitness', 'strength'],
        level: 1,
        limits: { repCap: 25 },
        dose: { sets: 2, amount: 12, type: 'reps', restSec: 45 },
        starter: {
            view: 'side',
            signal: { kind: 'height', joints: [L.LEFT_HEEL], side: 'avg' },
            thresholds: { low: 0.04, high: 0.09 },
            restSide: 'low',
            repMs: { min: 600, max: 4000 },
            refRange: 0.13,
        },
    },
    {
        key: 'knee-plank',
        name: '무릎 플랭크',
        icon: 'figure.core.training',
        modality: 'isometric',
        primary: ['core'],
        secondary: ['shoulders'],
        equipment: ['mat'],
        loads: ['shoulder'],
        goals: ['rehab', 'fitness'],
        level: 1,
        limits: { timeCapSec: 60 },
        harder: 'plank',
        dose: { sets: 2, amount: 20, type: 'time', restSec: 45 },
    },
    {
        key: 'plank',
        name: '플랭크',
        icon: 'figure.core.training',
        modality: 'isometric',
        primary: ['core'],
        secondary: ['shoulders', 'glutes'],
        equipment: ['mat'],
        loads: ['shoulder', 'lowerBack'],
        goals: ['fitness', 'strength'],
        level: 2,
        limits: { timeCapSec: 90 },
        easier: 'knee-plank',
        harder: 'side-plank',
        dose: { sets: 3, amount: 30, type: 'time', restSec: 45 },
    },
    {
        key: 'side-plank',
        name: '사이드 플랭크',
        icon: 'figure.core.training',
        modality: 'isometric',
        primary: ['core'],
        secondary: ['shoulders', 'glutes'],
        equipment: ['mat'],
        loads: ['shoulder'],
        goals: ['strength'],
        level: 3,
        limits: { timeCapSec: 60 },
        easier: 'plank',
        dose: { sets: 2, amount: 20, type: 'time', restSec: 45 },
    },
    {
        key: 'bird-dog',
        name: '버드독',
        icon: 'figure.cooldown',
        modality: 'mobility',
        primary: ['core', 'lowerBack'],
        secondary: ['glutes', 'shoulders'],
        equipment: ['mat'],
        loads: ['wrist'],
        goals: ['rehab', 'fitness'],
        level: 1,
        dose: { sets: 2, amount: 40, type: 'time', restSec: 30 },
    },
    {
        key: 'dead-bug',
        name: '데드버그',
        icon: 'figure.core.training',
        modality: 'mobility',
        primary: ['core'],
        secondary: ['hipFlexors'],
        equipment: ['mat'],
        loads: [],
        goals: ['rehab', 'fitness', 'strength'],
        level: 1,
        dose: { sets: 2, amount: 40, type: 'time', restSec: 30 },
    },
    {
        key: 'wall-sit',
        name: '월 싯',
        icon: 'figure.seated.side',
        modality: 'isometric',
        primary: ['quads'],
        secondary: ['glutes', 'calves'],
        equipment: ['wall'],
        loads: ['knee'],
        goals: ['fitness', 'strength'],
        level: 2,
        limits: { timeCapSec: 90 },
        dose: { sets: 2, amount: 30, type: 'time', restSec: 60 },
    },
]

export function libraryExerciseId(key: string): ExerciseId {
    return asId<'Exercise'>(`ex.${key}`)
}

/**
 * The curated starter catalogue. Entries are reference data; `instantiate` turns one
 * into an `Exercise` entity (timer kind until a motion template is attached).
 */
export class ExerciseLibrary {
    private readonly byKey: ReadonlyMap<string, LibraryEntry>

    constructor(private readonly entries: readonly LibraryEntry[] = ENTRIES) {
        this.byKey = new Map(entries.map((e) => [e.key, e]))
    }

    all(): readonly LibraryEntry[] {
        return this.entries
    }

    get(key: string): LibraryEntry | undefined {
        return this.byKey.get(key)
    }

    /** Validates cross references (variants exist, ids parse). Used by tests and at boot. */
    verify(): Result<true, ValidationError> {
        for (const entry of this.entries) {
            for (const ref of [entry.easier, entry.harder]) {
                if (ref !== undefined && !this.byKey.has(ref)) {
                    return Result.err(
                        new ValidationError(
                            'library.variant',
                            `${entry.key} references unknown variant ${ref}`
                        )
                    )
                }
            }
            const exercise = this.instantiate(entry.key)
            if (!exercise.ok) return Result.err(exercise.error)
        }
        return Result.ok(true)
    }

    instantiate(key: string): Result<Exercise, ValidationError> {
        const entry = this.byKey.get(key)
        if (!entry)
            return Result.err(
                new ValidationError(
                    'library.unknown',
                    `Unknown library exercise "${key}"`
                )
            )
        return Exercise.create({
            id: libraryExerciseId(entry.key),
            name: entry.name,
            icon: entry.icon,
            kind: 'timer',
            modality: entry.modality,
            muscles: [
                ...entry.primary.map((group) => ({ group, weight: 1 })),
                ...entry.secondary.map((group) => ({ group, weight: 0.5 })),
            ],
            equipment: entry.equipment,
            loads: entry.loads,
            progression: {
                ...entry.limits,
                ...(entry.easier
                    ? { easierVariantId: libraryExerciseId(entry.easier) }
                    : {}),
                ...(entry.harder
                    ? { harderVariantId: libraryExerciseId(entry.harder) }
                    : {}),
            },
            libraryKey: entry.key,
        })
    }
}
