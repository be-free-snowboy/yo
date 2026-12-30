/**
 * The Korean lines the camera coach says and shows while the user gets ready and moves.
 * Each is one thing to do, short enough to act on in the next repetition (research notes:
 * docs/product/camera-coaching.md). `say` is spoken; `show` is the same thought in the few
 * large words that can be read from two metres away.
 */
export interface CoachLine {
    readonly say: string
    readonly show: string
}

/** What to change before the camera can see the whole body. */
export type SetupCue =
    | 'noPerson'
    | 'tooClose'
    | 'headOut'
    | 'feetOut'
    | 'moveLeft'
    | 'moveRight'
    | 'tooFar'
    | 'unclear'

/** What to change in the movement. */
export type FormCue = 'depth' | 'trunk' | 'hips' | 'tempo'

const line = (say: string, show: string): CoachLine =>
    Object.freeze({ say, show })

export const SETUP_LINES: Readonly<Record<SetupCue, CoachLine>> = Object.freeze(
    {
        noPerson: line('화면 안으로 들어와 주세요.', '화면 안으로 와 주세요'),
        tooClose: line('두 걸음 뒤로 가 주세요.', '두 걸음 뒤로'),
        headOut: line('머리가 잘려요. 한 걸음 뒤로 가 주세요.', '한 걸음 뒤로'),
        feetOut: line('발까지 보이게 한 걸음 뒤로 가 주세요.', '한 걸음 뒤로'),
        moveLeft: line('왼쪽으로 조금 옮겨 주세요.', '왼쪽으로 조금'),
        moveRight: line('오른쪽으로 조금 옮겨 주세요.', '오른쪽으로 조금'),
        tooFar: line('한 걸음 앞으로 와 주세요.', '한 걸음 앞으로'),
        unclear: line(
            '몸이 흐릿하게 보여요. 불을 켜거나 조명 쪽을 봐 주세요.',
            '조금 더 밝은 곳에서'
        ),
    }
)

const GENERIC_FORM: Readonly<Record<FormCue, CoachLine>> = Object.freeze({
    depth: line('조금 더 크게 움직여요.', '조금 더 크게'),
    trunk: line('상체를 세워요.', '상체를 세워요'),
    hips: line('어깨부터 발까지 곧게 펴요.', '몸을 곧게'),
    tempo: line('조금만 천천히 해요.', '조금 천천히'),
})

const FORM_LINES: Readonly<
    Record<string, Partial<Readonly<Record<FormCue, CoachLine>>>>
> = Object.freeze({
    squat: {
        depth: line('조금 더 깊게 앉아요.', '조금 더 깊게'),
        trunk: line('가슴을 들어요.', '가슴을 들어요'),
    },
    'sit-to-stand': {
        depth: line('의자에 끝까지 앉았다 일어나요.', '끝까지 앉아요'),
    },
    'reverse-lunge': {
        depth: line('뒤쪽 무릎을 조금 더 낮춰요.', '무릎을 더 낮게'),
    },
    'step-up': {
        depth: line('발판 위에서 끝까지 일어서요.', '끝까지 일어서요'),
    },
    'wall-push-up': {
        depth: line('가슴을 벽 쪽으로 조금 더 보내요.', '가슴을 벽 쪽으로'),
    },
    'incline-push-up': {
        depth: line('가슴을 조금 더 내려요.', '가슴을 더 낮게'),
    },
    'push-up': {
        depth: line('가슴을 조금 더 내려요.', '가슴을 더 낮게'),
    },
    'glute-bridge': {
        depth: line('엉덩이를 조금 더 들어요.', '엉덩이를 더 높게'),
    },
    'calf-raise': {
        depth: line('뒤꿈치를 조금 더 들어요.', '뒤꿈치를 더 높게'),
    },
})

/** The line for one correction of one exercise (`ex.squat` or `squat`). */
export function formLine(cue: FormCue, exerciseId: string): CoachLine {
    const key = exerciseId.startsWith('ex.') ? exerciseId.slice(3) : exerciseId
    const own = Object.hasOwn(FORM_LINES, key) ? FORM_LINES[key] : undefined
    return own?.[cue] ?? GENERIC_FORM[cue]
}

/** Every distinct form line, for the voice clips. */
export function allFormLines(): readonly {
    readonly id: string
    readonly line: CoachLine
}[] {
    const out = new Map<string, { id: string; line: CoachLine }>()
    const add = (key: string, lines: Partial<Record<FormCue, CoachLine>>) => {
        for (const [cue, value] of Object.entries(lines))
            out.set(`form.${key}.${cue}`, {
                id: `form.${key}.${cue}`,
                line: value,
            })
    }
    add('any', GENERIC_FORM)
    for (const [key, lines] of Object.entries(FORM_LINES)) add(key, lines)
    return [...out.values()]
}

/** The clip that speaks `formLine(cue, exerciseId)`. */
export function formClip(cue: FormCue, exerciseId: string): string {
    const key = exerciseId.startsWith('ex.') ? exerciseId.slice(3) : exerciseId
    const own = Object.hasOwn(FORM_LINES, key) ? FORM_LINES[key] : undefined
    return own?.[cue] ? `form.${key}.${cue}` : `form.any.${cue}`
}

export const COACH_LINES = Object.freeze({
    /** The body is well placed: stay for a moment, the set starts by itself. */
    hold: line('좋아요. 그대로 계세요.', '좋아요, 그대로'),
    /** The first set of an exercise learns the user's own movement. */
    learn: line(
        '처음이라 제가 먼저 볼게요. 편하게 다섯 번 해 보세요.',
        '편하게 5번 해 보세요'
    ),
    learned: line('좋아요. 이제 제가 셀게요.', '이제 제가 셀게요'),
    fixed: line('좋아요, 바로 그거예요.', '좋아요, 바로 그거예요'),
    lost: line(
        '잠깐 안 보여요. 화면 안으로 들어와 주세요.',
        '화면 안으로 와 주세요'
    ),
    back: line('다시 보여요. 이어서 해요.', '이어서 해요'),
    recovering: line(
        '카메라를 다시 켜고 있어요. 횟수는 그대로예요.',
        '카메라를 다시 켜는 중'
    ),
})

export type CoachMoment = keyof typeof COACH_LINES
