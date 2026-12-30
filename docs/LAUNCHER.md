# Wallpaperdive Windows 서버 실행기

Windows 10/11 x64용 네이티브 실행기입니다. 기존 로컬 웹 편집기는 그대로이며, 실행기는 Electron이나 별도 .NET 런타임을 요구하지 않습니다. 기존 Node.js 22.17 이상/npm이 서버에 필요하고 Git 업데이트에는 Git for Windows가 필요합니다.

## 사용

1. GitHub Actions의 **Windows launcher** 워크플로에서 `WallpaperdiveLauncher-win-x64` 빌드 아티팩트를 내려받아 별도 폴더에 압축을 풉니다. 또는 검증된 실행기 파일을 받아 사용하세요. 아티팩트에는 EXE만 포함되며 SHA-256은 워크플로 실행 요약에서 확인할 수 있습니다. 이전 ZIP에 동봉된 README와 체크섬은 프로젝트 폴더로 복사하지 마세요.
2. `WallpaperdiveLauncher.exe`를 `start.bat`과 `package.json`이 있는 Wallpaperdive 저장소의 루트에 넣습니다(예: `C:\Wallpaperdive`). 다른 위치에서 실행했을 때는 **폴더 선택**으로 기존 설치 위치를 지정할 수도 있습니다.
3. **업데이트 확인**: 공식 origin의 모든 원격 브랜치를 fetch하고 각 브랜치 HEAD의 커미터 시간을 비교하여 가장 최근 커밋을 찾습니다. 현재 main/SAM 등 브랜치와 무관합니다. 시간 동률에는 현재 브랜치를 우선하고, 그 외에는 이름순으로 결정합니다. 정식 릴리즈 게시가 필요하지 않습니다. 새 버전이 있고 변경 사항이 없으면 적용할지 묻습니다. 같은 브랜치는 확인한 SHA로 fast-forward하고, 다른 최신 브랜치는 명시적인 전환 승인 후 기존 로컬 브랜치와 커밋을 그대로 남겨 둔 채 전환합니다. 대상 로컬 브랜치가 앞서거나 갈라져 있으면 자동 적용하지 않습니다.
4. **실행**: Node.js/npm을 확인합니다. 필요한 경우 잠금 파일 기반 `npm ci`를 수행하고 현재 소스로 `npm run build`를 실행한 뒤 실제 `start.bat`을 새 서버 콘솔에서 실행합니다. 배치 파일이 기존 방식대로 기본 브라우저를 엽니다. 첫 실행은 패키지 설치 때문에 시간이 걸릴 수 있습니다.
5. 에디터의 상단 **저장됨**을 확인하고 서버 콘솔에서 Ctrl+C로 서버를 종료합니다. 배치 파일의 pause가 남으면 키를 한 번 누르거나 해당 콘솔을 닫으세요. 실행기는 콘솔이 종료되면 다음 실행을 허용합니다. 실행기 자체를 닫아도 서버를 강제 종료하지 않습니다.

설치·빌드에 실패하면 구체적인 오류가 실행기 하단에 보이고 서버 시작을 중단합니다. 기존 수동 `start.bat` 및 PowerShell 실행 절차는 계속 사용 가능합니다.

## 선택 사항: 로컬 분절 엔진 관리

새 실행기에서 **분절 엔진** 버튼을 누르면 모델 선택·설치 창이 열립니다. 설치가 완료된 엔진은 ✅로 표시됩니다. 권장 사양, 모델 크기와 공식 프로젝트·다운로드 출처가 제공됩니다. **다운로드**를 누르면 Git 밖의 `%LOCALAPPDATA%\Wallpaperdive\Engines`에 필요한 공통 런타임과 모델이 설치됩니다. 별도 Python/CUDA 설치, 브라우저에서 직접 다운로드하거나 파일 이동할 필요가 없습니다. 파일 무결성과 실제 로컬 추론 검증 후에만 설치 완료가 표시됩니다. 첫 설치된 엔진이 자동 선택되며, 다른 엔진은 **이 엔진 사용**으로 선택하세요. 설치 중에는 실행과 업데이트가 잠깁니다.

분절 모델은 Git 업데이트로 다시 다운로드하거나 삭제되지 않습니다. Windows에서 DirectML이 가능한 경우 SAM2.1이 사용을 시도하고, 사용할 수 없으면 CPU로 실행합니다. 그래픽카드 가속은 사용자 PC에서 확인해야 합니다. [엔진 설치·출처·기술 계약](segmentation-engines.md) · [제작 가이드](SAM.md).

기존 Dive 테스트 설치본에서 SAM 브랜치로 한 번만 전환하려면 서버 및 실행기를 종료하고, 로컬 변경이 없는 상태에서 `git fetch origin`, `git switch --track origin/SAM`을 실행합니다. 이미 SAM 브랜치를 만들었다면 `git switch SAM`을 사용합니다. 이후 SAM 브랜치에서 빌드된 새 실행기 EXE로 교체하고 기존 실행기를 사용하듯 업데이트·실행하세요.

## 업데이트 보호

