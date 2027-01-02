<p align="center">
  <img src="docs/wallpaperdive-logo.svg" alt="Wallpaperdive 로고" width="120" height="120" />
</p>
<h1 align="center">Wallpaperdive</h1>
<p align="center">
  <strong>Bring your illustrations to life.</strong><br/>
  한 장의 그림에서 시작하는 AI 인터랙티브 배경화면 스튜디오
</p>

<p align="center">
  <strong>한국어</strong> ·
  <a href="README.en.md">English</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe"><img alt="Windows 설치 파일 다운로드" src="https://img.shields.io/badge/Download-Windows%20Setup-087CD1?style=for-the-badge&logo=windows&logoColor=white"/></a>
  <a href="How%20to.md"><img alt="사용법" src="https://img.shields.io/badge/%EC%82%AC%EC%9A%A9%EB%B2%95-Guide-43C6AC?style=for-the-badge"/></a>
</p>
<p align="center">
  <a href="https://github.com/enversel/Wallpaperdive/releases"><img alt="GitHub releases" src="https://img.shields.io/github/v/release/enversel/Wallpaperdive?label=Release&color=43C6AC"/></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-0078D4"/>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-7ECF88"/></a>
  <img alt="UI languages: 10 (source preview)" src="https://img.shields.io/badge/UI-10%20languages-5B6270"/>
</p>

<p align="center">
  <a href="How%20to.md">📖 사용법</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/releases">📦 릴리즈 및 설치 파일</a> ·
  <a href="https://github.com/enversel/Wallpaperdive/issues">💬 오류 제보 및 기능 제안</a>
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" alt="Wallpaperdive로 제작한 인터랙티브 캐릭터 배경화면 예시" width="900"/>
</p>

## Wallpaperdive란?

Windows에서 일러스트를 직접 편집하고, 캐릭터 리깅과 다양한 움직임·상호작용을 추가하여 **Wallpaper Engine용 Web 배경화면**을 만드는 무료 오픈소스 제작 도구입니다.

로컬 편집기에 AI를 선택적으로 연결할 수 있으며, 원하는 그림과 움직임을 직접 수정하고 검수할 수 있습니다. 완성된 배경화면은 독립적인 HTML 기반 프로젝트로 내보내며, 재생할 때 Node.js·AI 계정·인터넷 연결이 필요하지 않습니다.

> **최신 소스의 다국어 UI (프리뷰):** Windows 표시 언어를 자동 감지하고 상단 🌐 메뉴에서 10개 언어를 선택할 수 있습니다. Launcher와 편집기는 언어 설정을 공유합니다. 현재 공개된 v0.1.0 다운로드 파일과 가이드 스크린샷은 이전 한국어 빌드일 수 있습니다. 일부 전문 기술 진단 및 동적 안내는 영어/한국어 원문이 표시될 수 있습니다.

## 주요 기능

|  | 기능 | 설명 |
| :---: | :--- | :--- |
| 🧩 | **STR 자동 분절·복원** | See-through V3로 캐릭터 부위를 나누고 가려진 면까지 복원. 원본 좌표 편집, 레이어 순서·올가미·가림 마스크 수정, WPDL 및 PSD 저장 |
| 🦴 | **OpenBone 자동 리깅** | 2D 뼈대·메쉬·IK, Idle과 클릭·호버 애니메이션. 자연어 제안은 승인 후 적용 |
| 💬 | **DIVE 채팅** | 자연어로 모션·표정·에셋 제작 요청, 생성 결과 확인 후 적용. 사용자가 선택한 AI 제공자와 연결 |
| 🔍 | **텍스처 업스케일** | Real-CUGAN 2× / Real-ESRGAN Anime 6B, 전후 비교 및 원본 좌표 유지 |
| ✨ | **인터랙티브 배경화면** | 포인터 반응, 하트처럼 떠오르는 사용자 이미지, 비·눈·별·시계·패럴랙스 |
| 📦 | **저장·내보내기** | 프로젝트 백업, OpenBone 에셋 팩, Wallpaper Engine용 독립 Web 프로젝트 출력 |

수동 이미지 편집, 키프레임, 효과와 내보내기에는 AI 계정이 필요하지 않습니다.

<details>
<summary>편집기 스크린샷</summary>

![Wallpaperdive의 노을빛 해안선 편집 화면](docs/studio.png)

</details>

## 시작하기

### 1. 설치

[**Wallpaperdive-Setup.exe 다운로드**](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe)

- Windows 10/11 x64, 최신 Edge 또는 Chrome 권장
- 설치 파일에 Node.js/npm 실행 환경이 포함되어 있어 편집기 실행을 위해 Node.js 또는 Git을 따로 설치할 필요가 없습니다.
- 최초 실행에는 패키지 설치·빌드를 위한 인터넷 연결이 필요합니다.
- 자동 분절·업스케일에 필요한 모델은 실행기에서 원하는 저장 위치에 별도로 다운로드합니다.

