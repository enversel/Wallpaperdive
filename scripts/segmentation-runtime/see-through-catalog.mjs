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
