<p align="center">
  <strong>한국어</strong> ·
  <a href="docs/how-to.en.md">English</a> ·
  <a href="docs/how-to.zh-CN.md">简体中文</a> ·
  <a href="docs/how-to.ja.md">日本語</a>
</p>

[← README 돌아가기](README.md)

> **v0.1.0 일반 설치판:** [Wallpaperdive-Setup.exe](https://github.com/enversel/Wallpaperdive/releases/latest/download/Wallpaperdive-Setup.exe)로 설치한 후 실행기를 여세요. 첫 실행은 인터넷이 필요합니다. 아래 스크린샷은 기존 개발판의 실행기 화면이며, 새 설치판의 업데이트 확인은 공식 릴리즈 페이지를 엽니다. CLI는 별도 설치·인증해야 하며 npm을 사용하려면 명령 프롬프트에서 Node.js/npm을 이용할 수 있어야 합니다. Gemini 및 Antigravity 등의 전용 인증 프로필은 [제공자 설정](docs/PROVIDERS.md)을 참고하세요.

> 최신 소스는 Windows 표시 언어를 자동 감지하며 실행기 언어 드롭다운 및 편집기 상단 🌐 메뉴에서 변경할 수 있습니다. 아래 이미지는 이전 한국어 화면입니다.

## 0. AI 없이 바로 체험하기

AI 계정, CLI 설치, 모델 다운로드 없이 기본 샘플을 체험할 수 있습니다. 첫 실행의 패키지 설치·빌드에는 인터넷 연결이 필요합니다.

1. 실행기에서 **실행**을 누르세요. 저장된 프로젝트가 없는 첫 실행에는 **노을빛 해안선** 샘플이 자동으로 열립니다. 이미 작업 중인 프로젝트가 있다면 상단 프로젝트 이름을 클릭하고 **샘플 생성**을 선택하세요.
2. **미리보기**에서 움직이는 구름과 해, 별 효과를 감상하고, 화면 전경의 철길과 전봇대 레이어를 좌클릭해 빛 파티클을 확인하세요.
3. `Esc`로 미리보기를 닫은 뒤 **내보내기 → 전용 폴더에 내보내기**를 선택하고, 생성된 전용 폴더를 여세요.
4. Wallpaper Engine의 **Wallpaper Editor → Create Wallpaper**에 전용 폴더의 `index.html`을 끌어 놓으세요. 파일 목록을 확인한 뒤 **OK**를 누르고 **File → Save**, **File → Apply Wallpaper**로 적용하세요. 내보낸 파일들은 한 폴더에 함께 유지하세요.

아래 1~6단계는 AI를 활용한 자동 분절·리깅을 원하는 경우에 진행하세요.

## 1. 실행기

분절 엔진과 업스케일러 모델 다운로드. See-through V3는 필수, 사양에 따라 둘 중에서 선택, 나머지는 비필수

<img width="1321" height="579" alt="1" src="https://github.com/user-attachments/assets/cb17c916-892c-4ff4-86c3-0d9667986865" />
이후 업데이트 확인 및 실행

---

## 2. CLI 연결 화면

  1. Codex CLI
  ```
  npm install -g @openai/codex@latest
  codex login
  codex login status
  ```
  2. Google Antigravity CLI (개인 사용자)
  ```
  curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd
  ```
  이후 새 CMD
  ```
  agy --version
  agy
  ```
  3. Anthropic Claude Code
  ```
  npm install -g @anthropic-ai/claude-code@latest
  claude auth login
  claude auth status
  ```
현재 코덱스는 작동 확인했으며, 다른 서비스 이용자는 되는지 확인이 필요함.

---

## 3. 캐릭터 추가 후 자동 분절

<img width="671" height="922" alt="3" src="https://github.com/user-attachments/assets/66bc8dd5-9aa4-447d-8d55-e58e25bde7f0" />

<img width="1081" height="726" alt="4" src="https://github.com/user-attachments/assets/cd1ef492-afb9-4b10-a8f9-80aa57e0946f" />

<img width="1115" height="787" alt="5" src="https://github.com/user-attachments/assets/3b76ed8d-785c-4dc7-967d-8716ca7e237e" />

1. `열기`를 클릭하면 작업하던 편집 화면 혹은 PSD 파일을 불러와서 재개할 수 있다. 

2. `만들기`를 클릭하면 자동 분절 화면으로 이동한다.

<img width="1119" height="788" alt="6" src="https://github.com/user-attachments/assets/780806c6-12a0-4301-b2a5-b72f0cbbb34a" />
 
분절 엔진 선택, 이후 그래픽카드 성능에 따른 옵션과 해상도 선택

특별한 지시가 필요한 경우 빈칸에 써넣기 (분절 엔진에는 전달되지 않고, 추론 AI에 전달됨) 

See-through 시작

RAM 16GB / RTX 3060 12GB 기준  1024해상도로  12분 정도 걸림. 이미지 크기나 복잡도에 따라 달라질 수 있음

---

## 4. 편집기 화면

<img width="1499" height="906" alt="7" src="https://github.com/user-attachments/assets/2a10a044-2954-4191-b5d8-19e9e738db2f" />

  1. 레이어 목록 (순서 변경 혹은 생성 가능)
  2. 올가미 편집 -
     * 좌클릭 : 새 노드
     * 드래그 : 노드 이동
     * 선 드래그 : 중간에 새 노드 삽입
     * 우클릭 : 해당 노드 삭제
  3. 관절 속에 있는 부분이나 치마, 머리카락 등 자신보다 앞서는 모든 레이어에 의해 가려진 부분들 (대부분 상위 레이어에 의해 자동으로 생성)
  4. 양 팔이나 눈, 다리 등을 독립된 레이어로 나누고 싶다면 마우스 클릭으로 범위 선택
  5. 해당 편집기 저장본 생성
  6. 복원 화면 시작

<img width="923" height="838" alt="9" src="https://github.com/user-attachments/assets/fce87cee-f3b4-4f25-b7af-1f89b4f5e9dc" />
* 레이어를 나눈 후 점을 옮겨 독립된 다리 레이어 생성하는 모습
  
---

## 5. 복원 확인
<img width="1106" height="782" alt="10" src="https://github.com/user-attachments/assets/81bb3cf9-23d2-44c6-acfb-678b340f5fa8" />

왼쪽이 원본 이미지, 오른쪽이 복원 파츠들 혹은 그 조립본, 아래 파츠 목록들을 자세히 볼 수 있으며, 
마음에 안 들 시 해당 파츠만 추가복원 가능 (이미지 생성 CLI가 연결되어 있어야 함)

---

## 6. 이후

업스케일링 확인과 확정
<img width="1098" height="744" alt="11" src="https://github.com/user-attachments/assets/827ac5c1-ae06-4d9e-b540-50247f81c065" />


이후 DIVE 챗에게 '눈 감은 표정 만들어서 연결해줘', 'Idle애니메이션 이렇게 만들어줘', '얼굴 터치하면 눈 감게 head_react 애니메이션 만들어줘'
등등 요청 가능.(추론 모델 연결 필요)
<img width="1611" height="931" alt="12" src="https://github.com/user-attachments/assets/a8d06225-f69a-40e4-bc36-bf2d78737d70" />



https://github.com/user-attachments/assets/e4a14a6d-be0c-4e8b-8123-cfcac7684321

DIVE챗이나  AI도우미에게 원하는 배경 생성을 주문 후 승인

<img width="1603" height="912" alt="14" src="https://github.com/user-attachments/assets/a092f3ee-76b9-4249-8264-59f47918abdc" />

미리보기 확인 이후 내보내기

<img width="1603" height="936" alt="15" src="https://github.com/user-attachments/assets/cc57beda-1bfc-4b87-9312-c3875864c3b1" />