- 공식 `enversel/Wallpaperdive` origin만 허용합니다. 모든 원격 브랜치를 비교하며 origin/HEAD 별칭은 제외합니다. 단일 브랜치 clone이나 삭제된 기존 추적 브랜치에도 대응합니다. 로컬 수정/추적되지 않은 다른 파일, 대상 브랜치의 앞선 커밋 또는 갈라진 이력, detached HEAD, 다른 원격 저장소에는 자동 적용하지 않습니다. 실행기 EXE와 이전 패키지의 루트 체크섬 파일은 Git에서 제외합니다. 이전 커밋에서 처음 업데이트할 때 체크섬 파일 때문에 차단되면 그 파일만 프로젝트 밖으로 옮기세요.
- 확인된 SHA를 적용 직전에 재검사하고 `git merge --ff-only`로만 갱신합니다. 다른 최신 브랜치로 전환할 때는 따로 확인하며 로컬 브랜치 이력과 무시된 파일을 보존합니다. 강제 reset/clean/stash, 관리자 권한 상승은 하지 않습니다.
- 지정 로컬 포트(PORT 환경 변수, 기본 4731)에 서버가 이미 실행 중이면 새 서버 시작과 업데이트 적용을 거부합니다. 프로젝트 데이터는 기존 `%LOCALAPPDATA%\Wallpaperdive` 또는 `WALLPAPERDIVE_HOME`에 그대로 보존합니다. 업데이트 전에 중요한 프로젝트는 편집기에서 백업하세요.
- 소스 ZIP으로 설치한 사용자는 Git 업데이트 확인만 제한됩니다. 실행은 가능합니다. 정식 서명 설치 프로그램 및 소스 ZIP 자동 업데이트는 후속 작업입니다. 최근 개발 브랜치 기준이며 정식 릴리즈의 안정성 판단을 대신하지 않습니다. 새 브랜치가 실험 중인 버전일 수 있으므로 브랜치 이름과 커밋을 확인하고 승인하세요.
- 현 개발판 EXE는 서명된 설치 프로그램이 아닙니다. 제작한 소스와 일치하는 GitHub Actions 빌드 및 실행 요약의 SHA-256 체크섬을 확인하세요. 시스템 보안 경고를 무시하거나 보호 설정을 비활성화하지 마세요.

## 직접 빌드 (개발자)

Go 표준 라이브러리만 사용합니다(Go 1.24 이상; CI는 고정 1.27.5). Windows PowerShell에서:

```powershell
cd launcher
go test ./...
go build -trimpath -buildvcs=false -ldflags="-s -w -H windowsgui -buildid=" -o ..\WallpaperdiveLauncher.exe .
```

Linux/macOS 크로스 빌드:

```bash
cd launcher
go test ./...
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -buildvcs=false -ldflags="-s -w -H windowsgui -buildid=" -o ../WallpaperdiveLauncher.exe .
```

Windows CI는 Git fast-forward/오류 조건과 설치/빌드 로직의 테스트, 네이티브 버튼 생성과 실제 배치 실행 테스트, x64 GUI 바이너리 빌드 및 창 생성 smoke test를 수행합니다. 사용자 PC의 Node.js/Git 환경과 실제 브라우저 동작은 별도 확인이 필요합니다.

## 공개 Setup 설치 (v0.1.0)

공식 GitHub Releases의 `Wallpaperdive-Setup.exe`는 별도의 관리자 권한 없이 Windows 10/11 x64의 `%LOCALAPPDATA%\Programs\Wallpaperdive`에 설치됩니다. 다른 빈 폴더를 선택할 수도 있습니다. 공식 Node.js 22.x Windows x64와 npm을 앱 내부의 `runtime\node`에 동봉하므로 시스템 Node.js/Git 설치나 PATH 변경은 필요하지 않습니다. 최초 실행 시 잠금 파일 기반 npm 패키지 다운로드에 인터넷 연결이 필요합니다. AI/분절 및 업스케일 모델은 동봉하지 않으며 필요한 경우 실행기에서 따로 받습니다.

릴리즈 설치판의 **업데이트 확인** 버튼은 공식 GitHub Releases만 엽니다. 새로운 Setup 설치로 업데이트하며, 실험적인 개발 브랜치로 자동 전환하지 않습니다. 이전 Git 체크아웃의 실행기를 통한 개발 브랜치 갱신 방식은 유지됩니다.

Setup은 별도 폴더의 기존 프로젝트와 모델 데이터를 보존합니다. 기본 데이터 경로는 기존의 `%LOCALAPPDATA%\Wallpaperdive`입니다. 기존 Git 체크아웃과 관리되지 않는 비어 있지 않은 폴더에는 설치하지 않습니다. 앱 제거는 설치된 앱 파일 및 생성된 앱 내부 종속성·빌드 캐시만 삭제하며 프로젝트/모델 데이터를 삭제하지 않습니다. 사용자 지정 모델 폴더도 설치 폴더 밖에 두는 것을 권장합니다.

Setup은 현재 서명되지 않았습니다. 공식 GitHub 릴리즈의 파일과 함께 배포되는 `SHA256SUMS.txt`를 확인하세요. 보안 보호 기능을 끄지 마세요.

릴리즈 워크플로는 main의 설치 파일 변경 또는 수동 실행 시 정확한 커밋을 패키징하고 Windows에서 설치·실행·제거 및 데이터 보존을 검증한 후, 동일 버전이 없을 때만 GitHub Releases에 **미게시 초안**을 작성합니다.
