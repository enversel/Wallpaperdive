# Wallpaperdive ECO 품질 개선 연구
## 원화의 선과 표정을 지키면서 움직일 수 있는 범위 넓히기

분석 기준은 [SAMDAY · 130f4ae18f50bf2abd722d6a95eb464f087b50b4](https://github.com/enversel/Wallpaperdive/tree/130f4ae18f50bf2abd722d6a95eb464f087b50b4)이다. 대상은 병렬 ECO `source-first-v3`의 `ecoAssemblyVersion=2`다. [기존 실패 분석](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/ECO-failure-analysis-2026-12-28.md)이 다룬 문제 중 무엇을 먼저 수정할지, 첨부 PSD로 어디까지 확인할 수 있는지에 초점을 맞췄다.

## 1. 결론과 첫 번째 개발 목표

**다음 버전에서 가장 먼저 보여 줄 결과는 원화의 얼굴과 가슴 중앙선이 그대로 남고, 양 소매를 따로 움직여도 몸판 무늬가 따라오지 않는 짧은 반복 동작이다.** 이 한 장면으로 원본 보존, 가려진 면 복원, 관절 연결을 동시에 판별할 수 있다.

현재 ECO는 생성 후보가 원본과 잘 맞아야 원본을 쓸 수 있다. 이 의존 관계 때문에 정합하기 가장 어려운 작은 눈, 입, 무늬 없는 얼굴이 가장 쉽게 새 그림으로 대체된다. 첨부 레이어를 자기 자신과 맞춰도 이 세 곳은 CPU 정합에 실패했다. 다음 실험에서는 **원본에서 직접 확인한 가시 픽셀의 소유권을 먼저 고정하고, 생성 후보의 정합 결과는 뒤에서 드러날 면을 채택할 때 사용**한다. 의미가 애매한 경계는 계속 보류한다.

| 우선순위 | 바꿀 것 | 첫 성공을 판단하는 방법 |
|---|---|---|
| P0-1 | 원본 가시 지도와 생성 후보를 별도로 저장 | 생성 후보가 없거나 정합 실패여도 검증된 눈·입·몸판 원본 픽셀이 유지된다. |
| P0-2 | 가슴·소매·허리의 공통 경계를 한 번에 결정 | 양 소매를 각각 숨기고 움직여도 중앙 의상선이 복제되거나 수직으로 잘리지 않는다. |
| P0-3 | 레이어별 알파와 최종 합성 오차를 구별 | 원본 이식률, 의미 정확도, 합성 오차를 각각 보고한다. 알파 255가 없는 입력도 평가된다. |
| P0-4 | PSD에 관절과 구속 정보를 전달하고 잘못된 동작을 사전 검출 | 다시 불러와도 부모와 관절이 유지된다. 눈 깜빡임과 소매 회전에서 부착이 풀리지 않는다. |
| P1 | 동작에 필요한 면만 복원하고 Web 런타임까지 검증 | 같은 후보로 재조립할 때 외부 호출 0회. 실제 Web 재생에서도 승인한 동작과 선이 유지된다. |

초기 배포 범위로는 호흡, 머리카락·꼬리의 미세한 움직임, 표정, 포인터 반응을 권한다. 큰 팔 인사도 지원하되 관절과 숨은 면 검사를 통과한 캐릭터에만 자동 적용한다. 테스트 캐릭터의 원화를 보존하는 일과 모든 캐릭터에 큰 동작을 지원하는 일을 단계별로 검증할 수 있다.

## 2. 조사 범위와 증거의 구분

- **저장소** — 기본 브랜치와 SAMDAY의 HEAD가 달라 요청한 SHA를 별도로 체크아웃했다. 추적 파일 202개 중 텍스트 196개를 전수 색인했다. Markdown 19개, 편집기 24개 파일, 서버 34개, 공용 모듈 31개, 테스트 56개, 런처·엔진·빌드·CI를 포함한다. 나머지 6개는 스튜디오 화면과 샘플 PNG다. 아래 판정은 관련 구현과 테스트를 직접 대조한 결과다. 모든 파일을 줄별로 수동 감사한 범위는 아니다.
- **실측** — 첨부 `dday_foreground-rigging.psd` 3,508,107바이트, 828×1472, 8비트 RGBA, 일반 래스터 16층. 저장소의 `readLayeredPsd`, `compositeParts`, `registerFeatures` 등을 사용했다. 원본 파일은 변경하지 않았다. 실행 코드는 부록에 있다.
- **비교 이미지 관찰** — 오른쪽에서 눈매·턱선, 가슴 중앙, 치마 주름과 길이, 다리와 꼬리의 상대 위치가 달라 보인다. 좌우 표시 배율과 기준 위치를 알 수 없어 화면 캡처로 원본 픽셀 오차를 계산하지 않았다.
- **한계** — 첨부 PSD의 XMP에는 완성 표시와 원본 식별자, 파츠 계획만 있다. 원본 포스터·승인 전경의 독립 RGBA, 초기 시트, 당시 정합 변환·소유권 지도, 최종 OpenBone 문서와 클립은 없다. 같은 크기·파트 수의 과거 작업과 동일한 실행인지는 확인할 수 없다. 아래의 0px는 과거 로그 수치다. 이 PSD의 원본 이식량은 알 수 없다.

### 기존 기록과 이번 측정은 어떻게 다른가

| 구분 | 확인한 값 | 해석 |
|---|---|---|
| [기존 16파트 포스터](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/ECO-failure-analysis-2026-12-28.md#L24-L42) | 이전 조립 IoU 95.19%에도 가슴 구멍. 이후 후보 재조립 2.684초와 몸판 회수 1.670초, 새 이미지 호출 0회, 확정 원본 0px | 시트 회수는 이미 유효하다. 정지 실루엣만으로 원화 보존을 입증할 수 없다. |
| 같은 문서의 26파트 A포즈 | 8시트, 생성 26/26, CPU 통과 1/26, strong 0/26, 원본 0/380,855px, IoU 86.61% | 후보 확보 이후의 병목이다. 16파트와 별개 사례다. |
| 이번 16층 PSD | 저장→재독출 시 16/16 레이어 RGBA 동일. 다시 합친 가시 439,775px의 합성 오차 0 | 이 파일에서 자체 PSD 왕복 손실이 주원인일 가능성은 낮다. 원화와 일치한다는 뜻은 아니다. |

## 3. 첨부 PSD에서 드러난 다섯 가지 문제

좌표는 좌상단이 (0, 0)인 원본 픽셀 좌표다. 아래 면적은 레이어 알파가 32 이상인 픽셀 수다. 앞 레이어가 빛을 얼마나 통과시키는지를 반영해 `αᵢ × ∏앞층(1 − αⱼ/255) ≥ 32`인 곳을 **가시 기여 면적**으로 셌다. 32는 저장소 실루엣 평가와 맞춘 분석 기준이다. 실제 그림을 자르는 문턱으로 쓰지 않는다.

### 3.1 몸판이 있는데도 가슴이 갈라지는 이유

| 레이어 | 전체 면적 | 가시 기여 면적 | 비율 |
|---|---:|---:|---:|
| 몸판 `bodice` | 56,031 | 3,654 | 6.5% |
| 왼쪽 소매 `left_sleeve` | 50,047 | 43,820 | 87.6% |
| 오른쪽 소매 `right_sleeve` | 53,549 | 48,855 | 91.2% |
| 치마 `skirt` | 106,569 | 95,517 | 89.6% |
| 얼굴 `face` | 10,881 | 7,882 | 72.4% |
| 뒷머리 `back_hair` | 37,398 | 4,128 | 11.0% |
| 꼬리 `tail` | 141,882 | 87,841 | 61.9% |
| 앞다리 / 뒷다리 | 93,975 / 43,919 | 55,126 / 28,135 | 58.7% / 64.1% |

몸판 단독에는 목 장식, 어깨, 가슴을 감싸는 옷, 벨트와 리본이 그려져 있다. 양 소매에도 중앙 의상 일부가 들어 있다. 가려짐 자체는 정상일 수 있으므로 겹친 위치와 절단 모양을 추가 확인했다.

- **절단 위치** — 왼쪽 소매는 x=477에서 y=329~417의 89px, 오른쪽 소매는 x=485에서 y=343~428의 86px가 알파 128 이상이다. 두 선은 각각 해당 소매의 실질적인 오른쪽·왼쪽 끝이다.
- **사이의 7px** — y=380에서 x=478~484의 두 소매 알파는 모두 0, 몸판 알파는 모두 253이다. x=478~484, y=343~417의 525px 전부에서 몸판 알파가 245 이상이다. 현재 중앙선에는 서로 다른 그림이 맞닿는다. 투명 구멍을 메우는 처리로는 이 경계가 사라지지 않는다.
- **가림 제거 실험** — 계산에서 왼쪽 소매만 제외하면 몸판 기여는 16,355px, 오른쪽만 제외하면 13,090px, 양쪽을 제외하면 25,791px(46.0%)이다. 치마까지 제외하면 54,920px다. 중앙의 품질은 소매와 치마가 몸판을 어디까지 덮는지에 민감하다.

**수정안** — 원본에서 목 장식, 가슴의 대각 주름, 벨트, 리본을 연결해 몸판 기준선을 지정한다. 소매에는 커프스와 매달린 천을 양성점으로, 몸판 기준선과 반대 소매를 음성점으로 준다. 실제로 몸판 앞을 지나는 천은 앞쪽 덮개로 남기고 어깨 쪽은 몸통에, 끝은 팔 또는 천의 보조 본에 묶는다. x=478 또는 485를 새 절단선으로 고정하지 않는다. 경계 양측에서 선의 위치·접선·두께가 이어지는지 보고 소매 단독 회전 때 벨트가 같이 끌려가는지 검사한다. 이전 시트와 16개 레이어는 비교용으로 보존한다.

### 3.2 정답 위치를 줘도 특징점 검사가 실패한다

두 가지 대조 실험을 했다. A는 레이어를 자기 자신과, B는 **그 레이어를 포함해 합성한 PSD의 같은 위치**와 비교했다. 이동이나 재생성이 전혀 없다. PSD의 저장 박스를 `crop=target`으로 사용했다. 실제 시트의 문맥 여백과 기준점은 없으므로 과거 작업 재현과 구분한다.

| 레이어 | A의 매칭 수 | B의 매칭 수 | A / B 판정 |
|---|---:|---:|---|
| 눈 | 3 | 1 | 보류 / 보류 |
| 입·코 등 작은 선 `features` | 0 | 0 | 보류 / 보류 |
| 얼굴 | 3 | 1 | 보류 / 보류 |
| 몸판 | 286 | 10 | 동일 / 보류 |
| 뒷머리 | 213 | 2 | 동일 / 보류 |
| 앞다리 | 41 | 13 | 동일 / 보류 |
| 뒷다리 | 20 | 14 | 보류 / 보류 |
| 앞머리 | 123 | 108 | 동일 / 동일 |
| 꼬리 | 306 | 39 | 동일 / 동일 |
| **전체 16층 중 identity** | **11층** | **6층** | 나머지는 전부 uncertain |

[특징점 구현](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-economy.ts#L16-L105)은 경계 근처 표본을 억제하고, 10개 이상 매칭과 인라이어 합의·공간 분포를 요구한다. 눈과 얼굴은 A에서도 3개뿐이다. 몸판과 뒷머리는 가림 때문에 B에서 대응점이 급감한다. 반면 뒷다리는 A에서 20개가 일치해도 보류된다. **특징점이 부족한 경우, 넓게 분포하지 않는 경우, 실제로 틀린 경우에 서로 다른 후속 처리가 필요하다.**

[서버의 CPU 검증](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L402-L425)은 그 위에 경계·기준점·접합 검사를 더한다. B의 6개는 전체 서버 합격 수가 아니다. 10을 3으로 낮추면 대칭 눈, 반복 프릴에서 오정합 위험만 커질 수 있다.

### 3.3 최상단 알파 한 점이 소유권을 바꾼다

- 개별 레이어의 알파가 0보다 큰 표본 총 693,510개 중 **255는 0개**, 253은 486,041개, 1은 24,069개다. 여러 층이 겹친 최종 합성에는 반올림까지 반영되어 255가 160,798px 생긴다. 합성 알파만으로 앞층이 완전 불투명했다고 추론할 수 없다.
- 적어도 한 층이 알파 32 이상인 좌표 417,206개 중 두 층 이상인 곳은 166,381개(39.9%)다. 최상단을 고르는 조건을 `>0`에서 `≥32`로 바꾸면 11,259개(2.70%)의 레이어 ID가 달라진다. 이 수치는 **임계값 민감도**다. 오배정 개수로 해석할 수 없다.
- [project와 seedEvidence](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-source-first.ts#L100-L175)는 0보다 큰 첫 알파로 top을 선점하고, 투영 지지에는 128 이상을 요구한다. 앞층 알파 1, 뒤층 253이면 앞층은 지지를 받지 못하고 뒤층도 top에서 제외될 수 있다. 한편 `alphaSafe`에는 245 이상 허용 경로가 있다. 모든 원본 이식 실패를 255 검사 하나로 설명할 수 없다.

**반증 실험** — B의 합성본을 임시 원본으로 쓰고, 스캔 순서상 각 층의 가시 표본 10·50·90% 지점에 인위적으로 앵커를 부여했다. 의미 조건은 참으로 두고 면적 범위 등 선택 조건은 생략했다. 이때 B의 정합을 적용하면 strong 6층, 미배정 132,278px다. 실험에서만 16층을 모두 정합 성공으로 강제하니 strong 16층이 되었지만 **19,305px가 여전히 미배정**이다. 조립 후 정확 불투명 일치율은 두 경우 모두 100%였다. 후자의 부분 알파 비교에서는 278,977px 중 1,278px가 변했고 최대 오차는 2였다.

이것은 정합을 완벽하게 만들면 자동으로 모든 문제가 해결된다는 가정에 대한 반례다. 가짜 앵커를 실제 승인에 쓰면 안 된다. 미배정 19,305px와 top 변경 11,259px는 서로 다른 집계라 빼거나 더할 수 없다.

### 3.4 기본 피벗은 실제 관절을 표현하지 않는다

PSD에는 모든 `parentId`가 null이고 `joint`가 없다. 16개 피벗이 모두 저장 박스 중심이다. 이 중 8개가 해당 레이어 알파 32 미만이다. 피벗 좌표를 내림하고 가장 가까운 알파 32 이상 픽셀까지 재면 꼬리 58.5px, 왼쪽 옆머리 38.3px, 오른쪽 전완 28.8px다. 가려진 관절이나 두 눈 사이 기준점이 투명할 수 있으므로 그 자체를 오류로 단정하지 않는다.

[현재 cropPart와 ddaySemanticPlan](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday.ts#L64-L82)은 알파 1부터 저장 경계를 잡고 중심을 피벗으로 쓰며 부모를 null로 기록한다. 앞다리 저장 박스는 698×982지만 알파 32 이상 범위는 324×920이다. 보존용 박스와 관절 추정용 모양을 분리해야 한다. [PSD 승인 경로](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L1109-L1133)에서 확보한 원본 관절 증거를 넘기지 않아 [재첨부 후 분석](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/dive.ts#L94-L111)이 합성 이미지와 박스 등을 보고 다시 추정한다. 사용자가 이 분석에서 관절을 갱신할 수 있으므로, 위 값이 실제 리깅 결과라고 볼 근거는 없다.

### 3.5 눈 깜빡임과 팔 인사에 필요한 구조가 다르다

- `eyes`는 양쪽 눈이 한 층이다. 알파 32 이상 4방향 연결 성분은 461px와 401px이며 중심 y는 각각 246.7, 226.1이다. [기본 깜빡임](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/openbone.ts#L175-L204)은 눈 본의 scaleY를 0.08까지 내린다. 지금 PSD의 y=258.5를 기준으로 수직 축소만 적용한다고 가정하면 두 중심은 y=257.6, 255.9가 된다. 높이 차가 20.6px에서 1.7px로 줄어든다. 이는 수식으로 예측한 위험이며 실제 클립의 관측값은 아니다.
- `features`는 12px와 9px 두 성분이다. 작은 성분 제거로 표정선이 사라질 수 있다. 우선 원본 얼굴을 한 그룹으로 잠그고 눈꺼풀만 각각 눈꼬리 축을 중심으로 닫는다. 원본 열린 눈은 그대로 유지한다. 필요한 경우에만 별도 닫힌 눈 선을 만들어 기존 슬롯 교체 기능으로 전환한다.
- `left_hand`, `right_hand`의 실제 role은 둘 다 `forearm`이다. 상완·손이 독립 레이어로 없다. 양다리도 각각 한 층이다. 이 PSD에서 손목만 두 번 흔들거나 무릎을 독립적으로 굽히려면 먼저 체인과 변형 가능한 구간을 확인해야 한다. 가려진 상완에는 제어용 본을 추가할 수 있지만 손과 전완의 그림이 함께 움직이면 손목 부분의 분리 또는 국소 가중치가 필요하다.

## 4. 코드에서 원본이 사라지는 경로

[ECO.md 끝부분](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/ECO.md#L419-L432)의 후보 보존 수정은 유지할 가치가 있다. 초기 설계의 사각형 확장·잘라내기를 되살리면 예전 실패가 반복된다. 지금 바꿔야 할 부분은 **보존한 후보를 언제 어떤 근거로 실제 레이어에 쓰는가**이다.

| 단계 | 현재 구현에서 확인한 점 | 바꿀 지점 |
|---|---|---|
| 계획 | [parallelStart](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L984-L1008)는 가시 박스 커버리지를 기록하지만 큰 누락 차단에는 전체 박스의 최대 미포함 성분을 쓴다. `occludedBy` 대상이 뒤에 오면 중단한다. | 큰 박스가 중앙을 덮어도 실제 토르소가 없는 사례를 따로 검출한다. 앞→뒤 관계를 안정 위상정렬한 뒤 모든 인덱스를 만든다. |
| 생성 | [초기 실행](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L770-L796)은 독립 소품 재사용을 제외하면 거의 모든 파츠의 완성 후보를 먼저 요청한다. [가시부 가이드](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L151-L165)는 소유권 파일이 있는 재시도 때 활용된다. | 첫 시트부터 검증된 원본 가시 지도와 제외 영역을 제공한다. 가려진 면이 필요 없는 부위는 원본만 저장한다. |
| 정합 | [alignComplete](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L432-L482)는 CPU 보류 목록을 순서대로 묶고 경제형 비전 대체 검사를 최대 2시트로 제한한다. `contour-provisional`은 보류 상태다. | 얼굴·손, 노출 빈도, 잘못 움직이면 끌려갈 픽셀 수를 기준으로 대기열을 정렬한다. 동일한 근거를 다시 얻는 호출을 피한다. |
| 의미 판단 | [sourceFirstAssembly](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L561-L597)의 `semantic`은 설명이 있고 `excludes`가 정의돼 있으며 앵커가 3개 이상인지로 정해진다. [seedEvidence](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-source-first.ts#L100-L125)는 박스·윤곽·앵커 지지와 정합을 함께 요구한다. | 설명의 존재가 해당 레이어의 의미를 입증하지 않는다. 원본 마스크가 확인한 영역과 후보에서 추정한 영역의 신뢰도를 각각 저장한다. |
| 조립 | [assembleSourceParts](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-source-first.ts#L181-L215)는 후보 복사본에서 확정된 가시 픽셀만 원본으로 바꾼다. 과잉 면은 주로 경고한다. | 보존용 전체 후보와 실제 렌더용 레이어를 분리한다. 가시부의 0px 이식을 사용자에게 명시한다. |
| 검수 | [wholeReview](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L663-L723)는 공통 실패를 여러 파츠에 전파한다. [로컬 재조립](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L1016-L1041)은 비전 미실행 시 전체를 blocked로 기록한다. | 검수 미실행과 결함을 별도 상태로 만든다. 전체 승인 게이트와 수정할 파츠 추천을 분리한다. |

### 추가로 고칠 세 가지 계측 문제

1. **같은 좌표를 자기 자신과 비교한다.** CPU 경로에 `checkJoint(j,j,...)`가 있고, 통과하면 예상 좌표를 그대로 `jointPositions`에 기록한다. 알파 지지는 검사하지만 거리 항은 항상 0이다. 양쪽 모두 이 경로를 거치면 후속 거리 검사도 독립적인 실측이 아니다. `expected`, `observed`, `sourceOfObservation`을 분리하고, 관찰 불가능한 경우는 미측정 처리한다. 비전 경로에서 후보 관절을 받아 변환하는 경우와도 구별한다.
2. **다른 지표에 같은 이름이 붙는다.** [measureDecomposition](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/decomposition.ts#L383-L409)의 `assignedVisiblePixels`는 원본 가시 수에서 base를 뺀 값이다. ECO의 실제 소유권 지도와 다르다. `eco-seed` 로그의 `assignedPixels`도 박스 안 투영 수다. 원본 **확정**은 owner, **복사**는 실제 쓰기 출처, **일치**는 최종 재합성으로 각각 센다. [진단 모듈](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/diagnostics.ts)의 허용 필드와 테스트까지 함께 갱신한다.
3. **노출 검사에서 중요한 부위가 빠진다.** [ecoReviewVisuals](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L642-L661)는 앞머리·꼬리·손·소매에서 각각 첫 번째만 찾아 숨기거나 오른쪽으로 이동한다. 첨부 PSD의 역할을 대입하면 손은 0개, 소매는 1개만 검사된다. 이 크기에서 6px 이동은 256px 축소 시 약 1px다. 양 소매와 몸판을 각각 포함한 원본 크기 접합부 검사가 필요하다.

## 5. 권장 설계와 실제 구현 순서

### 5.1 동작 요청을 먼저 구조화한다

AI 대화와 리깅 버튼은 [DiveAgent](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/editor/DiveAgent.tsx#L449-L481)와 [ParallelDdayWorkshop](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/editor/ParallelDdayWorkshop.tsx#L14-L63)에서 같은 서버 계획을 사용하도록 만든다. 버튼의 기본값은 작은 반복 동작으로 두고, 명시적 요청은 부위·방향·범위·시간·횟수로 해석한다. 사용자가 선택한 ECO, SAMDAY, 엔진과 전송 승인 범위는 유지한다.

| 요청 | 최소한의 구조 | 추가 작업을 요청하는 조건 |
|---|---|---|
| 호흡과 머리카락 흔들림 | 몸판·고정 장식 그룹, 머리 그룹, 앞머리, 움직이는 천·꼬리 | 머리카락 아래 이마나 천 아래 몸판이 실제로 드러날 때 |
| 눈 깜빡임 | 얼굴 원본, 눈별 로컬 축과 눈꺼풀, 필요 시 닫힌 눈 슬롯 | 뜬 눈을 지울 때 피부가 비거나 감은 눈 선이 없을 때 |
| 캐릭터 오른손 인사 2회 | 해부학적 오른쪽 어깨→팔꿈치→손목과 손의 방향, 소매 구속 | 체인이 없거나 팔을 올렸을 때 겨드랑이·팔 뒤 몸판이 노출될 때 |
| 교차한 다리 이동 | 앞뒤 다리·치마·꼬리의 국소 깊이, 발 접지점 | 가림 순서가 바뀌거나 뒷다리 상단 절단면이 노출될 때 |

새 계획에는 안정적인 `partId`와 별개로 `motionGroupId`, `parentId`, `jointIds`, `screenSide`, `anatomicalSide`, `occludedBy`, 원본 양성·음성점, 경계 소유자를 둔다. 좌우는 모르면 unknown으로 둔다. 화면 왼쪽과 캐릭터 오른쪽이 일치하는 것은 정면 비반전 자세에 한정된다. 교차한 손은 어깨에서 연결을 따라간다.

가림 그래프는 앞→뒤, 본 그래프는 부모→자식이다. 없는 ID, 자기 참조, 순환을 별도로 진단한다. 교차가 실제로 존재하면 앞·뒤 그림 조각을 분리하고 같은 본에 묶는다. 정렬은 새 작업을 만들기 전에만 수행한다. 기존 `owner.bin`에 해당하는 지도와 슬롯은 배열 순번에 의존하므로 저장 작업의 순번을 바꾸면 안 된다. 이전 작업은 ID 대응표가 검증된 사본에서 변환한다.

### 5.2 원본 가시 지도부터 만드는 세 가지 경로

공통 입력은 승인 전경 `F`와 원화의 해시, 문맥 좌표다. 포스터의 흰 글자·분홍 외곽·고립점은 [전경 보정](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-foreground.ts) 전후 차이를 보여 주고 캐릭터 고유 장식과 구분한다. 승인한 전경은 재개 시 다시 추출하지 않는다. 투명 원본도 잔여 알파와 의도된 구멍을 점검한다.

| 실행 환경 | 처음 시도할 방법 | 위험과 대응 |
|---|---|---|
| 별도 엔진 없는 ECO | [Anchored](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/anchored.ts#L39-L80)의 원본 가시 윤곽 고정 방식과 기존 원본 기준점 요청을 결합한다. 원본 선을 따라 두 후보가 다투는 좁은 구역만 최적화한다. | 단색 의상에서 근거가 부족하면 한 그룹으로 함께 움직이거나 경계를 보류한다. 설치나 추가 AI 호출을 강제하지 않는다. |
| 로컬 SAM 사용 가능 | 원본 한 번 인코딩 후 여러 양성·음성점으로 후보를 얻는다. 눈·매듭 같은 작은 곳은 문맥을 포함한 국소 확대를 별도로 비교한다. | 최고 점수 한 장만 받으면 양 소매가 함께 잡혀도 대안을 잃는다. 마스크 간 충돌과 인접 파츠의 음성점 침범을 함께 평가한다. |
| 선택형 See-through | 머리·몸통·옷 등 큰 의미 구역과 상대 깊이를 얻어 [구역 안 재분절](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/see-through.ts)을 제한한다. | [현재 워커](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/scripts/segmentation-runtime/see-through-worker.py)는 알파·깊이를 힌트로 투영하며 RGB 차이도 점수에 반영한다. ECO 실험에는 RGB 항을 뺀 결과를 따로 비교한다. CUDA와 모델 설치 비용을 기본 경로에 더하지 않는다. |

구현할 때 주의할 점은 네 가지다.

- [DDAY 출력 스키마](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/structured-plan.ts#L35-L50)는 `samPoints`를 SAMDAY에서만 내보낸다. ECO의 `ddayTarget`이 그 필드를 파싱할 수 있어도 자동 계획에서 점이 생기지는 않는다. 양성·음성점을 기존 기준점 요청에 묶고 파서와 모의 응답을 같이 수정한다.
- [로컬 추론](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/scripts/segmentation-runtime/inference.mjs#L43-L116)은 한 요청 안에서 인코딩을 공유하지만 `selectMask`가 최고 점수 하나만 내보낸다. [서버](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/sam.ts#L103-L146)는 Z순으로 덮어쓰고, 한 파츠라도 배정 0이면 실패한다. ECO 실험용으로 **덮어쓰기 전** 상위 후보와 충돌 지도를 읽는 선택 인터페이스를 추가한다. 기존 API는 유지한다. 엔진이 한 장만 주면 그 한 장과 점 변경에 대한 안정성을 쓴다.
- [SAMDAY의 auditSamMask](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/samday.ts#L11-L47)는 양성점·음성점·다른 부위 보호 검사에 재사용한다. 박스 밖을 버리는 부분은 탐색 경계를 확장해 재확인한다. 가시 RGB를 갱신하는 `redrawVisible` 경로는 ECO의 원본 잠금 영역에 사용하지 않는다.
- [splitSemantic과 mergeHidden](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/decomposition.ts#L225-L360)의 원본 복사 및 숨은 곳 한정 쓰기는 재사용할 수 있다. 다만 여기서도 `repairAt`이 255만 허용하고 미배정은 base로 간다. ECO의 ID 255는 미배정이고, 이 모듈의 0은 잔여 영역이다. 명시적 변환기 없이 지도를 공유하면 안 된다. 원화 전체를 고정 배경으로 깔아 움직인 부위가 뒤에 남는 방식도 피한다.

### 5.3 원본 경계의 소유권을 결정하는 방법

**1차 구현은 확실한 내부, 경계 경쟁, 보류를 나눈다.** 픽셀마다 기본 소유자는 최대 하나다. 반투명 접합부는 별도의 혼합 기록을 둘 수 있다. 단순히 박스 안에 들어간다는 이유로 소유권을 부여하지 않는다.

1. 원본에서 역할별 양성점과 보호할 음성점을 잡는다. 인접 파츠와 겹치지 않고, 점을 조금 바꿔도 반복 선택되며, 원본 선 안쪽에 있는 영역부터 잠근다. 얇은 속눈썹이나 한 줄짜리 장식은 침식하면 사라지므로 선 중심과 양끝의 연결을 따로 보존한다.
2. 경쟁 영역을 연결 성분 단위로 잘라 해당 지점에 도달 가능한 2~3개 라벨과 보류 라벨만 남긴다. 두 라벨이면 최소 컷, 여러 라벨이면 작은 구역에서 반복 최적화를 비교한다. 원본 가시 윤곽에 대한 근거가 없으면 미배정으로 둔다.
3. 비용은 아래와 같이 구성한다. 원본 안에서의 색·선 변화는 경계 단서로만 쓴다. 생성색과 원본색의 차이는 삭제나 소유권 근거로 쓰지 않는다.

```text
E(L) = Σp D(p, Lp) + λ Σ(p,q) w(p,q) [Lp ≠ Lq]
D    = 마스크 불일치 + 보호점 침범 + 연결성 위반 + 가림 관계 위반
w    = 같은 원본 면 안에서는 크게, 분절선이 확인된 곳에서는 작게
```

4. 선화 자체를 반으로 쪼개지 않도록 선 양쪽의 색면과 끝점을 찾는다. 가리는 소매의 외곽선은 소매에, 몸판 주름과 벨트는 몸판에 귀속한다. 장식과 실제 분절선이 모호하면 무조건 강한 에지를 따라 자르지 않는다. 1·2순위 비용 차와 점 교란 시 결과 변화를 저장한다.
5. 선택 수정 때에는 해당 충돌 성분만 다시 푼다. 이웃이 침범되어야만 해결된다면 영향을 받는 ID와 면적을 알려 범위를 넓힌다. 선택 밖 원본·마스크·레이어 해시는 잠근다.

처음에는 한 장의 정답 마스크를 사람이 지정해 이 경로가 의미가 있는지 검증한다. 이를 배포판의 필수 수작업으로 만들지 않는다. 자동 마스크와 수동 정답의 차이는 분절 성능, 정답 마스크를 주고도 남는 차이는 조립·리깅 성능으로 나눌 수 있다.

### 5.4 정합과 숨은 면을 별도로 검증한다

| 부위 | 정합 근거 | 실패했을 때 |
|---|---|---|
| 눈·입·눈썹 | 얼굴 그룹과 눈꼬리·눈 중심의 상대 위치. 보이는 선은 원본 좌표 | 얼굴 그룹을 유지하고 표정 변형만 보류한다. 독립 RANSAC 통과를 요구하지 않는다. |
| 팔·다리·무늬 없는 피부 | 양쪽 윤곽의 법선 방향 거리, 폭 변화, 부모와 공유하는 접합면 | 한쪽만 맞는 후보를 배제한다. 축 방향 위치가 모호하면 자유도를 줄여 이동만 비교한다. |
| 몸판·소매·치마 | 같은 좌표계에서 공통 경계를 함께 정합하고 벨트·커프스·주름을 별도 검증 | 숨겨진 면을 포함한 전체 실루엣을 가시 원본에 억지로 맞추지 않는다. |
| 꼬리·무늬·소품 | 기존 특징점과 RANSAC에 부착부·끝점·로고의 독립 검증 추가 | 모양이 맞으면 원본 무늬를 유지한다. 길이·끝점이 클립에서 드러날 때만 보완한다. |

후보를 처음부터 변형하지 않고 원위치, 평행 이동, 유사 변환 순으로 비교한다. 원본에서 보이는 것으로 확인된 윤곽 구간만 거리 변환으로 채점하고, 가려진 경계에는 가중치를 주지 않는다. 최적화에 쓰지 않은 앵커의 오차와 접합 폭이 함께 개선될 때만 채택한다. 원본 픽셀은 한 번도 워프하지 않는다. 후보 변환은 누적 리샘플링 없이 최초 RGBA에서 한 번 적용한다.

**복원 영역을 정하는 기준은 움직일 때 새로 보이는 면이다.** 예비 리그로 대표 포즈를 만든 뒤 뒤쪽 파츠 i의 로컬 좌표에서 다음을 계산한다.

```text
Vᵢ       = 원본에서 확정한 가시 영역
Sᵢ       = 예상 전체 형태의 가설 (몸의 폭, 연결부, 후보, 가림 계획)
Rᵢ(t)    = Sᵢ 중 자세 t에서 앞 레이어에 가려지지 않는 영역을 로컬 좌표로 환산
필요 영역 = (모든 t의 Rᵢ(t) 합집합 − Vᵢ) + 접합부의 안전 여유
미복원량 = 필요 영역 중 검증된 숨은 면이 덮지 못한 면적
```

후보 알파만으로 Sᵢ를 만들면 애초에 그리지 않은 팔이나 옷이 평가에서도 사라진다. 부착점 양쪽의 폭과 윤곽 연장으로 만든 독립 가설을 함께 유지한다. 메시에서는 삼각형별 역매핑을 사용하고 뒤집힌 삼각형은 실패로 기록한다. 작은 단색 여백은 원본 내부의 색면과 선을 제한적으로 연장한다. 무늬·해부 구조가 필요할 때만 주변 원본과 허용 마스크를 묶어 시트로 생성한다. 새 동작이 기존 범위를 벗어나면 해당 면만 다시 평가한다.

첨부 뒷다리의 알파 32 이상 첫 행은 y=647이다. 위 12행의 유효 픽셀 374개는 모두 앞쪽 다른 층의 알파 128 이상에 가려져 있다. 정지 화면에서는 이 절단면의 자연스러움을 판단할 수 없다. 작은 호흡에서는 그대로 쓸 수 있는지 먼저 보고, 다리 교차를 풀 때 이 끝이 드러나는 프레임을 우선 검사한다.

### 5.5 알파는 원본 데이터와 화면상 기여도를 함께 본다

[현재 원본 품질 함수](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-source-first.ts#L216-L220)는 정확히 255인 분모가 0일 때 1을 돌려준다. [승인 검사](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L1116-L1129)는 소유권과 부분 알파 최대 오차도 검사하므로 이 값 하나로 자동 통과하는 구조는 아니다. 다음 변경을 함께 적용한다.

- **불투명 내부** — 확정한 원본 RGBA를 그대로 복사하고 복사 출처, 좌표, 바이트 일치를 검증한다. 분모 0은 `null`과 표본 수 0으로 API·스키마·화면·저장 형식까지 전파한다.
- **거의 불투명한 내부** — 예를 들어 250~254가 넓고 일관된 이웃을 이루는지 본다. [기존 3×3 내부 검사](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/alpha-normalize.ts)를 진단에 재사용하되 원본 알파를 255로 일괄 덮지 않는다. 뒤에 새 픽셀을 놓은 결과의 합성 오차를 다시 측정한다.
- **바깥 안티앨리어싱** — 승인 전경 RGBA를 유지한다. 흰색·검은색·원색 배경에서 외곽 색 번짐과 어두운 띠를 비교한다. 실루엣 밖 추가 면적과 내부 누락을 따로 센다.
- **겹친 반투명 천·가닥** — 합성된 원화의 색을 앞 레이어에 그대로 넣고 뒤를 또 그리면 뒷색이 중복될 수 있다. premultiplied 색에서 `C = C앞 + (1−α앞) C뒤`다. 한 장만으로 두 색과 알파를 유일하게 복원할 수 없다. 신뢰 가능한 뒤쪽 추정이 있으면 허용 색 범위와 재합성 오차를 검사한다. 근거가 약하면 함께 움직이는 묶음으로 유지하고 독립 움직임을 보류한다.

**저장 구조 제안** — 원본 전경, 가시 소유권과 보류 지도, 원시 시트, 정합 변환, 숨은 면 채택 마스크, 렌더 레이어를 분리한다. 원본 복사·국소 연장·생성·미확정의 출처를 기록한다. 미확정 후보는 초안에서 확인할 수 있게 두고 정상 승인본으로 자동 승격하지 않는다. 전체 후보를 지우지 않아야 새로운 클립에도 재활용할 수 있다.

## 6. PSD에서 리깅과 Web까지 원본을 유지하는 방법

### 6.1 PSD 재첨부 때 평가 대상과 관절이 바뀌지 않게 한다

**배경이 있는 입력에서 비교 기준이 달라질 수 있다.** [ECO의 source](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L67-L78)는 제거된 전경이 있으면 그것을 사용한다. 그러나 [PSD 승인](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L1126-L1129)은 원본 에셋 ID를 기록하고, [재첨부](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/decomposition.ts#L465-L480)는 선택 에셋을 다시 디코딩해 합성본과 비교한다. 원래 불투명 포스터를 계속 선택한 경우 배경까지 누락으로 잡힐 수 있다. 이 코드 경로의 위험과 첨부 사례에서 실제 그런 점수가 나왔는지는 구분해야 한다.

- 기존 `source`는 원본 동일성 검증용으로 유지한다. 별도 `foregroundHash`와 전경 변환·승인 상태를 기록한다. 같은 프로젝트에서는 로컬 전경을 검증해 재사용한다. 외부 PSD에서 전경을 찾지 못하면 원본 대비 QA를 미측정으로 표시하되 레이어 간 연결 검사는 계속한다.
- [PSD XMP](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/psd.ts#L10-L46)에는 버전이 명시된 작은 구조만 넣는다. 기존 `SemanticPart`의 부모·피벗·관절을 채우고, 공유 관절 ID와 양쪽 접합 구간, 좌우·부착 정보를 별도 확장 필드로 보관한다. 500,000자 인코딩 제한을 지키고 큰 지도·후보는 로컬에 보관한다. v1도 그대로 읽는다.
- 편집된 PSD는 레이어 ID·박스·내용 해시를 대조한다. 달라진 레이어의 관절 근거만 무효화한다. 외부 PSD나 근거가 없는 레이어에는 기존 AI 분석을 남긴다. 기존 `complete`와 검증 통과·사용자 경고 승인을 구분한다.
- 회귀 입력은 **완전히 불투명한 포스터 + 정확한 전경 + 동일 전경 레이어 PSD**로 만든다. 재첨부 전후에 같은 전경 해시·분모·가시 비교 결과가 나와야 한다. 배경 제외로 인해 원본 식별 검사가 약해지지 않는지도 확인한다.

### 6.2 관절을 점 하나와 박스 중심으로 처리하지 않는다

[현재 OpenBone 어댑터](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/openbone.ts#L120-L199)는 `joint ?? pivot`으로 본 위치를 만들고, 유연한 부위에는 보조 본과 자동 가중치를 적용한다. 소매도 유연한 부위라 기본 Idle에서 움직인다. 중앙 몸판이 소매에 포함되면 사용자가 큰 동작을 요청하기 전부터 가슴의 일부가 출렁일 수 있다.

1. 어깨·허리 등 부착선의 양 끝과 중심을 부모·자식 로컬 좌표에 기록한다. 보이는 경계는 실제 알파 단면에서 양쪽 끝과 폭을 측정하고, 가려진 관절은 추정 오차 범위를 둔다. 가장 가까운 불투명 픽셀로 일괄 이동하지 않는다.
2. 몸판·벨트는 몸통에 고정한다. 소매는 고정 부착부, 팔과 함께 가는 부분, 지연되는 끝부분의 가중치를 구분한다. 꼬리는 뿌리에서 끝까지 중심선을 따라 본을 나누고 끝으로 갈수록 위상 지연을 늘린다. 몸에 붙은 뿌리가 흔들리지 않게 한다.
3. 기본 자세와 양방향 작은 회전(실험 시작값 ±3°, ±8°), 계획한 동작의 극점에서 접합 양쪽의 월드 거리·연결 폭·빈 영역·무늬 중복·삼각형 뒤집힘을 측정한다. 연결 폭은 캐릭터마다 다르므로 원래 단면 폭 대비 변화율도 남긴다.
4. 정지 합성부터 틀리면 소유권·좌표를, 회전 때만 틀리면 부모·피벗·가중치를 먼저 수정한다. 뒤쪽 실제 그림이 비어 있을 때만 복원 단계로 돌려보낸다.

### 6.3 모션과 재생 검증

- **시간** — [에이전트](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/editor/DiveAgent.tsx#L486-L510)는 동명 클립 ID를 재사용하며 신규 생성 때만 요청 길이를 전달한다. 기본 React는 0.65초다. 기존 리액션과 의미·길이가 다른 2.5초 인사는 [별도 명명 클립](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/rig-clips.ts#L16-L32)으로 만들고 입력 트리거를 연결한다. 기존 클립 수정을 명시한 경우에만 시간축과 관련 키를 함께 조정한다.
- **실제 손 움직임** — [IK 베이킹](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/motion-plan.ts#L42-L120)은 직계 3본과 목표 시간을 검사한다. 그 전에 본 역할과 해부학적 방향을 확인한다. 2.5초 예시는 0~0.6초 팔 들기, 0.6~1.8초 손목 두 왕복, 나머지 복귀다. 중립→양→음→양→음→중립처럼 진폭을 넘은 극값 순서와 복귀를 확인한다. 손목 위치가 맞아도 손 방향이 고정되면 인사 실패다.
- **검수 샘플** — [현재 렌더 검수](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/motion-review.ts#L12-L65)는 최대 변 384px, 균일 9개와 추가 최대 6시점이다. CPU로 전체 키·중간 시각·가림 전환 직전과 직후를 검사하고 최대 오차 프레임의 관절을 원본 배율로 잘라 같은 비전 호출에 넣는다. 기존 A포즈 IK 최대 18.21px는 1536px 기준 경고선 3.072px를 초과한다. 도달 범위, 부모 변환, 보간 중 어디서 벌어지는지 시각·본 ID별로 남긴다.
- **Web** — [exportScene](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/storage.ts#L301-L355)이 쓰는 전용 폴더에서 `index.html`, `scene.js`, `runtime.js`, 리그 사용 시 `rig-textures.js`·`LICENSES.txt`를 확인한다. [단독 HTML과 WE 폴더의 차이](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/EXPORT.md#L36-L40)를 UI에 유지한다. 평가용 지도·원시 시트·PSD·인증정보는 내보내지 않는다.
- **실기** — [WebGL2와 Canvas2D 전환](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/openbone-runtime.ts#L44-L101)을 모두 검사한다. 정지 원본 대체가 켜져 있어도 화면은 멀쩡해 보이므로 실제 backend와 애니메이션 상태 변화를 확인한다. [WE 콜백](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/wallpaper-host.ts)에서 FPS 변경·일시정지·재개, 클릭 영역, 1080p·세로·울트라와이드·4K 잘림, 30/60fps에서 프레임 시간 p95와 텍스처 메모리를 기록한다. 오프라인으로 실행되는 공식 Wallpaper Engine 복사본까지 확인해야 배포 검증이 끝난다.

## 7. 시간과 비용을 지키는 실험 계획

과거 A포즈의 초기 363초 중 시트가 약 242초(67%), 기준점 분석이 82초(23%)였다. 소유권 계산은 약 0.92초였다. 계획 생성은 이 구간에 포함되지 않았다. 따라서 CPU로 국소 검증을 조금 더 하더라도 시트 한 묶음이나 긴 기준점 재질문을 피할 수 있는지를 먼저 실험한다. 병렬 2개일 때 시트 하나를 줄여도 전체 대기 시간이 그대로일 수 있다. 토큰 비용은 시간에서 환산하지 않는다.

### 7.1 현재 예산에서 수정 순서 바꾸기

[현재 예산 코드](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L130-L144)와 [시트 배치](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/packages/dday-source-first.ts#L34-L59)의 기본 최초 11시트, 자동 추가 2시트, 공용 비전 5회, 배경·수동 별도 예산을 유지한다. 공용 5회는 자동 계획 1, 원본 기준점 1, 대체 정합 최대 2, 최종 검수 1로 배분할 수 있다. 수동 계획에 이미 쓴 비용도 실험 총계에는 따로 기록한다.

| 발생한 문제 | 우선 조치 | 추가 생성 조건 |
|---|---|---|
| 원본 0px 또는 작은 부위 정합 보류 | 원본 마스크·그룹 앵커·겹침 근거 재계산 | 이것만으로 재생성하지 않는다. |
| 몸판 누락 | [저장된 단독 시트 회수](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/apps/server/parallel-dday.ts#L1042-L1066), 기존 변환과 여백 검사 | 실제 외곽 잘림, 빈 출력, 타 셀 혼입 등으로 원본 후보를 쓸 수 없을 때 |
| 소매가 몸판을 포함 | 공통 경계와 소유권을 먼저 재지정하고 부착을 재검사 | 수정 후 실제 모션에서 드러난 뒷면이 부족할 때 |
| 잘못된 팔·인사 시간·접지 | 방향·부모·목표·클립 수정 후 재렌더 | 새 손 모양 또는 없는 면이 꼭 필요할 때 |
| 전체 검수 경고 | 전역 경고, 근거 부족, 국소 결함, 미실행, 사용자 승인으로 나눠 표시 | 구체적인 대상·원인·바뀐 입력이 있을 때만 승인 예산 안에서 실행 |

불확실한 면적만 큰 순서 대신 **얼굴·손 등 시각적 중요도 × 실제 노출 시간 × 실패 면적 × 수정 성공 가능성**을 추가 비용과 함께 본다. 작은 눈의 우선순위가 긴 꼬리보다 무조건 낮아지지 않게 얼굴은 별도 필수 검사로 둔다. 중지·한도 초과·재시작 때 누적 사용량과 이미 완료한 후보를 유지한다.

### 7.2 가장 먼저 실행할 비교 실험

| 순서 | 고정하는 것 | 한 번에 바꾸는 것 | 판단 |
|---|---|---|---|
| A. 기준선 | 같은 원본·승인 전경·계획·기존 시트 | 현재 assembly v2를 다시 조립 | 원본 이식량, 보류 사유, 잘못된 가림을 공간별로 기록한다. |
| B. 정답 가시 지도 | A의 모든 생성 결과 | 얼굴·몸판·두 소매에만 수동 정답 마스크를 넣는다. | 이 단계가 크게 개선되면 분절에 투자한다. 여전히 갈라지면 레이어 조립과 알파부터 수정한다. |
| C. 자동 지도 | B의 기준선과 평가용 정답 | 엔진 없는 윤곽 방식, SAM 후보 방식, 선택형 See-through 보조를 각각 비교 | 정답 지도 대비 손실과 수동 개입 수를 측정한다. 정답은 입력 힌트와 별개로 관리한다. |
| D. 숨은 면 | 가장 좋은 C의 원본 지도 | 기존 전체 후보와 노출 영역만 채택한 결과를 비교 | 정지 오차와 움직일 때 빈 면적·중복이 같이 줄었는지 확인한다. |
| E. 리깅 | 같은 PSD 픽셀 | 기존 추론과 관절 전달·구속을 비교 | 눈 위치, 몸판 끌림, 어깨 이탈, 복귀 오차를 본다. |
| F. 실제 생성 | 선택한 조립·리깅 버전과 같은 호출 상한 | 기존 완성 시트와 필요한 면만 묶은 시트 | 품질, 실제 요청 수, 경과시간, 사용자 개입의 균형을 본다. |

A~E는 저장 자산과 로컬 계산을 우선한다. 실제 원본·시트가 없는 첨부 PSD만으로 A~D의 원본 대비 개선율을 발표할 수 없다. 지금은 부록의 자체 대조를 자동 회귀로 만들 수 있다. 추가 자료가 확보되면 원본·전경·계획·시트·변환·승인 PSD·본 문서·클립을 같은 작업 ID에 연결하고 공개 저장소에는 권리가 확인된 합성 fixture만 둔다.

첫 시험 세트는 이 포스터, 26파트 정면 A포즈, 교차한 다리와 고정 소품이 있는 앉은 자세, 반투명 천과 얇은 선이 많은 캐릭터로 구성한다. 합성 정답에는 알파 1/32/128/253/254/255, 잘못 붙은 로고, 가려진 부위, 누락된 앞층을 포함한다. 실생성은 승인된 예산에서 같은 모델·설정으로 조건당 3회가 권장된다. 중앙값과 범위, 최악 사례를 함께 기록하고 캐시 재조립과 실제 생성 실행을 분리한다.

### 7.3 출품 판단표

아래는 제안하는 평가 계약이다. 현재 제품의 달성 수치와 구별한다. 임계값은 별도 검증 그림으로 조정한다.

| 항목 | 측정 방법 | 권장 판정 |
|---|---|---|
| 원본 사용 | 직접 복사된 원본 픽셀 / 승인 전경의 가시 픽셀. 면적 비율과 알파 가중 비율 병기 | 확정 불투명 픽셀은 RGBA 100% 보존, 표본 0은 N/A. 전체 대비 미배정 비율과 얼굴·손의 개별 분모도 공개 |
| 의미 소유권 | 수동 정답 대비 파츠별 정밀도·재현율, 인접 두 라벨의 혼동 면적, 이름을 바꾼 음성 대조군 | 검증된 눈·입·몸판 기준선에 타 부위 소유가 없어야 한다. 불확실을 제외해 점수를 부풀리지 않는다. |
| 외곽·선화 | 전체 IoU와 파츠별 Boundary IoU, 양방향 경계거리 p95, 끊긴 선 길이 | 기존 전역 0.94·국소 0.88은 하한 경보로 유지한다. 1·2·4px 경계 띠와 눈·손 확대 비교를 별도로 통과한다. |
| 반투명·누출 | 원본 내부, 외곽, 겹침, 원본 바깥에서 premultiplied 오차의 평균·p95·최대와 위치 | 기존 최대 2 기준은 유지해 비교한다. 임계 초과는 확대해 원인 분류. 원본 알파 일괄 변경 금지 |
| 리그·모션 | 부착점 이탈 거리, 접합 폭, 노출 구멍의 면적×프레임, 잘못된 본·왕복 수·루프 경계 | 원치 않는 분리·복제·반대팔 동작 0건. 지정 횟수 충족, 기존 IK 허용치 이내, 실제 재생으로 확인 |
| 비용·배포 | 초기/자동/수동/배경 호출, 첫 결과까지 시간, 실제 조작 수, 재개·내보내기 | 재조립 외부 호출 0회, 미선택 레이어 해시 불변, 상한 준수, WE에서 대체 정지화면 없이 동작 |

수치와 함께 원본·현재·개선안을 같은 캔버스에 놓고 순서 표시를 숨겨 평가한다. 정지에서는 눈매·입·장식·비율이 같은 캐릭터로 읽히는지, 재생에서는 어느 부분이 별개 종이처럼 움직이는지와 최초 이상 프레임을 적는다. 정지와 재생 중 한쪽만 개선되면 출시 기본값을 바꾸지 않는다.

## 8. 권장 변경 묶음

1. **계측과 실패 재현** — `dday-source-first.ts`, `parallel-dday.ts`, `diagnostics.ts`, `ParallelDdayWorkshop.tsx`에서 분모·판정 근거·실제 복사 출처를 분리한다. 기존 후보를 쓰는 비교 화면에 가시 원본, 생성 숨은 면, 미배정, 과잉을 겹쳐 본다. 전경 기준 오류와 관절 자기 비교를 회귀로 만든다.
2. **가시 소유권 실험** — `structured-plan.ts`, `sam.ts`, `inference.mjs`에 선택 경로를 추가하고 별도 순수 함수로 원본 지도와 경쟁 경계를 계산한다. 기존 ECO v2 사본과 같은 시트로 A~C를 비교한다. [기존 단위 테스트](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/tests/dday-source-first.test.ts)의 후보 비파괴·선택 수정 잠금을 유지한다.
3. **노출과 조립** — 생성 후보와 실제 출력층을 분리하고, 숨기기·이동·회전 검사에서 선택된 면만 보완한다. [브라우저 회귀](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/tests/parallel-dday-browser.ts)에 중복 소매, 얇은 선, 실제처럼 거의 불투명한 레이어, 한쪽만 잘못된 무릎을 추가한다.
4. **PSD와 본 연결** — `dday.ts`, `psd.ts`, `decomposition.ts`, `dive.ts`, `openbone.ts`의 메타데이터와 좌표 변환을 연동한다. 정면·후면·반전·교차 자세에서 좌우를 검사한다. 기존 PSD와 새 PSD의 왕복, 관절 수정 후 무관 파츠 불변을 검증한다.
5. **동작과 Web** — `DiveAgent.tsx`, `rig-clips.ts`, `motion-plan.ts`, `motion-review.ts`에서 동명 클립 충돌과 동작 횟수를 검사한다. 프로젝트 저장·재개 후 실제 WE 전용 폴더까지 비교한다.

가장 작은 첫 실험은 **몸판과 양 소매 세 레이어만 원본 기준으로 다시 나누고, 나머지 13층은 잠근 채 동일한 동작을 비교하는 것**이다. 여기서도 중앙선이 움직인다면 이미지 생성 비용을 추가하기 전에 피벗·가중치·겹침을 조사한다. 이 실험이 통과한 뒤 눈과 입으로 확장하면 어느 변경이 결과를 개선했는지 추적할 수 있다.

---

## 부록 A. 참고 연구와 적용 범위

| 출처 | 이번 설계에 적용하는 부분 | 한계 |
|---|---|---|
| [Segment Anything](https://arxiv.org/abs/2304.02643), [HQ-SAM](https://arxiv.org/abs/2306.01567) | 점과 문맥을 달리한 후보 비교, 작은 선·복잡한 구조의 별도 평가 | 높은 마스크 점수가 특정 소매의 소유권을 보장하지 않는다. HQ-SAM은 비교 연구 후보이며 현 프로젝트에 설치된 것으로 가정하지 않았다. |
| [See-through 연구 및 공식 구현](https://github.com/shitagaki-lab/see-through), [프로젝트의 통합 범위](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/SEE-THROUGH.md) | 애니메이션 캐릭터의 의미 레이어와 가림 순서 추정. 큰 구역을 먼저 정하는 보조 경로 | 논문의 전체 레이어 복원과 현재 로컬 워커의 원본 소유권 투영은 기능 범위가 다르다. |
| [GrabCut](https://www.microsoft.com/en-us/research/publication/grabcut-interactive-foreground-extraction-using-iterated-graph-cuts/) | 확정 영역을 고정한 상태에서 애매한 경계만 최적화하는 원리 | 전경·배경 이진 문제를 여러 의상에 그대로 적용할 수 없어 라벨 경쟁과 보류를 추가했다. |
| [W3C Compositing and Blending Level 1](https://www.w3.org/TR/compositing-1/#simplealphacompositing) | source-over의 색 기여와 투과율, 배경별 재합성 검증 | 보이지 않던 표면의 정답은 합성식으로 알 수 없다. |
| [Boundary IoU](https://arxiv.org/abs/2103.16562) | 넓은 면적에 묻히는 경계 오차를 별도로 측정 | 두 레이어가 같은 부위를 중복 소유하는 문제는 의미 검사와 움직임으로 확인해야 한다. |
| [Bounded Biharmonic Weights](https://igl.ethz.ch/projects/bbw/) | 부착부를 고정하고 유연한 부위로 가중치를 매끄럽게 전달하는 비교 방법 | 초기에는 기존 OpenBone 가중치에 고정 조건부터 실험한다. 별도 솔버 도입 효과는 측정 전이다. |
| [Wallpaper Engine 공식 Web 레퍼런스](https://docs.wallpaperengine.io/web/ai-reference.md) | 로컬 파일, FPS, 일시정지, 배포 폴더 검수 | Chromium 모의 실행으로 실제 Windows 호환성을 확정할 수 없다. |

[병렬 DDAY](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/병렬DDAY.md)와 [경제형 DDAY](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/경제형DDAY.md)의 시트·예산, [ECO](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/ECO.md)의 완성 후보 보존, [SAMDAY](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/SAMDAY.md)의 원본 좌표와 마스크 재추론, [MotionPlan](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/MotionPlan.md)의 실제 렌더 검증을 조합한 제안이다. [제공자](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/PROVIDERS.md), [분절 엔진](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/segmentation-engines.md), [실행기](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/LAUNCHER.md), [테스트 환경](https://github.com/enversel/Wallpaperdive/blob/130f4ae18f50bf2abd722d6a95eb464f087b50b4/docs/TESTING.md)의 설치·전송·호환성 조건은 그대로 둔다. 새 외부 모델의 성능이나 비용 절감률을 실측한 결과는 없다.

## 부록 B. 실행한 검증과 재현 코드

- Node.js 24.22.3, Linux, 지정 SHA의 잠금 파일로 설치했다. `npm run build` 성공, `npm test` 총 117개 중 통과 116, 실패 0, Windows DOS 경로 전용 1개 생략.
- 모의 CLI 브라우저 시험에서 `parallel-dday-browser.ts --eco`, `--eco --eco-semantic`, `--eco --eco-candidate-recovery`, `samday-browser.ts`가 통과했다. 실제 생성 AI·로컬 분절 모델을 실행한 시험은 아니다.
- `tests/openbone-browser.ts` 원본은 관리형 Chromium의 `file://` 접근 차단(`ERR_BLOCKED_BY_ADMINISTRATOR`)으로 중단됐다. 테스트용 사본에서 로컬 HTTP로 같은 fixture를 제공하고 해당 origin만 외부 요청 집계에서 제외했다. WebGL2·Canvas2D 재생, 클릭 구역·복귀, 단독 HTML 로드가 통과했다. 원래 파일 실행, Windows Wallpaper Engine, 첨부 캐릭터의 실제 애니메이션은 미검증이다.
- 아래는 3장의 핵심 실측과 대조 실험을 재현한다. 저장소 루트에서 `npm ci` 후 코드를 `probe.mjs`로 저장해 `node --import tsx probe.mjs "/경로/dday_foreground-rigging.psd"`로 실행한다. 첨부 파일 형식에 맞춘 읽기 전용 연구 코드다. XMP에서 원본 ID를 읽어 파서를 호출하므로 원본 파일의 진위를 독립 검증하지는 않는다. `force`는 반증 실험에서만 쓰인다.

```js
import {readFileSync} from 'node:fs'
import {readLayeredPsd,writeLayeredPsd} from './apps/server/psd.ts'
import {compositeParts} from './packages/decomposition.ts'
import {extractCrop} from './packages/parallel-dday.ts'
import {registerFeatures} from './packages/dday-economy.ts'
import {assignSourceOwnership,assembleSourceParts,sourceQuality} from './packages/dday-source-first.ts'
const data=readFileSync(process.argv[2]), w=data.readUInt32BE(18), h=data.readUInt32BE(14)
const encoded=data.toString('latin1').match(/<wd:layerPlan>(.*?)<\/wd:layerPlan>/)[1]
const {source}=JSON.parse(Buffer.from(encoded,'base64').toString())
const read=b=>readLayeredPsd(b,w,h,source), {parts,plan}=read(data)
const flat=compositeParts(w,h,parts), rt=read(writeLayeredPsd(w,h,source,plan,parts))
console.log('same layers',rt.parts.filter((p,i)=>!Buffer.compare(p.rgba,parts[i].rgba)).length)
const tr=new Float64Array(w*h).fill(1), top=new Uint8Array(w*h), top32=top.slice(), count=top.slice()
const list=parts.toReversed().map((p,index)=>{
  const {id,rgba,box:b}=p,tile={id,index,crop:b,target:b},points=[]
  let area=0,vis=0
  for(let i=0;i<rgba.length/4;i++){
    const x=b.x+i%b.width,y=b.y+Math.floor(i/b.width),j=y*w+x,a=rgba[i*4+3]
    if(a) top[j] ||= index+1
    if(a>=32){area++; count[j]++; top32[j] ||= index+1}
    if(a*tr[j]>=32)vis++
    if(a>=128 && top[j]===index+1) points.push({x,y})
    tr[j]*=1-a/255
  }
  const self=registerFeatures(rgba,rgba,tile)
  const fit=registerFeatures(extractCrop(flat,w,b),rgba,tile)
  console.log(id,area,vis,self.matches,self.alignment.status,fit.matches,fit.alignment.status)
  const anchors=[.1,.5,.9].map(q=>points[Math.floor(q*points.length)]).filter(Boolean)
  return {tile,rgba,anchors,aligned:fit.alignment.status==='identity',semantic:true,visibleBox:b,fullBox:b}
})
console.log('union, multi, changed top',count.filter(Boolean).length,
  count.filter(c=>c>=2).length,top32.filter((v,i)=>v && top[i]!==v).length)
for(const force of [false,true]){
  const rows=list.map(p=>({...p,aligned:force||p.aligned}))
  const r=assignSourceOwnership(flat,w,h,rows)
  const out=assembleSourceParts(flat,w,h,rows,r.owner,r.uncertain)
  const after=compositeParts(w,h,parts.toReversed().map((p,i)=>({...p,rgba:out.get(i).rgba})))
  console.log({force,strong:[...r.seeds.values()].filter(v=>v.tier==='strong').length,
    assigned:r.assigned,unassigned:r.unassigned,...sourceQuality(flat,after)})
}
const at=(p,x,y)=>{
  const b=p.box,u=x-b.x,v=y-b.y
  return u<0||v<0||u>=b.width||v>=b.height?0:p.rgba[4*(v*b.width+u)+3]
}
const by=id=>parts.find(p=>p.id===id), body=by('bodice')
let hist=new Uint32Array(256)
for(const p of parts){
  const x=Math.floor(p.pivot[0]*w),y=Math.floor(p.pivot[1]*h)
  let d=Infinity
  for(let i=0;i<p.rgba.length/4;i++){
    const a=p.rgba[4*i+3],b=p.box
    hist[a]++
    if(a>=32)d=Math.min(d,Math.hypot(b.x+i%b.width-x,b.y+Math.floor(i/b.width)-y))
  }
  console.log('pivot',p.id,at(p,x,y),d.toFixed(1))
}
console.log('alpha 1,253,255',hist[1],hist[253],hist[255])
for(const omit of [[],['left_sleeve'],['right_sleeve'],['left_sleeve','right_sleeve'],
                    ['left_sleeve','right_sleeve','skirt']]){
  const front=parts.filter(p=>p.zOrder>body.zOrder&&!omit.includes(p.id))
  let n=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let a=at(body,x,y)
    if(a<32)continue
    for(const p of front)a*=1-at(p,x,y)/255
    if(a>=32)n++
  }
  console.log('omitted',omit,n)
}
for(const id of ['left_sleeve','right_sleeve','bodice']){
  console.log(id,'y=380',Array.from({length:17},(_,i)=>at(by(id),473+i,380)))
}
```

표의 눈 중심은 `eyes` 레이어에서 알파 32 이상인 픽셀을 상하좌우로 연결한 뒤 각 성분의 x·y 산술평균으로 계산했다. 가시 기여 수는 합성 색이 바뀐 픽셀 수와 다르다. 원화 충실도 실험에는 별도의 승인 전경이 필요하다.
