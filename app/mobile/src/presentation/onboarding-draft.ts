import type { OnboardingAnswers } from '@yo/application'
import {
    Weekdays,
    type BodyArea,
    type Equipment,
    type Weekday,
} from '@yo/domain'

export type OnboardingStep =
    | 'welcome'
    | 'goal'
    | 'days'
    | 'equipment'
    | 'sore'
    | 'notice'

const STEPS: readonly OnboardingStep[] = [
    'welcome',
    'goal',
    'days',
    'equipment',
    'sore',
    'notice',
]

const toggle = <T>(list: readonly T[], value: T): readonly T[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value]

/**
 * The answers of 처음 시작 while the user steps through it (immutable, UI state only).
 * Validation of the answers themselves is the use case's (e.g. rehabilitation without
 * the notice comes back as `onboarding.medical_notice_required`); the draft only knows
 * when a page has an answer to move on with.
 */
export class OnboardingDraft {
    private constructor(
        readonly step: OnboardingStep,
        readonly goal: 'rehab' | 'fitness' | 'strength' | undefined,
        readonly days: readonly Weekday[],
        readonly equipment: readonly Equipment[],
        readonly soreAreas: readonly BodyArea[],
        readonly noticeAccepted: boolean
    ) {}

    static start(): OnboardingDraft {
        return new OnboardingDraft('welcome', undefined, [], [], [], false)
    }

    get canAdvance(): boolean {
        switch (this.step) {
            case 'goal':
                return this.goal !== undefined
            case 'days':
                return this.days.length > 0
            case 'notice':
                // Rehabilitation needs the "not medical advice" notice accepted (P3);
                // the button waits for it instead of failing after the tap.
                return this.goal !== 'rehab' || this.noticeAccepted
            default:
                return true
        }
    }

    next(): OnboardingDraft {
        return this.at(
            STEPS[Math.min(STEPS.indexOf(this.step) + 1, STEPS.length - 1)]
        )
    }

    previous(): OnboardingDraft {
        return this.at(STEPS[Math.max(STEPS.indexOf(this.step) - 1, 0)])
    }

    withGoal(goal: 'rehab' | 'fitness' | 'strength'): OnboardingDraft {
        return this.copy({ goal })
    }

    toggleDay(day: Weekday): OnboardingDraft {
        return this.copy({ days: Weekdays.normalize(toggle(this.days, day)) })
    }

    toggleEquipment(item: Equipment): OnboardingDraft {
        return this.copy({ equipment: toggle(this.equipment, item) })
    }

    toggleSore(area: BodyArea): OnboardingDraft {
        return this.copy({ soreAreas: toggle(this.soreAreas, area) })
    }

    toggleNotice(): OnboardingDraft {
        return this.copy({ noticeAccepted: !this.noticeAccepted })
    }

    answers(timeZone: string): OnboardingAnswers {
        return {
            goal: this.goal ?? 'fitness',
            availableDays: this.days,
            equipment: this.equipment,
            soreAreas: this.soreAreas,
            timeZone,
            locale: 'ko-KR',
            voiceEnabled: true,
            medicalNoticeAccepted: this.noticeAccepted,
        }
    }

    private at(step: OnboardingStep | undefined): OnboardingDraft {
        return this.copy({ step: step ?? this.step })
    }

    private copy(
        change: Partial<Omit<OnboardingDraft, 'canAdvance'>>
    ): OnboardingDraft {
        return new OnboardingDraft(
            change.step ?? this.step,
            'goal' in change ? change.goal : this.goal,
            change.days ?? this.days,
            change.equipment ?? this.equipment,
            change.soreAreas ?? this.soreAreas,
            change.noticeAccepted ?? this.noticeAccepted
        )
    }
}
