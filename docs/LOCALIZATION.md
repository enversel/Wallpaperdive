# Wallpaperdive 로컬라이징 계획 및 방향성

- 작성일: **2026-12-30 (KST)**
- 기준 버전: [v0.1.0 첫 공개판](https://github.com/enversel/Wallpaperdive/releases/tag/v0.1.0) (`a5ab72d`)
- 상태: **2027-01-02 소스 로컬라이징 프리뷰**. 이전 문서의 단계별 설계에 이어, Windows 실행기/설치기, 편집기 공통 UI, STR 작업실, 사용자 속성 및 WE 내장 패널/미디어 문구에 10개 언어 선택을 연결했다.
- 기존 공개 v0.1.0 설치 파일은 덮어쓰지 않는다. 설치·사용법 스크린샷과 출시 바이너리는 이전 한국어 버전일 수 있다.
- 언어 설정 파일은 앱 데이터 폴더의 `locale.json` (버전 1)이다. 최초 Windows 표시 언어를 선택하고 편집기 상단 🌐 및 실행기 언어 선택에서 변경한다. 편집 중 프로젝트의 이름, 픽셀, 레이어 ID, 애니메이션, 사용자 캡션, 미디어 메타데이터는 번역하지 않는다.
- 주요 현지화 대상과 테스트를 추가했다. 드물거나 동적인 기술 진단, 자유형 AI 응답과 일부 미이행 도움말은 원래 언어 또는 영어로 표시될 수 있다. 전체 원어민 검수와 실제 Wallpaper Engine 환경의 10개 UI 언어 실기 검증은 별도다.

## 1. 목표 및 언어 선정

Wallpaperdive의 사용법을 다른 언어 사용자도 접근할 수 있게 하고, 향후 UI를 번역하더라도 STR의 원본 좌표, WPDL/PSD, OpenBone 애니메이션, 승인·복원 흐름, 저장본 호환성에 영향을 주지 않는 구조를 만든다. UI 언어는 모델의 추론 언어나 프로젝트 데이터와 독립적이다.

Wallpaper Engine의 주 사용자층과 연관성이 높은 Steam의 2026년 11월 [하드웨어·소프트웨어 설문(Language)](https://store.steampowered.com/hwsurvey/Steam-Hardware-Software-Survey-Welcome-to-Steam)을 참고하여 다음 10개 로케일을 제안한다. 합계 약 **91.32%**는 해당 설문 응답 언어의 비중으로, Wallpaperdive 사용자의 실제 언어 또는 시장 점유율이 아니다. 변동 가능한 통계이며 실제 도입 시 재확인한다.

| 단계 | 언어 | 앱 locale | Wallpaper Engine locale | Steam 설문 비중 |
| --- | --- | --- | --- | ---: |
| 1 | 한국어 · 한국어 | `ko-KR` | `ko-kr` | 1.30% |
| 1 | 영어 · English | `en-US` | `en-us` | 39.50% |
| 1 | 중국어(간체) · 简体中文 | `zh-CN` | `zh-chs` | 21.90% |
| 1 | 일본어 · 日本語 | `ja-JP` | `ja-jp` | 2.27% |
| 2 | 러시아어 · Русский | `ru-RU` | `ru-ru` | 10.22% |
| 2 | 스페인어 · Español | `es-ES` | `es-es` | 4.68% |
| 2 | 포르투갈어(브라질) · Português (Brasil) | `pt-BR` | `pt-br` | 4.34% |
| 3 | 독일어 · Deutsch | `de-DE` | `de-de` | 2.89% |
| 3 | 프랑스어 · Français | `fr-FR` | `fr-fr` | 2.44% |
| 3 | 폴란드어 · Polski | `pl-PL` | `pl-pl` | 1.78% |

1단계는 기존 개발 언어와 이번 문서 대상 언어를 우선 검증한다. 2·3단계는 이후 실제 이용 및 번역 검수 여건에 따라 진행한다. 중남미 스페인어·유럽 포르투갈어는 이해 가능한 공통 표현으로 우선 대응하되, 현지화가 필요한 문구는 후속 분리 검토한다. 번체 중국어와 튀르키예어는 차기 후보이며, 이번 10개 로케일과 문서 제작 범위에는 포함하지 않는다.

## 2. 이번 작업의 완료 범위

| 언어 | README | 사용자 가이드 |
| --- | --- | --- |
| 한국어 | [README.md](../README.md) | [How to.md](../How%20to.md) |
| 영어 | [README.en.md](../README.en.md) | [how-to.en.md](how-to.en.md) |
| 중국어(간체) | [README.zh-CN.md](../README.zh-CN.md) | [how-to.zh-CN.md](how-to.zh-CN.md) |
| 일본어 | [README.ja.md](../README.ja.md) | [how-to.ja.md](how-to.ja.md) |

- 네 언어는 문서 상단 전환 링크로 연결한다. 각 README의 사용법 링크는 해당 언어로 연결한다.
- 현재 실행기 및 편집기 스크린샷은 한국어 UI 기준이다. 번역 문서에 실제 UI의 한국어 버튼명을 병기한다. 4개 언어 문서 제공은 UI 로컬라이징 완료를 뜻하지 않는다.
- 공식 GitHub 릴리즈·설치 파일·라이선스 링크, CLI 명령어, 모델명, 스크린샷·영상 URL, 작업 흐름의 단계와 한계 설명은 번역 중 변경하지 않는다.
- 한국어 사용자 가이드의 본문을 기준 원문으로 유지하고, 언어 전환 링크와 설치판 차이 안내만 추가한다. 다른 기술 문서는 아직 한국어 중심으로 운영한다.

## 3. 현재 구조 분석

v0.1.0의 실제 소스 확인을 기준으로 한 주요 번역 지점이다. 전수 추출 및 문자열 개수 산정은 구현 단계에서 진행한다.

| 영역 | 주요 소스 | 필요한 일 |
| --- | --- | --- |
| 브라우저 에디터 | `apps/editor/main.tsx`, `studio.ts`, `Inspector.tsx`, `Stage.tsx`, `Assistant.tsx`, `DiveAgent.tsx`, `Dive.tsx`, `UecoWorkshop.tsx`, `controls.tsx` | 탭, 버튼, 툴팁, 안내, 모달, 경고, 접근성 이름, 기본 표시명 추출 |
| 서버·진단 | `apps/server/index.ts`, `storage.ts`, `providers.ts`, `str.ts`, `str-repair.ts`, `rig-edit.ts`, `rig-diagnostics.ts`, `diagnostics.ts` | 사용자 표시 오류의 안정적인 코드·파라미터 분리, 기존 오류 메시지 호환 |
| Windows 실행기 | `launcher/main_windows.go`, `core.go`, `engines_windows.go`, `engines.go`, `start.bat` | Win32 UTF-16 제어 요소, 메뉴·상태·오류, 명령 프롬프트 메시지 번역 |
| Windows Setup | `installer/Wallpaperdive.iss`, `build.ps1` | Inno Setup 설치 화면/사용자 지정 메시지 번역, 데이터 보호 로직 불변. 6.7.1에 내장되지 않은 간체 중국어 언어 파일은 동일 버전의 upstream 태그에서 빌드 시에만 내려받아 SHA-256 검증 |
| 모델·분절 | `scripts/segmentation-engine.mjs`, `scripts/segmentation-runtime/` | 엔진 설명·용량·VRAM 표시와 진행 상태 번역, 원시 로그 및 다운로드 URL 유지 |
| 자연어 행동 | `packages/motion-intent.ts`, `facial-intent.ts`, `blink-request.ts`, `apps/server/dive-agent.ts` | 기존 한국어/영어 행동·표정 사전을 다언어 입력과 별도로 확장 |
| 내보내기 | `packages/properties.ts`, `wallpaper.ts`, `wallpaper-bone.ts`, `wallpaper-host.ts` | 기존 한국어/영어 속성 지원을 확장하되 독립 웹 재생 및 표준 속성 ID 유지 |

기존 `apps/editor/studio.ts`의 제공자 표시명과 탭의 한국어 기본값은 데이터·호환성 때문에 유지하며, 편집기 표시 단계에서 번역한다. `packages/motion-intent.ts`는 한국어/영어의 보수적 동작 힌트를 사용하고, `facial-intent.ts`에는 해당 두 언어의 표정 사전이 있다. `packages/properties.ts`의 `propertyGuide`는 이미 `ko-kr`, `en-us` 번역 객체를 생성하므로 이 방식을 유지·확장한다.

## 4. 공통 국제화(i18n) 설계

### 4.1 메시지 데이터 및 API

- 메시지 키는 영어 ASCII 식별자로 고정한다. 예: `str.review.unfilledPixels`, `launcher.update.available`, `rig.qa.ikGoalError`. 번역 문구 자체를 키로 사용하지 않는다.
- 공통 카탈로그는 `locales/{locale}.json`에 UTF-8로 저장한다. `en-US`를 전체 키가 갖춰진 기준 카탈로그 및 fallback으로 지정하며 `ko-KR`의 표현과 의미 역시 원 요청을 토대로 검수한다.
- TS에서는 키·인자 타입을 생성하거나 컴파일타임으로 검증하는 `t(key, params)` 함수를 사용한다. Go 실행기는 동일 카탈로그에서 생성된 복사본을 `go:embed`로 포함한다. 생성물과 원본 변경 여부를 CI로 확인한다. 외부 번역 API나 런타임 CDN에 의존하지 않는다.
- 복수형은 `Intl.PluralRules`, 수치·단위·날짜는 `Intl.NumberFormat`, `Intl.DateTimeFormat` 등으로 현지화한다. 러시아어·폴란드어처럼 복수형 분기가 많은 언어는 문장을 조각내지 않고 전체 문장 변형을 제공한다. 시간·픽셀·도수 등 내부 숫자와 단위는 변경하지 않는다.
- 서버의 사용자용 오류는 구조화한다. 예: `{ code: "STR_MASK_MISSING", messageKey: "str.review.unfilledPixels", params: { count: 9084 }, error: "..." }`. 이전 클라이언트용 `error`는 유지하고 신규 UI는 코드·인자로 표시한다. 민감정보는 반환하지 않는다. 알 수 없는 오류는 안전한 일반 오류를 표시한 뒤 로컬 로그에서 상세 내용을 확인한다.
- 로그는 고정 이벤트 코드, UTC 타임스탬프, 처리시간, 모델 버전, 픽셀·결과·승인 지표를 유지한다. 사용자에게 보여주는 요약만 번역하여 개발자와 사용자가 서로 다른 언어로 보고해도 동일한 원인을 찾을 수 있도록 한다. 번역 실패가 복원·리깅을 실패시키거나 정상 버튼을 잠그지 않도록 한다.

예시 카탈로그(구현 시 타입·키 포맷 확정):

```json
{
  "str.review.unfilledPixels": {
    "one": "Unrestored occluded area: {count} pixel",
    "other": "Unrestored occluded area: {count} pixels"
  },
  "str.review.continue": "Proceed anyway",
  "launcher.model.download": "Download model"
}
```

그 외 로케일도 같은 키와 파라미터를 쓴다. 실제 프로젝트에 지금 이 예시 파일을 배치하는 것은 아니다.

### 4.2 언어 선택과 저장

- 새 설치: Windows 표시 언어(`GetUserPreferredUILanguages` / `GetUserDefaultUILanguage`)와 웹 브라우저 `navigator.languages`를 같은 정규화 표로 매핑한다. 지원하지 않는 언어는 영어, 기존 사용자(설정 없음)는 현재 한국어 UI를 유지하는 migration을 검토한다.
- 편집기 설정 메뉴와 실행기의 언어 선택 드롭다운에는 언어 고유 명칭을 표시한다. 선택을 즉시 반영하거나 실행기 재시작이 필요하면 이유를 표시한다. 언어 변경은 모델 다운로드/서버 재설치 사유가 아니다.
- 앱 단위의 검증된 locale만 기존 로컬 데이터 위치의 별도 사용자 환경설정(예: `%LOCALAPPDATA%\Wallpaperdive\preferences.json`)에 원자적으로 저장한다. 프로젝트 파일이나 WPDL에 locale을 강제 삽입하지 않는다. 인증, API 키 및 모델 저장 설정은 건드리지 않는다. 서버 포트·새 브라우저에서도 공유 가능한 구조로 설계하되, 현재 사용자의 설정을 덮어쓰지 않는다.
- `ko`, `en`, `ja`, `zh-Hans` 및 OS 대소문자·지역 표기 차이를 매핑한다. `zh-Hant`는 간체로 강제 전환하지 않고 영어 또는 사용자가 고른 언어로 fallback한다.

### 4.3 번역하지 않는 데이터

- 레이어 ID, 본 ID·부모/자식 관계, `role`, `side`, `front_hair`, `upper_arm`, `EyeOpen`, `Idle`, 모션 op, JSON schema 및 enum, API 경로와 오류 코드.
- WPDL/PSD/OpenBone 파일 형식·값, 원본 픽셀 및 좌표, 레이어 순서, 파일명, 경로, 샘플 수·해상도·FPS, 모델 옵션(`BF16`, `NF4`, `group_offload`), CLI 명령과 제공자/모델 ID.
- 사용자가 직접 만든 레이어 이름, 프로젝트 제목, 캡션·문구, 프롬프트, 일러스트 속 텍스트, 원본 및 내보내기 에셋. 기본 제공 UI 라벨만 locale에 따라 보이며, 사용자 입력은 명시적 요청 없이는 번역하지 않는다.
- `left/right`의 의미나 화면 기준을 번역으로 뒤집지 않는다. 화면 좌우와 캐릭터 신체 좌우를 별도 용어로 정의하고, 추론·저장에는 같은 canonical enum을 사용한다.

## 5. 자연어 → 행동/표정의 다언어 확장 (UI 번역과 별도)

1. 기존 한국어/영어 의도 해석·검증을 회귀 기준으로 유지한다. 새 언어의 별칭 사전은 `intent/locales` 같은 별도 모듈에서 입력 언어에 관계없이 (목표, 방향, 횟수, 지속시간)을 기존 `MotionIntent`/`FacialIntent` 형식으로 매핑한다.
2. 원문을 보존하고 파싱용 복사본만 Unicode NFKC, 대소문자/공백 정규화한다. 중국어·일본어는 공백 기반 단어 경계 가정을 피하고, 스페인어/프랑스어/폴란드어 발음기호와 키보드 입력 변형, 러시아어 격변화를 검수한다.
3. 예: `3초마다 눈 깜빡이기` / `Blink every 3 seconds` / `每隔3秒眨一次眼` / `3秒ごとにまばたき` 는 동일한 양측 blink, 3초 간격 의도로 정규화하되, 실제 EyeOpen과 감은 눈 에셋이 검증된 리그에서만 적용한다. 단순 blink의 로컬 최적화 유지.
4. 표현이 애매하거나 부위가 없으면 기존 provider 기반 추론 및 검수 절차로 연결하고, 부족한 관절·레이어를 임의 생성하거나 손실된 이미지 파츠가 있는 것처럼 표시하지 않는다. 자연어 모델 응답은 선택 언어로 보여주되 계획은 검증 가능한 canonical JSON을 유지한다.
5. 새 언어를 사용하는 이유만으로 모델 호출을 늘리지 않는다. 기존 안전 승인, 선택 복원, 이미지 전송 동의, 실제 렌더·IK 검증, 사용자 품질 경고 무시 선택을 그대로 유지한다. 모든 자연어 명령이 지원된다고 홍보하지 않고 검증된 동작 범위를 표시한다.

## 6. Wallpaper Engine용 내보내기

기존 [Wallpaper Engine Web 번역 명세](https://docs.wallpaperengine.io/en/web/customization/localization.html)를 따른다. `packages/properties.ts`의 `localization` 및 `user_` 키를 확장하고 영문 fallback을 포함한다. Combo의 표시 라벨도 토큰으로 번역하되 `value`와 `wd_*` 속성 키는 그대로다. 스페인어·포르투갈어 지역별 별칭을 적용할 경우 기술 용어 차이는 검토한다.

표시 언어를 바꿔도 내보낸 월페이퍼가 온라인으로 번역을 요청하지 않도록 모든 필요한 리소스는 프로젝트 내부에 포함한다. `applyGeneralProperties`의 `language`는 월페이퍼 자체 제공 UI를 번역해야 할 경우에만 사용한다. 사용자 캡션·이미지·커스텀 파츠 이름은 자동 번역 대상이 아니다. 현재 설치판 전체 회귀 검증과 실제 Wallpaper Engine에서의 다언어 UI 실기 검증을 구분한다.

## 7. 단계별 작업 및 인수 기준

| 단계 | 작업 | 종료/통과 기준 |
| --- | --- | --- |
| 0 (이번) | README/사용법 4개 언어, 문서 링크 및 기술 계획 | 네 문서 쌍의 상호 링크가 열리고, 같은 버전·스크린샷·명령·다운로드·라이선스를 공유. 앱 변경 없음. |
| 1 | i18n 기반 구현, 기존 한국어 및 영어를 기준 검증 | 카탈로그 키·인자 일치, 기존 저장본 호환, locale 선택 저장, fallback·누락 키 테스트, 브라우저/실행기 정상. |
| 2 | 중국어·일본어 UI 및 행동/표정 사전 검토 | STR 전체 흐름, 설치 및 언어 전환, CJK 폰트·줄바꿈, 명령과 좌우 일치. |
| 3 | 러시아어·스페인어·브라질 포르투갈어 확장 | 전체 카탈로그와 복수형, 용어, Unicode 경로·문서 테스트. |
| 4 | 독일어·프랑스어·폴란드어 확장 | 긴 문장/버튼, 10개 locale의 주요 테스트와 원어민 검토. |
| 5 | Windows Setup, 런타임 문구, WE 속성 및 문서 최종 동기화 | 실제 Windows 설치/업데이트/제거, 10개 언어 기본 내보내기, 가능하면 WE 클라이언트 실기. |

### 테스트 설계

- **정적 검사:** 기본 카탈로그에 없는 키, 누락/잉여 키, 파라미터 불일치, 잘못된 plural, 빈 번역, 깨진 링크 검출. 핵심 안전 승인과 오류 문구는 모든 언어에서 100% 일치해야 정식 제공. 미검수 locale은 임시 숨김.
- **화면 검사:** Playwright locale 설정으로 탭·다중 모달·STR 진행, 스크롤, 변경 레이어 추가 복원/강제 진행, OpenBone 리깅, 눈 깜빡임 및 CLI 승인, 내보내기. 125/150/200% DPI, 좁은 창, 긴 독일어, CJK, 키보드/스크린리더 라벨 검증. 의사 로컬라이징으로 문장이 30~50% 길어져도 잘리지 않는지 점검.
- **데이터 및 동작 불변 테스트:** 같은 프로젝트를 한국어↔영어↔다른 locale로 변경 후 WPDL/PSD/리그 JSON 구조, 픽셀, 마스크, 순서와 본 좌표, 모션 결과, 외부 전송 승인 조건이 동일한지 비교. UI 문자열로 테스트가 분기하지 않도록 data-testid/안정적인 접근성 식별자를 사용하되 실제 표시 문구도 검사.
- **실행기/Setup:** 시작 메뉴, 독립 번들 Node/npm, UTF-16 및 비ASCII 경로, 모델 다운·중지·검증, 설치/업데이트·제거 시 사용자 데이터 보존, 현지 언어 경고, 실행 중 덮어쓰기 금지. GitHub Actions Windows 회귀 테스트 및 실제 PC 추가 확인.
- **AI 검증:** 기존 Korean/English tests를 그대로 통과; 좌우·부정문·동작 횟수·시간·보유 에셋/기존 Idle 보존 테스트. 실제 CLI 계정/모델 연결은 별도로 검증하고 비용 동의 이전에는 외부 호출 금지.
- **내보내기:** 각 locale로 `project.json`을 생성하여 공식 언어 코드·영문 fallback·property key를 비교. 오프라인 HTML의 픽셀 배치, 애니메이션, 하트 반응이 변경되지 않는지 테스트.
- **정식 출시 조건:** 문서와 앱 지원 언어 목록을 분리하고, 원어민 또는 해당 언어 검수에서 치명적 오역(삭제/승인/과금/좌우/추가 복원)이 없음을 확인한다. 신규 locale별 실패와 수정 내역을 기록한다.

## 8. 번역 스타일/기여 정책

| 용어 | English | 简体中文 | 日本語 |
| --- | --- | --- | --- |
| 실행기 | Launcher | 启动器 | ランチャー |
| 분절 | Segmentation | 分割 | パーツ分割 |
| 복원 | Restoration | 修复 / 还原 | 復元 |
| 가려진 영역 | Occluded area | 遮挡区域 | 隠れた領域 |
| 레이어 나누기 | Split layer | 拆分图层 | レイヤー分割 |
| 리깅 | Rigging | 绑定 | リギング |
| 본 / 관절 | Bone / Joint | 骨骼 / 关节 | ボーン / 関節 |
| 업스케일 | Upscaling | 超分辨率放大 | アップスケール |
| 원본 좌표 | Original canvas coordinates | 原始画布坐标 | 元画像の座標 |
| 사용자가 미복원 상태로 진행 | Proceed anyway | 仍然继续 | このまま続行 |

용어는 1개 의미에 1개 우선 표현을 정하고 문맥에 따라 검수한다. 인식 제품명(OpenBone, Wallpaperdive, See-through 등)과 실제 한국어 UI의 병기 원칙을 유지한다. 번역 PR은 원본 기준 커밋·locale·영향 키·화면 증빙을 제공하며 기능 변경과 분리한다. 오픈소스 번역의 라이선스는 기존 MIT 소스와 일치하도록 유지한다. 민감한 사용자 로그나 원본 이미지는 번역 검수 자료로 공개하지 않는다.

## 참고

- [Steam Hardware & Software Survey (2026년 11월, 확인일 2026-12-30)](https://store.steampowered.com/hwsurvey/Steam-Hardware-Software-Survey-Welcome-to-Steam)
- [Wallpaper Engine Web 사용자 속성 번역 공식 가이드](https://docs.wallpaperengine.io/en/web/customization/localization.html)
- [Wallpaper Engine Web property listener 공식 명세](https://docs.wallpaperengine.io/en/web/api/propertylistener.html)
- [STR 제작 가이드](STR.md), [AI 제공자 설정](PROVIDERS.md), [내보내기](EXPORT.md), [실행기](LAUNCHER.md)
