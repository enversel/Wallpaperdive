# STR IK 개선방안 — 자연어 → 해부학적으로 가능한 2D 동작

작성일: **2026-12-29 (KST)**
기준: STR `13f106e` / OpenBone 0.6.0. 기존 STR 분절·복원·리깅 좌표·텍스처의 성공 경로는 유지한다.

## 1. 목표와 현재 실패 분석

목표는 언어 모델이 임의 픽셀이나 뼈대를 생성하는 것이 아니라, **이미 승인한 파츠·관절·메쉬로 움직일 수 있는 범위 안에서** 자연어를 동작으로 바꾸는 것이다. 호흡·머리카락 흔들기에서 검증된 구조를 보행, 앉기/일어서기, 인사 등의 동작으로 확장한다.

| 관찰/실패 | 기존 원인 | 이번 대응 |
|---|---|---|
| 2026-12-28 인사: 요청한 오른팔이 아닌 화면 오른팔, 팔 조각이 어깨에서 분리, 목에서 시작하는 것처럼 보임 | 신체 좌우와 화면 좌우 혼동, 실제 연결 체인·파츠 알파 접합을 검증하지 않고 임의 목표 설정 | 화면측 역할/직계 관계 확인, 방향 검증, 실제 렌더에서 관절 주변 두 파츠의 간격 비교 |
| 최대 IK 오차 18.21px, 화면상 팔이 거의 고정 | 도달 가능 여부, 팔꿈치 굽힘 방향, 동작 단계와 실제 운동의 크기를 별도로 판정하지 못함 | 관절 제약을 적용한 2본 IK, 30~60fps 샘플 검증, 인사 반복/보행/앉기 의도 수치 검수 |
| 양팔·양다리 하나로 분절, 상체 torso 누락 또는 잘못된 부모 | 잘못된 분절/역할을 애니메이션에서 그대로 사용하려 함 | 합쳐진/불완전 파츠는 관절 체인으로 인정하지 않음. STR 칼 분리 후 역할과 관절/부모 검수 재실행 |
| 첫 성공본 Ake: 자연스러운 호흡/머리카락, 그러나 화면에 무릎 이하 없음 | 17개 파츠·뼈대 중 실제 어깨-팔꿈치-손목 및 골반-무릎-발목 직계 체인 없음 (저장본 메타데이터 확인) | 해당 그림은 전신 보행 테스트에서 제외. 전신 A포즈와 양쪽 상완/전완/손, 허벅지/종아리/발의 분리가 선행 조건 |
| 사용자 모션은 0.2~12초, 클릭 등으로 한 번 재생 후 Recover/Idle | 현재 상태 기계는 지속 보행과 착석 유지 상태를 지원하지 않음 | 이 버전은 한 번 걷기/앉았다 일어서기 같은 planar one-shot. 지속 상태 전환·새 시점 생성은 후속 |

2D 일러스트 관절의 화면 투영 각도는 실제 3D 관절 가동 범위와 다르다. 정면 그림에서 앞뒤 걸음, 다리를 정면 카메라 방향으로 굽히는 자세, 깊은 착석의 가려진 픽셀은 IK만으로 재현 불가할 수 있다. **아래 수치는 인체 임상 기준이 아니라 STR의 보수적인 2D 품질 제한**이며, 원본의 정상/스타일화된 자세를 임의로 변경하지 않는다.

## 2. 오픈소스 프로젝트 조사 및 적용 설계

실제 소스/문서와 LICENSE를 확인했다. 이 목록은 기능·설계 연구용이다. Wallpaperdive MIT 프로젝트에는 아래 프로젝트 소스를 복사하지 않고, 동일 원리를 독립 코드로 구현한다. GPL/AGPL 프로젝트를 의존성으로 도입하지 않으며 모델 가중치/리소스는 별도 라이선스 확인이 필요하다.

