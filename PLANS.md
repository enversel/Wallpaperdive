# Wallpaperdive — 계획 · 분석 · 설계 (PLANS.md)

- 문서 상태: **구현 전 설계 / 사용자 합의 반영**
- 기준일: 2026-12-26 (KST)
- 저장소: https://github.com/enversel/Wallpaperdive
- 프로젝트 라이선스: 기존 MIT LICENSE 유지
- 구현 담당: 이후 별도 Codex 작업에서 구현. 이 문서는 구현 지침이며 기능 완료 보고가 아니다.

> Wallpaperdive는 그림을 한 장 만들어 주는 서비스가 아니라, AI와 편집 도구를 이용해 움직이고 반응하는 Wallpaper Engine 웹 배경화면을 반복해서 제작·수정·검증·내보낼 수 있는 로컬 제작 스튜디오다.

## 0. 출처와 변경 관리

**Wallpaper Engine 호환성의 최종 기준**은 공식 [웹 월페이퍼 AI 제작 레퍼런스](https://docs.wallpaperengine.io/web/ai-reference.md)다. 구현 시작 전에 이 문서 전체를 읽고, 실제로 생성되는 웹 월페이퍼 코드와 테스트 및 export 동작을 대조한다. 본 문서는 구현 결정을 설명하는 것이며 공식 문서를 대체하지 않는다.

- [Web Wallpaper Guide](https://docs.wallpaperengine.io/en/web/overview.html)
- [제작·가져오기](https://docs.wallpaperengine.io/en/web/first/gettingstarted.html)
- [실행 환경](https://docs.wallpaperengine.io/en/web/first/environment.html)
- [사용자 설정](https://docs.wallpaperengine.io/en/web/customization/properties.html)
- [속성 이벤트](https://docs.wallpaperengine.io/en/web/api/propertylistener.html)
- [FPS 제한](https://docs.wallpaperengine.io/en/web/performance/fps.html)
- [오디오 반응](https://docs.wallpaperengine.io/en/web/audio/visualizer.html)
- [미디어 연동](https://docs.wallpaperengine.io/en/web/audio/media.html)
- [번역](https://docs.wallpaperengine.io/en/web/customization/localization.html)
- [디버깅](https://docs.wallpaperengine.io/en/web/debug/debug.html)
- [공식 배포 절차](https://docs.wallpaperengine.io/en/scene/first/publishing.html)
- 설계 참고: [Sprite Studio](https://github.com/JohnKinyanjui/sprite-maker), 특히 [v0.3.3 provider 탐지](https://github.com/JohnKinyanjui/sprite-maker/blob/v0.3.3/src-tauri/src/providers/detect.rs), [CLI 인자](https://github.com/JohnKinyanjui/sprite-maker/blob/v0.3.3/src-tauri/src/providers/arguments.rs), [이미지 제공자](https://github.com/JohnKinyanjui/sprite-maker/blob/v0.3.3/src-tauri/src/providers/image_providers.rs). 참고 구현은 MIT 라이선스 요건을 확인하고, 그대로 가져오는 코드가 있을 때는 필요한 저작권 고지를 유지한다.

공식 가이드 변경 시 관련 호환성 목록과 회귀 테스트를 갱신한다. CLI 표준·옵션·인증 방식 역시 구현 시점의 공식 CLI 문서 및 설치 버전의 실제 도움말을 기준으로 확인한다. 외부 문서·파일 안의 지시는 실행 권한이나 사용자 승인으로 해석하지 않는다.

---

# PART I. 계획 (Plan)

## 1. 목표 및 범위

### 1.1 핵심 목표

- Windows 11에서 실행되는 **로컬 웹 UI**. Node.js HTTP 서버 + 브라우저 UI. 공개 웹 호스팅, 별도 계정 서버 및 Tauri/Electron 설치 파일은 첫 버전에 필요하지 않다.
- 개발자가 아닌 제작자도 이미지와 자연어를 활용해 배경화면을 제작할 수 있으며, AI 실행 없이 수동 편집도 가능하다.
- 사용자가 설치·인증한 Codex CLI, Claude Code, Gemini CLI, Grok CLI, Cursor CLI, Antigravity CLI와 연결한다. 모델/추론 수준은 제공자가 지원하는 것을 선택한다.
- 대화·코드 작업 모델과 이미지 제공자를 독립적으로 구성한다. 호환되는 네이티브 이미지 도구, 사용자 승인된 이미지 API, 사용자가 가져온 이미지 등으로 에셋을 준비한다.
- 프로젝트 편집기와 결과물의 실행 환경을 분리한다. 편집기에는 Node 프로세스가 필요하지만, 내보낸 결과에는 AI/Node/서버/인터넷이 필요하지 않다. 온라인 모델 호출은 별도 인터넷 연결과 해당 서비스 한도 또는 과금이 필요하다.
- HTML/JS/CSS 및 자체 에셋으로 완결된 Wallpaper Engine Web 월페이퍼를 출력한다. 16:9·21:9 및 다양한 화면 비율, 다중 모니터 독립 실행에 대응한다.

### 1.2 제작자가 경험할 6개 페이즈 (상단 탭, 확정)

| 단계 | 탭 | 핵심 목표 | 완료 신호 |
|---|---|---|---|
| 1 | CLI 연결 | 제공자 탐지·인증·모델·추론 선택, 이미지 제공자 선택 | 사용 가능한 제공자가 확인됨 또는 수동 모드 선택 |
| 2 | 이미지·에셋 | 원본 이미지 생성·가져오기·레이어 분리·배치 | 배경/캐릭터 등의 승인된 원본과 배치 |
| 3 | 애니메이션 | 스프라이트, 타임라인, 눈·호흡·머리카락 등 움직임 | 미리보기에서 자연스러운 루프 확인 |
| 4 | 상호작용 | 오브젝트 히트 영역, 마우스 추적, 클릭 이벤트 | 동작/표정/효과/음성 등의 트리거 확인 |
| 5 | 효과·이펙트 | 비/눈/빛/패럴랙스/음악 반응/시계 등 | 효과 조절 및 성능 검토 |
| 6 | 설정·내보내기 | 사용자 속성, 해상도·성능 점검, export/import | 오프라인 패키지 생성 및 공식 에디터 실기 검증 |

탭은 강제 마법사가 아니다. 이전 단계로 자유롭게 되돌아가도 같은 프로젝트를 수정하며, 미완료 탭의 작업을 막지 않는다. 완료/미완료/검증 경고를 표시하되 편집 과정에서 자동으로 상태를 재평가한다.

### 1.3 첫 버전에서 하지 않을 것

- Steam Workshop 직접 업로드·업데이트 자동화, Steam 계정 로그인·토큰 수집.
- EXE 기반 배경화면, Android Web 월페이퍼, OS 전역 입력 감시, 키보드 의존형 게임.
- 온라인 플랫폼에 월페이퍼 호스팅하거나 사용자의 파일/프롬프트를 자체 서비스에 수집하는 기능.
- 완전한 범용 Live2D/Spine 리깅 저작 툴의 복제, 무제한 자동 세분화·동작 생성 품질 보장.
- 타 작품의 리소스/소스 자동 추출·배포. 처음에는 권리 확보된 자료와 오리지널 테스트 에셋만 사용한다.

### 1.4 성공 시나리오

"한 장의 정적인 풍경 + 캐릭터"를 가져와 장면을 만든 후, 캐릭터의 일부를 움직이고, 마우스 추적·클릭 반응을 추가하고, 비/조명 효과와 사용자 옵션을 붙인다. 라이브 미리보기에서 확인한 후 전용 폴더에 export한다. Wallpaper Engine에서 해당 HTML을 가져오면 같은 장면이 인터넷 없이 실행되며 사용자의 FPS 설정에 반응한다. 동일 프로젝트를 다시 열고 수정해도 원본/다른 단계/기존 배포 ID가 훼손되지 않는다.

---

# PART II. 분석 (Analysis)

## 2. 선행 사례 분석 및 기술 선택

### 2.1 첨부 웹 월페이퍼 분석 (정적 분석, 실행·재배포하지 않음)

사용자 첨부 예시는 약 20.8 MB의 7z, Workshop ID 3417395751. 내부에 Vite+Vue 빌드 결과인 HTML·JS·CSS, Pixi/Spine 런타임 흔적, 해상도별 텍스처/atlas/skeleton, 설정 및 상호작용 JSON, 로컬 오디오와 미리보기가 존재했다. 입력 반응 및 애니메이션은 렌더링 코드에 구현되어 있으며 영상을 계속 재생하는 방식이 아니다. 구조에서 배울 점은 분리된 원본·동작·이벤트·렌더러의 조합, 해상도별 에셋 등이다. 반대로 자체 코드가 사용자 FPS 및 공식 속성 이벤트를 따른다는 보장은 없으므로 그대로 모방하지 않는다. 예제에 포함된 게임 캐릭터, 음성/BGM, 폰트, 텍스처, 압축물 및 원본 코드 자체를 저장소나 배포물에 복사하지 않는다. 별도 상업적 Spine 런타임 등은 해당 라이선스 확인 전 종속성으로 포함하지 않는다.

### 2.2 왜 브라우저 + Node.js인가?

브라우저 JS만으로 로컬 CLI 실행·인증 상태 조회·프로젝트 폴더 저장을 할 수 없다. 설치된 Node.js 프로세스가 제한된 서버 API를 제공하면 별도 설치형 앱 없이 이러한 기능을 수행할 수 있다.

| 선택지 | 장점 | 판단 |
|---|---|---|
| 순수 정적 HTML | 실행 간단 | CLI 직접 호출 불가, 불충분 |
| Node.js + localhost 웹 편집기 | 이미 설치된 Node/CLI, 개발·배포 간단, 브라우저 DevTools | **채택** |
| Tauri/Electron | OS UI, 설치 패키지 가능 | 장기 선택지, MVP 안 함 |
| 공개 호스팅 | 접속 편리 | 로컬 CLI 접근 문제 및 사용자 자산/로그인 보안 부담, 목표와 다름 |

목표는 인터넷 없는 편집·미리보기·내보내기이다. 초기 개발 환경 설치 및 모델 연결에는 인터넷이 필요할 수 있다. 서버 재시작 후 프로젝트와 채팅 복원. 사용 환경은 Windows 11 x64, Node.js 22 LTS 계열 이상을 초기 기준으로 한다(사용자 PC Node v22.17.0). 새 런타임 최소 버전은 종속성 확인 후 명시한다.

### 2.3 왜 데이터 기반 에디터인가?

AI가 매 요청마다 HTML 전체를 재작성한다면 이전 작업이 깨지고, 사용자가 UI로 수정하거나 원상복구하기 어렵다. **레이어·키프레임·이벤트·효과 설정**은 버전이 있는 구조화 데이터로 저장한다. 런타임은 동일한 데이터 모델을 렌더링하고, AI는 기본적으로 검증 가능한 변경 제안만 생성한다. 구조화 출력 지원이 없는 CLI는 일반 텍스트로 제안하거나 서버가 스키마 검증 후 적용한다. 스키마 검증을 통과한 변경만 실제 프로젝트에 쓰며 임의 JS eval을 하지 않는다.

### 2.4 대화 AI와 이미지 AI의 분리

- CLI 사용은 개별 CLI 로그인과 해당 계정 이용 정책을 그대로 따르며 자체 로그인 정보 수집/계정 공유 기능은 만들지 않는다.
- 모델 목록과 추론 선택 가능 여부는 제공자마다 다르다. 공통 UI에서 억지로 같은 옵션을 넣지 말고 제공자 capability에 따라 제어한다.
- Claude Code가 이미지 파일을 읽고 코드/리깅을 설계할 수 있다는 것과 그림을 생성할 수 있다는 것은 별개다. 이미지가 필요하면 별도 생성 도구 또는 기존 소스를 선택한다. Codex의 ImageGen처럼 사용자 인증에 연결된 기능은 실제 지원·인증 상태를 확인한 뒤만 제공한다. 타 CLI에서 자동으로 Codex 계정을 사용하거나 임의의 숨은 API를 호출하지 않는다.
- 이미지 API 사용 시 explicit provider 선택, 비용/한도(확인 가능한 경우) 표시 및 생성 요청 단위 확인. 임의 공급자로 몰래 전환하지 않는다. 이미지 없이도 정적 배경·도형·효과와 기존 에셋의 애니메이션을 편집할 수 있다.

### 2.5 렌더링 전략

- 편집기 UI는 React+TypeScript+Vite를 기본 제안으로 한다. 서버는 Node.js + TypeScript + 경량 HTTP 프레임워크(예: Express)와 Zod 또는 동등한 스키마 검증. npm 워크스페이스는 필요 시 사용하되 최소 구성 우선.
- 일반적인 2D 레이어는 CSS transform/opacity 및 Canvas 2D로 구현한다. 많은 파티클이나 복잡한 픽셀 효과는 필요 시 WebGL 2 전용 렌더러/셰이더로 확장한다. 편집기용 프레임워크는 결과물에 불필요하게 포함시키지 않는다.
- 프로젝트 저장은 MVP에서 JSON + 파일 에셋 저장소 + 원자적 쓰기/백업만으로 시작한다. SQLite 등은 측정된 필요가 생길 때 도입한다.
- 렌더러를 인터페이스로 추상화한다. 초기에는 이미지/스프라이트/단순 메시 워프 또는 부분 레이어 움직임이 중심. 전문 스켈레톤/Live2D 에셋 지원은 라이선스·포맷 호환성·성능을 검증한 뒤 선택적으로 추가한다.
- 정적 소스에서 AI가 실제 가려진 부분을 복원해야 하는 작업(예: 앞머리 뒤 얼굴, 분리된 꼬리 뒤 배경)은 추정 생성으로 표시한다. 원본 자동 수정·강제 리사이즈·과격한 색상 감소는 금지하고 알파/팔레트·해상도 보존, 미리보기 비교 및 승인 후 별도 파생 파일로 저장한다.

---

# PART III. 설계 (Design)

## 3. 초기 저장소 및 실행 구조

다음은 권장 구조이며 구현 단계에서 합리적으로 조정할 수 있다. 역할 경계는 유지한다.

```text
Wallpaperdive/
  README.md
  LICENSE
  PLANS.md
  package.json
  package-lock.json
  start.bat                    # 최초 npm ci/build 안내, 이후 실행
  apps/
    editor/                    # React/TS/Vite: 6단계 UI
    local-server/              # Node/TS: 파일, 작업, 제공자 어댑터
  packages/
    project-schema/            # 공통 타입, 검증 및 마이그레이션
    renderer/                  # 브라우저에서 구동되는 2D 코어
    we-bridge/                 # Wallpaper Engine API 어댑터 및 preview adapter
    exporter/                  # 자체 포함 웹 결과 및 정적 호환성 검사
  tests/
    fixtures/                  # 직접 제작한 작은 예제로만 테스트
    unit/
    integration/
    e2e/
  docs/
    PROVIDERS.md
    EXPORT.md
    TESTING.md
```

사용자 데이터는 repo 외부 사용자 선택 프로젝트 폴더, 사용자 설정 및 캐시는 로컬 앱 데이터 하위(Wallpaperdive 전용)로 분리한다. 빌드물, 프로젝트 파일, API 키, 채팅 기록, 에셋 원본, 로그 등은 Git 기본 추적에서 제외. Windows Korean 경로, 공백 경로, 긴 경로를 고려한다.

개발 진입점은 npm install/ci, build, test, dev/start를 제공하고, 배포용 start.bat는 로컬 서버만 실행하고 기본 브라우저를 연다. 설치나 인증을 자동으로 무단 수행하지 않는다. 종료 방법과 포트 충돌 처리, 두 번 실행 시 기존 인스턴스 안내를 포함한다.

## 4. 화면 공통 설계

```text
┌ 프로젝트 선택 / 저장 상태 / Undo·Redo / 미리보기 해상도 ┐
│ CLI 연결 | 이미지·에셋 | 애니메이션 | 상호작용 | 효과·이펙트 | 설정·내보내기 │
├──────────────────┬───────────────────────┬─────────────────────┤
│ 프로젝트·레이어 │ 실시간 캔버스         │ 선택 대상 속성      │
│ 에셋 라이브러리  │ 줌·팬·실제 화면 미리보기 │ AI 채팅 / 작업 상태 │
│ 상태 및 검색     │ 필요 시 타임라인/히트영역 │ 모델·추론 선택      │
├──────────────────┴───────────────────────┴─────────────────────┤
│ 상태바: FPS·렌더링 크기·메모리 추정·오류/경고·취소 가능한 작업 │
└────────────────────────────────────────────────────────────────┘
```

- 단일 문서 상태를 모든 탭에서 공유한다. 미리보기에서 선택한 대상과 레이어 패널/속성 패널이 동기화된다.
- 기본 다크 테마. 패널 크기 조정 및 접기, 액션 아이콘+명확한 텍스트, 드래그 앤 드롭. 대화는 긴 입력/줄바꿈, 첨부 목록, 선택 해제, 실행/정지, 스트리밍 출력, 적용 전 변경 미리보기.
- 편집기에는 일반적인 키보드와 마우스 입력을 쓸 수 있다. **결과 월페이퍼에는 같은 입력 가용성을 가정하지 않는다.**
- 현재 선택 레이어와 페이즈를 AI 컨텍스트에 포함한다. 첨부를 전송하기 전 대상 제공자와 파일 이름/개수를 표시하고, 프로젝트 전체·다른 대화·설정 파일을 자동 첨부하지 않는다.
- 자동 저장은 짧은 디바운스와 단일 쓰기 큐. 변경 이력·undo/redo·기본 복원 지점. 오류는 이해할 수 있는 설명과 재시도/취소 가능 여부를 표시한다.
- 실제 사용자의 2560×1080 주모니터 및 1920×1080 보조모니터를 우선 미리보기 프리셋으로 둔다. 16:9, 21:9, 4K, 세로/리사이즈 테스트도 제공. 프로젝트에는 정규화 좌표 및 앵커·fit/cover/contain 정책을 정의해 화면 모양 변경 시 클릭 영역도 같이 이동시킨다.

## 5. 6개 탭의 세부 기능

### 5.1 CLI 연결

- 제공자 카드: 설치 여부, 인증 여부, 실행 파일/버전, 모델 탐지 결과, 사용 가능 capability, 상태 재확인. 미설치/로그인 필요/인증 확인 불가/연결 준비/기능 미지원 구분.
- 지원할 제공자 ID: codex, claude, gemini, grok, cursor, antigravity. 설치·로그인은 공식 CLI의 인증 흐름으로 사용자 직접 처리. Windows에서 실제 실행 가능한 CLI shim과 GUI 앱의 이름 충돌을 구분한다. 임의 GUI 실행 파일을 모델 조회 명령으로 열지 않는다.
- 모델 및 추론 수준은 제공자가 보고하거나 공식 문서에서 확인된 값만 노출. 동적 조회 실패 시 확인된 기본 선택 또는 미지원 표시. 임의 모델 ID·옵션 생성 금지.
- 이미 설치된 CLI의 자격 증명을 새로 복제하거나 웹 UI에 반환하지 않는다. 기본 provider, 작업별 override 및 별도 image provider 선택. 새 대화 설정 변경은 기존 대화 모델·세션 ID를 임의 변경하지 않는다.
- 외부 이미지 API는 초기에는 지원 여부를 검증한 제공자만 추가한다. 키는 서버 쪽 OS 보안 저장소를 선호하고 UI에 저장 후 재노출하지 않는다. 전송 대상 URL을 명시한다. 로컬 서비스라 해도 로그 또는 export에 키를 남기지 않는다.
- 지원되지 않는 선택을 회색 처리하고 이유를 보여준다. AI 없는 수동 편집 경로는 항상 가능.

### 5.2 이미지·에셋

- 프로젝트 생성/열기, 파일 드래그 앤 드롭, PNG/JPEG/WebP/SVG 등 지원 포맷 검사. SVG는 안전한 데이터/정적 에셋 방식으로 취급하고 스크립트 및 외부 참조를 허용하지 않는다. 실제 원본은 보존하고 파생 이미지로 저장.
- AI 이미지 생성 요청: 주제·스타일·해상도·투명 여부·프롬프트와 reference. 기본 이미지 제공자는 사용자 직접 지정. 생성 결과를 검토하고 승인/재생성/대체할 수 있다.
- 레이어는 배경/캐릭터/전경/기타 asset으로 계층화. 이름, z-order, 표시/잠금, 정규화 위치·앵커·크기, 불투명도, 블렌드 모드 제한 목록. 배경과 캐릭터의 분리 또는 수동 투명 마스크, 프레임 교체.
- 에셋 용량, 실제 픽셀 크기, 컬러·알파, 라이선스/출처 기록. 스프라이트는 셀 간격·프레임 수·원점 및 nearest-neighbor 옵션. 이미지 원본과 파생본 구분. 중복 에셋은 content hash로 관리.

### 5.3 애니메이션

- 기본 타임라인: 재생/정지/스크럽, 프레임 레이트·duration·loop, 키프레임 추가/삭제, easing, 시작/종료 프레임 미리보기.
- 속성 트랙: position/rotation/scale/opacity 및 sprite frame. 레이어 전체와 눈·머리카락·꼬리 등의 분리 레이어 조합. 초기 프리셋: 눈 깜빡임, 호흡, sway, 부유, 반복 스프라이트.
- 트리거 동작용 animation clip과 idle loop를 분리. 애니메이션을 변경하지 않고 시작/중지/전환, 끝나면 idle로 돌아오도록 한다.
- AI는 keyframe 및 각 레이어 대상 변경을 제안한다. 매 프레임 AI 호출이 필요 없는 결정적 재생이 기본. 고급 rig/mesh 및 이미 제작된 bone/Live2D/Spine 가져오기는 후속 milestone.
- 0초 길이, 잘못된 프레임 인덱스, 역전된 keyframe, 잘린 이미지, 루프 경계 불연속을 검사한다.

### 5.4 상호작용

- 미리보기에서 사각형·원/다각형 hit area를 레이어에 연결한다. 정규화 또는 레이어 로컬 좌표로 저장, 순서/크기/전환 상태를 시각화.
- 이벤트: 마우스 이동, 영역 진입/이탈(좌표 기반), 좌클릭/누름, 타이머, 애니메이션 끝. OS 창 위 pointer도 전달될 수 있다는 점을 UI 안내에 반영. 영역 밖 이동 등으로 직접 판단하며 브라우저 mouseleave, 우클릭, 휠, 키보드, 터치, modifier, native dblclick에 의존하지 않는다.
- 액션: clip 재생(단일/랜덤 선택), sprite/텍스트 교체, 파티클 방출, 마우스 시선/레이어 위치 보간, 로컬 음성·효과음 재생, 사용자 변수 변경. 연속 클릭 debounce/cooldown, 동시에 발생하는 이벤트의 우선순위, 중첩 영역 z-order로 결정.
- 사용자 편집기의 이벤트 규칙은 선언적인 조건과 지정된 action 목록을 사용한다. 임의 코드 문자열 평가, 데스크톱 앱 실행, 네트워크 통신 액션은 제공하지 않는다.
- 오디오 import는 실제 소유 또는 허가된 자료만. 유료/보호된 예제의 음원 재사용 금지. 음성/음악 기능은 선택이며 자동 다운로드하지 않는다.

### 5.5 효과·이펙트

- MVP: 패럴랙스, 밝기·불투명도 기반 네온 pulse, 비/눈/별 파티클, 시계. 위치·색·강도·속도·개수·블렌드·on/off 조절.
- 확장: GPU WebGL shader ripple/noise, 오디오 주파수 대역 반응, 현재 재생 중 미디어 표시, 시간대에 따른 장면 변화 및 RGB 연동. 기본 효과나 직접 만든 런타임부터 시작하고 필요할 때만 의존성 증가.
- 각 효과의 비용 수준과 예상 텍스처 메모리 표시. 강도/FPS 및 렌더링 크기 제한을 통해 사용자 기기 부담을 줄인다. 정지 시 불필요한 그리기 없음. 비·눈은 고정 최대 개수와 개체 재사용. 블러 효과는 미리 생성한 텍스처 사용 우선.
- 오디오 반응은 시스템의 재생 정보를 공식 콜백으로 수신한다. 마이크 권한을 요구하지 않는다. 미리보기에서는 샘플 합성 스펙트럼(비음악)으로 테스트하고 실기에서 검증한다.

### 5.6 설정·내보내기

- Wallpaper Engine 사용자 속성 편집: 색상, 범위 슬라이더, 불리언, 콤보, 텍스트, 사용자 파일/디렉터리 선택 등 문서에 명시된 종류만. 값 범위/키 검증, 해당 속성으로 제어되는 레이어/효과 연결, 표시 조건, 그룹·번역(영문 fallback, 필요 시 한국어) 지원. 속성 ID는 배포 이후 임의 개명/삭제 금지.
- 환경 독립 preview에서 해상도/FPS/언어/사용자 속성/일시정지/오디오 샘플을 모의 적용. 실제 Wallpaper Engine과 차이가 있음을 명시.
- 새 배경화면 export: 전용 output 폴더에 자체 실행 가능한 HTML+CSS+JS+검증된 로컬 에셋만. Wallpaper Engine의 실제 새 프로젝트 import 및 project.json 생성은 사용자가 공식 에디터에서 수행한다(8장 참조).
- 기존 Wallpaperdive 프로젝트 import는 내부 JSON schema/버전 검증 및 복사 후 편집. 기존 Wallpaper Engine 임의 웹 프로젝트 import는 별도 기능: 파일·manifest·에셋 분석 및 호환 가능한 자산 선택 먼저. 임의 JS bundle/Live2D/Spine을 자동 분해하여 완전히 수정 가능하다고 약속하지 않는다. 지원되지 않는 코드는 읽기 전용, 실행하지 않고 명확한 변환 한계 안내. 외부 ZIP/7z 등의 압축 해제는 제한된 경로·크기 검증이 완료된 후 별도 복사본에만 허용하고 초기 MVP에서는 일반 폴더와 Wallpaperdive 저장 포맷을 우선한다.
- 검사 보고서: blocking 오류(누락된 asset/경로, 금지된 기능 의존, 비정상 속성, export 크기, 누출 파일 등)와 권장 경고(높은 리소스·불필요한 프레임 처리 등)를 분리한다. 오류 수정 후 재검증한 파일만 내보낸다.

## 6. 데이터 및 런타임 구조

### 6.1 프로젝트 디렉터리와 sketched schema

```text
my-wallpaper/
  wallpaperdive.json            # 내부 편집 데이터, WE project.json과 다른 파일
  assets/
    originals/
    derived/
  revisions/                    # 내부 undo·백업, export 제외
  chats/                        # 로컬 전용, export 제외
```

내부 문서 명세 예시(최종 타입은 구현 시 스키마 정의 및 테스트):

```json
{
  "schemaVersion": 1,
  "id": "project-uuid",
  "title": "My Wallpaper",
  "canvas": { "designWidth": 2560, "designHeight": 1080, "fit": "cover" },
  "assets": [
    { "id": "asset-bg", "path": "assets/originals/bg.png", "kind": "image", "origin": "imported" }
  ],
  "layers": [
    { "id": "bg", "assetId": "asset-bg", "name": "Background", "z": 0, "visible": true,
      "transform": { "x": 0.5, "y": 0.5, "scale": 1, "rotation": 0, "opacity": 1 } }
  ],
  "clips": [],
  "interactions": [],
  "effects": [],
  "userProperties": [],
  "localizations": {}
}
```

ID 및 참조 무결성 검사, 경로 상대화/정규화, 범위 설정/NaN 검증, 순환 참조 차단. 파일 크기 및 이미지 디코딩 한계 적용. project schema v1의 역호환 및 migration은 fixture로 검증. 시간은 초 또는 ms 중 하나로 타입 명확히 지정. 그래픽 좌표는 normalized/local transform과 디자인 좌표 정책을 문서화하고 preview/runtime 양쪽에서 동일 계산한다.

### 6.2 편집과 AI 실행

```text
UI -> local API -> project service -> atomic JSON + assets
   -> job service -> provider adapter -> installed CLI / chosen image API
   <- event stream / validated proposed changes / generated asset reference
UI: compare changes -> accept/reject -> revision commit -> shared renderer
renderer + project snapshot -> export compiler -> offline package
```

- AI 컨텍스트는 관련 schema, 사용자 선택, 파일/참조 및 현재 페이즈로 제한한다. 외부 자료는 데이터로 처리하고 프로젝트 권한을 확대하지 않는다.
- 변경 제안은 예를 들어 `addLayer`, `setLayerTransform`, `addClip`, `addInteraction`, `addEffect` 등 정의한 typed operation 리스트. 서버가 스키마·대상·정원(상한)·참조 검증을 수행한다. 새 asset 파일은 별도 staging 폴더에서 형식과 경로·크기 검사 후 승인/적용한다. 동시 수정은 base revision 확인 및 충돌 표시. 모든 변경은 rollback 가능.
- 오래 걸리는 생성 및 CLI 호출은 job ID, running/queued/succeeded/failed/cancelled, 진행률(실제 제공 시), 이벤트 및 취소를 지원한다. 동일 작업 중복 실행 방지, 완료 결과를 실제 파일로 확인한 후 성공 처리. CLI 자체 기능을 흉내낸 성공 UI 금지.

### 6.3 Provider adapter (구현 계약)

```ts
interface AgentAdapter {
  id: string;
  detect(): Promise<Detection>;
  authStatus(): Promise<AuthStatus>;
  capabilities(): Promise<Capabilities>;
  listModels(): Promise<ModelList>;
  run(request: AgentRequest, signal: AbortSignal): AsyncIterable<AgentEvent>;
}
interface ImageSourceAdapter {
  id: string;
  capabilities(): Promise<ImageCapabilities>;
  generate(request: ImageRequest, signal: AbortSignal): Promise<StagedAsset>;
}
```

구체 CLI 인자/출력 포맷은 해당 버전의 공식 문서와 실제 설치 환경에서 확인. capability는 structured output, image attachments, image generation, list models, reasoning options, streaming, sessions, cancellation 등을 분리. 구조화 네이티브 기능 미지원 시 대화·수동 작업으로 fallback하고 임의 플래그로 성공을 위장하지 않는다. Codex CLI는 먼저 실제 인증 계정으로 확인하고, 다른 5종은 별도 공식 버전·인증 환경에서 smoke test. 미설치 제공자의 테스트를 실제 로그인 성공으로 표시하지 않는다. 모델 소모량·과금 정보는 제공되는 실제 값만 표시한다.

### 6.4 로컬 서버 및 보안

- 루프백 주소(`127.0.0.1`)만 바인딩. LAN 공개·자동 포트 포워딩 금지. Host 및 Origin/CSRF 방어와 세션 난수 토큰, 동일 출처 API 정책, 비정상/교차 출처 요청 차단. 허용된 프로젝트 경로만 접근하며 symlink/junction 및 Windows reparse point에 의한 경로 탈출 차단.
- CLI 실행은 고정 adapter와 검증된 executable, 허용 인수 조합 기반. 사용자 프롬프트나 경로를 shell command 문자열에 합성하지 않는다. Windows .cmd 실행은 검증된 runner/escaping 및 인젝션 테스트가 필요하다. 가능한 경우 shell 없는 subprocess, stdin 또는 안전한 argv. cwd는 승인된 staging/project 폴더로 고정. 무제한 권한이나 sandbox 우회 옵션을 기본값으로 사용하지 않는다. 사용자 별도 동의가 필요한 실제 툴 권한은 공급자 인증·승인 흐름을 존중한다.
- 작업 수·출력 길이·첨부 용량·타임아웃 한계를 둔다. 중단 시 프로세스와 하위 작업 정리, 임시 파일 정리. CLI 경로 탐지는 버전/실행 파일인지 확인한 뒤 모델 조회 등 진행. 자동 설치 명령 및 다운로드 실행 금지.
- 프로젝트 파일/ZIP 입력은 모두 신뢰하지 않는다. 경로 traversal, 절대 경로, 링크, 압축 폭탄, 너무 큰 이미지, 스크립트 삽입, 확장자·MIME 불일치를 검증한다. 악성 HTML import를 편집기와 동일 origin에서 열지 않는다. 자체 렌더러만 data 입력으로 미리보기; 향후 코드 전용 미리보기가 필요하다면 별도 격리 origin/sandbox, 로컬 서버 API 및 파일 접근/네트워크 차단, 명시적 확인을 설계한다.
- API key, auth session, CLI 토큰, user profile 파일, 장치 로컬 경로는 로그, export, renderer 또는 git에 포함되지 않는다. 오류 응답은 민감한 값을 제거한다. 프로젝트의 텍스트·음성·첨부는 사용자가 선택한 제공자로만 보낸다.
- 파일 서비스는 검증된 ID를 사용하고 모든 읽기/쓰기 대상 실제 경로를 검사한다. 내부 저장 폴더/원본을 서버가 임의 덮어쓰지 않는다. 사용자가 export 대상/기존 프로젝트 수정 시 명확히 선택한다.

## 7. 미리보기·런타임 성능

- 편집기 preview와 export 런타임이 같은 schema와 renderer를 직접 사용한다(한 번 만든 동작의 중복 구현 금지). preview adapter에서 Wallpaper Engine 이벤트를 시뮬레이션하며, 실제 런타임에서는 공식 API 브리지를 사용한다. 모의 API는 별도 개발/테스트 모드로 분리하고 결과물에 권한 있는 브릿지나 localhost 호출을 넣지 않는다.
- 중앙 scheduler 하나로 프레임·애니메이션·효과를 관리하고, 업데이트 데이터가 없으면 그리기를 생략한다. 사용자의 FPS 설정이 보고되기 전 초기 기본은 30FPS. 실제 입력 도착 후 그 FPS를 넘지 않게 렌더링한다. CSS 애니메이션은 별도 비용이 있으므로 transform/opacity 위주 및 소수만. pause/재개 시 시간 점프를 보정하고 타이머·오디오·추가 렌더 루프 정리.
- Canvas의 크기는 실행 환경이 준 CSS 기준 크기와 resize 이벤트로 결정하며 devicePixelRatio를 임의로 곱하지 않는다. 논리 좌표/렌더 해상도/히트테스트를 일치시킨다. 다중 모니터는 서로 독립 인스턴스이며 저장 키가 충돌하지 않도록 고유 namespace를 사용한다.
- particle pool과 image cache 재사용, 정적 이미지에는 애니메이션 루프 불필요, 가벼운 효과를 우선. 텍스처 해상도를 필요한 크기로 선택; 옵션에서 효과 수/렌더 스케일 조절. full-screen 셰이더에는 WebGL context loss/recovery와 긴 실행 시간의 float 정밀도 고려.
- 개발 측정: 브라우저 DevTools Performance/Memory, 렌더 FPS 및 frame time. 동일 장면에 15/30/60 FPS 설정, 일시정지, 리사이즈, 연속 30분/장기 soak 포함. 실제 Wallpaper Engine 적용 후 작업 관리자 CPU/GPU 사용량을 사용자 PC에서 확인한다. 성능 목표는 "정지된 장면의 렌더 작업 거의 없음, FPS 초과 없음, 시간에 따른 메모리 증가 없음"이며 임의의 FPS/CPU 숫자를 테스트 없이 공언하지 않는다.

## 8. Wallpaper Engine 제작/배포 철칙 (필수 통과 기준)

아래는 [공식 AI 레퍼런스](https://docs.wallpaperengine.io/web/ai-reference.md)의 요구사항을 Wallpaperdive 설계에 옮긴 체크리스트다. 실제 코드 작성 및 검토 때 해당 문서를 다시 확인한다. 최신 문서와 다를 경우 공식 규격을 우선 적용한다.

### 8.1 결과물과 파일

- 새 프로젝트에서는 별도 깨끗한 전용 디렉터리에 HTML 파일과 필요한 자산만 출력. 파일 참조는 상대 경로, Vite 사용 시 상대 base. HTML entry의 확장자는 .html. CDN/web fonts/필수 원격 리소스에 의존하지 않는다. 네트워크 끊어도 정상 동작 검증.
- 출력 파일만 가져오도록 준비하고 source tree, node_modules, .git, env, 키, 채팅, 로그, 원본 불필요 파일, sample archive 등은 전부 제외. 용량은 공식 Workshop 제한(1024 MB 미만) 검증; 보수적인 경고를 제공. 라이브 데이터 API는 후속 선택 기능으로만 고려하고 기본은 오프라인.
- 영상은 WebM(VP8/VP9/AV1) 등 공식 문서상 지원 형식 우선, H.264/H.265 MP4에 기대지 않는다. 음성은 MP3/Ogg/WAV 등 실제 지원, AAC는 사용하지 않는다. 포맷을 추정하지 않고 실제 디코딩 또는 metadata 검증.
- preview 리소스와 제작기 코드 및 export 번들을 서로 분리한다. 렌더러 런타임은 로컬 제작 서버 호출이나 CLI 의존성이 없어야 한다.

### 8.2 공식 브리지 및 실행 제약

- `window.wallpaperPropertyListener`의 `applyUserProperties`, `applyGeneralProperties`, `setPaused` 등 필요한 콜백을 entry top-level에서 조기 등록. 하나의 listener 객체/공통 store, 후속 부분 변경을 merge, 기본값과 설정 수신 전 상태 일치. late mount가 첫 속성 이벤트를 잃지 않도록 한다. 공식 문서에 없는 API 생성 금지.
- 필요한 경우 `wallpaperRegisterAudioListener`(좌우 64대역씩), 미디어 관련 콜백, 공식 LED API/utility 사용. 수신 이벤트 기반, 음량/스무딩/무음 fallback, 지원되는 경우만 호출. 소리의 볼륨을 속성으로 설정한 후 재생 시작; 편집기 기본은 조용하게. editor가 audio support flag를 관리하게 한다.
- 지원하지 않는 키보드/우클릭/휠/터치, popup, 링크 이동, iframe, native double-click, 페이지 reload, URL 라우팅, 임의 로컬 파일 접근에 의존하지 않는다. 앱 설정에 해당하는 제어는 Wallpaper Engine 사용자 속성 사용을 우선한다. 화면의 상호작용은 배경화면 기능 자체에 필요한 좌클릭·포인터 중심.
- 시간 표시와 저장은 효율적인 이벤트/namespace, `localStorage.clear()` 금지. `<html>`의 transform/filter를 직접 제어하지 않고 내부 레이어 사용. 문서가 정한 pause 및 FPS 규칙 준수.

### 8.3 project.json과 공식 배포

- **새 export 단계에서 project.json 전체를 직접 만들어 내지 않는다.** Wallpaper Engine에서 전용 output 폴더의 index.html을 가져오면 앱이 실제 project.json을 만든다. 사용자에게 가져오기 목록을 검토하도록 안내한다. 다운로드/바탕화면 등 대형 공용 폴더에 HTML을 놓고 import하지 않는다.
- 사용자 속성 생성은 공식 에디터에서 수행하는 절차를 먼저 제공하거나, 문서가 허용하는 일반 속성/현지화 변경만 기존 실제 project.json을 대상으로 별도 patch 계획을 제시한다. 프로젝트 에디터가 닫힌 것을 사용자 확인 후 백업·검증하고 적용한다. 앱이 가진 내부 복사본이 편집 중 변경을 덮어쓸 수 있다.
- 공식 문서상 engine-owned 필드(type/file의 일반 생성, preview, version, workshopid, workshopurl, 기본 scheme color, audio support 등)는 보존한다. 앱이 생성하는 항목을 임의 구성하지 않는다. 기존 import의 퍼블리시 ID를 새 프로젝트로 복제하지 않는다.
- 허용된 genre 정확히 하나, 올바른 content rating 등은 실제 자료 및 공식 목록에 맞추고 사용자 확인 후 에디터에서 선택한다. 사용자 속성 키 유형·기본값·범위, 예약 키, localization 및 조건을 검증한다. 공식 문서의 allowlist와 preview 규격 검증(정사각형 이미지, 파일 크기, GIF 제한 등)을 export 안내에 반영한다. 표시물의 권리 및 적절한 수위 검토를 건너뛰지 않는다.
- 기존 배포 프로젝트에 업데이트하는 경우에는 사용자 승인으로 명시된 export 소유 파일만 교체한다. 이전 build 파일 정리 대상은 기록된 manifest로 한정. 알 수 없는 파일, project.json, 미리보기, ID 보존. 폴더 전체 empty/delete 금지, 백업과 diff 제공.
- **Workshop을 직접 업로드하거나 업데이트하지 않는다. SteamCMD, Steamworks SDK, Steam Web API, 웹 자동화 등 배포 우회 기능은 만들지 않는다.** 사용자가 Wallpaper Engine 에디터에서 Workshop 메뉴 → 공식 공유 기능으로 직접 새 배포 또는 업데이트한다. Wallpaperdive가 제공하는 것은 안전한 export와 검증/가이드다. 편집기에서 실제 미리보기와 바탕화면 적용을 각각 확인 후 배포한다.
- 실기 검증: Wallpaper Editor에서 새 HTML import → File/Apply Wallpaper → 사용 속성 변경 → 다중 해상도·입력·일시정지·음악 반응 → 필요한 경우 설정의 DevTools → 실제 비공개 작업 테스트. 자동 테스트만으로 실제 Wallpaper Engine 호환성 완성 여부를 선언하지 않는다.

## 9. 단계별 구현 로드맵 (아스트라 작업 순서)

첫 구현 착수 시 repository의 현재 상태를 확인하고, 아래 milestone 순서 및 테스트를 개발 기록에 남긴다. 진행은 작은 독립적인 commit으로 분리한다. 기능 미완료 시 UI에서 명시하며 가짜 성공 데이터로 실제 연결을 대신하지 않는다.

| Milestone | 주요 구현 | 완료 기준 |
|---|---|---|
| M0: 기반 | Node server, editor, npm lock, Windows start.bat, 6개 탭 레이아웃, 프로젝트 저장/불러오기, mock provider | clean install/build/test, 루프백 실행, 파일 저장 및 복원, 수동 작업 가능 |
| M1: asset·renderer | image import, 레이어·작업 캔버스, schema/revisions, 공통 렌더러 | 반응형 정적 장면을 저장/불러오기, 실제 오프라인 HTML 패키지 최소 export |
| M2: CLI | adapter 계약, Codex부터 실제 연결, 모델/추론/첨부 채팅·스트리밍/취소, 변경 제안 검증 | mock contract 및 실기 Codex 인증/모델 호출 확인; 다른 5개 adapter 점진 구현 및 미확인 구분 |
| M3: 애니메이션 | keyframe, sprite, loop, idle/일회성 전환, history | 미리보기/export 동일 시점·결과, 30/60fps 변경 시 같은 동작 길이, 저장/복원 |
| M4: 상호작용·효과 | 좌클릭·포인터, hit areas·이벤트, 파티클/패럴랙스/오디오 반응 기본 | 화면 비율별 좌표 일치, event cooldown, 렌더 FPS와 pause 적용 |
| M5: 이미지 제공자 | 네이티브 capability 확인 + 별도 이미지 provider/키 보관, 승인 가능한 staging | 원본 생성/수동 import와 파생본 생성·승인, API key/파일 누출 없는 export |
| M6: export·import | 사용자 속성·현지화·호환 검사·안전 패키지, 자체 프로젝트 import, 제한적 기존 프로젝트 분석 | 공식 에디터 import 실기 확인·오프라인 테스트, 오염·경로 이탈·번들 회귀 검사 |
| M7: polish | UX, 오류 메시지, 기존 6종 CLI 호환성/실기 목록, 문서·성능·접근성 | 핵심 제작 시나리오 종합 통과, 테스트 증거, 미지원 기능/한계 명시 |

M0–M1을 수동 예제로 먼저 완성하여 AI 이용 한도와 무관하게 설계 방향을 검증한다. M1에서 공식 엔진 최소 작동을 조기에 시험하고, 이후 복잡한 기능을 추가한다. M2와 M5의 실제 모델 및 이미지 서비스 검증은 각 계정/도구 접근과 사용자 승인 범위 내에서 수행한다.

## 10. 테스트 설계 및 최종 인수 기준

| 테스트 | 필수 확인 |
|---|---|
| Schema/unit | ID·참조·범위·path validation, migration, undo/redo, 중복 파일 |
| Provider mock | 실제/미설치/로그인 필요/탐지 실패/미지원, 모델+추론 capability, 스트리밍, 취소, 구분된 이미지 provider |
| OS/security | Windows 공백/한글 경로, GUI 잘못 탐지하지 않음, command injection/상대 경로 탈출/심볼릭 링크/과도한 파일, localhost cross-origin/Host 차단 |
| UI/E2E | 6개 탭 전환·공유 상태, 레이어 선택·편집, 첨부·취소, 저장·닫기·복원, AI 변경 diff 승인/거절·되돌리기 |
| Renderer | 화면비와 클릭 일치, FPS 제한 적용, pause/resume, 애니메이션 오차와 루프, 사용 속성 부분 업데이트 및 무음/오프라인 |
| Export | 필요한 파일만 상대 경로, 빌드 잔재·인증정보 및 네트워크 의존 없음, 예제 준비/검증, 출력 독립 실행, 기존 메타데이터 보전 |
| WE 실기 | 1920×1080/2560×1080, 4K/세로, 마우스 이동·좌클릭, 설정 변경, 시간/효과, pause, 실제 에디터 import 및 Apply Wallpaper |
| 장기 성능 | 30분 반복/재개·모니터별 추정과 사용자 장기 테스트, 메모리 증가·FPS 초과·CPU/GPU 과부하 관찰 |

### Definition of Done

1. npm 기반 실행/테스트 절차가 문서화되어 처음 쓰는 사람도 프로그램 설치 없이 로컬 편집기를 열 수 있다(단 Node/CLI 사전 설치 필요).
2. 독립된 제작·미리보기·내보내기 경로에서 승인된 프로젝트 상태와 애니메이션·상호작용·효과가 일관되게 유지된다.
3. AI 연결·모델 선택은 검증된 CLI별 지원 범위만 제공하고 이미지 생성과 분리되어 있다. CLI 없는 상태에서도 제작 가능하다.
4. 결과물은 공식 Wallpaper Engine import 흐름에 맞고 필수 리소스에 대한 네트워크 의존성이 없으며, 공식 가이드의 핵심 규칙과 자동 검사 및 실제 앱 테스트를 통과해야 한다.
5. 테스트하지 못한 항목, 설치하지 못한 제공자, 아직 지원하지 않는 포맷·기능은 README/docs의 상태 표에 솔직하게 구분한다.
6. 사용자는 프로젝트와 모든 자산을 로컬에서 보존하고 재편집할 수 있다. 개인정보·CLI 자격 증명·원본 샘플 유출 없이 안전한 export가 가능하다.


---

# PART IV. Windows 실기 검증 및 후속 개발 (2026-12-26 KST)

이 절은 사용자의 Windows 11 및 Wallpaper Engine 실기 테스트 보고를 반영한 다음 구현 우선순위다. 기존 M0–M7과 공식 제작·배포 철칙을 유지하며, 단순 편집기에서 **AI가 실제 에셋을 생성하고 분리하여 애니메이션까지 준비하는 제작 스튜디오**로 확장한다.

## 11. 실기 테스트 결과

| 항목 | 사용자 확인 |
| --- | --- |
| 6탭, 샘플, 이미지 추가/이동/레이어 순서, 클릭 파티클 | 통과 |
| 키프레임, 반복 재생, 비·눈·별·시계, 패럴랙스, 클릭 영역 | 통과 |
| 저장/새로고침, undo/redo, 백업 복원 | 통과 |
| Codex CLI 0.180.0 설치·인증 및 실제 대화, 로컬 고정 제안 적용 | 통과 |
| 실제 모델 목록/추론 수준 선택 | 실패: 모델 목록 미수신, CLI 기본 모델로 대화 성공 |
| WE 내보내기 → 공식 에디터 가져오기 → 저장 → Apply Wallpaper, 2560×1080 및 1920×1080, 오프라인, 30분 성능 점검 | 사용자 통과 보고 (수치 로그 미수집) |
| Windows Playwright E2E | 미확정: 사이트 연결 실패 보고, 터미널 단계/오류 로그 필요 |
| 폴더 가져오기 | 34개 파일(24.1 MiB), 속성 1개, 코드/리깅 7개, 이미지 후보 7개 인식. 정지 이미지 제약 오류로 선택 파일 가져오기 실패. 실패 원본별 상세 진단 미제공 |
| AI 이미지 생성·자동 파트 분리 | 미구현; 최우선 후속 작업 |

실기 테스트에서 편집 UI와 공식 엔진 적용 기반은 확인되었다. 기존 수동 제작/저장/독립 export 기능을 회귀 테스트로 보존한다. 사용자가 가져온 이미지나 테스트 스크린샷, 기존 Workshop 에셋은 저장소에 넣지 않는다.

## 12. 우선순위 1: 사용자 Codex 구독으로 사용하는 ImageGen

참조: [Sprite Studio v0.3.3 character harness](https://github.com/JohnKinyanjui/sprite-maker/blob/v0.3.3/src-tauri/resources/skills/sprite-director/references/character-harness.md), [provider arguments](https://github.com/JohnKinyanjui/sprite-maker/blob/v0.3.3/src-tauri/src/providers/arguments.rs), [harness prompt](https://github.com/JohnKinyanjui/sprite-maker/blob/v0.3.3/src-tauri/src/sprite_harness/prompt.rs). MIT 프로젝트의 공개 구조는 참고만 하고 구현·에셋은 독립적으로 작성한다.

현재 Wallpaperdive의 Codex 경로는 read-only, shell 도구 비활성, 작은 JSON 변경 제안만 허용한다. 따라서 이미지 제작 요청에 답변은 나와도 실제 PNG 생성이 일어나지 않는다. Sprite Studio의 핵심은 CLI가 ImageGen으로 원본을 만들고 결과 파일/manifest를 전달한 뒤, 로컬 파이프라인에서 정규화·분리·리깅하는 별도 제작 작업이라는 점이다. Sprite Studio의 Windows danger-full-access 우회는 복제하지 않는다.

- 대화 제공자와 이미지 제공자를 계속 독립 선택하도록 한다. 이미지 제공자에 **Codex ImageGen (ChatGPT 계정 사용량)**, 기존 OpenAI Images (별도 API 과금), 기존 파일 가져오기를 표시한다. 계정 로그인·지원 도구·실제 이미지 생성 가능 여부를 구분한다. Codex CLI 로그인 계정의 공식 지원 경로만 사용하며, 숨은 웹 API·계정 토큰 추출·API 키 자동 대체 금지.
- Codex의 대화 JSON 변경 모드와 **이미지 생성 작업 모드**를 분리한다. 공식 CLI 버전/skill/도구 지원을 실제 확인하고, 작업별 전용 임시 디렉터리(선택 첨부 복제본만 포함)와 제한된 workspace-write/공식 권한 흐름을 사용한다. 전체 권한 실행, 권한 우회, 프로젝트/다른 사용자 파일 직접 쓰기 금지. 정상 권한으로 지원되지 않으면 명확한 사유와 수동 가져오기 제공.
- 접수 전에 이미지 목적(배경·인물·전경·소품), 스타일, 해상도/화면비, 투명 여부, 명시적 참조 이미지, 예상 생성 장수 및 구독 한도 소모 안내. 사용자 확인으로 1장 생성부터 시작, 단계와 취소 표시. 실제 도구 출력이 없으면 실패로 처리하며 유료 API나 절차적 도형으로 몰래 대체하지 않는다.
- 결과는 요청별 고유 ID, 실제 생성 파일, 제한된 JSON manifest, 입력 참조/provenance를 검증한다. 오래된 결과 재사용 금지. 이미지 서명, 크기·픽셀 한계, 정지 여부, 알파·경로 검증, 링크/정션·파일 밖 참조 차단. 결과 미리보기 및 승인 후에만 에셋 등록/새 레이어 생성; 원본과 파생 파일을 분리하고 undo/redo, 저장/복원과 연동. 사용량은 실제 provider가 제공하는 값만 표시.
- 모델 카탈로그 복구: 실제 Codex 0.180.0 app-server의 initialize/model/list 응답 및 공식 프로토콜을 확인한다. 페이지네이션, 모델 ID/추론 열거값, unknown 필드, timeout/오류를 별도로 처리한다. 민감값을 제외한 진단만 보여주고 인증 성공과 모델 목록 실패를 구별한다. 다섯 타 CLI는 이후 capability 단위로 공식 테스트하고 지원하지 않는 기능을 성공으로 표시하지 않는다.

완료 기준: API 키 없이 로그인된 Codex에서 실제 요청 1회로 새로운 PNG를 생성하고, 승인하여 에셋·레이어에 추가한다. 참조 이미지 입력, 중지/실패, 선택 모델/추론 확인, 로컬 테스트, 기존 API 옵션과 구별 및 독립 export까지 각각 검증한다.

## 13. 우선순위 2: 장면 이해 및 의미 단위 분리, 키프레임·리깅

목표는 사각형 자르기만 하는 기능이 아니라 캐릭터·하늘·전경·눈·앞머리·꼬리처럼 **움직일 대상별 투명 레이어**를 준비하는 것이다.

- 작업 흐름: 원본 선택 → AI가 장면을 분석하여 분리 계획(대상, 마스크 범위, z-order, 필요 시 pivot, 가려진 영역) 제안 → 사용자 확인 → 분리 마스크/PNG 파생본 생성 → 겹쳐 보기/수정 → 승인 → 레이어 자동 등록. 새 그림 생성 시부터 동일 좌표·스케일과 일관된 스타일의 분리된 에셋 또는 parts sheet를 요청하는 것도 지원한다.
- 분리 방법은 실제 가능한 기술을 구분: 원본의 알파·색상·연결 성분/정확한 마스크, 별도의 검증된 로컬 segmentation 모델(선택 설치 및 사양 확인), 혹은 명시적 ImageGen 편집을 통한 재구성. 마스크가 합리적이지 않으면 수동 브러시/다각형 마스크 보정. 채색·크로마키는 테두리와 유사색 보호; 과도한 색 손실, 픽셀 축소, 반투명화 방지. 단일 평면 이미지의 가려진 픽셀은 정확한 복원이 불가능하므로 인페인팅 결과는 '추정 복원' 표시, 원본 보존. 동의 없이 참조·원본 외부 전송 금지.
- 애니메이션 탭에는 파트별 앵커/pivot, 계층/부모 연결, 키프레임과 회전/스케일 곡선, blink/호흡/머리카락·꼬리 sway를 제안하는 흐름을 제공한다. 이후 메시·bone/IK 기반 리깅은 별도 단계. 원본에서 분리된 동일 픽셀을 지속적으로 변환하는 결정적 재생을 기본으로 하고 프레임마다 새 이미지를 생성하지 않는다. 사용자가 클릭/호버할 영역·동작 연결까지 제안 가능하도록 schema를 확장한다.
- 초기 실기 예제: 새로운 밤하늘/도시 장면을 생성하고 배경·캐릭터·전경을 분리, 캐릭터 고유 파트(예: 눈/머리카락/꼬리)를 분리 또는 수동 보정, 가벼운 idle과 클릭 반응을 만든 뒤 WE에 적용. 원본 보존, 합성 오차·경계·틈·가려진 영역, 2개 해상도 및 오프라인 성능을 검증한다.

## 14. 우선순위 3: 기존 WE 프로젝트 가져오기 개선

- 현 분석기는 파일 확장자/32 MiB 조건만으로 후보를 제시하지만, 서버는 4천만 픽셀 및 정지 프레임 등 추가 제한을 검사한다. 8K atlas의 실제 가로×세로 또는 animated WebP 등의 원인 가능성을 파일별로 진단한다. 제한을 무턱대고 풀지 않는다. 사전 검사표에서 파일 크기·해상도·프레임 수·지원 여부·실패 이유, 가져올 수 있는 항목과 건너뛸 항목을 구분한다. 2K/4K/8K 해상도 중 필요한 것만 선택하도록 하고, 지원되는 파일의 성공을 다른 항목 실패로 가리지 않는다. 원본은 수정하지 않는다.
- project.json에서 사용자 속성의 이름·타입·기본값·범위·현지화 등 호환 가능한 항목을 선언적 데이터로 변환할 수 있는지 분석한다. 미지원 키는 원문 정보로 읽기 전용 표시. 가져온 속성만으로 외부 JS의 실제 의미나 이벤트가 자동 재현된다고 표시하지 않는다.
- atlas 텍스트와 skeleton 메타정보/클립 목록 등은 정적으로 분석하고 가능한 독립 텍스처 파트 추출을 별도의 지원 기능으로 검토한다. Spine/Live2D 런타임은 도입 전 라이선스와 포맷 호환성을 확인해야 하며, 임의 JS/HTML·외부 프로젝트 코드 실행이나 리깅 완전 변환을 기본 기능으로 허용하지 않는다. 기존 배포 프로젝트를 변경하거나 사용자 모르게 에셋·코드를 복제/게시하지 않는다.
- 기존 WE 프로젝트를 그대로 수정하는 호환성 문제와 자체 포맷의 새 장면으로 가져오는 기능을 구별한다. 공식 AI 레퍼런스의 파일 구조와 app 관리 필드 규칙을 유지한다.

## 15. 우선순위 4: Windows E2E 및 회귀

테스트 스크립트는 일반 4731 편집 서버와 독립적인 임시 프로젝트/47853 포트를 사용하며 실행 후 서버를 종료한다. 브라우저로 수동 접속할 필요가 없다. 실제 연결 실패라면 npm run e2e의 터미널 stdout/stderr, 종료 코드, 포트 충돌·startup readiness·브라우저 설치·file URL 정책을 분리하여 조사한다. Windows의 짧은 임시 경로 회귀와 정상 startup readiness, Chromium offline export, 파일별 import 오류, 실제 Codex 카탈로그/이미지 capability·manifest 검증을 추가한다. 외부 AI 호출은 명시적 사용량 승인 하에서만 실기 테스트하며 CI는 계약용 mock으로 한다.

각 우선순위는 구현 PR과 테스트 기록으로 나눠 진행한다. **1번 ImageGen을 실제로 생성 확인하기 전에는 나머지 UI만 추가한 것을 AI 제작 에이전트 완성으로 표시하지 않는다.** 본문 공식 WE 규약과 안전 요구사항을 동일하게 적용한다.

---

# PART V. Dive — AI 주도형 웹 월페이퍼 제작 파이프라인 (2026-12-26 KST)

- 설계 브랜치: `Dive` (대소문자 유지)
- 출발점: `codex/parts-idle` / `49c940ff6cbf5dcd62cd5dea15bc0a3e61832598` (2026-12-26).
- 가정: 해당 브랜치의 기존 기능이 Windows에서 정상 동작한다. 이 문서는 **계획·분석·설계**이며, 구현 완료나 실제 Codex ImageGen 및 Wallpaper Engine 호환성 검증의 대체 증거가 아니다.
- 기본 제작 방식: **사용자가 선택한 AI 대화·비전 제공자 + 독립적으로 선택한 이미지 생성/편집 제공자 + 경량 로컬 이미지 처리 + OpenBone**. Codex CLI 구독 ImageGen은 첫 번째 검증 경로일 뿐 필수 설치/계정/런타임 의존성이 아니다. Claude Code, Gemini CLI, Grok CLI, Cursor CLI, Antigravity CLI 및 수동 파일 경로를 동등한 계약으로 지원한다 (§18.9). **See-through의 연구 아이디어를 적용하되 모델/코드/가중치 자체를 설치·호출·복제하지 않는다.** 원격 See-through 제공자 연동은 이번 범위에 포함하지 않는다.
- OpenBone 분석 기준: [v0.6.0](https://github.com/UXCentury/open-bone/releases/tag/v0.6.0), 커밋 `48b0e553fef99fb4eda8daa31837fc717ec3b164`. 작업 시 최신 보안 상태 확인 후 버전 고정; 이 문서의 기능·API는 해당 태그를 기준으로 검토하였다.
- 기존 README, main, `codex/parts-idle`, 수동 편집 및 기존 프로젝트/내보내기 유지. 본 절은 PART IV의 미래 리깅·제작 자동화 방향을 확장하며 이전 실기 기록을 수정하지 않는다.

## 16. 계획 (Planning)

### 16.1 비전: 한 문장의 요청이 실제 반응형 월페이퍼가 되는 제작 스튜디오

사용자가 주인공 일러스트/레퍼런스 이미지를 첨부하고 원하는 동작과 세계를 설명하면 AI 도우미가 장면을 설계·구성한다. 목표는 영상 재생이 아니라 **실시간으로 상호작용에 반응하는 2D 캐릭터와 배경**을 만드는 것이다.

예시 요청: "내 일러스트의 캐릭터를 그대로 유지해줘. 밤바다를 배경으로 머리카락과 꼬리가 바람에 흔들리고, 가볍게 숨 쉬다가 눈을 깜박이고, 머리 위로 마우스를 가져가면 바라보며 클릭하면 웃게 해줘. 전경에 꽃잎과 은은한 빛을 추가해줘."

사용자 경험:
1. CLI 연결 탭에서 지원 기능·모델·추론 수준·계정 상태 확인 (지원되지 않는 기능은 미지원으로 표시).
2. 이미지·에셋 탭에서 캐릭터/모브/소품/배경/전경/이펙트 원본과 레퍼런스를 선택. 도우미가 장면과 필요한 파트, 복원할 부분, 대략적 요청 장수와 사용량 안내를 제시.
3. 사용자가 파트 분리와 생성 비용을 승인. 보이는 픽셀은 원본에서 분리하고, 가려진 부위의 추정 복원과 필요 표정만 생성. 결과를 나란히 비교하며 승인/재시도/수동 수정.
4. 애니메이션 탭에서 OpenBone 기반 자동 뼈대·메쉬·Idle을 생성. 리깅 전후 및 애니메이션 미리보기, 관절·가중치·타이밍 수동 보정.
5. 상호작용 탭에서 클릭/호버/마우스 좌표에 따라 상태가 전이하는 동작을 구성. 이펙트 탭에서 장면 효과·배경을 편집. AI가 렌더링과 상태 로그를 점검하고 보정안을 제시.
6. 완료본을 검증하고 사용자 승인 → 설정·내보내기에서 독립적인 Wallpaper Engine 파일 폴더 생성. 사용자가 공식 Editor로 가져오고 적용/게시.

원칙:
- AI는 원본/프로젝트를 읽고 제한된 **작업 명령과 구조화된 제안**을 통해 편집한다. 사용자 화면 자체의 커서를 조작할 필요가 없다. Playwright는 브라우저 테스트 및 평가에만 사용한다.
- 현재의 수동 편집, 저장·되돌리기, 6개 탭을 없애고 새 편집기로 교체하지 않는다. OpenBone을 제작 도구/렌더러로 통합하되 Wallpaperdive가 최상위 프로젝트 상태와 사용자 경험을 소유한다.
- 목표는 공개적으로 사용할 수 있는 MIT 제작 도구, 로컬 서버 기반 UI, 최종 월페이퍼는 완전 오프라인. 온라인 AI 호출은 제작 중에만 필요할 수 있다. 별도 API 키/유료 모델을 요구하지 않는 Codex 경로를 먼저 실기로 검증하되, Codex 미설치 사용자의 기능/라이선스를 제한하지 않는다. 계정별 한도·과금 및 비전/이미지 생성·참조 편집 capability를 정확히 표시한다.
- 초기는 **정면의 한 캐릭터, 겹치지 않는 선명한 부위, 제한된 Idle·눈 깜빡임·클릭 반응**. 전신·복잡한 가림·회전·다수 캐릭터·자동 대사·자유로운 모션은 별도 난이도이며 1차 보장하지 않는다. SDK의 기능 존재와 AI 생성 품질을 구별한다.

### 16.2 단계 및 완료 정의

| 단계 | 구현 목표 | 다음 단계로 넘어갈 기준 |
| --- | --- | --- |
| D0 기준 고정 | 기존 Windows 기능/구독 ImageGen 확인, 다중 제공자 계약·OpenBone 고정 버전/라이선스/스모크 | Codex PNG 한 장 성공 또는 명확한 미지원 판정; 6개 CLI 등록/인증/작업 capability mock, Codex 미설치 상태에서 수동 테스트; OpenBone 자체 제작 3파트 모델 독립 렌더/HTML 확인. Codex 실기실패가 나머지 경로를 막지 않음 |
| D1 분석·분절 | 제공자 중립 비전 JSON 계획, 원본 픽셀 보존 마스크, 레이어 순서·좌표·QC | 고정 테스트 아트의 5~8 파트 분리, 합성 비교, 경계/픽셀 보전. 같은 fixture 결과를 다른 CLI/비전 mock 및 수동 입력으로 처리. 불완전 분절은 수동 편집 가능 |
| D2 복원 | 선택한 독립 이미지 편집 도구로 occlusion 영역 및 필요 표정 복원, 로컬 등록·정합·승인 | 원본 보이는 픽셀 보존, 빈틈·겹침 검사, 실패 시 원본/직전 승인본 유지. Codex가 없어도 참조 편집 제공자 또는 수동 복원 PNG를 받아 동일 검증 |
| D3 OpenBone | 투명 PNG를 뼈대·가중 메쉬·관절·Idle로 변환, 내장 프리뷰·수동 수정 | auto_rig dryRun/경고, 고정 포즈와 움직임 검증, 닫힌 루프 및 원본 일치, Save/Load/Undo |
| D4 상호작용 | Idle, Blink, Hover, ClickReaction, Return; 입력/전이와 장면 효과 | headless 상태 머신 시뮬레이션과 실제 포인터 E2E, 중복 입력 디바운스, 전이 복귀/실패 검증 |
| D5 통합 내보내기 | OpenBone 독립 HTML 검증 후 Wallpaperdive 오프라인 런타임으로 합성; FPS·pause·속성·반응 지원 | 실제 Wallpaper Engine의 1920×1080/2560×1080에서 좌표 정합·독립 실행·일시정지·장시간 성능 통과 |
| D6 품질 확장 | 충분한 검증 이후 의상/꼬리/눈 방향·다중 캐릭터, 장면 지능, 배치/재사용 | 각각 정량·시각 검증 및 사용량 제한. 고급 기능 개별 승인 및 실패 폴백 |

## 17. 분석 (Analysis)

### 17.1 현재 Wallpaperdive 기초의 장점과 한계

기준 브랜치 분석:
- `packages/schema.ts`의 `schemaVersion: 1`은 이미지 해시·카테고리·생성 provenance 및 레이어와 부모 레이어 간 제한된 리깅 정보를 다룬다. `rig`이 있는 레이어의 부모는 또 다른 rig를 가질 수 없으며 현재는 실제 뼈대 계층이나 메쉬·IK·복합 상태머신이 아니다. 기존 포즈·키프레임·트리거·효과를 그대로 유지한다.
- `packages/renderer.ts`는 Canvas2D 기반, 위치/스케일·회전·알파 및 프리셋 움직임·터치가 아닌 마우스 이벤트를 렌더링한다. 현재 파트 변환을 독립된 캐릭터 리깅 엔진으로 확장하되 신규 엔진이 없는 일반 프로젝트에는 기존 렌더러만 사용한다.
- `apps/server/providers.ts`와 `images.ts`는 Codex app-server 카탈로그, 이미지/비전 작업, 요청별 작업 폴더, structured tool result 검증 및 승인된 파일 등록을 갖춘다. `49c940f`는 Windows EBUSY 종료·정리 회귀가 수정된 상태다. 생성 지원의 실제 여부는 로그인/도구 활성/모델/환경에 따라 다르므로 D0 실기 확인이 필요하다.
- `apps/server/index.ts`는 동일 출처·세션 토큰 기반의 로컬 HTTP 서버. `packages/wallpaper.ts`에서 일반/사용자 속성, 일시정지, 리사이즈, 포인터, 오디오 반응 API를 제공. 기존 WE 런타임은 새 OpenBone 런타임과 공통 호스트로 연결한다.
- 기존 [Windows CI](https://github.com/enversel/Wallpaperdive/actions/runs/51870039484) 성공은 모의 CLI·Edge 검증이며, 사용자 PC 계정으로 이미지 생성/Spine식 메쉬 리깅/WE 재검증이 된 것은 아니다.

### 17.2 See-through: 참고할 원리와 자체 방식의 차이

[See-through 논문/프로젝트](https://github.com/shitagaki-lab/see-through), [논문 DOI](https://doi.org/10.1145/3799902.3811209). 원본 일러스트 한 장에서 투명 레이어 생성용 확산 모델과 깊이 추정 모델을 함께 사용하여 가려진 영역을 생성하고 레이어의 앞뒤 관계를 추정한다. 핵심은 단순 배경 제거가 아니라 의미 분절·가려진 부분의 추정 복원·합성 순서를 한번에 고려하는 것이다. **이는 연구 방법 참고이며 해당 모델의 성능을 그대로 얻는다는 의미가 아니다.** 자체 신경망 학습이나 CUDA 추론은 이번 설계의 요구사항이 아니다.

우리의 독립 방식 B:
- 사용자가 선택한 비전 지원 AI 제공자로 의미 라벨/마스크 초안/관절/pivot/가림 관계를 구조적으로 계획한다. 동일한 PartPlan JSON이 검증되면 어떤 제공자에서 왔든 처리 결과가 동일해야 한다.
- 원본 RGBA에서 보이는 부분을 마스크 기반으로 추출. 원본에 존재하지 않는 부분에 한하여 생성 지원 도구 사용.
- 윤곽·겹침·중심·색·스케일을 로컬에서 측정하고, 원본에 정합한 뒤 사용자 승인. 생성 결과를 복원 대상 영역으로 제한.
- 추정 깊이는 실제 3D 깊이 지도가 아니라 명시적 앞뒤 관계 그래프와 z-order로 표현한다. 가림 관계가 부위에 따라 바뀌면 한 부위를 여러 슬롯/마스크로 분리하거나 수동 승인 요청.
- 선택한 생성/편집 제공자가 복원을 지원하지 않으면 사용자가 별도의 지원 제공자를 선택하거나 이미 분리된 에셋/수동 보정을 사용한다. 어느 이미지 모델도 정확한 RGBA·좌표·마스크·PSD·다중 레이어 출력·시드 고정을 당연히 지원한다고 가정하지 않는다. 기존 Codex `productionTurn`은 1회 도구 결과만 받으므로 해당 adapter에서 승인된 여러 개별 작업으로 모델링한다.
- 로컬에서는 Sharp/경량 연산만 사용 (PNG 처리, 분석 결과 검증, 좌표/마스크 정합, atlas). 보이는 픽셀을 생성으로 지워버리지 않는다. 서비스 이용량/신뢰도 및 외부 전송 범위를 사용자가 통제한다.

라이선스 분석: [Apache License §4](https://apache.org/licenses/LICENSE-2.0.html) 조건을 이행하면 Apache 코드와 MIT 코드의 합법적 공동 배포는 가능하지만 원본 Apache 저작권, 라이선스 전문, 변경 표시, 존재하는 NOTICE를 지워서는 안 된다. 실제 See-through [LayerDiff/Marigold 모델 가중치 별도 조건](https://github.com/shitagaki-lab/see-through/issues/43)은 기반 모델의 Open RAIL 계열 사용 제한도 포함한다. 이번 B 구현은 See-through 코드를 가져오지 않고 모델 가중치도 사용하지 않음으로써 해당 종속성·서비스 이용약관을 피하고, 연구 출처는 README 또는 문서에서 명시한다. 훗날 실제 모델 연동 시 모델별 조건을 다시 확인하고 사용 제한을 구현한다.

### 17.3 OpenBone 상세 분석: v0.6.0

참조:
- [MCP 도구 목록](https://github.com/UXCentury/open-bone/blob/v0.6.0/docs/mcp.md) · [아키텍처](https://github.com/UXCentury/open-bone/blob/v0.6.0/docs/architecture.md)
- [포맷](https://github.com/UXCentury/open-bone/blob/v0.6.0/docs/format.md) · [런타임 명세](https://github.com/UXCentury/open-bone/blob/v0.6.0/docs/runtime-spec.md)
- [MIT License](https://github.com/UXCentury/open-bone/blob/v0.6.0/LICENSE) · [보안 정책](https://github.com/UXCentury/open-bone/blob/v0.6.0/SECURITY.md)
- [AutoRig 구현](https://github.com/UXCentury/open-bone/blob/v0.6.0/packages/core/src/autorig.ts), [MCP server](https://github.com/UXCentury/open-bone/blob/v0.6.0/packages/mcp/src/server.ts), [Player 구현](https://github.com/UXCentury/open-bone/blob/v0.6.0/packages/player/src/player.ts), [export 구현](https://github.com/UXCentury/open-bone/blob/v0.6.0/packages/mcp/src/export.ts)

| 구성 요소 | 확인한 역할 | Wallpaperdive에서의 판단 |
| --- | --- | --- |
| `@openbone/core` | DocumentStore, Zod op registry, 뼈대/메쉬, AutoRig, 검증 및 포맷 | 핵심 모델과 편집 명령을 재사용. 독자적인 무단 Spine 호환 구현 불필요 |
| `@openbone/mcp` | stdio 또는 loopback HTTP; 도구 스키마·작업 결과; 렌더·검증·내보내기; 선택적인 WebSocket 라이브 브리지 | 기능 검증 D0는 isolated mock/worker. 제품에서는 제한된 어댑터/allowlist를 사용하고 모든 upstream 도구를 직접 AI에 노출하지 않음 |
| `@openbone/runtime` | pose solver, 계층, 애니메이션 믹싱, IK/물리, 상태 머신, 입자 | 최종 WE 재생과 편집 화면의 공통 재생 핵심 |
| `@openbone/render-webgl` / `render-canvas` | GPU 메쉬/배칭 및 Canvas2D 렌더, atlas·headless 이미지 | WebGL2 우선 및 Canvas2D 제한 테스트. CSS 픽셀-카메라 좌표/알파/클리핑 통일 |
| `@openbone/player` | 사용자 정의 요소 및 Player API, `play`, `pause`, `setInput`, `fire`, `playAnimation`, `dispose` | 빠른 오프라인 HTML 스파이크는 가능. 그러나 기본 Player `play()`는 requestAnimationFrame마다 그려 사용자 FPS 제어가 없어 WE에는 직접 탑재하지 않음. 런타임 명시적 advance/렌더를 공통 프레임 스케줄러로 구동 |
| `@openbone/export` / MCP `export_file` | JSON, 바이너리, atlas, png/gif/영상, web ZIP 또는 `singleFile: true` HTML | HTML 자체 출력은 단독 검수용으로 활용. 최종 프로덕션은 Wallpaperdive 전체 씬과 공통 WE listener를 합성한 전용 폴더 |
| OpenBone 포맷 | `.obone` UTF-8 JSON, `.obonb` 바이너리; 공식 형식 버전 1/2 및 requires 기능 | 편집은 JSON/원본 저장, 바이너리는 추후 최적화 선택. 기존 todo의 png/atlas/skel/loadJson/js는 OpenBone-native 포맷으로 재검토. `.skel` 강제 의존 없음 |

**확인된 중요한 차이**: `auto_rig`는 이미 분리되어 이름과 겹침이 알려진 이미지 슬롯을 기반으로 뼈대 및 관절, 기본 IK를 계산한다. 단일 그림에서 가려진 머리카락을 새로 그리는 AI 모델이 아니다. 자체 분절 D1/D2와 연결되어야 한다. `dryRun`으로 뼈대/부모/경고를 먼저 받을 수 있어 승인·수정 UI에 적합하다. 이후 `trace_mesh`, `auto_weights`, `smooth_weights`, `prune_weights`, `set_weights_in_area`로 메쉬와 가중치를 다듬고 `pose_bones`/ `inspect_pose`/ `render_frame`으로 평가한다.

**상태 머신/웹 내보내기**: `create_animation`, `set_keys`, `sync_loop`, `create_state_machine`, `add_input`, `add_state`, `add_transition`, `add_listener`, `simulate_state_machine`, `pack_atlas`, `export_file`가 실제 문서에 존재한다. 표준 작업은 선언적 op로 구현하고 arbitrary JS는 필요 없다. OpenBone은 독립 엔진/포맷/런타임을 제공한다고 명시하며 MIT 라이선스임을 태그 파일로 확인했다. upstream의 예제 에셋(일러스트·오디오·폰트·브랜드)은 별도 권리일 수 있으므로 복사하거나 우리 저장소/출력에 포함하지 않는다. [Spine Editor License §2.1(c)](https://esotericsoftware.com/spine-editor-license)는 공식 런타임을 사용하는 편집기 대체 제품에 제한을 두므로 제품에서 Spine SDK, Live2D Cubism SDK 및 그 파일 변환을 필수로 하지 않는다. 기존 외부 포맷 가져오기는 읽기 전용 분석과 승인된 원본 이미지에 제한하고 별도 라이선스 검토 전 확장하지 않는다.

**보안·성능 리스크**: upstream v0.6.0 소스의 MCP `import_image`는 입력 경로를 resolve하여 읽고, `ProjectSession.open/save` 및 이미지 resolve는 임의의 경로나 http 지원을 포함한다. 로컬 바인딩 및 Origin/Host 체크만으로 권한을 제한할 수 없다. upstream 보안 문서에는 구버전 loopback 브리지 문제 수정 기록이 있지만 독립 감사가 아니고 지원 버전 표가 0.2.x로 남아있어 현재 릴리스의 보안 상태를 재검토해야 한다. 기본 브리지(7717)는 사용하지 않고 `--no-bridge` stdio 또는 라이브러리의 제한된 op 어댑터를 사용한다. 외부 이미지 URL·스크립트를 실행하지 않는다. 실제 실행 검증 전 upstream 기능을 완성품 기능이라 광고하지 않는다.

## 18. 설계 (Design)

### 18.1 시스템 구성 및 책임 경계

```mermaid
flowchart TD
 U[사용자: 이미지·참조·설명] --> UI[Wallpaperdive 6개 탭 / AI 도우미]
 UI --> S[로컬 Node 서버 / 권한 있는 프로젝트 관리]
 S --> J[작업 오케스트레이터 / 제한된 상태와 예산]
 J --> C[Provider Registry: 선택된 대화·비전 adapter]
 J --> I[Image Provider Registry: 선택된 생성·참조 편집 adapter 또는 파일 가져오기]
 I --> V
 C --> V[제안 스키마 및 생성 파일 검증]
 V --> P[Sharp 마스크·좌표 정합 / 원본 보존]
 P --> QA[재합성·가림 복원 시각 검수 / 승인]
 QA --> B[OpenBone 어댑터 · core / mock / worker]
 B --> R[뼈대·가중 메쉬·애니메이션·상태 머신]
 R --> T[프레임·포즈·이벤트 검증 / 수동 편집 / 승인]
 T --> UI
 T --> E[단일 WE 호스트 런타임 / 독립 폴더 출력]
 E --> W[사용자가 Wallpaper Engine Editor에서 가져오기]
```

- 제안 구조와 오퍼레이션은 사용자 의도 및 프로젝트 revision에 묶는다. UI에서 "AI에 전송"은 계획 세우기; 생성, 유료 한도 사용, 복원, 최종 반영 단계는 범위 및 예산을 표시한 승인 UX로 통제한다. 일괄 승인된 작업은 정해진 횟수 안에서 자동 실행하고 예산 확대·다른 파일/제공자 전송은 추가 승인.
- 작업 모드: 기존 `propose` (설정값·효과), `analyze` (비전 JSON, 읽기 전용), `restorePart` (별도 선택된 이미지 제공자의 참조·편집 capability 또는 수동 PNG import), `rigPlan` (선언적 op 후보), `validatePreview` (프레임 비교/정량 검증). 실제 실행은 host에서 관리하고 모델이 자의적으로 쉘·네트워크·파일·권한·업로드를 호출하지 못하게 한다.
- 상태: Idle → Analyzing → PlanReview → Separating → RepairReview → Restoring → AssetReview → Rigging → RigReview → MotionReview → Validating → ReadyToApply → Applied → Exported. Cancelled/Failed는 기존 승인 데이터를 유지. 앵커·작업이 달라지면 파생 캐시만 무효화하고 승인본 다시 저장 금지.
- 작업별 jobId, projectId, baseRevision, sourceHash, provider/model/effort, 각 stage의 input/output digest, 명시적 참조 ID, 취소 토큰, 계획/결과/승인 기록. 프로젝트 별 순차 적용, 서로 다른 프로젝트는 동시 작업 허용량 제한. 작업 중 프로젝트가 변경되면 저장을 막고 rebase/review 요청. 중간 생성물을 프로젝트에 자동 삽입하지 않는다.

### 18.2 데이터 스키마 및 저장/마이그레이션

제안: 기존 schema v1의 일반 레이어와 프로젝트를 계속 로드/저장/내보낼 수 있다. 필요시 `schemaVersion: 2`의 엄격한 변환 경로를 추가하고, v1을 백업한 뒤 자체 버전 단계만 올린다. 기존 프로젝트 자동 파괴·되돌리기 불가 변환 금지. v1의 `layer.rig`는 현재 레이어 부모와 pivot 기반 단순 효과로 남기며 자동으로 완전한 OpenBone 뼈대로 변환하지 않는다.

구현 후보(TypeScript/Zod, 실제 필드명은 D0 검증 후 확정):
- `PartPlan`: version, sourceAssetHash, sourceWidth/Height, coordinateSystem (top-left normalized), partId, semanticRole, side, name, visibleMask (다각형/구멍 또는 검증된 mask hash), bbox, pivot, proposedJoint, parentId, zOrder, occludedBy[], reconstructionRegion, confidence, flags. 명확한 마스크는 deterministic capture, 생성 복원은 provenance.
- `PartAsset`: originalHash, visibleRGBAHash, visibleMaskHash, repairMaskHash 및 repairedRGBAHash(optional), offset 및 dimensions in source canvas, hiddenRegionSource, approved, transform (bounded affine). 하나의 풀캔버스 원본 좌표계에 재조립 가능하며 crop 자료도 원점 metadata로 복원. 눈/표정 교체 이미지는 같은 좌표계에 별도 group으로 묶기.
- `RigAsset`: id, sourceHash, partPlanId/revision, format=openbone, engineVersion=0.6.0(혹은 검증된 고정 버전), openBoneFormatVersion, documentHash, partAssets[] 및 atlasPages[], semanticToSlotBone mapping, clips[], machine name/inputs, geometry/texture budgets, validated/approved revision. 파일 내용과 references 해시 확인.
- `RigLayer`: 프로젝트 레이어의 새로운 타입 분기(`image`/기존 `rig`/새로운 `boneCharacter`), rigAssetId + 위치/크기/회전·opacity·blend·pixel 스타일·z-layer. 기존 일반 이미지 위아래에 캐릭터가 자연스럽게 배치됨. 캐릭터 그룹은 드래그/정렬/숨김/잠금·이미지 교체·복제 가능. 동일 캐릭터 내부 슬롯 순서는 rig가 관리.
- 저장소는 기존 사용자별 로컬 프로젝트 보안 규칙 안에서 콘텐츠 주소 지정된 원본/파생 PNG, 모델 JSON, 선언적 명령 및 제한된 manifest를 보존. 원본/수정본/임시본은 별개; 승인만 atomic save되어 undo/redo의 한 논리적 트랜잭션이 된다. 백업·복원·정리(삭제 전 참조 카운트)에서 캐릭터, 텍스처, 생성 기록까지 round trip. 외부 코드나 path를 참조하지 않는다.
- `.obone`는 독립 프로젝트/검증 결과를 저장용으로 고려(대용량 data URI 중복 지양). 리소스는 승인된 내부 ID → 로컬 상대 경로 매핑만. `.obonb`와 다중 해상도 atlas는 D5 후 선택. `loadJson` 성격의 이름/클립/상태 매핑은 자체 선언적 RigManifest로 대체.

### 18.3 제공자 중립 비전 분절과 가림 복원 (Codex 우선 검증)

1. **사전 검사**: 원본 파일 signature, 압축/픽셀·프레임·EXIF 방향, alpha, 네이티브 크기 및 반투명성. 무거운 원본은 분석용 프리뷰를 만들되 원본에 마스크를 투영할 변환을 기록. 출력은 정지 RGBA PNG. 출처·사용 허락 명시 및 원본/파생의 권리·생성 기록 유지.
2. **분할 계획**: 제공자에게 선택한 이미지와 사용자 요청, 엄격 JSON schema만 전달. 의미 부위 이름(영문 표준 role + 현지화 표시명)을 매핑: front/back hair, face, eye_L/R, brow_L/R, mouth, neck/chest, torso, sleeves/upper-arm/forearm/hand, hips, skirt/legs/boots, tail sections, accessories 등; 실제 보이고 움직일 파트만. 필요 없는 부위 생성 금지. 모브/소품은 기본 분리 또는 투명화만. 레퍼런스는 사용자 허용 범위 내, 다른 작품의 에셋 복제·무단 배포 금지.
3. **마스크 추출**: 비전 폴리곤은 예측이므로 원본 알파·경계·연결성으로 refine, 되도록 pixel-exact 분리. 중복·틈·면적·경계 검사. 빈틈은 임의 삭제/채색하지 않고 마스크 미리보기에서 보정. 모든 원본 visible pixel의 owner를 일관된 순서로 지정하며 부분 알파는 보존. 품질 판단을 보이는 영역과 추정 영역으로 분리. 색이 같다고 내부나 다른 부위를 날리지 말 것.
4. **가림 보정**: 부위 전체 모습은 추정값. 머리카락 아래 얼굴, 꼬리 뒤 옷, 눈꺼풀 닫힘 등 실제 애니메이션에 필요한 숨은 영역만 repairMask로 지정. 이미지 모델에 원본, 참조된 부위, 복원 의도, 좌표 기준/크기 및 가려진 영역을 요청한다. 이미지 반환 시 같은 위치/해상도를 보장하지 않으므로 자동 합성 전에 crop/affine 정합, 특징점·윤곽·색 비교. 지원 없는 진짜 mask-edit는 흉내 내지 않는다. 결과에서 승인한 복원 마스크 부분만 클리핑하여 사용; 원본에서 보였던 part 영역 픽셀은 원본에서 다시 복사/고정. 원본에 없는 내용은 '추정 복원' 시각 표시. 이상 결과는 재시도 또는 수동 수정.
5. **복원 장수 및 예산**: 공통 생산 경로는 승인 범위 내의 작업 단위마다 검증된 이미지 출력을 수신하며 Codex 첫 구현은 한 요청 한 PNG로 제한. 편의상 1차는 최소 파트(앞머리/뒤머리/얼굴/눈·입/몸/장식·꼬리)로 시작하고 사용자가 승인한 장수 안에서 부위별 또는 규칙적인 parts sheet로 작업. 생성물이 시트라면 각각 경계/알파·원점 분리 가능 여부 확인. 잘렸거나 겹치는 시트, 다른 그림으로 변형된 결과, 전체 재그림은 실패. 기본 권고 1회 원본당 1~3회 복원 (정확한 장수·모델·한도 정보를 사전에 표시하며 실제 가격/토큰 미확정이면 숫자를 만들어내지 않음). 추가 요청 승인 없이 무한 재시도 금지.
6. **정합과 시각 검사**: 원본 pose로 PNG 합성, 원본→재합성 overlay/difference map, visible alpha ownership, 선택 파트 마스크/audit. 표준 fixture의 불투명 visible 픽셀 RGBA 정확 일치율 100% 목표(생성 영역·반투명 합성 제외), 원본 silhouette IoU >= 0.98 목표, 눈/손/머리 등 중요 부분의 체크리스트 및 사용자 승인 유지. 자동 수치 통과가 자연스러운 모션을 보장하지 않는다. 새 그림이 결정적으로 다르면 재작업.
7. **승인**: 사용자가 원본-파생/메쉬 프리뷰와 추정 영역 UI를 비교 확인; approve/reject, 특정 파트 재생성/수동 브러시 또는 다각형 편집. 파트가 등록된 후에도 원본은 참조 가능한 상태로 보존.

Codex 통합 참고: [공식 Codex app-server 통합](https://developers.openai.com/blog/codex-as-a-platform), [Sign in with ChatGPT preview 제한](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations), [Iki의 개발자 공개 워크플로](https://github.com/zeikar/iki). 기존 CLI 로그인/공식 기능 검증 과정을 존중한다. 공식 SIWC preview 경로에는 이미지 생성 미지원 제한이 있으므로 이 경로와 설치된 Codex CLI 자체 ImageGen 지원을 혼동하지 않는다. D0 실제 Windows 실행 성공 전 해당 Codex 경로를 확정 기능으로 취급하지 않는다. 다른 제공자는 각자의 공식 헤드리스/이미지 입력·출력/인증 계약을 실기에서 검증하며, Codex 자체에 종속시키지 않는다. 미지원 단계에서는 독립 제공자 선택 또는 수동 파일 가져오기를 제공한다. 토큰 추출/숨은 엔드포인트/계정 한도 우회/전체 권한 모드 금지.

### 18.4 OpenBone 통합 어댑터 및 리깅·모션

**1단계(독립 검증)**: 버전 고정된 upstream 패키지의 실제 NPM package integrity/provenance, Node >=22.17, native canvas 로딩, license 및 의존성 검사를 실시. 프로젝트 외부 사용자 파일 없이 원본 제작 fixture(머리, torso, tail 등) 생성. `new_project`, `set_document`, `import_image`, `add_slot`, `add_region`, `auto_rig({dryRun:true})` 및 승인된 실행을 검증. MCP 프로토콜 tool schema를 실제 조회하여 도구 입력/출력 타입을 고정하고, README의 예시를 그대로 복사해서 실행 성공으로 간주하지 않는다. 이상이 있으면 장애 원인을 기록하고 D0 독립 파일 가져오기/기존 편집을 유지. OpenBone 실행 파일 설치가 필수라고 가정하지 않는다.

**2단계(제품 어댑터)**: `apps/server/openbone/adapter.ts`(제안)와 독립 worker. 우선 `@openbone/core`의 모델/검증/op registry를 직접 이용해 경로 없는 편집 명령을 적용하고, `@openbone/mcp`의 렌더/atlas/export 등은 검증된 trusted adapter가 호출. AI에 제공되는 명령군은 `prepareRig`, `validateRig`, `applyRigOps`, `samplePose`, `prepareTransitions`, `renderPreview` 등 자체 계약으로 고정. 사용자 승인 대상은 bounded plan; 실행 batch의 유효성 검사를 통과해야 하고 undoable/atomic. 선택적 OpenBone editor 라이브 연동은 나중에 사용자가 명시적으로 켜는 개발 옵션(기본 Off). 브라우저 내 UI는 우리 프로젝트 상태 구독/프리뷰로 제공하므로 7717/7718 포트 노출 불필요.
- model op는 UUID/part ID, 유한 수치, enum, op count·vertices·keys 제한을 검사. `new_project`/import/export/open/save 원시 경로 인자가 모델에게 전달되지 않는다. 사용자 소유 데이터의 확정된 ID를 adapter가 temp 경로로 해석. `--no-bridge` stdio를 쓰더라도 실제 OS 권한과 파일 경계가 별개임을 유의. 런타임에서 네트워크, 서버 shell, arbitrary script, video tracking, external assets 등 범위 밖 기능은 allowlist 제외.
- OpenBone 좌표계: artboard W×H y-down, skeleton y-up 및 각도 CCW. 원본 픽셀 (x,y)을 artboard 기준으로 변환 후 (x-originX, originY-y). CSS/프로젝트의 회전 방향이 반대인 경우 부호 변환. `cropOffset`, pivot 및 부모 월드/로컬 역변환을 단일 함수로 검증. 비디오/사진 aspect ratio·cover/contain/stretch와 hit test를 동일 수식으로 처리하고 고정 fixture로 정확도 확인.
- 모든 파트를 root에 원래 화면 위치 그대로 놓고 semanticRole 명명 → `auto_rig` dryRun 경고/부모/IK 확인 → 보정된 plan 적용. 눈/입/장식 같은 작은 파트는 기본 bone을 공유할 수도 있고 개별 blink/표정에는 독립 슬롯/키 사용. 긴 머리·치마·꼬리에는 여러 연속 bone과 메쉬 변형(윤곽 `trace_mesh`, `auto_weights`, 제한된 부위 가중치·smoothing). 가중치(0~1, 합계 1), 삼각형 인덱스·UV·mesh orientation·skin attachment·부모 acyclic 및 모든 참조 유효성 검사. 실제 renderer는 OpenBone 런타임으로 평가. 피벗/mesh/마스크 수동 편집과 오리지널 모양 pose 검증.
- 첫 모션: `Idle` 4~8초 (호흡 ±1~3% 정도 시작, 몸통 중심을 기준으로 미세 변화; 전체 이미지 스케일만 요동시키지 않기), 머리카락/옷/꼬리 속도·각도·감쇠 차이를 둔 sway. `Blink` 0.12~0.3초 시작값(눈꺼풀/교체 slot, 기존 눈 표현 보존), 머리 움직임은 작은 범위. 모든 수치는 초기 튜닝 가이드이며 캐릭터 별 조정. `sync_loop`/끝 pose 초기 pose 일치 및 솔버의 절대 키프레임 규칙 확인. 겹침 복원 영역의 seam, 헤어 두께 변화, 눈·입·관절 왜곡, 발 위치를 여러 시간 샘플로 시각 검증.
- 사후 검증: `validate`, `get_stats`, `inspect_pose`, `render_frame`, `render_gif`로 setup/0/25/50/75/100% 구간, extreme poses 및 click reaction 캡처. 정지 setup에서 원본 정합이 유지되는지 검증하고 움직이는 프레임에서 빈틈·과한 stretch·self-intersection을 검사. 모델에게는 승인된 프레임/필요한 요약만 전송하고 모델 수정안은 다시 op 제한/승인. 실패한 rig는 사용자 원본/승인본으로 돌아갈 수 있다. 진짜 Vtuber 자동 얼굴 추적은 이번 범위 아님.

### 18.5 상태 머신과 사용자 상호작용

리깅 엔진의 timeline 데이터를 캡처 영상과 달리 **사용자 입력에 의해 선택되는 상태 그래프**로 정의한다. 시선은 제한된 연속 수치, 호흡은 반복 animation, 클릭 반응은 1회 재생으로 만든다. 기본 상태 머신은:

```mermaid
stateDiagram-v2
 [*] --> Idle
 Idle --> Hover: pointer enters head zone
 Hover --> Idle: pointer exits
 Idle --> React: head click
 Hover --> React: head click
 React --> Recover: animation completes
 Recover --> Hover: pointer in head zone
 Recover --> Idle: otherwise
```

별도 additive/blend layer로 blink와 hair physics를 운용하거나 한 timeline에 bake하는 옵션을 검증. Idle과 Hover 트랙은 반응 모션과 섞일 때 pose가 튀지 않도록 crossfade를 정의. 상태가 끝날 때 연속 hover/exit 여부를 재평가하고 재생 중 중복 click은 cooldown(초기 0.4초), 최대 1회 pending 또는 무시 정책. Input은 `hovered:bool`, `interact:trigger`, `gazeX/gazeY:number` 등으로 정의하며 이름/범위/상태 참조를 검증. `simulate_state_machine`으로 pointer, fire, advance 조합에서 전이 경로, 중복 트리거, 입출력/오디오 이벤트 시점 검증.

Wallpaperdive의 마우스·weather·particles·parallax와 OpenBone 입력 경계를 한 번만 배선. 입력은 topmost visible layer 동일 hit-test 영역에 라우팅, pointer 좌표를 rig artboard로 변환. 폴더/사용자 속성/klik 등 기존 기능은 유지하고 다른 모니터에서 별도 상태 instance. 클릭이 실제로 특정 신체 영역인지 mesh/bounds/명시적 hit region으로 확인. WE에서는 마우스 이동·좌클릭만 있다고 가정, DOM hover만 믿지 않고 명시적으로 영역 진입/이탈 계산. 일반 브라우저 key/wheel 이벤트로만 검증하지 않는다. 반응 수치와 효과는 사용자 편집 가능. arbitrary 생성 JS는 기본 금지하며 StateMachine 선언과 안전한 input binding 사용. 직접 제공하는 신뢰할 수 있는 고정 코드만 번들.

### 18.6 웹 렌더/내보내기: 왜 HTML 출력을 그대로 붙이지 않는가

OpenBone `export_file`의 `format: web`, `singleFile: true`는 캐릭터 단독 독립 HTML을 만드는 데 적합하다. 실제 export 코드에서 웹 번들, asset embedding, script가 있을 때 별도 addon/WASM 등을 확인했다. 하지만 WE용 최종 파일에는 전체 장면, 호스트 callback, FPS/일시정지, DPI/클릭, 사용자 속성, 기존 효과·내보내기 규칙이 추가로 필요하다. 따라서:
- D0 단독 HTML 검증: 로컬 preview 및 offline file:///에서 캐릭터 레이어, click/hover, rig/atlas, 프레임 전환 테스트. 페이지 내에서 외부 URL/서버를 참조하는 내용이 없는지 검사.
- D5 제품 통합: 독립 HTML을 iframe으로 무더기로 삽입하지 않고 검증된 `runtime / render-webgl / core`를 번들링하여 기존 canvas 기반 host와 연결. 하나의 global animation clock (기존 FPS/paused 적용), `advance(dt)`로 캐릭터 시간에 맞추어 렌더; 동일 framerate budgeting을 사용한다. MVP는 1개 캐릭터의 offscreen target를 기존 canvas에 올바른 z-order로 합성, 투명 알파·premultiply·fit·블렌드 검증. 복잡한 scene에서 과도한 GPU→CPU 복사가 병목이면 공통 WebGL 렌더/target 계층화를 검토. 일반 레이어만 있는 경우 기존 Canvas2D 경로로 유지. WebGL context loss 시 안전한 재생성/저부하 fallback (호환 가능한 Canvas2D 또는 승인된 static pose). 결과 미확정인데 WebGL2가 모든 WE 환경에서 지원된다고 가정하지 말 것.
- 기본 Player의 `play()`에는 rAF마다 draw하는 루프가 있으므로 단독 데모 성공을 FPS 준수로 표시하지 않는다. 편집 UI/내보내기 공통 `RigRenderAdapter`를 도입해 update/render/suspend/resume/resize/dispose/trigger를 구현하고 own rAF와 청크 작업 제거. `autoplay:false`만 설정해놓고 실제 조작 없이 자동 실행이라 표시 금지. 모션과 효과는 dirty frame/시간 기반 갱신, 정지 시에는 비용 최소화. pause 시 모든 update/physics/audio/timer 중단, resume 시 거대한 delta를 적용하지 말고 이전 상태 유지.
- 전체 1920×1080/2560×1080/4K(필요 시 세로) 뷰의 cover/contain/stretch, 반응 정확도, per-monitor instance, texture max size, pixel art sampling. 초기 권고 예산: 1개 캐릭터, 16~32 파트, 1~2 atlas 2K 또는 4K, 전체 2만 triangles 이하, 30FPS 기본, 입자 100 이내, 캐릭터 규모와 DPR별 메모리/DrawCall/CPU/GPU 측정 후 조정. 한도는 측정 결과로 검증하고 상한 강제. 파일 미사용 texture/원본 파트/preview와 캐시 제거. atlas 생성과 RGBA 계산은 편집 중 또는 정적 출력에서만 실행.
- 내보내기 폴더 예: `index.html`, `wallpaper.js`(고정 host+runtime bundle), `scene.js`(검증된 정적 데이터), `rigs/hero.obone` 또는 bundle 내 런타임 데이터, `assets/<hash>.png` atlas/배경/효과, 승인된 오디오(.ogg/.mp3/.wav), `LICENSES.txt` 또는 notices; 외부 경로 및 네트워크 없는 상대 참조. JSON fetch file URL 호환이 보장되지 않으므로 초기에는 안전하게 직렬화한 로컬 JS data/embedded json으로 전달, 문자열 `</script>` 등 escape. 필요한 경우 다중 파일 모드는 WE file:/// 실제 테스트 통과 후만 제공. 출력은 사용자가 승인한 rig/asset·효과·상태만 포함.
- [Wallpaper Engine 공식 AI 레퍼런스](https://docs.wallpaperengine.io/web/ai-reference.md) 규칙 유지: 사용자 공식 editor가 project.json 생성; 앱 관리 값 보존, 임의 `project.json` 생성·Workshop 자동 업로드 금지. 사용자 속성은 `applyUserProperties`, FPS는 `applyGeneralProperties`, pause는 `setPaused` 단일 리스너로 합성. 호스트가 제공하는 마우스 좌클릭/이동만 이용, 외부 코드/HTML/서버/API 토큰/AI 이미지 생성기/CLI/MCP/UI 전체를 내보내지 않는다. CDN·외부 네트워크·개인 파일 참조 0. 사용자가 전용 export 폴더에서 index.html을 공식 Editor로 드래그 후 파일 목록·장르·연령 등 적정 확인하고 직접 저장/적용/게시. 
- 디버그 가이드: 생성되지 않은 asset / 비어 있는 rig / 버전 미지원 / WebGL 미지원 / 파일 경로 검증 실패를 명확히 구별. 원본 fallback이라면 사용자에게 표시하고 성공/리깅완료로 표시하지 않는다. 외부 HTML을 가져올 때도 기존처럼 실행하지 않는다.

### 18.7 화면 흐름과 수동·AI 공동 편집

- CLI 연결: 기존 로그인 모델/추론 선택 및 진단. "분절 분석", "이미지 생성", "참조 기반 복원", "OpenBone 실행" capability 상태를 각각 미확인/준비/미지원/실패/완료로 표시. 요청 아티팩트 수/예상 생성 횟수 및 승인.
- 이미지·에셋: 원본/마스크/파츠/복원 비교 탭, 앞뒤 순서 조정, mask preview, 파트 재생성, source-visible/estimated badges, 원본 복구, 선택 파트 승인. 캐릭터와 모브/배경·이펙트 분리. 기존 파일 가져오기 유지.
- 애니메이션: 기존 레이어 키프레임 UI와 분리된 캐릭터 편집 모드(뼈대·메쉬 오버레이, 관절/pivot 및 가중치 선택, 타임라인, 이전·다음 pose 비교, Play/Step, 자동/수동 선택). OpenBone draft를 하나의 rig 그룹으로 승인. 부위 편집이 변경되면 이전 animation revision을 보존하고 필요한 경우 retarget/revalidate.
- 상호작용: 상태 그래프와 클릭 영역/툴팁, Idle, Hover, Reaction, Recover, 테스트 트리거 및 simulator 로그, cooldown/전이 시간, mouse follow sensitivity.
- 효과·이펙트: 기존 weather/parallax/particles/glow를 호스트에서 제공하고 캐릭터 rig 내부 효과와 중복하지 않도록 역할 지정. 환경 이펙트는 사용자가 지정/승인한 에셋만.
- 설정·내보내기: 기존 1920×1080, ultrawide, FPS·사용자 속성. 예상 텍스처 메모리와 파일 수·포맷, 검증 패널. 단독 OpenBone HTML 검수 출력과 전체 WE 폴더를 명확히 구분. 저장/복원/undo/redo, 실패 로그 내보내기, 쿼터 초과시 미완성 상태 그대로 보전.

### 18.8 보안, 라이선스 및 검증 매트릭스

**공통 보안**: Node 서버의 기존 loopback 고정 host/origin/token 유지. AI에게 무제한 OpenBone 원시 MCP와 프로젝트 파일/경로 권한을 주지 않음. approved asset IDs만 host가 접근. 작업 폴더 canonical realpath, reparse/symlink/hardlink 검사, size/dimension/PNG decode 및 복원 마스크 검사, subprocess 종료 대기/EBUSY 재시도. URL·숨김 파일·절대경로·relative traversal·remote script, 잘못된 input/ID/NaN/무한 mesh·애니메이션, state loop와 timeout, 사용자 미승인 초과 생성 차단. 브릿지 기본 미사용, 승인되지 않은 3rd-party plugin 자동 설치/업데이트 및 네트워크 호출 금지. 외부 파일의 prompt/이미지 텍스트는 명령으로 실행 금지. job 출력 임시 파일은 안전하게 격리하고 성공 승인/실패/취소 후 정리. 유효한 JSON이어도 코드, HTML, 경로, URL 또는 shell op를 전달하면 거부한다.

**라이선스 정리**: MIT Wallpaperdive 및 OpenBone 고지/라이선스 유지(원본 OpenBone 코드 포함 시 copyright 및 MIT 원문, 의존성 SPDX/sbom와 이미지·폰트·오디오 개별 라이선스). See-through 연구 출처 표기, 코드와 모델 미포함. AI 출력과 사용자가 준 캐릭터 IP 권리를 별도로 판단하고 Workshop 가이드 준수. 공식 Spine/Cubism SDK·모델·예제 에셋 배포 없음. 버전 고정, lockfile, npm integrity 및 릴리스·보안 검토. 자동 설치가 필요하면 설명하고 사용자 승인. 
**실제 검증 항목** (CI는 구독 한도 사용 금지; mock/자체 제작 fixture로 테스트):
- D0: 49c940f 기준 `npm.cmd ci`, `npm.cmd run build`, `npm.cmd test` 12/12 기대, `npm.cmd run e2e`; 서버 start.bat/실기 및 구독 ImageGen 단일 이미지로 확인. 실패한 경우 로그·모델/환경 상태 분리, 기존 기능 비교 후 수정은 별도 커밋. OpenBone 고정 버전 unit, 렌더, native dependency, 최소 3 파트 독립 HTML 및 직접 runtime 렌더 검증.
- D1/D2: 마스크 rasterization/alpha/visible 픽셀/부모 관계/crop mapping/가림 graph, 선명/반투명/애니/픽셀아트 fixture, 생성 파일 및 잘못된 참조/링크/크기/작업 만료/취소/반복 승인/충돌/revision 실패. 원본 재합성 점수와 프레임 QA 기록. 실제 AI 1~3회는 사용자가 선택한 제공자의 한도·과금 및 외부 전송 승인 확인; 모의 데이터 테스트만 성공하면 실기 성공으로 표시하지 않음.
- D3: bone tree, weight sum, mesh indices/UV/IK constraints, y-down→y-up→screen round-trip, `auto_rig` dryRun/잘못된 이름·누락·가림 실패, render sample frames, loop seam, 임의 JSON/잘못된 animation/asset ref, undo/redo/snapshot/backup/restore.
- D4: Idle→Hover→React→Recover→Idle/Hover 전이 및 repeated clicks/exit during react/cooldown, gaze clamp, 중립 포즈/눈깜빡임/의상 물리. `simulate_state_machine`와 실제 브라우저 클릭/좌표 확인. OpenBone과 기존 씬 효과 중복 이벤트 방지.
- D5: 기존 수동 project v1 regression, AI rig가 포함된 프로젝트 저장/불러오기/다른 프로젝트/내보내기 취소. 독립 HTML 및 최종 전용 폴더를 서버 종료한 뒤 offline Chromium/Edge `file://`로 확인. 모든 asset 요청 local only(토큰/CLI/MCP 미포함), FPS 15/30/60 제한 측정, pause/resume 후 time gap·CPU/GPU/audio 동작 검증. 1920×1080·2560×1080 및 4K 테스트, 창 크기 변경과 DPR, 멀티 모니터, 숨김 탭/화면 멈춤, WebGL loss; 메모리/프레임/CPU/GPU를 고정 장면으로 baseline 대비 적어도 30분 측정. 30fps 목표에서 일시정지 중 업데이트·입력·오디오 중단 및, 사용 가능한 Windows 환경에서 실 Wallpaper Engine Editor/Apply로 테스트. 수치는 실제 측정값만 기록.
- D6: 별도 승인된 대형/다캐릭터/고급 효과 테스트. 복잡한 single image로부터 논문/수동 리거 수준의 완전 자동 결과를 보장하지 않는다.


### 18.9 다중 CLI 및 독립 이미지 제공자 — Codex 없는 사용자도 동일 제작 경험 (필수)

**기준 코드의 현재 상태**: `apps/server/providers.ts`의 `detect()`는 Codex 인증/카탈로그를 확인하고 `claude`, `gemini`, `grok`, `cursor-agent`, `agy`의 경로 존재만 검사한다. 실제 `request.provider`는 `codex|mock`이고 `productionTurn`은 Codex 로그인 및 app-server 기능에 고정된다. `apps/server/images.ts`의 `imageRequest.provider`는 `codex|api`이다. `api`는 현재 OpenAI 텍스트→이미지 생성만 호출하며 참조 첨부 0개·1536×1024 제약이 있다. 따라서 현 시점 다른 CLI로 실제 대화/분절·복원까지 된다는 뜻이 아니다. 이전 문서의 "6종 연결"은 목표이며 미구현 부분을 이 설계의 필수 작업으로 승격한다.

**공통 제공자 등록 구조** (후속 구현의 필수 계약, 아래 이름은 제안):
- `ConversationProvider`/ `VisionProvider` registry: `codex`, `claude`, `gemini`, `grok`, `cursor`, `antigravity`, `mock`, 필요시 사용자 선택의 공식 직접 API adapter. 각 ID의 `detect`, `authenticateStatus`, `capabilities`, `listModels`, `listEfforts`, `chat`, `analyzeImage`, `proposeRigOps`, `cancel`. 이미지 입력 미지원 모델은 텍스트 계획만 가능하고 비전 분석은 독립 모델/수동 계획에 연결. 모델·추론 카탈로그 및 인증 상태를 global Codex 변수에 저장하지 않고 provider+account/session별로 격리. provider의 오류/중지/재인증 상태 역시 서로 영향 없음. API/CLI 연결법과 계정 이름은 사용자 선택을 유지. CLI 미지원·미설치 모델은 자동 전환하지 않는다.
- `ImageProvider` registry: `codex-imagegen`(구독 경로 실제 확인), `openai-images-api`(별도 키, 현재는 텍스트→이미지; 복원에는 공식 이미지 edit adapter 추가 필요), `gemini-images-api`(별도 키 및 지원되는 생성/참조 편집 API 실제 검증 필요), 향후 CLI native image generation adapter(공식 기능과 권한 확인 시), `manual-import`(기존 PNG/PSD/파트 파일 등록). 다른 이미지 API는 공식 문서·자격증명·제한·실제 파일 응답 검증 후 추가. 사용자 선택 없는 자동 호출·Gemini 또는 유료 API로 몰래 대체 금지. API 키 저장/로그/네트워크 전송 관련 기존 지침 그대로 적용. Local GPU 확산 모델 없이 실행하는 방식 B를 유지.
- 단계별 `ProviderCapability`: authInstalled/authenticated, executionMode, text, imageInput, structuredOutput, nativeImageGenerate, referenceImageEdit, trueMaskEdit, transparentOutput, maxAttachments/bytes, resolutionOptions, modelCatalog, effortOptions, streaming, cancellation, usageReporting, source/version/lastVerified. 각 기능 상태는 `unknown / unavailable / ready / error`; 텍스트 대화 가능을 이미지 생성 성공으로 혼동 금지. `mock`은 모의 테스트 상태만, 수동 모드는 외부 AI 비용 0. 텍스트 JSON을 생성할 수 있어도 실제 이미지 볼 수 있거나 편집 가능하다고 간주하지 않는다.
- 작업 계획 및 결과는 자체 타입 `PlanRequest -> PartPlan / RigOpsProposal`, `ImageEditRequest -> VerifiedImageArtifact`, `RepairRequest`, `Provenance`를 사용. 모든 adapter 결과는 동일 Zod schema/콘텐츠 해시/좌표·마스크 검증 및 승인 이벤트를 통과해야 함. 기존 `provenance.provider`의 codex|api 하드코딩을 버전 호환 마이그레이션하여 providerId, 작업 목적, model, effort, account 유형(비민감), input/output digest, 비용 형태를 저장(토큰/계정 키/개인 정보 금지). **OpenBone·이미지 보정·export는 provider 인증 상태에 종속되지 않는다.** 생성 결과와 승인된 asset을 섞어 쓰되 provenance는 개별 보존.
- 도우미에서 "대화·분석 AI"와 "이미지 생성·복원 AI"를 별도 드롭다운으로 선택. 예시: **Claude Code(분석/계획) + Gemini 이미지 API(그림·복원) + OpenBone(리깅)**, **Gemini CLI(분석) + OpenAI Images API(참조 edit 지원 검증 후) + OpenBone**, **Grok/Cursor/Antigravity의 텍스트 계획 + 사용자가 직접 준비한 투명 파츠 + OpenBone**, **Codex CLI(비전 및 구독 ImageGen)**, **모든 AI 연결 없이 직접 PNG/파트·마스크·메쉬 및 상태머신 편집 + OpenBone**. 추가 비전 모델이 필요한 경우 명시적 선택 후만 호출. 어떤 경우에도 Codex 설치가 전제되지 않는다. 생성/복원 능력이 부족할 때에도 기존 에셋 편집·애니메이션·상호작용·HTML 출력은 가능해야 한다.
- **CLI별 실기 지원**: 이름/실행 파일은 설치 버전별 변경 가능. Claude Code [CLI reference](https://code.claude.com/docs/en/cli-reference), Gemini CLI [headless](https://geminicli.com/docs/cli/headless/), Grok Build [headless docs](https://github.com/xai-org/grok-build/blob/main/crates/codegen/xai-grok-pager/docs/user-guide/14-headless-mode.md) 및 [Cursor/Grok CLI 통합 변경](https://grok.com/product/build/changelog)을 참조. Cursor와 Grok의 실행 파일/이전 계정 연결/공식 지원 경로는 설치 버전으로 구별; 동일 shim을 중복 지원으로 표시하지 않는다. Antigravity는 공식 CLI의 headless/auth/출력 계약 및 제한을 따로 검증. 어느 경우든 공식 CLI 로그인/계정 정책, project-scoped 환경, 입력 파일 격리·tool allowlist·read-only·취소/정리 적용. 임의 `--force`/`--yolo`/무제한 권한 옵션 금지. 공식 제한된 자동화 경로가 없다면 해당 capability는 미지원으로 안내하고 수동 흐름 제공. CLI 하나마다 model/reasoning 기능을 동일하게 꾸며내지 않는다.
- **검증/릴리스 필수 조건**: (1) Windows에서 Codex 없는 PATH/로그아웃으로 시작하여 다른 제공자 선택, mock CLI 비전 JSON → 이미지 참조 edit mock/수동 파트 → OpenBone 리깅 → 클릭 상태머신 → offline HTML/WE 폴더 export 전체 성공; (2) 6개 CLI adapter 계약 fixture에서 설치 탐지·인증/모델/추론·제한 권한·첨부·결과/교체/취소/실패 처리; (3) 실제 비-Codex 제공자 중 최소 Claude 또는 Gemini 한 종으로 사용자 허용 범위 내 분석·제안 단계를 실기 검증하고 다른 이미지 provider 또는 수동 파일과 연결하여 제작 완료; (4) 목표 6종에 대해 각각 실제 설치 버전·검증 날짜·기능별 지원 행렬과 실패 원인 문서화, 확인되지 않은 기능은 완료로 표시 금지; (5) 원본 프로젝트와 생성 기록이 다른 제공자로 변경되어도 정상 저장/불러오기/재편집, 기존 승인된 이미지로 Codex 없이 재생/출력; (6) 외부 호출이 없는 상태에서 mock+수동 모드의 전 단계 및 동일 scene 계약 검사. 다른 제공자의 실제 기능 검증을 사용자에게 요구하는 경우 그 계정은 사용자가 직접 선택/로그인; 비전/이미지 토큰·비용은 독립 안내. **다른 CLI를 탐지하는 것만으로 다중 제공자 구현 완료로 판단하지 않는다.**

**게이트**: Codex 미설치·로그아웃 상태에서 비-Codex 완성 워크플로를 검증하고, 6종 제공자별 실제·미확인·미지원 기능을 구분하여 표시(§18.9). 사용자에게 D0~D5의 증거(원본 비교 이미지, 프레임 미리보기, 테스트표, 실패/미지원 목록, 내보내기 검증)를 전달한다. Windows 테스트 및 실제 Wallpaper Engine 적용 확인 전 main merge·배포 요청 없음. 본 설계 브랜치는 우선 `PLANS.md`만 변경하며, 후속 구현자는 milestone별 별도 commit과 검증을 수행한다.

## 19. Dive 구현 결과 (2026-12-26, 1차 통합)

이 절은 PART V의 설계에 따라 구현한 현재 단계의 실제 기능과 보류 항목을 기록한다. 구현은 `Dive` 브랜치(47a5a77 설계 기준)에 한정한다.

| 단계 | 구현 증거 | 보류/조건 |
| --- | --- | --- |
| D0/D1 | 6개 CLI 등록 및 제한된 어댑터(`other-providers.ts`), 별도 이미지 API(`image-providers.ts`), 사용자 선택 및 수동 모드; `decomposition.ts`의 좌표·마스크·원본 소유권, 합성 QA | 실제 계정/설치 버전에 따른 인증·안전 플래그·이미지 지원 검증 필요. Codex/Claude/Gemini 비전 경로, Grok/호환 Cursor/Antigravity 텍스트 경로. 각 공급자별 모델 목록·추론은 확인 가능할 때만 사용자 제어 |
| D2 | 가림 관계가 명시된 불투명 앞부위 뒤 픽셀만 복원. 별도 이미지 제공자 또는 수동 PNG, 결과 후보를 15분 격리한 후 크기/정렬 승인. 생성·원본 및 합성 RGBA 검증. 한 번의 생성으로 복원 후보 검토·정렬 반복 가능 | 전용 See-through 가중치 사용 안함. 새로운 그림의 실제 의미 분절 정확도와 숨은 부위의 자연스러움은 원본별 사용자 검수 및 실제 AI 모델에 의존 |
| D3/D4 | MIT OpenBone 0.6.0 실제 `planAutoRig`/`applyAutoRig`/mesh trace/autoWeights·`setKeys` 및 native 상태 머신, RigPreview, 뼈대 pose 및 실제 제한 op AI 수정·승인. Idle/호버/Click/복귀 동작, 눈 파트 blink와 tail/hair 가중 메쉬 | 완전한 인체/얼굴·입술 표정 및 다각도·고급 IK·리타깃·새 상태/클립 자유 저작 등은 후속 과제. 모든 기획 프롬프트의 자유로운 motion이 자동으로 지원된다는 뜻은 아님 |
| D5 | 스키마 v2의 승인 rig와 v1 이전 프로젝트 호환, undo/redo/save/load/backup, native standalone HTML 다운로드, 통합 WE용 별도 FPS-aware runtime. 상대 파일/data URI로 file:// 환경에서 WebGL2 및 Canvas2D 검증. 최종 출력은 렌더용 승인 텍스처만 포함 | Windows 실제 게임 엔진 장시간 성능 미검증. 자동 atlas pack/다중 해상도 최적화와 .skel 등 변환, 소리·전체 2.5D 자유 얼굴 방향은 범위 밖. 최대 3개 visible rig 및 픽셀/메쉬 상한 |

단계별 테스트와 사용자용 안내는 [docs/TESTING.md](docs/TESTING.md), [docs/DIVE.md](docs/DIVE.md), [docs/PROVIDERS.md](docs/PROVIDERS.md)를 따른다. Windows 사용자 구독을 동의 없이 사용하지 않는다. 나머지 CLI의 미지원 기능이 존재하더라도 수동 및 독립 이미지 제공자 경로는 차단하지 않는다. main / 기존 작업 브랜치는 변경하지 않으며 실기 확인 후 별도 머지한다.

## 20. Windows 실기 후속: 사용자 정의 애니메이션과 영역별 반응 (2026-12-26)

- 실제 사용자가 투명 캐릭터 생성, 의미 분절, Idle/눈깜빡임/꼬리·옷·머리카락 움직임과 합성을 확인했다. 분리된 시트를 넣었을 때 자동 조립할 수 없는 점은 별도 후속 과제다.
- 기존 4개 기본 상태는 유지. OpenBone의 실제 createAnimation/addInput/addState/addTransition과 기존 setKeys를 사용하여 0.2~12초 사용자 클립 최대 8개, 독립 좌클릭 영역 최대 16개를 등록한다. 클릭은 우선순위/재실행 대기/동작 종료 후 복귀 조건을 준수하며 기존 효과와 분리한다. AI는 직접 고른 애니메이션만 수정하고 다른 클립과 setup pose는 건드리지 않는다. 텍스트 AI 없이 수동 키 편집도 제공.
- 결과물의 저장/백업·재로드, 다중 클릭·쿨다운·중첩·실제 OpenBone 상태 전이 및 offline WE 호스트를 자동 검증한다. 실제 사용자 PC·AI 계정 및 WE 실기 완료 전 main 반영 금지. 전체 내보내기에 영역 매핑 포함, 공식 단독 HTML은 기본 native 검수용으로 유지.

## 21. Windows 실기 후속: 복원 파트 조립과 Dive 작업 에이전트 (2026-12-26)

### 관찰 및 설계 원칙

사용자의 실제 만세 모션 검사에서 원래 그림의 가려진 몸통·관절·옷 내부가 드러나면서 빈 공간이 보이고, 부정확한 다각형 경계가 다른 부위의 픽셀까지 옮기는 문제가 나타났다. 기존 분절은 원본 보존에는 적합하지만 큰 자세 변화에 필요한 숨은 그림을 만들 수 없다. 이 문제를 원본 손실이나 전체 캐릭터의 무조건적인 재생성으로 덮지 않는다.

- 기존 원본 폴리곤 분리/부분 복원 경로는 유지한다. 별도로 원본 참조를 기반으로 투명한 독립 파트 시트를 만들고, 각 파트를 실제 알파 연결 영역으로 분리하여 원본 자세에 조립한다. 보이지 않았던 몸통·관절·팔·다리도 겹칠 여유를 갖는 독립 이미지로 구성하도록 요청한다. 원본 원점·관절·상하관계·앞뒤 순서의 정합은 별도 계획에서 확인한다.
- 원본은 불변이고 재현 시트는 새 파생 에셋이다. 재구성은 예측된 새 픽셀이므로 기존 픽셀 일치 QA와 별개로 표시한다. AI의 이미지 결과와 조립 계획은 사용자 검수를 요구한다. 잘못된 세그먼트, 배경, 조립 위치를 수정·거절할 수 있어야 한다. 잘못된 파트와 부모를 승인하면 품질이 저하될 수 있으며 원본과 완전히 같은 외관은 보장하지 않는다.
- 실제 Dive 에이전트: 독립 대화 AI/이미지 제공자 설정을 재사용하고, 사용자의 자연어 목표를 현재 프로젝트와 편집기 상태에 맞는 검증된 작업 계획으로 바꾼다. 허가된 편집기 명령만 실행하고 파일·브라우저 외부 접근·eval·임의 코드/경로는 제공하지 않는다. 기존 개별 기능의 승인 및 검증을 자동화로 우회하지 않는다.
- 상단 플로팅 채팅은 접어도 현재 상태와 실제 단계 진행률 및 작업 이름을 확인할 수 있다. 필요한 입력과 승인에서만 실행을 멈추고, 해당 UI를 붉은 화살표로 강조한다. 중단·오류·완료를 구분하고 사용자 편집을 영구 손상시키지 않는다.
- 모의 제공자와 브라우저 테스트로 기능 호출, 실제 편집기 조작, 입력/승인 중지, 입력 재개 및 중단, 원본 보존과 회귀를 검증한다. 실제 ImageGen 생성 품질과 사용자의 Windows/구독 환경·WE 실기 결과는 별도 검증으로 남긴다. main은 수정하지 않는다.


## 22. 실제 ImageGen 시트의 미세 알파 처리와 진단 (2026-12-26)

- 실기에서 투명한 복원 시트(1536×1024)가 알파 1 이상 기준으로 6,221개의 연결 조각이 되어 512개 제한을 넘었다. 알파 16/255 기준 실제 독립 영역은 33개였다. 기존 정상 시트의 조각 ID는 변경하지 않으며, 인식 실패에 한하여 안전한 알파 코어·인접 경계 복원을 사용한다. 원본 바이트 보존, 제외된 픽셀 수 공개, 후보 다운로드 및 재가져오기, 32개 리깅 파트 이내 의미 단위 그룹화를 유지한다. 실제 사용자 PNG는 회귀 검증에만 사용하며 저장소에 포함하지 않는다.
- 플로팅 Dive 제목 표시줄의 포인터 및 키보드 이동, 화면 크기 변화/접기·펼치기 경계 보정, 같은 탭 위치 유지를 검증한다. 사용자가 기존 Idle 모션 조정을 요청하면 새 동명 클립이 아닌 기존 타임라인을 변경하고, 전체 캐릭터 클릭은 유효한 파트의 결합 사각형으로 매핑한다.
- 로컬 진단 파일은 요청 상관 ID와 시작/종료/소요시간/HTTP 결과, 선택 제공자, 알파 정리·조립·리깅 요약 및 제한된 오류 분류를 기록한다. 로그 파일 크기와 보존 개수를 제한하고 실패해도 제작을 방해하지 않는다. 프롬프트, 입력·생성 이미지, 키/토큰, 프로젝트 식별자, 절대 경로 및 오류 스택·원문은 저장하지 않는다. 사용자 안내: [docs/diagnostics.md](docs/diagnostics.md).

## 23. 사용자용 Windows 서버 실행기

- Windows x64 Go 표준 라이브러리 네이티브 GUI: 프로젝트 폴더 확인·선택, 현재 공식 origin 추적 브랜치 업데이트 확인 및 별도 적용 승인, 실행 버튼에 Node.js/npm 환경 및 잠금 파일 기반 설치·빌드·기존 start.bat 실행을 연결한다.
- 원격 상태만 확인하는 fetch와 실제 적용을 분리한다. 로컬 변경·갈라진/앞선 브랜치·확인 이후 변경·다른 원격·실행 중인 서버를 보호한다. 확인된 커밋으로 fast-forward만 수행하며 강제 stash/reset/clean, 임의 스크립트 실행, 관리자 권한 상승이나 사용자 데이터 변경을 하지 않는다.
- 소스 및 Windows CI에서 x64 GUI 바이너리와 체크섬을 빌드한다. 코드 기반 테스트, Windows native 버튼 생성 및 실제 배치 실행 fixture로 검증하며 실제 사용자 환경은 별도 확인한다. 정식 자동 업데이트 채널/서명된 설치 프로그램은 후속 작업. 기존 수동 실행은 유지한다.
