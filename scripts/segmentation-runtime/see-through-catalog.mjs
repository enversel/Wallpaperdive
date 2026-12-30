import fs from 'node:fs';
const files=JSON.parse(fs.readFileSync(new URL('./see-through-models.json',import.meta.url),'utf8'));
export const SEE_ID='see-through-v3-nf4';
export const seeEngine={
 id:SEE_ID,name:'See-through V3 NF4 (CUDA)',family:'see-through',
 requirements:'Windows x64 · NVIDIA CUDA VRAM 12GB 권장(8GB 미검증) · RAM 32GB 권장(16GB 실측 필요) · 여유 공간 25GB 이상 · 최초 Python/PyTorch 설치 별도 · 모델 OpenRAIL++',
 sourceUrl:'https://huggingface.co/24yearsold/seethroughv0.0.2_layerdiff3d_nf4',
 officialUrl:'https://github.com/shitagaki-lab/see-through',
 license:'OpenRAIL++ (model), Apache-2.0 (code)',
 files,
 python:{url:'https://github.com/astral-sh/python-build-standalone/releases/download/20250409/cpython-3.12.10%2B20250409-x86_64-pc-windows-msvc-install_only_stripped.tar.gz',name:'python.tar.gz',size:21169583,sha256:'08670ab68f041481b8127b2ea27e01ddf56131e61fcf845f489024fddcd3deec'},
 upstream:{url:'https://codeload.github.com/shitagaki-lab/see-through/zip/fc4440db7c076518e313f378e28b1504e9886a95',name:'see-through.zip',size:7715160,sha256:'6dadb3ed02640a861fd97b8f790f719764a55686ae8a5308469220faa605508c'},
 upstreamFolder:'see-through-fc4440db7c076518e313f378e28b1504e9886a95',
};

export const SEE_BF16_ID='see-through-v3-bf16';
export const seeBF16Engine={
 ...seeEngine,
 id:SEE_BF16_ID,name:'See-through V3 BF16 (CUDA)',
 requirements:'Windows x64 · NVIDIA Ampere 이상 · VRAM 12GB에서는 group_offload 권장 · RAM 32GB 권장(16GB 미검증) · 여유 공간 35GiB 이상 · 전용 Python/CUDA 실행환경 별도',
 sourceUrl:'https://huggingface.co/layerdifforg/seethroughv0.0.2_layerdiff3d',
 files:JSON.parse(fs.readFileSync(new URL('./see-through-bf16-models.json',import.meta.url),'utf8')),
};
export const isBF16=engine=>engine.id===SEE_BF16_ID;
