# Wallpaperdive v0.1.0 — 첫 공개 프리뷰 / First public preview

**Windows 10/11 x64** · MIT · 로컬 웹 월페이퍼 제작 도구

## 주요 기능 / Highlights

- STR See-through: NF4/BF16, group_offload, 분절 및 가려진 영역 복원.
- 원본 좌표 레이어/마스크 편집, 레이어 나누기, 선택적인 보완 복원.
- Real-CUGAN 및 Real-ESRGAN 텍스처 업스케일(별도 모델 다운로드).
- OpenBone 자동 리깅, 자연어 모션/표정, 웹 월페이퍼 내보내기, 시계와 클릭 이미지 효과.
- 내보낸 웹 월페이퍼는 인터넷이나 AI 계정 없이 Wallpaper Engine에서 사용할 수 있는 형식입니다.

## 설치 / Installation

1. `Wallpaperdive-Setup.exe`를 내려받고 실행합니다. `SHA256SUMS.txt`로 파일 무결성을 확인할 수 있습니다.
2. 기본 설치 폴더는 `%LOCALAPPDATA%\Programs\Wallpaperdive`이며, 다른 비어 있는 폴더를 선택할 수 있습니다. 기존 개발용 Git 저장소나 개인 데이터 폴더를 덮어쓰지 않습니다.
3. 시작 메뉴의 Wallpaperdive 실행기를 열고 **실행**을 누릅니다. Node.js와 npm이 동봉되어 별도 Node/Git 설치가 필요하지 않습니다. 최초 실행 시 npm 패키지를 받기 위한 인터넷 연결이 필요합니다.
4. AI 및 분절 모델은 선택 사항입니다. 실행기의 **분절 엔진 선택 / 다운로드**에서 필요한 모델만 받습니다.

설치 프로그램은 서명 인증서를 사용하지 않은 공개 프리뷰입니다. 공식 GitHub에서 받은 파일과 SHA-256을 확인하세요. Windows 보안 보호 기능을 해제할 필요는 없습니다.

설정의 앱 제거 또는 Setup이 만든 제거 프로그램으로 앱을 제거할 수 있습니다. 기본 프로젝트·모델 데이터는 별도의 `%LOCALAPPDATA%\Wallpaperdive`에 유지됩니다. 사용자 지정 데이터 경로도 삭제하지 않습니다. 설치판 업데이트는 공식 Releases의 다음 Setup을 통해 진행하며, 개발 브랜치로 자동 전환하지 않습니다.

## 제한 / Limitations

- 실제 Codex CLI 기반 제작은 제작자 환경에서 성공했습니다. Claude, Gemini, Antigravity 등 다른 CLI의 실제 계정·최신 버전 호환과 외부 이미지 API는 실험적입니다.
- 캐릭터 품질 또는 GPU 가속 성능을 보장하지 않습니다. Windows CI의 설치와 로컬 서버 검증은 실제 GPU 환경이나 Wallpaper Engine 클라이언트 실기 검증을 대체하지 않습니다.
- AI 사용량 및 비용은 사용자가 선택한 제공자·계정의 정책을 따릅니다. 수동 편집에는 계정이 필요하지 않습니다.

[사용법 / User Guide](https://github.com/enversel/Wallpaperdive/blob/main/How%20to.md) · [제공자 설정 / AI providers](https://github.com/enversel/Wallpaperdive/blob/main/docs/PROVIDERS.md)
