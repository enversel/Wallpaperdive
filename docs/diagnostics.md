# Wallpaperdive 진단 로그 / Diagnostic log

Wallpaperdive는 로컬 편집기 요청을 진단하는 구조화된 로그(JSON Lines, UTF-8)를 기록합니다. 에디터는 정상적으로 동작하는 동안에도 작업 시작/종료와 주요 검증 단계, 선택된 제공자 종류, 숫자로 표현한 이미지·파트 통계 등을 남깁니다. 로그 작성이 실패해도 이미지 생성·편집 작업은 로그 때문에 중단되지 않습니다.

## 로그 위치

- Windows 기본: `%LOCALAPPDATA%\Wallpaperdive\logs\Wallpaperdive.log`
- `WALLPAPERDIVE_HOME`을 직접 설정한 경우: 그 폴더 아래 `logs\Wallpaperdive.log`
- 환경의 `LOCALAPPDATA`가 없는 경우: 운영체제 홈 디렉터리 아래 `Wallpaperdive/logs/Wallpaperdive.log`

실행 중 로그는 최대 약 1 MiB이며, 최대 3개의 이전 로그(`.log.1`, `.log.2`, `.log.3`)를 함께 관리합니다. `.log.1`이 가장 최근 이전 파일입니다. 이 제한은 Wallpaperdive가 작성하는 로그에 적용됩니다.

PowerShell에서 기본 로그 폴더를 열려면:

```powershell
explorer "$env:LOCALAPPDATA\Wallpaperdive\logs"
```

다른 프로젝트 위치를 사용하는 경우:

```powershell
explorer "$env:WALLPAPERDIVE_HOME\logs"
```

## 로그 수준

기본값은 `normal`입니다. 에디터 요청과 진단 단계를 기록하고, 정상적인 이미지 미리보기 GET 요청은 반복 기록하지 않습니다.

- `errors`: 실패, 취소, 오류 종료만 기록
- `normal`: 기본(작업 및 주요 검증 단계)
- `debug`: 미리보기 요청 등 추가 요청 기록도 포함
- `off`: 새로운 로그 작성 중지

서버를 중지한 뒤 같은 PowerShell 창에서 설정하고 Wallpaperdive를 다시 시작합니다.

```powershell
$env:WALLPAPERDIVE_LOG = "debug"
.\start.bat
```

테스트 후 기본값으로 돌아가려면 서버를 중지하고:

```powershell
Remove-Item Env:WALLPAPERDIVE_LOG -ErrorAction SilentlyContinue
.\start.bat
```

로그에는 UTC 타임스탬프(`ts`), 해당 서버 요청에 한정된 임의 식별자(`request`), 고정된 작업 경로 분류(`route`), 단계(`phase`), 결과(`outcome`), 허용된 제공자 분류(`provider`), 선택적인 오류 종류/코드와 안전한 수치(`stats`)가 포함됩니다. 예를 들어 부위 시트 인식 실패를 진단할 때 알파 임계값, 연결 조각 수, 생략된 픽셀과 이미지 크기 등을 함께 확인할 수 있습니다.

## 문제를 보고할 때

1. 문제가 생긴 화면과 현지 시각을 확인하세요.
2. 가능하면 같은 작업을 한 번 재현한 뒤 최신 로그를 확인하세요.
3. `Wallpaperdive.log` 파일(필요할 때만 같은 실행의 `.log.1` 또는 직전 실행의 `.log.previous`)과 간단한 재현 절차를 보내주세요.
4. 문제의 요청 식별자(`request`)가 같으면 시작, 주요 단계, 종료를 연결해 분석할 수 있습니다.

로그는 고정된 진단 필드만 허용하며 사용자 프롬프트, AI 전체 응답, API 키·인증 토큰, 요청 헤더/본문, 실제 이미지 바이트, 이미지/프로젝트 식별자나 이름, 오류 전문/스택, 개인 절대 경로를 기록하지 않습니다. 로그/스크린샷을 공유하기 전에는 언제나 공개를 원하는 정보만 들어 있는지 확인해 주세요. 로그를 생성하거나 보내기 위한 자동 외부 전송 기능은 없습니다.

