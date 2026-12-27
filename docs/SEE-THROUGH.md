# See-through 선택형 로컬 분절 (실험적)

Wallpaperdive의 SAM 브랜치는 그대로 유지합니다. 일반 SAM과 EfficientSAM은 CPU/DirectML에서 계속 사용 가능합니다. See-through V3 NF4는 Windows x64, NVIDIA CUDA가 필요한 별도 엔진입니다.

## 설치

서버 종료 → 실행기 **분절 엔진** → **See-through V3 NF4 (CUDA)** → 다운로드 → 검증 완료 후 **이 엔진 사용**.
기존 실행기는 동적으로 엔진 목록을 읽습니다. 모델 및 실행 환경은 Git 밖의 `%LOCALAPPDATA%\Wallpaperdive\Engines` 에 설치합니다. 전용 CPython 3.12.10, CUDA PyTorch 및 고정된 See-through 소스, LayerDiff 3D/Marigold NF4 체크포인트를 설치합니다. 시스템 Python/환경 변수/레지스트리는 바꾸지 않습니다. 두 모델은 약 5.69 GB(5.30 GiB), Python/CUDA 의존성 별도이며 최소 25 GiB 여유 공간을 확인합니다. 확인된 모델 파일은 다운로드 캐시에 유지해 설치 중단 후 다시 사용할 수 있습니다.
설치 완료 표시에는 실제 CUDA 추론 스모크 테스트의 마스크·깊이 출력이 필요합니다. CUDA cuBLAS 초기화를 모델 적재 전에 실행하며 LayerDiff의 태그 임베딩을 한 태그씩 계산하고 CPU로 옮깁니다. 메모리 부족 등으로 스모크 테스트가 실패하면 엔진 저장소의 `see-through-install-error-*.log`에 최근 오류 및 GPU 메모리 수치가 보존됩니다. Windows 12 GB VRAM 권장(8 GB 미검증), RAM 32 GB 권장(16 GB는 실측 필요). Windows의 NF4는 group offload를 끄고, body/head 패스 사이 및 LayerDiff와 Marigold 사이에 캐시를 해제합니다. 이는 공식 저장소의 [동일 오류 보고 #11](https://github.com/shitagaki-lab/see-through/issues/11) 및 [12 GB Windows 실기 보고 #52](https://github.com/shitagaki-lab/see-through/issues/52)를 반영합니다. 같은 모델/가중치와 30 스텝을 유지하며 1280·1024 해상도의 실제 VRAM은 기기별로 다릅니다. 호환 드라이버가 필요합니다. 별도 API 키는 불필요합니다. 공개 모델과 라이선스를 설치하는 것은 최초 다운로드 버튼의 사용자 승인으로 진행됩니다.

## 사용 흐름

1. 캐릭터 원본 PNG를 등록하고 Dive에서 **로컬 SAM / See-through · 가림 복원**을 선택합니다. 선택된 엔진이 See-through이면 위치 힌트 AI 호출 없이 로컬 의미 레이어와 상대 깊이 추출을 승인합니다. 1280 또는 1024 해상도를 선택할 수 있습니다. 긴 변 4096 이하, 종횡비 4:1 이내의 캐릭터 원본을 권장합니다.
2. See-through의 LayerDiff 3D가 생성한 RGBA의 알파와 Marigold 상대 깊이를 원본 크기·중심 패딩 좌표로 역대응합니다. 배정은 원본 알파 양성 픽셀에만 적용하며, 생성 RGB는 폐기합니다. 합성 마스크·깊이·분리 미리보기를 검수하고 원본 색상과 위치가 유지되는지 확인하세요. 미지정 전경은 원본에는 남지만 리깅 파트에서 빠집니다.
3. 허벅지/종아리·TV·인형 등 더 세밀한 분리를 원하면 **선택 영역 SAM 추가 분절**에서 기존 레이어(또는 미배정 원본)를 선택하고 설치된 일반 SAM 엔진과 분절 요청을 지정합니다. AI의 새 파트 위치 힌트를 승인하면 그 새 파트만 로컬 SAM으로 계산합니다. 선택 원본 픽셀 범위 밖은 무시하고 기존 나머지 파트는 유지합니다. 선택 영역에서 미배정된 잔여 픽셀은 기존 파트에 남습니다. Dive 채팅에서도 선택 범위를 지정한 후 세분화를 요청할 수 있습니다. 한 번에 하나의 범위만 처리합니다.
4. 원본, 실제 배정 지도, 상대 깊이 지도를 참고해 가림 순서 및 관절을 추론하고 승인합니다. 기존 ImageGen/수동 복원은 승인된 가림 마스크에만 합성하며 원본 RGB를 바꾸지 않습니다. See-through가 추정한 가려진 RGB는 사용하지 않습니다.
5. OpenBone 리깅 진행, 정지 포즈와 움직임 검수. 저장된 원본 좌표 마스크 및 상대 깊이 지도는 최근 초안 복구로 재사용 가능합니다.

한 장의 이미지와 모델 예측이 정확한 신체/소품 분리 또는 픽셀 배정을 보장하지 않습니다. See-through의 학습 범주는 최대 23종이며 교차 사지·독립 소품은 추가 SAM 분절이 필요할 수 있습니다. 상대 깊이는 순위 힌트일 뿐 실제 3D 거리나 정확한 쌓임 관계가 아닙니다. 로컬 보존 합성의 픽셀 일치는 의미 분절 정확도를 보장하지 않습니다. 이 엔진은 정식 시각 품질 및 사용자 PC 실제 GPU 검증 전에는 실험적입니다. 실패 시 기존 SAM 엔진으로 명시적으로 전환할 수 있으며 자동 대체하지 않습니다.

## 출처 및 라이선스

- [See-through: Single-image Layer Decomposition for Anime Characters](https://github.com/shitagaki-lab/see-through), SIGGRAPH 2026. Apache-2.0 코드, 고정 소스 커밋 `fc4440db7c076518e313f378e28b1504e9886a95`.
- [LayerDiff 3D NF4](https://huggingface.co/24yearsold/seethroughv0.0.2_layerdiff3d_nf4) 및 [Marigold NF4](https://huggingface.co/24yearsold/seethroughv0.0.1_marigold_nf4). 모델은 각각 모델 카드 및 LICENSE/NOTICE의 OpenRAIL++ 기반 조건을 적용합니다. 체크포인트의 LICENSE/NOTICE는 다운로드 폴더에 함께 보존하며 Wallpaperdive MIT 라이선스로 바뀌지 않습니다. 원본 그림과 결과 사용 권한은 이용자가 확인해야 합니다.
- [공식 저메모리 모드](https://github.com/shitagaki-lab/see-through#low-vram-users), [portable CPython](https://github.com/astral-sh/python-build-standalone).
