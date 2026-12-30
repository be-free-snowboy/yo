# 인수인계: 나의 코치 엔진

> 2026-12-30 기준. 이 문서만 읽고 이어받을 수 있어야 한다. 진행이 바뀌면 같은 PR에서 고친다.

## 먼저 읽을 것

1. [명세](../architecture/MY_COACH_ENGINE.md): 목표, 구조, 계약, 관문
2. [ADR 0011](../adr/0011-exercise-specs-and-uncertainty-aware-matcher.md): 왜 이렇게 정했는가
3. [실험 1](../../experiments/pose-feasibility/README.md): 가능성 평가의 규약과 결과
   [실험 2](../../experiments/camera-replacement/README.md): 카메라를 다시 놓아도 통하는가
4. 조사: [동작 데이터](../research/motion-data.md), [실시간 엔진](../research/live-engine.md)

## 지금 상태

| 브랜치                 | 내용                                                                     | 상태                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `main`                 | MVP. PR #2 병합됨                                                        | 기능 검사 통과. 마지막 `pnpm audit` 단계만 실패(`node-forge`, `domutils` 권고. 덮어쓰기로 고칠 수 있음) |
| `docs/my-coach-engine` | 이 명세와 실험 1, 2                                                      | 이 PR                                                                                                   |
| `feat/camera-coach`    | P0 토대. 카메라 자동 복구, 손대지 않는 준비, 첫 세트 학습, 뼈대와 한마디 | PR #9 초안. 테스트 통과. **네이티브 컴파일과 iPhone 확인이 남음**                                       |

## 실험 1이 정한 것

- 모든 사람에게 같은 각도를 대는 자세 지적은 만들지 않는다.
- 무릎과 팔꿈치 각도는 반복마다 5~8° 흔들린다. 횟수와 큰 범위 변화에만 쓴다.
- 분석 코드만 바꾸면 저장된 관절 좌표를 다시 써서 1분 안에 결과가 나온다. `extract.py`나 `fetch.py`를
  바꾸면 영상을 다시 읽어 10분쯤 걸린다.

## 실험 2가 정한 것