---

The logfile is local to the selected storage directory; it is not uploaded. Each successful server start begins a fresh active log, keeping the newest previous-session chunk as Wallpaperdive.log.previous. Within a run it retains an active file and three bounded rotated files. Set `WALLPAPERDIVE_LOG` before server startup to `errors`, `normal` (default), `debug`, or `off`. Logs omit prompts, model messages, tokens, paths, identifiers and image bytes. Share the most recent file plus a short reproduction sequence if you want help diagnosing an issue.

## 편집 화면 오류 및 복원 초안

편집 화면 또는 Dive 작업실의 렌더링 오류는 복구 버튼을 보여 주고 `client-error` 단계에 화면 분류와 허용된 오류 이름만 기록합니다. 오류 메시지·브라우저 스택·사용자 데이터는 전송하지 않습니다.

독립 복원 시트 승인 및 유효한 조립 계획 분석/합성 후 마지막 프로젝트 로컬 복구본을 기록합니다. 저장된 장면은 최종 리깅 승인까지 변경되지 않습니다. 예기치 않은 새로고침이나 서버 재시작 뒤 원본 캐릭터를 선택하고 Dive 작업실 → 독립 시트 조립 → **최근 복원 시트·조립 초안 복구**를 눌러 복구합니다. 모델 호출 없이 PNG와 검증된 계획을 다시 검토할 수 있습니다. 다른 원본을 선택했거나 명시적으로 시트를 거절했다면 해당 복구본을 적용하지 않습니다. 프로젝트 이동용 백업이나 Wallpaper Engine 내보내기에 임시 초안은 포함되지 않으므로 중요한 시트는 PNG도 별도로 보관하세요.

## 분절 계획 응답 오류

`provider-answer`는 AI 응답의 글자 수(`outputCount`)와 바이트 수만 기록합니다. 분석 응답은 최대 180,000자이며, 한도를 넘으면 명시적으로 중단합니다(이전처럼 32,000자에서 JSON을 잘라내지 않습니다). `decomposition-plan`에서 `DECOMPOSITION_JSON_SYNTAX`, `DECOMPOSITION_SCHEMA`, `DECOMPOSITION_GEOMETRY`, `PROVIDER_ANSWER_LIMIT` 등의 오류 코드(응답 크기 초과는 `provider-answer`)와 허용된 필드 분류·0부터 시작하는 파트/점 인덱스 등을 확인할 수 있습니다. 실제로 반환된 잘못된 계획은 현재 로컬 편집기의 JSON 입력란에만 표시하며, 로그에는 기록하지 않습니다. 분석 실패 시 예시 윤곽은 자동 승인될 수 없으며, 유효한 분석 결과 또는 사용자가 수정하고 명시적으로 적용한 계획으로 다시 진행합니다.

- 모델 응답의 JSON 숫자 위치에 벵골어·전각 숫자 등 Unicode 십진 숫자가 들어간 경우 숫자의 값을 보존한 ASCII로 변환하고 다시 엄격하게 검증합니다. 문자열 안의 문자는 변경하지 않습니다. 로그는 변환한 숫자 개수(`normalizedDigits`)와 파싱 오류 위치(`jsonOffset`)만 남기며 응답 원문은 남기지 않습니다. 잘린 응답이나 불완전한 파트는 자동으로 채우거나 재요청하지 않습니다.

## 실행 회차별 초기화
서버 시작(배치파일 또는 런처 실행)이 성공하면 새 Wallpaperdive.log를 시작합니다. 직전 회차 최신 로그는 Wallpaperdive.log.previous 한 개로 보관하고 이전 회차의 회전 파일을 정리합니다. 이번 회차 중에는 기존 1 MiB 회전 제한(.1~.3)을 유지합니다. 포트 충돌로 서버가 시작되지 않으면 기존 활성 로그를 초기화하지 않습니다. 프로젝트/에셋에는 영향을 주지 않습니다.
