import type { Target } from '@yo/domain'
import {
    COACH_LINES,
    SETUP_LINES,
    allFormLines,
    formClip,
    formLine,
    type CoachMoment,
    type FormCue,
    type SetupCue,
} from './coaching-lines'
import { nativeKorean } from './korean-numbers'

export type CueKey =
    | 'prepare'
    | 'setStart'
    | 'half'
    | 'secondsLeft'
    | 'countdown'
    | 'rest'
    | 'finish'
    | 'rep'
    | 'lastReps'
    | 'targetReached'
    | 'outOfFrame'
    | 'cameraFallback'
    | 'paused'
    | 'resumed'
    | 'setup'
    | 'moment'
    | 'form'

/**
 * One spoken announcement. `text` is the full sentence (for captions and for live
 * speech when the screen is on); `clips` are ids of pre-rendered audio files played in
 * order — because iOS system speech stops while the phone is locked (ADR 0005).
 */
export interface VoiceCue {
    readonly key: CueKey
    readonly text: string
    readonly clips: readonly string[]
    /** Interrupting cues (countdown, finish) preempt queued normal ones. */
    readonly priority: 'high' | 'normal'
}

/** A clip that must exist as an audio file, with the text to render it from. */
export interface ClipSpec {
    readonly id: string
    readonly text: string
}

export interface CueSubject {
    readonly exerciseId: string
    readonly name: string
}

/** Language strategy for every spoken cue (open for other locales). */
export interface CueCatalog {
    readonly locale: string
    prepare(subject: CueSubject): VoiceCue
    setStart(subject: CueSubject, setNumber: number, target: Target): VoiceCue
    half(): VoiceCue
    secondsLeft(seconds: number): VoiceCue
    countdown(n: number): VoiceCue
    rest(seconds: number, next: CueSubject | undefined): VoiceCue
    finish(met: number, total: number): VoiceCue
    rep(count: number): VoiceCue
    lastReps(remaining: number): VoiceCue
    /** The camera reached the target and keeps counting (reps past it raise the goal). */
    targetReached(): VoiceCue
    outOfFrame(): VoiceCue
    cameraFallback(): VoiceCue
    paused(): VoiceCue
    resumed(): VoiceCue
    /** How to get the whole body into the picture. */
    setup(cue: SetupCue): VoiceCue
    /** A fixed line of the camera coach ("좋아요. 그대로 계세요."). */
    moment(moment: CoachMoment): VoiceCue
    /** One correction, worded for the exercise. */
    form(cue: FormCue, exerciseId: string): VoiceCue
    /** Every clip the given exercises and amounts need (pre-render on registration). */
    manifest(input: ManifestInput): ClipSpec[]
}

/** What a workout (or the whole catalogue of a user) can make the coach say. */
export interface ManifestInput {
    readonly subjects: readonly CueSubject[]
    readonly amounts: readonly Target[]
    readonly restSeconds: readonly number[]
    readonly maxSets: number
    /** Highest rep that is counted aloud from a clip. */
    readonly maxReps: number
    /** "N초 남았어요" variants in use (default [10]). */
    readonly secondsLeft?: readonly number[]
    /** Largest planned set count of one workout, for "목표 N개 중 M개" (default maxSets × subjects). */
    readonly maxPlannedSets?: number
}

/** Korean catalogue — the spec's example sentences, verbatim. */
export class KoreanCueCatalog implements CueCatalog {
    readonly locale = 'ko-KR'

    prepare(subject: CueSubject): VoiceCue {
        return cue(
            'prepare',
            `${subject.name}, 준비.`,
            [exClip(subject), 'phrase.prepare'],
            'normal'
        )
    }

    /** "플랭크, 2세트 시작. 40초." / "스텝업, 1세트 시작. 15회." */
    setStart(subject: CueSubject, setNumber: number, target: Target): VoiceCue {
        const amount =
            target.type === 'time'
                ? `${target.seconds}초.`
                : `${target.reps}회.`
        return cue(
            'setStart',
            `${subject.name}, ${setNumber}세트 시작. ${amount}`,
            [exClip(subject), `set.start.${setNumber}`, amountClip(target)],
            'normal'
        )
    }

    half(): VoiceCue {
        return cue('half', '절반 지났어요.', ['phrase.half'], 'normal')
    }

    secondsLeft(seconds: number): VoiceCue {
        return cue(
            'secondsLeft',
            `${seconds}초 남았어요.`,
            [`left.${seconds}`],
            'normal'
        )
    }

    countdown(n: number): VoiceCue {
        return cue('countdown', String(n), [`count.${n}`, 'sfx.tick'], 'high')
    }

    /** "휴식 30초. 다음은 스텝업." */
    rest(seconds: number, next: CueSubject | undefined): VoiceCue {
        const tail = next ? ` 다음은 ${next.name}.` : ''
        return cue(
            'rest',
            `휴식 ${seconds}초.${tail}`,
            [`rest.${seconds}`, ...(next ? ['phrase.next', exClip(next)] : [])],
            'normal'
        )
    }

