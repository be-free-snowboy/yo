# 인수인계: 나의 코치 엔진

> 2026-12-30 기준. 이 문서만 읽고 이어받을 수 있어야 한다. 진행이 바뀌면 같은 PR에서 고친다.

## 먼저 읽을 것

1. [명세](../architecture/MY_COACH_ENGINE.md): 목표, 구조, 계약, 관문
2. [ADR 0011](../adr/0011-exercise-specs-and-uncertainty-aware-matcher.md): 왜 이렇게 정했는가
3. [실험 1](../../experiments/pose-feasibility/README.md): 지금 진행 중인 가능성 평가
4. 조사: [동작 데이터](../research/motion-data.md), [실시간 엔진](../research/live-engine.md)

## 지금 상태

| 브랜치                 | 내용                                                       | 상태                                                                               |
| ---------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `main`                 | MVP. PR #2 병합됨                                          | 기능 검사 통과. 마지막 `pnpm audit` 단계만 실패(expo가 끌어오는 `node-forge` 권고) |
| `docs/my-coach-engine` | 이 명세와 실험 1                                           | 이 PR                                                                              |
| `feat/camera-coach`    | P0 토대. 카메라 재시도, 화면 안내, 첫 세트 학습, 자세 지적 | **작업 중. 테스트 40개가 아직 이전 동작을 기대함**                                 |

## P0 토대 이어 하기 (`feat/camera-coach`)

### 되어 있는 것

- `packages/motion`: 화면 배치 판정(`framing/`), 자세 판정(`form/`), 뼈대 투영(`overlay/`), 첫 세트에서
  내 동작 배우기(`enrollment/set-calibrator.ts`), 카메라 시작 시간을 빼고 재는 10 Hz 관문
- `packages/coach/src/voice`: 준비와 자세 문장, 한 번에 하나만 말하는 `FormCoach`
- `packages/application/src/workout/camera-set-coach.ts`: 준비 → 정지 → 3·2·1 → 학습 → 진행 → 이탈의 흐름
- `packages/pose-native/src/core/camera-supervisor.ts`: 카메라 자동 재시작
- `e2e/pose-lab`: 그려 낸 사람을 진짜 MediaPipe로 읽은 녹화 7개와 정답. 횟수와 오류 판정이 정답과 맞음

### 남은 것, 순서대로

- [ ] 테스트 40개를 새 동작에 맞추기. 대부분 처음 하는 운동이 수동에서 카메라로 바뀐 영향이다.
      `e2e/harness`, `workout-camera`, `robustness`, `today`, `trial5-workout-ux`
- [ ] `e2e/journeys/zz.e2e.test.ts`는 탐색용이다. 녹화 기반의 진짜 검증으로 바꾸거나 지우기
- [ ] 명세 I2 위반 고치기: 안 보인 관절이 `clean`과 `fixed`로 세어진다
      (`form-monitor.ts`, `form-coach.ts`)
- [ ] 촬영 시각 쓰기: 지금은 네이티브 처리 시작의 벽시계 시각이다(ADR 0010의 4번을 함께 고침)
- [ ] 재생된 말만 말한 것으로 기록하기: 횟수 음성이 대기 중인 자세 지적을 지운다
- [ ] `PoseCameraView.tsx`를 감독기에 연결하기: 준비 때 한 번 열고 세션 동안 유지,
      `orientationSource="interface"`, 지연 시작 끄기
- [ ] Swift 플러그인이 모델 불러오기 실패를 계속 기억하는 문제 고치기
- [ ] 화면: 뼈대, 큰 숫자, 문제 관절 하나, 준비 안내, 쉬는 시간 요약
- [ ] `docs/product/camera-coaching.md` 쓰기(코드 주석이 가리킨다)

### 카메라가 켜졌다 안 켜졌다 한 원인

코드에서 찾은 여섯 가지다. 실제로 무엇을 겪었는지는 iPhone에서만 확인된다.

1. 5회 시험을 안 한 운동과 버티기 운동은 카메라를 열지 않는다.
2. 카메라가 켜지는 시간까지 느린 것으로 세어 수동으로 넘어가고, 그 운동이 끝날 때까지 유지된다.
3. 앱이 뒤로 간 동안에도 관문의 시간이 흐른다.
4. 오류가 한 번 나면 그 세트 동안 다시 시도하지 않는다.
5. 세트마다 카메라를 껐다 켜고, 모델을 화면 스레드에서 불러온다.
6. 모델 불러오기 실패를 앱이 꺼질 때까지 기억한다.

## 그다음 할 일

| 순서 | 일                                        | 끝났다고 보는 기준                   | 필요한 것                 |
| ---- | ----------------------------------------- | ------------------------------------ | ------------------------- |
| 1    | 실험 1 결과로 설계 확정                   | 명세 §10 P1의 세 갈래 중 하나를 고름 | 사람의 결정               |
| 2    | `feat/camera-coach` 마무리와 PR           | CI 통과, 에뮬레이션 전 과정 통과     | -                         |
| 3    | iPhone 측정                               | 명세 R4, R5와 실제 100회             | iPhone 15 Plus, 개발 빌드 |
| 4    | `packages/rig`와 결정 기록 재생           | 명세 R2, R3                          | -                         |
| 5    | 단계 추적 두 방식 겨루기                  | `e2e/pose-lab` 녹화에서 비교표       | -                         |
| 6    | 명세 3개(스쿼트, 스텝업, 푸시업)와 생성기 | Q1~Q6 통과                           | MuJoCo, CPU               |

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
