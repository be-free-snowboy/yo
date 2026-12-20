import type { DomainError } from '@yo/domain'

/**
 * Korean message for every expected failure, keyed by the stable `DomainError.code`
 * (YO_ARCHITECTURE §11). Exact codes first, then code families by prefix; anything
 * unknown gets a generic sentence. The code itself is shown small under the message so
 * a support report can name it.
 */
const EXACT: Readonly<Record<string, string>> = {
    'app.not_onboarded': '처음 시작을 먼저 마쳐 주세요.',
    'onboarding.already_done': '이미 시작했어요. 설정에서 바꿀 수 있어요.',
    'onboarding.medical_notice_required':
        '재활 목적이면 안전 안내를 확인해 주세요.',
    'profile.days': '가능한 요일을 하루 이상 골라 주세요.',
    'workout.nothing_today': '오늘은 계획된 운동이 없어요.',
    'workout.unfinished_exists':
        '끝나지 않은 운동이 있어요. 이어서 하거나 끝내 주세요.',
    'workout.already_running': '이미 운동 중이에요.',
    'workout.not_running': '진행 중인 운동이 없어요.',
    'workout.not_counting': '지금은 횟수를 세는 세트가 아니에요.',
    'workout.achieved': '횟수는 0 이상이어야 해요.',
    'pain.session_running': '운동을 끝낸 뒤에 기록할 수 있어요.',
    'exercise.not_found': '운동을 찾을 수 없어요.',
    'exercise.last': '마지막 운동은 보관할 수 없어요.',
    'enrollment.no_starter': '참조 동작을 먼저 녹화해 주세요.',
    'goal.past': '지난 날짜부터는 바꿀 수 없어요.',
    'goal.none': '이 운동에는 바꿀 목표가 없어요.',
    'goal.unchanged': '지금 목표와 같아요.',
    'review.not_due': '아직 리뷰할 주가 없어요.',
    'review.stale': '이 리뷰는 이미 정해졌어요. 다시 불러올게요.',
    'review.already_decided': '다음 주 플랜이 이미 정해졌어요.',
    'review.no_suggestion': '일정 제안이 없어요.',
    'plan.move_unavailable':
        '이 운동일은 지금 옮길 수 없어요. 날짜를 다시 골라 주세요.',
    'plan.weekdays_unavailable':
        '편집할 수 있는 요일이 바뀌었어요. 선택을 다시 확인해 주세요.',
    'plan.today_unavailable':
        '오늘 운동을 지금 변경할 수 없어요. 운동 목록을 다시 확인해 주세요.',
    'ai.provider': '지원하지 않는 AI 제공사예요.',
    'ai.key_invalid': 'API 키 형식이 아닌 것 같아요. 다시 확인해 주세요.',
    'ai.model_required': '이 제공사는 모델 ID가 필요해요.',
    'backup.cancelled': '파일을 고르지 않았어요.',
    'backup.not_json': '백업 파일이 아니에요.',
    'backup.format': 'Yo 백업 파일이 아니에요.',
    'backup.version':
        '이 앱보다 새 버전에서 만든 백업이에요. 앱을 업데이트해 주세요.',
    'persistence.schema_too_new':
        '이 기기의 데이터가 더 새 버전 앱에서 만들어졌어요. 앱을 업데이트해 주세요.',
    'openrouter_auth.state_mismatch':
        '로그인 확인에 실패했어요. 처음부터 다시 연결해 주세요.',
    'openrouter_auth.no_pending_sign_in':
        '로그인 요청이 만료됐어요. 다시 연결해 주세요.',
    'openrouter_auth.code_rejected':
        'OpenRouter가 로그인을 거절했어요. 다시 시도해 주세요.',
    'openrouter_auth.network': '인터넷 연결을 확인해 주세요.',
    'openrouter_auth.timeout': '응답이 늦어요. 잠시 뒤 다시 시도해 주세요.',
    'openrouter_auth.storage': '보안 저장소에 저장하지 못했어요.',
}

const PREFIX: readonly (readonly [string, string])[] = [
    [
        'backup.',
        '백업 파일이 손상됐거나 내용이 맞지 않아요. 아무것도 바뀌지 않았어요.',
    ],
    [
        'openrouter_auth.',
        'OpenRouter 연결에 실패했어요. 잠시 뒤 다시 시도해 주세요.',
    ],
    ['llm.', 'AI가 답하지 못해서 규칙 엔진 제안을 보여 드려요.'],
    ['review.', '리뷰를 처리하지 못했어요. 다시 불러와 주세요.'],
    ['readiness.', '컨디션 답을 다시 골라 주세요.'],
    ['pain', '통증은 0부터 10까지 골라 주세요.'],
    ['rpe', '힘든 정도는 1부터 10까지 골라 주세요.'],
    ['action_plan', '요일, 시간, 장소를 다시 확인해 주세요.'],
    ['time.', '시간을 다시 확인해 주세요.'],
    ['set_piece', '목표 값을 다시 확인해 주세요.'],
    ['exercise.', '운동 정보를 다시 확인해 주세요.'],
    ['muscle.', '주로 쓰는 근육을 하나 이상 골라 주세요.'],
    [
        'enrollment.',
        '동작을 인식하지 못했어요. 전신이 보이게 다시 녹화해 주세요.',
    ],
    ['motion', '동작을 인식하지 못했어요. 전신이 보이게 다시 녹화해 주세요.'],
    ['app.', '찾을 수 없어요. 화면을 닫고 다시 열어 주세요.'],
    ['persistence.', '기기 저장소에 문제가 있어요. 백업에서 복원할 수 있어요.'],
]

export const GENERIC_ERROR = '문제가 생겼어요. 다시 시도해 주세요.'

export function errorMessage(error: Pick<DomainError, 'code'>): string {
    const exact = EXACT[error.code]
    if (exact) return exact
    const family = PREFIX.find(([prefix]) => error.code.startsWith(prefix))
    return family ? family[1] : GENERIC_ERROR
}

export function errorNotification(error: Pick<DomainError, 'code'>) {
    return {
        tone: 'danger' as const,
        message: errorMessage(error),
        detail: error.code,
    }
}

/** An unexpected exception (a bug or a platform failure) as a displayable error. */
export function unexpectedError(
    cause: unknown
): Pick<DomainError, 'code' | 'message'> {
    return {
        code: 'app.unexpected',
        message: cause instanceof Error ? cause.message : String(cause),
    }
}