설치 프로그램은 기본적으로 `%LOCALAPPDATA%\Programs\Wallpaperdive` 폴더를 생성합니다. 원하는 새 폴더를 지정해 설치할 수도 있습니다. 설치 후 **WallpaperdiveLauncher.exe**를 실행하세요. 일반 설치판의 새 버전은 [릴리즈 페이지](https://github.com/enversel/Wallpaperdive/releases)에서 받습니다.

### AI 없이 바로 체험하기

AI 계정, CLI 설치, 모델 다운로드 없이 기본 샘플을 체험할 수 있습니다. 첫 실행의 패키지 설치·빌드에는 인터넷 연결이 필요합니다.

1. 실행기에서 **실행**을 누르세요. 저장된 프로젝트가 없는 첫 실행에는 **노을빛 해안선** 샘플이 자동으로 열립니다. 이미 작업 중인 프로젝트가 있다면 상단 프로젝트 이름을 클릭하고 **샘플 생성**을 선택하세요.
2. **미리보기**에서 움직이는 구름과 해, 별 효과를 감상하고, 화면 전경의 철길과 전봇대 레이어를 좌클릭해 빛 파티클을 확인하세요.
3. `Esc`로 미리보기를 닫은 뒤 **내보내기 → 전용 폴더에 내보내기**를 선택하고, 생성된 전용 폴더를 여세요.
4. Wallpaper Engine의 **Wallpaper Editor → Create Wallpaper**에 전용 폴더의 `index.html`을 끌어 놓으세요. 파일 목록을 확인한 뒤 **OK**를 누르고 **File → Save**, **File → Apply Wallpaper**로 적용하세요. 내보낸 파일들은 한 폴더에 함께 유지하세요.

### 2. AI와 모델 설정 (선택)

- 캐릭터 자동 분절에는 See-through V3의 NF4 또는 BF16 모델이 필요합니다. PC 사양과 저장 공간에 맞는 모델을 선택하세요.
- **CLI 연결 → CLI 탐지**에서 로그인되어 있는 AI를 찾아 선택합니다. 별도의 CLI 설치가 필요한 경우 [사용법](How%20to.md)을 따라 주세요. npm으로 CLI를 설치하려면 일반 Windows 명령 프롬프트에 Node.js/npm이 설치되어 있어야 합니다.
- Codex CLI는 실제 사용을 확인했고, Claude Code 및 Antigravity 등 다른 제공자는 실제 계정 연동을 추가 검증할 예정입니다. 외부 AI 사용량 및 비용은 각 제공자의 계정과 정책을 따릅니다.
- RTX 3060 12GB에서 BF16 + group offload, 1024px로 시작하는 것을 권장합니다. 실제 사용 시간과 VRAM/RAM 요구량은 이미지와 환경에 따라 달라집니다.

### 3. 첫 배경화면 제작

```text
그림 등록
  → See-through 분절 · 복원
  → 원본 좌표 레이어 편집
  → 파츠 검수 · 선택 복원
  → 업스케일 (선택)
  → OpenBone 리깅 · 애니메이션
  → 배경 · 이펙트 · 인터랙션
  → Wallpaper Engine으로 내보내기
```

스크린샷과 자세한 작업 순서는 **[사용법(How to)](How%20to.md)**에서 확인하세요.

## 문서

| 문서 | 내용 |
| :--- | :--- |
| [사용법](How%20to.md) | 설치부터 완성·내보내기까지 스크린샷 가이드 |
| [STR 제작 가이드](docs/STR.md) | 분절·복원·마스크·WPDL/PSD |
| [AI 제공자 설정](docs/PROVIDERS.md) | CLI 인증·이미지 생성·전송·비용 |
| [내보내기 가이드](docs/EXPORT.md) | Wallpaper Engine Web 프로젝트 / OpenBone |
| [테스트 기록](docs/TESTING.md) | 검증 범위와 알려진 제한 사항 |
| [로컬라이징 계획](docs/LOCALIZATION.md) | 10개 언어 UI·AI·내보내기 구조와 검증 범위 |

<details>
<summary>개발자용: 소스에서 실행</summary>

개발자가 Git으로 소스 코드를 받아 직접 빌드하는 경우에는 Git for Windows와 Node.js 22.17 이상/npm을 별도로 설치해야 합니다.

```cmd
git clone https://github.com/enversel/Wallpaperdive.git
cd Wallpaperdive
npm ci
npm run build
npm start
```

브라우저에서 [http://127.0.0.1:4731](http://127.0.0.1:4731)을 열어 주세요.

</details>

## 첫 릴리즈 안내

**v0.1.0은 초기 공개판입니다.** AI 리깅·복원 품질은 원본 그림과 모델에 따라 다르며, 실제 다양한 Windows 환경 및 외부 서비스 호환성을 계속 검증하고 있습니다. 중요한 프로젝트는 따로 백업하고, AI 요청과 승인 내용을 확인한 후 진행하세요.

## 라이선스 및 감사의 말

Wallpaperdive의 소스 코드는 [MIT License](LICENSE)로 배포됩니다.

- [OpenBone 라이선스](docs/OPENBONE-LICENSE.txt)
- [See-through 엔진 및 모델 안내](docs/SEE-THROUGH.md)
- 외부 모델, AI 서비스 및 원본 이미지·소재는 해당 권리자의 별도 라이선스 및 이용 약관을 따릅니다. 모델 가중치는 이 저장소에 포함되지 않습니다.

Wallpaperdive는 Wallpaper Engine 및 각 AI 제공자와 독립된 프로젝트이며 공식 제휴 제품이 아닙니다.

<p align="center">
  Made for people who love bringing art to life.<br/>
  <a href="https://github.com/enversel/Wallpaperdive/issues">피드백을 남겨 주세요!</a>
</p>