| 프로젝트 / 라이선스 | 실제 확인한 구현·문서 | STR에서 적용할 원리 |
|---|---|---|
| [IKI](https://github.com/zeikar/iki/tree/3a43de5eff12805e9ca451df6657173ce0a2c171) / MIT | [포맷 변경 기록](https://github.com/zeikar/iki/blob/3a43de5eff12805e9ca451df6657173ce0a2c171/packages/format/CHANGELOG.md), [MCP 변경 기록](https://github.com/zeikar/iki/blob/3a43de5eff12805e9ca451df6657173ce0a2c171/packages/mcp/CHANGELOG.md): 아트워크 기반 제한, 각도 기반 전완 교체. render poses, fold/physics reports | 사람 일반 ROM이 아니라 **그림이 표현할 수 있는 관절** 기준. 신규 삼각형 접힘과 실제 자세 확인 |
| [Agent Sprite Forge](https://github.com/0x0funky/agent-sprite-forge/tree/76e432ef1901038731ef4404508fe63ab9468342) / MIT | [rig-animation](https://github.com/0x0funky/agent-sprite-forge/blob/76e432ef1901038731ef4404508fe63ab9468342/skills/codeart2d/references/rig-animation.md), rig_animate.py: 2본/pole, 보행 stance/lift/stride, 접지 오차. 작은 코드아트 리그는 일반 STR 그림 성능 증거 아님 | 명시적 접지·스윙·복귀 단계, 굽힘 방향과 목표 도달 실패 검증 |
| [Creative Studio](https://github.com/CompleteTech-Skills/creative-studio/tree/08ea7ea7698d5f7545a4bad77ed2d5b70665015e) / Apache-2.0 | [3D rig acceptance](https://github.com/CompleteTech-Skills/creative-studio/blob/08ea7ea7698d5f7545a4bad77ed2d5b70665015e/references/3d-rigging-acceptance.md), rig_ik.py / rig_constraints.py / production_regression_demo.py: 중간 프레임, 접촉/고정 검증, 합성 fixture와 실제 캐릭터 증거 구분 | 3D 코드를 그대로 가져오지 않고, pose 제한 및 샘플 검증과 명시적 실패/접지 오차를 2D에 적용 |
| [FormAvatar/Toonity](https://github.com/nodemode-dev/formavatar/tree/fb9837ea19fcc9b1b447574b94915ef93adfa4ce) / Apache-2.0 | [IK 구현](https://github.com/nodemode-dev/formavatar/blob/fb9837ea19fcc9b1b447574b94915ef93adfa4ce/native/toonity-core/src/ik.rs), [설계 기록](https://github.com/nodemode-dev/formavatar/blob/fb9837ea19fcc9b1b447574b94915ef93adfa4ce/native/toonity-core/HASHOUT_LOG.md): law of cosines, bend sign, 최대 reach, local constraint, planted foot orientation | 부호가 고정된 2본 IK와 도달 거리 한계, 발바닥 방향 유지. 후속: 충돌·스프링 |
| [Umamo](https://github.com/umamoorg/umamo/tree/f0adf356b0dfa146acf733646b577238783a9ca3) / GPL-3.0 | [ParameterEdits](https://github.com/umamoorg/umamo/blob/f0adf356b0dfa146acf733646b577238783a9ca3/module/edit/src/commonMain/kotlin/org/umamo/edit/parameter/ParameterEdits.kt), KeyformTrackEdits, PosePinTest: min/default/max, 값 범위, 휴지 자세와 편집 자세 분리. 해부학 IK나 자연어 생성 확인 안 됨 | 모든 새 키에 동일 제약, setup 자세·다른 모션은 보존; 아이디어만 독립 구현 |
| [T3 Game Art Lab](https://github.com/tuantt-lab/t3-game-art-lab) / MIT | [review-loop checks](https://github.com/tuantt-lab/t3-game-art-lab/blob/15bae95efdf0b18025542f6054dd01d7a0006415/lab/tools/review-loop/checks.py), [검수 흐름](https://github.com/tuantt-lab/t3-game-art-lab/blob/15bae95efdf0b18025542f6054dd01d7a0006415/examples/lantern/README.en.md): mesh 삼각형 뒤집힘, 프레임 튐, 루프·draw-order, 지정 구간만 수정. 자체 sampler는 IK/physics 미지원 | OpenBone 실제 runtime 샘플과 렌더 사용, 국소 메쉬 fold/이음·프레임 비교와 사용자 승인 |
| [Image2Live-for-live2d](https://github.com/KUMAVINI/Image2Live-for-live2d/tree/143d44ed353dbf265d65b589e471e3af55f34f7e) / GPL-3.0-only | [limbs.py](https://github.com/KUMAVINI/Image2Live-for-live2d/blob/143d44ed353dbf265d65b589e471e3af55f34f7e/src/limbs.py), motion_lab/part_motion: 인사, 환호, 웅크리기, 체중이동, 발차기 sparse poses와 완만한 보간/반동, 가용 파츠·alpha 연결 검증. 보행 구현 확인 안 됨 | 주요 동작→준비/실행/정착/복귀, 필요한 체인만 활성화. 실제 관절 주변 알파 간격 검사. GPL 복제 없음 |
| [Rigby2D](https://github.com/jaisurya-dev-art/rigby2d) / MIT OR Apache-2.0 | [autorig.js](https://github.com/jaisurya-dev-art/rigby2d/blob/60bbd6a070858fc81e3883ea8d541e40a32a5591/src/core/autorig.js), [pose.js](https://github.com/jaisurya-dev-art/rigby2d/blob/60bbd6a070858fc81e3883ea8d541e40a32a5591/src/core/pose.js), [authoring.js](https://github.com/jaisurya-dev-art/rigby2d/blob/60bbd6a070858fc81e3883ea8d541e40a32a5591/src/mcp/authoring.js): role/side/facing, rest bend, 2본 삼각형, parent-local 목표, world pose lint. 일반 해부학 각도 한계는 확인 안 됨 | 구체적인 연결 ID/부위/방향을 검증한 뒤 계산, 월드→부모좌표, 실제 runtime의 프레임 및 키 충돌 검수 |

## 3. 개선 계획 및 데이터 흐름

```text
원본 STR PSD / 승인된 OpenBone 리그
     ↓ CPU: 실제 slot ↔ part ↔ bone ↔ 부모 ID / setup 세계 좌표
     ↓ CPU: 확인된 인간형 직접 체인과 관절 제약 / 불완전·모호 분리
     ↓ 사용자 자연어 → 보수적 동작 의도·방향·반복·유지·단계 힌트
     ↓ Codex CLI 1회: 위 근거 + 원래 사용자 요청 → 닫힌 MotionPlan JSON
       [선택] 동일 호출에 실제 setup 자세 + 확정 관절 지도 1장
     ↓ CPU: 입력·역할·체인·IK/FK 충돌 검사 → 제한된 2본 IK / FK
     ↓ CPU: 실제 뼈대 샘플·관절 길이·굽힘·접지·요청 일치 여부 검증
     ↓ CPU: 실제 같은 시각 렌더 시트, 관절 seam 및 메쉬 fold 검사
       [선택] 실제 렌더 시트 AI 검수 1회 (별도 승인)
     ↓ 사용자: 심각한 위반은 승인 불가 / 경고는 검토 후 선택
       [선택] 검수 진단을 반영해 사용자가 재제안 (추가 CLI 요청, 자동 반복 없음)
     ↓ 선택 애니메이션만 저장, 원본·다른 모션·리깅·텍스처 유지
```

### 3.1 해부학적 제한

- 승인된 part 역할과 화면 기준 side, 해당 slot에 연결된 bone 및 parent만 신뢰한다. **상완→전완→손**, **허벅지→종아리→발** 직계 관계를 검사한다. 화면 좌우·신체 좌우는 다르다. 정면임이 확정되지 않으면 신체 좌우를 임의로 반대 화면에 매핑하지 않는다. 정지 착석 유지처럼 이미 해당 자세인 경우는 새로 하강해야 하는 동작이라고 임의로 단정하지 않는다. merged handwear/legwear, generic leg, 빠진 말단 등은 완전한 인간형 체인으로 간주하지 않는다.
- 굽힘은 뼈 자체의 로컬 회전이 아니라 두 관절 사이의 벡터로 계산한다. rest 굽힘이 명확하면 방향 반전·과신전을 금지한다. 직선에 가까운 rest는 굽힘 방향 미확정, 보수적으로 판정한다. 기존 rest가 이미 범위를 넘어가면 원래 그림은 그대로 두고 악화된 새 동작을 막는다.
- 2본 삼각형의 도달 범위를 길이와 투영 최대 굽힘을 이용해 제한한다. 목표가 지나치게 가깝거나 멀면 가능한 영역에 제한하고 오차와 보정 횟수를 공개한다. 현재 기본값: 투영 팔꿈치 최대 150°, 무릎 최대 145°, 확인된 굽힘의 반대편 허용 여유 7°, 상완/허벅지 rest 대비 최대 180°/150°, 손목/발목 rest 대비 최대 90°/80°. 특이 rest는 +2° 안전 여유(최대 179.9°)로 원본 변경 없이 유지한다. 직접 FK로 사지의 관절 자체를 이동/확대하여 길이를 바꾸는 우회 제한. 정상적인 상체/골반/루트 이동과 헤어·의상 움직임은 구분한다.
- 해부학 평가는 새로 변경된 타임라인에 적용한다. 기존 파일/기본 자세를 변경하거나 과거 모션을 삭제하지 않는다. 수동 키 추가에도 동일한 제한 검사를 적용한다(기본 리그 자세의 직접 수동 교정은 별도). 다중 샘플로 중간 키 보간도 확인한다.
- 심각한 해부학 위반은 기존 모션 유지 + 구체적인 오류. 각도 보정, 투영 모호, texture/occlusion 문제 등은 경고와 숫자로 노출한다. 3D 깊이/어깨 탈구 등 의료적 진단은 불가능하다.

### 3.2 자연어 → 행동 품질

- 한국어/영어 텍스트에서 정해진 의미의 보행, 앉기·일어서기/스쿼트, 인사/팔 들기, 헤어/Idle 등을 **보수적으로** 추론한다. 자유로운 문장을 임의의 행동으로 확정하지 않는다. 부정·복합 요청·불확실한 시점/방향은 모델이 문맥상 처리하게 한다. 횟수·유지 시간은 분명한 경우에만 구조화한다.
- 명백히 필요한 직계 체인이 빠진 보행·앉기·팔 동작이나 해당 머리 파츠가 없는 요청은 기본적으로 CLI 호출 전에 중지한다. 사용자가 제한적 부분 동작을 명시 허용할 때만 진행하고 성공으로 인증하지 않는다. Codex에게는 기존 뼈대 ID, 실제 역할·체인·setup 위치, 목표 행동 및 단계, 바꿀 클립의 시간/키 제약을 함께 전달한다. 보고 단계에 맞춘 지시만 전달하며 모델이 bone ID를 추측하거나 바꾸지 못한다.
- 걷기: 골반/몸통 중심 및 양발의 교대 지지/스윙, 시작 준비·보행·정착·종료. 접지 동안 월드 좌표 고정과 팔의 작은 반동, 무릎 방향 유지. 실제 앞뒤 시점·발바닥 회전·외부 지면 충돌 검증은 추가 작업.
- 앉기: 골반 낮추기, 허벅지-종아리 굽힘, 양발 지지/고정, 명시된 유지 시간, 복귀. 의자와 실제 접촉·3D 가려진 면은 2D 특성상 별도 모델/그림/표현 필요.
- 인사: 지정 팔을 준비→들기→실제 횟수만큼 손 움직임→복귀. 화면 반대 손만 움직이는 경우는 확인된 방향/체인에 대해서 승인 제한, 모호한 신체 좌우는 경고.
- 자동으로 AI에게 재질문하지 않는다. 초기 계획 및 선택적 비전 검수 각각 1회. 기존 ImageGen 혼합 기능은 별도 선택·현재 파츠만 사용. 행동 계획의 명확한 오류는 추가 이미지 생성 전에 검사한다.

### 3.3 검수

- 실제 OpenBone runtime에서 키와 보간 시간의 관절 위치를 샘플링한다. 접지 시 목표 거리·접지 오차·말단 방향 오차(기존 지표)와 체인 운동량, 몸통/발/손의 실제 변화, 반복 및 유지 의도를 따로 검사한다.
- 실렌더 시트는 같은 시간 기준, 기본 균등 샘플 + 주요 동작 단계. 기존과 새 RGBA, 루프/원상 복귀, 캔버스 경계 및 급격한 변화 확인.
- 실제 그림의 연결은 수학적 관절만으로 보장되지 않으므로, 직계 체인의 각 팔꿈치/손목/무릎/발목 주변에서 2개 파츠를 개별 렌더하여 setup에서 연결이 확인된 관절의 alpha 간격이 새 동작 도중 증가하는지 검수한다. 작은 384px 검수 해상도의 연결 보조 수치이며 원래 떨어진 파츠, 다중 슬롯 등은 임의 판단하지 않는다. 자연스러운 가림·파츠 교체도 가능하므로 하드 해부학 제한과 분리된 경고.
- mesh triangle의 setup 대비 일부 부호 반전(뒤집힘)을 runtime world vertices에서 확인한다. 전체 미러와 원래 면적이 없는 삼각형은 부분 fold로 오인하지 않는다. 수치/렌더 경고는 사람의 시각 검수를 대체하지 않는다.

## 4. 검증 계획

1. TypeScript 빌드, 기존 단위·브라우저 테스트 및 Windows regression.
2. 좌우 부호, 과굴곡/과신전, 사지 길이·비균일 스케일, 잘못 연결된 뼈대, 보간·원본 rest 보존 회귀 시험.
3. 원본 합성 전신 15개 파츠 fixture에서 양다리 교대 발 들기, 접지하며 앉았다 일어서기, 화면 왼쪽 인사; 실제 native compositor 출력, 시작/종료와 다른 모션 불변, 접지오차와 뼈 길이 확인. 잘못된 반대 팔·정지된 보행 및 누락 체인 검출.
4. 실제 사용자의 전신 A포즈 애니메이션: (a) 3초 두 걸음 제자리 걷기, (b) 4초 낮추고 1초 유지 후 일어서기, (c) 화면 왼쪽 손 2회 흔들기. 원본 소실 없고 관절 분리·반대 부위 동작·접지 오류 없어야 승인. 동일 소재에서 코드/실제 CLI 2~3회 반복 품질/시간/사용량 기록. **합성 fixture는 자연어를 실제 Codex가 매번 정확한 키로 해석하거나 이미지가 미적으로 자연스러움을 보장하지 않는다.**
5. 이후 과제: 안정된 분절의 상완/전완 및 양다리 자동 역할 개선, 관절/메쉬 편집 GUI, 장시간 상태 기계(걷기 루프 / 착석 유지 / 사용자 클릭으로 일어서기), 시점 변경과 의자·외부 물체 접촉, 클립별 변형/복원 ImageGen을 선택적으로 사용. 현재 STR의 리깅/Idle 성공 흐름, 원본 PSD 및 업스케일 좌표를 유지한다.

## 5. 반영 파일 및 2026-12-29 검증 결과

| 파일 | 구현 |
|---|---|
| `packages/motion-anatomy.ts` | 원본 파츠-슬롯-텍스처/역할 및 직계 계층 검증, projected hinge 제약, 기존 대비 실제 runtime 60Hz 및 중간 키 샘플 검사 |
| `packages/motion-plan.ts` | 기존 2본 IK에 굽힘/도달 제한·보정 수치, setup 세계 좌표 사용 |
| `packages/motion-intent.ts` | 한국어·영어 동작 의도 분류, 단계/횟수/접지 힌트, 불완전 동작 선행 차단 및 30Hz 실제 자세 검수 |
| `apps/server/rig-edit.ts` | 선택 클립 전용 CLI 계획, 사용자 선택 비전 참조, 사전 제약·의도 불일치 차단, 기존 텍스처/모션 불변, 수동 재제안 피드백 |
| `apps/server/motion-review.ts`, `motion-joint-review.ts` | setup 관절지도, 실제 시간별 렌더와 부분 삼각형 뒤집힘, 관절 부근 alpha 간격 |
| `apps/editor/Dive.tsx`, `DiveAgent.tsx` | 의도/검수 수치, 승인 제한, 부분 동작 허용 선택, 진단 반영 재제안, 수동 키 검사, 자동 에이전트 승인 시 우회 방지 |

- 로컬 TypeScript 빌드 성공. 전체 단위 테스트 **156 통과, 1 건너뜀, 실패 0**. 새 실제 전신 15파트 합성 fixture 3개 모두 통과: 양발 접지 상태 골반 24px 하강 후 복귀, 교대 발목 15px 들기(지지발 오차 <0.45px), 화면 왼쪽 인사 2회 및 반대 팔 정지, 사지 길이 변화 <0.05px, 원래 RGBA 시작/끝 및 다른 클립 보존.
- STR 실제 Chromium 브라우저 모의 연결 통과: 기존 분절·복원/칼·WPDL/PSD/업스케일/관절 승인 → 새로운 자연어 앞머리 모션(계획 setup 이미지 1장 + 렌더 검수 한 번) → 승인 적용. 이어 다리 없는 리그에 보행을 요청해 **CLI 호출 전에 차단**, 호출 로그 변동 없음.
- 실제 RTX 3060/Codex 사용자의 자연어 보행·착석 품질은 아직 실기 시험 전. 위 테스트는 모의 계획과 실제 OpenBone 계산·렌더의 검증이며, 모든 그림의 해부학/미적 품질을 인증하지 않는다.