- 자세는 **이 세트의 첫 4회**와만 비교한다. 규칙은 `packages/motion/src/form/self-reference.ts`(PR #9)에
  있고, 실험의 판정 3,276건과 같은 답을 내는 것을 확인했다.
- 저장해 둔 각도와는 비교하지 않는다. 카메라가 10°만 돌아가도 헛지적이 크게 는다.
- 뼈 길이와 닿은 발을 고정해 스쿼트 무릎을 살리는 방법(`legfit.py`)은 그려 낸 사람에서 오차를 절반으로
  줄였지만 실제 영상에서는 더 나빠져 탈락했다. 다시 시도하려면 실제 영상부터 넘어야 한다.
- GenoView-InverseKinematics는 도입하지 않는다. 코드는 MIT지만 캐릭터와 예제 동작은 비상업용이다.
- 새 운동을 더할 때는 몸통이 버텨야 하는 운동인지 명세에 적는다. 아니면 몸통을 판정하지 않는다.
- 숫자를 바꾸려면 실험을 다시 돌린다. `exp/camera-replacement`에 올리면 실제 영상을, `exp/camera-synth`에
  올리면 그려 낸 60명을 읽는다(20대로 약 1시간).

## P0 토대 이어 하기 (`feat/camera-coach`)

### 되어 있는 것

- `packages/motion`: 화면 배치 판정(`framing/`), 자세 판정(`form/`), 뼈대 투영(`overlay/`), 첫 세트에서
  내 동작 배우기(`enrollment/set-calibrator.ts`), 카메라 시작 시간을 빼고 재는 10 Hz 관문
- `packages/coach/src/voice`: 준비와 자세 문장, 한 번에 하나만 말하는 `FormCoach`
- `packages/application/src/workout/camera-set-coach.ts`: 준비 → 정지 → 3·2·1 → 학습 → 진행 → 이탈의 흐름
- `packages/pose-native/src/core/camera-supervisor.ts`: 카메라 자동 재시작
- `e2e/pose-lab`: 그려 낸 사람을 진짜 MediaPipe로 읽은 녹화 7개와 정답. 횟수와 오류 판정이 정답과 맞음

- `packages/pose-native/src/react/PoseCameraView.tsx`: 운동 내내 카메라 하나를 유지하고 감독기로 다시 엶.
  Swift와 Kotlin은 모델 불러오기 실패를 2초 뒤 다시 시도함
- `app/mobile/src/screens/workout`: 뼈대, 큰 숫자, 한마디, 3·2·1, "카메라로 다시 세기"
- `e2e/journeys/camera-coach.e2e.test.ts`: 녹화 7개로 준비부터 지적까지 전 과정을 정답과 비교

### 남은 것, 순서대로

- [ ] iOS와 Android 개발 빌드. Swift와 Kotlin 변경은 아직 컴파일해 보지 못했다. GitHub의 macOS 실행
      환경을 쓰면 Mac 없이도 되지만, 공개 저장소에서 macOS까지 무료인지 요금 안내에 따로 적혀 있지
      않아 먼저 확인해야 한다
- [ ] iPhone에서 `docs/device-verification.md`를 따라 확인하고, 카메라가 켜지는 비율을 적기
- [ ] 촬영 시각 쓰기: 지금은 네이티브 처리 시작의 벽시계 시각이다(ADR 0010의 4번을 함께 고침)
- [ ] 재생된 말만 말한 것으로 기록하기: 횟수 음성이 대기 중인 자세 지적을 지운다
- [ ] 쉬는 시간에 세트 요약 보여 주기: 데이터는 `WorkoutView.review`에 이미 있다
- [ ] 버티기 운동에 카메라 쓰기: 지금은 타이머만 쓴다

### 카메라가 켜졌다 안 켜졌다 한 원인

코드에서 찾은 여섯 가지다. 실제로 무엇을 겪었는지는 iPhone에서만 확인된다.

1. 5회 시험을 안 한 운동과 버티기 운동은 카메라를 열지 않는다.
2. 카메라가 켜지는 시간까지 느린 것으로 세어 수동으로 넘어가고, 그 운동이 끝날 때까지 유지된다.
3. 앱이 뒤로 간 동안에도 관문의 시간이 흐른다.
4. 오류가 한 번 나면 그 세트 동안 다시 시도하지 않는다.
5. 세트마다 카메라를 껐다 켜고, 모델을 화면 스레드에서 불러온다.
6. 모델 불러오기 실패를 앱이 꺼질 때까지 기억한다.

## 그다음 할 일

| 순서 | 일                                                              | 끝났다고 보는 기준                | 필요한 것                 |
| ---- | --------------------------------------------------------------- | --------------------------------- | ------------------------- |
| 1    | iPhone에서 실제 세트 5개로 지적 확인. 일부러 뒤로 갈수록 숙이기 | 잘못된 지적 < 1, 숙인 세트를 찾음 | iPhone과 본인 10분        |
| 2    | `feat/camera-coach` 마무리와 PR                                 | CI 통과, 에뮬레이션 전 과정 통과  | -                         |
| 3    | iPhone 측정. Lite와 Full 비교 포함                              | 명세 R4, R5와 실제 100회          | iPhone 15 Plus, 개발 빌드 |
| 4    | `packages/rig`와 결정 기록 재생                                 | 명세 R2, R3                       | -                         |
| 5    | 단계 추적 두 방식 겨루기                                        | `e2e/pose-lab` 녹화에서 비교표    | -                         |
| 6    | 명세 3개(스쿼트, 스텝업, 푸시업)와 생성기                       | Q1~Q6 통과                        | MuJoCo, CPU               |

## 실행 방법

```bash
pnpm install
pnpm build
pnpm vitest run                     # 순수 패키지와 e2e
pnpm test:mobile                    # 화면
pnpm ts:typecheck && pnpm check && pnpm check:architecture
```

포즈 녹화 다시 만들기(`feat/camera-coach`):

```bash
node e2e/pose-lab/render-person.mjs <출력 폴더>
python e2e/pose-lab/detect-pose.py pose_landmarker_lite.task <영상 폴더> <출력 폴더> .lite
```

## 사람만 결정할 수 있는 것

- 유료 GPU, 이용 동의가 필요한 모델
- 영상 저장이나 업로드. 지금은 금지다.
- 재활 문구. 전문가 확인과 식약처 웰니스 기준 원문 확인이 먼저다.
- 화면 시안의 변경. 준비 → 정지 → 3·2·1의 흐름은 확인받았다.