    /** "오늘 운동 끝. 목표 6개 중 6개 완료." */
    finish(met: number, total: number): VoiceCue {
        return cue(
            'finish',
            `오늘 운동 끝. 목표 ${total}개 중 ${met}개 완료.`,
            [
                'phrase.finish',
                'phrase.goal',
                `count.gae.${total}`,
                'phrase.among',
                `count.gae.${met}`,
                'phrase.done',
            ],
            'high'
        )
    }

    /** Reps are counted with native numerals (하나, 둘 … "일곱"). */
    rep(count: number): VoiceCue {
        return cue('rep', nativeKorean(count), [`rep.${count}`], 'high')
    }

    lastReps(remaining: number): VoiceCue {
        return cue(
            'lastReps',
            `마지막 ${remaining}회.`,
            [`last.${remaining}`],
            'normal'
        )
    }

    targetReached(): VoiceCue {
        return cue(
            'targetReached',
            '목표 달성. 여유 있으면 더 해도 좋아요.',
            ['phrase.targetReached'],
            'normal'
        )
    }

    outOfFrame(): VoiceCue {
        return cue(
            'outOfFrame',
            '화면 안으로 들어와 주세요.',
            ['phrase.outOfFrame'],
            'normal'
        )
    }

    cameraFallback(): VoiceCue {
        return cue(
            'cameraFallback',
            '카메라 카운트가 불안정해요. 화면을 탭해서 세어 주세요.',
            ['phrase.cameraFallback'],
            'high'
        )
    }

    paused(): VoiceCue {
        return cue('paused', '일시정지.', ['phrase.paused'], 'normal')
    }

    resumed(): VoiceCue {
        return cue('resumed', '다시 시작.', ['phrase.resumed'], 'normal')
    }

    setup(key: SetupCue): VoiceCue {
        return cue('setup', SETUP_LINES[key].say, [`setup.${key}`], 'normal')
    }

    moment(moment: CoachMoment): VoiceCue {
        return cue(
            'moment',
            COACH_LINES[moment].say,
            [`coach.${moment}`],
            'normal'
        )
    }

    form(key: FormCue, exerciseId: string): VoiceCue {
        return cue(
            'form',
            formLine(key, exerciseId).say,
            [formClip(key, exerciseId)],
            'normal'
        )
    }

    manifest(input: ManifestInput): ClipSpec[] {
        const clips = new Map<string, string>()
        const add = (id: string, text: string) => clips.set(id, text)
        add('phrase.prepare', '준비.')
        add('phrase.half', '절반 지났어요.')
        add('phrase.next', '다음은')
        add('phrase.finish', '오늘 운동 끝.')
        add('phrase.goal', '목표')
        add('phrase.among', '중')
        add('phrase.done', '완료.')
        add('phrase.targetReached', '목표 달성. 여유 있으면 더 해도 좋아요.')
        add('phrase.outOfFrame', '화면 안으로 들어와 주세요.')
        add(
            'phrase.cameraFallback',
            '카메라 카운트가 불안정해요. 화면을 탭해서 세어 주세요.'
        )
        add('phrase.paused', '일시정지.')
        add('phrase.resumed', '다시 시작.')
        for (const [key, line] of Object.entries(SETUP_LINES))
            add(`setup.${key}`, line.say)
        for (const [key, line] of Object.entries(COACH_LINES))
            add(`coach.${key}`, line.say)
        for (const { id, line } of allFormLines()) add(id, line.say)
        for (const n of input.secondsLeft ?? [10])
            add(`left.${n}`, `${n}초 남았어요.`)
        for (const n of [1, 2, 3]) {
            add(`count.${n}`, String(n))
            add(`last.${n}`, `마지막 ${n}회.`)
        }
        for (const s of input.subjects) add(exClip(s), s.name)
        for (let n = 1; n <= input.maxSets; n++)
            add(`set.start.${n}`, `${n}세트 시작.`)
        for (let n = 1; n <= input.maxReps; n++)
            add(`rep.${n}`, nativeKorean(n))
        for (const t of input.amounts)
            add(
                amountClip(t),
                t.type === 'time' ? `${t.seconds}초.` : `${t.reps}회.`
            )
        for (const r of input.restSeconds) add(`rest.${r}`, `휴식 ${r}초.`)
        // "목표 N개 중 M개 완료" is composed from number clips: linear, not quadratic (m3).
        const planned =
            input.maxPlannedSets ??
            input.maxSets * Math.max(input.subjects.length, 1)
        for (let n = 0; n <= planned; n++) add(`count.gae.${n}`, `${n}개`)
        return [...clips.entries()].map(([id, text]) => ({ id, text }))
    }
}

function cue(
    key: CueKey,
    text: string,
    clips: readonly string[],
    priority: VoiceCue['priority']
): VoiceCue {
    return Object.freeze({
        key,
        text,
        clips: Object.freeze([...clips]),
        priority,
    })
}

function exClip(subject: CueSubject): string {
    return `exercise.${subject.exerciseId}`
}

function amountClip(target: Target): string {
    return target.type === 'time'
        ? `amount.sec.${target.seconds}`
        : `amount.reps.${target.reps}`
}
